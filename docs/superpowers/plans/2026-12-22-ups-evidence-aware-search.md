# UPS Evidence-Aware Search Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ทำให้ผู้ใช้พบรุ่นที่ผ่านข้อจำกัดที่ทราบและเห็นข้อที่ยังต้องตรวจ โดยไม่มีรุ่นข้อมูลไม่ครบหลุดเข้าแผนยืนยัน

**Architecture:** เพิ่ม policy แบบเลือกใช้ใน API ค้นหาเดิม ประเมินหลักฐานรายเกณฑ์ก่อนจัดลำดับและแบ่งหน้า แยกการประมาณและแผนทดลองออกจาก optimizer รวมทั้งแยกงานข้อมูล OEM ไปใช้ staging เดิม

**Tech Stack:** Python 3.11, unittest, SQLite, Turso, JavaScript, Node test runner, HTML, Render

**Spec:** [ข้อกำหนดคู่แผน](../specs/2026-12-22-ups-evidence-aware-search.md)

## Global Constraints

- ใช้ Python 3.11 ผ่าน uv และ Node.js ที่ติดตั้งแล้ว ไม่เพิ่ม dependency หรือบริการเสียเงิน
- คงสองโหมด พื้นฐานและ Enterprise ใช้ภาษาไทยเป็นหลัก
- คงสูตรเดิม PF 0.8 และเผื่อกำลัง 20% ตามค่าเริ่มต้น คิดจำนวนเครื่องและปลั๊กเพียงครั้งเดียว
- ข้อมูลไม่ทราบไม่มีค่าเท่ากับศูนย์ ค่าประมาณไม่มีสิทธิ์ทำให้ผลผ่าน
- ใช้ราคาที่ล็อกอินแล้วเท่านั้น เทียบ THB ก่อน VAT ตาม database/price_policy.py เดิม ห้ามเก็บราคาและ secret ใน Git, log หรือ fixture จริง
- เก็บหลักฐานแยก SKU ภูมิภาค ชุดแบตเตอรี่และ KIT ห้ามปลดกักกันหรือรวมข้อเสนอด้วยชื่อ
- ใช้คนทำงานหนึ่งรายจนกว่าผู้ใช้จะเลือกหลาย agent แยกการปล่อยโค้ดจากการเขียน Turso Free

---

## จุดเริ่มต้นและไฟล์รับผิดชอบ

อ่าน README.md และ database/cloud.md ก่อนเริ่ม อ้างบรรทัด ณ 5659564 ให้ค้นชื่อฟังก์ชันอีกครั้งเมื่อเปลี่ยน commit

| ชุด | สร้าง | แก้และขอบเขต |
|---|---|---|
| A1–A3 | database/search_policy.py, database/tests/test_search_policy.py | database/catalog_search.py:103–287 เงื่อนไขและลำดับ, database/tests/test_catalog_search.py, database/tests/test_cloud_api.py |
| A4 | ไม่มี | catalog.js:19–45,238–406, index.html:882–884,1732–1930 และส่วน catalogWorkspace, test/catalog.test.cjs |
| B1 | ไม่มี | อ่าน calculations.js:340–364 ใช้สูตรผ่าน export เดิม, catalog.js, index.html:1463–1520, test/catalog.test.cjs |
| B2–B3 | ไม่มี | optimization.js:148–335, optimization.test.js, index.html และ catalog.js ทดสอบสัญญาเดิมของ database/optimization_engine.py:581 โดยไม่แก้ optimizer |
| C1–C2 | database/evidence_queue.py, database/tests/test_evidence_queue.py | database/cloud.md และ README.md สำหรับขั้นตอนจริง ใช้ stage_verified_catalog.py, verified_evidence.py, publish_turso.py โดยไม่ลดข้อป้องกัน |

ข้อมูลตั้งต้นจากการทดสอบครั้งก่อน 252 ระเบียน แสดง 248 ยืนยัน W/VA 127 มีช่องสำรอง 25 มีกราฟ 36 พร้อมจัดสรร 16 ตัวเลขนี้เป็นประวัติ ไม่ใช่ assertion ถาวรหรือจำนวน SKU ไม่ซ้ำ

พบจากโค้ดว่า strict ทิ้งทุกสถานะที่ไม่ใช่ matches ส่วน nearby ใช้ includeUnknown และ tolerance ร่วมกัน โดยเลือก unknown ก่อน failures จึงบังเหตุผลที่ตกจริงได้ การกรองงบเกิดก่อนตรวจสเปก และการพับชื่ออยู่หลังแบ่งหน้าที่ฝั่งเว็บ ตัวเลขผลลัพธ์เป็นจำนวนระเบียน พฤติกรรมนี้ไม่ใช่หลักฐานว่าทุกการค้นหาว่างเกิดจากข้อมูลขาด

## ลำดับและขอบเขตการปล่อย

A1 → A2 → A3 → A4 เป็น PR ค้นหา เปิดใช้ UI หลัง API รองรับเท่านั้น B1 แยกจาก B2 → B3 ใช้ PR แยกได้ C1 → C2 ทำบนสำเนาโดยไม่ต้องรอ UI ห้าม deploy หรือเขียนฐานในขั้นเขียนแผน

```powershell
git status --short --branch
git log -1 --oneline
$py = uv python find --no-project 3.11
& $py -m unittest discover -s database/tests
node --test
```
บันทึกผลตั้งต้นและข้อผิดพลาดเดิมก่อนเริ่ม แยก branch ด้วย git switch -c feat/evidence-search จาก main ที่ตรวจแล้ว ห้ามทับไฟล์ที่ผู้ใช้แก้ค้างไว้ ทุกชุดให้ใช้เฉพาะไฟล์ในรายการ commit ของงานนั้น

## สัญญาผลค้นหา

เพิ่ม mode=explore แบบ opt-in คง default API strict สำหรับ request รุ่นเก่า คงโครงสร้าง status เดิมใน strict/nearby สำหรับ explore ให้เพิ่ม decision เป็น verified, potential, failed และคืน status เป็น matches, unknown, nearby ตามลำดับ ใช้ decision เป็นข้อความหลัก เงื่อนไขต่อไปนี้เป็นข้อเสนอสำหรับการพัฒนา

| เกณฑ์ | ค่าเริ่มต้น | เมื่อข้อมูลขาด | เมื่อไม่ผ่าน |
|---|---|---|---|
| capacityWatts, capacityVa | required | กันไว้ในจำนวนซ่อน | failed |
| outlets, runtime, connectors | allowUnknown | potential | failed |
| identity | allowUnknown ล็อก | potential ห้ามรับรอง | ไม่รวมชุดกักกันในแผน |
| manufacturer, query | ตามที่ระบุ | ไม่เติมยี่ห้อเอง | ตัดก่อนนับ |
| expansion | any หรือ supported | เมื่อเลือก supported ต้องยืนยัน | ตัดเมื่อไม่รองรับ |
| maxPriceTHB | ว่าง | มีงบแล้วตัดพร้อมเหตุผล | ตัดเมื่อเกินงบ |
| topology | any | เลือกชนิดแล้วใช้เฉพาะหลักฐานตรงรุ่น | ห้ามเดาจากชื่อ |

