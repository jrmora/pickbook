"""Export the static JSON consumed by the Angular app (web/public/data)."""
import json
import re
import sqlite3
from collections import Counter
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DB = ROOT / "data" / "catalog.db"
OUT = ROOT / "web" / "public" / "data"

CATEGORIES = [
    ("novela", "Novela y relatos", "🌙"),
    ("juvenil", "Juvenil", "🎒"),
    ("comic", "Cómic y novela gráfica", "💬"),
    ("poesia", "Poesía y teatro", "🪶"),
    ("biografia", "Biografías y memorias", "👤"),
    ("ensayo", "Ensayo y crítica", "🧐"),
    ("historia", "Historia y sociedad", "🏛️"),
    ("ciencia", "Ciencia y naturaleza", "🔭"),
    ("bienestar", "Psicología y bienestar", "🌿"),
    ("practica", "Cocina, viajes y aficiones", "🍳"),
    ("arte", "Arte y música", "🎨"),
    ("religion", "Religión y espiritualidad", "🕊️"),
    ("idiomas", "Idiomas", "🗣️"),
    ("infantil", "Infantil", "🧸"),
    ("referencia", "Referencia", "📖"),
]
SUBGENRES = {
    "novela": [
        ("policiaca", "Policíaca y crimen"),
        ("thriller", "Thriller y suspense"),
        ("historica", "Histórica"),
        ("romantica", "Romántica"),
        ("fantasia", "Fantasía"),
        ("ciencia-ficcion", "Ciencia ficción"),
        ("terror", "Terror y misterio sobrenatural"),
        ("aventura", "Aventura"),
        ("literaria", "Literaria contemporánea"),
        ("clasicos", "Clásicos"),
        ("relatos", "Cuentos y relatos"),
        ("humor", "Humor"),
        ("social", "Drama familiar y social"),
    ],
}
STOP = {
    "es": " el la los las que una por para con del como pero sus este esta ",
    "fr": " le la les une des du est pour avec dans sur qui son ses aux ",
    "en": " the and of to is with for his her that this from ",
}


def lang_of(text):
    words = re.findall(r"[a-záéíóúñàèçêëîïôûü]+", text.lower())
    scores = {l: sum(1 for w in words if f" {w} " in s) for l, s in STOP.items()}
    return max(scores, key=scores.get)


def clean_synopsis(text):
    text = re.sub(r"\s*--\s*(Provided by publisher|Fournie par l'éditeur|Source:.*|Tiré de.*)\.?$", "", text.strip(), flags=re.I)
    return text.strip(' "“”')


