"""Adds every Spanish print book of the catalogue to the `books` table using the public Atom feed.

The catalogue has two print-book formats ("Livres" and "Livres en caractères normaux"), so the
feed is sliced by item type, then by year and by library when a slice hits the 300-entry cap.
Existing rows are kept; new IDs are written to data/raw/ids-new.json for the detail harvest.
"""
import html
import json
import re
import sqlite3
import subprocess
import time
import urllib.parse
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DB = ROOT / "data" / "catalog.db"
FEED = "https://catalogue.bibliothequedequebec.qc.ca/client/rss/hitlist/general/"
DETAIL = "https://catalogue.bibliothequedequebec.qc.ca/client/fr_CA/general/search/detailnonmodal/ent:$002f$002fSD_ILS$002f0$002fSD_ILS:{}/ada"
LANGUAGE = ("LANGUAGE", "Langue", "SPA", "Espagnol")
PRINT_FORMATS = {"Livres", "Livres en caractères normaux"}
CAP = 300
ITYPES = {
    "L-ADU-NF": "Livre Adulte Non flottant", "L-J-NF": "Livre Jeune Non flottant",
    "LIVRE-ADU": "Livre Adulte", "LIVRE-J": "Livre Jeune", "BDA": "Bande dessinée adulte",
    "LIVRE-ADO": "Livre Adolescent", "L-ADO-NF": "Livre Adolescent Non flottant",
    "CONSUL": "Consultation", "SURPLACE": "Prêt sur place", "UNKNOWN": "Inconnu",
}
LIBRARIES = ("GABR PAUL MONI ETIE FELI COLL ROGE STAL CHAH ALIE CLAI VIRT CHRY MARI STCH NEUF "
             "STAN JEAN LEBO DUCH ROMA CHAM STSA BONP FERN MAIS HORS LETO").split()


def fetch(*facets):
    query = "&".join("qf=" + urllib.parse.quote_plus("\t".join(f)) for f in (LANGUAGE, *facets))
    out = subprocess.run(["curl", "-fsSL", "--max-time", "60", FEED + query], capture_output=True, text=True, check=True).stdout
    time.sleep(0.4)
    return re.findall(r"<entry>(.*?)</entry>", out, re.S)


def parse(entry):
    text = lambda tag: html.unescape(re.search(rf"<{tag}[^>]*>(.*?)</{tag}>", entry, re.S).group(1))
    content = text("content")
    parts = [html.unescape(p).replace("\xa0", " ").strip() for p in re.split(r"<br\s*/?>", content)]
    pick = lambda prefix: next((p[len(prefix):].strip() for p in parts if p.startswith(prefix)), None)
    num = re.search(r"SD_ILS:(\d+)", entry).group(1)
    return {
        "id": f"ent://SD_ILS/0/SD_ILS:{num}", "num": num, "title": html.unescape(text("title")),
        "author": pick("par"), "date": pick("Date de publication"), "format": pick("Format de document"),
        "content": content,
    }


def harvest():
    found = {}

    def collect(*facets):
        entries = fetch(*facets)
        for e in entries:
            rec = parse(e)
            found.setdefault(rec["num"], rec)
        return len(entries)

    for code, label in ITYPES.items():
        itype = ("ITYPE", "Type de document", "1:" + code, label)
        if collect(itype) < CAP:
            continue
        for year in range(2026, 1899, -1):
            pubdate = ("PUBDATE", "Date de publication", str(year), str(year))
            if collect(itype, pubdate) < CAP:
                continue
            for lib in LIBRARIES:
                if collect(itype, pubdate, ("LIBRARY", "Bibliothèque", "1:" + lib, lib)) >= CAP:
                    raise RuntimeError(f"Slice still capped: {code} {year} {lib}")
        print(code, len(found), flush=True)
    return found


def main():
    found = {k: v for k, v in harvest().items() if v["format"] in PRINT_FORMATS}
    con = sqlite3.connect(DB)
    have = {r[0] for r in con.execute("select id from books")}
    new = [r for r in found.values() if r["id"] not in have]
    con.executemany(
        "insert into books(id, title, author, publication_date, document_format, url, feed_content_html, source) values (?,?,?,?,?,?,?, 'atom-itype')",
        [(r["id"], r["title"], r["author"], r["date"], r["format"], DETAIL.format(r["num"]), r["content"]) for r in new],
    )
    con.commit()
    (ROOT / "data" / "raw" / "ids-new.json").write_text(json.dumps([r["num"] for r in new]))
    print(f"feed={len(found)} new={len(new)} books={con.execute('select count(*) from books').fetchone()[0]}")


if __name__ == "__main__":
    main()
