# IDX Property Search

A Zillow/Redfin-style property search app backed by real California MLS data,
built during the IDX Exchange SDE internship. You can search and filter about
55,000 listings, page and sort through results, open a listing to see its
photo gallery, map and open house schedule, save favorites, and browse every
open house on a calendar.

![Listings page](docs/screenshot.jpg)

```
React (Vite, port 3000)  →  Express API (port 5000)  →  MySQL 8 in Docker (port 3306)
```

The browser never talks to MySQL. Every request goes through the Express API.

## Contents

- [Tech stack](#tech-stack)
- [Local setup](#local-setup)
- [Running tests](#running-tests)
- [Architecture](#architecture)
- [API reference](#api-reference)
- [Database schema](#database-schema)
- [Known issues and future improvements](#known-issues-and-future-improvements)

## Tech stack

Versions are the ones installed from the lockfiles.

| Layer | Technology | Version |
|---|---|---|
| Runtime | Node.js / npm | 24.13 / 11.19 (any current LTS should work) |
| Frontend | React, React DOM | 19.3.1 |
| | React Router | 7.18.5 |
| | Vite (dev server and build) | 6.4.5 |
| | prop-types | 15.8.1 |
| Backend | Express | 5.2.1 |
| | mysql2 (promise pool) | 3.24.5 |
| | cors, dotenv | 2.8.6, 18.0.5 |
| Database | MySQL in Docker (`mysql:8` image) | 8.4.13 |
| Backend tests | Jest, Supertest | 30.5.2, 7.3.1 |
| Frontend tests | Vitest, React Testing Library, jsdom | 3.2.7, 16.3.3, 29.1 |
| Linting | ESLint (flat config) | 9 |

The guide specifies Create React App, which is deprecated. This project uses
Vite instead. `vite.config.js` keeps the CRA conventions the guide relies on:
port 3000, a `/api` proxy to the backend, and `REACT_APP_*` environment variables.

## Local setup

These steps start from a fresh machine.

### 1. Install the prerequisites

- [Node.js LTS](https://nodejs.org/), which includes npm
- [Docker Desktop](https://www.docker.com/products/docker-desktop/), which must be running
- Git

### 2. Get the code and the data

```bash
git clone https://github.com/ahmastan/IDX-Exchange-SDE.git
cd IDX-Exchange-SDE
```

The two SQL dumps (`rets_property.sql`, about 650 MB, and `rets_openhouse.sql`,
about 27 MB) are not in the repo. Get them from your team lead and put them in
a folder of their own **outside** the repo, for example `~/idx-data/SQL-files/`.

### 3. Start MySQL and import the data

The official MySQL image runs every `.sql` file in `/docker-entrypoint-initdb.d`
the first time the container starts. Mounting the data folder there therefore
creates the `rets` database and imports both tables in one step:

```bash
docker run -d --name idx-mysql-local \
  -e MYSQL_ROOT_PASSWORD=choose_a_password \
  -e MYSQL_DATABASE=rets \
  -p 3306:3306 \
  -v ~/idx-data/SQL-files:/docker-entrypoint-initdb.d \
  mysql:8
```

The first start takes several minutes while the 650 MB dump imports. Run
`docker logs -f idx-mysql-local` and wait for `ready for connections` to appear
after the import finishes. To check the import:

```bash
docker exec -it idx-mysql-local mysql -uroot -p rets \
  -e "SELECT COUNT(*) FROM rets_property; SELECT COUNT(*) FROM rets_openhouse;"
# expect 55212 and 13433 with the current data
```

Later, `docker start idx-mysql-local` is all you need. The data lives in a
Docker volume, so it is not imported again.

### 4. Add the search indexes (once)

The filters, sorting and the open house calendar depend on indexes that the
dump doesn't include (see [`backend/db/PERFORMANCE.md`](backend/db/PERFORMANCE.md)).
Run this from the repo root:

```bash
docker exec -i idx-mysql-local sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" rets' \
  < backend/db/property_search_indexes.sql
```

Run it only once. MySQL has no `CREATE INDEX IF NOT EXISTS`, so a second run
fails with `Duplicate key name`, which is harmless.

### 5. Configure and start the backend

```bash
cd backend
cp .env.example .env      # set DB_PASSWORD to the password from step 3
npm install
npm run dev               # nodemon; or `npm start`
```

Check it with `curl http://localhost:5000/api/health`, which should return
`{"status":"ok","database":"connected"}`.

> **macOS:** AirPlay Receiver listens on port 5000. If the server reports that
> the port is in use, either turn AirPlay Receiver off (System Settings >
> General > AirDrop & Handoff), or set `PORT=5001` in `backend/.env` and start
> the frontend with `API_PROXY_TARGET=http://localhost:5001 npm run dev`.

### 6. Configure and start the frontend

Open a second terminal:

```bash
cd frontend
cp .env.example .env      # optional: Google Maps key, see below
npm install
npm run dev
```

Open <http://localhost:3000>. Vite forwards every `/api/*` request to the backend.

**Google Maps (optional):** the detail page embeds a map through the Google
Maps Embed API. Set `REACT_APP_GOOGLE_MAPS_API_KEY` in `frontend/.env` and
restrict the key to `http://localhost:3000/*` and the Maps Embed API. Without
a key the page shows a short note and a "Get Directions" link in place of the map.

### Environment variables

| File | Variable | Default | Purpose |
|---|---|---|---|
| `backend/.env` | `PORT` | `5000` | API port |
| | `DB_HOST`, `DB_PORT` | `127.0.0.1`, `3306` | MySQL address |
| | `DB_USER`, `DB_PASSWORD` | `root`, none | MySQL credentials |
| | `DB_NAME` | `rets` | Database name |
| `frontend/.env` | `REACT_APP_GOOGLE_MAPS_API_KEY` | empty | Map embed on the detail page |
| shell | `API_PROXY_TARGET` | `http://localhost:5000` | Where the Vite dev server sends `/api` |

## Running tests

| Command | Where | What it does |
|---|---|---|
| `npm test` | `backend/` | Unit tests and route tests with the database pool mocked. **Docker is not needed.** |
| `npm run test:coverage` | `backend/` | The same tests with a coverage report. The run fails below 70% statements or lines. |
| `npm run test:integration` | `backend/` | API tests against the real MySQL data in `tests/integration/`. MySQL must be running. |
| `npm test` | `frontend/` | Component, page, hook and util tests (Vitest + React Testing Library in jsdom). The API client is mocked. |
| `npm run test:coverage` | `frontend/` | The same tests with coverage (`coverage/index.html`). The run fails below 70%. |
| `npm run lint` | both | ESLint. It must report no errors. |

Current coverage is 100% of lines in the backend `src/` (every route is fully
covered) and 98% of statements in the frontend (components 99%; PropertyCard,
PropertyFilters and Pagination 100%).

## Architecture

### Request flow

Here is what happens when a user types "Irvine" and clicks **Search**:

1. `PropertyFilters` trims and validates the form. It drops blank fields and
   rejects a bad ZIP code or a min price above the max, then calls `onSearch`.
2. `ListingsPage` stores the new filters and resets to page 1, because a new
   result set makes the old page number meaningless. Its effect then calls
   `fetchProperties` in `src/api/client.js`. Only the response to the latest
   request is applied, so a slow earlier response can't overwrite newer results.
3. Vite proxies `GET /api/properties?city=Irvine&limit=20&offset=0` to Express.
4. `routes/properties.js` passes the query string to
   `validation/propertyQuery.js`, which returns typed values or a list of 400
   errors.
5. `queries/propertySearch.js` builds a parameterized `WHERE` clause. User
   input only ever goes into `?` placeholders, never into the SQL text. It
   runs two queries in parallel: one for the page of rows (a "deferred join"
   that sorts only ids, then fetches full rows for those 20) and one
   `COUNT(*)` for the total.
6. `L_Photos` is parsed from JSON text into an array, and the API returns
   `{ total, limit, offset, results }`.
7. `ListingsPage` renders a `PropertyCard` for each result and `Pagination`
   for `ceil(total / 20)` pages.

### Backend layout (`backend/`)

| Path | Responsibility |
|---|---|
| `src/server.js` | Loads `.env` and starts listening. This is the only file that opens a port. |
| `src/app.js` | Builds the Express app: request logger, CORS, JSON, routers, 404 and 500 handlers. Tests import this file without starting a server. |
| `src/db.js` | The shared mysql2 connection pool |
| `src/routes/` | One router per resource. Handlers validate input, call a query function and pick the status code. |
| `src/validation/` | Pure functions that turn query strings and params into typed values or error messages |
| `src/queries/` | All SQL. Each function takes validated values and returns plain objects. |
| `src/middleware/requestLogger.js` | Logs method, path, status and response time |
| `db/` | Index definitions and the EXPLAIN performance write-up |
| `scripts/explain-queries.js` | `npm run explain` prints EXPLAIN output for the main queries |
| `tests/` | Mocked route tests and unit tests (`npm test`) |
| `tests/integration/` | Tests against the real database (`npm run test:integration`) |

### Frontend layout (`frontend/src/`)

| Path | Responsibility |
|---|---|
| `main.jsx`, `App.jsx` | Entry point, `BrowserRouter`, the route table and an error boundary |
| `api/client.js` | Every call to the API, with consistent error handling |
| `pages/` | One component per route: `ListingsPage` (`/`), `PropertyDetailPage` (`/property/:id`), `FavoritesPage` (`/favorites`) and `OpenHouseCalendarPage` (`/open-houses`) |
| `components/` | Reusable UI: `PropertyCard`, `PropertyFilters`, `Pagination`, `SortSelect`, the image carousel and gallery with a lightbox, `PropertyMap`, `OpenHouseList`, `FavoriteButton`, `SiteHeader` and `ErrorBoundary` |
| `hooks/useFavorites.js` | Favorites kept in `localStorage` and shared across components and tabs |
| `utils/` | Pure helpers: formatting, filter cleanup, pagination numbers, photo parsing, coordinate checks, calendar and open house dates |

Tests sit next to the files they test (`*.test.js` / `*.test.jsx`).

## API reference

All endpoints are `GET` and return JSON. Errors have the form
`{ "error": "message" }`. Validation errors also include
`"details": ["one message per bad parameter"]`. Any unexpected failure, such
as an unreachable database, returns `500 { "error": "Internal server error" }`.

### `GET /api/health`

Confirms that the API is up and can reach MySQL.

```bash
curl http://localhost:5000/api/health
```

```json
{ "status": "ok", "database": "connected" }
```

If MySQL is unreachable, it returns `500 { "status": "error", "database": "disconnected", "message": "Unable to reach the database" }`.

### `GET /api/properties`

A paginated, filtered and sorted list of listings. Every parameter is optional,
and blank values are ignored.

| Param | Type | Meaning |
|---|---|---|
| `city` | string, ≤ 50 chars | Exact city match, ignoring case and surrounding spaces |
| `zipcode` | 5 digits | ZIP code. Also matches ZIP+4 values such as `92618-1234`. |
| `minPrice`, `maxPrice` | whole number | Price range (inclusive). `minPrice` can't exceed `maxPrice`. |
| `beds` | whole number 0–100 | At least this many bedrooms |
| `baths` | number 0–100, e.g. `2.5` | At least this many bathrooms |
| `limit` | 1–100, default 20 | Page size |
| `offset` | ≥ 0, default 0 | Rows to skip (page *n* → `(n - 1) × limit`) |
| `sortBy` | `L_SystemPrice`, `ListingContractDate`, `LM_Int2_3`, `L_Keyword2` | Sort by price, date listed, sqft or beds. Listings missing the value always come last. |
| `sortOrder` | `asc` (default) or `desc` | Requires `sortBy` |

```bash
curl "http://localhost:5000/api/properties?city=Irvine&beds=3&limit=2&sortBy=L_SystemPrice"
```

```json
{
  "total": 548,
  "limit": 2,
  "offset": 0,
  "results": [
    {
      "L_ListingID": "1177293155",
      "L_DisplayId": "1177293155",
      "L_Address": "44 Fallbrook",
      "L_City": "Irvine",
      "L_State": "CA",
      "L_Zip": "92604",
      "L_SystemPrice": 735000,
      "L_Keyword2": 3,
      "LM_Dec_3": 2,
      "LM_Int2_3": 1084,
      "L_Photos": ["https://api.cotality.com/trestle/Media/Property/PHOTO-Jpeg/1177293155/1/…", "…"],
      "LMD_MP_Latitude": 33.679249,
      "LMD_MP_Longitude": -117.780109,
      "YearBuilt": 1978,
      "LotSizeAcres": 3.0109,
      "ListingContractDate": "2026-07-18"
    },
    { "L_ListingID": "1190233597", "L_Address": "15 Brookfield", "L_SystemPrice": 799000, "…": "…" }
  ]
}
```

A search with no matches returns `200` with `"total": 0, "results": []`.

**Errors:** `400` when any parameter is invalid. Every problem is reported at once:

```bash
curl "http://localhost:5000/api/properties?zipcode=123"
```

```json
{ "error": "zipcode must be exactly 5 digits", "details": ["zipcode must be exactly 5 digits"] }
```

### `GET /api/properties/:id`

One listing with all 126 columns. `L_Photos` is returned as an array.
`:id` is the `L_ListingID`, 1–20 digits.

```bash
curl http://localhost:5000/api/properties/1182022242
```

```json
{
  "id": 335984,
  "L_ListingID": "1182022242",
  "L_Address": "651 West Cliff St",
  "L_City": "Oakley",
  "L_SystemPrice": 757860,
  "YearBuilt": 2026,
  "LotSizeAcres": 0.1379,
  "LMD_MP_Latitude": null,
  "L_Remarks": "…",
  "L_Photos": ["https://…"],
  "…": "120 more columns"
}
```

| Status | When | Body |
|---|---|---|
| 200 | Found | The property |
| 400 | `:id` isn't 1–20 digits, e.g. `abc` | `{ "error": "Listing ID must be a number of 1 to 20 digits" }` |
| 404 | No listing has this ID | `{ "error": "No property found with listing ID 999" }` |

### `GET /api/properties/:id/openhouses`

Open houses for one listing, soonest first. `all_data` is the raw JSON text
from the database, and the frontend reads `OpenHouseRemarks` from it.

```bash
curl http://localhost:5000/api/properties/1182022242/openhouses
```

```json
[
  {
    "id": 2545,
    "L_ListingID": "1182022242",
    "OpenHouseDate": "2026-09-26",
    "OH_StartTime": "10:00:00",
    "OH_EndTime": "17:30:00",
    "all_data": "{\"OpenHouseRemarks\":\"8 Floorplans to View!\", …}"
  }
]
```

| Status | When | Body |
|---|---|---|
| 200 | The listing exists | Its open houses, or `[]` when it has none |
| 400 | Invalid `:id` | Same as above |
| 404 | No listing has this ID | `{ "error": "No property found with listing ID …" }` |

### `GET /api/openhouses`

Every open house across all listings in a date range, for the calendar page.
It includes the fields the calendar shows, taken from `all_data` and the property.

| Param | Type | Meaning |
|---|---|---|
| `startDate`, `endDate` | `YYYY-MM-DD`, required | Inclusive range of at most 366 days |

```bash
curl "http://localhost:5000/api/openhouses?startDate=2026-09-26&endDate=2026-09-26"
```

```json
[
  {
    "id": 2545,
    "L_ListingID": "1182022242",
    "OpenHouseDate": "2026-09-26",
    "OH_StartTime": "10:00:00",
    "OH_EndTime": "17:30:00",
    "OpenHouseType": "Public",
    "OpenHouseRemarks": "8 Floorplans to View!",
    "L_Address": "651 West Cliff St",
    "L_City": "Oakley",
    "L_Zip": "94561",
    "L_SystemPrice": 757860
  }
]
```

It returns `400` for a missing or impossible date, a start after the end, or a
range longer than 366 days. A range with no open houses returns `200 []`.

## Database schema

Two tables are imported from the provided dumps. Their column names follow an
older RETS convention, not standard RESO/MLS names.

### `rets_property`: 55,212 rows, 126 columns

| Column | Type | Meaning |
|---|---|---|
| `id` | int, **primary key** | Row id |
| `L_ListingID` | varchar(255), indexed | MLS listing ID, used in URLs. Kept as a string in queries so the index is used. |
| `L_Address`, `L_City`, `L_State`, `L_Zip` | varchar | Address. City casing is inconsistent, and some ZIPs are ZIP+4. |
| `L_SystemPrice` | int | List price |
| `L_Keyword2` | int | Bedrooms |
| `LM_Dec_3` | decimal(4,1) | Bathrooms |
| `LM_Int2_3` | int | Living area (sqft) |
| `L_Photos` | longtext | JSON array of photo URLs, stored as text |
| `LMD_MP_Latitude`, `LMD_MP_Longitude` | decimal | Coordinates for the map |
| `L_Remarks` | mediumtext | Listing description |
| `YearBuilt` | int | Year built |
| `LotSizeAcres` | decimal(10,4) | Lot size |
| `ListingContractDate` | date | Date listed (used for "newest" sorting) |

### `rets_openhouse`: 13,433 rows

| Column | Type | Meaning |
|---|---|---|
| `id` | int, **primary key** | Row id |
| `L_ListingID` | varchar(255), indexed | The listing this open house belongs to |
| `OpenHouseDate` | date, indexed | Day of the open house |
| `OH_StartTime`, `OH_EndTime` | time | Start and end time |
| `all_data` | longtext | The full source record as a JSON blob. `OpenHouseRemarks` and `OpenHouseType` live inside it, not in their own columns. |

### Relationships

`rets_openhouse.L_ListingID` → `rets_property.L_ListingID` is a one-to-many
relationship (one listing, many open houses). It is a **logical** link only:
the dump defines no foreign key, and the data doesn't satisfy one (see below).

**Indexes added by this project** (`backend/db/property_search_indexes.sql`):
a functional index on `(LOWER(TRIM(L_City)), L_SystemPrice)` for the city
filter, plus indexes on price, beds/baths (covering), listing date and sqft.
The reasoning and EXPLAIN measurements are in
[`backend/db/PERFORMANCE.md`](backend/db/PERFORMANCE.md).

## Known issues and future improvements

### Data issues the app handles

- **`L_Photos` isn't always valid JSON.** 211 rows hold an empty string, and
  any row could be `NULL` or malformed. Both the API and the frontend parse it
  defensively, so a bad value becomes "No photo available" instead of a crash.
- **Missing coordinates.** 786 listings have no or zero lat/lon. The map
  section (the embed and the "Get Directions" link) is left out for them
  instead of pointing at 0,0 in the ocean.
- **Inconsistent city casing** ("irvine", "IRVINE"). Searches compare
  `LOWER(TRIM(L_City))`, backed by a functional index.
- **Null price, beds, baths or sqft.** The cards show "Price unavailable" or "—", never "null".
- **Orphan open houses.** 1,322 open houses belong to listings that aren't in
  `rets_property`. The calendar leaves them out, and
  `/api/properties/:id/openhouses` returns 404 for such IDs.
- **Duplicate listings.** 3 listing IDs appear on more than one row. The
  newest row (`MAX(id)`) is used everywhere.

### Known limitations

- **Photo URLs expire,** especially for sold listings. Refresh the two tables
  from the team lead before a demo, then re-run the index script.
- **PropTypes are documentation only.** React 19 removed runtime propTypes
  checking, so `PropertyCard.propTypes` produces no warnings.
- **Offset pagination slows down at deep pages,** because MySQL still walks
  every skipped id. This is fine at 55k rows.
- **Favorites live in `localStorage`.** They are per browser, and there are no accounts.
- **The index script isn't idempotent.** A second run fails with "Duplicate key name".
- **No production hardening:** CORS allows any origin, and there is no rate
  limiting or authentication.

### Future improvements

- Keyset ("seek") pagination for deep pages
- A `docker-compose.yml` that starts MySQL, imports the data and applies the indexes in one command
- A CI workflow (GitHub Actions) that runs lint and both test suites on every pull request
- Server-side favorites with user accounts
- Deployment (Render/Railway for the API, Vercel/Netlify for the frontend, a hosted MySQL)
- Map clustering on the listings page and full-text search over `L_Remarks` (a `FULLTEXT` index already exists)

## Contributing

Work happens on feature branches off `develop`, and each one is merged with a
pull request that uses [the template](.github/pull_request_template.md).
Commits follow `type(scope): short description`, with types `feat`, `fix`,
`refactor`, `test`, `docs` and `chore`. Nothing is committed directly to `main`.
