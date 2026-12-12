import unittest
from unittest.mock import patch

from search_cover_batches import batches, eligible, fetch_batch, search_url


class CoverBatchTest(unittest.TestCase):
    def test_batches_remain_bounded_and_exclude_volumes(self):
        books = [{"id": str(i), "title": f"Una historia {i}", "authorName": "Autora Ejemplo"} for i in range(45)]
        groups = list(batches(books))
        self.assertEqual(sum(map(len, groups)), len(books))
        self.assertTrue(all(len(group) <= 20 and len(search_url(group)) <= 1800 for group in groups))
        self.assertFalse(eligible({**books[0], "subtitle": "Volumen 2"}))
        self.assertFalse(eligible({**books[0], "series": {"position": 2}}))

    @patch("search_cover_batches.time.sleep")
    @patch("search_cover_batches.get_json")
    def test_splits_truncated_results_and_surfaces_http_failures(self, get_json, _sleep):
        books = [{"id": "1", "title": "Una historia", "authorName": "Autora Ejemplo"},
                 {"id": "2", "title": "Otro relato", "authorName": "Autora Ejemplo"}]
        get_json.side_effect = [(200, {"numFound": 101, "docs": []}),
                                (200, {"numFound": 1, "docs": [
                                    {"key": "/works/OL1W", "title": "Una historia",
                                     "author_name": ["Autora Ejemplo"], "cover_i": 42}]}),
                                (200, {"numFound": 0, "docs": []})]
        self.assertEqual(fetch_batch(None, books)[0]["cover_i"], 42)
        get_json.side_effect = None
        get_json.return_value = (429, None)
        with self.assertRaises(RuntimeError):
            fetch_batch(None, books)


if __name__ == "__main__":
    unittest.main()
