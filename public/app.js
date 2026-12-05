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

// A proxy error page (HTML) should read as "502 Bad Gateway", not a JSON parse error.
async function getJson(url) {
  const res = await fetch(url);
  const isJson = (res.headers.get('content-type') || '').includes('application/json');
  const body = isJson ? await res.json() : null;
  if (!res.ok) throw new Error((body && body.error) || `${res.status} ${res.statusText}`);
  if (!body) throw new Error('the server did not return JSON');
  return body;
}

function describeFlag(f) {
  return f.metric === 'errorRate'
    ? `error rate ${pct(f.before)} → ${pct(f.after)}`
    : `mean daily p95 ${ms(f.before)} → ${ms(f.after)}`;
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
  const W = 800, H = 200, PAD = 34;
  if (daily.length < 2) {
    chart.append(svg('text', { x: W / 2, y: H / 2, 'text-anchor': 'middle' }, 'Pick at least 2 days to see a trend.'));
    return;
  }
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

// The dropdown and date limits come from the first unfiltered response. If that
// first request fails, the next successful unfiltered one (e.g. after Reset) fills them.
let filtersReady = false;

function fillFilters(d) {
  for (const name of d.services.map((s) => s.service).sort()) {
    $('service').append(new Option(name, name));
  }
  for (const id of ['from', 'to']) {
    $(id).min = d.range.from;
    $(id).max = d.range.to;
  }
  filtersReady = true;
}

let loadVersion = 0;

async function load() {
  const version = ++loadVersion;
  const params = new URLSearchParams();
  for (const id of FILTER_IDS) if ($(id).value) params.set(id, $(id).value);
  try {
    const data = await getJson('/api/summary?' + params);
    if (version !== loadVersion) return;
    if (!filtersReady && !params.toString()) fillFilters(data);
    render(data);
    showError('');
  } catch (err) {
    if (version !== loadVersion) return;
    showError(`Could not load data: ${err.message}. Press Reset to try again.`);
  }
}

async function loadIssues() {
  try {
    const issues = await getJson('/api/issues');
    $('issue-count').textContent = issues.length;
    $('issue-list').replaceChildren(...issues.map((i) => {
      const li = document.createElement('li');
      li.textContent = `${i.date} · ${i.service}: ${i.detail}`;
      return li;
    }));
  } catch (err) {
    $('issue-count').textContent = '?';
    const li = document.createElement('li');
    li.textContent = `Could not load data issues: ${err.message}`;
    $('issue-list').replaceChildren(li);
  }
}

function start() {
  for (const id of FILTER_IDS) $(id).addEventListener('change', load);
  $('reset').addEventListener('click', () => {
    for (const id of FILTER_IDS) $(id).value = '';
    load();
  });
  load();
  loadIssues();
}

start();
