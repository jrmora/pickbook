"""Normalize harvested catalog records into the `book` table of data/catalog.db.

Rule-based hints are stored too (category_rule); ambiguous records are left for AI review.
"""
import json
import re
import sqlite3
import unicodedata
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / "data"
DB = DATA / "catalog.db"
BASE_URL = "https://catalogue.bibliothequedequebec.qc.ca/client/fr_CA/general/search/detailnonmodal/ent:$002f$002fSD_ILS$002f0$002fSD_ILS:{}/ada"

BRANCHES = {
    "GABR": "Gabrielle-Roy", "PAUL": "Paul-Aimé-Paiement", "MONI": "Monique-Corriveau", "ETIE": "Etienne-Parent",
    "FELI": "Félix-Leclerc", "COLL": "Collège-des-Jésuites", "ROGE": "Roger-Lemelin", "STAL": "Saint-Albert",
    "CHAH": "Charles-H.-Blais", "ALIE": "Aliette-Marchand", "CLAI": "Claire-Martin", "VIRT": "Virtuelle",
    "CHRY": "Chrystine-Brouillet", "MARI": "Marie-Claire-Blais", "STCH": "Saint-Charles", "NEUF": "Neufchâtel",
    "STAN": "Saint-André", "JEAN": "Jean-Baptiste-Duberger", "LEBO": "Lebourgneuf", "DUCH": "Du-Chemin-Royal",
    "ROMA": "Romain-Langlois", "CHAM": "Champigny", "STSA": "Saint-Sauveur", "BONP": "Bon-Pasteur",
    "FERN": "Fernand-Dumont", "MAIS": "Maison de la littérature", "HORS": "Hors-les-murs", "LETO": "Le Tournesol",
}
PENDING = "En preparación"
ROLE_WORDS = r"\b(auteure?|illustrat(eur|rice)|tradu(cteur|ctrice)|[ée]diteur|[ée]ditrice|adaptat(eur|rice)|compilat(eur|rice)|author|illustrator|narrat(eur|rice)|pr[ée]facier|r[ée]dacteur|intellectuel(le)?|artiste|interview[ée]e?)\b\.?"


def first(fields, key):
    v = fields.get(key) or []
    return v[0].strip() if v else None


def slug(s):
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")


def parse_author(raw):
    """'Dueñas, María, 1964- auteur.' -> ('María Dueñas', 'Dueñas, María', '1964-')"""
    if not raw:
        return None, None, None
    s = re.sub(ROLE_WORDS, "", raw, flags=re.I)
    s = re.sub(r"[\s,.]+$", "", re.sub(r"\s{2,}", " ", s)).strip()
    life = re.search(r",?\s*((?:\d{4}|\d{3})\??-(?:\d{4})?)", s)
    lifespan = life.group(1) if life else None
    if life:
        s = (s[: life.start()] + s[life.end():]).strip(" ,.")
    s = re.sub(r"\s*\([^)]*\)", "", s).strip(" ,.")
    swapped = re.fullmatch(r"([A-ZÀ-Ý][\w'-]+)\. ([A-ZÀ-Ý][\w'-]+)", s)
    if swapped:
        s = f"{swapped.group(1)}, {swapped.group(2)}"
    parts = [p.strip() for p in s.split(",") if p.strip()]
    if len(parts) >= 2:
        parts[1] = re.sub(r"(\w{2,})\. .*$", r"\1", parts[1])
        parts[1] = re.sub(r"\b([A-Z])$", r"\1.", parts[1])
    display = f"{parts[1]} {parts[0]}" if len(parts) >= 2 else s
    return display, ", ".join(parts[:2]) if len(parts) >= 2 else s, lifespan


def parse_title(raw):
    main, _, resp = raw.partition(" / ")
    main = re.sub(r"\s*\[[^\]]*\]", "", main).strip(" .")
    title, _, subtitle = main.partition(" : ")
    title, subtitle = title.strip(" :;,"), subtitle.strip(" :;,") or None
    prefixed = re.match(r"^([^,]{2,60}?)\.\s*(\d*)\s*,\s*(\S.*)$", title)
    if prefixed:
        title = prefixed.group(3)
        subtitle = subtitle or f"{prefixed.group(1)} {prefixed.group(2)}".strip()
    return title, subtitle, resp.strip(" .") or None


def parse_series(fields):
    for raw in fields.get("SERIES", []):
        if re.search(r"\.\s*(Espagnol|Spanish)\b", raw, re.I):
            continue
        name, _, num = raw.partition(";")
        name = re.sub(r"\s*\((Series|Serie)\)|\s+series$", "", name.strip(" .[]"), flags=re.I).strip()
        pos = re.search(r"(\d+)", num)
        return name, int(pos.group(1)) if pos else None
    return None, None


def libraries(items):
    names, pending = [], False
    for it in items:
        lib = it["library"]
        if lib == "Traitement documentaire" or it["location"] in ("Traitement documentaire", "Commandé"):
            lib = BRANCHES.get((it["call"] or "").strip())
            if not lib:
                pending = True
                continue
        lib = re.sub(r" - Fermeture temporaire$", "", lib)
        if lib not in names:
            names.append(lib)
    if not names and pending:
        names.append(PENDING)
    return names


