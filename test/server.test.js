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

test('impossible calendar dates are rejected', async () => {
  for (const date of ['2026-02-30', '2026-13-01', '2026-00-10']) {
    assert.equal((await fetch(`${base}/api/summary?from=${date}`)).status, 400);
  }
});
