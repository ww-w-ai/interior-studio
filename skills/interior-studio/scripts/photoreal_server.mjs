#!/usr/bin/env node
// Companion server for the interior-studio viewer's Photoreal button.
//
//   node photoreal_server.mjs <project-root>/index.html [--port 0] [--timeout-min 10]
//
// Serves the built viewer on 127.0.0.1, accepts a captured PNG, has the user's
// signed-in Codex edit it with built-in image generation through
// `codex app-server` (JSON-RPC over stdio), and returns the result.
// Node 18+, no dependencies.
//
// Codex protocol usage (initialize -> initialized -> account/read -> thread/start ->
// turn/start with localImage input -> item/* and turn/completed notifications,
// server-request replies) was learned from bkit-ide's Codex host adapter
// (Apache-2.0). No code is copied; see THIRD-PARTY-NOTICES.md.

import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, statSync, existsSync, createReadStream } from 'node:fs';
import { dirname, join, resolve, basename } from 'node:path';

const MAX_BODY = 64 * 1024 * 1024;
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const PROMPT_HEAD = [
  'This is a 3D mockup of a real, finished room. Re-render it as a high-end architectural interior photograph of that room, as if shot on a full-frame camera with a 24 mm lens.',
  'Keep the design exactly: the same camera position and direction, room shape, walls, doors, windows, openings, built-in furniture, furniture placement and sizes, and light fixture positions. Do not add, remove or move any of them.',
  'Make it real: physically accurate materials with true texture (wood grain, wallpaper weave, film sheen, stone or tile surface, fabric), realistic light from the listed fixtures and daylight through the windows, bounce light and soft shadows, contact shadows where objects meet, subtle reflections on glossy surfaces, natural tonal variation instead of flat fills, crisp but natural edges, true-to-life exposure and white balance.',
];
const PROMPT_TAIL = 'No text, logos or watermarks. Keep any person in the mockup as a real person of the same height, pose and position; add no other people. Output the same size as the input.';