required = ต้องมีหลักฐาน, allowUnknown = ยังแสดงเมื่อขาด, off = ไม่ใช้คัดออก แต่แสดงว่าไม่ได้ตรวจและไม่ให้ผ่านครบเมื่อมีความต้องการอยู่ ข้อมูลที่ยืนยันว่าตกต้องอยู่ใน failed แม้เกณฑ์อื่นไม่ทราบ ถ้าปิดเกณฑ์ที่ตกให้แสดงค่าจริงพร้อมคำเตือน ห้ามเปลี่ยนผล optimizer ตามสวิตช์ค้นหา

ตัวอย่าง request ที่ต้องใช้ทดสอบทั้ง API และ UI

```json
{"mode":"explore","requiredWatts":200,"requiredVa":250,"headroomPercent":20,"requiredOutlets":2,"runtimeRequirementMinutes":60,"policy":{"capacityWatts":"required","capacityVa":"required","runtime":"allowUnknown","outlets":"allowUnknown","connectors":"allowUnknown"},"plugDemand":{"IEC_C14":2},"showFailed":false,"page":1,"pageSize":25}
```
W/VA ขั้นต่ำ 240/300 แต่กราฟใช้งานที่ 200 W เท่านั้น ห้ามบวก Forecast หรือเผื่อกำลังซ้ำ หากเป็นโหลดหลายเครื่อง ผลค้นหานี้หมายถึง UPS เดี่ยวรับโหลดรวมเท่านั้น การเลือกหลายเครื่องต้องใช้โหลดจริงของแต่ละเครื่องจาก optimizer

### Task A1 — แยกความจริงออกจากการมองเห็น

**Files:** `database/search_policy.py`, `database/tests/test_search_policy.py`

**Interfaces:** Consumes checks จาก _check เพิ่ม enabled:bool, policy:dict และ identity:bool ผล classify(checks, policy, identity, show_failed=False) เป็น dict ของ decision, missing, failed, skipped, visible

- [ ] **1. เขียนกรณีทดสอบก่อน** ในไฟล์ทดสอบที่ระบุ ใช้ fixture สังเคราะห์เท่านั้น

```python
import unittest
from database.search_policy import classify

class PolicyTests(unittest.TestCase):
    def test_failure_precedes_gap(self):
        checks = {'runtime': dict(enabled=True, status='unknown'),
                  'capacityWatts': dict(enabled=True, status='fail')}
        result = classify(checks, {}, True)
        self.assertEqual((result['decision'], result['visible']), ('failed', False))
        self.assertEqual(result['missing'], ['runtime'])
        checks.pop('capacityWatts')
        self.assertTrue(classify(checks, {}, True)['visible'])
        self.assertFalse(classify(checks, {'runtime':'required'}, True)['visible'])
```

- [ ] **2. รันให้เห็นข้อผิดพลาด** `& $py -m unittest database.tests.test_search_policy` คาดว่า ยังไม่มีโมดูล search_policy
- [ ] **3. เพิ่มตรรกะหลัก** ตามโค้ดต่อไปนี้ในจุดที่ระบุ

```python
DEFAULTS = dict(capacityWatts='required', capacityVa='required',
                outlets='allowUnknown', runtime='allowUnknown', connectors='allowUnknown')

def classify(checks, policy, identity, show_failed=False):
    rules = {**DEFAULTS, **policy}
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
    return dict(decision=decision, missing=missing, failed=failed, skipped=skipped,
                visible=show_failed if failed else not blocked)
```

- [ ] **4.** ตรวจเพิ่มเมื่อ identity เป็น False และทุกเกณฑ์ผ่าน ต้อง potential บังคับตรวจ identity เสมอ เมื่อไม่มีโหลดให้ API ใส่เหตุผล load_not_specified และจำกัดผลเป็น potential
- [ ] **5.** ทดสอบ off กับกราฟที่ขาด ให้ skipped มี runtime และค่าเดิมยังแสดง ห้ามเปลี่ยนข้อมูลใน checks
- [ ] **ตรวจผ่าน** รัน `& $py -m unittest database.tests.test_search_policy` ซ้ำ ต้องผ่านทั้งชุดและไม่มี error จากการ import
- [ ] **Commit**

```powershell
git add -- database/search_policy.py database/tests/test_search_policy.py
git diff --cached --check
git commit -m "feat: separate evidence decisions from search visibility"
```

### Task A2 — ตรวจหัวปลั๊กที่ผู้ใช้ระบุ

**Files:** `database/search_policy.py`, `database/tests/test_search_policy.py`

**Interfaces:** connector_check(demand:dict, groups:list, mapping:dict) → check แบบ _check สำหรับจำนวนหัวที่ระบุแล้วเท่านั้น ใช้ CONNECTOR_OUTLETS จาก database/allocation_engine.py:46

- [ ] **1. เขียนกรณีทดสอบก่อน** ในไฟล์ทดสอบที่ระบุ ใช้ fixture สังเคราะห์เท่านั้น

```python
    def test_connector_evidence(self):
        from database.search_policy import connector_check
        def check(groups):
            return connector_check({'IEC_C14':2}, groups, {'IEC_C14':'IEC_C13'})['status']
        self.assertEqual(check([]), 'unknown')
        g = dict(type='IEC_C13', power='battery', count=1)
        self.assertEqual(check([g]), 'unknown')
        self.assertEqual(check([dict(g,count=2)]), 'pass')
        self.assertEqual(check([dict(g,power='surge')]), 'unknown')
```

- [ ] **2. รันให้เห็นข้อผิดพลาด** `& $py -m unittest database.tests.test_search_policy` คาดว่า import connector_check ไม่ได้
- [ ] **3. เพิ่มตรรกะหลัก** ตามโค้ดต่อไปนี้ในจุดที่ระบุ

```python
def connector_check(demand, groups, mapping):
    required = sum(demand.values())
    matched = 0
    for plug, qty in demand.items():
        count = sum(g['count'] for g in groups if g['power'] == 'battery'
                    and g['type'] == mapping[plug])
        matched += min(qty, count)
    return dict(enabled=required > 0, required=required,
                available=matched if matched == required else None,
                status='pass' if matched == required else 'unknown',
                shortfall=0 if matched == required else None,
                reason=None if matched == required else 'connector_coverage_incomplete')
```

- [ ] **4.** รับเฉพาะกลุ่มจาก _verified_outlet_groups ที่ผ่านแล้ว ห้ามใช้ช่อง Surge-only หรือถือ Universal ว่าเข้ากันเอง ค่าที่น้อยกว่าต้องการอาจเป็นข้อมูลบางส่วน ถ้าหลักฐานครบทุกช่องและระบุจำนวนชัดจึงใช้ _check ตัดสิน fail
- [ ] **5.** เมื่อไม่มีหลักฐานครบทั้งชุดห้ามเดาว่าขาดชนิดใด หัวที่ไม่ระบุให้บอกจำนวนที่ไม่ได้ตรวจใน UI ไม่อ้างว่าผ่านการเข้ากันของปลั๊กทั้งหมด
- [ ] **ตรวจผ่าน** รัน `& $py -m unittest database.tests.test_search_policy` ซ้ำ ต้องผ่านทั้งชุดและไม่มี error จากการ import
- [ ] **Commit**

