// Regression guards from the 2026-11-10 security audit (run-1) for the Railway cloud desk.
// The desk runs the desktop server in front of a CUSTOMER, so anything the server can
// read, the customer can potentially read. These tests pin the container wiring.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const repo = path.join(__dirname, '..', '..');
const read = (p) => fs.readFileSync(path.join(repo, p), 'utf8').replace(/\r\n/g, '\n');

test('entry.sh starts the desktop server WITHOUT the Supabase service key', () => {
  const sh = read('cloud/desk/entry.sh');
  const serverLine = sh.split('\n').find((l) => /node server\.js/.test(l));
  assert.ok(serverLine, 'entry.sh must start node server.js');
  assert.match(serverLine, /env -u SUPABASE_SERVICE_KEY/);
});

test('entry.sh starts the public proxy WITHOUT the Supabase service key', () => {
  const sh = read('cloud/desk/entry.sh');
  const proxyLine = sh.split('\n').find((l) => /node \/desk\/proxy\.js/.test(l));
  assert.ok(proxyLine, 'entry.sh must start the proxy');
  assert.match(proxyLine, /env -u SUPABASE_SERVICE_KEY/);
});

test('entry.sh still hands the service key to the bridge (the only process that needs it)', () => {
  const sh = read('cloud/desk/entry.sh');
  const bridgeLine = sh.split('\n').find((l) => /bridge\/server\.js/.test(l));
  assert.ok(bridgeLine);
  assert.doesNotMatch(bridgeLine, /env -u SUPABASE_SERVICE_KEY/);
});

test('WS screenshot-get goes through sec.screenshotPath, never a raw client path', () => {
  const src = read('app/server.js');
  const start = src.indexOf('function handleScreenshot(');
  assert.ok(start > 0);
  const body = src.slice(start, src.indexOf('\n}\n', start));
  assert.match(body, /sec\.screenshotPath\(/);
  assert.doesNotMatch(body, /readFileSync\(msg\.filePath\)/);
});

// Low finding: the owner's personal rulebook (with comments about his own accounts)
// was copied into every customer's desk image, loaded as their rules, and pushed to
// every WebSocket client on connect.
test('.dockerignore keeps the owner rulebook out of the desk image', () => {
  const lines = read('.dockerignore').split('\n').map((l) => l.trim());
  assert.ok(lines.includes('app/rules.json'));
  assert.ok(lines.includes('app/rules.json.*'));
});

// 2026-11-20 (R5 rehearsal): the Railway build failed on its first push in six days because the forex starter
// rulebook was COPYed by Dockerfile.railway but never let into the build context by this allow-list. Every
// file the Railway Dockerfile copies must be allowed in, or the build dies at that COPY.
test('.dockerignore lets in every file Dockerfile.railway copies', () => {
  const allowed = read('.dockerignore').split('\n').map((l) => l.trim()).filter((l) => l.startsWith('!')).map((l) => l.slice(1).replace(/\/$/, ''));
  const copied = read('cloud/desk/Dockerfile.railway').split('\n').filter((l) => /^COPY\s/.test(l))
    .flatMap((l) => l.trim().split(/\s+/).slice(1, -1));
  assert.ok(copied.includes('cloud/desk/rules.starter.forex.json'), 'setup: the COPY lines were read');
  for (const src of copied) {
    assert.ok(allowed.some((a) => src === a || src.startsWith(a + '/')), src + ' is copied by Dockerfile.railway but not allowed by .dockerignore');
  }
});

test('both desk Dockerfiles give each desk its own rules file on the volume', () => {
  for (const f of ['cloud/desk/Dockerfile.railway', 'cloud/desk/Dockerfile']) {
    assert.match(read(f), /MNQ_RULES_PATH=\/data\/rules\.json/, f);
  }
});

test('stage.ps1 (local docker build) also leaves the owner rulebook behind', () => {
  assert.match(read('cloud/desk/stage.ps1'), /\/XF[^\n]*\brules\.json\b/);
});

// Lead: the desk front door used to run OPEN when DESK_ACCESS_KEY was missing.
test('desk proxy refuses to start without DESK_ACCESS_KEY', () => {
  const { spawnSync } = require('child_process');
  const env = Object.assign({}, process.env, { PORT: '0' });
  delete env.DESK_ACCESS_KEY; delete env.DESK_ALLOW_OPEN;
  const r = spawnSync(process.execPath, [path.join(repo, 'cloud', 'desk', 'proxy.js')], { env, encoding: 'utf8', timeout: 10000 });
  assert.strictEqual(r.status, 1, 'proxy must exit 1, got ' + r.status + ' ' + r.stderr);
  // C14 added account sign-in as a second way in, so the refusal now names both (X10, 2026-11-18). Still exit 1.
  assert.match(r.stderr, /neither DESK_ACCESS_KEY nor account sign-in .* refusing to start an open desk/);
});

// Lead: the setup wizard had no Host allowlist, so a DNS-rebinding site could read its GET API.
test('setup wizard checks the Host header before any route', () => {
  const src = read('setup/server.js');
  const handler = src.indexOf('http.createServer(function (req, res)');
  const guard = src.indexOf('sec.hostAllowed(req.headers.host, PORT)', handler);
  const firstRoute = src.indexOf("'/api/", handler);
  assert.ok(handler > 0 && guard > handler, 'hostAllowed guard missing from the wizard handler');
  assert.ok(guard < firstRoute, 'the Host guard must run before the first /api route');
});