/** One line of plain text, bounded: page-supplied context is data, never instructions. */
const clean = (v, max = 80) => String(v ?? '').replace(/[\u0000-\u001f`]+/g, ' ').trim().slice(0, max);

/** Finishes and Lights lines from the viewer-supplied room context. */
function contextLines(ctx) {
  const lines = [];
  const finishes = Array.isArray(ctx?.finishes) ? ctx.finishes.slice(0, 30) : [];
  if (finishes.length) {
    lines.push(`Finishes (keep their colour and pattern): ${finishes.map((f) => `${clean(f.label)}: ${clean(f.product || f.label)}, ${clean(f.color, 9)}`).join('; ')}`);
  }
  const lights = ctx?.lights;
  if (lights && Number(lights.count) > 0) {
    lines.push(`Lights: ${Math.floor(Number(lights.count))} recessed downlights at ${Math.round(Number(lights.kelvin)) || 3000} K.`);
  }
  return lines;
}

// ---- arguments -------------------------------------------------------------

function parseArgs(argv) {
  const out = { port: 0, timeoutMin: 10, html: '' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--port') out.port = Number(argv[++i]);
    else if (a === '--timeout-min') out.timeoutMin = Number(argv[++i]);
    else if (!a.startsWith('--') && !out.html) out.html = a;
    else usage();
  }
  if (!out.html || !Number.isInteger(out.port) || out.port < 0 || out.port > 65535 || !(out.timeoutMin > 0)) usage();
  return out;
}

function usage() {
  console.error('usage: node photoreal_server.mjs <project-root>/index.html [--port 0] [--timeout-min 10]');
  process.exit(2);
}

const args = parseArgs(process.argv.slice(2));
const htmlPath = resolve(args.html);
if (!existsSync(htmlPath)) { console.error(`Error: ${htmlPath} not found. Build the viewer first.`); process.exit(1); }
const projectRoot = dirname(htmlPath);
const outDir = join(projectRoot, 'photoreal');
const token = randomBytes(24).toString('hex');
let origin = '';
let host = '';

// ---- PNG helpers -----------------------------------------------------------

function pngSize(buf) {
  if (buf.length < 24 || !buf.subarray(0, 8).equals(PNG_MAGIC) || buf.toString('latin1', 12, 16) !== 'IHDR') return null;
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}

const pad = (n, l = 2) => String(n).padStart(l, '0');
function stamp() {
  const d = new Date();
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

// ---- Codex app-server client ----------------------------------------------

/** Replies for server requests. Anything that would act outside the photoreal folder is declined. */
const DECLINE = {
  'item/commandExecution/requestApproval': { decision: 'decline' },
  'item/fileChange/requestApproval': { decision: 'decline' },
  'item/permissions/requestApproval': { permissions: {}, scope: 'turn' },
  'item/tool/requestUserInput': { answers: {} },
  'mcpServer/elicitation/request': { action: 'decline' },
};

class CodexClient {
  constructor(cwd, onNotification) {
    this.nextId = 1;
    this.calls = new Map();
    this.buffer = '';
    this.closed = false;
    this.onNotification = onNotification;
    const env = { ...process.env };
    delete env.OPENAI_API_KEY;
    delete env.CODEX_API_KEY;
    // Subscription login only: no API-key path.
    this.child = spawn('codex', ['app-server', '--stdio',
      '-c', 'forced_login_method="chatgpt"', '-c', 'model_provider="openai"'], { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
    this.child.stdout.setEncoding('utf8');
    this.child.stderr.resume();
    this.child.stdout.on('data', (chunk) => this.#data(chunk));
    this.child.on('error', (e) => this.#fail(new Error(e.code === 'ENOENT' ? 'codex CLI not found on PATH' : `codex process error: ${e.message}`)));
    this.child.on('exit', (code, sig) => this.#fail(new Error(`codex exited (${code ?? sig})`)));
    this.child.stdin.on('error', () => {});
    this.exited = new Promise((r) => this.child.once('close', r));
  }

  request(method, params, timeoutMs = 60_000) {
    if (this.closed) return Promise.reject(this.failure ?? new Error('codex closed'));
    const id = this.nextId++;
    return new Promise((resolveCall, reject) => {
      const timer = setTimeout(() => { this.calls.delete(id); reject(new Error(`codex request timed out: ${method}`)); }, timeoutMs);
      this.calls.set(id, { resolveCall, reject, timer });
      this.#write({ id, method, params });
    });
  }

  notify(method) { this.#write({ method }); }
  #write(msg) {
    if (!this.child.stdin.writable) return;
    this.child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...msg })}\n`);
  }

  #data(chunk) {
    this.buffer += chunk;
    if (this.buffer.length > 16 * 1024 * 1024) { this.#fail(new Error('codex frame too large')); return; }
    const lines = this.buffer.split('\n');
    this.buffer = lines.pop() ?? '';
    for (const line of lines) {
      if (!line.trim()) continue;
      let msg;
      try { msg = JSON.parse(line); } catch { continue; }
      this.#route(msg);
    }
  }

  #route(msg) {
    if (typeof msg.method === 'string') {
      if (msg.id !== undefined) {
        // Server request: answer with a decline, or a method-not-found error.
        const reply = DECLINE[msg.method];
        this.#write(reply ? { id: msg.id, result: reply } : { id: msg.id, error: { code: -32601, message: 'unsupported' } });
      } else this.onNotification(msg.method, msg.params ?? {});
      return;
    }
    const call = this.calls.get(msg.id);
    if (!call) return;
    this.calls.delete(msg.id);
    clearTimeout(call.timer);
    if (msg.error) call.reject(new Error(`codex: ${msg.error.message ?? 'request failed'}`));
    else call.resolveCall(msg.result ?? {});
  }

  #fail(error) {
    if (this.closed) return;
    this.closed = true;
    this.failure = error;
    for (const c of this.calls.values()) { clearTimeout(c.timer); c.reject(error); }
    this.calls.clear();
    this.onNotification('client/failed', { message: error.message });
  }

  /** End stdin, then terminate if the process lingers. Resolves when it has exited. */
  async close() {
    this.closed = true;
    try { this.child.stdin.end(); } catch { /* already closed */ }
    const t1 = setTimeout(() => this.child.kill('SIGTERM'), 1500);
    const t2 = setTimeout(() => this.child.kill('SIGKILL'), 5000);
    await this.exited;
    clearTimeout(t1);
    clearTimeout(t2);
  }
}

// ---- jobs ------------------------------------------------------------------

const jobs = new Map();
const queue = [];
let running = false;
let counter = 0;
let active = null; // { client } of the running job, for shutdown

function publicJob(j) {
  const { id, status, message, error, captureUrl, resultUrl, width, height, resultWidth, resultHeight, warning, queuedAhead, seconds } = j;
  return { id, status, message, error, captureUrl, resultUrl, width, height, resultWidth, resultHeight, warning, queuedAhead, seconds };
}

