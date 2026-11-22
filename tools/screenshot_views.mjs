/* Capture viewport screenshots of every view from the packaged executable.
   Usage: node tools/screenshot_views.mjs [outputDir] */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXE = path.join(ROOT, 'dist', 'win-unpacked', 'CarRuler Desktop.exe');
const OUT = path.resolve(ROOT, process.argv[2] || '_research/shots');
const PORT = 9344;
const BASE = `http://127.0.0.1:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(OUT, { recursive: true });

async function findPage() {
  for (let i = 0; i < 50; i++) {
    try {
      const list = await (await fetch(`${BASE}/json/list`)).json();
      const p = list.find((t) => t.type === 'page' && /index\.html/.test(t.url));
      if (p) return p;
    } catch (_) {}
    await sleep(400);
  }
  throw new Error('no renderer appeared');
}

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(EXE, [`--remote-debugging-port=${PORT}`, '--no-first-run'], { env, stdio: 'ignore' });
let ws;
try {
  const page = await findPage();
  console.log('connected');
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0;
  const pending = new Map();
  const errors = [];
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id); }
    else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.text);
  };
  const send = (method, params = {}) => new Promise((res, rej) => {
    const n = ++id; pending.set(n, res);
    ws.send(JSON.stringify({ id: n, method, params }));
    setTimeout(() => { if (pending.has(n)) { pending.delete(n); rej(new Error('timeout ' + method)); } }, 20000);
  });
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    return r.result?.value;
  };
  await send('Runtime.enable');
  await send('Page.enable');
  await sleep(900);

  const views = ['dashboard', 'compare', 'garage', 'cost', 'towing', 'library', 'insights', 'saved', 'settings'];
  for (const v of views) {
    await evaluate(`document.querySelector('[data-view="${v}"]')?.click(); document.querySelector('#view-scroll').scrollTop=0; true`);
    await sleep(450);
    const shot = await send('Page.captureScreenshot', { format: 'png', fromSurface: false, captureBeyondViewport: false });
    const file = path.join(OUT, `${v}.png`);
    fs.writeFileSync(file, Buffer.from(shot.data, 'base64'));
    console.log(v, '->', `${Math.round(fs.statSync(file).size / 1024)} KB`);
  }
  console.log('runtime errors:', errors.length ? errors : 'none');
} catch (e) {
  console.error('ERROR', e.message);
  process.exitCode = 1;
} finally {
  if (ws) try { ws.close(); } catch (_) {}
  child.kill();
  try { const { execSync } = await import('node:child_process'); execSync('taskkill /F /IM "CarRuler Desktop.exe" /T', { stdio: 'ignore' }); } catch (_) {}
}