```powershell
git add -- database/search_policy.py database/tests/test_search_policy.py
git diff --cached --check
git commit -m "feat: evaluate documented backup connector demand"
```

### Task A3 — ต่อ API และนับสาเหตุก่อนแบ่งหน้า

**Files:** `database/catalog_search.py`, `database/tests/test_catalog_search.py`, `database/tests/test_cloud_api.py`

**Interfaces:** search_catalog_from_connection(connection, request, curve_catalog=None) → dict เดิม เพิ่ม decision, missing, failed, skipped และ coverage.explore เฉพาะ explore

- [ ] **1. เขียนกรณีทดสอบก่อน** ในไฟล์ทดสอบที่ระบุ ใช้ fixture สังเคราะห์เท่านั้น

```python
    def test_explore_pages_and_invalid_options(self):
        result = self.search(mode='explore', pageSize=1, showFailed=True)
        self.assertGreater(result['total'], 0)
        self.assertIn(result['models'][0]['decision'], ('verified','potential','failed'))
        self.assertIn('explore', result['coverage'])
        for invalid in ({'policy':{'runtime':'maybe'}}, {'plugDemand':{'IEC_C14':True}},
                        {'policy':[]}, {'showFailed':1}):
            with self.assertRaises(RecommendationInputError):
                self.search(mode='explore', **invalid)
```

- [ ] **2. รันให้เห็นข้อผิดพลาด** `& $py -m unittest discover -s database/tests -p test_catalog_search.py` คาดว่า mode explore ถูกปฏิเสธใน CatalogSearchTests
- [ ] **3. เพิ่มตรรกะหลัก** ตามโค้ดต่อไปนี้ในจุดที่ระบุ

```python
# เพิ่มทั้ง relative import และ fallback แบบเดียวกับ recommendation_engine
if __package__:
    from .search_policy import DEFAULTS, classify, connector_check
    from .allocation_engine import CONNECTOR_OUTLETS
else:
    from search_policy import DEFAULTS, classify, connector_check
    from allocation_engine import CONNECTOR_OUTLETS

# หลัง parse outlets ใน search_catalog_from_connection
policy = request.get('policy', {})
demand = request.get('plugDemand', {})
show_failed = _boolean(request, 'showFailed', False)
if not isinstance(policy, dict) or any(k not in DEFAULTS or v not in
        ('required','allowUnknown','off') for k,v in policy.items()):
    raise RecommendationInputError('Invalid policy')
if not isinstance(demand, dict) or any(k not in CONNECTOR_OUTLETS or type(v) is not int
        or not 1 <= v <= 10000 for k,v in demand.items()) or sum(demand.values()) > outlets:
    raise RecommendationInputError('Invalid plugDemand')

# ก่อนสร้าง active เฉพาะ explore ให้ enabled ขึ้นกับ requirement จริง
checks['runtime']['enabled'] = runtime > 0
checks['outlets']['enabled'] = outlets > 0
checks['connectors'] = connector_check(demand, _verified_outlet_groups(product), CONNECTOR_OUTLETS)
verdict = classify(checks, policy, identity_verified, show_failed)
status = {'verified':'matches','potential':'unknown','failed':'nearby'}[verdict['decision']]
# หลังสร้าง row เฉพาะ explore
row.update({k:v for k,v in verdict.items() if k != 'visible'})
```

- [ ] **4.** เพิ่ม explore ใน whitelist หลังตรวจ isinstance(mode,str) แยก branch ใหม่ออกจากบล็อก 219–224 ไม่ให้ status เดิมเขียนทับ ใช้ _boolean กับ showFailed และเก็บ logic strict/nearby ทุกจุดตามเดิม
- [ ] **5.** เมื่อ required_w หรือ required_va เป็น 0 ให้เพิ่มชื่อโหลดที่หายเข้า missing และตั้ง potential เว้นแต่ failed ถ้า demand ระบุเพียงบางหัวให้คืน uncheckedPlugs = outlets - sum(demand.values()) และใช้ข้อความ “ผ่านเฉพาะเกณฑ์ที่ตรวจ”
- [ ] **6.** เริ่ม coverage.explore ด้วย verified,potential,failed,hiddenRequired,hiddenFailed เป็น 0 และ byReason เป็น dict นับ decision หลังกรองชื่อ ยี่ห้อ expansion งบ ก่อน continue นับเหตุผลแยกต่อเกณฑ์เพียงครั้งเดียว แยกจำนวนถูกซ่อนจากจำนวนปัญหา อย่ารวม byReason เป็นยอดรุ่น
- [ ] **7.** เรียง rows ใน explore ตามลำดับ verified → potential → failed แล้วตามจำนวน missing, capacity_fit, manufacturer, model, productId ก่อน slice 25 แถว ตรวจ page 1 และ 2 ไม่ซ้ำ ตัวนับเหมือนกันทั้งสองหน้า
- [ ] **8.** คง _price_comparison_basis เดิมและ budgetExcludedUnknownPrice/OverPrice กราฟหลายชุดให้คืนรหัสชุดที่ผ่านใน passingConfigIds จาก zip(curves,config_minutes) เฉพาะค่าจริงที่ถึง requirement ห้ามใช้ค่าสูงสุดทุกชุดแทนชุดที่เลือก
- [ ] **9.** ตรวจ test_cloud_api.py เส้นทาง /api/catalog/search ตาม fixture การล็อกอินเดิม กรณี unauthenticated ต้องถูกปฏิเสธ กรณี mode เป็น list ต้อง HTTP 400 ไม่มีแหล่งราคาภายในใน response รัน & $py -m unittest discover -s database/tests -p test_cloud_api.py
- [ ] **ตรวจผ่าน** รัน `& $py -m unittest discover -s database/tests -p test_catalog_search.py` ซ้ำ ต้องผ่านทั้งชุดและไม่มี error จากการ import
- [ ] **Commit**

```powershell
git add -- database/catalog_search.py database/tests/test_catalog_search.py database/tests/test_cloud_api.py
git diff --cached --check
git commit -m "feat: expose opt-in evidence search with exclusion counts"
```

### Task A4 — หน้าค้นหาและการกู้ผลว่าง

**Files:** `catalog.js`, `index.html`, `test/catalog.test.cjs`

**Interfaces:** UPSCatalog.buildSearchRequest(filters,load) รับเพิ่ม filters.policy, showFailed, load.plugDemand ส่งเฉพาะ explore ส่วน UPSCatalog.render คง signature เดิม

- [ ] **1. เขียนกรณีทดสอบก่อน** ในไฟล์ทดสอบที่ระบุ ใช้ fixture สังเคราะห์เท่านั้น

```javascript
test('explore sends evidence controls without changing load', () => {
    const req = catalog.buildSearchRequest({...filters, mode:'explore',
        policy:{runtime:'allowUnknown'}}, {...load, plugDemand:{IEC_C14:2}});
    assert.equal(req.requiredWatts, 560);
    assert.equal(req.plugDemand.IEC_C14, 2);
    assert.equal(req.showFailed, false);
    assert.equal(req.policy.runtime, 'allowUnknown');
});
```