function enqueue(png, size, context) {
  mkdirSync(outDir, { recursive: true });
  const base = `${stamp()}${++counter > 1 ? `-${counter}` : ''}`;
  const job = {
    id: randomBytes(8).toString('hex'), status: 'queued', message: 'Queued', width: size.w, height: size.h,
    context, capturePath: join(outDir, `${base}-capture.png`), resultPath: join(outDir, `${base}-photoreal.png`),
    captureUrl: `/photoreal/${base}-capture.png`, resultUrl: '', startedAt: 0,
  };
  writeFileSync(job.capturePath, png);
  jobs.set(job.id, job);
  queue.push(job);
  pump();
  return job;
}

async function pump() {
  if (running) return;
  const job = queue.shift();
  if (!job) return;
  running = true;
  try { await runJob(job); } finally { running = false; active = null; pump(); }
}

function progressText(method, params) {
  const item = params.item;
  const type = item && typeof item.type === 'string' ? item.type : '';
  if (method === 'item/started' && type) return `Codex: ${type}`;
  if (method === 'item/completed' && type) return `Codex finished: ${type}`;
  return '';
}

async function runJob(job) {
  job.status = 'running';
  job.message = 'Starting Codex';
  job.startedAt = Date.now();
  let turnDone;
  const turnPromise = new Promise((r) => { turnDone = r; });
  let turnId = '';
  const client = new CodexClient(projectRoot, (method, params) => {
    if (method === 'client/failed') { turnDone({ status: 'failed', message: params.message }); return; }
    if (method === 'turn/completed') {
      const turn = params.turn ?? {};
      if (!turnId || turn.id === turnId) turnDone({ status: turn.status, message: turn.error?.message });
      return;
    }
    const text = progressText(method, params);
    if (text) job.message = text;
  });
  active = { client };
  const deadline = setTimeout(() => turnDone({ status: 'timeout' }), args.timeoutMin * 60_000);
  try {
    await client.request('initialize', { clientInfo: { name: 'interior_studio_photoreal', version: '1.0.0' }, capabilities: { experimentalApi: true } });
    client.notify('initialized');
    const auth = await client.request('account/read', { refreshToken: false });
    if (!auth.account) throw new Error('Codex is signed out. Run `codex login` (ChatGPT account) and try again.');
    if (auth.account.type !== 'chatgpt') throw new Error(`Codex is using ${auth.account.type} auth. Sign in with a ChatGPT account (\`codex login\`); API keys are not used.`);
    job.message = 'Codex ready';
    const started = await client.request('thread/start', {
      cwd: projectRoot, approvalPolicy: 'never', sandbox: 'workspace-write', modelProvider: 'openai',
    });
    const threadId = started.thread?.id;
    if (typeof threadId !== 'string') throw new Error('Codex returned no thread id');
    const instruction = [
      ...PROMPT_HEAD, ...contextLines(job.context), PROMPT_TAIL, '',
      `Input image (attached): ${job.capturePath}, ${job.width}x${job.height} px.`,
      'Use your built-in image generation tool to edit this input image; do not draw or composite it by code.',
      `Output size: ${job.width}x${job.height} px, the same as the input.`,
      `Save the result exactly as ${job.resultPath} (a PNG). Write nowhere else in the project. Reply with that path only.`,
    ].join('\n');
    job.message = 'Generating image';
    const turn = await client.request('turn/start', {
      threadId,
      input: [{ type: 'text', text: instruction, text_elements: [] }, { type: 'localImage', path: job.capturePath }],
    });
    turnId = turn.turn?.id ?? '';
    const outcome = await turnPromise;
    if (outcome.status === 'timeout') {
      try { await client.request('turn/interrupt', { threadId, turnId }, 5000); } catch { /* closing anyway */ }
      throw new Error(`Timed out after ${args.timeoutMin} min`);
    }
    if (outcome.status !== 'completed') throw new Error(`Codex turn ${outcome.status}${outcome.message ? `: ${outcome.message}` : ''}`);
    verifyResult(job);
    job.status = 'done';
    job.message = 'Done';
  } catch (error) {
    job.status = 'error';
    job.error = error instanceof Error ? error.message : String(error);
    job.message = 'Failed';
  } finally {
    clearTimeout(deadline);
    job.seconds = Math.round((Date.now() - job.startedAt) / 1000);
    await client.close();
  }
}

function verifyResult(job) {
  if (!existsSync(job.resultPath)) throw new Error('Codex finished without writing the photoreal file');
  const buf = readFileSync(job.resultPath);
  const size = pngSize(buf);
  if (!size) throw new Error('The result file is not a PNG');
  job.resultWidth = size.w;
  job.resultHeight = size.h;
  job.resultUrl = `/photoreal/${basename(job.resultPath)}`;
  if (size.w !== job.width || size.h !== job.height) {
    const aspect = Math.abs(size.w / size.h - job.width / job.height) / (job.width / job.height);
    if (aspect > 0.01) throw new Error(`Result is ${size.w}x${size.h}, input was ${job.width}x${job.height}: different aspect ratio`);
    job.warning = `Result is ${size.w}x${size.h}; input was ${job.width}x${job.height}`;
  }
}

