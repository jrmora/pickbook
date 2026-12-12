# PickBook AI review — instructions

You classify Spanish-language books held by the Bibliothèque de Québec. Input: one JSON object per line.
Keys: id, t=title, st=subtitle, a=author, y=year of this edition, orig=original title, ser=series/collection from catalogue
(may be a publisher collection, NOT a saga), g=genre terms, s=subject terms, dewey, rule=rule-based category guess (may be wrong
or missing), aud=adult|teen|child, abs=catalogue abstract (fr/es/en), toc=contents.

For EVERY input line output one object:
{"id": "...", "category": "...", "subgenres": [...], "saga": null | {...}, "synopsis": null | "...", "confidence": "high|medium|low"}

## category (exactly one)
novela (adult fiction: novels, short stories — the "nightstand" set), juvenil (fiction for teens/young readers 10-17),
comic (comics, manga, graphic novels), poesia (poetry and theatre), biografia (biographies, memoirs, testimonies),
ensayo (essays, literary criticism, philosophy for general readers), historia (history, politics, society, current affairs,
geography), ciencia (science, nature, technology), bienestar (psychology, health, self-help, parenting), practica (cooking,
travel guides, crafts, sports, hobbies), arte (art, music, film, photography), religion, idiomas (language learning,
dictionaries), infantil (picture books, early readers, children non-fiction), referencia (encyclopedias, reference).
Use your knowledge of the actual book/author; "rule" is only a hint. Classic adult novels (Cervantes, García Márquez…) → novela.

## subgenres (only when category = novela; 1 to 3, most specific first)
policiaca (crime, detective, police procedural, noir), thriller (suspense, psychological thriller, espionage),
historica, romantica, fantasia, ciencia-ficcion, terror (horror, supernatural mystery), aventura, literaria (literary
contemporary fiction), clasicos (pre-1950 canonical works), relatos (short story collections), humor,
social (family saga, social/realist drama). Empty list for other categories.

## saga (only for NARRATIVE series where reading order matters or same recurring characters; e.g. Harry Bosch, Los Ravenel,
Fundación, El cementerio de los libros olvidados, Tintín, Millennium, Inspector Pendergast…)
{"name": "common Spanish name of the series, no 'Saga'/'Serie' prefix, consistent across volumes",
 "pos": reading position number of THIS book (publication order unless the author recommends otherwise),
 "total": total number of books in the series if known else null,
 "before": ["ordered Spanish titles of ALL earlier books in the series (titles in Spanish if a Spanish edition exists)"],
 "note": "one short Spanish sentence, e.g. 'Cada caso se resuelve en el libro, pero la vida del detective avanza.' or null"}
Publisher collections (Letras hispánicas, Éxitos, Narrativa hispánica, Austral, Jet…) are NOT sagas → saga null.
Omnibus volumes (e.g. 'Trilogía de la Fundación') → saga with pos of the first contained book and a note.
Do not invent: if you are not sure a series exists or of the position, set saga null or lower confidence.
data/ai/sagas.txt lists saga names already used ("name | author | total"): when a book belongs to one of them, reuse the
exact name so all volumes group together.

## synopsis (Spanish, 2–3 sentences, NO spoilers)
- If "abs" is present: faithfully condense/translate it into Spanish.
- Else only if you really know this specific book: write it from knowledge.
- Otherwise null. Never invent plot details.

## confidence
high = you know the book; medium = inferred from metadata; low = guess.

Write ONLY a JSON array (valid JSON, UTF-8, no comments) to the output file given in your task. Every input id must appear once.
