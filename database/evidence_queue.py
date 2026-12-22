from .recommendation_engine import (_verified_identity, _verified_rating,
    _verified_battery_outlet_count, _verified_runtime_curves)
from .verified_evidence import has_unverified_bundle

def queue(inventory):
    rows = []
    for p in inventory:
        if p.get('non_ups_reason'):
            continue
        facts = dict(identity=_verified_identity(p), watts=_verified_rating(p,'rating_w'),
                     va=_verified_rating(p,'rating_va'),
                     outlets=_verified_battery_outlet_count(p), runtime=_verified_runtime_curves(p))
        missing = [k for k,v in facts.items() if not v]
        hold = bool(has_unverified_bundle(p) or p.get('manufacturer_conflicts'))
        if missing or hold:
            rows.append(dict(id=p['id'], missing=missing, hold=hold))
    return sorted(rows,key=lambda r:(r['hold'],len(r['missing']),r['id']))

def audit(before, after, approved, *, allowed_fields=None):
    """Compare independent decoded snapshots before the publisher preservation check."""
    if before is after or {id(x) for x in before} & {id(x) for x in after}:
        raise ValueError('independent snapshots required')
    if any(type(x.get('id')) is not int or x['id'] <= 0 for x in [*before, *after]):
        raise ValueError('invalid ID')
    if any(type(i) is not int for i in approved):
        raise ValueError('invalid approved ID')
    allowed_fields = allowed_fields or {}
    a,b = ({p['id']:p for p in rows} for rows in (before,after))
    if len(a)!=len(before) or len(b)!=len(after) or a.keys()!=b.keys():
        raise ValueError('changed IDs')
    changed = {i for i in a if a[i]!=b[i]}
    if changed != approved:
        raise ValueError('unexpected change set')
    protected = ('prices','estimated_cost','evidence','manufacturer','sku','model')
    for i in changed:
        fields = {k for k in a[i].keys() | b[i].keys()
                  if k not in a[i] or k not in b[i] or a[i][k] != b[i][k]}
        if fields != set(allowed_fields.get(i, ())):
            raise ValueError('unexpected fields')
        if any(a[i].get(k)!=b[i].get(k) for k in protected):
            raise ValueError('protected fields changed')
        if has_unverified_bundle(a[i]) and not has_unverified_bundle(b[i]):
            raise ValueError('quarantine removed')
    return changed
