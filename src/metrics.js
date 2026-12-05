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
  return before != null && after != null && before >= 0 &&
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
      flags.push({ service, metric: 'errorRate', before: before.errorRate, after: after.errorRate, ratio: before.errorRate ? after.errorRate / before.errorRate : null });
    }
    if (rose(before.avgP95, after.avgP95, 100)) {
      flags.push({ service, metric: 'avgP95', before: before.avgP95, after: after.avgP95, ratio: before.avgP95 ? after.avgP95 / before.avgP95 : null });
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