def audience(fields, items):
    itypes = " ".join(i["itype"] or "" for i in items) + " " + " ".join(i["location"] or "" for i in items)
    level = " ".join(fields.get("READING_LEVEL", []))
    if "Adolescent" in itypes or re.search(r"Jeunes de 1[25]-17 ans, Adultes|Jeunes de 1[25]", level) and "Jeune" not in itypes:
        return "teen"
    if "Jeune" in itypes:
        return "teen" if re.search(r"1[2-5]-1[5-8] ans|Young adult|Ages 1[2-4]", level + itypes, re.I) else "child"
    return "adult"


def dewey(items):
    for it in items:
        m = re.match(r"(?:ESP\s+)?j?(\d{3})(?:\.\d+)?\b", (it["call"] or "").strip())
        if m:
            return int(m.group(1))
    return None


def fiction_call(items):
    return any(re.match(r"ESP\s+[A-Z][A-Z'\-]+\s+[A-Z]\d", it["call"] or "") for it in items)


def category_rule(aud, dw, genres, subjects, is_fiction_call):
    text = " ".join(genres + subjects).lower()
    if re.search(r"bandes dessin|graphic novel|c[óo]mic|manga|novelas gr[áa]ficas", text):
        return "comic"
    if aud == "child":
        return "infantil"
    if dw is not None:
        if 460 <= dw < 470 or 400 <= dw < 420:
            return "idiomas"
        if aud == "teen":
            return "juvenil"
        if dw < 100:
            return "referencia"
        if dw < 200 or 150 <= dw < 160 or 610 <= dw < 620:
            return "bienestar"
        if dw < 300:
            return "religion"
        if dw < 400 or 900 <= dw < 920 or dw >= 930:
            return "historia"
        if dw < 600 or 620 <= dw < 640 or 660 <= dw < 700:
            return "ciencia"
        if dw < 700:
            return "practica"
        if dw < 800:
            return "arte"
        if dw in (920,) or 920 <= dw < 930:
            return "biografia"
        if re.search(r"po[ée]sie|poes[íi]a|poetry", text) or dw % 10 == 1:
            return "poesia"
        if dw % 10 == 2:
            return "poesia"
        if dw % 10 == 3:
            return "novela" if aud == "adult" else "juvenil"
        return None
    if re.search(r"romans?\b|novel|fiction|novelas?|nouvelles|cuentos", text) or is_fiction_call:
        return "novela" if aud == "adult" else "juvenil"
    if re.search(r"biograph|biograf", text):
        return "biografia"
    return None


def main():
    con = sqlite3.connect(DB)
    base = {r[0].split(":")[-1]: r for r in con.execute("select id, title, author, publication_date from books")}
    con.execute("drop table if exists book")
    con.execute(
        """create table book(id text primary key, title text, subtitle text, responsibility text, author_display text,
        author_key text, author_sort text, lifespan text, year int, publisher text, pages int, isbn text,
        series text, series_pos int, original_title text, abstract text, audience text, dewey int,
        fiction_call int, category_rule text, libraries text, copies int, genres text, subjects text,
        contents text, url text, raw text)"""
    )
    records = [r for f in sorted(DATA.glob("raw/details-*.json")) for r in json.loads(f.read_text())]
    for rec in records:
        f, items = rec["fields"], rec["items"]
        title, subtitle, resp = parse_title(first(f, "INITIAL_TITLE_SRCH") or base[rec["id"]][1])
        display, sort_name, lifespan = parse_author(first(f, "PERSONAL_AUTHOR") or base[rec["id"]][2])
        pub = first(f, "PUBLICATION_INFO") or ""
        year = re.search(r"(1[5-9]\d\d|20\d\d)", base[rec["id"]][3] or pub)
        publisher = re.search(r":\s*([^,;]+)", pub)
        pages = re.search(r"(\d+)\s*(pages|p\.)", first(f, "PHYSICAL_DESC") or "")
        isbn = next((re.sub(r"[^0-9X]", "", x.split()[0].upper()) for x in f.get("ISBN", []) if x.strip()), None)
        series, pos = parse_series(f)
        orig = next(
            (re.sub(r"\.?\s*(Espagnol|Spanish)\.?$", "", u).strip(" .") for u in f.get("UNIFORM_TITLE", [])), None
        )
        genres = [g.split(" http")[0].strip(" .") for g in f.get("GENRE_TERM", [])]
        subjects = [s.strip(" .") for s in f.get("SUBJECT_TERM", []) + f.get("GEOGRAPHIC_TERM", [])]
        aud, dw, fc = audience(f, items), dewey(items), fiction_call(items)
        libs = libraries(items)
        con.execute(
            "insert into book values (" + ",".join("?" * 27) + ")",
            (
                rec["id"], title, subtitle, resp, display, slug(sort_name) if sort_name else None, sort_name, lifespan,
                int(year.group(1)) if year else None, publisher.group(1).strip(" .[]") if publisher else None,
                int(pages.group(1)) if pages else None, isbn, series, pos, orig, first(f, "ABSTRACT"), aud, dw, int(fc),
                category_rule(aud, dw, genres, subjects, fc), json.dumps(libs, ensure_ascii=False), len(items),
                json.dumps(genres, ensure_ascii=False), json.dumps(subjects, ensure_ascii=False),
                " ".join(f.get("CONTENTS", [])) or None, BASE_URL.format(rec["id"]), json.dumps(rec, ensure_ascii=False),
            ),
        )
    con.commit()
    print(con.execute("select count(*), count(category_rule), count(author_key), count(series) from book").fetchone())
    for row in con.execute("select coalesce(category_rule,'?'), audience, count(*) from book group by 1,2 order by 3 desc"):
        print(row)


if __name__ == "__main__":
    main()
