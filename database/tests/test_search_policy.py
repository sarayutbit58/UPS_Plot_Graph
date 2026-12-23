"""Synthetic evidence classification and connector coverage tests."""

import copy
import unittest

from database.search_policy import DEFAULTS, classify, connector_check


class PolicyTests(unittest.TestCase):
    def test_failure_precedes_gap(self):
        checks = {
            'runtime': dict(enabled=True, status='unknown'),
            'capacityWatts': dict(enabled=True, status='fail'),
        }
        result = classify(checks, {}, True)
        self.assertEqual(('failed', False), (result['decision'], result['visible']))
        self.assertEqual(['runtime'], result['missing'])
        self.assertEqual(['capacityWatts'], result['failed'])
        self.assertTrue(classify(checks, {}, True, True)['visible'])
        checks.pop('capacityWatts')
        self.assertTrue(classify(checks, {}, True)['visible'])
        self.assertFalse(classify(checks, {'runtime': 'required'}, True)['visible'])

    def test_defaults_require_both_capacity_dimensions(self):
        for key in DEFAULTS:
            with self.subTest(key=key):
                checks = {key: dict(enabled=True, status='unknown')}
                result = classify(checks, {}, True)
                self.assertEqual('potential', result['decision'])
                self.assertEqual(key not in ('capacityWatts', 'capacityVa'), result['visible'])
                self.assertEqual([key], result['missing'])

    def test_identity_is_always_checked(self):
        checks = {'runtime': dict(enabled=True, status='pass')}
        for policy in ({}, {'identity': 'off'}, {'identity': 'required'}):
            with self.subTest(policy=policy):
                result = classify(checks, policy, False)
                self.assertEqual('potential', result['decision'])
                self.assertEqual(['identity'], result['missing'])
                self.assertTrue(result['visible'])

    def test_off_preserves_measured_failure_and_missing_evidence(self):
        for status, available in (('unknown', None), ('fail', 22), ('pass', 60)):
            with self.subTest(status=status):
                checks = {'runtime': dict(enabled=True, status=status,
                                          required=60, available=available)}
                original = copy.deepcopy(checks)
                result = classify(checks, {'runtime': 'off'}, True)
                self.assertEqual('potential', result['decision'])
                self.assertEqual(['runtime'], result['skipped'])
                self.assertEqual([], result['missing'])
                self.assertEqual([], result['failed'])
                self.assertTrue(result['visible'])
                self.assertEqual(original, checks)

    def test_disabled_checks_do_not_create_gaps(self):
        checks = {
            'capacityWatts': dict(enabled=True, status='pass'),
            'runtime': dict(enabled=False, status='unknown'),
            'outlets': dict(enabled=False, status='fail'),
        }
        result = classify(checks, {'runtime': 'required', 'outlets': 'off'}, True)
        self.assertEqual(dict(decision='verified', missing=[], failed=[],
                              skipped=[], visible=True), result)

    def test_show_failed_does_not_reveal_required_only_gaps(self):
        checks = {'capacityVa': dict(enabled=True, status='unknown')}
        self.assertFalse(classify(checks, {}, True, True)['visible'])
        checks['runtime'] = dict(enabled=True, status='fail')
        result = classify(checks, {}, True, True)
        self.assertEqual('failed', result['decision'])
        self.assertTrue(result['visible'])
        self.assertEqual(['capacityVa'], result['missing'])

    def test_connector_evidence(self):
        def check(groups):
            return connector_check({'IEC_C14': 2}, groups, {'IEC_C14': 'IEC_C13'})

        group = dict(type='IEC_C13', power='battery', count=1)
        for groups in ([], [group], [dict(group, power='surge')],
                       [dict(group, type='Universal', count=2)]):
            with self.subTest(groups=groups):
                result = check(groups)
                self.assertEqual('unknown', result['status'])
                self.assertIsNone(result['available'])
                self.assertIsNone(result['shortfall'])
                self.assertEqual('connector_coverage_incomplete', result['reason'])
        self.assertEqual('pass', check([dict(group, count=2)])['status'])
        self.assertEqual(2, check([group, group])['available'])

    def test_connector_demand_is_not_multiplied_or_double_counted(self):
        groups = [dict(type='IEC_C13', power='battery', count=2)]
        mapping = {'A': 'IEC_C13', 'B': 'IEC_C13'}
        result = connector_check({'A': 2, 'B': 1}, groups, mapping)
        self.assertEqual(3, result['required'])
        self.assertEqual('unknown', result['status'])
        self.assertEqual('pass', connector_check({'A': 1, 'B': 1}, groups, mapping)['status'])

    def test_mixed_connectors_need_each_matching_type(self):
        mapping = {'IEC_C14': 'IEC_C13', 'IEC_C20': 'IEC_C19'}
        demand = {'IEC_C14': 1, 'IEC_C20': 1}
        groups = [dict(type='IEC_C13', power='battery', count=4)]
        self.assertEqual('unknown', connector_check(demand, groups, mapping)['status'])
        groups.append(dict(type='IEC_C19', power='battery', count=1))
        self.assertEqual('pass', connector_check(demand, groups, mapping)['status'])

    def test_complete_connector_inventory_can_prove_failure(self):
        groups = [dict(type='IEC_C13', power='battery', count=1),
                  dict(type='IEC_C19', power='battery', count=1)]
        result = connector_check({'IEC_C14': 2}, groups, {'IEC_C14': 'IEC_C13'},
                                 complete=True)
        self.assertEqual('fail', result['status'])
        self.assertEqual(1, result['available'])
        self.assertEqual(1, result['shortfall'])

    def test_no_connector_demand_is_disabled(self):
        result = connector_check({}, [], {})
        self.assertFalse(result['enabled'])
        self.assertEqual(0, result['required'])
        self.assertEqual('pass', result['status'])


if __name__ == '__main__':
    unittest.main()