- [ ] **2. รันให้เห็นข้อผิดพลาด** `node --test test/catalog.test.cjs` คาดว่า buildSearchRequest ปฏิเสธ explore
- [ ] **3. เพิ่มตรรกะหลัก** ตามโค้ดต่อไปนี้ในจุดที่ระบุ

```javascript
// เพิ่ม explore ในรายการ mode แล้วแทรกก่อน return request
if (filters.mode === 'explore') {
    request.policy = {...filters.policy};
    request.showFailed = filters.showFailed === true;
    request.plugDemand = {...load.plugDemand};
}
// ใน renderCard ใช้แทน statuses[model.status] โดยคง fallback
const label = ({verified:'ผ่านเกณฑ์ที่ตรวจ', potential:'อาจใช้ได้ · ต้องตรวจเพิ่ม',
    failed:'ไม่ผ่าน'})[model.decision] || statuses[model.status];

// index.html ใช้กับรายการที่ normalize จำนวนแล้วจาก buildRequest
function plugDemandOf(devices) {
    const result = {};
    for (const d of devices) for (const p of d.plugs) {
        if (p.connector) result[p.connector] = (result[p.connector] || 0) + d.quantity * p.count;
    }
    return result;
}
```

- [ ] **4.** เพิ่ม option explore เป็นค่าเริ่มต้นใน catalogMatchMode และ fieldset id=catalogPolicies มี select ตามชื่อ DEFAULTS พร้อมตัวเลือก ต้องยืนยัน / แสดงเมื่อขาด / ไม่ใช้กรอง และ checkbox catalogShowFailed ปิดไว้ ใช้ checkbox เดิมเฉพาะโหมดเดิม ปิด tolerance นอก nearby
- [ ] **5.** แยกส่วนอ่านการ์ด index.html:1976–1984 เป็น readCatalogDevices() คืน array เดิม ใช้ normalizePlugGroups แบบเดียวกับ optimization.js:39–50 สำหรับนับหัวโดยไม่บังคับมี runtime เมื่อสำรวจ นำ plugDemandOf ไปใส่ใน getCatalogLoad ห้ามเปลี่ยน PF และตัวเลข Forecast
- [ ] **6.** ส่ง policy จาก Object.fromEntries ของ select.name และ value ฟัง change ใน fieldset เรียก catalogFiltersChanged และเริ่มหน้า 1 ไม่ให้ response เก่าทับผลใหม่ ป้องกันการเลือกชุดที่ไม่ผ่านจริง แยกปุ่มแผนเบื้องต้นจาก checkbox ยืนยัน
- [ ] **7.** เพิ่มคำอธิบาย connectors ใน describeCheck เลือกสีตาม decision และข้อความเสมอ แสดงชื่อข้อที่ขาดบนการ์ดก่อนกดขยาย แสดง required, available, shortfall และเหตุผลเมื่ออยู่นอกกราฟ แยกชุดที่ผ่านด้วย passingConfigIds รักษาการพับชื่อซ้ำเดิม
- [ ] **8.** เมื่อว่างและ hiddenRequired มากกว่า 0 แสดงปุ่ม “ดูรุ่นที่ยังขาดข้อมูล” เปลี่ยนเฉพาะ required เป็น allowUnknown เมื่อผู้ใช้กดแล้วค้นหน้า 1 มีปุ่มคืนค่าเดิม ไม่ขยายงบหรือเปิด failed เอง แยก API error พร้อมลองใหม่จากกรณี 0 รุ่น
- [ ] **9.** Topology ยังไม่มีสัญญาหลักฐานใน verified_evidence.py แสดง “ยังไม่มีข้อมูลยืนยัน” แบบ disabled จนมีข้อมูลตาม C1 ไม่สร้างตัวเลือกหลอก ห้ามเพิ่มโหมดผู้ใช้ที่สาม
- [ ] **ตรวจผ่าน** รัน `node --test test/catalog.test.cjs` ซ้ำ ต้องผ่านทั้งชุดและไม่มี error จากการ import
- [ ] **Commit**

```powershell
git add -- catalog.js index.html test/catalog.test.cjs
git diff --cached --check
git commit -m "feat: show potential matches and explain hidden results"
```

### Task B1 — Runtime พร้อมที่มา

**Files:** `catalog.js`, `index.html`, `test/catalog.test.cjs`

**Interfaces:** เพิ่ม UPSCatalog.runtimeView(minutes, assumptions, watts, calculate) → {kind,minutes} ใช้ UPScalculations.calculateRuntimeMinutes จาก calculations.js:340 และสมมติฐานที่ผู้ใช้ยืนยันต่อ productId และ batteryConfigId เท่านั้น

- [ ] **1. เขียนกรณีทดสอบก่อน** ในไฟล์ทดสอบที่ระบุ ใช้ fixture สังเคราะห์เท่านั้น

```javascript
test('estimate is explicit, scoped and never overrides OEM', () => {
    const calc = require('../calculations.js').calculateRuntimeMinutes;
    const a = {ah:10,voltage:12,efficiency:80,confirmed:true};
    assert.deepEqual(catalog.runtimeView(null,a,120,calc),{kind:'estimated',minutes:48});
    assert.equal(catalog.runtimeView(22,a,120,calc).kind,'manufacturer');
    assert.equal(catalog.runtimeView(null,{},120,calc).kind,'unknown');
    assert.equal(catalog.runtimeView(null,a,0,calc).kind,'unknown');
});
```

- [ ] **2. รันให้เห็นข้อผิดพลาด** `node --test test/catalog.test.cjs` คาดว่า runtimeView ยังไม่ถูก export
- [ ] **3. เพิ่มตรรกะหลัก** ตามโค้ดต่อไปนี้ในจุดที่ระบุ

```javascript
function runtimeView(minutes, assumptions, watts, calculate) {
    if (Number.isFinite(minutes) && minutes > 0) return {kind:'manufacturer',minutes};
    const {ah,voltage,efficiency,confirmed} = assumptions || {};
    if (confirmed === true && [ah,voltage,efficiency,watts].every(n => Number.isFinite(n) && n > 0)) {
        const value = calculate(ah,voltage,efficiency,watts);
        if (Number.isFinite(value) && value > 0) return {kind:'estimated',minutes:value};
    }
    return {kind:'unknown',minutes:null};
}
```

- [ ] **4.** เพิ่ม runtimeView ใน return ของ catalog.js ใช้ใน renderConfiguration กับ config.runtimeMinutes เดิม ห้ามใช้ค่าจาก config อื่น หรือใช้ค่าที่ปัดเศษตัดสิน pass
- [ ] **5.** ใส่รายละเอียด “ทดลองประมาณเวลา” รับ Ah รวมของแบงก์, V ระบบ, ประสิทธิภาพ 50–100% และการยืนยันของผู้ใช้แยกในแต่ละการ์ด ไม่คัดลอกค่าเริ่มต้นจากเครื่องคำนวณทุก SKU ล้างเมื่อเปลี่ยนโหลด รุ่น หรือชุดแบตเตอรี่
- [ ] **6.** แสดง “จากกราฟผู้ผลิต” พร้อมลิงก์และช่วงโหลด “ประมาณจากค่าที่กรอก” พร้อมสมมติฐาน หรือ “ไม่มีข้อมูล” แยกบรรทัดจากผล OEM นอกช่วง ห้ามส่ง estimate ไปยัง checks, recommendation, optimizer, ราคา หรือ Turso
- [ ] **ตรวจผ่าน** รัน `node --test test/catalog.test.cjs` ซ้ำ ต้องผ่านทั้งชุดและไม่มี error จากการ import
- [ ] **Commit**

