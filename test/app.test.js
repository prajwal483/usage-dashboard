'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const APP_SOURCE = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

// Runs public/app.js without its start() call, with a fake DOM and a fetch whose
// responses the test resolves by hand, in any order.
function loadApp() {
  const source = APP_SOURCE.replace(/\r?\nstart\(\);\s*$/, '\n');
  assert.notEqual(source, APP_SOURCE, 'app.js should end with start();');

  const el = () => ({ value: '', textContent: '', hidden: true, options: [], append(...o) { this.options.push(...o); } });
  const controls = Object.fromEntries(['service', 'from', 'to', 'error'].map((id) => [id, el()]));
  const pending = [];
  const context = vm.createContext({
    URLSearchParams,
    Option: function Option(text, value) { this.text = text; this.value = value; },
    document: { getElementById: (id) => controls[id] },
    fetch: (url) => new Promise((resolve) => pending.push({ url, resolve })),
  });
  vm.runInContext(source, context);
  const rendered = [];
  context.render = (d) => rendered.push(d.id);
  return { context, controls, pending, rendered };
}

const json = (body, status = 200) => ({
  ok: status < 400, status, statusText: 'OK',
  headers: { get: () => 'application/json; charset=utf-8' },
  json: async () => body,
});

const summary = (id) => ({
  id,
  services: [{ service: 'search' }, { service: 'ledger' }],
  range: { from: '2026-10-01', to: '2026-10-30' },
});

test('a stale filter response cannot replace the latest selection', async () => {
  const { context, controls, pending, rendered } = loadApp();
  const old = context.load();
  controls.service.value = 'ledger';
  const latest = context.load();

  pending[1].resolve(json(summary('latest')));
  await latest;
  pending[0].resolve(json(summary('old')));
  await old;

  assert.deepEqual(rendered, ['latest']);
});

test('a non-JSON error page shows the HTTP status, not a parse error', async () => {
  const { context, controls, pending } = loadApp();
  const done = context.load();
  pending[0].resolve({
    ok: false, status: 502, statusText: 'Bad Gateway',
    headers: { get: () => 'text/html' },
    json: async () => { throw new SyntaxError('Unexpected token <'); },
  });
  await done;

  assert.equal(controls.error.hidden, false);
  assert.match(controls.error.textContent, /502 Bad Gateway/);
});

test('if the first load fails, a later unfiltered load still fills the filters', async () => {
  const { context, controls, pending, rendered } = loadApp();
  const first = context.load();
  pending[0].resolve(json({ error: 'boom' }, 500));
  await first;
  assert.equal(controls.service.options.length, 0);
  assert.match(controls.error.textContent, /boom.*Reset/);

  const retry = context.load();
  pending[1].resolve(json(summary('retry')));
  await retry;

  assert.deepEqual(controls.service.options.map((o) => o.value), ['ledger', 'search']);
  assert.equal(controls.from.min, '2026-10-01');
  assert.equal(controls.error.hidden, true);
  assert.deepEqual(rendered, ['retry']);
});
