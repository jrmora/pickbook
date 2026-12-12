import json
import sqlite3
import unittest

from build_json import (
    apply_cached_cover, apply_curated_book, apply_curated_series, apply_films, browse_filters, cached_cover_index,
    has_psychology_or_philosophy, merge_editions,
)


class BrowseFiltersTest(unittest.TestCase):
    def test_novel_can_appear_in_multiple_genres_and_legacy_category(self):
        book = {"category": "novela", "subgenres": ["historica", "thriller", "policiaca"]}
        self.assertEqual(browse_filters(book), ["novela-historica", "misterio-thriller", "novela"])
        self.assertNotIn("contemporanea", browse_filters(book))

    def test_other_categories_remain_accessible(self):
        self.assertEqual(browse_filters({"category": "infantil", "subgenres": ["aventura"]}), ["infantil"])
        self.assertEqual(browse_filters({"category": "ciencia", "subgenres": []}),
                         ["historia-divulgacion", "ciencia"])
        self.assertEqual(browse_filters({"category": "bienestar", "subgenres": [], "_psychology": True}),
                         ["desarrollo-personal", "psicologia-filosofia", "bienestar"])

    def test_psychology_uses_subjects_or_dewey_not_unrelated_books(self):
        self.assertTrue(has_psychology_or_philosophy({"dewey": 150, "subjects": "[]"}))
        self.assertTrue(has_psychology_or_philosophy({"dewey": None, "subjects": '["Philosophie"]'}))
        self.assertFalse(has_psychology_or_philosophy({"dewey": 133, "subjects": "[]"}))
        self.assertFalse(has_psychology_or_philosophy({"dewey": None, "subjects": '["Cookbooks"]'}))

    def test_merged_editions_keep_psychology_evidence(self):
        common = {"title": "Title", "authorId": "author", "_subtitle_raw": None,
                  "year": 2022, "publisher": "Publisher", "isbn": "123", "libraries": [],
                  "copies": 1, "catalogUrl": "", "category": "ensayo", "subgenres": []}
        books = [{**common, "id": "1", "synopsis": "Summary", "_psychology": False},
                 {**common, "id": "2", "_psychology": True}]
        merged = merge_editions(books)[0]
        self.assertIn("psicologia-filosofia", browse_filters(merged))


class CachedCoverTest(unittest.TestCase):
    def test_only_unique_matching_work_is_used(self):
        con = sqlite3.connect(":memory:")
        con.execute("create table http_cache(url text, status int, body text)")
        docs = [
            {"title": "Una historia", "author_name": ["Autora Ejemplo"], "key": "/works/OL1W", "cover_i": 42},
            {"title": "Otro relato", "author_name": ["Autora Ejemplo"], "key": "/works/OL2W", "cover_i": 43},
            {"title": "Otro relato", "author_name": ["Autora Ejemplo"], "key": "/works/OL3W"},
        ]
        con.execute("insert into http_cache values (?, 200, ?)",
                    ("https://openlibrary.org/search.json?q=test", json.dumps({"numFound": len(docs), "docs": docs})))
        index = cached_cover_index(con)
        book = {"title": "Una historia", "authorName": "Autora Ejemplo"}
        apply_cached_cover(book, None, None, index)
        self.assertEqual(book["coverSource"], "https://openlibrary.org/works/OL1W")
        self.assertTrue(book["coverAlternative"])

        ambiguous = {"title": "Otro relato", "authorName": "Autora Ejemplo"}
        apply_cached_cover(ambiguous, None, None, index)
        self.assertNotIn("cover", ambiguous)
        volume = {"title": "Una historia", "authorName": "Autora Ejemplo"}
        apply_cached_cover(volume, "Volumen 2", None, index)
        self.assertNotIn("cover", volume)

    def test_incomplete_cached_search_cannot_select_a_cover(self):
        con = sqlite3.connect(":memory:")
        con.execute("create table http_cache(url text, status int, body text)")
        doc = {"title": "Una historia", "author_name": ["Autora Ejemplo"],
               "key": "/works/OL1W", "cover_i": 42}
        con.execute("insert into http_cache values (?, 200, ?)",
                    ("https://openlibrary.org/search.json?q=test", json.dumps({"numFound": 2, "docs": [doc]})))
        book = {"title": "Una historia", "authorName": "Autora Ejemplo"}
        apply_cached_cover(book, None, None, cached_cover_index(con))
        self.assertNotIn("cover", book)

    def test_saved_matches_work_without_http_cache(self):
        index = cached_cover_index(None, [
            {"title": "Una historia", "author_name": ["Autora Ejemplo"],
             "key": "/works/OL1W", "cover_i": 42},
        ])
        book = {"title": "Una historia", "authorName": "Autora Ejemplo"}
        apply_cached_cover(book, None, None, index)
        self.assertEqual(book["cover"], "https://covers.openlibrary.org/b/id/42-M.jpg")

    def test_known_placeholder_is_not_used(self):
        index = cached_cover_index(None, [
            {"title": "Una historia", "author_name": ["Autora Ejemplo"],
             "key": "/works/OL1W", "cover_i": 42},
        ], {42})
        book = {"title": "Una historia", "authorName": "Autora Ejemplo"}
        apply_cached_cover(book, None, None, index)
        self.assertNotIn("cover", book)


