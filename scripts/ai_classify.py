"""AI classification round-trip.

prepare: writes data/ai/batch-NN.txt with compact records not yet in ai_class (numbering continues
         after the existing batches) and data/ai/sagas.txt with the saga names already in use.
import:  loads data/ai/result-NN.json into the ai_class table.
"""
import json
import sqlite3
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DB = ROOT / "data" / "catalog.db"
AI = ROOT / "data" / "ai"
BATCH = 130


def prepare(con):
    AI.mkdir(exist_ok=True)
    rows = con.execute(
        """select id, title, subtitle, author_display, year, original_title, series, series_pos, genres, subjects,
        dewey, category_rule, audience, abstract, contents from book
        where not (audience = 'child' and coalesce(category_rule,'infantil') in ('infantil','idiomas'))
        and coalesce(category_rule,'') not in ('idiomas','referencia')
        and id not in (select id from ai_class)
        order by author_sort, series, series_pos, year"""
    ).fetchall()
    first = 1 + max((int(f.stem.split("-")[1]) for f in AI.glob("batch-*.txt")), default=-1)
    sagas = con.execute(
        """select a.saga_name, min(b.author_display), max(a.saga_total) from ai_class a join book b using(id)
        where a.saga_name is not null group by a.saga_name order by 1"""
    ).fetchall()
    (AI / "sagas.txt").write_text("".join(f"{n} | {a} | {t or ''}\n" for n, a, t in sagas))
    for n in range(0, len(rows), BATCH):
        lines = []
        for r in rows[n : n + BATCH]:
            rec = {
                "id": r[0], "t": r[1], "st": r[2], "a": r[3], "y": r[4], "orig": r[5],
                "ser": f"{r[6]} #{r[7]}" if r[6] and r[7] else r[6], "g": json.loads(r[8])[:4],
                "s": json.loads(r[9])[:4], "dewey": r[10], "rule": r[11], "aud": r[12],
                "abs": (r[13] or "")[:220], "toc": (r[14] or "")[:120],
            }
            lines.append(json.dumps({k: v for k, v in rec.items() if v not in (None, "", [])}, ensure_ascii=False))
        (AI / f"batch-{first + n // BATCH:02d}.txt").write_text("\n".join(lines) + "\n")
    print(len(rows), "records in", -(-len(rows) // BATCH), "batches from", first, "| sagas", len(sagas))


def import_results(con):
    con.execute(
        """create table if not exists ai_class(id text primary key, category text, subgenres text, saga_name text,
        saga_pos int, saga_total int, read_after text, note text, synopsis text, confidence text)"""
    )
    total = 0
    for f in sorted(AI.glob("result-*.json")):
        for r in json.loads(f.read_text()):
            saga = r.get("saga") or {}
            con.execute(
                "insert or replace into ai_class values (?,?,?,?,?,?,?,?,?,?)",
                (
                    str(r["id"]), r.get("category"), json.dumps(r.get("subgenres") or [], ensure_ascii=False),
                    saga.get("name"), saga.get("pos"), saga.get("total"),
                    json.dumps(saga.get("before") or [], ensure_ascii=False), saga.get("note"),
                    r.get("synopsis"), r.get("confidence"),
                ),
            )
            total += 1
    con.commit()
    print("imported", total, con.execute("select count(*), count(saga_name), count(synopsis) from ai_class").fetchone())


if __name__ == "__main__":
    con = sqlite3.connect(DB)
    {"prepare": prepare, "import": import_results}[sys.argv[1]](con)