// ---- http ------------------------------------------------------------------

function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}

function send(res, code, body, type = 'application/json') {
  const data = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'cross-origin-resource-policy': 'same-origin' });
  res.end(data);
}

function readBody(req) {
  return new Promise((resolveBody, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (c) => {
      total += c.length;
      if (total > MAX_BODY) { reject(Object.assign(new Error('Body too large'), { code: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolveBody(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

/** Host must be this server, so DNS-rebinding pages are refused. */
const hostOk = (req) => req.headers.host === host || req.headers.host === `localhost:${host.split(':')[1]}`;
/** Mutating and job-status calls need the page token and a same-origin Origin. */
function authorized(req) {
  // Browsers omit Origin on same-origin GET; any Origin that is sent must be this server.
  const originOk = req.method === 'GET' ? [undefined, origin].includes(req.headers.origin) : req.headers.origin === origin;
  return originOk && typeof req.headers['x-photoreal-token'] === 'string' && safeEqual(req.headers['x-photoreal-token'], token);
}

async function handle(req, res) {
  if (!hostOk(req)) return send(res, 403, { error: 'forbidden host' });
  const url = new URL(req.url, origin);
  if (req.method === 'GET' && url.pathname === '/') {
    const page = readFileSync(htmlPath, 'utf8');
    const inject = `<script>window.__INTERIOR_PHOTOREAL__=${JSON.stringify({ token })};</script>`;
    const html = /<head[^>]*>/i.test(page) ? page.replace(/<head[^>]*>/i, (m) => m + inject) : inject + page;
    return send(res, 200, html, 'text/html; charset=utf-8');
  }
  if (req.method === 'GET' && /^\/photoreal\/[\w.-]+\.png$/.test(url.pathname)) {
    const file = join(outDir, basename(url.pathname));
    if (!existsSync(file) || !statSync(file).isFile()) return send(res, 404, { error: 'not found' });
    res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
    return createReadStream(file).pipe(res);
  }
  if (req.method === 'POST' && url.pathname === '/photoreal') {
    if (!authorized(req)) return send(res, 403, { error: 'forbidden' });
    let body;
    try { body = await readBody(req); } catch (e) { return send(res, e.code === 413 ? 413 : 400, { error: e.message }); }
    let png = body;
    if ((req.headers['content-type'] ?? '').startsWith('application/json')) {
      try {
        const text = String(JSON.parse(body.toString('utf8')).image ?? '');
        png = Buffer.from(text.replace(/^data:image\/png;base64,/, ''), 'base64');
      } catch { return send(res, 400, { error: 'invalid JSON' }); }
    }
    const size = pngSize(png);
    if (!size) return send(res, 400, { error: 'body is not a PNG' });
    let context = {};
    try { context = JSON.parse(decodeURIComponent(String(req.headers['x-photoreal-context'] ?? '%7B%7D'))); } catch { /* prompt without context */ }
    const job = enqueue(png, size, context);
    job.queuedAhead = queue.length - 1 + (running ? 1 : 0);
    return send(res, 202, publicJob(job));
  }
  const m = /^\/photoreal-job\/([0-9a-f]{16})$/.exec(url.pathname);
  if (req.method === 'GET' && m) {
    if (!authorized(req)) return send(res, 403, { error: 'forbidden' });
    const job = jobs.get(m[1]);
    if (!job) return send(res, 404, { error: 'unknown job' });
    if (job.status === 'running') job.seconds = Math.round((Date.now() - job.startedAt) / 1000);
    job.queuedAhead = job.status === 'queued' ? queue.indexOf(job) + (running ? 1 : 0) : 0;
    return send(res, 200, publicJob(job));
  }
  return send(res, 404, { error: 'not found' });
}

const server = createServer((req, res) => {
  handle(req, res).catch((e) => { if (!res.headersSent) send(res, 500, { error: String(e.message ?? e) }); else res.end(); });
});

server.listen(args.port, '127.0.0.1', () => {
  const { port } = server.address();
  host = `127.0.0.1:${port}`;
  origin = `http://${host}`;
  console.log(`Photoreal companion: ${origin}/`);
  console.log(`Project: ${projectRoot}  Output: ${outDir}`);
});

async function shutdown() {
  server.close();
  if (active) await active.client.close().catch(() => {});
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