```powershell
git add -- catalog.js index.html test/catalog.test.cjs
git diff --cached --check
git commit -m "feat: display scoped runtime estimates beside OEM evidence"
```

### Task B2 — ตรวจจำนวนเบื้องต้นโดยแยกจากผลยืนยัน

**Files:** `optimization.js`, `optimization.test.js`

**Interfaces:** UPSOptimization.preview(devices, fleet, headroom=20) → {kind,lowerBound,capacityEnough,canQuote} ใช้ devices จาก buildRequest และ fleet ที่สร้างจากการ์ดที่ยืนยันรุ่นและ W/VA แล้วเท่านั้น

- [ ] **1. เขียนกรณีทดสอบก่อน** ในไฟล์ทดสอบที่ระบุ ใช้ fixture สังเคราะห์เท่านั้น

```javascript
test('capacity preview counts devices and never certifies a fleet', () => {
    const {preview} = require('./optimization.js');
    const d = [{watt:200,va:250,quantity:2}];
    const a = {watts:300,va:350,quantity:1};
    assert.equal(preview(d,[a]).lowerBound,2);
    assert.equal(preview(d,[a]).capacityEnough,false);
    assert.equal(preview(d,[a,{watts:250,va:400,quantity:1}]).capacityEnough,true);
    assert.equal(preview(d,[a]).canQuote,false);
    assert.throws(() => preview(d,[{...a,va:null}]));
});
```

- [ ] **2. รันให้เห็นข้อผิดพลาด** `node --test optimization.test.js` คาดว่า preview ยังไม่มี
- [ ] **3. เพิ่มตรรกะหลัก** ตามโค้ดต่อไปนี้ในจุดที่ระบุ

```javascript
function preview(devices, fleet, headroom=20) {
    if (!Array.isArray(devices) || !Array.isArray(fleet) || !devices.length || !fleet.length
        || !Number.isFinite(headroom) || headroom < 0 || headroom > 50) throw Error('ข้อมูลไม่ครบ');
    const sum = (rows,key) => rows.reduce((total,r) => {
        if (!Number.isSafeInteger(r.quantity) || r.quantity < 1 ||
            !Number.isFinite(r[key]) || r[key] <= 0) throw Error('ตรวจจำนวนและกำลัง');
        const next = total + r.quantity * r[key];
        if (!Number.isFinite(next)) throw Error('เกินขอบเขต');
        return next;
    },0);
    const w = sum(devices,'watt') * (100+headroom)/100;
    const va = sum(devices,'va') * (100+headroom)/100;
    const count = Math.ceil(Math.max(w/sum(fleet,'watts'), va/sum(fleet,'va')));
    if (!Number.isSafeInteger(count) || count < 1) throw Error('เกินขอบเขต');
    return {kind:'preliminary', lowerBound:fleet.length===1 && fleet[0].quantity===1 ? count : null,
            capacityEnough:count===1, canQuote:false};
}
```

- [ ] **4.** เพิ่ม preview ใน export เดิม สำหรับอัตโนมัติส่งทีละ SKU ที่ quantity=1 แล้วแสดงจำนวนขั้นต่ำเชิงกำลัง สำหรับจำนวนที่มีและแบบผสมแสดงเพียงกำลังรวมพอหรือไม่ ห้ามแสดง lowerBound เป็นจำนวนแนะนำซื้อ
- [ ] **5.** ใช้ปุ่มแยก “เพิ่มในแผนเบื้องต้น” เมื่อ identityVerified และ ratingsVerified.watts/va เป็น true มีค่าเป็นบวกและไม่มี conflict ที่ยังแยกไม่ได้ จำกัดจำนวนต่อรุ่น 1–500 ผ่าน UPSCatalog.fixedQuantity ปฏิเสธ duplicate productId และค่าที่ไม่ได้ผ่านตัวกรองยี่ห้อและงบ
- [ ] **6.** ระบุชัดว่ากำลังรวมพออาจยังวางอุปกรณ์รายเครื่องไม่ได้ แสดงรายการช่อง หัวปลั๊กและ Runtime ที่ยังไม่ยืนยัน ไม่คืน assignments หรือราคา ปฏิเสธโหลดศูนย์พร้อมบอกให้แก้ไขก่อนทดลอง
- [ ] **ตรวจผ่าน** รัน `node --test optimization.test.js` ซ้ำ ต้องผ่านทั้งชุดและไม่มี error จากการ import
- [ ] **Commit**

```powershell
git add -- optimization.js optimization.test.js
git diff --cached --check
git commit -m "feat: calculate isolated preliminary capacity bounds"
```

### Task B3 — เชื่อมแผนเบื้องต้นและกันการใช้ผิดประเภท

**Files:** `index.html`, `catalog.js`, `optimization.js`, `optimization.test.js`

**Interfaces:** แยก previewFleet:Map<number,object> ใน UI ออกจาก catalogSelection และผล bestSolution, renderAllocation เดิม ห้ามเปลี่ยน endpoint

- [ ] **1. เขียนกรณีทดสอบก่อน** ในไฟล์ทดสอบที่ระบุ ใช้ fixture สังเคราะห์เท่านั้น

```javascript
test('preview rows are isolated from verified payloads', () => {
    const {previewRow} = require('./optimization.js');
    const m = {productId:5, identityVerified:true,ratingsVerified:{watts:true,va:true},
        ratings:{watts:500,va:600},price:{amount:123},hasSourceConflicts:false};
    assert.deepEqual(previewRow(m,2),{watts:500,va:600,quantity:2});
    assert.throws(() => previewRow({...m,identityVerified:false},2));
    assert.throws(() => previewRow({...m,hasSourceConflicts:true},2));
});
```

- [ ] **2. รันให้เห็นข้อผิดพลาด** `node --test optimization.test.js` คาดว่า ไม่มี previewRow
- [ ] **3. เพิ่มตรรกะหลัก** ตามโค้ดต่อไปนี้ในจุดที่ระบุ

```javascript
function previewRow(model, quantity) {
    if (model.identityVerified !== true || model.hasSourceConflicts !== false ||
        model.ratingsVerified?.watts !== true || model.ratingsVerified?.va !== true ||
        !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 500)
        throw Error('ต้องยืนยันรุ่นและกำลังก่อน');
    return {watts:model.ratings.watts,va:model.ratings.va,quantity};
}
// ใน index.html หลังสร้าง request จาก buildRequest และเฉพาะปุ่มทดลอง
const fleet = Array.from(previewFleet.values(), ({model,quantity}) =>
    UPSOptimization.previewRow(model, UPSCatalog.fixedQuantity(quantity)));
const plan = UPSOptimization.preview(request.devices, fleet, 20);
document.getElementById('previewStatus').textContent = plan.capacityEnough
    ? 'กำลังรวมพอเบื้องต้น · ยังไม่ได้ยืนยันการจัดสรร' : 'กำลังรวมไม่พอ';
```

