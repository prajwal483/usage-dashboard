# Service Usage Dashboard — Design

## Goal

An operations lead has 30 days of usage data (2026-10-01 → 2026-10-30) for 8 services and
ten minutes each morning. Build the page they open first: it should tell them, without
digging, which service needs attention today and what the spend looks like.

## Constraints

- Any stack; one command to run. Chosen: **Node.js, zero dependencies** (`node:http`,
  `node:test`, plain HTML/JS). `npm start` works straight after clone — no install step.
- ~60 minutes of build time. Built with Codex from this spec.
- Public repo, no secrets.

## Scope

Core: small API serving the data, a page showing it, 2–3 decision numbers, filter by service.

Stretches included: date range filter, automatic "needs attention" flags, tests for data
handling.

Stretch skipped on purpose: **search**. With 8 services the service dropdown already does
the job; a search box would add UI without helping a decision. (Say so in the README.)

## Data rough edges and how each is handled

| # | Issue | Where | Handling |
|---|-------|-------|----------|
| 1 | Exact duplicate row | payments-api, 2026-10-12 | Drop the second copy; log an issue |
| 2 | Negative cost `-130.28` | search, 2026-10-09 | Set `cost_usd` to `null` (unknown), exclude from cost totals; log an issue |
| 3 | `p95_ms: null` | media-resize 10-05, auth-api 10-15 | Keep row (requests/errors are fine); exclude from p95 averages; log an issue |
| 4 | Service `"Payments-API"` with web-gateway-shaped numbers (588k req, 46 ms, $147); web-gateway has no row that day | 2026-10-19 | Name is not in the known set → **exclude the row entirely**, log an issue noting it likely belongs to web-gateway. Do NOT lowercase-merge into payments-api (would double its traffic). Web-gateway has a one-day gap. |
| 5 | Rows out of date order | search 10-26 early; ledger 10-25 after 10-26 rows | Sort by date, then service |
| 6 | Weekends run at ~55% of weekday traffic | every Sat/Sun | Not an error, but trend detection compares whole 7-day windows so weekends cancel out |

Known service set (hard-coded): `auth-api, payments-api, search, notifications, reports,
media-resize, web-gateway, ledger`.

Each issue is an object `{ type, date, service, detail }`, where `type` is one of
`duplicate | negative_cost | missing_p95 | unknown_service`.

## Architecture

```
data/service-usage.json   raw file, never modified
src/clean.js              clean(raw) -> { rows, issues }            (pure)
src/metrics.js            summarize(rows, { service, from, to })     (pure)
server.js                 node:http; cleans once at startup, serves API + public/
public/index.html         page shell + CSS
public/app.js             fetches API, renders, wires filters
test/clean.test.js
test/metrics.test.js
test/server.test.js       API: filters, 400s, issues, 404
test/page.test.js         serves the page
package.json              "start": "node server.js", "test": "node --test"
README.md
```

Data flow: startup → read JSON → `clean()` → keep `{rows, issues}` in memory → each
request calls `summarize()` on the cleaned rows with the query filters → page renders the
JSON. All logic lives in the two pure modules so it is testable without a server or browser.

## `clean(raw)`

Input: the parsed array. Output: `{ rows, issues }`.

1. For each record, check the service is in the known set; if not → `unknown_service` issue, skip.
2. Dedupe on the full record (`JSON.stringify` of fields in fixed order); repeats →
   `duplicate` issue, skip.
3. `cost_usd < 0` → set to `null`, `negative_cost` issue.
4. `p95_ms == null` → keep as `null`, `missing_p95` issue.
5. Sort by `date` then `service`.

## `summarize(rows, { service, from, to })`

Filters rows by optional `service` (exact match), `from`/`to` (inclusive `YYYY-MM-DD`).
Returns:

- `range`: `{ from, to }` actually covered.
- `headline`:
  - `totalCost` — sum of non-null `cost_usd`.
  - `errorRate` — Σerrors ÷ Σrequests (never an average of daily rates).
  - `flaggedCount` — number of services flagged (see below).
- `services[]` — one row per service: `service, requests, errors, errorRate, avgP95
  (mean of non-null), cost, flagged` — sorted flagged first, then by errorRate desc.
- `daily[]` — per date: `date, requests, errors, errorRate, cost` (for the chart).
- `flags[]` — `{ service, metric, before, after, ratio }`.

### Flag rule

Within the filtered range, compare the **last 7 days** against the **7 days before** them
(per service). Flag a metric when it rose by ≥50% *and* by a meaningful absolute amount:

- error rate: `after ≥ 1.5 × before` and `after − before ≥ 0.5` percentage points
- avg p95: `after ≥ 1.5 × before` and `after − before ≥ 100 ms`

If the range has fewer than 14 days, return no flags and say so (`flagsNote`).

Expected on the full data (last = 10-24..10-30, prev = 10-17..10-23): **search** flagged on
both — error rate 0.84% → 2.70%, avg p95 331 ms → 1059 ms. No other service flagged.

## API

- `GET /api/summary?service=&from=&to=` → `summarize()` output. Unknown service or
  malformed date → `400 { error }`.
- `GET /api/issues` → `issues[]`.
- `GET /` and static files from `public/`. Anything else → 404.
- Port `process.env.PORT || 3000`.

## Page (top to bottom)

1. **Needs attention** banner (red) listing each flag in plain words, e.g.
   "search — p95 331 → 1059 ms, error rate 0.84% → 2.70% (last 7 days vs prior 7)".
   Green "Nothing trending worse" when there are no flags.
2. Filters: service dropdown (All + 8), from / to date inputs (min/max = data range).
3. Three tiles: Total cost, Error rate, Services needing attention.
4. Per-service table, worst first, flagged rows highlighted.
5. Daily error-rate line chart (inline SVG, no library).
6. Collapsible "Data issues (N)" panel listing every issue from `/api/issues`.

Filters re-fetch `/api/summary`. Fetch failure shows an inline error message, not a blank page.

## Testing

`node --test`:

- clean: duplicate dropped; negative cost → null; null p95 kept; `Payments-API` excluded
  and not merged into payments-api; output sorted; issue count = 5 (1 dup, 1 cost, 2 p95,
  1 unknown) and row count = 239.
- metrics: error rate is Σerrors/Σrequests (hand-built fixture where averaging daily rates
  gives a different answer); null p95 / null cost excluded; service + date filters work;
  search flagged on the real data, auth-api not; <14 days → no flags.

## README must cover

How to run (`npm start`, `npm test`); what the page shows and why those numbers; the data
issues table above; what was skipped and why; where time ran out (if it did); one thing
I'd change — e.g. have the source emit a canonical service ID instead of a free-text name,
and push the flags as alerts rather than waiting for someone to open the page.

## Process note (Codex)

Ask Codex to read the brief and propose a plan, then push back with specifics from this
spec ("don't average daily error rates", "don't lowercase service names", "compare
week-over-week, not day-over-day"). Keep that exchange in `NOTES.md` for the reviewers.
