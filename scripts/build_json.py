"""Export the static JSON consumed by the Angular app (web/public/data)."""
import hashlib
import json
import re
import unicodedata
import sqlite3
from collections import Counter
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DB = ROOT / "data" / "catalog.db"
OUT = ROOT / "web" / "public" / "data"

CATEGORIES = [
    ("novela", "Novela y relatos", "🌙"),
    ("infantil", "Infantil", "🧸"),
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
    "infantil": [
        ("bebes", "Bebés y primeros conceptos"),
        ("album", "Álbumes ilustrados"),
        ("primeras-novelas", "Primeras novelas"),
        ("cuentos", "Cuentos, fábulas y leyendas"),
        ("rimas", "Rimas, poesía y canciones"),
        ("humor", "Humor"),
        ("aventura", "Aventura y fantasía"),
        ("misterio", "Misterio y miedo"),
        ("animales", "Historias de animales"),
        ("emociones", "Emociones, familia y amistad"),
        ("dormir", "Hora de dormir"),
        ("fiestas", "Navidad y fiestas"),
        ("pantalla", "Personajes de cine y TV"),
        ("juegos", "Juegos y actividades"),
        ("idiomas", "Idiomas y bilingües"),
        ("conocimientos", "Para aprender"),
        ("biografias", "Biografías"),
    ],
}
# Children's books are mostly not AI-classified: derive sub-categories from catalogue genres/subjects.
KIDS_RULES = [
    ("bebes", r"carton|board book|tactile|textured|rabats|lift-the-flap|livres animés|toy and movable", r"^(couleurs|chiffres|formes|alphabet|contraires|nombres)\b"),
    ("album", r"^albums|picture book|libros ilustrados|láminas|ouvrages illustrés", None),
    ("primeras-novelas", r"roman|novel|nouvelles|journal intime|readers|dont vous êtes le héros|lecturas", None),
    ("cuentos", r"conte|fable|légende|mythe|merveilleux", r"^(contes|fables|légendes|mythologie)"),
    ("rimas", r"rimé|rhyme|comptine|poési|poesía|chanson", r"poésie|chants et musique|comptines"),
    ("humor", r"humor", r"^humour"),
    ("aventura", r"aventure|adventure|fantastique|fantasy|science-fiction|merveilleux", r"^(magie|dragons|pirates|sorcières|chevaliers|fées|licornes|extraterrestres)\b"),
    ("misterio", r"polici|enquête|detective|mystery|horreur|horror|espionnage|spy|paranormal|vampire|monster", r"^(enquêtes|fantômes|mystère)"),
    ("animales", r"animaux|animal fiction", r"^(animaux|chiens|chats|ours|oiseaux|souris|cochons|lapins|jeunes animaux|dinosaures|loups|éléphants|poules|vaches|grenouilles|lions|singes|renards|chevaux|insectes)\b.*fiction"),
    ("emociones", None, r"^(émotions|peur|colère|tristesse|amitié|famille|frères et soeurs|parents et enfants|grands-parents|grands-mères|grands-pères|estime de soi|deuil|jalousie|amour|entraide|différence|intimidation)\b"),
    ("dormir", None, r"^(heure du coucher|sommeil|rêves|nuit)\b"),
    ("fiestas", r"noël|christmas|halloween|pâques|navidad", r"^(noël|halloween|pâques|fêtes|anniversaires)\b"),
    ("pantalla", r"adaptations de films|novélisation", r"\((films|émission de télévision|série télévisée|personnage fictif de dessins animés)\)"),
    ("juegos", r"jeux|livres-jeux|devinettes|libros juego|énigmes", r"^(jeux|activités|bricolage|devinettes)"),
    ("idiomas", r"bilingu|bilingüe|tête-bêche", r"^(espagnol|anglais|français) \(langue\)|^vocabulaire"),
    ("conocimientos", r"documents d'information|informational|questions et réponses|encyclopédie|dictionnaire|introductory", None),
    ("biografias", r"biograph", None),
]


def kids_subgenres(b):
    genres = [g.lower() for g in json.loads(b["genres"] or "[]")]
    subjects = [x.lower() for x in json.loads(b["subjects"] or "[]")]
    found = []
    for sid, g_re, s_re in KIDS_RULES:
        if (g_re and any(re.search(g_re, g) for g in genres)) or (s_re and any(re.search(s_re, x) for x in subjects)):
            found.append(sid)
    dewey = b["dewey"]
    if dewey is not None and not (390 <= dewey < 400 or dewey >= 800) and "conocimientos" not in found:
        found.append("conocimientos")
    if dewey is not None and 920 <= dewey < 930 and "biografias" not in found:
        found.append("biografias")
    fiction = dewey is None or 390 <= dewey < 400 or dewey >= 800
    if fiction and not {"bebes", "album", "primeras-novelas", "rimas"} & set(found) and b["pages"]:
        found.append("album" if b["pages"] <= 48 else "primeras-novelas")
    return found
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


