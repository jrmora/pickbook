"""Enrich harvested records with Open Library data (cover, description, ratings, subjects).

Every HTTP response is cached in data/catalog.db (table http_cache), so reruns are cheap.
Usage: python3 scripts/enrich_openlibrary.py [limit]
"""
import json
import re
import sqlite3
import subprocess
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
import unicodedata
from pathlib import Path
from urllib.parse import quote, urlencode

DATA = Path(__file__).resolve().parent.parent / "data"
DB = DATA / "catalog.db"
UA = "PickBook/0.1 (personal reading helper; https://github.com/jrmora)"
LOCK = threading.Lock()
SEARCH_FIELDS = "key,title,author_name,author_key,cover_i,first_publish_year,ratings_average,ratings_count,subject,language,isbn"


def db():
    con = sqlite3.connect(DB, check_same_thread=False, timeout=60)
    con.execute("create table if not exists http_cache(url text primary key, status int, body text, fetched_at text)")
    con.execute(
        """create table if not exists openlibrary(
            id text primary key, match text, work_key text, cover_id int, description text,
            ratings_average real, ratings_count int, first_publish_year int, subjects text, author_keys text)"""
    )
    return con


def get_json(con, url):
    with LOCK:
        row = con.execute("select status, body from http_cache where url=? and status in (200, 404)", (url,)).fetchone()
    if row:
        return row[0], json.loads(row[1]) if row[1] else None
    for attempt in range(3):
        p = subprocess.run(
            ["curl", "-sL", "--max-time", "30", "-A", UA, "-w", "\n%{http_code}", url],
            capture_output=True, text=True,
        )
        body, _, code = p.stdout.rpartition("\n")
        status = int(code or 0)
        if status in (200, 404):
            break
        time.sleep(5 * (attempt + 1))
    time.sleep(0.6)
    data = json.loads(body) if status == 200 else None
    with LOCK:
        con.execute(
            "insert or replace into http_cache values (?,?,?,datetime('now'))",
            (url, status, body if status == 200 else None),
        )
        con.commit()
    return status, data


def norm(s):
    s = unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9 ]", " ", s)


def clean_title(raw):
    return re.split(r"\s+[/:]\s+|\s*/\s*", raw)[0].strip(" .")


def surname(personal_author):
    return (personal_author or "").split(",")[0].strip()


def search(con, **params):
    params.update(fields=SEARCH_FIELDS, limit=5)
    status, data = get_json(con, "https://openlibrary.org/search.json?" + urlencode(params))
    return (data or {}).get("docs", []) if status == 200 else []


def find(con, rec):
    f = rec["fields"]
    for isbn in f.get("ISBN", []):
        isbn = re.sub(r"[^0-9Xx]", "", isbn.split()[0])
        if isbn:
            docs = search(con, isbn=isbn)
            if docs:
                return "isbn", docs[0]
    author = surname((f.get("PERSONAL_AUTHOR") or [""])[0])
    titles = [clean_title(f["INITIAL_TITLE_SRCH"][0])] if f.get("INITIAL_TITLE_SRCH") else []
    titles += [re.sub(r"\.?\s*(Espagnol|Spanish)\.?$", "", t).strip(" .") for t in f.get("UNIFORM_TITLE", [])]
    for title in titles:
        if not title or not author:
            continue
        for doc in search(con, title=title, author=author):
            if norm(author) in norm(" ".join(doc.get("author_name", []))):
                return "title", doc
    return None, None


def description_of(con, work_key):
    status, work = get_json(con, f"https://openlibrary.org{quote(work_key)}.json")
    if status != 200 or not work:
        return None
    d = work.get("description")
    return d.get("value") if isinstance(d, dict) else d


def main(limit=None):
    con = db()
    done = {r[0] for r in con.execute("select id from openlibrary")}
    records = [r for f in sorted(DATA.glob("raw/details-*.json")) for r in json.loads(f.read_text())]
    todo = [r for r in records if r["id"] not in done][:limit]
    def process(rec):
        match, doc = find(con, rec)
        if not doc:
            return (rec["id"], match, None, None, None, None, None, None, None, None)
        return (
            rec["id"], match, doc.get("key"), doc.get("cover_i"), description_of(con, doc["key"]),
            doc.get("ratings_average"), doc.get("ratings_count"), doc.get("first_publish_year"),
            json.dumps(doc.get("subject", [])[:25], ensure_ascii=False), json.dumps(doc.get("author_key", [])),
        )

    with ThreadPoolExecutor(max_workers=3) as pool:
        for n, row in enumerate(pool.map(process, todo), 1):
            with LOCK:
                con.execute("insert or replace into openlibrary values (?,?,?,?,?,?,?,?,?,?)", row)
                con.commit()
            if n % 100 == 0:
                print(f"{n}/{len(todo)}", flush=True)
    stats = con.execute(
        "select count(*), count(match), count(cover_id), count(description), count(ratings_average) from openlibrary"
    ).fetchone()
    print("total=%d matched=%d covers=%d descriptions=%d ratings=%d" % stats)


if __name__ == "__main__":
    main(int(sys.argv[1]) if len(sys.argv) > 1 else None)
