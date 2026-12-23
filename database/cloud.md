# Private team hosting

Deployed 2026-10-15. The private service is available at https://ups-team-selector.onrender.com and runs on cloud Python with Turso persistence. The laptop does not need to remain awake. The reusable deployment blueprint remains in `render.yaml`.

## Verified catalog v2 workflow

The v2 projection stores manufacturer-verified identity and W/VA separately from legacy observations, separates battery-backed outlet groups from total/surge/hardwire outputs, and binds each runtime curve to its battery configuration. Missing or conflicting facts remain unknown and cannot pass automatic allocation. Historical model-only/SKU merges remain quarantined until their bundle identity is resolved. A regional end-of-sale notice is displayed only when the manufacturer's product URL matches both the stated region and verified manufacturer SKU; Thai notices are shown separately from actual Thai stock and sale availability. Original prices and source references stay in the private catalog and backup; public code must not contain partner costs, raw source paths or credentials.

Eaton source validation also recognizes the exact `assets.tripplite.com` host for official Eaton/Tripp Lite documents; sibling and nested hosts are not accepted. Eaton [confirmed its acquisition of Tripp Lite](https://www.eaton.com/us/en-us/company/news-insights/news-releases/2021/eaton-completes-the-acquisition-of-tripp-lite--expanding-eaton-s.html). Link to manufacturer documents rather than copying restricted drawings into the repository.

APC source validation also recognizes the exact `www.merten.de` host for Merten by Schneider Electric product evidence; sibling and nested hosts are not accepted. [Schneider Electric identifies Merten as its brand](https://www.se.com/de/de/about-us/company-profile/history/local/merten/).

Create an immutable local backup of the current remote catalog before staging. Use `stage_verified_catalog.py` with a private reviewed evidence manifest to create a new v2 SQLite file; use `append_verified_catalog.py` only for source records with a verified identity, manufacturer W/VA and a projected Dealer/NDP offer. Both tools refuse to overwrite their inputs. The staged file contains a fingerprint of the remote snapshot it was built from; successive staging/append operations preserve that base.

The following PowerShell example snapshots only this app's two catalog tables; it is not a general backup of unrelated Turso data. Set `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` in a private process environment first. Use a fresh ignored filename for each backup, keep it private, and do not modify it after creation. A failed attempt can leave an incomplete file; choose a new filename and investigate before retrying.

```powershell
$upsPython = (uv python find --no-project 3.11)
@'
import os, sqlite3
from pathlib import Path
from database.turso_store import TursoStore
from database.publish_turso import _read_catalog

path = Path('database/local/current-remote-backup.sqlite3')
path.parent.mkdir(parents=True, exist_ok=True)
source = TursoStore(os.environ['TURSO_DATABASE_URL'], os.environ['TURSO_AUTH_TOKEN'], cache_seconds=0).connect()
try:
    with path.open('xb'):
        pass
    with sqlite3.connect(path) as target:
        source.backup(target)
        if target.execute('PRAGMA integrity_check').fetchone()[0] != 'ok':
            raise ValueError('Backup integrity check failed')
finally:
    source.close()
_, rows = _read_catalog(path, expected=True)
print('Private catalog backup verified; models:', len(rows))
'@ | & $upsPython -B -X utf8 -
```

Deploy the v2-capable server first: v1 data without verified metadata fails closed. Then publish the reviewed v2 file using `publish_turso.py --db <staged-file> --expected-source <remote-backup>`. The publisher checks JSON consistency, retains existing model identities and original price/source evidence, prevents an ordinary refresh from releasing a quarantined bundle or copying its known identity/source references to a new model, checks the staged fingerprint, and compares both the original and written catalog inside its transaction. Unexpected tables, triggers, views, or other user-defined schema objects abort publication. A mismatch aborts instead of overwriting a concurrent change. Identity splits, quarantine release, and intentional price/evidence changes require a separately reviewed migration, not this ordinary refresh. The staging fingerprint is removed from live metadata. After publishing, verify the remote data and an authenticated browser flow; the server may cache a prior catalog for up to 60 seconds.

## Release record - 2026-10-28

- PR #8 was merged as commit `c9e577195a381f0f48344fb678a85c537523732e`. Render reported that exact commit as Live; the public health endpoint returned 200 and unauthenticated page and script requests returned 401.
- The first v2 Turso update retained the original 223 models and added 14 verified, priced models. A fresh private snapshot verified SQLite integrity and matched all 237 staged rows and live metadata. The previous private snapshot remains available for recovery.
- A subsequent private v2 update retained all 237 rows and added 15 manufacturer-verified priced models, for 252 rows. A fresh snapshot passed SQLite integrity and matched the staged rows and metadata. Source conflicts remain flagged and unverified facts remain unknown.
- PR #9 was merged as commit `825bf40638c538d4f7f3730d41812ebe979116d0` and that commit was deployed Live on Render. After the user signed in, an authenticated hosted-browser test allocated two synthetic 80 W devices to one CyberPower configuration (22.18 minutes, connector type unchecked) and to one APC BR900MI (27.22 minutes, IEC C14 to C13 verified). The operator did not receive the team password.
- PR #10 was merged as commit `032d37485cae6183f5eea1b86a7390f2aa938562` and deployed Live. The third catalog batch updated three existing models while retaining all 252 rows; a fresh private snapshot passed integrity and matched the staged catalog. An authenticated hosted-browser check displayed the source-matched Thai end-of-sale notice and the Eaton crosswalk. A mixed fixed-inventory test assigned two 200 W devices to APC BR900MI and CyberPower BU1000EA, with the unspecified plug reported as unchecked.
- A follow-up catalog update withheld the previously verified W rating for `9PX3000IRT2U-L`: Eaton's [East Asia datasheet, page 2](https://www.eaton.com/content/dam/eaton/products/backup-power-ups-surge-it-power-distribution/backup-power-ups/eaton-9px-li-ion-/eaton-9px-li-ion-data-sheet-1000va-3000va-en-us-east-asia.pdf) distinguishes 2,400 W without an EBM and 3,000 W with one, while other manufacturer material does not consistently state that condition. The original observations and conflict references were retained.
- This is an incremental evidence release, not a claim that every legacy model, connector, battery configuration, runtime, price, or local availability is verified.

The 2026-10-15 records below are historical setup evidence, not current catalog counts or a current deployment acceptance result.

## Deployment record - 2026-10-15

- Render Free web service in Singapore, deployed from `feat/catalog-filters-turso` at commit `7b1c44e10e9e6f42bcbaa250569e98d52f94644c`; automatic deployment is off. PR #5 remains separate from this deployment.
- Dedicated Turso database in Tokyo contains the reviewed private projection: 223 models. A remote SQL count and a snapshot load with the application's read-only token both returned 223.
- Three Render environment secrets are configured: database URL, read-only database token, and one user-supplied login hash. No passwords, tokens, or private projection files are committed. The import token expires after one day; the application token expires after one year and must be rotated before expiry.
- Render reported `Deploy succeeded | Live`. HTTPS checks returned 200 for `/health` and 401 with the `UPS Team` authentication challenge for `/`, `/catalog.js`, and POST `/api/catalog/search` without credentials.
- Successful login and authenticated hosted calculations still require the user's acceptance check; the deployment agent did not receive the user's plaintext password.

## Release validation and promotion - 2026-10-15

Before promoting PR #5, a fresh verification run passed all 156 Python tests (`python -B -X utf8 -m unittest discover -s database/tests`), all 68 JavaScript tests (`npm test`), the CSS build (`npm run build:css`), and `git diff --check`. The CSS build retained the existing outdated Browserslist-data warning. GitHub reported no combined commit statuses, so these are local verification results rather than a GitHub CI claim.

After merging the reviewed PR, configure Render's deployment branch as `main` and manually deploy its merged commit. Keep automatic deployment off. Confirm Render reports the expected commit as Live, then repeat HTTPS health and unauthenticated access checks. The initial feature-branch deployment above remains the historical setup record.

## 1. Create the catalog database

Create a Turso account and a dedicated empty database for this application. Keep it separate from unrelated customer or business data. Export the derived catalog with `published_catalog.py`; for a populated destination, use the v2 staging and expected-source workflow above. Include dealer prices only in the private team export; original documents, raw extraction text, and private file paths must not be uploaded.

The historical private projection kept catalog entries with recorded W and VA. V2 keeps those observations for review but requires separate manufacturer verification before automatic allocation. A staged refresh uses the current remote backup as its base:

```text
python database/stage_verified_catalog.py --source database/local/current-remote-backup.sqlite3 --output database/local/team-catalog-v2.sqlite3 --manifest database/local/reviewed-evidence.json
python database/publish_turso.py --db database/local/team-catalog-v2.sqlite3 --expected-source database/local/current-remote-backup.sqlite3
```

Choose a fresh output filename if that export already exists. The source database is opened read-only. Publishing is a separate explicit network action after the export has been reviewed.

Add --include-incomplete only when the team wants models with missing capacity as well. On 2026-10-15 the default projection retained 223 of 782 real UPS models, omitted 559 lacking complete capacity, and measured 1,097,728 bytes instead of the 39,026,688-byte source. This is a dated catalog observation, not a current stock or price guarantee. Safe counts and the projection timestamp appear in the catalog response. The generated private file remains under the ignored database/local directory. The publisher refuses empty exports and a model_count that differs from the actual rows before making any remote request.

The publisher reads `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` from the local process environment. Use a write-capable token for this explicit import, then create a separate read-only database token for the hosted application. Set secrets through a private environment or secret manager; do not paste tokens into source code, terminal commands, tickets, or chat. The import replaces the dedicated catalog transactionally and refuses unrelated remote tables.

## 2. Prepare individual team logins

Run from the repository root with user-space Python:

```text
python database/cloud_api.py hash-password
```

Enter a password twice at the hidden prompts. The command prints only a salted PBKDF2-SHA256 hash. Repeat for each teammate. Store this JSON as the secret `UPS_USERS_JSON`, substituting the generated hash for each value:

```json
{"teammate-1":"<generated pbkdf2_sha256 hash>","teammate-2":"<generated pbkdf2_sha256 hash>"}
```

There are no default users or passwords. Do not use the example placeholder as an actual hash. Each browser asks for a username and password before loading the page or dealer prices. To revoke a user, remove their entry and restart/redeploy the service. Browser Basic authentication can remain cached until the browser session closes. All configured users have access to the same private catalog; this version has no per-user commercial permission tiers or SSO.

Authentication hashing is limited to two concurrent requests. Additional requests wait up to ten seconds for a hashing slot, allowing the browser's parallel protected CSS/JavaScript requests to finish without an immediate 429. Sustained contention can still return a generic 429 after that bounded wait. After five failed credential attempts within a minute, that connection IP receives generic HTTP 429 responses until the failure window expires; a successful login before the limit clears its failures. The failure limit is checked again after waiting and the result is recorded before releasing the slot. Failure tracking holds at most 1,024 addresses and resets when the process restarts. Initial requests without credentials receive the browser login challenge and do not consume this failure allowance. Behind the hosted proxy, clients may share the same connection IP and allowance; the app deliberately does not trust arbitrary client-supplied forwarded IP headers. This in-process bound is suitable for the single-instance prototype; use a trusted identity gateway for deployment-wide account controls.

Fix recorded 2026-10-15: live browser requests reproduced HTTP 429 for protected scripts and `UPScalculations is not defined`, leaving the page buttons unusable. The four-asset concurrency regression reproduced two successful responses and two 429 responses before the fix. The handler now queues normal asset bursts while preserving authentication on every asset and API request.

## 3. Create the hosted service

Create a Render account, connect the repository, and create a Blueprint service from `render.yaml`. Enter the three secret values requested by the blueprint:

| Variable | Value |
|---|---|
| `TURSO_DATABASE_URL` | Dedicated database HTTPS or libsql URL |
| `TURSO_AUTH_TOKEN` | Hosted application's read-only token |
| `UPS_USERS_JSON` | Individual usernames mapped to generated hashes |

Render supplies `PORT` and `RENDER_EXTERNAL_HOSTNAME`. The server accepts that exact hostname and the matching HTTPS Origin. For a custom domain, set `UPS_ALLOWED_HOST` to the exact desired hostname, without scheme, slash, or wildcard. Only one hostname is accepted at a time. The service requires `X-Forwarded-Proto: https`; run it behind the trusted Render TLS proxy, which must set that header. Do not expose the Python socket directly on an untrusted network while treating client-provided forwarding headers as proof of TLS.

The build command only parses the Python source. There is no package installation or CSS build; the service serves committed assets. Automatic deploy is disabled. After reviewing the catalog and secrets, start a manual deployment in Render. Open its HTTPS URL and confirm a login prompt appears before page content. `/health` is public liveness only and intentionally does not report database status, model counts, secrets, or private records.

## Limits and operational behavior

The API exposes fixed recommendation, catalog, allocation, and optimization operations. It provides no arbitrary SQL endpoint. Request bodies are limited to 1,000,000 bytes and must be finite JSON objects. One optimizer request runs at a time; concurrent optimization receives HTTP 429 and can be retried. Source/runtime rules remain in the existing engines. Missing backend data returns a generic HTTP 503. Database snapshots are cached for 60 seconds and recreated as read-only in-memory SQLite connections per request; stored catalog changes can take up to that cache interval to appear.

This is a small private team prototype. HTTP Basic authentication uses individual salted password hashes over HTTPS, with no default credentials. It is not an enterprise identity gateway: use an external authenticated gateway or extend the service before requiring SSO, central audit trails, or stronger account management.

Official hosting facts checked 2026-10-15: Render Free web services sleep after 15 idle minutes and can take about a minute to restart. Their local filesystem is ephemeral, so the catalog stays in Turso. Free services have 750 instance hours per workspace per month, and Render describes Free as unsuitable for production. [Render Free documentation](https://render.com/docs/free).

At the same check, Turso Free listed 100 databases, 5 GB storage, 500 million rows read per month, and 10 million rows written per month. These are quotas rather than a promise of unlimited free operation; check account usage and current terms before committing. [Turso pricing](https://turso.tech/pricing).

## Local verification

```text
python -B -X utf8 -m unittest discover -s database/tests -p test_cloud_api.py
```

The handler tests use synthetic data and loopback ports. `create_cloud_server(..., allow_insecure=True)` is an explicit development-only option restricted to loopback clients and loopback configured hostnames. Production startup does not enable it and binds `0.0.0.0` only for the hosted service.

2026-12-22: Published four Schneider Thailand W verification references to ups-team. Read-back matched all 252 staged model records. Prices and VAT were unchanged. Five bundle holds remain.

2026-12-22 Edge smoke test: all four updated APC SKUs displayed expected W/VA and manufacturer PDF page 1 links. Backup outlets and runtime remained unverified. Test load reset. UI counts: 248 visible, 127 W/VA verified, 8 eligible.

### 2026-12-22 OEM outlet review

Schneider [tower manual](https://www.se.com/us/en/download/document/SPD_SU-UM-JPS29632_EN/) p.20 and [rack manual](https://www.se.com/us/en/download/document/SPD_SU-UM-JPS29634_EN/) p.25 support battery backup on all outlets with default group settings. Check actual load shedding before deployment. Counts and runtime were checked against [SmartConnect brochure](https://download.se.com/files?p_Doc_Ref=SPD_CENZ-AW6SSZ_EN) pp.12–13. Keep C19 conflicts excluded and retain the two conflicting rack curves on hold. A reviewed manifest may set resolveUnknownOutlets only for an exact same-count classification. Previous groups stay in history.

Three Thai product sheets (BVX900LI-MS, BVX1200LI-MS and BX950MI-MS, page 1) add two explicit W/time pairs each. Keep outlet status unresolved. The higher BX950MI-MS runtime point is 480 W even though rated power is 520 W.

Staging passed 252-row preservation checks. Eight new SMT candidates passed individually at 200 W / 250 VA for 10 minutes and failed at 180 minutes. Coverage 8 to 16. Python 364 and Node 108 tests passed. Catalog groups similar names on each result page, retaining separate SKUs, prices and selection IDs. Counts remain per record.

2026-12-22 Edge live check: 16 eligible, SMT1500IC at 200 W displayed 84 minutes and eight C13 backup sockets. BV800I-MST still displayed three separate cards in both tabs. Verify Render deploy before claiming UI grouping is live.
Render was serving c13a99b. Manually deployed d958fc5 and verified Live in Edge. BV800I-MST collapsed two related listings and expanded to three cards. SMT1500IC showed the outlet settings warning and 84 minutes at 200 W. Restored zero load.

### Evidence review tools

Run database.evidence_queue.queue on the private inventory only. Review non-held records with the fewest missing facts first. For changes use independent freshly decoded snapshots. The plan's audit call now requires allowed_fields as an additional keyword mapping integer IDs to the exact approved changed field names. Keep approvals separate from the diff. Never bypass the publisher preservation checks. No remote refresh is needed for filter changes.

2026-12-23: PR 14 merged as 43e01cf and manually deployed on Render. Render reported live. Edge authentication did not succeed, so authenticated production smoke remains unverified. Rollback SHA d958fc5.
2026-12-23: Authenticated production API smoke passed. Anonymous catalog POST returned 401. Explore at 200 W / 250 VA / two outlets / 60 minutes returned 120 rows (six verified). SMT1500IC showed eight battery-backed outlets and 84 minutes at 200 W. Optimization returned a design at 10 minutes and none at 180 minutes. Browser UI was not tested in this check.
2026-12-23 repeat production API smoke: anonymous 401; Explore 120 rows across five pages (six verified, 114 potential), Strict six. SMT1500IC at 200 W: eight backed outlets, 84 minutes. Optimizer accepted 10 minutes and returned no solution at 180 minutes. Authenticated browser UI not exercised.
2026-12-23 production real-use API scenario: two 100 W devices with IEC C14 and 10-minute requirement. SMT1500IC search verified two compatible connectors, 8 backed outlets and 84 minutes at 200 W. Fixed allocation using one and two UPS units returned valid with no unassigned devices. Automatic selection returned a solution. Unknown model query returned zero. Browser UI could not be opened due to authentication failure.
2026-12-23 authenticated Edge live UI: two 100 W devices with two IEC C14 connectors and 10-minute requirement selected SMT1500IC. Automatic and fixed one-unit allocation passed, runtime 84 minutes, no unassigned, connectors verified. At 180 minutes the row showed failure and disabled selection. BV650I-MST appeared as potential with unknown backup/runtime/connectors. Observed one untranslated reason battery_backup_outlets_unknown. Reset UI to basic zero load.
2026-12-23 live Edge large synthetic project: 4x500 W server, 2x400 W storage, 6x150 W switch, 2x100 W firewall, 20% forecast. Total 4680 W and 14 plugs. Four IEC C20 plus ten IEC C14, 15-minute requirement returned no verified design within search. All IEC C14 and 10 minutes produced four-unit mixed UPS design, 4680 W, minimum 17.15 minutes. UI reset. This was a synthetic calculation only.
