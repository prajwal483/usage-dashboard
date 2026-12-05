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
