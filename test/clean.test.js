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
