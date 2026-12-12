import json
import subprocess
import unittest
from unittest.mock import patch

from enrich_films import fetch_batch


class FilmLookupTest(unittest.TestCase):
    @patch("enrich_films.subprocess.run")
    def test_extracts_only_valid_results_and_keeps_empty_matches(self, run):
        run.return_value.stdout = json.dumps({"results": {"bindings": [{
            "ol": {"value": "OL1W"},
            "author": {"value": "http://www.wikidata.org/entity/Q2"},
            "work": {"value": "http://www.wikidata.org/entity/Q3"},
            "film": {"value": "http://www.wikidata.org/entity/Q4"},
            "filmLabel": {"value": "Película"},
            "released": {"value": "1993-06-11T00:00:00Z"},
        }]}})
        result = fetch_batch([("OL1W", "Q2"), ("OL5W", "Q6")])
        self.assertEqual(result[("OL1W", "Q2")], [
            {"id": "Q4", "title": "Película", "work": "Q3", "year": 1993},
        ])
        self.assertEqual(result[("OL5W", "Q6")], [])

    @patch("enrich_films.subprocess.run", side_effect=subprocess.CalledProcessError(22, "curl"))
    def test_network_failure_is_not_cached_as_no_film(self, run):
        with self.assertRaises(subprocess.CalledProcessError):
            fetch_batch([("OL1W", "Q2")])


if __name__ == "__main__":
    unittest.main()
