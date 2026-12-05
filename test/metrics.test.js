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

test('a meaningful rise from zero errors is flagged with no finite ratio', () => {
  const fixture = Array.from({length: 14}, (_, i) => row({
    date: `2026-10-${String(i + 1).padStart(2, '0')}`,
    requests: 1000, errors: i < 7 ? 0 : 10,
  }));
  const s = summarize(fixture);
  assert.equal(s.flags.length, 1);
  assert.equal(s.flags[0].ratio, null);
});