def norm(text):
    text = unicodedata.normalize("NFKD", (text or "").lower()).encode("ascii", "ignore").decode()
    return re.sub(r"\W", "", text)


GENERIC_SUBTITLES = {"novela", "novelas", "cuentos", "relatos", "poesia", "unanovela"}


def same_work(a, b):
    sa, sb = (norm(x["_subtitle_raw"]) for x in (a, b))
    sa, sb = ("" if s in GENERIC_SUBTITLES else s for s in (sa, sb))
    return not sa or not sb or sa.startswith(sb) or sb.startswith(sa)


def edition_rank(b):
    return ("series" in b, "synopsis" in b, "cover" in b, len(b["libraries"]), b["year"] or 0)


def merge_editions(books):
    """The catalogue has one record per edition; show one card per work (same author, title and subtitle)."""
    groups = {}
    for b in books:
        key = (norm(b["title"]), b["authorId"]) if b["authorId"] else (b["id"],)
        clusters = groups.setdefault(key, [])
        for cluster in clusters:
            if all(same_work(b, m) for m in cluster):
                cluster.append(b)
                break
        else:
            clusters.append([b])
    merged = []
    for clusters in groups.values():
        for cluster in clusters:
            cluster.sort(key=edition_rank, reverse=True)
            main = cluster[0]
            if len(cluster) > 1:
                for other in cluster[1:]:
                    for field in ("cover", "synopsis", "synopsisLang", "originalTitle", "subtitle", "pages"):
                        if not main.get(field) and other.get(field):
                            main[field] = other[field]
                ratings = [m["rating"] for m in cluster if "rating" in m]
                if ratings:
                    main["rating"] = max(ratings, key=lambda r: r["count"])
                main["editions"] = [
                    {k: v for k, v in (("id", m["id"]), ("year", m["year"]), ("publisher", m["publisher"]), ("isbn", m["isbn"]),
                                       ("libraries", m["libraries"]), ("catalogUrl", m["catalogUrl"])) if v}
                    for m in sorted(cluster, key=lambda m: -(m["year"] or 0))
                ]
                main["subgenres"] = list(dict.fromkeys(s for m in cluster if m["category"] == main["category"] for s in m["subgenres"]))
                main["libraries"] = sorted({l for m in cluster for l in m["libraries"]})
                main["copies"] = sum(m["copies"] or 0 for m in cluster)
            for m in cluster:
                m.pop("_subtitle_raw", None)
            merged.append(main)
    print(f"editions merged: {len(books)} records -> {len(merged)} books")
    return merged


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
            "publisher": re.sub(r"\s*\[[^\]]*$", "", b["publisher"] or "").strip(" ,:;") or None,
            "pages": b["pages"],
            "isbn": b["isbn"],
            "category": category,
            "subgenres": json.loads(a["subgenres"]) if a and a["subgenres"] and category == "novela"
            else kids_subgenres(b) if category == "infantil" else [],
            "audience": b["audience"],
            "libraries": json.loads(b["libraries"]),
            "copies": b["copies"],
            "catalogUrl": b["url"],
            "_subtitle_raw": b["subtitle"],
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

    books = merge_editions(books)
    if has("synopsis_es"):
        translated = {r["src_hash"]: r["es"] for r in con.execute("select src_hash, es from synopsis_es")}
        for book in books:
            if book.get("synopsis") and book.get("synopsisLang") != "es":
                es = translated.get(hashlib.sha1(book["synopsis"].strip().encode()).hexdigest())
                if es:
                    book["synopsisOriginal"] = book["synopsis"]
                    book["synopsis"] = es

    # Bayesian average: shrink each rating toward the global mean so few votes weigh less.
    rated = [b["rating"] for b in books if "rating" in b]
    if rated:
        prior_mean = sum(r["average"] * r["count"] for r in rated) / sum(r["count"] for r in rated)
        prior_votes = sorted(r["count"] for r in rated)[len(rated) // 2]
        for r in rated:
            v = r["count"]
            r["score"] = round((v * r["average"] + prior_votes * prior_mean) / (v + prior_votes), 3)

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
