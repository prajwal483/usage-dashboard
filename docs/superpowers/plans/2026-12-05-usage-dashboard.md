# Service Usage Dashboard Implementation Plan

> **For Codex:** Work through the tasks in order. Each step is a checkbox (`- [ ]`). Run the
> command in every "Run" step and check the output matches "Expected" before moving on.
> Commit at the end of each task. The design is in
> `docs/superpowers/specs/2026-12-05-usage-dashboard-design.md`; if this plan and the spec
> disagree, stop and ask.

**Goal:** A one-page dashboard an operations lead can open each morning to see which
service needs attention, what was spent, and what the error rate is — built on 30 days of
messy usage data.

**Architecture:** On startup the server reads `data/service-usage.json` once and runs it
through `clean()` (dedupe, fix bad values, drop unknown names, sort). Every API request
runs `summarize()` on those cleaned rows with the query filters. The page is static
HTML + JS that calls the API and renders. All logic is in two pure modules
(`src/clean.js`, `src/metrics.js`) so it is tested without a browser.

**Tech Stack:** Node.js ≥ 18.18, zero npm dependencies. `node:http` for the server,
`node:test` + `node:assert` for tests, plain HTML/CSS/JS with an inline SVG chart.

## Global Constraints

- No npm dependencies. `npm start` must work straight after `git clone` with no install.
- `npm start` → `node server.js`, serving http://localhost:3000 (`PORT` env var overrides).
- `npm test` → `node --test`.
- `data/service-usage.json` is never modified. All fixes happen in `clean()` and are
  reported as issues.
- Known services, exact lowercase names only: `auth-api, payments-api, search,
  notifications, reports, media-resize, web-gateway, ledger`. Never lowercase or
  fuzzy-match other names.
- Error rate is always Σerrors ÷ Σrequests, never an average of daily rates.
- Trend flags compare the last 7 days with the 7 days before. Never day over day.
- Page code uses `textContent`, never `innerHTML`, for anything from the data.
- No secrets, no employer code. Public repo.

## File map

| File | Responsibility |
|------|----------------|
| `package.json` | scripts, engines; no dependencies |
| `.gitignore` | `node_modules/`, OS junk |
| `data/service-usage.json` | raw data (already committed) |
| `src/clean.js` | `clean(raw) → { rows, issues }`, `KNOWN_SERVICES` |
| `src/metrics.js` | `summarize(rows, { service, from, to })` |
| `server.js` | `createServer(dataFile?)`; API + static files; listens when run directly |
| `public/index.html` | page layout and CSS |
| `public/app.js` | fetches API, renders, wires filters |
| `test/clean.test.js` | data-handling tests |
| `test/metrics.test.js` | numbers + flag tests |
| `test/server.test.js` | API tests |
| `test/page.test.js` | serves the page |
| `README.md` | run instructions, decisions, data issues, what I'd change |
| `NOTES.md` | the Codex plan/pushback log |

---

### Task 0: Get Codex's own plan and push back (process, ~5 min)

The brief asks you to have Codex propose a plan and push back on it. Do this before Task 1
and keep the exchange.

- [ ] **Step 1:** Give Codex the brief and the data file only (not this plan) and ask:
  "Read the brief and the data. Propose a plan, and list every data problem you can find."
- [ ] **Step 2:** Compare its answer with the spec. Push back on whatever it gets wrong or
  misses. Common ones:
  - Lowercasing `Payments-API` into payments-api. Check the numbers: 588k requests and
    46 ms look like web-gateway, and web-gateway has no row on 2026-10-19.
  - Averaging daily error rates instead of Σerrors ÷ Σrequests.
  - Day-over-day trend detection, which weekends (about 55% traffic) will trip.
  - Turning a negative cost into its absolute value instead of treating it as unknown.
  - Pulling in a framework or bundler when "one command" is easier with zero dependencies.
- [ ] **Step 3:** Paste the short version of that exchange into `NOTES.md` (created in
  Task 5). Then give Codex this plan and continue with Task 1.

---

### Task 1: Project setup and data cleaning

**Files:**
- Create: `package.json`, `.gitignore`, `src/clean.js`
- Test: `test/clean.test.js`

**Interfaces:**
- Consumes: `data/service-usage.json` (array of
  `{date, service, region, requests, errors, p95_ms, cost_usd}`).
- Produces:
  - `clean(raw: object[]) → { rows: Row[], issues: Issue[] }`
  - `Row = { date: 'YYYY-MM-DD', service, region, requests: number, errors: number, p95_ms: number|null, cost_usd: number|null }`, sorted by date then service.
  - `Issue = { type: 'duplicate'|'negative_cost'|'missing_p95'|'unknown_service', date, service, detail: string }`
  - `KNOWN_SERVICES: string[]` (the 8 names above).

- [ ] **Step 1: Create `package.json`**

