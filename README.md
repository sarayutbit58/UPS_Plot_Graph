# UPS Picker — เครื่องคำนวณเลือก UPS

A Thai-language static calculator for sizing a UPS (Uninterruptible Power Supply). You enter device loads, backup time, and battery assumptions. The page prints a search specification you can copy into your own product list.

The page runs entirely in the browser. It does not look up catalog products, and it does not call a backend API.

The Python `database/` layer, `render.yaml`, and backend tests remain in this repository. This README does not describe a change to any live Render service.

## Project Structure

```
.
├── index.html               # Single-page web app (Thai UI, Chart.js, Prompt font)
├── calculations.js          # Browser/Node UMD module: load sizing, power factor, battery Ah/runtime math
├── spec.js                  # Browser/Node UMD module: builds the Thai UPS search specification
├── audit_report.md          # Triple-depth audit report (static analysis, security, functional/logic)
├── styles/                  # Tailwind input and built CSS
├── test/                    # Node:test suites (calculations, export, plug UI, search spec)
├── tailwind.config.cjs      # Tailwind configuration
├── render.yaml              # Render service definition kept with the Python backend
└── database/                # Database and decision-engine layer (see database/README.md)
    ├── schema.sql           # Canonical schema (mirrors migrations/001_initial.up.sql)
    ├── extract.py / normalize.py / import_catalog.py   # ETL pipeline
    ├── merge_duplicates.py / prune_unpriced.py         # Identity reconciliation and pruning
    ├── build_database.py    # Combined runner
    ├── recommendation_engine.py / allocation_engine.py / optimization_engine.py  # Solvers
    ├── recommendation_api.py / cloud_api.py            # Local loopback API / hosted cloud API
    ├── turso_store.py / publish_turso.py               # Optional compact Turso catalog
    ├── manage.py            # Migrate / rollback / seed
    ├── validate.py          # Data validation → validation.json / validation.md
    ├── docs/                # schema.md and editable ERD (ups-database.drawio)
    ├── migrations/ seeds/ tests/
    └── manufacturer_runtime_curves.json                # Exact manufacturer runtime source records
```

## Frontend (JavaScript)

- `index.html` is a static page. Core logic lives in two UMD modules, `calculations.js` and `spec.js`. Both work in the browser and under Node for testing.
- `calculations.js` aggregates device load (up to 500 devices), applies the default power factor 0.8, and computes battery Amp-hour and runtime math. It also parses JSON import files with size limits.
- `spec.js` turns the current load, outlet count, backup time, and estimated battery values into a Thai search checklist. The checklist includes required watts, load VA, screening VA, outlets, and runtime. It does not name products or prices.

Open `index.html` from a static file server, or open the file directly if your browser allows local scripts.

### Build and Test (Node)

Requires Node.js. Tests use the built-in `node:test` runner.

```bash
npm install --yes            # installs tailwindcss (dev dependency)
npm run build:css            # tailwindcss -i ./styles/tailwind.input.css -o ./styles/tailwind.css --minify
npm test                     # node --test
```

To view the app locally, serve the repo root with any static file server, for example `python3 -m http.server`.

## Database and Decision Engines (Python)

Full details live in [`database/README.md`](database/README.md). Summary:

- Raw manufacturer and distributor source material stays local. Outputs go to `database/local/` (gitignored; may contain confidential partner pricing).
- Pipeline: extract, normalize, import, deduplicate, prune unpriced, then validate. Each step is transactional.
- Engines: UPS recommendation, outlet allocation, and optimization. They are exposed through a loopback-only local API (`recommendation_api.py`) or the hosted cloud API (`cloud_api.py`).
- Requires Python 3.11+ with SQLite support. Document readers need `openpyxl`, `pypdf`, `xlrd`, `pyxlsb`, and `olefile`. Pillow is optional.

```bash
# Build the local database from a pricelist folder
python -X utf8 database/build_database.py --source-root "<Pricelist folder>" --output-dir database/local

# Run the local API (loopback only)
python -X utf8 database/recommendation_api.py --db database/local/ups-products.sqlite3 --port 8000

# Python test suites
python -X utf8 -m unittest discover -s database/tests -v
python -X utf8 database/test_extract.py
```

## Deployment files (Render + Turso)

`render.yaml` still defines a web service (`ups-team-selector`) for the Python backend:

- Build step syntax-checks every `database/*.py` file.
- Starts with `python database/cloud_api.py serve`.
- Health check at `/health`.
- Reads secrets from environment variables. Do not commit values:
  - `TURSO_DATABASE_URL` — Turso database URL for the published catalog
  - `TURSO_AUTH_TOKEN` — Turso auth token
  - `UPS_USERS_JSON` — hashed user credentials for the API (PBKDF2, 600k iterations)

The static UPS Picker page does not use those API routes. Backend routes in `cloud_api.py` remain `/api/recommendations`, `/api/allocations`, `/api/optimizations`, `/api/catalog/search`, `/health`, and static assets.

## Security Notes

- The local API binds to loopback and rejects non-loopback `Host` and `Origin` headers.
- Hosted API requires authentication and rate-limits failed attempts.
- `database/local/` is gitignored to keep partner pricing out of version control.
- See `audit_report.md` for the full static, security, and logic audit findings.

## License

Private project (`"private": true` in `package.json`). No license file is present in the repository.