- [ ] **4.** เพิ่ม previewRow ใน export ของ optimization.js เพิ่ม Map และพื้นที่ previewStatus aria-live ใน step5 เปิดแผนเฉพาะ Enterprise ให้การ์ดส่ง model ผ่าน callback เสริมตัวสุดท้ายของ render ที่ default เป็น null เก็บเฉพาะ id, model, identityVerified, ratingsVerified, ratings, hasSourceConflicts, missing, skipped และ quantity ไม่เก็บราคา
- [ ] **5.** เพิ่มปุ่มลบและล้างแผน ล้างเมื่อเปลี่ยนโหลด เกณฑ์ ชุดแบตเตอรี่ หรืองบ ยกเลิกผลค้างด้วย version เดิม ปุ่มทดลองต้อง return ก่อน allocate หรือ optimize และไม่ล้างข้อผิดพลาดของผลจริง
- [ ] **6.** แสดงจำนวนขั้นต่ำสำหรับโหมดอัตโนมัติทีละรุ่น ใช้ 20% ตาม optimizer ระบุว่า headroom ของการสำรวจไม่เปลี่ยนค่านี้ แสดงแผนยืนยันได้เฉพาะผลที่ผ่านทุกเครื่อง ไม่มี unassigned และไม่มี Runtime นอกกราฟ ค่า connectorStatus partial/not_checked ให้คงคำเตือนเดิม
- [ ] **7.** รัน & $py -m unittest discover -s database/tests -p test_verified_optimizer_contract.py และตรวจกรณี 200 W ที่ 10 กับ 180 นาทีบนสำเนา สำหรับโหลดรวมต่ำกว่าจุดแรกระหว่างค้นหาต้องให้เพิ่มอุปกรณ์จนถึงช่วงได้ แต่ผลสุดท้ายทุกเครื่องต้องอยู่ในช่วง
- [ ] **ตรวจผ่าน** รัน `node --test optimization.test.js` ซ้ำ ต้องผ่านทั้งชุดและไม่มี error จากการ import
- [ ] **Commit**

```powershell
git add -- index.html catalog.js optimization.js optimization.test.js
git diff --cached --check
git commit -m "feat: isolate preliminary fleet controls from certified allocation"
```

### Task C1 — คิวข้อมูลที่เปลี่ยนผลค้นหาได้จริง

**Files:** `database/evidence_queue.py`, `database/tests/test_evidence_queue.py`

**Interfaces:** queue(inventory:list[dict]) → list[dict] อ่าน _build_inventory จาก SQLite สำเนาเฉพาะเครื่อง คืนเฉพาะ id, missing, hold เรียงรายการขาดน้อยก่อน

- [ ] **1. เขียนกรณีทดสอบก่อน** ในไฟล์ทดสอบที่ระบุ ใช้ fixture สังเคราะห์เท่านั้น

```python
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
```

- [ ] **2. รันให้เห็นข้อผิดพลาด** `& $py -m unittest database.tests.test_evidence_queue` คาดว่า ไม่มี evidence_queue
- [ ] **3. เพิ่มตรรกะหลัก** ตามโค้ดต่อไปนี้ในจุดที่ระบุ

```python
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
```

- [ ] **4.** แยกงานขาดช่องอย่างเดียว กราฟอย่างเดียว และรหัสไม่ชัด ตรวจข้อมูลเดิมกับแหล่งผู้ผลิตตรงรุ่นและ suffix ก่อนค้นใหม่ กรณีมี conflict เฉพาะ C19 พักเฉพาะค่านั้น ไม่ลบ C13 ที่พิสูจน์แล้ว
- [ ] **5.** เก็บ manifest และหลักฐานใน database/local เท่านั้น ระบุวันที่ตรวจ URL เลขหน้า รุ่นภูมิภาค รหัสชุดแบตเตอรี่ จำนวน EBM จุด W/นาที และเงื่อนไขการตั้งค่า แยกข้อมูลประวัติและวันที่นอก schema เป็นไฟล์บันทึกคู่กัน ไม่มีราคาในรายงาน
- [ ] **6.** ไม่แปลงจำนวน outputs รวมเป็น Battery Backup ไม่อนุมานชนิดหัวจากชื่อประเทศ ไม่ใช้แรงดันหรือ Ah ของแบตทดแทนเป็นแบตที่ติดตั้ง กราฟต้องมีจุด W บวกแตกต่างกันอย่างน้อยสองจุด เรียงโหลดขึ้น เวลาไม่เพิ่ม และไม่เกินพิกัดรุ่นนั้น
- [ ] **7.** Topology เปิดใช้งานเมื่อมีหลักฐานเท่านั้น ระหว่างนี้เก็บ candidate ชนิดและ URL แยกในบันทึกวิจัย ไม่ฝังลงฟิลด์ที่ publisher ยังไม่ตรวจ
- [ ] **ตรวจผ่าน** รัน `& $py -m unittest database.tests.test_evidence_queue` ซ้ำ ต้องผ่านทั้งชุดและไม่มี error จากการ import
- [ ] **Commit**

```powershell
git add -- database/evidence_queue.py database/tests/test_evidence_queue.py
git diff --cached --check
git commit -m "feat: prioritize missing OEM evidence without exporting offers"
```

### Task C2 — ตรวจส่วนต่างและการรักษาหลักฐาน

**Files:** `database/evidence_queue.py`, `database/tests/test_evidence_queue.py`, `database/cloud.md`

**Interfaces:** audit(before:list[dict], after:list[dict], approved:set[int]) → set[int] ตรวจ refresh รุ่นเดิมเท่านั้น ใช้เพิ่มจาก _preserve_existing_catalog ไม่แทน publisher

- [ ] **1. เขียนกรณีทดสอบก่อน** ในไฟล์ทดสอบที่ระบุ ใช้ fixture สังเคราะห์เท่านั้น

```python
    def test_price_mutation_is_rejected(self):
        from database.evidence_queue import audit
        old = {'id':1,'prices':[{'amount':'100'}]}
        with self.assertRaises(ValueError):
            audit([old],[dict(old,prices=[])],{1})
        self.assertEqual(audit([old],[dict(old,rating_w_verified=True)],{1}),{1})
```

- [ ] **2. รันให้เห็นข้อผิดพลาด** `& $py -m unittest database.tests.test_evidence_queue` คาดว่า ยังไม่มี audit
- [ ] **3. เพิ่มตรรกะหลัก** ตามโค้ดต่อไปนี้ในจุดที่ระบุ