```json
{
  "name": "usage-dashboard",
  "version": "1.0.0",
  "private": true,
  "description": "Morning dashboard for 30 days of service usage data",
  "main": "server.js",
  "engines": {
    "node": ">=18.18"
  },
  "scripts": {
    "start": "node server.js",
    "test": "node --test"
  },
  "license": "MIT"
}
```

- [ ] **Step 2: Create `.gitignore`**

```
node_modules/
.DS_Store
Thumbs.db
```

- [ ] **Step 3: Write the failing tests** in `test/clean.test.js`

```js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { clean } = require('../src/clean');

const raw = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'service-usage.json'), 'utf8'));

const row = (overrides) => ({
  date: '2026-10-01', service: 'search', region: 'ap-southeast-1',
  requests: 100, errors: 1, p95_ms: 10, cost_usd: 1, ...overrides,
});

test('drops an exact duplicate and logs it', () => {
  const { rows, issues } = clean([row(), row()]);
  assert.equal(rows.length, 1);
  assert.deepEqual(issues.map((i) => i.type), ['duplicate']);
});

test('negative cost becomes null (unknown), the row stays', () => {
  const { rows, issues } = clean([row({ cost_usd: -130.28 })]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].cost_usd, null);
  assert.equal(issues[0].type, 'negative_cost');
});

test('missing p95 keeps the row with p95 null', () => {
  const { rows, issues } = clean([row({ p95_ms: null }), row({ date: '2026-10-02', p95_ms: undefined })]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].p95_ms, null);
  assert.equal(rows[1].p95_ms, null);
  assert.deepEqual(issues.map((i) => i.type), ['missing_p95', 'missing_p95']);
});

test('unknown service name is excluded, not merged by lowercasing', () => {
  const { rows, issues } = clean([
    row({ service: 'payments-api', requests: 100 }),
    row({ service: 'Payments-API', requests: 588035 }),
  ]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].requests, 100);
  assert.equal(issues[0].type, 'unknown_service');
  assert.match(issues[0].detail, /not a known service/);
});

test('rows come out sorted by date, then service', () => {
  const { rows } = clean([
    row({ date: '2026-10-02', service: 'auth-api' }),
    row({ date: '2026-10-01', service: 'search' }),
    row({ date: '2026-10-01', service: 'ledger' }),
  ]);
  assert.deepEqual(rows.map((r) => `${r.date} ${r.service}`), [
    '2026-10-01 ledger', '2026-10-01 search', '2026-10-02 auth-api',
  ]);
});

test('real data: 239 clean rows and the 5 known issues', () => {
  const { rows, issues } = clean(raw);
  assert.equal(rows.length, 239);
  const count = (type) => issues.filter((i) => i.type === type).length;
  assert.equal(count('duplicate'), 1);
  assert.equal(count('negative_cost'), 1);
  assert.equal(count('missing_p95'), 2);
  assert.equal(count('unknown_service'), 1);
  const unknown = issues.find((i) => i.type === 'unknown_service');
  assert.match(unknown.detail, /web-gateway/);
});
```

- [ ] **Step 4: Run the tests to see them fail**

Run: `npm test`
Expected: FAIL with `Cannot find module '../src/clean'`.

- [ ] **Step 5: Implement `src/clean.js`**

```js
'use strict';

const KNOWN_SERVICES = [
  'auth-api', 'payments-api', 'search', 'notifications',
  'reports', 'media-resize', 'web-gateway', 'ledger',
];
const FIELDS = ['date', 'service', 'region', 'requests', 'errors', 'p95_ms', 'cost_usd'];

// Turns the raw records into rows we trust, plus a list of what we changed or dropped.
function clean(raw) {
  const rows = [];
  const issues = [];
  const seen = new Set();

  for (const rec of raw) {
    const issue = (type, detail) => issues.push({ type, date: rec.date, service: rec.service, detail });

    // Exact names only. Lowercasing "Payments-API" would merge web-gateway-sized
    // traffic into payments-api, so unknown names are excluded instead.
    if (!KNOWN_SERVICES.includes(rec.service)) {
      issue('unknown_service', '');
      continue;
    }

    const key = JSON.stringify(FIELDS.map((f) => rec[f]));
    if (seen.has(key)) {
      issue('duplicate', 'Exact duplicate of an earlier row; second copy dropped.');
      continue;
    }
    seen.add(key);

    const row = {};
    for (const f of FIELDS) row[f] = rec[f];

    if (typeof row.cost_usd === 'number' && row.cost_usd < 0) {
      issue('negative_cost', `cost_usd was ${row.cost_usd}; treated as unknown and left out of cost totals.`);
      row.cost_usd = null;
    }
    if (row.p95_ms == null) {
      row.p95_ms = null;
      issue('missing_p95', 'p95_ms missing; row kept, left out of p95 averages.');
    }
    rows.push(row);
  }

  rows.sort((a, b) => a.date.localeCompare(b.date) || a.service.localeCompare(b.service));

  // Now that all rows are in, say which known service has no row on that day.
  for (const issue of issues) {
    if (issue.type !== 'unknown_service') continue;
    const present = new Set(rows.filter((r) => r.date === issue.date).map((r) => r.service));
    const missing = KNOWN_SERVICES.filter((s) => !present.has(s));
    issue.detail = `"${issue.service}" is not a known service; row excluded.` +
      (missing.length ? ` Services with no row that day: ${missing.join(', ')}.` : '');
  }

  return { rows, issues };
}

module.exports = { clean, KNOWN_SERVICES };
```

