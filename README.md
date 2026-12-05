# Service usage dashboard

A morning check for an operations lead: recorded spend, overall error rate, and services trending worse across 30 days for eight services.

![Dashboard](docs/screenshot.png)

## Run

Node.js 18.18 or newer. No dependencies or install step.

```sh
npm start
# http://localhost:3000
npm test
```

If port 3000 is taken, pick another: `PORT=3001 npm start` (on Windows PowerShell: `$env:PORT=3001; npm start`).

## What to look at

The attention banner compares the final seven calendar days with the seven before. It flags a rise of at least 50% plus 0.5 percentage points in error rate or 100 ms in mean daily p95. A meaningful rise from zero is also flagged. Search rises from 0.84% to 2.70% errors and 331 to 1059 ms mean daily p95. Whole weeks reduce weekday/weekend effects; the thresholds are illustrative, not SLOs.

The tiles show $16,713.25 in recorded cost, 0.38% errors, and one service needing attention on the full dataset. Error rates always divide summed errors by summed requests. Recorded cost excludes unknown costs and excluded records, so it is incomplete. Mean daily p95 is an arithmetic mean of available daily percentiles, not a percentile over all requests.

Service and inclusive date filters update the banner, tiles, table, and chart. Fewer than 14 calendar days disables trend comparisons. Data issues lists all five logged corrections/exclusions for the full source file regardless of filters.

## Data handling

The original JSON is unchanged. Cleaning happens once on server startup.

| Issue | Handling |
| --- | --- |
| Duplicate payments-api row, Oct 12 | Drop the second exact copy |
| Negative search cost, Oct 9 | Keep the row, treat cost as unknown; do not flip the sign |
| Missing p95, media-resize Oct 5 and auth-api Oct 15 | Keep requests/errors/cost; omit absent latency from the mean |
| Unknown Payments-API, Oct 19 | Exclude, preserving exact canonical names. Its traffic/latency resembles web-gateway, which is absent that day, but reassignment would be speculation |
| Out-of-order rows | Sort by date then service |
| Weekend traffic dips | Preserve; compare whole weeks |

241 source records become 239 retained rows. Five issues are reported: one duplicate, one negative cost, two missing latencies, and one unknown service.

## Structure and checks

`src/clean.js` and `src/metrics.js` are pure modules. `server.js` uses node:http for the summary/issues API and static files. `public/` uses plain HTML, CSS, JavaScript, and SVG; data goes through textContent. Tests cover cleaning, weighted error rates, filters, real-data trends, zero baselines, invalid dates, API responses, page serving, and stale filter responses.

## Tradeoffs and next change

I skipped the search box: with eight services, the service dropdown already does that job. There is no auth, database, deployment, or live ingestion. Trend comparisons use available observations within calendar windows; incomplete coverage can affect confidence. The supplied static file is the supported input contract.

I would first fix upstream identifiers and data validation, then expose coverage per metric before using these flags for automatic alerts. A canonical service ID would remove the ambiguity; it would not prove which service the existing bad record belongs to.

## Where I stopped

The core and date filters, trends, chart, and tests are implemented. Source: https://github.com/prajwal483/usage-dashboard. Live hosting is not configured. See NOTES.md for the actual review and implementation decisions.
