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

// A real calendar date in YYYY-MM-DD form; rejects 2026-02-30 and 2026-13-01.
function isValidDate(d) {
  if (!DATE_RE.test(d)) return false;
  const time = Date.parse(d);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === d;
}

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
    if (d && !isValidDate(d)) return sendJson(res, 400, { error: `Dates must be YYYY-MM-DD, got: ${d}` });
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
  const server = createServer();
  server.on('error', (err) => {
    if (err.code !== 'EADDRINUSE') throw err;
    console.error(`Port ${port} is already in use. Try: PORT=${port + 1} npm start`);
    process.exit(1);
  });
  server.listen(port, () => {
    console.log(`Dashboard running at http://localhost:${port}`);
  });
}

module.exports = { createServer };