- [ ] **Step 6: Run the tests to see them pass**

Run: `npm test`
Expected: `# pass 6`, `# fail 0`.

- [ ] **Step 7: Commit**

```bash
git add package.json .gitignore src/clean.js test/clean.test.js
git commit -m "feat: clean usage data (duplicates, bad cost, missing p95, unknown names)"
```

---

### Task 2: Metrics and trend flags

**Files:**
- Create: `src/metrics.js`
- Test: `test/metrics.test.js`

**Interfaces:**
- Consumes: `Row[]` and `KNOWN_SERVICES` from `src/clean.js`.
- Produces: `summarize(rows: Row[], { service?, from?, to? } = {})`, which returns:

```
{
  range:    { from: string|null, to: string|null },     // dates actually covered
  headline: { totalCost: number, errorRate: number|null, flaggedCount: number },
  services: [{ service, requests, errors, errorRate, avgP95, cost, flagged: boolean }],  // flagged first, then errorRate desc
  daily:    [{ date, requests, errors, errorRate, cost }],                               // date asc
  flags:    [{ service, metric: 'errorRate'|'avgP95', before, after, ratio }],
  flagsNote: string|null   // set when there are fewer than 14 days or no data
}
```

`errorRate` values are fractions (0.0084 = 0.84%). Flag rule: `after ≥ 1.5 × before`
**and** `after − before ≥ 0.005` (error rate) or `≥ 100` ms (p95).

- [ ] **Step 1: Write the failing tests** in `test/metrics.test.js`

```js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { clean } = require('../src/clean');
const { summarize } = require('../src/metrics');

const raw = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'service-usage.json'), 'utf8'));
const { rows } = clean(raw);

const row = (overrides) => ({
  date: '2026-10-01', service: 'search', region: 'ap-southeast-1',
  requests: 100, errors: 1, p95_ms: 10, cost_usd: 1, ...overrides,
});

test('error rate is total errors / total requests, not the mean of daily rates', () => {
  const s = summarize([
    row({ date: '2026-10-01', requests: 1000, errors: 10 }),
    row({ date: '2026-10-02', requests: 10, errors: 5 }),
  ]);
  assert.equal(s.headline.errorRate, 15 / 1010); // a mean of daily rates would say 25.5%
});

test('null cost and null p95 are left out of totals and averages', () => {
  const s = summarize([
    row({ date: '2026-10-01', cost_usd: 5, p95_ms: 100 }),
    row({ date: '2026-10-02', cost_usd: null, p95_ms: null }),
  ]);
  assert.equal(s.headline.totalCost, 5);
  assert.equal(s.services[0].avgP95, 100);
});

test('service and date filters narrow the data', () => {
  const s = summarize(rows, { service: 'ledger', from: '2026-10-05', to: '2026-10-11' });
  assert.deepEqual(s.services.map((x) => x.service), ['ledger']);
  assert.equal(s.daily.length, 7);
  assert.deepEqual(s.range, { from: '2026-10-05', to: '2026-10-11' });
});

test('real data: search is flagged on error rate and p95, nothing else is', () => {
  const s = summarize(rows);
  assert.deepEqual(s.flags.map((f) => `${f.service}:${f.metric}`), ['search:errorRate', 'search:avgP95']);
  assert.equal(s.headline.flaggedCount, 1);
  assert.equal(s.services[0].service, 'search');
  assert.equal(s.services[0].flagged, true);
});

test('fewer than 14 days gives no flags and says why', () => {
  const s = summarize(rows, { from: '2026-10-20', to: '2026-10-30' });
  assert.deepEqual(s.flags, []);
  assert.match(s.flagsNote, /14 days/);
});

test('an empty range returns empty results, not an error', () => {
  const s = summarize(rows, { from: '2027-01-01' });
  assert.deepEqual(s.services, []);
  assert.equal(s.headline.errorRate, null);
  assert.equal(s.range.from, null);
});
```

- [ ] **Step 2: Run the tests to see them fail**

Run: `npm test`
Expected: FAIL with `Cannot find module '../src/metrics'`.

- [ ] **Step 3: Implement `src/metrics.js`**

