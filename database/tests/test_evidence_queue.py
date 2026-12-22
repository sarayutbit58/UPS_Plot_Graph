import unittest
from database.evidence_queue import queue

class QueueTests(unittest.TestCase):
    def test_no_private_fields(self):
        p = dict(id=1, manufacturer='APC', sku='TEST', model='TEST',
                 bundle_identity_unverified=True, prices=[{'amount':'123'}])
        result = queue([p,dict(p,id=2,non_ups_reason='rack')])
        self.assertEqual(len(result),1)
        self.assertTrue(result[0]['hold'])
        self.assertEqual(set(result[0]),{'id','missing','hold'})

    def test_price_mutation_is_rejected(self):
        from database.evidence_queue import audit
        old = {'id':1,'prices':[{'amount':'100'}]}
        with self.assertRaises(ValueError):
            audit([old],[dict(old,prices=[])],{1})
        self.assertEqual(audit([old],[dict(old,rating_w_verified=True)],{1},allowed_fields={1:{"rating_w_verified"}}),{1})

    def test_guard(self):
        from database.evidence_queue import audit
        base = dict(id=1, bundle_identity_unverified=True)
        for update, fields in [({'bundle_identity_unverified':False}, {'bundle_identity_unverified'}),
                               ({'prices':[1]}, {'prices'}), ({'identity_verified':True}, set())]:
            with self.assertRaises(ValueError):
                audit([base], [dict(base, **update)], {1}, allowed_fields={1:fields})
        with self.assertRaises(ValueError):
            audit([base, base], [dict(base)], set())
        with self.assertRaises(ValueError):
            audit([base], [base], set())
