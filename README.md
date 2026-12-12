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
7. Sinopsis que no están en español: tras un `build_json.py`, `python3 scripts/import_translations.py prepare`
   genera lotes en `data/translate/in_*.json`, la IA escribe `out_*.json` con la traducción y
   `python3 scripts/import_translations.py import` las guarda en `synopsis_es`
   (la app muestra la traducción y permite leer el original).
8. `python3 scripts/build_json.py` → `web/public/data/`.

Todos los pasos se pueden reanudar (caché en `http_cache`).

## App

Para sincronizar « leído », inicia sesión con la misma cuenta de Google en cada dispositivo. Las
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
