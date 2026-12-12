"""Author enrichment: Wikidata/Wikipedia bio + photo, and the author's French/English books in the catalog.

Usage: python3 scripts/authors.py [wiki|other|all]
Responses are cached in data/catalog.db (http_cache) so the script can be resumed.
"""
import html
import json
import re
import sqlite3
import subprocess
import sys
import time
import unicodedata
from pathlib import Path
from urllib.parse import quote, urlencode

DATA = Path(__file__).resolve().parent.parent / "data"
DB = DATA / "catalog.db"
UA = "PickBook/0.1 (personal reading helper; https://github.com/jrmora)"
FEED = "https://catalogue.bibliothequedequebec.qc.ca/client/rss/hitlist/general/"
DETAIL = "https://catalogue.bibliothequedequebec.qc.ca/client/fr_CA/general/search/detailnonmodal/ent:$002f$002fSD_ILS$002f0$002fSD_ILS:{}/ada"
LANGS = {"FRE": ("Fran%C3%A7ais", "francés"), "ENG": ("Anglais", "inglés")}
WRITER = re.compile(
    r"escrit|novelist|poet|autor|author|writer|periodist|journalist|ilustrador|illustrat|dramaturg|playwright|ensayist|essayist|historiador|historian|cuentist|guionista|filósof|philosoph|historietista|cartoonist|comics",
    re.I,
)
SKIP_CATEGORIES = ("idiomas", "referencia")


def curl(con, url, delay=0.4):
    row = con.execute("select status, body from http_cache where url=? and status in (200, 404)", (url,)).fetchone()
    if row:
        return row[0], row[1]
    status, body = 0, ""
    for attempt in range(3):
        p = subprocess.run(["curl", "-sL", "--max-time", "40", "-A", UA, "-w", "\n%{http_code}", url], capture_output=True, text=True)
        body, _, code = p.stdout.rpartition("\n")
        status = int(code or 0)
        if status in (200, 404):
            break
        time.sleep(5 * (attempt + 1))
    time.sleep(delay)
    con.execute("insert or replace into http_cache values (?,?,?,datetime('now'))", (url, status, body if status == 200 else None))
    con.commit()
    return status, body


def get_json(con, url):
    status, body = curl(con, url)
    return json.loads(body) if status == 200 and body else None


def fold(s):
    return re.sub(r"[^a-z ]", " ", unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode().lower())


def claim_year(entity, prop):
    for c in entity.get("claims", {}).get(prop, []):
        t = c.get("mainsnak", {}).get("datavalue", {}).get("value", {}).get("time")
        if t:
            return int(t[1:5])
    return None


def find_wikidata(con, name, lifespan):
    born = int(lifespan[:4]) if lifespan and lifespan[:4].isdigit() else None
    found = get_json(con, "https://www.wikidata.org/w/api.php?" + urlencode(
        {"action": "wbsearchentities", "search": name, "language": "es", "uselang": "es", "type": "item", "limit": 7, "format": "json"}
    ))
    candidates = [c for c in (found or {}).get("search", []) if WRITER.search(c.get("description", ""))]
    if not candidates:
        return None
    ids = "|".join(c["id"] for c in candidates)
    data = get_json(con, "https://www.wikidata.org/w/api.php?" + urlencode(
        {"action": "wbgetentities", "ids": ids, "props": "claims|sitelinks|descriptions", "languages": "es|en", "format": "json"}
    ))
    for c in candidates:
        e = (data or {}).get("entities", {}).get(c["id"])
        if not e or not any(x["mainsnak"].get("datavalue", {}).get("value", {}).get("id") == "Q5" for x in e["claims"].get("P31", [])):
            continue
        y = claim_year(e, "P569")
        if born and y and abs(born - y) > 1:
            continue
        return e
    return None


def wiki_summary(con, entity):
    for lang in ("es", "en"):
        site = entity.get("sitelinks", {}).get(f"{lang}wiki")
        if site:
            s = get_json(con, f"https://{lang}.wikipedia.org/api/rest_v1/page/summary/{quote(site['title'].replace(' ', '_'))}")
            if s and s.get("extract"):
                return s, lang
    return None, None


