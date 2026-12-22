import json
import sqlite3
import tempfile
import unittest
from pathlib import Path
from database.tests.test_verified_optimizer_contract import model, SCHEMA
from database.catalog_search import search_catalog

class ReleaseTests(unittest.TestCase):
    def test_public_decisions(self):
        with tempfile.TemporaryDirectory() as root:
            path = Path(root) / 'sample.sqlite3'
            seed(path)
            req = dict(requiredWatts=200, requiredVa=250, requiredOutlets=2,
                       runtimeRequirementMinutes=10, plugDemand={'IEC_C14':2})
            def rows(**kw):
                result = search_catalog(path, dict(req, **kw), curve_catalog=[])
                return result['models']
            self.assertEqual([1], [m['productId'] for m in rows(mode='strict')])
            self.assertEqual([(1,'verified'),(2,'potential')],
                [(m['productId'],m['decision']) for m in rows(mode='explore')])
            failed = rows(mode='explore',showFailed=True)[-1]
            self.assertEqual((3,'failed'),(failed['productId'],failed['decision']))
            self.assertIn('runtime', failed['missing'])
            self.assertIn('capacityWatts', failed['failed'])

def seed(path: Path) -> None:
    path.touch(exist_ok=False)
    db = sqlite3.connect(path)
    try:
        with db:
            db.executescript(SCHEMA)
            for i in (1, 2, 3):
                x = model()
                sku = f'MOCK-UPS-{i}'
                x.update(id=i, model=sku, sku=sku, manufacturer_sku=sku)
                if i != 1:
                    x['battery_configurations'] = []
                if i == 3:
                    x['rating_w'] = 150
                db.execute('INSERT INTO published_models VALUES(?,?,?,?,?,?,?,?)',
                    (i,'APC',sku,sku,x['rating_w'],900,4,json.dumps(x)))
    finally:
        db.close()
