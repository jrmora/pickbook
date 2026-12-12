"""Translate non-Spanish synopses with AI.

  prepare: write untranslated synopses from web/public/data/books.json to data/translate/in_NN.json
  import:  load AI translations (data/translate/out_NN.json) into the synopsis_es table

Translations are keyed by a hash of the original text so they survive edition merges and re-exports.
"""
import hashlib
import json
import sqlite3
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DB = ROOT / "data" / "catalog.db"
DIR = ROOT / "data" / "translate"


def text_hash(text):
    return hashlib.sha1(text.strip().encode()).hexdigest()


def prepare(batch=100):
    books = json.loads((ROOT / "web" / "public" / "data" / "books.json").read_text())
    todo = [{"id": b["id"], "lang": b["synopsisLang"], "title": b["title"], "text": b["synopsis"]}
            for b in books if b.get("synopsis") and b.get("synopsisLang") != "es" and not b.get("synopsisOriginal")]
    DIR.mkdir(parents=True, exist_ok=True)
    for i in range(0, len(todo), batch):
        (DIR / f"in_{i // batch + 1:02d}.json").write_text(json.dumps(todo[i:i + batch], ensure_ascii=False, indent=0))
    print(f"{len(todo)} synopses in {-(-len(todo) // batch)} batches")


def import_all():
    con = sqlite3.connect(DB)
    con.execute("create table if not exists synopsis_es(src_hash text primary key, lang text, original text, es text)")
    added = 0
    for out in sorted(DIR.glob("out_*.json")):
        src = {x["id"]: x for x in json.loads((DIR / out.name.replace("out_", "in_")).read_text())}
        for row in json.loads(out.read_text()):
            orig = src.get(row["id"])
            if orig and row.get("es", "").strip():
                con.execute("insert or replace into synopsis_es values (?,?,?,?)",
                            (text_hash(orig["text"]), orig["lang"], orig["text"], row["es"].strip()))
                added += 1
    con.commit()
    print(f"imported {added}; total {con.execute('select count(*) from synopsis_es').fetchone()[0]}")


if __name__ == "__main__":
    {"prepare": prepare, "import": import_all}[sys.argv[1] if len(sys.argv) > 1 else "import"]()
