# UPS Picker PR #14 Release Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ตรวจว่า Explore ช่วยค้นพบรุ่นที่ข้อมูลไม่ครบโดยไม่เพิ่มผลผ่านเทียม แล้วนำ [PR #14](https://github.com/sarayutbit58/UPS_Plot_Graph/pull/14) ขึ้น Render พร้อมหลักฐานและทางย้อนกลับ

**Architecture:** ตรวจ Python และ JavaScript ด้วยข้อมูลจำลองก่อนเปิดหน้าเว็บบน loopback ใช้สำเนาจริงแบบอ่านอย่างเดียวเพื่อเทียบจำนวนแยกต่างหาก จากนั้นเผยแพร่ backend และ frontend ใน commit เดียวกันบนบริการเดิม

**Tech Stack:** PowerShell, uv Python 3.11, unittest, SQLite, Node.js, Edge, GitHub, Render Free, Turso Free

**Spec:** [ข้อกำหนด](../specs/2026-12-22-ups-evidence-aware-search.md) และ [แผนเดิมพร้อมตารางตรวจรับ 01–25](2026-12-22-ups-evidence-aware-search.md)

## Global Constraints

- ใช้ Python 3.11 ผ่าน uv และ Node.js ที่ติดตั้งแล้ว ไม่เพิ่ม dependency หรือบริการเสียเงิน
- คงสองโหมด พื้นฐานและ Enterprise ใช้ภาษาไทยเป็นหลัก
- คงสูตรเดิม PF 0.8 และเผื่อกำลัง 20% ตามค่าเริ่มต้น คิดจำนวนเครื่องและปลั๊กเพียงครั้งเดียว
- ข้อมูลไม่ทราบไม่มีค่าเท่ากับศูนย์ ค่าประมาณไม่มีสิทธิ์ทำให้ผลผ่าน
- ใช้ราคาที่ล็อกอินแล้วเท่านั้น เทียบ THB ก่อน VAT ตาม database/price_policy.py เดิม ห้ามเก็บราคาและ secret ใน Git, log หรือ fixture จริง
- เก็บหลักฐานแยก SKU ภูมิภาค ชุดแบตเตอรี่และ KIT ห้ามปลดกักกันหรือรวมข้อเสนอด้วยชื่อ
- ใช้คนทำงานหนึ่งรายจนกว่าผู้ใช้จะเลือกหลาย agent แยกการปล่อยโค้ดจากการเขียน Turso Free

---

## สถานะและขอบเขต

ตรวจ Git วันที่ 22 ธันวาคม 2569 พบ PR head `5db8784` และ main `5659564` ตรวจสถานะ Draft, CI และการอนุมัติอีกครั้งบน GitHub ก่อนรวม สถานะ Live ต้องอ่านจาก Render โดยตรง ห้ามถือว่า main เท่ากับ Live

ผลเดิม Python 393, Node 123 และผลค้นหา 6/120 เป็นหลักฐานย้อนหลัง เป้าหมายรอบนี้คือทดสอบซ้ำและเก็บหลักฐาน UI รอบนี้ไม่เปลี่ยนข้อมูล OEM ไม่แก้ VAT ไม่ย้ายข้อเสนอ ไม่เรียก publish_turso.py งานวิจัยเพิ่มรุ่นให้แยก PR ตาม C1–C2 โดย audit เวอร์ชันปัจจุบันต้องส่ง allowed_fields ด้วย

**การแบ่งงาน** หากเลือกหลาย Agent ให้ A ตรวจ API, B ตรวจ UI, C ตรวจสิทธิ์และการถดถอย โดยแต่ละคนรายงานผลแยกกัน ให้ผู้ประสานงานคนเดียวแก้บันทึก รวม branch และควบคุม Render ตรวจทั้งความตรงตามข้อกำหนดและคุณภาพหลังจบแต่ละงาน คนเดียวทำตามลำดับเดียวกันได้

| งาน | ไฟล์และความรับผิดชอบ | เงื่อนไขส่งต่อ |
|---|---|---|
| 1 | สร้าง database/tests/test_explore_release.py ตรวจผลข้ามชั้น | แยกผลผ่านและผลขาดหลักฐานได้ |
| 2 | อ่าน database/catalog_search.py:103–392, database/tests/test_cloud_api.py และ database/price_policy.py | ผลนับตรง สิทธิ์และราคาปลอดภัย |
| 3 | อ่าน index.html:711–850,1792–2465, catalog.js, optimization.js และ test/catalog.test.cjs | UI ผ่านมือถือและเดสก์ท็อป |
| 4 | ตรวจ render.yaml, database/cloud.md และ README.md | รวมเฉพาะ SHA ที่ตรวจแล้วและย้อนกลับได้ |