```js
'use strict';

const { KNOWN_SERVICES } = require('./clean');

const DAY_MS = 24 * 60 * 60 * 1000;
const MIN_DAYS_FOR_FLAGS = 14;

function addDays(date, n) {
  return new Date(Date.parse(date) + n * DAY_MS).toISOString().slice(0, 10);
}

function daysInclusive(from, to) {
  return Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS) + 1;
}

function round2(x) {
  return Math.round(x * 100) / 100;
}

// Error rate is total errors / total requests. Averaging daily rates would let a
// quiet day count as much as a busy one.
function totals(rows) {
  let requests = 0, errors = 0, cost = 0, p95Sum = 0, p95Count = 0;
  for (const r of rows) {
    requests += r.requests;
    errors += r.errors;
    if (r.cost_usd != null) cost += r.cost_usd;
    if (r.p95_ms != null) { p95Sum += r.p95_ms; p95Count += 1; }
  }
  return {
    requests,
    errors,
    errorRate: requests ? errors / requests : null,
    avgP95: p95Count ? p95Sum / p95Count : null,
    cost: round2(cost),
  };
}

function rose(before, after, minDelta) {
  return before != null && after != null && before > 0 &&
    after >= 1.5 * before && after - before >= minDelta;
}

// Last 7 days vs the 7 before. Whole weeks, so the weekend dip cancels out.
function findFlags(rows, from, to) {
  if (daysInclusive(from, to) < MIN_DAYS_FOR_FLAGS) {
    return { flags: [], note: `Pick at least ${MIN_DAYS_FOR_FLAGS} days to compare week over week.` };
  }
  const lastStart = addDays(to, -6);
  const prevStart = addDays(to, -13);
  const prevEnd = addDays(to, -7);
  const flags = [];

  for (const service of KNOWN_SERVICES) {
    const mine = rows.filter((r) => r.service === service);
    if (!mine.length) continue;
    const before = totals(mine.filter((r) => r.date >= prevStart && r.date <= prevEnd));
    const after = totals(mine.filter((r) => r.date >= lastStart && r.date <= to));

    if (rose(before.errorRate, after.errorRate, 0.005)) {
      flags.push({ service, metric: 'errorRate', before: before.errorRate, after: after.errorRate, ratio: after.errorRate / before.errorRate });
    }
    if (rose(before.avgP95, after.avgP95, 100)) {
      flags.push({ service, metric: 'avgP95', before: before.avgP95, after: after.avgP95, ratio: after.avgP95 / before.avgP95 });
    }
  }
  return { flags, note: null };
}

function summarize(allRows, { service, from, to } = {}) {
  const rows = allRows.filter((r) =>
    (!service || r.service === service) &&
    (!from || r.date >= from) &&
    (!to || r.date <= to));

  const dates = rows.map((r) => r.date).sort();
  const range = { from: dates[0] || null, to: dates[dates.length - 1] || null };

  const { flags, note } = rows.length
    ? findFlags(rows, range.from, range.to)
    : { flags: [], note: 'No data in this range.' };
  const flagged = new Set(flags.map((f) => f.service));

  const services = KNOWN_SERVICES
    .filter((s) => rows.some((r) => r.service === s))
    .map((s) => ({ service: s, ...totals(rows.filter((r) => r.service === s)), flagged: flagged.has(s) }))
    .sort((a, b) => (b.flagged - a.flagged) || (b.errorRate - a.errorRate));

  const byDate = new Map();
  for (const r of rows) {
    if (!byDate.has(r.date)) byDate.set(r.date, []);
    byDate.get(r.date).push(r);
  }
  const daily = [...byDate.keys()].sort().map((date) => {
    const t = totals(byDate.get(date));
    return { date, requests: t.requests, errors: t.errors, errorRate: t.errorRate, cost: t.cost };
  });

  const all = totals(rows);
  return {
    range,
    headline: { totalCost: all.cost, errorRate: all.errorRate, flaggedCount: flagged.size },
    services,
    daily,
    flags,
    flagsNote: note,
  };
}

module.exports = { summarize };
```

- [ ] **Step 4: Run the tests to see them pass**

Run: `npm test`
Expected: `# pass 12`, `# fail 0`.

- [ ] **Step 5: Commit**

```bash
git add src/metrics.js test/metrics.test.js
git commit -m "feat: summary numbers and week-over-week trend flags"
```

---

### Task 3: API server

**Files:**
- Create: `server.js`
- Test: `test/server.test.js`

**Interfaces:**
- Consumes: `clean`, `KNOWN_SERVICES`, `summarize`.
- Produces:
  - `createServer(dataFile?: string) → http.Server` (not listening yet).
  - `GET /api/summary?service=&from=&to=` → 200 with the `summarize()` output. Returns 400
    `{ error }` for an unknown service, a date that isn't `YYYY-MM-DD`, or `from > to`.
  - `GET /api/issues` → 200 with `Issue[]`.
  - Any other path is served from `public/` (`/` → `index.html`), or 404 `{ error }`.
  - `node server.js` listens on `PORT` or 3000.

- [ ] **Step 1: Write the failing tests** in `test/server.test.js`

