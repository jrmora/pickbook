# PickBook

Buscador personal de los libros en español de la Bibliothèque de Québec: tarjetas con portada y sinopsis,
bibliotecas donde está cada libro, categorías, subgéneros de novela, orden de lectura de sagas y páginas de autor.

## Estructura

- `scripts/`: pipeline de datos (Python 3, sin dependencias; usa `curl`).
- `data/catalog.db`: base SQLite de trabajo (fichas, caché HTTP, enriquecimientos). `data/raw/`: fichas recogidas.
- `data/ai/`: lotes y resultados de la clasificación asistida por IA (categoría, subgénero, saga, sinopsis).
- `web/`: app Angular. Lee `web/public/data/{books,authors,meta}.json`.

## Actualizar los datos

1. Lista de libros: feed Atom del catálogo (ver `bibliotheque-quebec-es.db`), completada con
   `python3 scripts/import_feed.py` (todos los libros impresos en español, formatos « Livres » y
   « Livres en caractères normaux », recorridos por tipo de documento × año × biblioteca para no pasar
   el tope de 300 resultados del feed; nuevos IDs en `data/raw/ids-new.json`).
2. Fichas detalladas: el catálogo está detrás de Cloudflare; se recogen desde un navegador real
   (página del catálogo abierta + `scripts/harvest_server.py` en `127.0.0.1:8765` que guarda en `data/raw/`).
3. `python3 scripts/normalize.py` → tabla `book`.
4. `python3 scripts/enrich_openlibrary.py` → portadas, descripciones, valoraciones.
5. `python3 scripts/authors.py` → biografía y foto (Wikidata/Wikipedia) y libros del autor en francés/inglés.
6. `python3 scripts/ai_classify.py prepare`, revisión IA según `data/ai/INSTRUCTIONS.md`, luego `... import`.
   Las sagas verificadas manualmente en `data/ai/series-curated.json` prevalecen sobre la clasificación automática.
7. Sinopsis que no están en español: tras un `build_json.py`, `python3 scripts/import_translations.py prepare`
   genera lotes en `data/translate/in_*.json`, la IA escribe `out_*.json` con la traducción y
   `python3 scripts/import_translations.py import` las guarda en `synopsis_es`
   (la app muestra la traducción y permite leer el original).
8. `python3 scripts/build_json.py` → `web/public/data/`.

Todos los pasos se pueden reanudar (caché en `http_cache`).
Tras enriquecer Open Library y autores, `python3 scripts/enrich_films.py` consulta Wikidata para
relacionar películas con obras identificadas por ISBN y autor, y guarda `data/ai/film-adaptations.json`.
Los lotes consultados se conservan en SQLite; para actualizarlos, elimina la tabla `film_lookup` y
repite la consulta antes de ejecutar `build_json.py`. Wikidata también incluye obras inspiradas, no
solo adaptaciones directas. La cobertura es parcial: no mostrar una película no significa que no exista.
Las correcciones verificadas en `data/ai/books-curated.json` prevalecen para la sinopsis; su portada
de otra edición solo se usa cuando no hay portada para la ficha y se identifica en el detalle.
El exportador también reutiliza portadas de búsquedas de Open Library ya en caché cuando el título y el autor
coinciden y no hay ambigüedad. En las fichas sin portada se puede buscar otra edición en Open Library;
para los resúmenes más cortos que el texto de la biblioteca se enlaza a su ficha.
Algunas fichas infantiles muestran «Temática LGBTI». La fuente revisada se conserva por identidad
de libro en `books-curated.json`. La selección no es exhaustiva: sin etiqueta, el tema se desconoce.
`python3 scripts/search_cover_batches.py` busca portadas alternativas por lotes, conserva los metadatos
de coincidencias en `data/ai/cover-search.json` y puede reanudarse gracias a la caché HTTP. Después se
debe ejecutar `build_json.py` nuevamente. Las imágenes identificadas como marcadores se excluyen mediante
`data/ai/cover-search-excluded.json`.

«Adultos» agrupa novelas y los temas de lectura indicados bajo sus propios subgéneros;
incluye también «Otras novelas y relatos» para novelas sin uno de los cinco géneros principales. Utiliza
el público y las etiquetas existentes del catálogo, que son aproximados; un libro puede aparecer en varios
subgéneros. «Niños» conserva sus subgéneros; Juvenil, Cómic, Poesía y las demás categorías están
disponibles en «Otros temas».
«Psicología y filosofía» se infiere de las materias y la clasificación Dewey, por lo que su cobertura es
aproximada. Los enlaces anteriores por categoría y subgénero siguen funcionando.

## App

Marca los libros con el corazón para añadirlos a « Quiero leer » y utiliza el filtro para ver tu lista.
Esta lista es independiente de las marcas « leído ».

Para sincronizar ambas listas, inicia sesión con la misma cuenta de Google en cada dispositivo. Las
marcas locales se importan al iniciar sesión y se conserva una copia en el navegador. Los cambios
pendientes necesitan conexión: mantén la página abierta hasta que termine la sincronización.
Al cerrar sesión se vuelve a usar la lista local del navegador.

```bash
cd web
npm start            # http://localhost:4200
npx ng test --watch=false
npx ng build
```

## Publicar (Firebase Hosting, plan Spark gratuito, sin Functions)

Proyecto `pickbook-qc` (cuenta jrmora33@gmail.com) → https://pickbook-qc.web.app

```bash
cd web && npx ng build && cd ..
firebase deploy --only hosting --project pickbook-qc --account jrmora33@gmail.com
```

`--account` evita usar otra cuenta conectada en la CLI.