ทุกขั้นใช้ root ของ repo ใน PowerShell รันคำสั่งที่อยู่ในเอกสารเมื่อเริ่มงานเท่านั้น หยุดเมื่อคำสั่งล้มเหลว บันทึกเฉพาะ ID กรณี สภาพแวดล้อม SHA ผลที่คาด ผลที่พบ และวันที่ในรายงาน PR ห้ามส่งรูปที่ติดราคา

### Task 1: สร้างชุดตรวจรับเดียวกันสำหรับ API และเบราว์เซอร์

**Files:** Create/Test `database/tests/test_explore_release.py` ใช้ `database/tests/test_verified_optimizer_contract.py:14–44` เป็น fixture ต้นทาง

**Interfaces:** Consumes model() → dict, SCHEMA และ search_catalog(path, request, curve_catalog=None) → dict. Produces seed(path:Path) → None สร้างฐานจำลองใหม่เท่านั้น

- [ ] ตรวจ branch และบันทึก baseline ก่อนเพิ่ม test

```powershell
$py = uv python find --no-project 3.11
git status --short --branch
git ls-remote origin refs/pull/14/head refs/heads/main
& $py -m unittest discover -s database/tests
node --test
```

- [ ] บน feat/evidence-search เพิ่มโค้ดต่อไปนี้ในไฟล์ใหม่

```python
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
```

- [ ] รัน `& $py -m unittest database.tests.test_explore_release` ต้องพบ NameError จาก seed ก่อนเพิ่มตัวสร้างข้อมูล หาก import ล้มเหลวให้ตรวจ root และ interpreter ก่อน
- [ ] เพิ่มฟังก์ชันนี้ท้ายไฟล์

```python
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
```

- [ ] รันคำสั่งเดิมอีกครั้ง ต้องผ่าน 1 test ถ้าผลต่างให้ตรวจค่าจริงของ fixture และสัญญา ไม่ลด assertion เพื่อให้ผ่าน
- [ ] ตรวจ fixture ไม่มีข้อมูลคู่ค้า แล้ว commit

```powershell
git add database/tests/test_explore_release.py
git diff --cached --check
git commit -m "test: cover release decisions with isolated UPS fixtures"
```

### Task 2: ตรวจข้อมูลและสิทธิ์โดยไม่เปลี่ยน Turso

**Files:** Test `database/tests/test_catalog_search.py`, `database/tests/test_cloud_api.py`, `database/tests/test_verified_optimizer_contract.py`, `optimization.test.js`, `test/fixed-allocation.test.cjs`

**Interfaces:** Consumes search_catalog และ snapshot เดิม Produces จำนวนรวมและผลตรวจ 01–25 โดยไม่มีข้อมูลราคา

- [ ] รันทดสอบเต็มอีกครั้งหลัง Task 1 บันทึกจำนวน actual, failed และ skipped แยกกัน จำนวนคาดหมายเมื่อไม่มีการแก้ชุดอื่นคือ Python 394, Node 123
- [ ] ตรวจแผนเดิมกรณี 01–15 และ 21–25 ทีละแถว ระบุชื่อ test ที่ครอบคลุม หากไม่มีให้ทดสอบตรงจาก fixture หรือบันทึกเป็นยังไม่ผ่าน ห้ามนับการอ่านโค้ดเป็นผลรัน
- [ ] รันการเทียบนี้เฉพาะกับไฟล์ที่ระบุ ซึ่ง search_catalog เปิดด้วย mode=ro ห้ามส่ง snapshot เข้าเว็บ loopback

```powershell
@'
from pathlib import Path
from database.catalog_search import search_catalog
p = Path('database/local/runtime-after-20261222.sqlite3')
req = dict(requiredWatts=200, requiredVa=250, requiredOutlets=2,
           runtimeRequirementMinutes=60, headroomPercent=20, pageSize=25)
def read(mode):
    def page(i):
        return search_catalog(p, dict(req,mode=mode,page=i))
    first = page(1)
    data = list(first['models'])
    for i in range(2, (first['total']+24)//25+1):
        part = page(i)
        assert first['coverage'] == part['coverage']
        data.extend(part['models'])
    assert len(data) == first['total'] == len({m['productId'] for m in data})
    return data
a,b = read('strict'),read('explore')
assert {m['productId'] for m in a} == {m['productId'] for m in b if m['decision']=='verified'}
assert all(m['decision']!='failed' for m in b)
print(len(a),len(b),sum(m['decision']=='potential' for m in b))
'@ | & $py -
```

