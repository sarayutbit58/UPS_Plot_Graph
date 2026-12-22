"""Evidence decisions and visibility rules for opt-in catalog exploration."""

from collections import Counter


DEFAULTS = {
    'capacityWatts': 'required',
    'capacityVa': 'required',
    'outlets': 'allowUnknown',
    'runtime': 'allowUnknown',
    'connectors': 'allowUnknown',
}


def classify(checks, policy, identity, show_failed=False):
    """Classify active requirements without changing the underlying evidence."""
    rules = {key: policy.get(key, default) for key, default in DEFAULTS.items()}
    missing = [] if identity else ['identity']
    failed, skipped = [], []
    for key, check in checks.items():
        if not check['enabled']:
            continue
        if rules[key] == 'off':
            skipped.append(key)
        elif check['status'] == 'fail':
            failed.append(key)
        elif check['status'] != 'pass':
            missing.append(key)
    decision = 'failed' if failed else 'potential' if missing or skipped else 'verified'
    blocked = any(rules.get(key) == 'required' for key in missing)
    return {
        'decision': decision,
        'missing': missing,
        'failed': failed,
        'skipped': skipped,
        'visible': show_failed if failed else not blocked,
    }


def connector_check(demand, groups, mapping, *, complete=False):
    """Match specified plugs against verified battery outlets only.

    An incomplete inventory can prove sufficient coverage but cannot prove
    a shortage. Multiple plug names sharing an outlet draw from one pool.
    """
    needed = Counter()
    for plug, quantity in demand.items():
        needed[mapping[plug]] += quantity
    available = Counter()
    for group in groups:
        if group['power'] == 'battery':
            available[group['type']] += group['count']
    required = sum(needed.values())
    matched = sum(min(quantity, available[kind]) for kind, quantity in needed.items())
    sufficient = matched == required
    known = sufficient or complete
    return {
        'enabled': required > 0,
        'required': required,
        'available': matched if known else None,
        'status': 'pass' if sufficient else 'fail' if complete else 'unknown',
        'shortfall': required - matched if known else None,
        'reason': None if sufficient else (
            'connector_shortfall' if complete else 'connector_coverage_incomplete'),
    }
