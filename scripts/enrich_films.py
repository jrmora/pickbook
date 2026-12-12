"""Find Wikidata film relationships for ISBN-matched Open Library works.

Run after enrich_openlibrary.py and authors.py, then run build_json.py.
Successful batches are cached in SQLite; delete film_lookup to refresh them.
"""
import json
import re
import sqlite3
import subprocess
import time
from pathlib import Path

from authors import UA

ROOT = Path(__file__).resolve().parent.parent
DB = ROOT / "data" / "catalog.db"
OUTPUT = ROOT / "data" / "ai" / "film-adaptations.json"
BATCH_SIZE = 80


def fetch_batch(pairs):
    values = " ".join(f'("{work}" wd:{author})' for work, author in pairs)
    query = f"""SELECT ?ol ?author ?work ?film ?filmLabel (MIN(?date) AS ?released) WHERE {{
      VALUES (?ol ?author) {{ {values} }}
      ?work wdt:P648 ?ol; wdt:P50 ?author.
      ?film wdt:P144 ?work; wdt:P31 wd:Q11424.
      OPTIONAL {{ ?film wdt:P577 ?date }}
      SERVICE wikibase:label {{ bd:serviceParam wikibase:language "es,en". }}
    }} GROUP BY ?ol ?author ?work ?film ?filmLabel"""
    result = subprocess.run(
        ["curl", "-fsSLG", "--max-time", "75", "-A", UA, "--data-urlencode", "query=" + query,
         "--data", "format=json", "https://query.wikidata.org/sparql"],
        capture_output=True, text=True, check=True,
    )
    rows = json.loads(result.stdout)["results"]["bindings"]
    films = {pair: [] for pair in pairs}
    for row in rows:
        pair = (row["ol"]["value"], row["author"]["value"].rsplit("/", 1)[-1])
        film_id = row["film"]["value"].rsplit("/", 1)[-1]
        work_id = row["work"]["value"].rsplit("/", 1)[-1]
        if pair not in films or not re.fullmatch(r"Q\d+", film_id) or not re.fullmatch(r"Q\d+", work_id):
            raise ValueError(f"Unexpected Wikidata result: {row}")
        title = row["filmLabel"]["value"]
        if title == film_id:
            continue
        film = {"id": film_id, "title": title, "work": work_id}
        date = row.get("released", {}).get("value", "")
        if re.match(r"\d{4}-", date):
            film["year"] = int(date[:4])
        films[pair].append(film)
    return films


def main():
    con = sqlite3.connect(DB)
    con.row_factory = sqlite3.Row
    con.execute("""CREATE TABLE IF NOT EXISTS film_lookup (
        work TEXT NOT NULL, author TEXT NOT NULL, films TEXT NOT NULL,
        PRIMARY KEY (work, author))""")
    rows = con.execute("""
        SELECT b.id, b.author_key, b.isbn, o.work_key, a.qid
        FROM book b JOIN openlibrary o ON o.id = b.id
        JOIN author_wiki a ON a.author_key = b.author_key
        WHERE o.match = 'isbn' AND b.isbn IS NOT NULL AND o.work_key IS NOT NULL AND a.qid IS NOT NULL
    """).fetchall()
    records = []
    invalid = 0
    for row in rows:
        work = row["work_key"].removeprefix("/works/")
        if not re.fullmatch(r"OL\d+W", work) or not re.fullmatch(r"Q\d+", row["qid"]):
            invalid += 1
            continue
        records.append((row, (work, row["qid"])))
    pairs = sorted({pair for _, pair in records})
    cached = {(r["work"], r["author"]): json.loads(r["films"]) for r in con.execute("SELECT * FROM film_lookup")}
    todo = [pair for pair in pairs if pair not in cached]
    print(f"{len(pairs)} works with ISBN and author identifiers; {len(todo)} to query; "
          f"{invalid} records skipped due to invalid identifiers", flush=True)
    for start in range(0, len(todo), BATCH_SIZE):
        batch = todo[start:start + BATCH_SIZE]
        results = fetch_batch(batch)
        con.executemany("INSERT INTO film_lookup VALUES (?, ?, ?)",
                        [(work, author, json.dumps(results[(work, author)], ensure_ascii=False))
                         for work, author in batch])
        con.commit()
        cached.update(results)
        print(f"Checked {min(start + len(batch), len(todo))}/{len(todo)}", flush=True)
        time.sleep(1)

    output = {}
    for row, pair in records:
        if cached[pair]:
            output[row["id"]] = {
                "authorId": row["author_key"], "isbn": row["isbn"],
                "films": sorted(cached[pair], key=lambda f: (f.get("year", 9999), f["title"], f["id"])),
            }
    OUTPUT.write_text(json.dumps(output, ensure_ascii=False, indent=2) + "\n")
    print(f"Saved films for {len(output)} catalogue records to {OUTPUT}", flush=True)


if __name__ == "__main__":
    main()