- [ ] สำหรับสำเนานี้คาด 6, 120, 114 รายการตามลำดับ ยอดก่อนพับชื่อ และไม่มีชนิดปลั๊กที่ระบุ จึงยืนยันเฉพาะเงื่อนไขที่ตรวจ ไม่ใช้ตัวเลขนี้รับรองว่าจัดสรรได้ 120 รุ่น หากไม่มีไฟล์ ให้รายงานขาดหลักฐาน ห้ามสร้างข้อมูลเทียมให้ตรงตัวเลข
- [ ] ตรวจผล 401 ก่อนอ่านฐาน, 400 เมื่อ mode เป็น array, ไม่มี source path ในผลค้นหา, งบและ VAT unknown ไม่ได้คะแนน และไม่มีผล preliminary ใน bestSolution หรือ Lowest Cost
- [ ] หากพบข้อผิดพลาด ให้ใช้ auditing-debugging-applications บันทึกกรณีทำซ้ำก่อนแก้ใน commit แยก รันเฉพาะส่วนแล้วรันเต็มใหม่ ทุกครั้งที่ SHA เปลี่ยนให้ทวนหลักฐานที่ได้รับผลกระทบ

### Task 3: ตรวจ UX และแผนเบื้องต้น

**Files:** Read `database/recommendation_api.py:26–171`, `index.html`, `catalog.js`, `optimization.js`

**Interfaces:** Consumes seed(path) และ POST /api/catalog/search. Produces ผล Edge ที่ 390×844 และ 1366×768 แยกตาม viewport

- [ ] เปิดเซิร์ฟเวอร์ชั่วคราวบนเครื่องด้วยข้อมูลจำลองในหน้าต่าง PowerShell แยกจาก terminal ที่ใช้ทดสอบ

```powershell
$py = uv python find --no-project 3.11
$env:UPS_QA = Join-Path $env:TEMP ("ups-qa-" + [guid]::NewGuid() + ".sqlite3")
& $py -c "import os,pathlib; from database.tests.test_explore_release import seed; seed(pathlib.Path(os.environ['UPS_QA']))"
if ($LASTEXITCODE -ne 0) { throw 'Fixture creation failed' }
& $py database/recommendation_api.py --db "$env:UPS_QA" --port 8014
```

- [ ] เปิด http://127.0.0.1:8014 ใน Edge ตรวจว่าค้นพบ MOCK-UPS เท่านั้น หากพอร์ตไม่ว่างใช้ --port 0 และ URL ที่โปรแกรมพิมพ์ ห้ามหยุดโปรเซสอื่น
- [ ] ทดสอบพื้นฐาน 2 เครื่อง × 100 W เครื่องละ 1 ช่อง Forecast 0 ต้องได้ 200 W และ 2 ช่อง จากนั้นเข้า Enterprise ระบุ IEC C14 ต่อเครื่อง เวลาสำรอง 10 นาที
- [ ] เปิดสรุป เลือก Explore ทดสอบผลจาก Task 1 เปลี่ยน Runtime เป็นต้องยืนยันแล้ว MOCK-UPS-2 ต้องหาย เปิดดูรุ่นขาดข้อมูลแล้วกลับมา เปิดแสดงไม่ผ่านจึงพบ MOCK-UPS-3 พร้อมทั้งกำลังขาดและเวลาที่ยังไม่ทราบ
- [ ] ทดลอง 10 Ah, 12 V, 80% ที่ 120 W คาด 48 นาที ต้องติดป้ายประมาณ ล้างเมื่อเปลี่ยนโหลด ห้ามทำให้ผลจากกราฟผู้ผลิตถูกเขียนทับ
- [ ] ทดสอบแผนเบื้องต้นแบบอัตโนมัติและจำนวนคงที่ รวมสองรุ่น ลองเว้น Runtime ใน Explore ต้องเข้าถึงแผนทดลองได้เมื่อเลือกแล้ว ส่วนแผนจริงต้องปฏิเสธเวลาไม่ถูกต้อง ทวนกรณี 19–20 ของแผนเดิมด้วย
- [ ] ทวน 16–18 ค้นหารหัสที่ไม่มีจริง เปลี่ยนโหลดขณะรอ และจำลอง offline ผ่าน DevTools เปิด online คืนทันที กรณี 429/503 ใช้ mock เท่านั้น ห้ามยิงถี่จนเกิดข้อผิดพลาดจริง
- [ ] ตรวจทั้งสองขนาดหน้าจอด้วย Tab/Enter และการสัมผัส ตรวจป้ายไทย ตัวเลขกับหน่วย focus และการประกาศผลเมื่อเปลี่ยนหน้า ไม่มีข้อมูลหลุดขอบหรือ Console exception
- [ ] คืน viewport ปิดแท็บจำลอง หยุดเฉพาะเซิร์ฟเวอร์นี้ด้วย Ctrl+C เก็บหลักฐานแบบไม่มีราคาใน PR ระบุว่าการทดสอบ local ไม่ครอบคลุมระบบล็อกอินจริง

