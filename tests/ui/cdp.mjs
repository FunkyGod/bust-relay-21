/**
 * 零依赖 Headless Chrome + CDP 测试辅助（Node 22 自带 fetch/WebSocket）
 * 仅用于 tests/ui 下的浏览器 E2E/审计脚本。
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';

export const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';

export function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

export async function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const p = srv.address().port;
      srv.close(() => resolve(p));
    });
  });
}

export class CDP {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    this.handlers = new Map();
    this.consoleErrors = [];
    this.consoleWarnings = [];
    this.exceptions = [];
    this.logErrors = [];
    this.logWarnings = [];
    this.requests = [];
    this.responses = [];
    this.failures = [];
    this.requestUrls = new Set();
    ws.addEventListener('message', (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.id) {
        const p = this.pending.get(msg.id);
        if (!p) return;
        this.pending.delete(msg.id);
        if (msg.error) p.reject(new Error(`${msg.error.code}: ${msg.error.message}`));
        else p.resolve(msg.result);
        return;
      }
      const method = msg.method;
      if (method === 'Runtime.exceptionThrown') {
        const d = msg.params.exceptionDetails;
        this.exceptions.push({
          text: d.exception?.description || d.text,
          url: d.url,
          line: d.lineNumber,
          col: d.columnNumber,
          stack: d.stackTrace?.callFrames?.slice(0, 4),
        });
      } else if (method === 'Runtime.consoleAPICalled') {
        const text = (msg.params.args || []).map((a) => a.value ?? a.description ?? a.type).join(' ');
        if (msg.params.type === 'error') this.consoleErrors.push(text);
        else if (msg.params.type === 'warning') this.consoleWarnings.push(text);
      } else if (method === 'Log.entryAdded') {
        const e = msg.params.entry;
        if (e.level === 'error') this.logErrors.push({ text: e.text, url: e.url, source: e.source });
        else if (e.level === 'warning') this.logWarnings.push({ text: e.text, url: e.url, source: e.source });
      } else if (method === 'Network.requestWillBeSent') {
        this.requestUrls.add(msg.params.request.url);
        this.requests.push({ url: msg.params.request.url, method: msg.params.request.method, type: msg.params.type });
      } else if (method === 'Network.responseReceived') {
        this.responses.push({ url: msg.params.response.url, status: msg.params.response.status, mime: msg.params.response.mimeType, type: msg.params.type });
      } else if (method === 'Network.loadingFailed') {
        this.failures.push({ errorText: msg.params.errorText, blockedReason: msg.params.blockedReason, type: msg.params.type, requestId: msg.params.requestId });
      }
      const list = this.handlers.get(method);
      if (list) for (const fn of list) fn(msg.params);
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      try { this.ws.send(JSON.stringify({ id, method, params })); }
      catch (e) { this.pending.delete(id); reject(e); }
    });
  }

  on(method, fn) {
    if (!this.handlers.has(method)) this.handlers.set(method, []);
    this.handlers.get(method).push(fn);
  }

  waitEvent(method, timeout = 10000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`waitEvent timeout: ${method}`)), timeout);
      const fn = (p) => {
        clearTimeout(timer);
        const arr = this.handlers.get(method) || [];
        const idx = arr.indexOf(fn);
        if (idx >= 0) arr.splice(idx, 1);
        resolve(p);
      };
      this.on(method, fn);
    });
  }

  async init() {
    await this.send('Page.enable');
    await this.send('Runtime.enable');
    await this.send('Log.enable');
    await this.send('Network.enable');
    await this.send('Network.setCacheDisabled', { cacheDisabled: true });
    return this;
  }

  resetTelemetry() {
    this.consoleErrors = [];
    this.consoleWarnings = [];
    this.exceptions = [];
    this.logErrors = [];
    this.logWarnings = [];
    this.requests = [];
    this.responses = [];
    this.failures = [];
    this.requestUrls = new Set();
  }

  async setViewport(width, height, { mobile = false } = {}) {
    await this.send('Emulation.setDeviceMetricsOverride', {
      width, height, deviceScaleFactor: 1, mobile,
      screenWidth: width, screenHeight: height,
    });
    if (mobile) {
      try { await this.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 }); } catch {}
    }
  }

  async navigate(url) {
    const loaded = this.waitEvent('Page.loadEventFired', 15000).catch(() => null);
    await this.send('Page.navigate', { url });
    await loaded;
  }

  async evaluate(expression, { awaitPromise = true, returnByValue = true } = {}) {
    const res = await this.send('Runtime.evaluate', {
      expression, awaitPromise, returnByValue, userGesture: true,
    });
    if (res.exceptionDetails) {
      const d = res.exceptionDetails;
      throw new Error(`Eval exception: ${d.exception?.description || d.text}`);
    }
    return res.result?.value;
  }

  async waitFor(expression, { timeout = 15000, interval = 60, desc = '' } = {}) {
    const start = Date.now();
    let last;
    while (Date.now() - start < timeout) {
      try {
        last = await this.evaluate(`Boolean(${expression})`);
        if (last) return true;
      } catch (e) { last = e.message; }
      await sleep(interval);
    }
    throw new Error(`waitFor timeout (${desc || expression}) after ${timeout}ms; last=${last}`);
  }

  async click(selector) {
    return this.evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return { ok: false, reason: 'notfound' };
      if (el.disabled) return { ok: false, reason: 'disabled' };
      if (el.classList.contains('hidden')) return { ok: false, reason: 'hidden' };
      el.click();
      return { ok: true };
    })()`);
  }

  async realClick(selector) {
    const rect = await this.evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height, visibility: cs.visibility, display: cs.display, disabled: !!el.disabled };
    })()`);
    if (!rect) throw new Error(`realClick: not found ${selector}`);
    const x = rect.x, y = rect.y;
    await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    await this.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
    return rect;
  }

  async pressKey(key, { code, vk } = {}) {
    const keyMap = {
      ' ': { code: 'Space', vk: 32, text: ' ' },
      Enter: { code: 'Enter', vk: 13, text: '\r' },
      Escape: { code: 'Escape', vk: 27 },
      h: { code: 'KeyH', vk: 72, text: 'h' },
      s: { code: 'KeyS', vk: 83, text: 's' },
      p: { code: 'KeyP', vk: 80, text: 'p' },
    };
    const m = keyMap[key] || { code: code || key, vk: vk || key.toUpperCase().charCodeAt(0), text: key };
    await this.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code: m.code, windowsVirtualKeyCode: m.vk, nativeVirtualKeyCode: m.vk, text: m.text });
    await this.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: m.code, windowsVirtualKeyCode: m.vk, nativeVirtualKeyCode: m.vk });
  }

  async screenshot(file) {
    const { data } = await this.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    await fsp.mkdir(path.dirname(file), { recursive: true });
    await fsp.writeFile(file, Buffer.from(data, 'base64'));
    return file;
  }

  async close() {
    try { this.ws.close(); } catch {}
  }
}

export async function launchChrome({ width = 1280, height = 720 } = {}) {
  const port = await getFreePort();
  const userDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'bd21-chrome-'));
  const args = [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--allow-file-access-from-files',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${userDir}`,
    `--window-size=${width},${height}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-background-networking',
    '--disable-component-update',
    '--disable-sync',
    '--metrics-recording-only',
    '--mute-audio',
    '--autoplay-policy=no-user-gesture-required',
    'about:blank',
  ];
  const proc = spawn(CHROME, args, { stdio: ['ignore', 'ignore', 'pipe'] });
  let stderr = '';
  proc.stderr.on('data', (d) => { stderr += d.toString(); });

  let targets = null;
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (res.ok) {
        targets = await res.json();
        if (targets.some((t) => t.type === 'page')) break;
      }
    } catch {}
    await sleep(120);
  }
  if (!targets) {
    try { proc.kill(); } catch {}
    throw new Error(`Chrome 启动失败（端口 ${port}）: ${stderr.slice(-800)}`);
  }
  const page = targets.find((t) => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', (e) => reject(new Error('CDP WebSocket 连接失败')), { once: true });
  });
  const cdp = new CDP(ws);
  await cdp.init();
  cdp.port = port;
  cdp.proc = proc;
  cdp.userDir = userDir;
  cdp._stderr = () => stderr;
  cdp.close = async function () {
    try { ws.close(); } catch {}
    try { proc.kill('SIGKILL'); } catch {}
    await sleep(250);
    try { await fsp.rm(userDir, { recursive: true, force: true }); } catch {}
  };
  return cdp;
}

export async function startHttpServer(root, port) {
  const proc = spawn('python', ['-m', 'http.server', String(port), '--bind', '127.0.0.1'], {
    cwd: root, stdio: ['ignore', 'ignore', 'ignore'],
  });
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/index.html`, { method: 'HEAD' });
      if (res.ok) return { proc, port, url: `http://127.0.0.1:${port}/index.html` };
    } catch {}
    await sleep(100);
  }
  try { proc.kill(); } catch {}
  throw new Error('http.server 启动失败');
}