```js
'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('../server');

let server;
let base;

before(async () => {
  server = createServer();
  await new Promise((resolve) => server.listen(0, resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.closeAllConnections?.();
  server.close();
});

test('GET /api/summary returns the summary with search flagged', async () => {
  const res = await fetch(`${base}/api/summary`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.headline.flaggedCount, 1);
  assert.equal(body.services.length, 8);
});

test('GET /api/summary applies the service filter', async () => {
  const body = await (await fetch(`${base}/api/summary?service=ledger`)).json();
  assert.deepEqual(body.services.map((s) => s.service), ['ledger']);
});

test('unknown service is a 400', async () => {
  const res = await fetch(`${base}/api/summary?service=Payments-API`);
  assert.equal(res.status, 400);
  assert.match((await res.json()).error, /Unknown service/);
});

test('malformed or reversed dates are a 400', async () => {
  assert.equal((await fetch(`${base}/api/summary?from=10/01/2026`)).status, 400);
  assert.equal((await fetch(`${base}/api/summary?from=2026-10-20&to=2026-10-01`)).status, 400);
});

test('GET /api/issues lists the 5 data issues', async () => {
  const body = await (await fetch(`${base}/api/issues`)).json();
  assert.equal(body.length, 5);
});

test('unknown paths are a 404', async () => {
  assert.equal((await fetch(`${base}/nope.txt`)).status, 404);
});
```

- [ ] **Step 2: Run the tests to see them fail**

Run: `npm test`
Expected: FAIL with `Cannot find module '../server'`.

- [ ] **Step 3: Implement `server.js`**

```js
'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { clean, KNOWN_SERVICES } = require('./src/clean');
const { summarize } = require('./src/metrics');

const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_FILE = path.join(__dirname, 'data', 'service-usage.json');
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
};
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

function handleSummary(url, res, rows) {
  const service = url.searchParams.get('service') || undefined;
  const from = url.searchParams.get('from') || undefined;
  const to = url.searchParams.get('to') || undefined;

  if (service && !KNOWN_SERVICES.includes(service)) {
    return sendJson(res, 400, { error: `Unknown service: ${service}` });
  }
  for (const d of [from, to]) {
    if (d && !DATE_RE.test(d)) return sendJson(res, 400, { error: `Dates must be YYYY-MM-DD, got: ${d}` });
  }
  if (from && to && from > to) {
    return sendJson(res, 400, { error: '"from" must not be after "to"' });
  }
  return sendJson(res, 200, summarize(rows, { service, from, to }));
}

function serveStatic(url, res) {
  const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
  const full = path.join(PUBLIC_DIR, file);
  const type = TYPES[path.extname(full)];
  if (!full.startsWith(PUBLIC_DIR + path.sep) || !type) {
    return sendJson(res, 404, { error: 'Not found' });
  }
  fs.readFile(full, (err, buf) => {
    if (err) return sendJson(res, 404, { error: 'Not found' });
    res.writeHead(200, { 'Content-Type': type });
    res.end(buf);
  });
}

// Data is cleaned once at startup; every request works on the cleaned rows.
function createServer(dataFile = DATA_FILE) {
  const { rows, issues } = clean(JSON.parse(fs.readFileSync(dataFile, 'utf8')));

  return http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/api/summary') return handleSummary(url, res, rows);
    if (url.pathname === '/api/issues') return sendJson(res, 200, issues);
    return serveStatic(url, res);
  });
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  createServer().listen(port, () => {
    console.log(`Dashboard running at http://localhost:${port}`);
  });
}

module.exports = { createServer };
```

- [ ] **Step 4: Run the tests to see them pass**

Run: `npm test`
Expected: `# pass 18`, `# fail 0`.

- [ ] **Step 5: Smoke-test by hand**

Run: `npm start`, then in another terminal: `curl "http://localhost:3000/api/summary?service=search"`
Expected: JSON that includes `"flags":[{"service":"search","metric":"errorRate",...`. Stop the server with Ctrl+C.

- [ ] **Step 6: Commit**

```bash
git add server.js test/server.test.js
git commit -m "feat: API for summary and data issues"
```

---

### Task 4: The page

**Files:**
- Create: `public/index.html`, `public/app.js`
- Test: `test/page.test.js`

**Interfaces:**
- Consumes: `GET /api/summary`, `GET /api/issues` (shapes above).
- Produces: the page. From top to bottom:
  1. "Needs attention" banner
  2. filters (service, from, to, Reset)
  3. three tiles
  4. per-service table, worst first
  5. daily error-rate SVG chart
  6. collapsible "Data issues (N)"

- [ ] **Step 1: Write the failing test** in `test/page.test.js`