### Task 4: Review, merge และตรวจ Render

**Files:** Modify `README.md` และ `database/cloud.md` เฉพาะผลที่เกิดขึ้นจริง อ่าน `render.yaml` และตรวจหน้า Events ของ Render

**Interfaces:** Consumes PR head SHA และผล 01–25 Produces merge SHA, Render Live SHA, สรุปผล smoke test และ SHA สำหรับ rollback

- [ ] ตรวจ git diff origin/main...HEAD และ git status บันทึกผลรายงานที่ reviewer ตรวจได้ ห้ามรวมไฟล์ database/local, token, หลักฐานเชิงพาณิชย์ หรือภาพแสดงราคา
- [ ] หากทุกข้อผ่าน ให้ push branch เดิม บันทึก head ที่ทดสอบแล้วใน PR ตรวจ CI และ review ใหม่ก่อนเปลี่ยน Draft เป็น Ready หากมีงานค้างหรือสิทธิ์ไม่พอให้คง Draft

```powershell
git diff --check origin/main...HEAD
git status --short --branch
git push origin feat/evidence-search
git rev-parse HEAD
```

- [ ] ยืนยันว่าได้รับมอบหมายให้เผยแพร่ก่อน merge ตรวจ head ตรง SHA ที่ผ่าน review และ base ไม่มีการเปลี่ยนที่ยังไม่ทดสอบ รวม PR #14 ไป main แล้วอ่าน merge SHA จริงจาก GitHub
- [ ] บันทึก Last successfully deployed commit ของ ups-team-selector ก่อนทำ Manual Deploy → Deploy a specific commit เลือก merge SHA ที่ตรวจแล้ว รอ Live ตรวจ /health และหน้าเว็บ ห้ามเปลี่ยนแผนบริการหรือ environment
- [ ] ใช้หน้าต่างไม่ล็อกอินตรวจว่าดูราคาไม่ได้ แล้วใช้บัญชีทีมที่ล็อกอินเอง ทดสอบ Strict, Nearby, Explore, สถานะข้อมูลขาด, BV800I-MST พับ SKU, SMT1500IC 200 W และคำเตือนกลุ่มปลั๊ก เทียบกับข้อมูลล่าสุด ตรวจทั้ง auto/fixed และล้างโหลดทดสอบ
- [ ] เมื่อพบการรั่วข้อมูล ผลผ่านเทียม โหลดเว็บไม่ได้ หรือแผนจริงใช้ค่าประมาณ ให้หยุดใช้งานเวอร์ชันใหม่และ deploy SHA ก่อนหน้า ตรวจ login และผลเดิมอีกครั้ง กรณี 429 ให้เคารพ Retry-After ตรวจ Events ก่อนสรุปว่าเกิดจากโค้ด ห้าม retry ถี่
- [ ] บันทึกวันที่ SHA ที่ใช้ ผลทดสอบ และข้อจำกัดใน database/cloud.md ปรับสถานะ feature branch ใน README.md ตามจริง ตรวจข้อมูลลับแล้วส่งเอกสารผ่าน branch แยกตาม workflow โครงการ

```powershell
git add -- README.md database/cloud.md
git diff --cached --check
git commit -m "docs: record UPS search release verification"
```

## เกณฑ์ปิดงาน

ผลทดสอบต้องมีหลักฐานแยก fixture, snapshot และ production ทุกกรณีที่ยังไม่ได้รันให้ระบุชัด ห้ามประกาศ Live จากสถานะ merge เพียงอย่างเดียว การย้อนกลับรอบนี้ใช้โค้ดเท่านั้นเพราะไม่มีการเขียน Turso