```python
def audit(before, after, approved):
    a,b = ({p['id']:p for p in rows} for rows in (before,after))
    if len(a)!=len(before) or len(b)!=len(after) or a.keys()!=b.keys():
        raise ValueError('changed IDs')
    changed = {i for i in a if a[i]!=b[i]}
    if changed != approved:
        raise ValueError('unexpected change set')
    protected = ('prices','estimated_cost','evidence','manufacturer','sku','model')
    for i in changed:
        if any(a[i].get(k)!=b[i].get(k) for k in protected):
            raise ValueError('protected fields changed')
        if has_unverified_bundle(a[i]) and not has_unverified_bundle(b[i]):
            raise ValueError('quarantine removed')
    return changed
```

- [ ] **4.** ใช้ชุดรหัสที่ผู้ตรวจระบุก่อน stage ห้ามสร้างจาก diff ภายหลัง สำหรับรุ่นใหม่หรือแยก KIT ต้องเปิดงาน migration แยกเสมอ
- [ ] **5.** ทดสอบปฏิเสธรหัสซ้ำ การย้ายข้อเสนอ การหายของ warning กักกัน และการเขียนทับฐานที่เปลี่ยนหลัง backup ด้วย & $py -m unittest discover -s database/tests -p test_publisher_concurrency.py
- [ ] **6.** บันทึกวิธีตรวจแบบอ่านอย่างเดียวและผลนับก่อนหลังใน database/cloud.md ห้ามใส่ path จริงของ pricelist และรหัสลับ
- [ ] **ตรวจผ่าน** รัน `& $py -m unittest database.tests.test_evidence_queue` ซ้ำ ต้องผ่านทั้งชุดและไม่มี error จากการ import
- [ ] **Commit**

```powershell
git add -- database/evidence_queue.py database/tests/test_evidence_queue.py database/cloud.md
git diff --cached --check
git commit -m "test: guard catalog refresh scope and protected data"
```

## ชุดตรวจรับก่อนเปิดใช้งาน

ทดสอบด้วยข้อมูลสังเคราะห์ใน test_catalog_search.py และ test/catalog.test.cjs โดยใช้ค่า request ตัวอย่างเป็นฐาน ต่อหนึ่งแถวให้เปลี่ยนเฉพาะค่าที่เขียนไว้ ส่วนที่เหลือยืนยันผ่านครบ (240 W, 300 VA, C13 สองช่อง, 60 นาทีที่ 200 W, identity ยืนยัน) แยกทดสอบการปลอมผลจาก client ใน test_verified_optimizer_contract.py

| ID | เงื่อนไข | ผลที่ต้องได้ |
|---|---|---|
| 01 | เท่าขอบพอดี | verified เมื่อผลจริงไม่ถูกปัดขึ้น |
| 02 | ไม่มีกราฟ | potential พร้อม missing_runtime_curve และห้ามแผนยืนยัน |
| 03 | กราฟเริ่ม 240 W | potential พร้อม load_below_curve_range |
| 04 | เหนือจุดสุดท้ายแต่ยังไม่เกิน W | potential พร้อม load_above_curve_range |
| 05 | มี 239 W และไม่ทราบช่อง | failed ซ่อนก่อน แสดงส่วนต่าง 1 W และเหตุผลที่ขาดเมื่อเปิด |
| 06 | ไม่มี VA | hiddenRequired เพิ่ม 1 เปิดดูเป็น potential ได้ |
| 07 | มีช่องรวม 4 แต่ไม่ทราบว่าสำรองกี่ช่อง | potential ห้ามนำ 4 ไปจัดสรร |
| 08 | มี C13 สำรอง 1 และ Surge-only 1 ต้องการสำรอง 2 ยืนยันชุดครบ | failed จาก outlets |
| 09 | 2 เครื่อง × 100 W เครื่องละ 1 C14 | โหลด 200 W ต้องการ C13 สองช่อง |
| 10 | ไม่ระบุหัวปลั๊ก | ระบุขอบเขตว่าไม่ได้ตรวจชนิด ห้ามยืนยันความเข้ากัน |
| 11 | ชุด A 40 นาที ชุด B 70 นาที | ผ่านเฉพาะ B เมื่อเลือก A ต้องจัดไม่ได้ |
| 12 | ชุด A ไม่ผ่าน ชุด B ไม่ทราบ | potential ไม่มีชุดผ่าน |
| 13 | เฉพาะราคา VAT ไม่ทราบหรือขาด source | ไม่มีคะแนนราคา ตั้งงบแล้วแยกสาเหตุที่ตัด |
| 14 | ราคา THB รวม VAT มีอัตราและช่วงยืนยัน | ฐานสุทธิตรงกันทั้งสาม engine |
| 15 | KIT ถูกกักกันหรือ SKU ซ้ำ | ห้ามรับรอง ห้ามย้ายราคา พับและเปิดดูได้ |
| 16 | ไม่มีรายการผ่านจริง | ขึ้นสาเหตุพร้อมจำนวน ไม่สลับเกณฑ์เอง |
| 17 | API 401, 429, 503, offline | แจ้งล็อกอินใหม่ รอแล้วลองใหม่ หรือเชื่อมต่อไม่ได้ตามเหตุ ห้ามแสดง 0 รุ่นแทน error |
| 18 | เปลี่ยนโหลดระหว่างรอผล | ทิ้ง response เก่า ปิดเลือกผลเก่า ล้าง preview |
| 19 | โหลดรวมพอแต่เครื่องเดียวใหญ่กว่า UPS ทุกตัว | preview ไม่รับรอง optimizer ต้องไม่คืนแผนสำเร็จ |
| 20 | 2 SKU ผสม มีทั้ง auto และ fixed | ใช้จำนวนจริง ไม่เพิ่มใน fixed ไม่เกินช่อง ไม่ใช้ Runtime จากคนละชุด |
| 21 | คำขอเดิมไม่มี mode, strict, nearby ที่ขอบ tolerance | ผลและลำดับเดิมไม่เปลี่ยน |
| 22 | เวลาโดยประมาณสูงแต่กราฟ OEM ต่ำกว่าเกณฑ์ | OEM เป็นตัวตัดสิน ไม่ผ่าน |
| 23 | ไม่มีข้อมูลทุกด้าน | potential เมื่อเปิดดูเท่านั้น ไม่มีราคาเทียมและไม่มีแผน |
| 24 | โหลดต่ำกว่ากราฟขณะวางเครื่องแรก แต่รวมสองเครื่องแล้วเข้าในช่วง | ตรวจ Runtime ขั้นสุดท้ายที่โหลดรวม ยอมรับเมื่อผ่านทุกข้อ |
| 25 | ปิด runtime ขณะยังต้องการ 60 นาที | skipped ระบุชัด ไม่มีทางข้ามการตรวจ 60 นาทีใน optimizer |

### ขั้นตรวจและเผยแพร่สำหรับผู้ดำเนินการในอนาคต