def main():
    con = sqlite3.connect(DB)
    con.row_factory = sqlite3.Row
    has = lambda t: con.execute("select 1 from sqlite_master where name=?", (t,)).fetchone()
    ol = {r["id"]: r for r in con.execute("select * from openlibrary")} if has("openlibrary") else {}
    ai = {r["id"]: r for r in con.execute("select * from ai_class")} if has("ai_class") else {}
    wiki = {r["author_key"]: r for r in con.execute("select * from author_wiki")} if has("author_wiki") else {}
    other = {}
    if has("author_other"):
        for r in con.execute("select * from author_other order by year desc"):
            other.setdefault(r["author_key"], []).append(r)

    rows = con.execute("select * from book").fetchall()
    books = []
    for b in rows:
        a, o = ai.get(b["id"]), ol.get(b["id"])
        category = (a and a["category"]) or b["category_rule"] or ("novela" if b["audience"] == "adult" else "infantil")
        book = {
            "id": b["id"],
            "title": b["title"],
            "subtitle": b["subtitle"],
            "originalTitle": b["original_title"],
            "authorId": b["author_key"],
            "authorName": b["author_display"],
            "year": b["year"],
            "publisher": b["publisher"],
            "pages": b["pages"],
            "isbn": b["isbn"],
            "category": category,
            "subgenres": json.loads(a["subgenres"]) if a and a["subgenres"] and category == "novela" else [],
            "audience": b["audience"],
            "libraries": json.loads(b["libraries"]),
            "copies": b["copies"],
            "catalogUrl": b["url"],
        }
        if o and o["cover_id"]:
            book["cover"] = f"https://covers.openlibrary.org/b/id/{o['cover_id']}-M.jpg"
        if o and o["ratings_count"] and o["ratings_count"] >= 3:
            book["rating"] = {"average": round(o["ratings_average"], 2), "count": o["ratings_count"]}
        synopsis = (a and a["synopsis"]) or b["abstract"] or (o and o["description"])
        if synopsis:
            synopsis = clean_synopsis(synopsis)
            book["synopsis"] = synopsis
            book["synopsisLang"] = "es" if a and synopsis == a["synopsis"] else lang_of(synopsis)
        if a and a["saga_name"]:
            book["series"] = {"name": a["saga_name"], "position": a["saga_pos"], "total": a["saga_total"], "note": a["note"]}
            book["_before"] = json.loads(a["read_after"] or "[]")
        books.append(book)

    by_saga = {}
    for book in books:
        if "series" in book:
            by_saga.setdefault(book["series"]["name"], []).append(book)
    for members in by_saga.values():
        for book in members:
            pos = book["series"]["position"]
            before_titles = book.pop("_before")
            if not pos:
                continue
            earlier = {}
            for m in sorted(members, key=lambda m: -len(m["libraries"])):
                p = m["series"]["position"]
                if p and p < pos:
                    earlier.setdefault(p, m)
            earlier = [earlier[p] for p in sorted(earlier)]
            book["series"]["readAfter"] = [m["id"] for m in earlier]
            have = {m["series"]["position"] for m in earlier}
            missing = [t for i, t in enumerate(before_titles, 1) if i not in have]
            if missing:
                book["series"]["readAfterMissing"] = missing
    for book in books:
        book.pop("_before", None)

    authors = []
    for key in sorted({b["authorId"] for b in books if b["authorId"]}):
        w = wiki.get(key)
        name = next(b["authorName"] for b in books if b["authorId"] == key)
        life = None
        if w and w["born"]:
            life = f"{w['born']}–{w['died'] or ''}"
        authors.append({
            "id": key,
            "name": name,
            "displayName": name,
            "lifespan": life,
            "description": w["description"] if w else None,
            "bio": w["bio"] if w else None,
            "photo": w["photo"] if w else None,
            "wikipedia": w["wikipedia"] if w else None,
            "otherBooks": [{"title": r["title"], "language": r["language"], "year": r["year"], "url": r["url"]} for r in other.get(key, [])],
        })

    cat_count = Counter(b["category"] for b in books)
    sub_count = Counter(s for b in books for s in b["subgenres"])
    lib_count = Counter(l for b in books for l in b["libraries"])
    meta = {
        "generatedAt": date.today().isoformat(),
        "categories": [
            {
                "id": cid, "label": label, "icon": icon, "count": cat_count[cid],
                **({"subgenres": [{"id": s, "label": l, "count": sub_count[s]} for s, l in SUBGENRES[cid] if sub_count[s]]} if cid in SUBGENRES else {}),
            }
            for cid, label, icon in CATEGORIES if cat_count[cid]
        ],
        "libraries": [{"name": n, "count": c} for n, c in sorted(lib_count.items(), key=lambda x: -x[1])],
    }

    prune = lambda d: {k: (prune(v) if isinstance(v, dict) else v) for k, v in d.items() if v not in (None, [], "")}
    OUT.mkdir(parents=True, exist_ok=True)
    dump = lambda name, data: (OUT / name).write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")))
    dump("books.json", [prune(b) | {"subgenres": b["subgenres"], "libraries": b["libraries"]} for b in books])
    dump("authors.json", [prune(a) | {"otherBooks": a["otherBooks"]} for a in authors])
    dump("meta.json", meta)
    print(f"books={len(books)} authors={len(authors)} sagas={len(by_saga)} categories={dict(cat_count)}")
    for f in OUT.glob("*.json"):
        print(f.name, f.stat().st_size // 1024, "KB")


if __name__ == "__main__":
    main()