class CuratedBookTest(unittest.TestCase):
    def test_film_data_validates_identity_and_merges_edition_results(self):
        film = {"id": "Q1", "title": "Film", "work": "Q2", "year": 1993}
        other_film = {"id": "Q3", "title": "Other", "work": "Q2"}
        common = {"title": "Title", "authorId": "author", "_subtitle_raw": None,
                  "year": 2022, "publisher": "Publisher", "isbn": "123", "libraries": [],
                  "copies": 1, "catalogUrl": "", "category": "novela", "subgenres": []}
        main = {**common, "id": "1", "synopsis": "Summary", "films": [film]}
        edition = {**common, "id": "2"}
        data = {"2": {"authorId": "author", "isbn": "123", "films": [film, other_film]}}
        apply_films(edition, data)
        self.assertEqual(merge_editions([main, edition])[0]["films"], [film, other_film])
        with self.assertRaises(ValueError):
            apply_films({**edition, "isbn": "other"}, data)

    def test_curated_childrens_topic_follows_verified_identity_and_merged_editions(self):
        source = {"name": "Publisher", "url": "https://example.com/book"}
        curated = {"2": {"authorId": "author", "isbn": "123", "lgbtiSource": source}}
        common = {"title": "Title", "authorId": "author", "_subtitle_raw": None,
                  "year": 2022, "publisher": "Publisher", "isbn": "123", "libraries": [],
                  "copies": 1, "catalogUrl": "", "category": "infantil", "subgenres": []}
        main = {**common, "id": "1", "synopsis": "Summary"}
        edition = {**common, "id": "2"}
        apply_curated_book(edition, curated)
        self.assertEqual(merge_editions([main, edition])[0]["lgbtiSource"], source)
        adult = {**common, "id": "2", "category": "novela"}
        apply_curated_book(adult, curated)
        self.assertNotIn("lgbtiSource", adult)
        with self.assertRaises(ValueError):
            apply_curated_book({**edition, "authorId": "other"}, curated)

    def test_curated_data_and_existing_cover(self):
        curated = {"1": {"authorId": "author", "isbn": "123", "synopsis": "Summary",
                         "cover": {"id": 42, "edition": "OL42M"}}}
        book = {"id": "1", "authorId": "author", "isbn": "123"}
        apply_curated_book(book, curated)
        self.assertEqual(book["synopsis"], "Summary")
        self.assertEqual(book["synopsisLang"], "es")
        self.assertEqual(book["cover"], "https://covers.openlibrary.org/b/id/42-M.jpg")
        self.assertEqual(book["coverSource"], "https://openlibrary.org/books/OL42M")
        self.assertTrue(book["coverAlternative"])

        book = {"id": "1", "authorId": "author", "isbn": "123", "cover": "exact"}
        apply_curated_book(book, curated)
        self.assertEqual(book["cover"], "exact")
        self.assertNotIn("coverAlternative", book)

    def test_rejects_mismatched_identity(self):
        with self.assertRaises(ValueError):
            apply_curated_book({"id": "1", "authorId": "other", "isbn": "123"},
                               {"1": {"authorId": "author", "isbn": "123"}})

    def test_merged_cover_keeps_its_provenance(self):
        common = {"title": "Title", "authorId": "author", "_subtitle_raw": None,
                  "year": 2022, "publisher": "Publisher", "isbn": "123", "libraries": [],
                  "copies": 1, "catalogUrl": "", "category": "novela", "subgenres": []}
        books = [
            {**common, "id": "1", "series": {"name": "Series"}, "synopsis": "Summary"},
            {**common, "id": "2", "cover": "cover", "coverAlternative": True, "coverSource": "source"},
        ]
        merged = merge_editions(books)
        self.assertEqual(merged[0]["cover"], "cover")
        self.assertEqual(merged[0]["coverSource"], "source")
        self.assertTrue(merged[0]["coverAlternative"])


class CuratedSeriesTest(unittest.TestCase):
    def test_curated_order_and_edition_ids_override_classification(self):
        books = [
            {"id": "main", "authorId": "author", "editions": [{"id": "old"}],
             "series": {"name": "Wrong", "position": 9}, "_before": []},
            {"id": "later", "authorId": "author"},
        ]
        curated = [{
            "name": "Series", "authorId": "author", "source": "https://example.com",
            "works": [
                {"title": "Missing"},
                {"title": "Second", "bookIds": ["old"]},
                {"title": "Third", "bookIds": ["later"]},
            ],
        }]

        apply_curated_series(books, curated)

        self.assertEqual(books[0]["series"]["position"], 2)
        self.assertEqual(books[1]["series"]["position"], 3)
        self.assertEqual(books[0]["series"]["works"][1]["bookId"], "main")
        self.assertNotIn("bookId", books[0]["series"]["works"][0])
        self.assertEqual(books[1]["_before"], ["Missing", "Second"])

    def test_rejects_a_book_by_another_author(self):
        books = [{"id": "1", "authorId": "different"}]
        curated = [{"name": "Series", "authorId": "author", "source": "",
                    "works": [{"title": "Book", "bookIds": ["1"]}]}]
        with self.assertRaises(ValueError):
            apply_curated_series(books, curated)


if __name__ == "__main__":
    unittest.main()
