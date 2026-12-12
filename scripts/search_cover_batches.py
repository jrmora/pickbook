"""Find alternate covers in Open Library using batched title/author searches.

Results and unsuccessful HTTP responses are cached in catalog.db; rerunning resumes cached searches.
Only metadata for exact title/author matches is retained in data/ai/cover-search.json.
"""
import json
import re
import sys
import time
from pathlib import Path
from urllib.parse import urlencode

from build_json import GENERIC_SUBTITLES, norm
from enrich_openlibrary import db, get_json

ROOT = Path(__file__).resolve().parent.parent
BOOKS = ROOT / "web" / "public" / "data" / "books.json"
OUTPUT = ROOT / "data" / "ai" / "cover-search.json"
FIELDS = "key,title,author_name,cover_i"
LIMIT = 100


def eligible(book):
    subtitle = norm(book.get("subtitle"))
    return (
        not book.get("cover") and len(norm(book["title"])) >= 8 and bool(norm(book.get("authorName")))
        and (not subtitle or subtitle in GENERIC_SUBTITLES)
        and not (book.get("series") or {}).get("position")
    )


def clause(book):
    def quoted(value):
        return '"' + value.replace("\\", "\\\\").replace('"', '\\"') + '"'
    return f"(title:{quoted(book['title'])} AND author:{quoted(book['authorName'])})"


def search_url(books):
    return "https://openlibrary.org/search.json?" + urlencode({
        "q": "(" + " OR ".join(clause(b) for b in books) + ")",
        "fields": FIELDS,
        "limit": LIMIT,
    })


def batches(books):
    batch = []
    for book in books:
        if batch and (len(batch) == 20 or len(search_url([*batch, book])) > 1800):
            yield batch
            batch = []
        batch.append(book)
    if batch:
        yield batch


def fetch_batch(con, books):
    status, data = get_json(con, search_url(books))
    time.sleep(0.5)
    if status != 200:
        raise RuntimeError(f"Open Library search failed with HTTP {status}; retry the command to resume")
    if not isinstance(data, dict) or not isinstance(data.get("docs"), list) or not isinstance(data.get("numFound"), int):
        raise ValueError("Invalid Open Library response")
    if data["numFound"] > len(data["docs"]):
        if len(books) == 1:
            print(f"Skipped ambiguous search for book {books[0]['id']}", file=sys.stderr)
            return []
        middle = len(books) // 2
        return fetch_batch(con, books[:middle]) + fetch_batch(con, books[middle:])
    keys = {(norm(b["title"]), norm(b["authorName"])) for b in books}
    return [
        {k: doc[k] for k in ("key", "title", "author_name", "cover_i") if k in doc}
        for doc in data["docs"]
        if isinstance(doc, dict) and isinstance(doc.get("title"), str)
        and re.fullmatch(r"/works/OL\d+W", doc.get("key") or "")
        and isinstance(doc.get("author_name"), list)
        and any((norm(doc["title"]), norm(author)) in keys for author in doc["author_name"] if isinstance(author, str))
    ]


def main():
    books = [book for book in json.loads(BOOKS.read_text()) if eligible(book)]
    previous = json.loads(OUTPUT.read_text())
    docs = {(doc["key"], doc["title"], tuple(doc["author_name"])): doc for doc in previous}
    con = db()
    groups = list(batches(books))
    print(f"Searching {len(books)} books in {len(groups)} batches", flush=True)
    for index, batch in enumerate(groups, 1):
        for doc in fetch_batch(con, batch):
            docs[(doc["key"], doc["title"], tuple(doc["author_name"]))] = doc
        if index % 20 == 0:
            print(f"{index}/{len(groups)} batches", flush=True)
    OUTPUT.write_text(json.dumps(list(docs.values()), ensure_ascii=False, indent=2) + "\n")
    print(f"Saved metadata for {len(docs)} matching works")


if __name__ == "__main__":
    main()