def enrich_wiki(con):
    con.execute(
        """create table if not exists author_wiki(author_key text primary key, qid text, description text, born int, died int,
        bio text, bio_lang text, photo text, wikipedia text)"""
    )
    done = {r[0] for r in con.execute("select author_key from author_wiki")}
    authors = con.execute(
        f"""select author_key, min(author_display), max(lifespan) from book where author_key is not null
        and coalesce(category_rule,'') not in {SKIP_CATEGORIES} group by author_key"""
    ).fetchall()
    todo = [a for a in authors if a[0] not in done]
    for n, (key, name, lifespan) in enumerate(todo, 1):
        e = find_wikidata(con, name, lifespan)
        row = (key, None, None, None, None, None, None, None, None)
        if e:
            summary, lang = wiki_summary(con, e)
            image = next((c["mainsnak"]["datavalue"]["value"] for c in e["claims"].get("P18", []) if "datavalue" in c["mainsnak"]), None)
            desc = (e.get("descriptions", {}).get("es") or e.get("descriptions", {}).get("en") or {}).get("value")
            row = (
                key, e["id"], desc, claim_year(e, "P569"), claim_year(e, "P570"),
                summary.get("extract") if summary else None, lang,
                f"https://commons.wikimedia.org/wiki/Special:FilePath/{quote(image.replace(' ', '_'))}?width=320" if image else None,
                summary.get("content_urls", {}).get("desktop", {}).get("page") if summary else None,
            )
        con.execute("insert or replace into author_wiki values (?,?,?,?,?,?,?,?,?)", row)
        con.commit()
        if n % 100 == 0:
            print(f"wiki {n}/{len(todo)}", flush=True)
    print("wiki:", con.execute("select count(*), count(qid), count(bio), count(photo) from author_wiki").fetchone())


def feed_entries(xml):
    for entry in re.findall(r"<entry>(.*?)</entry>", xml, re.S):
        get = lambda tag: html.unescape(html.unescape(re.search(rf"<{tag}[^>]*>(.*?)</{tag}>", entry, re.S).group(1)))
        content = re.sub(r"<[^>]+>", " ", get("content")).replace("\xa0", " ")
        title = re.sub(r"^Auteur\s+", "", get("title")).strip()
        link = re.search(r'<link[^>]*href="[^"]*?SD_ILS%3A(\d+)', entry)
        year = re.search(r"Date de publication\s*(\d{4})", content)
        by = re.search(r"par\s+(.*?)\s+(Date de publication|Format de document|$)", content)
        yield title, by.group(1) if by else "", int(year.group(1)) if year else None, DETAIL.format(link.group(1)) if link else None


def other_languages(con):
    con.execute("create table if not exists author_other(author_key text, title text, language text, year int, url text, primary key(author_key, url))")
    con.execute("create table if not exists author_other_done(author_key text primary key)")
    done = {r[0] for r in con.execute("select author_key from author_other_done")}
    authors = con.execute(
        f"""select author_key, min(author_sort) from book where author_key is not null
        and coalesce(category_rule,'novela') not in ('infantil', {",".join(repr(c) for c in SKIP_CATEGORIES)}) group by author_key"""
    ).fetchall()
    todo = [a for a in authors if a[0] not in done]
    for n, (key, sort_name) in enumerate(todo, 1):
        surname = fold(sort_name.split(",")[0]).strip()
        query = quote(sort_name.replace(",", " "))
        for code, (label, lang_es) in LANGS.items():
            url = f"{FEED}qu={query}&qf=FORMAT%09Format+de+document%09BOOK%09Livres&qf=LANGUAGE%09Langue%09{code}%09{label}"
            status, xml = curl(con, url, delay=0.8)
            if status != 200 or not xml:
                continue
            for title, by, year, link in feed_entries(xml):
                if surname and surname in fold(by) and link:
                    title = re.sub(r"\s*\[[^\]]*\]", "", title.split(" / ")[0]).strip(" .:")
                    con.execute("insert or ignore into author_other values (?,?,?,?,?)", (key, title, lang_es, year, link))
        con.execute("insert or ignore into author_other_done values (?)", (key,))
        con.commit()
        if n % 50 == 0:
            print(f"other {n}/{len(todo)}", flush=True)
    print("other:", con.execute("select count(distinct author_key), count(*) from author_other").fetchone())


if __name__ == "__main__":
    con = sqlite3.connect(DB, timeout=60)
    con.execute("create table if not exists http_cache(url text primary key, status int, body text, fetched_at text)")
    mode = sys.argv[1] if len(sys.argv) > 1 else "all"
    if mode in ("wiki", "all"):
        enrich_wiki(con)
    if mode in ("other", "all"):
        other_languages(con)