```js
'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('../server');

let server;
let base;

before(async () => {
  server = createServer();
  await new Promise((resolve) => server.listen(0, resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.closeAllConnections?.();
  server.close();
});

test('GET / serves the page', async () => {
  const res = await fetch(`${base}/`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/html/);
  assert.match(await res.text(), /id="attention"/);
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `npm test`
Expected: 1 failing test, `GET / serves the page` (404).

- [ ] **Step 3: Create `public/index.html`**

```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Service usage: morning check</title>
  <style>
    :root { --bg: #f6f7f9; --card: #fff; --ink: #1d2330; --muted: #677084; --line: #e1e4ea;
            --bad: #b42318; --bad-bg: #fef3f2; --ok: #067647; --ok-bg: #ecfdf3; --accent: #2e5bff; }
    * { box-sizing: border-box; }
    body { margin: 0; background: var(--bg); color: var(--ink); font: 15px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; }
    main { max-width: 1000px; margin: 0 auto; padding: 24px 16px 48px; }
    h1 { margin: 0; font-size: 22px; }
    h2 { font-size: 15px; margin: 0 0 8px; color: var(--muted); font-weight: 600; }
    .muted { color: var(--muted); margin: 2px 0 16px; }
    section, details { background: var(--card); border: 1px solid var(--line); border-radius: 10px; padding: 14px 16px; margin-bottom: 14px; }
    .banner { border-width: 1px; }
    .banner.bad { background: var(--bad-bg); border-color: #fecdca; color: var(--bad); }
    .banner.ok { background: var(--ok-bg); border-color: #abefc6; color: var(--ok); }
    .banner ul { margin: 6px 0 0; padding-left: 20px; }
    #filters { display: flex; gap: 12px; flex-wrap: wrap; align-items: end; margin-bottom: 14px; }
    #filters label { display: flex; flex-direction: column; font-size: 13px; color: var(--muted); gap: 4px; }
    select, input, button { font: inherit; padding: 6px 8px; border: 1px solid var(--line); border-radius: 6px; background: #fff; }
    button { cursor: pointer; }
    .tiles { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; background: none; border: 0; padding: 0; }
    .tile { background: var(--card); border: 1px solid var(--line); border-radius: 10px; padding: 14px 16px; }
    .tile .label { display: block; font-size: 13px; color: var(--muted); }
    .tile .value { display: block; font-size: 28px; font-weight: 650; margin-top: 4px; }
    table { width: 100%; border-collapse: collapse; }
    th, td { text-align: right; padding: 7px 8px; border-bottom: 1px solid var(--line); font-variant-numeric: tabular-nums; }
    th:first-child, td:first-child { text-align: left; }
    th { font-size: 13px; color: var(--muted); font-weight: 600; }
    tr.flagged td { color: var(--bad); font-weight: 600; }
    #chart { width: 100%; height: auto; }
    #chart .line { fill: none; stroke: var(--accent); stroke-width: 2; }
    #chart .axis { stroke: var(--line); }
    #chart text { font-size: 12px; fill: var(--muted); }
    summary { cursor: pointer; font-weight: 600; }
    #issue-list { margin: 8px 0 0; padding-left: 20px; }
    .error { color: var(--bad); }
    @media (max-width: 640px) { .tiles { grid-template-columns: 1fr; } }
  </style>
</head>
<body>
  <main>
    <h1>Service usage</h1>
    <p id="range" class="muted">Loading…</p>

    <section id="attention" class="banner" aria-live="polite"></section>

    <form id="filters">
      <label>Service
        <select id="service"><option value="">All services</option></select>
      </label>
      <label>From <input type="date" id="from"></label>
      <label>To <input type="date" id="to"></label>
      <button type="button" id="reset">Reset</button>
    </form>

    <p id="error" class="error" hidden></p>

    <section class="tiles">
      <div class="tile"><span class="label">Total cost</span><span id="tile-cost" class="value">–</span></div>
      <div class="tile"><span class="label">Error rate</span><span id="tile-errors" class="value">–</span></div>
      <div class="tile"><span class="label">Services needing attention</span><span id="tile-flagged" class="value">–</span></div>
    </section>

    <section>
      <h2>By service (worst first)</h2>
      <table>
        <thead><tr><th>Service</th><th>Requests</th><th>Error rate</th><th>Avg p95</th><th>Cost</th></tr></thead>
        <tbody id="services"></tbody>
      </table>
    </section>

    <section>
      <h2>Daily error rate</h2>
      <svg id="chart" viewBox="0 0 800 200" role="img" aria-label="Daily error rate"></svg>
    </section>

    <details id="issues">
      <summary>Data issues (<span id="issue-count">0</span>)</summary>
      <ul id="issue-list"></ul>
    </details>
  </main>
  <script src="app.js"></script>
</body>
</html>
```

- [ ] **Step 4: Create `public/app.js`**

```js
'use strict';

const $ = (id) => document.getElementById(id);
const FILTER_IDS = ['service', 'from', 'to'];
const SVG_NS = 'http://www.w3.org/2000/svg';

const pct = (x) => (x == null ? '–' : (x * 100).toFixed(2) + '%');
const ms = (x) => (x == null ? '–' : Math.round(x) + ' ms');
const usd = (x) => '$' + x.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const int = (x) => x.toLocaleString('en-US');

function showError(message) {
  $('error').textContent = message;
  $('error').hidden = !message;
}

async function getJson(url) {
  const res = await fetch(url);
  const body = await res.json();
  if (!res.ok) throw new Error(body.error || res.statusText);
  return body;
}

function describeFlag(f) {
  return f.metric === 'errorRate'
    ? `error rate ${pct(f.before)} → ${pct(f.after)}`
    : `p95 ${ms(f.before)} → ${ms(f.after)}`;
}

function renderAttention(d) {
  const box = $('attention');
  box.replaceChildren();
  if (d.flagsNote) {
    box.className = 'banner';
    box.textContent = d.flagsNote;
    return;
  }
  if (!d.flags.length) {
    box.className = 'banner ok';
    box.textContent = 'Nothing trending worse (last 7 days vs the 7 before).';
    return;
  }
  box.className = 'banner bad';
  const title = document.createElement('strong');
  title.textContent = 'Needs attention: last 7 days vs the 7 before';
  const list = document.createElement('ul');
  const byService = new Map();
  for (const f of d.flags) byService.set(f.service, [...(byService.get(f.service) || []), f]);
  for (const [service, flags] of byService) {
    const li = document.createElement('li');
    li.textContent = `${service}: ${flags.map(describeFlag).join(', ')}`;
    list.append(li);
  }
  box.append(title, list);
}

function renderTable(services) {
  const body = $('services');
  body.replaceChildren();
  for (const s of services) {
    const tr = document.createElement('tr');
    if (s.flagged) tr.className = 'flagged';
    for (const value of [s.service, int(s.requests), pct(s.errorRate), ms(s.avgP95), usd(s.cost)]) {
      const td = document.createElement('td');
      td.textContent = value;
      tr.append(td);
    }
    body.append(tr);
  }
}

function svg(tag, attrs, text) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  if (text != null) el.textContent = text;
  return el;
}

function renderChart(daily) {
  const chart = $('chart');
  chart.replaceChildren();
  if (daily.length < 2) return;
  const W = 800, H = 200, PAD = 34;
  const max = Math.max(...daily.map((d) => d.errorRate || 0)) || 1;
  const x = (i) => PAD + (i * (W - 2 * PAD)) / (daily.length - 1);
  const y = (v) => H - PAD - (v / max) * (H - 2 * PAD);

  chart.append(
    svg('line', { class: 'axis', x1: PAD, x2: W - PAD, y1: H - PAD, y2: H - PAD }),
    svg('line', { class: 'axis', x1: PAD, x2: W - PAD, y1: PAD, y2: PAD }),
    svg('polyline', { class: 'line', points: daily.map((d, i) => `${x(i)},${y(d.errorRate || 0)}`).join(' ') }),
    svg('text', { x: PAD, y: PAD - 8 }, `${pct(max)} max`),
    svg('text', { x: PAD, y: H - 10 }, daily[0].date),
    svg('text', { x: W - PAD, y: H - 10, 'text-anchor': 'end' }, daily[daily.length - 1].date),
  );
}

function render(d) {
  $('range').textContent = d.range.from ? `${d.range.from} to ${d.range.to}` : 'No data in this range';
  renderAttention(d);
  $('tile-cost').textContent = usd(d.headline.totalCost);
  $('tile-errors').textContent = pct(d.headline.errorRate);
  $('tile-flagged').textContent = d.headline.flaggedCount;
  renderTable(d.services);
  renderChart(d.daily);
}

async function load() {
  const params = new URLSearchParams();
  for (const id of FILTER_IDS) if ($(id).value) params.set(id, $(id).value);
  try {
    render(await getJson('/api/summary?' + params));
    showError('');
  } catch (err) {
    showError('Could not load data: ' + err.message);
  }
}

async function loadIssues() {
  const issues = await getJson('/api/issues');
  $('issue-count').textContent = issues.length;
  $('issue-list').replaceChildren(...issues.map((i) => {
    const li = document.createElement('li');
    li.textContent = `${i.date} · ${i.service}: ${i.detail}`;
    return li;
  }));
}

async function init() {
  const first = await getJson('/api/summary');
  for (const name of first.services.map((s) => s.service).sort()) {
    $('service').append(new Option(name, name));
  }
  for (const id of ['from', 'to']) {
    $(id).min = first.range.from;
    $(id).max = first.range.to;
  }
  render(first);

  for (const id of FILTER_IDS) $(id).addEventListener('change', load);
  $('reset').addEventListener('click', () => {
    for (const id of FILTER_IDS) $(id).value = '';
    load();
  });
  await loadIssues();
}

init().catch((err) => showError('Could not load data: ' + err.message));
```

- [ ] **Step 5: Run the tests to see them pass**

Run: `npm test`
Expected: `# pass 19`, `# fail 0`.

- [ ] **Step 6: Check it in a browser**

Run: `npm start` and open http://localhost:3000. Check each of these:
- Red banner: `search: error rate 0.84% → 2.70%, p95 331 ms → 1059 ms`.
- Tiles: Total cost `$16,713.25`, Error rate `0.38%`, Services needing attention `1`.
- Table: search is first, in red.
- Choose `ledger` in the dropdown. The banner turns green and the table shows one row.
- Set From to 2026-10-20. The banner says to pick at least 14 days. Reset restores everything.
- Expand "Data issues (5)". It shows 5 lines, and the 2026-10-19 one mentions web-gateway.
- Take a screenshot for the README (`docs/screenshot.png`).

- [ ] **Step 7: Commit**

```bash
git add public/ test/page.test.js docs/screenshot.png
git commit -m "feat: dashboard page with attention banner, filters, table, chart, data issues"
```

---

### Task 5: README and notes

**Files:**
- Create: `README.md`, `NOTES.md`

- [ ] **Step 1: Write `README.md`.** Check the numbers against the running app, and
  rewrite the "What I'd change" and "Where I stopped" sections in your own words before
  submitting.

~~~~markdown
# Service usage dashboard

The page an operations lead opens first each morning: which service is getting worse,
what we spent, and how many requests failed. It covers 30 days of usage data for 8 services.

![screenshot](docs/screenshot.png)

## Run it

Needs Node.js 18.18 or newer. There are no dependencies to install.

```bash
npm start   # http://localhost:3000
npm test    # 19 tests
```

## What the page shows, and why

1. **Needs attention.** Each service's last 7 days are compared with the 7 days before.
   A service is flagged when its error rate or p95 rose by at least 50% *and* by a
   meaningful amount (+0.5 percentage points, or +100 ms). Whole weeks are compared
   because weekend traffic is about 55% of weekday traffic, so a day-over-day comparison
   would cry wolf every Monday. On this data it flags **search**: error rate 0.84% → 2.70%,
   p95 331 ms → 1059 ms. Nothing else moves.
2. **Three numbers:**
   - Total cost
   - Overall error rate, computed as Σerrors ÷ Σrequests rather than an average of daily rates
   - How many services need attention
3. **Per-service table, worst first.** This is where you go after the banner.
4. **Daily error-rate chart.** It shows when the problem started (around 2026-10-20 for search).
5. **Data issues.** Everything the cleaning step changed or dropped, so nothing is hidden.

Filters: service, and a from/to date range. The trend flags need at least 14 days in the
range, and the page says so when there aren't enough.

## Data problems I found and what I did

| Problem | Where | What I did |
|---------|-------|------------|
| Exact duplicate row | payments-api, 2026-10-12 | Dropped the second copy |
| Negative cost (−130.28) | search, 2026-10-09 | Treated as unknown and left out of cost totals. I didn't flip the sign, because I can't tell whether it's a refund or a bug |
| Missing p95 | media-resize 10-05, auth-api 10-15 | Kept the row (requests and errors are fine), left out of p95 averages |
| `"Payments-API"` row | 2026-10-19 | **Excluded.** Its numbers (588k requests, 46 ms) look like web-gateway, which has no row that day. Lowercasing it into payments-api would double that day's traffic, and relabeling it would be a guess. It's listed in Data issues instead |
| Rows out of order | 10-25 / 10-26 | Sorted by date, then service |
| Weekend dips | every weekend | Not an error. It's why trends compare whole weeks |

The raw file is never edited. All of this happens in `src/clean.js`, and `test/clean.test.js` covers each case.

## How it's built

- `src/clean.js`: raw records → trusted rows plus a list of issues. A pure function.
- `src/metrics.js`: rows plus filters → headline numbers, per-service table, daily series, flags. A pure function.
- `server.js`: `node:http`. Cleans once at startup, then serves `/api/summary`, `/api/issues`, and `public/`.
- `public/`: plain HTML and JS, with an inline SVG chart. No build step.

I used zero dependencies so that "one command" really is one command after cloning.

## What I skipped

- **Search box.** With 8 services the dropdown already does the job, and a search box would
  add UI without helping a decision.
- No database, auth, or deployment. The data is one static file.

## One thing I'd change

Fix the data at the source. The bad row exists because `service` is free text. I'd have
the producer send a canonical service ID and reject unknown ones. Then the dashboard
wouldn't have to guess, and that row would have landed under web-gateway, where it
belongs. After that, I'd push the "needs attention" flags out as an alert instead of
waiting for someone to open the page.

## Where I stopped

All of the core and three of the four stretches are done (date range, trend flags, tests).
Search was skipped on purpose, as explained above.

## How I worked

Built with Codex. See [NOTES.md](NOTES.md) for its first plan and where I pushed back.
~~~~

- [ ] **Step 2: Write `NOTES.md`** with the Task 0 exchange: what Codex proposed, what you
  pushed back on, and what changed as a result. Keep it short and honest.

- [ ] **Step 3: Final check from a clean clone**

```bash
git clone <your-repo-url> /tmp/check && cd /tmp/check && npm test && npm start
```

Expected: 19 pass, and the server prints `Dashboard running at http://localhost:3000`.

- [ ] **Step 4: Commit and push**

```bash
git add README.md NOTES.md
git commit -m "docs: README with decisions, data issues and next steps; Codex notes"
git push -u origin main
```