- [ ] รันสองชุดเต็มตามคำสั่งเริ่มต้นและ git diff --check เทียบกับ baseline ของ branch จริง ยืนยันว่าไม่มีการแก้สูตรหรือลด tests เพื่อให้ผ่าน หากใช้ class CSS ที่ยังไม่มี ให้ build ด้วย Tailwind ที่ติดตั้งอยู่ตาม package.json และตรวจ styles/tailwind.css
- [ ] QA บน Edge 390 px และ 1366 px ตรวจ Tab/Enter, focus, aria-live, ป้ายกำกับไทย, หน่วยไม่แยกบรรทัด, ปุ่มล้าง และการกลับจาก Enterprise ไปพื้นฐาน ห้ามเผยราคาในภาพหรือรายงาน
- [ ] ทดสอบก่อนและหลังล็อกอิน การค้นหาด้วย BV800I-MST ต้องยังแยก SKU และราคา ตรวจ SMT1500IC 200 W ตามข้อมูลอ้างอิงเดิม 84 นาที 8 ช่อง พร้อมคำเตือนค่าเริ่มต้น ตรวจ SMT750IC 200 W ต้องการ 60 นาทีเป็น failed หากกราฟยังแสดง 22 นาที ทวนค่าจาก snapshot ล่าสุดก่อนใช้เป็นเกณฑ์
- [ ] บันทึกผลใน README.md แยก fixture, สำเนา และเว็บจริง ลงวันที่และ SHA เปิด PR ทีละชุด ตรวจ diff ไม่รวม database/local, secret, ใบราคา หรือสำเนาฐาน ตรวจ CI และ merge เมื่อผ่าน
- [ ] Render ใช้ Manual Deploy เลือก SHA ที่ตรวจแล้ว เช็ก /health, หน้า login, ค้นหาและจัดสรรจริงหลังขึ้น Live ห้ามเปลี่ยนแผนบริการ ถ้าไม่ผ่านกลับไปยัง SHA ก่อนหน้าที่ทำงานได้และตรวจซ้ำ งดเขียนข้อมูลระหว่างนี้
- [ ] A/B จบได้โดยไม่มีการเขียน Turso สำหรับ C เมื่อมีหลักฐานใหม่ ให้สำรองตาม database/cloud.md เป็นฐานใหม่ในโฟลเดอร์ ignored ทุกครั้ง จด SHA-256 และตรวจ integrity_check ก่อน staging ใน PowerShell ตัวอย่างนี้ใช้โฟลเดอร์รายรอบที่ยังไม่เคยใช้ เก็บ base.sqlite3, reviewed.json และ approved-ids.json (array ของ product ID ที่อนุมัติ) ในโฟลเดอร์นั้นก่อนรัน

```powershell
$env:UPS_REVIEW = Read-Host 'Private review folder under database/local'
$dir = Resolve-Path -LiteralPath $env:UPS_REVIEW
git check-ignore -- "$dir/base.sqlite3"
if ($LASTEXITCODE -ne 0) { throw 'Backup must be ignored' }
Get-FileHash "$dir/base.sqlite3" -Algorithm SHA256
& $py database/stage_verified_catalog.py --source "$dir/base.sqlite3" --manifest "$dir/reviewed.json" --output "$dir/staged.sqlite3"
if ($LASTEXITCODE -ne 0) { throw 'Stage failed' }
@'
import json, os, sqlite3
from pathlib import Path
from database.publish_turso import _read_catalog, _preserve_existing_catalog
from database.evidence_queue import audit
from database.catalog_search import search_catalog_from_connection
d = Path(os.environ['UPS_REVIEW'])
snapshots = []
for name, expected in [('base.sqlite3',True),('staged.sqlite3',False)]:
    path = d/name
    c = sqlite3.connect(path.resolve().as_uri()+'?mode=ro',uri=True)
    if c.execute('pragma integrity_check').fetchone()[0] != 'ok':
        raise ValueError('invalid snapshot')
    print(name,search_catalog_from_connection(c,{})['coverage'])
    c.close()
    snapshots.append(_read_catalog(path,expected=expected)[1])
_preserve_existing_catalog(*snapshots)
before,after = ([json.loads(r[-1]) for r in rows] for rows in snapshots)
ids = set(json.loads((d/'approved-ids.json').read_text('utf-8-sig')))
print('approved changed count',len(audit(before,after,ids)))
'@ | & $py -
if ($LASTEXITCODE -ne 0) { throw 'Review failed' }
```

- [ ] หยุดเมื่อหลักฐานไม่ตรง สถานะกักกันหาย จำนวนเปลี่ยนโดยไม่ตั้งใจ หรือมีผลต่างราคา ตรวจ optimizer ต่อ SKU ทั้งกรณีถึงและเกินเวลาที่ต้องการ ประเมินการสูญเสีย coverage ทุกจุด ค่า verified ลดได้เมื่อพบข้อขัดแย้งที่ยืนยันจริงและบันทึกเหตุผลครบ
- [ ] เผยแพร่เฉพาะในขั้นปฏิบัติที่ได้รับอนุญาต ใช้ token เฉพาะฐานอายุสั้นผ่าน environment ส่วนตัว ไม่ใส่ในคำสั่ง ไม่ใช้ Platform token เป็น DB token โดยตรง ตรวจ endpoint ups-team และ fingerprint อีกครั้ง

```powershell
& $py database/publish_turso.py --db "$dir/staged.sqlite3" --expected-source "$dir/base.sqlite3"
if ($LASTEXITCODE -ne 0) { throw 'Stop and read back before retry' }
```

- [ ] อ่านกลับด้วยสิทธิ์อ่านผ่าน TursoStore(cache_seconds=0) ตาม cloud.md เทียบ product_id และ model_json รายแถวกับ staged ทั้งชุด ตรวจ coverage และหน้าเว็บหลัง cache หมดอายุ หาก HTTP timeout ให้ตรวจปลายทางก่อน retry ห้ามแบ่งเขียนเพื่อหลบ transaction guard
- [ ] หากผลหลังเขียนผิด หยุดการเผยแพร่ เก็บ snapshot หลังเหตุและจำกัดการใช้งานรุ่นที่กระทบ ใช้การแก้ไปข้างหน้าพร้อมเก็บประวัติ หรือ migration ย้อนกลับที่ตรวจ fingerprint ปัจจุบันและทดสอบบนสำเนาก่อน ห้ามเขียน base ทับทันที เพราะ publisher ปกติป้องกันการลบหลักฐาน

## ตารางติดตามข้อกำหนด

| ข้อกำหนด | งาน | หลักฐานตรวจรับ |
|---|---|---|
| ค้นพบเมื่อข้อมูลขาด | A1–A4 | 01–08, 11–12, 16–18, 21, 23 |
| เลือกตัวกรองและปลั๊ก | A2–A4 | 09–10, 13–15, 25 |
| กราฟและประมาณการ | B1 | 02–04, 22, 24 |
| แยกแผนทดลองและจัดสรรจริง | B2–B3 | 11, 19–20, 24–25 |
| ตรวจ OEM และเก็บหลักฐาน | C1–C2 | diff ตาม ID, SHA, รายงานก่อนหลังและ read-back |

จบเมื่อทดสอบทุกแถวที่เกี่ยวข้องผ่านและบันทึกข้อจำกัดที่ยังเหลือ แยกจำนวนระเบียนที่ค้นพบ จำนวนที่ผ่าน และจำนวนแผนที่จัดได้จริง ห้ามรายงานว่ารุ่นใน catalog ทั้งหมดจัดสรรได้
