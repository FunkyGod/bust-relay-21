/**
 * L3 浏览器 E2E / UI / 响应式 / 纯像素运行时审计
 * 运行：node tests/ui/run-e2e.mjs
 * 依赖：tests/ui/cdp.mjs（无头 Chrome + CDP，无 npm 包）
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchChrome, startHttpServer, getFreePort, sleep } from './cdp.mjs';

const __filename = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(__filename), '../..');
const FILE_URL = new URL('../../../index.html', import.meta.url).href;
const SHOTS = path.join(ROOT, 'tests/ui/screenshots');
fs.mkdirSync(SHOTS, { recursive: true });

const results = [];
const telemetryLog = [];
function record(id, name, pass, detail, extra) {
  results.push({ id, name, pass: !!pass, detail: detail || '', ...(extra ? { extra } : {}) });
  console.log(`${pass ? '[PASS]' : '[FAIL]'} ${id} ${name}${detail ? ' :: ' + String(detail).slice(0, 400) : ''}`);
  if (!pass) console.log('       detail:', String(detail).slice(0, 1200));
}

const cdp = await launchChrome({ width: 1280, height: 720 });
await cdp.setViewport(1280, 720, { mobile: false });
const httpPort = await getFreePort();
const httpSrv = await startHttpServer(ROOT, httpPort);
const HTTP_URL = httpSrv.url;

const HELPERS = `(() => {
  window.__T = {
    card: (id) => window.GameCore.createDeck().find((c) => c.id === id),
    ids: (h) => (h || []).map((c) => c.id),
    scenario: function (cfg) {
      cfg = cfg || {};
      const s = window.__BD21.getState();
      const u = window.__BD21.getUi();
      const card = this.card;
      const toCards = (a) => (a || []).map(card);
      if (cfg.player) s.playerHand = toCards(cfg.player);
      if (cfg.ai) s.aiHand = toCards(cfg.ai);
      if (cfg.chips != null) s.chips = cfg.chips;
      if (cfg.maxChips != null) s.maxChips = cfg.maxChips;
      if (cfg.bet != null) s.bet = cfg.bet;
      if (cfg.round != null) s.round = cfg.round;
      if (cfg.roundStartChips != null) s.roundStartChips = cfg.roundStartChips;
      else if (cfg.chips != null) s.roundStartChips = cfg.chips;
      if (cfg.phase) s.phase = cfg.phase;
      s.hiddenIndex = 2;
      s.tokenPlayer = cfg.tokenPlayer != null ? cfg.tokenPlayer : 1;
      s.tokenAI = cfg.tokenAI != null ? cfg.tokenAI : 1;
      s.peekUsed = !!cfg.peekUsed;
      s.peekedByPlayer = !!cfg.peekedByPlayer;
      s.revealAI = !!cfg.revealAI;
      s.discard = toCards(cfg.discard || []);
      s.stoodPlayer = false; s.stoodAI = false;
      s.roundDelta = 0; s.peekDelta = 0; s.transferDelta = 0;
      s.transfers = []; s.lastResult = null;
      if (cfg.deckTop) {
        const top = toCards(cfg.deckTop);
        const used = new Set([...s.playerHand.map((c) => c.id), ...s.aiHand.map((c) => c.id), ...top.map((c) => c.id)]);
        if (used.size !== s.playerHand.length + s.aiHand.length + top.length) throw new Error('scenario duplicate cards');
        const rest = window.GameCore.createDeck().filter((c) => !used.has(c.id));
        s.deck = rest.concat(top.slice().reverse());
      }
      u.busy = false; u.showResult = false; u.bustFx = null; u.reveal = null;
      u.newCardIds = []; u.flipCardId = null; u.modal = null; u.bubble = null;
      window.__BD21.renderAll();
      return true;
    },
    info: function () {
      const s = window.__BD21.getState(), u = window.__BD21.getUi();
      return {
        phase: s.phase, chips: s.chips, maxChips: s.maxChips, round: s.round, bet: s.bet,
        personality: s.personality, player: this.ids(s.playerHand), ai: this.ids(s.aiHand),
        tokenPlayer: s.tokenPlayer, tokenAI: s.tokenAI, peekUsed: s.peekUsed,
        revealAI: s.revealAI, discard: this.ids(s.discard), transfers: s.transfers ? s.transfers.length : 0,
        lastResult: s.lastResult ? {
          winner: s.lastResult.winner, baseDelta: s.lastResult.baseDelta, peekDelta: s.lastResult.peekDelta,
          transferDelta: s.lastResult.transferDelta, totalDelta: s.lastResult.totalDelta,
          multiplier: s.lastResult.multiplier, chips: s.lastResult.chipsAfter,
        } : null,
        busy: u.busy, modal: u.modal, showResult: u.showResult, selectedBet: u.selectedBet,
        topRound: document.getElementById('topRound').textContent,
        topChips: document.getElementById('topChips').textContent,
        topBet: document.getElementById('topBet').textContent,
        topMax: document.getElementById('topMax').textContent,
        phaseLabel: document.getElementById('phaseLabel').textContent,
        hint: document.getElementById('hintRow').textContent,
        bubble: document.getElementById('bubble').className.includes('hidden') ? '' : document.getElementById('bubble').textContent,
        resultPanel: document.getElementById('resultPanel').className.includes('hidden') ? '' : document.getElementById('resultPanel').innerText,
        logTexts: (s.log || []).map((l) => l.text),
        logCount: document.getElementById('logCount').textContent,
      };
    },
    layout: function () {
      const rr = (sel) => {
        const el = document.querySelector(sel);
        if (!el) return null;
        const b = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return {
          x: +b.x.toFixed(2), y: +b.y.toFixed(2), w: +b.width.toFixed(2), h: +b.height.toFixed(2),
          display: cs.display, visibility: cs.visibility, fontSize: parseFloat(cs.fontSize),
          overflowX: cs.overflowX, overflowY: cs.overflowY,
          scrollW: el.scrollWidth, clientW: el.clientWidth, scrollH: el.scrollHeight, clientH: el.clientHeight,
          text: (el.textContent || '').trim().slice(0, 100),
        };
      };
      const stageEl = document.getElementById('stage');
      const inner = document.getElementById('stage-inner');
      return {
        vw: window.innerWidth, vh: window.innerHeight, dpr: window.devicePixelRatio,
        docSW: document.documentElement.scrollWidth, docSH: document.documentElement.scrollHeight,
        bodySW: document.body.scrollWidth, bodySH: document.body.scrollHeight,
        stage: rr('#stage'), inner: rr('#stage-inner'),
        zoom: stageEl.style.zoom || '', transform: inner.style.transform || '',
        topbar: rr('.topbar'), title: rr('.title'), stats: rr('.stats'),
        opp: rr('.opp-zone'), table: rr('.table-zone'), player: rr('.player-zone'),
        sidebar: rr('.sidebar'), actionbar: rr('.actionbar'),
        betControls: rr('#betControls'), playControls: rr('#playControls'), resultControls: rr('#resultControls'),
        btnStart: rr('#btnStart'), btnRules: rr('#btnRules'), btnSound: rr('#btnSound'),
        oppSelect: rr('#oppSelect'), hint: rr('#hintRow'), logList: rr('#logList'),
        betBtns: [...document.querySelectorAll('.bet-btn')].map((el) => { const b = el.getBoundingClientRect(); return { bet: el.dataset.bet, x: +b.x.toFixed(1), y: +b.y.toFixed(1), w: +b.width.toFixed(1), h: +b.height.toFixed(1), disabled: el.disabled }; }),
        playBtns: [...document.querySelectorAll('#playControls .btn')].map((el) => { const b = el.getBoundingClientRect(); return { id: el.id, x: +b.x.toFixed(1), y: +b.y.toFixed(1), w: +b.width.toFixed(1), h: +b.height.toFixed(1), hidden: el.classList.contains('hidden'), disabled: el.disabled, text: el.textContent.trim() }; }),
      };
    },
  };
  return true;
})()`;

async function loadApp(url = FILE_URL, { timeout = 15000 } = {}) {
  cdp.resetTelemetry();
  await cdp.navigate(url);
  await cdp.waitFor(`window.__BD21 && document.querySelectorAll('.opp-btn').length === 3 && __BD21.getState().log.length >= 1`, { timeout, desc: 'app init' });
  await cdp.evaluate(HELPERS);
}

async function info() {
  return cdp.evaluate('__T.info()');
}
async function busyWait(timeout = 20000) {
  await cdp.waitFor(`!__BD21.getUi().busy`, { timeout, desc: 'busy false' });
}
async function waitSettled(timeout = 25000) {
  try {
    await cdp.waitFor(`__BD21.getState().phase === 'roundOver' && !__BD21.getUi().busy && __BD21.getUi().showResult === true`, { timeout, desc: 'round settled' });
  } catch (e) {
    let dump = '';
    try {
      dump = await cdp.evaluate(`JSON.stringify({
        state: { phase: __BD21.getState().phase, chips: __BD21.getState().chips, busy: __BD21.getUi().busy,
          show: __BD21.getUi().showResult, modal: __BD21.getUi().modal, bet: __BD21.getState().bet,
          player: __BD21.getState().playerHand.map(c=>c.id), ai: __BD21.getState().aiHand.map(c=>c.id),
          last: __BD21.getState().lastResult && {winner:__BD21.getState().lastResult.winner} },
        logs: __BD21.getState().log.slice(-8).map(l=>l.text),
        errors: window.__E2E_ERRORS || null,
        btn: { standDis: document.getElementById('btnStand') && document.getElementById('btnStand').disabled,
          concedeDis: document.getElementById('btnConcede') && document.getElementById('btnConcede').disabled,
          nextDis: document.getElementById('btnNext') && document.getElementById('btnNext').disabled }
      })`);
    } catch (de) { dump = 'dump failed: ' + de.message; }
    throw new Error(e.message + ' | ' + dump);
  }
}
async function startRoundUI(opp = 'medium', bet = 20, { real = false } = {}) {
  await cdp.evaluate(`(() => {
    const o = document.querySelector('.opp-btn[data-opp="${opp}"]');
    if (o && !o.classList.contains('selected')) o.click();
    const b = document.querySelector('.bet-btn[data-bet="${bet}"]');
    if (b && !b.disabled) b.click();
  })()`);
  if (real) await cdp.realClick('#btnStart');
  else await cdp.click('#btnStart');
  await cdp.waitFor(`!__BD21.getUi().busy && __BD21.getState().playerHand.length === 3 && (__BD21.getState().phase === 'playerTurn' || __BD21.getState().phase === 'playerBust') && __BD21.getState().round >= 1`, { timeout: 15000, desc: 'start round done' });
}
async function clickAndIdle(sel) {
  const r = await cdp.click(sel);
  if (!r.ok) throw new Error(`click ${sel} failed: ${JSON.stringify(r)}`);
  await busyWait();
}
async function callScenario(cfg) {
  await cdp.evaluate(`__T.scenario(${JSON.stringify(cfg)})`);
}
async function finishSimpleRound() {
  let st = await info();
  if (st.phase === 'playerBust') {
    await cdp.click('#btnConcede');
    await waitSettled();
    return await info();
  }
  if (st.phase === 'playerTurn') {
    await cdp.click('#btnStand');
    await cdp.waitFor(`!__BD21.getUi().busy && (__BD21.getState().phase === 'playerForcedBust' || __BD21.getState().phase === 'roundOver')`, { timeout: 25000, desc: 'AI turn end or forced bust' });
    st = await info();
    if (st.phase === 'playerForcedBust') {
      await cdp.click('#btnConcede');
      await waitSettled();
    } else {
      await waitSettled();
    }
    return await info();
  }
  return st;
}
async function clickScrolled(selector) {
  const r = await cdp.evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return { ok: false, reason: 'notfound' };
    if (el.disabled) return { ok: false, reason: 'disabled' };
    if (el.classList.contains('hidden') || (el.closest && el.closest('.hidden'))) return { ok: false, reason: 'hidden' };
    el.scrollIntoView({ block: 'center', inline: 'nearest' });
    const b = el.getBoundingClientRect();
    return { ok: true, x: b.left + b.width / 2, y: b.top + b.height / 2, w: b.width, h: b.height, vw: innerWidth, vh: innerHeight };
  })()`);
  if (!r.ok) throw new Error(`clickScrolled ${selector}: ${JSON.stringify(r)}`);
  await sleep(90);
  return cdp.realClick(selector);
}

async function mobileAudit() {
  return cdp.evaluate(`(() => {
    const vw = innerWidth, vh = innerHeight;
    const doc = document.documentElement, body = document.body;
    const stage = document.getElementById('stage'), inner = document.getElementById('stage-inner');
    const sr = stage.getBoundingClientRect();
    const visibleButtons = [...document.querySelectorAll('button')].map((el) => ({ el, r: el.getBoundingClientRect(), cs: getComputedStyle(el) }))
      .filter((x) => x.r.width > 0 && x.r.height > 0 && x.cs.display !== 'none' && x.cs.visibility !== 'hidden');
    const btnInfo = (x) => ({ id: x.el.id, cls: x.el.className, text: x.el.textContent.trim().slice(0, 20), w: +x.r.width.toFixed(1), h: +x.r.height.toFixed(1) });
    const smallButtons = visibleButtons.filter((x) => x.r.height < 39.5).map(btnInfo);
    const logToggle = visibleButtons.filter((x) => x.el.id === 'btnLogToggle').map(btnInfo);
    const primaryButtons = visibleButtons.filter((x) => x.el.id !== 'btnLogToggle');
    const primarySmallButtons = primaryButtons.filter((x) => x.r.height < 39.5).map(btnInfo);
    const below44Primary = primaryButtons.filter((x) => x.r.height < 43.5).map(btnInfo);
    const minButtonH = visibleButtons.length ? Math.min(...visibleButtons.map((x) => x.r.height)) : null;
    const minPrimaryButtonH = primaryButtons.length ? Math.min(...primaryButtons.map((x) => x.r.height)) : null;
    const leaf = [];
    const walk = (el) => {
      if (!(el instanceof HTMLElement)) return;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return;
      const hasText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 0);
      const r = el.getBoundingClientRect();
      if (hasText && r.width > 0 && r.height > 0) {
        leaf.push({ tag: el.tagName, id: el.id, cls: typeof el.className === 'string' ? el.className : '', text: el.textContent.trim().slice(0, 36), fs: parseFloat(cs.fontSize) });
      }
      for (const c of el.children) walk(c);
    };
    walk(body);
    const keyRe = /(?:^|\\s)(ptag|label|soft-tag|badge|token|token-text|tag|card-tag|dim|cost)(?:\\s|$)/;
    const isKey = (x) => x.tag === 'KBD' || x.tag === 'SMALL' || keyRe.test(x.cls);
    const under11 = leaf.filter((x) => x.fs < 10.95);
    const nonKeyUnder12 = leaf.filter((x) => !isKey(x) && x.fs < 11.95);
    const visibleButtonFontUnder12 = visibleButtons.filter((x) => parseFloat(x.cs.fontSize) < 11.95).map((x) => ({ id: x.el.id, cls: x.el.className, fs: parseFloat(x.cs.fontSize), text: x.el.textContent.trim().slice(0, 20) }));
    const minFont = leaf.length ? Math.min(...leaf.map((x) => x.fs)) : null;
    const offenders = [];
    for (const el of document.querySelectorAll('*')) {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      if (r.left < -1 || r.right > vw + 1) {
        offenders.push({ tag: el.tagName, id: el.id, cls: typeof el.className === 'string' ? el.className.slice(0, 60) : '', left: +r.left.toFixed(1), right: +r.right.toFixed(1), w: +r.width.toFixed(1) });
        if (offenders.length >= 12) break;
      }
    }
    return {
      vw, vh, docSW: doc.scrollWidth, docSH: doc.scrollHeight, bodySW: body.scrollWidth, bodySH: body.scrollHeight,
      htmlOverflowY: getComputedStyle(doc).overflowY, bodyOverflowY: getComputedStyle(body).overflowY,
      stage: { x: +sr.x.toFixed(1), y: +sr.y.toFixed(1), w: +sr.width.toFixed(1), h: +sr.height.toFixed(1) },
      stageZoom: stage.style.zoom, innerTransform: inner.style.transform,
      leafCount: leaf.length, minFont, under11, nonKeyUnder12, visibleButtonFontUnder12,
      visibleButtons: visibleButtons.length, minButtonH: minButtonH != null ? +minButtonH.toFixed(1) : null, minPrimaryButtonH: minPrimaryButtonH != null ? +minPrimaryButtonH.toFixed(1) : null,
      smallButtons, primarySmallButtons, below44Primary, logToggle,
      offenders,
      cards: document.querySelectorAll('.card').length,
      modal: __BD21.getUi().modal,
      phase: __BD21.getState().phase,
    };
  })()`);
}

function newErrorsSince(snap) {
  return {
    consoleErrors: cdp.consoleErrors.slice(snap.consoleErrors),
    exceptions: cdp.exceptions.slice(snap.exceptions),
    logErrors: cdp.logErrors.slice(snap.logErrors),
  };
}
function snapErr() {
  return { consoleErrors: cdp.consoleErrors.length, exceptions: cdp.exceptions.length, logErrors: cdp.logErrors.length };
}

// ============================================================================
// T01 初始加载 / 资源 / 控制台 / 布局
// ============================================================================
try {
  cdp.resetTelemetry();
  await loadApp();
  const s = await info();
  const assets = await cdp.evaluate('__BD21.assets()');
  const assetFail = Object.entries(assets).filter(([, v]) => !v).map(([k]) => k);
  const html = await cdp.evaluate(`JSON.stringify({
    title: document.title,
    h1: document.querySelector('.title').textContent.trim(),
    oppName: document.getElementById('oppName').textContent,
    oppTag: document.getElementById('oppTag').textContent,
    oppBtns: [...document.querySelectorAll('.opp-btn')].map(b=>b.textContent.trim()),
    logCount: document.querySelectorAll('#logList .log-entry').length,
    logoHidden: document.getElementById('betLogo').classList.contains('hidden'),
    potHidden: document.getElementById('potRow').classList.contains('hidden'),
    bgCanvasHidden: document.getElementById('bgCanvas').classList.contains('hidden'),
    stageBg: getComputedStyle(document.getElementById('stage-inner')).backgroundImage,
    stageBgSize: getComputedStyle(document.getElementById('stage-inner')).backgroundSize,
    faviconHref: (document.querySelector('link[rel="icon"]') || {}).href || '',
    localMax: localStorage.getItem('bd21_maxchips'),
    logo: (()=>{const i=document.getElementById('logoImg');const r=i.getBoundingClientRect();return {nw:i.naturalWidth,nh:i.naturalHeight,w:r.width,h:r.height,complete:i.complete,ir:getComputedStyle(i).imageRendering};})(),
    playerAvatar: (()=>{const i=document.querySelector('#playerAvatarFrame img');if(!i)return null;const r=i.getBoundingClientRect();return {nw:i.naturalWidth,nh:i.naturalHeight,w:r.width,h:r.height,src:i.getAttribute('src'),ir:getComputedStyle(i).imageRendering};})(),
    oppAvatar: (()=>{const i=document.querySelector('#oppAvatarFrame img');if(!i)return null;const r=i.getBoundingClientRect();return {nw:i.naturalWidth,nh:i.naturalHeight,w:r.width,h:r.height,src:i.getAttribute('src'),ir:getComputedStyle(i).imageRendering};})(),
    allImgs: [...document.images].map(i=>({src:i.getAttribute('src'),ok:i.complete&&i.naturalWidth>0,nw:i.naturalWidth,nh:i.naturalHeight})),
  })`);
  const h = JSON.parse(html);
  const failedImgs = h.allImgs.filter((i) => !i.ok);
  const layout = await cdp.evaluate('__T.layout()');
  const reqs = [...cdp.requestUrls];
  const external = reqs.filter((u) => !(u.startsWith(new URL('../../../', import.meta.url).href) || u.startsWith('data:')));
  const failedResp = cdp.responses.filter((r) => r.status >= 400);
  const ok = s.phase === 'betting' && s.chips === 200 && s.round === 0 && s.maxChips === 200 &&
    h.title === '21点：爆点转嫁' && h.h1 === '爆点转嫁·21' && h.oppName === '老K' && h.oppTag === '普通' &&
    h.oppBtns.length === 3 && assetFail.length === 0 && failedImgs.length === 0 && !h.logoHidden && h.potHidden &&
    h.logo.nw === 240 && h.logo.nh === 64 && h.logo.w === 480 && h.logo.h === 128 && h.logo.ir.includes('pixelated') &&
    h.playerAvatar && h.playerAvatar.nw === 46 && h.playerAvatar.nh === 50 && h.oppAvatar && h.oppAvatar.nw === 46 &&
    external.length === 0 && failedResp.length === 0 && cdp.consoleErrors.length === 0 && cdp.exceptions.length === 0 && cdp.logErrors.length === 0 &&
    h.faviconHref.startsWith('data:image/png;base64,') && h.localMax === '200' && !reqs.some((u) => /favicon\.ico/.test(u)) &&
    layout.docSW === 1280 && layout.docSH === 720 && layout.stage.w === 1280 && layout.stage.h === 720;
  await cdp.screenshot(path.join(SHOTS, '01-initial-1280x720.png'));
  record('TC-54/T01', 'file:// 加载、素材全部加载、控制台零报错、无外部请求、初始 UI', ok,
    `assetsFail=${assetFail.join(',')} failedImgs=${JSON.stringify(failedImgs)} external=${external.join(',')} failedResp=${JSON.stringify(failedResp)} errors=${JSON.stringify({ c: cdp.consoleErrors, e: cdp.exceptions, l: cdp.logErrors })} layout=${JSON.stringify({ sw: layout.docSW, sh: layout.docSH, stage: layout.stage })} logo=${JSON.stringify(h.logo)} avatars=${JSON.stringify(h.playerAvatar)}/${JSON.stringify(h.oppAvatar)} favicon=${h.faviconHref.slice(0,40)} localMax=${h.localMax}`);
  telemetryLog.push({ test: 'T01 file load', requests: reqs.length, external, errors: cdp.consoleErrors.length, exceptions: cdp.exceptions.length });
} catch (e) {
  record('TC-54/T01', 'file:// 初始加载', false, e.stack || e.message);
}

// ============================================================================
// T02 对手选择与对局中隐藏/禁用
// ============================================================================
try {
  await loadApp();
  const before = snapErr();
  const opts = {};
  for (const id of ['easy', 'medium', 'hard']) {
    const r = await cdp.click(`.opp-btn[data-opp="${id}"]`);
    const s = await info();
    opts[id] = { ok: r.ok, personality: s.personality, name: await cdp.evaluate(`document.getElementById('oppName').textContent`), tag: await cdp.evaluate(`document.getElementById('oppTag').textContent`), avatar: await cdp.evaluate(`(document.querySelector('#oppAvatarFrame img')||{}).getAttribute ? document.querySelector('#oppAvatarFrame img').getAttribute('src') : ''`) };
  }
  await cdp.evaluate(`document.querySelector('.opp-btn[data-opp="hard"]').click()`);
  await cdp.click('#btnStart');
  await cdp.waitFor(`!__BD21.getUi().busy && __BD21.getState().playerHand.length===3`, { timeout: 15000 });
  const inRound = await cdp.evaluate(`(() => ({
    phase: __BD21.getState().phase,
    oppSelectHidden: document.getElementById('oppSelect').classList.contains('hidden'),
    oppBtns: document.querySelectorAll('.opp-btn').length,
    personality: __BD21.getState().personality,
    modal: __BD21.getUi().modal,
  }))()`);
  // 强行调用隐藏按钮/切换尝试不应改变性格
  const trySwitch = await cdp.evaluate(`(() => {
    const before = __BD21.getState().personality;
    const b = document.querySelector('.opp-btn[data-opp="easy"]');
    if (b) b.click();
    return { before, after: __BD21.getState().personality };
  })()`);
  // 结束本轮，回下注阶段可见
  await finishSimpleRound();
  await cdp.click('#btnNext');
  await cdp.waitFor(`__BD21.getState().phase==='betting'`);
  const after = await cdp.evaluate(`(() => ({ visible: !document.getElementById('oppSelect').classList.contains('hidden'), btns: document.querySelectorAll('.opp-btn').length }))()`);
  const errors = newErrorsSince(before);
  const ok = opts.easy.personality === 'easy' && opts.easy.name === '小呆' && opts.easy.tag === '简单' &&
    opts.medium.personality === 'medium' && opts.medium.name === '老K' && opts.medium.tag === '普通' &&
    opts.hard.personality === 'hard' && opts.hard.name === '读心者' && opts.hard.tag === '困难' &&
    /opp-easy\.png/.test(opts.easy.avatar) && /opp-medium\.png/.test(opts.medium.avatar) && /opp-hard\.png/.test(opts.hard.avatar) &&
    inRound.oppSelectHidden && inRound.oppBtns === 0 && inRound.personality === 'hard' &&
    trySwitch.before === trySwitch.after && after.visible && after.btns === 3 &&
    errors.consoleErrors.length === 0 && errors.exceptions.length === 0 && errors.logErrors.length === 0;
  record('TC-39/T02', '三档对手切换（仅下注阶段可用，对局中隐藏且不可切换）', ok,
    JSON.stringify({ opts, inRound, trySwitch, after, errors }));
} catch (e) {
  record('TC-39/T02', '三档对手切换', false, e.stack || e.message);
}

// ============================================================================
// T03 三档对手完整对局 + 确定性 AI 决策/台词
// ============================================================================
try {
  await loadApp();
  const natural = {};
  for (const opp of ['easy', 'medium', 'hard']) {
    const before = snapErr();
    await cdp.evaluate(`document.querySelector('#btnNext') && 0`);
    // 若不在 betting，先结算/下一局
    let st = await info();
    if (st.phase === 'roundOver') { await cdp.click('#btnNext'); await cdp.waitFor(`__BD21.getState().phase==='betting'`); }
    if (st.phase !== 'betting') {
      // 强制回下注态：新一轮
      await cdp.evaluate(`(() => { const s=__BD21.getState(); if(s.phase==='roundOver'){ __BD21.onNext(); } })()`);
    }
    await startRoundUI(opp, 10);
    const fin = await finishSimpleRound();
    const errs = newErrorsSince(before);
    natural[opp] = {
      winner: fin.lastResult?.winner, round: fin.round, chips: fin.chips, topChips: fin.topChips,
      resultPanel: fin.resultPanel.slice(0, 120), logHasName: fin.logTexts.some((t) => t.includes({ easy: '小呆', medium: '老K', hard: '读心者' }[opp])),
      logTail: fin.logTexts.slice(-8), errors: errs,
    };
    // 回下注
    if (fin.chips >= 10) { await cdp.click('#btnNext'); await cdp.waitFor(`__BD21.getState().phase==='betting'`); }
    else { await cdp.click('#btnResetBankrupt').catch(()=>{}); await cdp.waitFor(`__BD21.getState().phase==='betting'`); }
  }
  // 确定性 AI 行为/台词
  await loadApp();
  const deterministic = {};
  const setups = {
    easy: { player: ['c10', 'd6', 'h2'], ai: ['s5', 'h5', 'd5'], deckTop: ['c7'], aiExpect: 'hit-bust-concede', line: '小呆' },
    medium: { player: ['c10', 'd6', 'h2'], ai: ['s10', 'h5', 'dA'], deckTop: ['c4', 'd10'], aiExpect: 'hit-to-20', line: '敲了敲桌面' },
    hard: { player: ['c10', 'd6', 'h3'], ai: ['s10', 'h5', 'c3'], deckTop: ['hA', 's8'], aiExpect: 'hit-to-19-stop', line: '读心者' },
  };
  for (const opp of ['easy', 'medium', 'hard']) {
    const cfg = setups[opp];
    await startRoundUI(opp, 20);
    await callScenario({ player: cfg.player, ai: cfg.ai, deckTop: cfg.deckTop, phase: 'playerTurn', bet: 20, chips: 200 });
    await cdp.click('#btnStand');
    await waitSettled();
    const fin = await info();
    const logs = fin.logTexts.slice(-12);
    deterministic[opp] = { winner: fin.lastResult?.winner, ai: fin.ai, logs, hasLine: logs.some((t) => t.includes(cfg.line)), result: fin.resultPanel.slice(0, 140) };
    // 回下注
    if (fin.chips >= 10) { await cdp.click('#btnNext'); await cdp.waitFor(`__BD21.getState().phase==='betting'`); }
    else { await cdp.click('#btnNext'); await cdp.waitFor(`!document.getElementById('modalRoot').classList.contains('hidden')`); await cdp.click('#btnResetBankrupt'); await cdp.waitFor(`__BD21.getState().phase==='betting'`); }
  }
  const ok = Object.values(natural).every((n) => n.winner && n.topChips && n.logHasName && n.errors.consoleErrors.length === 0 && n.errors.exceptions.length === 0) &&
    deterministic.easy.ai.length === 4 && deterministic.easy.hasLine &&
    deterministic.medium.ai.length === 4 && deterministic.medium.hasLine &&
    deterministic.hard.ai.length === 4 && deterministic.hard.hasLine &&
    deterministic.medium.winner === 'ai' && deterministic.hard.winner === 'tie';
  record('TC-39/T03', '三档对手各完成完整对局 + 确定性 AI 决策/台词/结算', ok,
    JSON.stringify({ natural, deterministic }).slice(0, 1800));
} catch (e) {
  record('TC-39/T03', '三档对手完整对局与 AI 行为', false, e.stack || e.message);
}

// ============================================================================
// T04 下注 10/20/50、不预扣、开始
// ============================================================================
try {
  await loadApp();
  const before = snapErr();
  const seq = [];
  for (const bet of [10, 20, 50]) {
    const r = await cdp.click(`.bet-btn[data-bet="${bet}"]`);
    const st = await info();
    const topBet = await cdp.evaluate(`document.getElementById('topBet').textContent`);
    const sel = await cdp.evaluate(`[...document.querySelectorAll('.bet-btn')].map(b=>({bet:b.dataset.bet,sel:b.classList.contains('selected'),dis:b.disabled}))`);
    seq.push({ bet, clickOk: r.ok, selectedBet: st.selectedBet, topBet, sel });
  }
  await cdp.click('.bet-btn[data-bet="20"]');
  await cdp.click('#btnStart');
  await cdp.waitFor(`__BD21.getState().phase !== 'betting'`);
  const mid = await info();
  const top = await cdp.evaluate(`JSON.stringify({chips:document.getElementById('topChips').textContent,bet:document.getElementById('topBet').textContent,pot:document.getElementById('potValue').textContent})`);
  await cdp.waitFor(`!__BD21.getUi().busy && __BD21.getState().playerHand.length===3`, { timeout: 15000 });
  // 结束该轮确保不残留
  await finishSimpleRound();
  const errs = newErrorsSince(before);
  const ok = seq[0].selectedBet === 10 && seq[0].topBet === '10' && seq[1].selectedBet === 20 && seq[1].topBet === '20' && seq[2].selectedBet === 50 && seq[2].topBet === '50' &&
    mid.bet === 20 && mid.chips === 200 && JSON.parse(top).chips === '200' && JSON.parse(top).bet === '20' && JSON.parse(top).pot === '20' &&
    errs.consoleErrors.length === 0 && errs.exceptions.length === 0;
  record('TC-01/TC-02/T04', '下注 10/20/50 选择、不预扣、开始对局与顶栏/底池显示', ok, JSON.stringify({ seq, mid: { bet: mid.bet, chips: mid.chips }, top }));
} catch (e) {
  record('TC-01/TC-02/T04', '下注交互', false, e.stack || e.message);
}

// ============================================================================
// T05 筹码不足禁用、破产流程、重置保留最高筹码
// ============================================================================
try {
  await loadApp();
  const before = snapErr();
  // chips=15 下注 20/50 禁用，只能 10
  await cdp.evaluate(`(() => { const s=__BD21.getState(); s.chips=15; s.phase='betting'; __BD21.renderAll(); __BD21.renderAll(); })()`);
  const betState = await cdp.evaluate(`JSON.stringify({btns:[...document.querySelectorAll('.bet-btn')].map(b=>({bet:b.dataset.bet,disabled:b.disabled,sel:b.classList.contains('selected')})), topBet:document.getElementById('topBet').textContent, startDisabled:document.getElementById('btnStart').disabled})`);
  // 用 10 开始
  await cdp.click('#btnStart');
  await cdp.waitFor(`!__BD21.getUi().busy && __BD21.getState().playerHand.length===3`, { timeout: 15000 });
  const afterStart = await info();
  // 强制输掉：下注 10，筹码 15 → 5，触发破产流程
  await callScenario({ player: ['h10', 'd5', 'c3'], ai: ['s10', 'h6', 'd4'], phase: 'playerTurn', bet: 10, chips: 15, maxChips: 250, roundStartChips: 15 });
  await cdp.click('#btnStand');
  await waitSettled();
  const lose = await info();
  const panel = lose.resultPanel;
  // 点结果面板继续 -> 破产弹窗
  await cdp.click('#btnNextPanel');
  await cdp.waitFor(`!document.getElementById('modalRoot').classList.contains('hidden')`, { timeout: 5000 });
  const modal = await cdp.evaluate(`JSON.stringify({text:document.getElementById('modalRoot').innerText, modal:__BD21.getUi().modal, betControlsHidden:document.getElementById('betControls').classList.contains('hidden'), playControlsHidden:document.getElementById('playControls').classList.contains('hidden'), startHidden:document.getElementById('btnStart').closest('.controls').classList.contains('hidden'), modalVisible:!document.getElementById('modalRoot').classList.contains('hidden')})`);
  await cdp.click('#btnResetBankrupt');
  await cdp.waitFor(`__BD21.getState().phase==='betting' && document.getElementById('modalRoot').classList.contains('hidden')`);
  const reset = await info();
  const errs = newErrorsSince(before);
  const bs = JSON.parse(betState), md = JSON.parse(modal);
  const ok = bs.btns.find((b) => b.bet === '10').disabled === false && bs.btns.find((b) => b.bet === '20').disabled === true && bs.btns.find((b) => b.bet === '50').disabled === true &&
    bs.topBet === '10' && bs.startDisabled === false && afterStart.chips === 15 &&
    lose.chips === 5 && lose.lastResult.winner === 'ai' && /筹码不足/.test(panel) &&
    md.modal === 'bankrupt' && /破产/.test(md.text) && /200/.test(md.text) && /250/.test(md.text) && md.modalVisible && md.betControlsHidden && md.playControlsHidden && md.startHidden &&
    reset.chips === 200 && reset.maxChips === 250 && reset.phase === 'betting' && reset.topMax === '250' &&
    errs.consoleErrors.length === 0 && errs.exceptions.length === 0 && errs.logErrors.length === 0;
  record('TC-50/TC-09/T05', '筹码不足下注禁用、实际破产结算→破产弹窗→重置200保留最高筹码', ok,
    JSON.stringify({ betState: bs, afterStart: { chips: afterStart.chips, phase: afterStart.phase }, lose: { chips: lose.chips, winner: lose.lastResult?.winner, panel: panel.slice(0, 160) }, modal: md, reset: { chips: reset.chips, max: reset.maxChips, phase: reset.phase } }));
} catch (e) {
  record('TC-50/TC-09/T05', '筹码不足与破产流程', false, e.stack || e.message);
}

// ============================================================================
// T06 偷看 UI + 偷看改变老K行为（含/不含偷看对比）
// ============================================================================
try {
  // A 有偷看
  await loadApp();
  await startRoundUI('medium', 20);
  await callScenario({ player: ['c10', 'd6', 'h2'], ai: ['s10', 'h5', 'dA'], deckTop: ['c4', 'd10'], phase: 'playerTurn', bet: 20, chips: 200, roundStartChips: 200 });
  const darkBefore = await cdp.evaluate(`JSON.stringify({backs:document.querySelectorAll('#aiHand .card.back').length, cards:document.querySelectorAll('#aiHand .card').length, peekCost:document.querySelector('#btnPeek .cost').textContent})`);
  const snapA = snapErr();
  await cdp.click('#btnPeek');
  await cdp.waitFor(`!__BD21.getUi().busy && __BD21.getState().peekUsed === true`, { timeout: 8000 });
  const peeked = await info();
  const peekUi = await cdp.evaluate(`JSON.stringify({
    backs: document.querySelectorAll('#aiHand .card.back').length,
    cards: [...document.querySelectorAll('#aiHand .card')].map(el=>({id:el.dataset.card,cls:el.className,bg:el.style.backgroundImage})),
    peekDisabled: document.getElementById('btnPeek').disabled,
    peekCost: document.querySelector('#btnPeek .cost').textContent,
    potTags: document.getElementById('potTags').innerText,
    chipsTop: document.getElementById('topChips').textContent,
    bubble: document.getElementById('bubble').classList.contains('hidden') ? '' : document.getElementById('bubble').textContent,
  })`);
  const beforeSecond = await info();
  await cdp.evaluate(`document.getElementById('btnPeek').click()`);
  await sleep(250);
  const afterSecond = await info();
  // 偷看后停牌，老K 16 未领先应停（玩家胜）
  await cdp.click('#btnStand');
  await waitSettled();
  const settledA = await info();
  const errsA = newErrorsSince(snapA);

  // B 不偷看：老K 16 加 c4 到 20，AI 胜
  await loadApp();
  await startRoundUI('medium', 20);
  await callScenario({ player: ['c10', 'd6', 'h2'], ai: ['s10', 'h5', 'dA'], deckTop: ['c4', 'd10'], phase: 'playerTurn', bet: 20, chips: 200, roundStartChips: 200 });
  const snapB = snapErr();
  await cdp.click('#btnStand');
  await waitSettled();
  const settledB = await info();
  const errsB = newErrorsSince(snapB);
  const pui = JSON.parse(peekUi), db = JSON.parse(darkBefore);
  const ok = db.backs === 1 && db.cards === 3 && db.peekCost === '2' &&
    peeked.chips === 198 && peeked.peekUsed === true && peeked.revealAI === true &&
    pui.backs === 0 && pui.cards.length === 3 && pui.cards[2].id === 'dA' && pui.cards[2].bg.includes('deck-d.png') &&
    pui.peekDisabled === true && pui.peekCost === '已用' && /已偷看/.test(pui.potTags) && /暗牌已揭示/.test(pui.potTags) && pui.chipsTop === '198' &&
    beforeSecond.chips === afterSecond.chips && afterSecond.peekUsed === true &&
    settledA.lastResult?.winner === 'player' && settledA.chips === 218 && /底注 \+20/.test(settledA.resultPanel) && /偷看 -2/.test(settledA.resultPanel) && /净 \+18/.test(settledA.resultPanel) &&
    settledA.logTexts.some((t) => t.includes('偷看暗牌')) && settledA.logTexts.some((t) => t.includes('察觉到被偷看')) &&
    settledB.ai.length === 4 && settledB.lastResult?.winner === 'ai' && settledB.chips === 180 &&
    settledB.logTexts.some((t) => t.includes('敲了敲桌面')) && settledB.logTexts.some((t) => t.includes('老K 加牌')) &&
    errsA.consoleErrors.length === 0 && errsA.exceptions.length === 0 && errsB.consoleErrors.length === 0 && errsB.exceptions.length === 0;
  record('TC-30/TC-32/T06', '偷看扣2/揭示暗牌/仅1次/不耗行动 + 偷看改变老K 16 点行为（218 vs 180）', ok,
    JSON.stringify({ darkBefore: db, peek: { chips: peeked.chips, peekUsed: peeked.peekUsed, revealAI: peeked.revealAI }, ui: pui, second: { before: beforeSecond.chips, after: afterSecond.chips }, settledA: { winner: settledA.lastResult?.winner, chips: settledA.chips, panel: settledA.resultPanel.slice(0, 160), logs: settledA.logTexts.slice(-6) }, settledB: { aiLen: settledB.ai.length, winner: settledB.lastResult?.winner, chips: settledB.chips, logs: settledB.logTexts.slice(-6) } }).slice(0, 1900));
} catch (e) {
  record('TC-30/TC-32/T06', '偷看 UI 与 AI 行为变化', false, e.stack || e.message);
}

// ============================================================================
// T07 加牌爆牌 → 高亮/非法/最优弃牌 → 点击合法牌转嫁（完整 UI 链路）
// ============================================================================
try {
  await loadApp();
  await startRoundUI('easy', 20);
  await callScenario({
    player: ['h10', 'd8', 'c2'], ai: ['s10', 'h8', 'c6'],
    deckTop: ['s5', 's9'], phase: 'playerTurn', bet: 20, chips: 200, roundStartChips: 200,
  });
  const before = snapErr();
  await cdp.click('#btnHit');
  await cdp.waitFor(`!__BD21.getUi().busy`, { timeout: 8000 });
  const bust = await info();
  const bustUi = await cdp.evaluate(`JSON.stringify({
    cards: [...document.querySelectorAll('#playerHand .card')].map(el=>({id:el.dataset.card, cls:el.className, tag:(el.querySelector('.card-tag')||{}).textContent||'', shadow:getComputedStyle(el).boxShadow, opacity:getComputedStyle(el).opacity, filter:getComputedStyle(el).filter, tabindex:el.getAttribute('tabindex'), role:el.getAttribute('role')})),
    illegalPseudo: (()=>{const el=document.querySelector('#playerHand .card.illegal'); if(!el) return null; const cs=getComputedStyle(el,'::after'); return {bg:cs.backgroundImage, bgSize:cs.backgroundSize, opacity:cs.opacity};})(),
    btnTransfer: { hidden:document.getElementById('btnTransfer').classList.contains('hidden'), disabled:document.getElementById('btnTransfer').disabled, text:document.getElementById('transferLabel').textContent },
    btnConcede: { hidden:document.getElementById('btnConcede').classList.contains('hidden'), disabled:document.getElementById('btnConcede').disabled },
    btnHitHidden: document.getElementById('btnHit').classList.contains('hidden'),
    btnStandHidden: document.getElementById('btnStand').classList.contains('hidden'),
    btnPeekHidden: document.getElementById('btnPeek').classList.contains('hidden'),
    visiblePlayBtns: [...document.querySelectorAll('#playControls .btn')].filter(el=>{const r=el.getBoundingClientRect(); const cs=getComputedStyle(el); return r.width>0&&r.height>0&&cs.display!=='none'&&cs.visibility!=='hidden';}).map(el=>el.id),
    phaseLabel: document.getElementById('phaseLabel').textContent,
    hint: document.getElementById('hintRow').textContent,
  })`);
  // 点非法牌：不应改变状态
  await cdp.click('#playerHand .card[data-card="c2"]');
  await sleep(200);
  const afterIllegal = await info();
  const illegalNoChange = afterIllegal.phase === 'playerBust' && afterIllegal.chips === 200 && afterIllegal.player.length === 4 && afterIllegal.transfers === 0;
  // 点最优牌 s5
  const snapTransfer = snapErr();
  await cdp.click('#playerHand .card[data-card="s5"]');
  await waitSettled();
  const settled = await info();
  const settleUi = await cdp.evaluate(`JSON.stringify({
    backsAi: document.querySelectorAll('#aiHand .card.back').length,
    aiCards: document.querySelectorAll('#aiHand .card').length,
    discardCard: (document.querySelector('#discardSlot .card')||{dataset:{}}).dataset.card||'',
    discardLabel: document.getElementById('discardLabel').textContent,
    playerToken: document.getElementById('playerToken').textContent + '|' + document.getElementById('playerToken').className,
    aiToken: document.getElementById('aiToken').textContent,
  })`);
  const errs = newErrorsSince(before);
  // 额外检查转移动画期间按钮禁用状态由 T12 覆盖
  const bu = JSON.parse(bustUi), su = JSON.parse(settleUi);
  const bestCard = bu.cards.find((c) => c.id === 's5');
  const illegalCard = bu.cards.find((c) => c.id === 'c2');
  const ok = bust.phase === 'playerBust' && bust.player.length === 4 &&
    bu.cards.filter((c) => /(^|\s)legal(\s|$)/.test(c.cls)).length === 3 && bu.cards.filter((c) => /(^|\s)illegal(\s|$)/.test(c.cls)).length === 1 &&
    bestCard && bestCard.cls.includes('best') && bestCard.tag === '最优' && !bestCard.shadow.includes('blur') &&
    illegalCard && illegalCard.cls.includes('illegal') &&
    !bu.btnTransfer.hidden && !bu.btnTransfer.disabled && bu.btnTransfer.text === '转嫁 付12' &&
    !bu.btnConcede.hidden && !bu.btnConcede.disabled && bu.btnHitHidden && bu.btnStandHidden && bu.btnPeekHidden &&
    JSON.stringify(bu.visiblePlayBtns) === JSON.stringify(['btnTransfer', 'btnConcede']) &&
    illegalCard && illegalCard.opacity === '1' && illegalCard.filter === 'none' && !illegalCard.tabindex &&
    bu.illegalPseudo && /linear-gradient/.test(bu.illegalPseudo.bg) && /8px 8px/.test(bu.illegalPseudo.bgSize) && bu.illegalPseudo.opacity === '1' &&
    illegalNoChange &&
    settled.phase === 'roundOver' && settled.lastResult?.winner === 'player' && settled.chips === 208 && settled.topChips === '208' &&
    settled.lastResult.baseDelta === 20 && settled.lastResult.transferDelta === -12 && settled.lastResult.totalDelta === 8 &&
    su.backsAi === 0 && su.aiCards === 4 && su.discardCard === 's5' && su.discardLabel === '弃牌 1' && /令牌×0/.test(su.playerToken) && /used/.test(su.playerToken) &&
    settled.logTexts.some((t) => t.includes('转嫁')) && settled.logTexts.some((t) => t.includes('强制摸牌')) && settled.logTexts.some((t) => t.includes('爆牌')) &&
    /你赢了/.test(settled.resultPanel) && /底注 \+20/.test(settled.resultPanel) && /转嫁费 -12/.test(settled.resultPanel) && /净 \+8/.test(settled.resultPanel) &&
    errs.consoleErrors.length === 0 && errs.exceptions.length === 0 && errs.logErrors.length === 0;
  record('TC-14/TC-15/TC-49/T07', '加牌爆牌→弃牌高亮(最优/合法/非法)→点击弃牌转嫁→扣费/摊牌/强制摸牌停牌/结算', ok,
    JSON.stringify({ bustUi: bu, illegalNoChange, settled: { phase: settled.phase, winner: settled.lastResult?.winner, chips: settled.chips, panel: settled.resultPanel.slice(0, 200), logs: settled.logTexts.slice(-8) }, settleUi: su, errs }).slice(0, 2200));
} catch (e) {
  record('TC-14/TC-15/TC-49/T07', '爆牌弃牌转嫁 UI 链路', false, e.stack || e.message);
}

// ============================================================================
// T08 转嫁按钮默认最优 / 认输 / 不可转嫁
// ============================================================================
try {
  // A: 按钮直接转嫁默认最优弃牌
  await loadApp();
  await startRoundUI('easy', 20);
  await callScenario({ player: ['h10', 's10', 'd5'], ai: ['c10', 'd8', 'h6'], deckTop: ['s9'], phase: 'playerBust', bet: 20, chips: 200, roundStartChips: 200 });
  await cdp.click('#btnTransfer');
  await waitSettled();
  const a = await info();
  const aDiscard = await cdp.evaluate(`(document.querySelector('#discardSlot .card')||{dataset:{}}).dataset.card||''`);

  // B: 认输
  await loadApp();
  await startRoundUI('medium', 20);
  await callScenario({ player: ['h10', 'd9', 'c5'], ai: ['s10', 'h8', 'c6'], deckTop: ['s9'], phase: 'playerBust', bet: 20, chips: 200, roundStartChips: 200 });
  await cdp.click('#btnConcede');
  await waitSettled();
  const b = await info();
  const bUi = await cdp.evaluate(`JSON.stringify({discardLabel:document.getElementById('discardLabel').textContent, aiCards:document.querySelectorAll('#aiHand .card').length, backsAi:document.querySelectorAll('#aiHand .card.back').length})`);

  // C: 无合法弃牌（手牌 10,9,8,7）
  await loadApp();
  await startRoundUI('medium', 20);
  await callScenario({ player: ['h10', 's9', 'd8', 'c7'], ai: ['s10', 'h8', 'c6'], deckTop: ['c2'], phase: 'playerBust', bet: 20, chips: 200, roundStartChips: 200 });
  const cUi = await cdp.evaluate(`JSON.stringify({
    transferHidden: document.getElementById('btnTransfer').classList.contains('hidden'),
    concedeHidden: document.getElementById('btnConcede').classList.contains('hidden'),
    legal: document.querySelectorAll('#playerHand .card.legal').length,
    illegal: document.querySelectorAll('#playerHand .card.illegal').length,
    selectable: document.querySelectorAll('#playerHand .card.selectable').length,
    handCards: document.querySelectorAll('#playerHand .card').length,
    hint: document.getElementById('hintRow').textContent,
    selectedHint: document.getElementById('phaseLabel').textContent,
  })`);
  await cdp.click('#btnConcede');
  await waitSettled();
  const c = await info();

  // D: 令牌已用
  await loadApp();
  await startRoundUI('medium', 20);
  await callScenario({ player: ['h10', 'd9', 'c5'], ai: ['s10', 'h8', 'c6'], phase: 'playerBust', tokenPlayer: 0, bet: 20, chips: 200, roundStartChips: 200 });
  const dUi = await cdp.evaluate(`JSON.stringify({transferHidden:document.getElementById('btnTransfer').classList.contains('hidden'), hint:document.getElementById('hintRow').textContent, token:document.getElementById('playerToken').textContent})`);
  await cdp.click('#btnConcede');
  await waitSettled();
  const d = await info();

  // E: 转嫁费按钮文案三档：下注 10/20/50 → 付8/付15/付38
  await loadApp();
  const feeLabels = {};
  for (const bet of [10, 20, 50]) {
    await startRoundUI('medium', bet);
    await callScenario({ player: ['h10', 's10', 'd5'], ai: ['c10', 'd8', 'h6'], deckTop: ['s9'], phase: 'playerBust', bet, chips: 200, roundStartChips: 200 });
    feeLabels[bet] = await cdp.evaluate(`document.getElementById('transferLabel').textContent`);
  }
  const feeLabelsOk = feeLabels[10] === '转嫁 付6' && feeLabels[20] === '转嫁 付12' && feeLabels[50] === '转嫁 付30';
  const cu = JSON.parse(cUi), du = JSON.parse(dUi), bu = JSON.parse(bUi);
  const ok = aDiscard === 'd5' && a.lastResult?.winner === 'player' && a.chips === 208 && a.lastResult.transferDelta === -12 &&
    b.lastResult?.winner === 'ai' && b.chips === 180 && b.lastResult.transferDelta === 0 && bu.discardLabel === '弃牌 0' && bu.aiCards === 3 &&
    cu.transferHidden && !cu.concedeHidden && cu.legal === 0 && cu.illegal === 0 && cu.selectable === 0 && cu.handCards === 4 && /只能认输/.test(cu.hint) && /弃 1 张后仍会爆牌/.test(cu.hint) && c.chips === 180 && c.lastResult.winner === 'ai' &&
    du.transferHidden && /令牌已用/.test(du.hint) && d.chips === 180 && d.lastResult.transferDelta === 0 && feeLabelsOk;
  record('TC-15/TC-19/TC-17/TC-18/T08', '转嫁按钮默认最优弃牌、认输、无合法弃牌/令牌已用只能认输；转嫁费按钮 6/12/30', ok,
    JSON.stringify({ a: { discard: aDiscard, winner: a.lastResult?.winner, chips: a.chips }, b: { winner: b.lastResult?.winner, chips: b.chips, ui: bu }, c: { ui: cu, chips: c.chips }, d: { ui: du, chips: d.chips }, feeLabels }));
} catch (e) {
  record('TC-15/TC-19/TC-17/TC-18/T08', '默认转嫁/认输/不可转嫁', false, e.stack || e.message);
}

// ============================================================================
// T09 反甩链（AI 反甩玩家输 / 玩家反甩 AI 输）
// ============================================================================
try {
  // A: 玩家转嫁 → 老K 反甩 → 玩家令牌已用输（TC-25）
  await loadApp();
  await startRoundUI('medium', 20);
  await callScenario({ player: ['h10', 'd9', 'c5'], ai: ['s10', 'h7', 'd5'], deckTop: ['h4', 's8'], phase: 'playerBust', bet: 20, chips: 200, roundStartChips: 200 });
  const beforeA = snapErr();
  await cdp.click('#playerHand .card.best');
  await waitSettled(25000);
  const midA = await info();
  const midAUi = await cdp.evaluate(`JSON.stringify({
    transfers: __BD21.getState().transfers,
    playerToken: document.getElementById('playerToken').textContent,
    aiToken: document.getElementById('aiToken').textContent,
    logs: __BD21.getState().log.slice(-10).map((l) => l.text),
  })`);
  const endA = await info();
  const errsA = newErrorsSince(beforeA);

  // B: AI 起手爆转嫁 → 玩家反甩（弃 s9）→ AI 二次被迫爆且无令牌 → 玩家胜（TC-29）
  await loadApp();
  await startRoundUI('medium', 20);
  await callScenario({ player: ['c10', 'd6', 'h2'], ai: ['s10', 'd9', 'c5'], deckTop: ['s9', 'h10'], phase: 'playerTurn', bet: 20, chips: 200, roundStartChips: 200 });
  const beforeB = snapErr();
  await cdp.click('#btnStand');
  await cdp.waitFor(`!__BD21.getUi().busy && __BD21.getState().phase === 'playerForcedBust'`, { timeout: 25000, desc: 'AI transfer -> player forced bust' });
  const midB = await info();
  const midBUi = await cdp.evaluate(`JSON.stringify({
    transferHidden: document.getElementById('btnTransfer').classList.contains('hidden'),
    transferText: document.getElementById('transferLabel').textContent,
    concedeHidden: document.getElementById('btnConcede').classList.contains('hidden'),
    hint: document.getElementById('hintRow').textContent,
    phaseLabel: document.getElementById('phaseLabel').textContent,
    cards: [...document.querySelectorAll('#playerHand .card')].map(el=>({id:el.dataset.card,cls:el.className,tag:(el.querySelector('.card-tag')||{}).textContent||''})),
    tokens: document.getElementById('playerToken').textContent + '/' + document.getElementById('aiToken').textContent,
  })`);
  // 点击合法但非最优的 s9（剩 18）
  await cdp.click('#playerHand .card[data-card="s9"]');
  await waitSettled();
  const endB = await info();
  const errsB = newErrorsSince(beforeB);
  const mAu = JSON.parse(midAUi), mBu = JSON.parse(midBUi);
  const ok = endA.phase === 'roundOver' && endA.transfers === 2 && endA.tokenPlayer === 0 && endA.tokenAI === 0 &&
    endA.lastResult?.winner === 'ai' && endA.chips === 180 && endA.logTexts.some((t) => t.includes('老K')) && endA.logTexts.some((t) => t.includes('反甩') || t.includes('转嫁')) &&
    (endA.logTexts.some((t) => t.includes('无法反甩')) || endA.logTexts.some((t) => t.includes('转嫁令牌已用'))) && mAu.playerToken === '令牌×0' && mAu.aiToken === '令牌×0' && mAu.transfers.length === 2 &&
    midB.phase === 'playerForcedBust' && midB.transfers === 1 && midB.tokenAI === 0 && midB.tokenPlayer === 1 && midB.chips === 212 &&
    !mBu.transferHidden && mBu.transferText === '反甩 付12' && !mBu.concedeHidden && /反甩/.test(mBu.hint) &&
    mBu.cards.filter((c) => /(^|\s)legal(\s|$)/.test(c.cls)).length === 3 && mBu.cards.find((c) => c.id === 'd6').tag === '最优' && /(^|\s)legal(\s|$)/.test(mBu.cards.find((c) => c.id === 's9').cls) &&
    endB.lastResult?.winner === 'player' && endB.chips === 220 && endB.transfers === 2 && endB.tokenPlayer === 0 && endB.tokenAI === 0 &&
    endB.logTexts.some((t) => t.includes('反甩')) && endB.logTexts.some((t) => t.includes('爆牌')) && /你赢了/.test(endB.resultPanel) &&
    errsA.consoleErrors.length === 0 && errsA.exceptions.length === 0 && errsB.consoleErrors.length === 0 && errsB.exceptions.length === 0;
  record('TC-25/TC-29/TC-26/T09', '反甩两次链：玩家转嫁→老K反甩→玩家无令牌输(180)；AI转嫁→玩家反甩→AI无令牌输(220)', ok,
    JSON.stringify({ errsA, errsB, tokensB: [endB.tokenPlayer, endB.tokenAI], midA: { phase: midA.phase, transfers: midA.transfers, tokens: [midA.tokenPlayer, midA.tokenAI] }, midAUi: { playerToken: mAu.playerToken, aiToken: mAu.aiToken, transfers: mAu.transfers.length }, endA: { winner: endA.lastResult?.winner, chips: endA.chips, logs: endA.logTexts.slice(-8) }, midB: { phase: midB.phase, transfers: midB.transfers, tokens: [midB.tokenPlayer, midB.tokenAI], chips: midB.chips }, midBUi: mBu, endB: { winner: endB.lastResult?.winner, chips: endB.chips, transfers: endB.transfers, panel: endB.resultPanel.slice(0, 140), logs: endB.logTexts.slice(-8) } }).slice(0, 2200));
} catch (e) {
  record('TC-25/TC-29/TC-26/T09', '反甩链 UI', false, e.stack || e.message);
}

// ============================================================================
// T10 五龙 / 21点 / 平局结算面板
// ============================================================================
try {
  // 五龙 20 胜 18：2:1
  await loadApp();
  await startRoundUI('easy', 20);
  await callScenario({ player: ['c2', 'd3', 'h4'], ai: ['s10', 'h5', 'c3'], deckTop: ['s5', 'd6'], phase: 'playerTurn', bet: 20, chips: 200, roundStartChips: 200 });
  await cdp.click('#btnHit');
  await busyWait();
  const four = await info();
  await cdp.click('#btnHit');
  await busyWait();
  const five = await info();
  const fiveUi = await cdp.evaluate(`JSON.stringify({badge:document.getElementById('playerBadge').textContent, badgeCls:document.getElementById('playerBadge').className, hint:document.getElementById('hintRow').textContent, score:document.getElementById('playerScore').textContent})`);
  await cdp.click('#btnStand');
  await waitSettled();
  const fiveEnd = await info();

  // 21 点 6:5
  await loadApp();
  await startRoundUI('easy', 20);
  await callScenario({ player: ['h10', 'd6', 'c5'], ai: ['s10', 'h6', 'd4'], phase: 'playerTurn', bet: 20, chips: 200, roundStartChips: 200 });
  const twentyOnePre = await cdp.evaluate(`JSON.stringify({badge:document.getElementById('playerBadge').textContent, score:document.getElementById('playerScore').textContent})`);
  await cdp.click('#btnStand');
  await waitSettled();
  const twentyOneEnd = await info();

  // 平局
  await loadApp();
  await startRoundUI('easy', 20);
  await callScenario({ player: ['h10', 'd5', 'c3'], ai: ['s10', 'h5', 'd3'], phase: 'playerTurn', bet: 20, chips: 200, roundStartChips: 200 });
  await cdp.click('#btnStand');
  await waitSettled();
  const tieEnd = await info();
  const fu = JSON.parse(fiveUi);
  const ok = four.player.length === 4 && five.player.length === 5 && fu.badge === '五龙' && fu.score === '20' && /五龙/.test(fu.hint) &&
    fiveEnd.lastResult?.winner === 'player' && fiveEnd.lastResult.multiplier === 2 && fiveEnd.chips === 240 && fiveEnd.topChips === '240' &&
    /你赢了/.test(fiveEnd.resultPanel) && /五龙 ×2/.test(fiveEnd.resultPanel) && /底注 \+40/.test(fiveEnd.resultPanel) && /净 \+40/.test(fiveEnd.resultPanel) &&
    fiveEnd.logTexts.some((t) => t.includes('五龙')) &&
    JSON.parse(twentyOnePre).badge === '21点' && twentyOneEnd.lastResult?.winner === 'player' && twentyOneEnd.lastResult.multiplier === 1.2 && twentyOneEnd.chips === 224 &&
    /21点 ×1\.2/.test(twentyOneEnd.resultPanel) && /底注 \+24/.test(twentyOneEnd.resultPanel) && /净 \+24/.test(twentyOneEnd.resultPanel) &&
    tieEnd.lastResult?.winner === 'tie' && tieEnd.chips === 200 && /平局/.test(tieEnd.resultPanel) && /净 0/.test(tieEnd.resultPanel);
  await cdp.screenshot(path.join(SHOTS, '02-result-five.png'));
  record('TC-04/TC-05/TC-03/TC-07/T10', '五龙 2:1 / 21点 6:5 / 平局结算面板与徽章/筹码', ok,
    JSON.stringify({ fourLen: four.player.length, fiveUi: fu, fiveEnd: { winner: fiveEnd.lastResult?.winner, chips: fiveEnd.chips, panel: fiveEnd.resultPanel }, twentyOnePre: JSON.parse(twentyOnePre), twentyOneEnd: { winner: twentyOneEnd.lastResult?.winner, chips: twentyOneEnd.chips, panel: twentyOneEnd.resultPanel }, tie: { winner: tieEnd.lastResult?.winner, chips: tieEnd.chips, panel: tieEnd.resultPanel } }));
} catch (e) {
  record('TC-04/TC-05/TC-03/TC-07/T10', '赔付/牌型结算面板', false, e.stack || e.message);
}

// ============================================================================
// T11 下一局重置 + 最高筹码/音效 localStorage + 令牌显示
// ============================================================================
try {
  // A: 实际偷看并获胜 → 下一局下注阶段/新局状态重置，筹码保留
  await loadApp();
  await startRoundUI('easy', 20);
  await callScenario({ player: ['c10', 'd6', 'h4'], ai: ['s10', 'h5', 'c3'], deckTop: ['s2'], phase: 'playerTurn', bet: 20, chips: 200, roundStartChips: 200 });
  await cdp.click('#btnPeek');
  await cdp.waitFor(`!__BD21.getUi().busy && __BD21.getState().peekUsed === true`, { timeout: 8000 });
  const afterPeek = await info();
  await cdp.click('#btnStand');
  await waitSettled();
  const r1 = await info();
  await cdp.click('#btnNext');
  await cdp.waitFor(`__BD21.getState().phase === 'betting'`);
  const betState = await info();
  const betUi = await cdp.evaluate(`JSON.stringify({
    tokenP: document.getElementById('playerToken').textContent,
    tokenA: document.getElementById('aiToken').textContent,
    reveal: __BD21.getState().revealAI, peekUsed: __BD21.getState().peekUsed,
    handCards: document.querySelectorAll('#playerHand .card').length,
    discardLabel: document.getElementById('discardLabel').textContent,
    oppVisible: !document.getElementById('oppSelect').classList.contains('hidden'),
    roundTop: document.getElementById('topRound').textContent,
    chips: document.getElementById('topChips').textContent,
  })`);
  await startRoundUI('easy', 20);
  const r2 = await info();
  // 若新局随机起手爆，仅切换阶段到 playerTurn 以渲染正常行动按钮；不改动 peekUsed/令牌/手牌
  await cdp.evaluate(`(() => { const s=__BD21.getState(); if (s.phase === 'playerBust') { s.phase='playerTurn'; __BD21.renderAll(); } })()`);
  const r2Ui = await cdp.evaluate(`JSON.stringify({peekDisabled:document.getElementById('btnPeek').disabled, peekCost:document.querySelector('#btnPeek .cost').textContent, tokenP:document.getElementById('playerToken').textContent, tokenA:document.getElementById('aiToken').textContent, roundTop:document.getElementById('topRound').textContent})`);
  const bu = JSON.parse(betUi), r2u = JSON.parse(r2Ui);
  const okA = afterPeek.chips === 198 && r1.lastResult?.winner === 'player' && r1.chips === 218 &&
    betState.phase === 'betting' && betState.round === 1 &&
    bu.tokenP === '令牌×1' && bu.tokenA === '令牌×1' && bu.reveal === false && bu.peekUsed === false && bu.handCards === 0 && bu.discardLabel === '弃牌 0' && bu.oppVisible && bu.roundTop === '2' && bu.chips === '218' &&
    r2.tokenPlayer === 1 && r2.tokenAI === 1 && r2.peekUsed === false && r2.revealAI === false && r2.player.length === 3 && r2u.peekDisabled === false && r2u.peekCost === '2' && r2u.tokenP === '令牌×1' && r2u.roundTop === '2' && r2.chips === 218;
  record('TC-39/TC-46/T11A', '下一局重置（偷看次数/手牌/弃牌/揭示）且筹码跨局保留；新局偷看/令牌恢复', okA,
    JSON.stringify({ afterPeek: { chips: afterPeek.chips }, r1: { winner: r1.lastResult?.winner, chips: r1.chips }, betState: { phase: betState.phase, round: betState.round }, betUi: bu, r2: { tokens: [r2.tokenPlayer, r2.tokenAI], peekUsed: r2.peekUsed, chips: r2.chips }, r2Ui: r2u }).slice(0, 1800));

  // B: 最高筹码 localStorage 持久化 + 峰值保持 + 音效开关持久化（独立测试，避免掩盖）
  await loadApp();
  await cdp.evaluate(`localStorage.removeItem('bd21_maxchips')`);
  await loadApp();
  const beforeB = await info();
  const lsInitial = await cdp.evaluate(`JSON.stringify({maxchips:localStorage.getItem('bd21_maxchips'), topMax:document.getElementById('topMax').textContent})`);
  await startRoundUI('easy', 50);
  await callScenario({ player: ['h10', 'd6', 'c5'], ai: ['s10', 'h6', 'd4'], phase: 'playerTurn', bet: 50, chips: 200, roundStartChips: 200 });
  await cdp.click('#btnStand');
  await waitSettled();
  const bigWin = await info();
  const ls1 = await cdp.evaluate(`JSON.stringify({maxchips:localStorage.getItem('bd21_maxchips'), sound:localStorage.getItem('bd21_sound'), topMax:document.getElementById('topMax').textContent})`);
  await cdp.click('#btnSound');
  const soundOff = await cdp.evaluate(`JSON.stringify({text:document.getElementById('btnSound').textContent, cls:document.getElementById('btnSound').className, ls:localStorage.getItem('bd21_sound')})`);
  await loadApp();
  const reloaded = await info();
  const reloadUi = await cdp.evaluate(`JSON.stringify({topMax:document.getElementById('topMax').textContent, topChips:document.getElementById('topChips').textContent, topRound:document.getElementById('topRound').textContent, sound:document.getElementById('btnSound').textContent, soundCls:document.getElementById('btnSound').className, maxchips:localStorage.getItem('bd21_maxchips'), soundLs:localStorage.getItem('bd21_sound')})`);
  if (/关/.test(JSON.parse(reloadUi).sound)) await cdp.click('#btnSound');
  // 刷新后继续输/赢（未超过峰值 260）→ 保持 260；再创新高 280 → 更新为 280
  await startRoundUI('easy', 50);
  await callScenario({ player: ['h10', 'd5', 'c3'], ai: ['s10', 'h6', 'd4'], phase: 'playerTurn', bet: 50, chips: 200, roundStartChips: 200 });
  await cdp.click('#btnStand');
  await waitSettled();
  const afterLose = await info();
  const lsAfterLose = await cdp.evaluate(`JSON.stringify({topMax:document.getElementById('topMax').textContent, maxchips:localStorage.getItem('bd21_maxchips')})`);
  await cdp.click('#btnNext');
  await cdp.waitFor(`__BD21.getState().phase === 'betting'`);
  await startRoundUI('easy', 50);
  await callScenario({ player: ['h10', 'd6', 'c5'], ai: ['s10', 'h6', 'd4'], phase: 'playerTurn', bet: 50, chips: 150, roundStartChips: 150 });
  await cdp.click('#btnStand');
  await waitSettled();
  const afterWinBelowPeak = await info();
  const lsAfterWin1 = await cdp.evaluate(`JSON.stringify({topMax:document.getElementById('topMax').textContent, maxchips:localStorage.getItem('bd21_maxchips')})`);
  await cdp.click('#btnNext');
  await cdp.waitFor(`__BD21.getState().phase === 'betting'`);
  await startRoundUI('easy', 50);
  await callScenario({ player: ['h10', 'd6', 'c5'], ai: ['s10', 'h6', 'd4'], phase: 'playerTurn', bet: 50, chips: 220, roundStartChips: 220 });
  await cdp.click('#btnStand');
  await waitSettled();
  const afterNewPeak = await info();
  const lsAfterWin2 = await cdp.evaluate(`JSON.stringify({topMax:document.getElementById('topMax').textContent, maxchips:localStorage.getItem('bd21_maxchips')})`);
  const l1 = JSON.parse(ls1), so = JSON.parse(soundOff), ru = JSON.parse(reloadUi), li = JSON.parse(lsInitial), lal = JSON.parse(lsAfterLose), law1 = JSON.parse(lsAfterWin1), law2 = JSON.parse(lsAfterWin2);
  const okBmax = beforeB.maxChips === 200 && li.maxchips === '200' && li.topMax === '200' &&
    bigWin.chips === 260 && bigWin.topMax === '260' && l1.maxchips === '260' && l1.topMax === '260' &&
    reloaded.chips === 200 && ru.topMax === '260' && ru.maxchips === '260' &&
    afterLose.chips === 150 && afterLose.maxChips === 260 && afterLose.topMax === '260' && lal.maxchips === '260' && lal.topMax === '260' &&
    afterWinBelowPeak.chips === 210 && afterWinBelowPeak.maxChips === 260 && afterWinBelowPeak.topMax === '260' && law1.maxchips === '260' && law1.topMax === '260' &&
    afterNewPeak.chips === 280 && afterNewPeak.maxChips === 280 && afterNewPeak.topMax === '280' && law2.maxchips === '280' && law2.topMax === '280';
  record('TC-45/T11B', '最高筹码：默认 200 写入 localStorage→21点胜到260→刷新保留260→输/胜保持260→创新高280同步更新', okBmax,
    JSON.stringify({ beforeB: { chips: beforeB.chips, maxChips: beforeB.maxChips }, lsInitial: li, bigWin: { chips: bigWin.chips, topMax: bigWin.topMax }, ls1: l1, reload: { chips: reloaded.chips, topMax: ru.topMax, maxchips: ru.maxchips }, afterLose: { chips: afterLose.chips, maxChips: afterLose.maxChips, topMax: afterLose.topMax, ls: lal }, afterWinBelowPeak: { chips: afterWinBelowPeak.chips, maxChips: afterWinBelowPeak.maxChips, topMax: afterWinBelowPeak.topMax, ls: law1 }, afterNewPeak: { chips: afterNewPeak.chips, maxChips: afterNewPeak.maxChips, topMax: afterNewPeak.topMax, ls: law2 } }));
  const okBsound = so.text === '音效:关' && /off/.test(so.cls) && so.ls === '0' && ru.sound === '音效:关' && /off/.test(ru.soundCls) && ru.soundLs === '0' && reloaded.chips === 200 && reloaded.phase === 'betting';
  record('TC-55/T11C', '音效开关 localStorage 持久化（关→刷新仍关，可恢复开）', okBsound, JSON.stringify({ soundOff: so, reloadUi: ru, reloadedChips: reloaded.chips }));

  // C: 使用转嫁令后，下一局下注阶段令牌显示检查（核心在 startRound 重置；观察 betting 阶段是否残留 令牌×0）
  await loadApp();
  await startRoundUI('easy', 20);
  await callScenario({ player: ['h10', 's10', 'd5'], ai: ['c10', 'd8', 'h6'], deckTop: ['s9'], phase: 'playerBust', bet: 20, chips: 200, roundStartChips: 200 });
  await cdp.click('#btnTransfer');
  await waitSettled();
  const used = await info();
  const usedTokenBetting = await cdp.evaluate(`(() => {
    document.getElementById('btnNext').click();
    const s = __BD21.getState();
    return JSON.stringify({ phase: s.phase, tokenPlayer: s.tokenPlayer, tokenAIText: document.getElementById('aiToken').textContent, playerTokenText: document.getElementById('playerToken').textContent, nextBtnVisible: !document.getElementById('betControls').classList.contains('hidden') });
  })()`);
  const utb = JSON.parse(usedTokenBetting);
  // start next round -> 应重置为 1
  await startRoundUI('easy', 20);
  const afterStartNext = await cdp.evaluate(`JSON.stringify({ tokenP: document.getElementById('playerToken').textContent, tokenA: document.getElementById('aiToken').textContent })`);
  const asn = JSON.parse(afterStartNext);
  const okC = used.lastResult?.winner === 'player' && utb.phase === 'betting' && utb.playerTokenText === '令牌×1' && utb.tokenAIText === '令牌×1' && asn.tokenP === '令牌×1' && asn.tokenA === '令牌×1';
  record('TC-39/TC-46/T11D', '使用转嫁令后下一局下注阶段令牌显示应已重置为 令牌×1（核心在 startRound 重置，检查 UI 是否残留 ×0）', okC,
    JSON.stringify({ used: { winner: used.lastResult?.winner, chips: used.chips, tokenPlayer: used.tokenPlayer, lastResult: used.lastResult }, bettingPhase: utb, afterStartNext: asn }));
} catch (e) {
  record('TC-11/TC-45/T11', '下一局重置/持久化', false, e.stack || e.message);
}

// ============================================================================
// T12 输入锁定与重复点击
// ============================================================================
try {
  await loadApp();
  // 双击开始
  const beforeStart = snapErr();
  await cdp.evaluate(`(() => { const b=document.getElementById('btnStart'); b.click(); b.click(); })()`);
  const quickStart = await cdp.evaluate(`JSON.stringify({busy:__BD21.getUi().busy, round:__BD21.getState().round, phase:__BD21.getState().phase})`);
  await cdp.waitFor(`!__BD21.getUi().busy && __BD21.getState().playerHand.length===3`, { timeout: 15000 });
  const afterStart = await info();
  const startLogs = afterStart.logTexts.filter((t) => t.includes('局开始')).length;
  // 加牌动画期间连点
  await callScenario({ player: ['c2', 'd3', 'h4'], ai: ['s10', 'h6', 'd5'], deckTop: ['s5', 'c5', 'd6'], phase: 'playerTurn', bet: 20, chips: 200, roundStartChips: 200 });
  const hitQuick = await cdp.evaluate(`(() => { const b=document.getElementById('btnHit'); b.click(); const r={busy:__BD21.getUi().busy, disabled:b.disabled, len:__BD21.getState().playerHand.length}; b.click(); return r; })()`);
  await busyWait();
  const afterHit = await info();
  const hitLogs = afterHit.logTexts.filter((t) => t.includes('你加牌')).length;
  // 停牌后 AI 回合锁定
  await callScenario({ player: ['c10', 'd6', 'h2'], ai: ['s10', 'h5', 'dA'], deckTop: ['c4', 'd10'], phase: 'playerTurn', bet: 20, chips: 200, roundStartChips: 200 });
  await cdp.click('#btnStand');
  await cdp.waitFor(`__BD21.getState().phase === 'aiTurn'`, { timeout: 3000 });
  const aiTurnUi = await cdp.evaluate(`JSON.stringify({
    busy: __BD21.getUi().busy,
    hitDis: document.getElementById('btnHit').disabled,
    standDis: document.getElementById('btnStand').disabled,
    peekDis: document.getElementById('btnPeek').disabled,
    oppHidden: document.getElementById('oppSelect').classList.contains('hidden'),
    aiHandLen: __BD21.getState().aiHand.length,
    phase: __BD21.getState().phase,
  })`);
  const attempt = await cdp.evaluate(`(() => { const before=JSON.stringify(__T.ids(__BD21.getState().aiHand)); document.getElementById('btnHit').click(); document.getElementById('btnStand').click(); document.getElementById('btnPeek').click(); return {before, after:JSON.stringify(__T.ids(__BD21.getState().aiHand))}; })()`);
  await waitSettled();
  const afterAi = await info();
  // 双击认输
  await loadApp();
  await startRoundUI('medium', 20);
  await callScenario({ player: ['h10', 'd9', 'c5'], ai: ['s10', 'h8', 'c6'], phase: 'playerBust', bet: 20, chips: 200, roundStartChips: 200 });
  await cdp.evaluate(`(() => { const b=document.getElementById('btnConcede'); b.click(); b.click(); })()`);
  await waitSettled();
  const afterConcede = await info();
  const concedeLogs = afterConcede.logTexts.filter((t) => t.includes('你选择认输')).length;
  // 双击最优弃牌转嫁
  await loadApp();
  await startRoundUI('easy', 20);
  await callScenario({ player: ['h10', 's10', 'd5'], ai: ['c10', 'd8', 'h6'], deckTop: ['s9'], phase: 'playerBust', bet: 20, chips: 200, roundStartChips: 200 });
  await cdp.evaluate(`(() => { const el=document.querySelector('#playerHand .card.best'); el.click(); el.click(); })()`);
  await waitSettled();
  const afterTransfer = await info();
  const errs = newErrorsSince(beforeStart);
  const qs = JSON.parse(quickStart), aiUi = JSON.parse(aiTurnUi);
  const ok = qs.busy === true && afterStart.round === 1 && startLogs === 1 && afterStart.player.length === 3 &&
    hitQuick.busy === true && hitQuick.disabled === true && hitQuick.len === 4 && afterHit.player.length === 4 && hitLogs === 1 &&
    aiUi.busy === true && aiUi.hitDis && aiUi.standDis && aiUi.peekDis && aiUi.oppHidden && aiUi.phase === 'aiTurn' && attempt.before === attempt.after &&
    afterAi.ai.length === 4 && afterAi.lastResult?.winner === 'ai' && afterAi.lastResult.baseDelta === -20 && afterAi.chips === 180 &&
    afterConcede.chips === 180 && concedeLogs === 1 && afterConcede.transfers === 0 &&
    afterTransfer.chips === 208 && afterTransfer.transfers === 1 && afterTransfer.lastResult?.winner === 'player' &&
    errs.consoleErrors.length === 0 && errs.exceptions.length === 0 && errs.logErrors.length === 0;
  record('TC-47/TC-48/T12', '输入锁定：双击开始/加牌/AI回合禁用/双击认输/双击转嫁只生效一次', ok,
    JSON.stringify({ quickStart: qs, afterStart: { round: afterStart.round, player: afterStart.player.length, startLogs }, hitQuick, afterHit: { len: afterHit.player.length, hitLogs }, aiTurnUi: aiUi, attempt, afterAi: { aiLen: afterAi.ai.length, winner: afterAi.lastResult?.winner, chips: afterAi.chips }, afterConcede: { chips: afterConcede.chips, concedeLogs }, afterTransfer: { chips: afterTransfer.chips, transfers: afterTransfer.transfers } }).slice(0, 2000));
} catch (e) {
  record('TC-47/TC-48/T12', '输入锁定与重复点击', false, e.stack || e.message);
}

// ============================================================================
// T13 键盘快捷键、规则弹窗、音效、日志
// ============================================================================
try {
  await loadApp();
  const before = snapErr();
  // 规则弹窗
  await cdp.click('#btnRules');
  await cdp.waitFor(`!document.getElementById('modalRoot').classList.contains('hidden')`);
  const rules = await cdp.evaluate(`JSON.stringify({
    modal: __BD21.getUi().modal,
    title: document.querySelector('.modal-head').innerText,
    bodyText: document.getElementById('rulesBody').innerText,
    scrollable: document.getElementById('rulesBody').scrollHeight > document.getElementById('rulesBody').clientHeight,
    overflowY: getComputedStyle(document.getElementById('rulesBody')).overflowY,
    panel: (()=>{const r=document.querySelector('.modal-panel').getBoundingClientRect(); return {x:r.x,y:r.y,w:r.width,h:r.height};})(),
    stage: (()=>{const r=document.getElementById('stage').getBoundingClientRect(); return {x:r.x,y:r.y,w:r.width,h:r.height};})(),
  })`);
  await cdp.pressKey('Escape');
  await cdp.waitFor(`document.getElementById('modalRoot').classList.contains('hidden')`);
  await cdp.click('#btnRules');
  await cdp.waitFor(`!document.getElementById('modalRoot').classList.contains('hidden')`);
  await cdp.click('#btnRulesOk');
  await cdp.waitFor(`document.getElementById('modalRoot').classList.contains('hidden')`);
  // 空格开始 + H + S + 空格下一局
  await cdp.pressKey(' ');
  await cdp.waitFor(`!__BD21.getUi().busy && __BD21.getState().playerHand.length===3`, { timeout: 15000 });
  let st = await info();
  const startByKey = { phase: st.phase, round: st.round, chips: st.chips };
  if (st.phase === 'playerBust') {
    await cdp.click('#btnConcede');
    await waitSettled();
  } else {
    await cdp.pressKey('h');
    await cdp.waitFor(`__BD21.getUi().busy === true`, { timeout: 2000 }).catch(() => {});
    await busyWait();
    st = await info();
    if (st.phase === 'playerBust') {
      await cdp.click('#btnConcede');
    } else {
      await cdp.pressKey('s');
      await cdp.waitFor(`!__BD21.getUi().busy && (__BD21.getUi().showResult === true || __BD21.getState().phase === 'playerForcedBust')`, { timeout: 25000, desc: 'player stand -> settle or forced bust' });
      if ((await info()).phase === 'playerForcedBust') await cdp.click('#btnConcede');
    }
    await waitSettled();
  }
  const afterKeys = await info();
  const nextBefore = afterKeys.phase;
  if (afterKeys.chips >= 10) {
    await cdp.pressKey(' ');
    await cdp.waitFor(`__BD21.getState().phase === 'betting'`, { timeout: 5000 });
  }
  const afterSpace = await info();
  // P 键偷看
  await loadApp();
  await startRoundUI('medium', 20);
  await callScenario({ player: ['c10', 'd6', 'h2'], ai: ['s10', 'h5', 'dA'], deckTop: ['c4'], phase: 'playerTurn', bet: 20, chips: 200, roundStartChips: 200 });
  await cdp.pressKey('p');
  await cdp.waitFor(`!__BD21.getUi().busy && __BD21.getState().peekUsed === true`, { timeout: 8000 });
  const afterP = await info();
  // 日志滚动与内容（先验证已有内容，再补充足量日志验证滚动到底）
  const logInfoBefore = await cdp.evaluate(`JSON.stringify({entries:document.querySelectorAll('#logList .log-entry').length, count:document.getElementById('logCount').textContent, hasPeek:__BD21.getState().log.some(l=>l.text.includes('偷看'))})`);
  await cdp.evaluate(`(() => { for (let i=0;i<80;i++) GameCore.addLog(__BD21.getState(), '日志滚动测试条目 ' + i, 'sys'); __BD21.renderAll(); })()`);
  const logInfo = await cdp.evaluate(`JSON.stringify({scrollTop:document.getElementById('logList').scrollTop, scrollH:document.getElementById('logList').scrollHeight, clientH:document.getElementById('logList').clientHeight, count:document.getElementById('logCount').textContent, entries:document.querySelectorAll('#logList .log-entry').length, last:document.querySelector('#logList .log-entry:last-child')?.textContent||'', overflowY:getComputedStyle(document.getElementById('logList')).overflowY})`);
  const logBefore = JSON.parse(logInfoBefore);
  // 破产弹窗空格重置
  await callScenario({ player: ['h10', 'd5', 'c3'], ai: ['s10', 'h6', 'd4'], phase: 'playerTurn', bet: 20, chips: 10, roundStartChips: 10 });
  // 直接进入破产态：chips 5 betting
  await cdp.evaluate(`(() => { const s=__BD21.getState(); s.chips=5; s.phase='betting'; s.bet=0; __BD21.renderAll(); })()`);
  await cdp.waitFor(`__BD21.getUi().modal === 'bankrupt'`, { timeout: 3000 });
  const bankModalText = await cdp.evaluate(`document.getElementById('modalRoot').innerText`);
  await cdp.pressKey(' ');
  await cdp.waitFor(`__BD21.getState().phase === 'betting' && __BD21.getUi().modal === null && __BD21.getState().chips === 200`, { timeout: 3000 });
  const afterKeyReset = await info();
  const errs = newErrorsSince(before);
  const r = JSON.parse(rules), li = JSON.parse(logInfo);
  const ok = r.modal === 'rules' && /规则说明/.test(r.title) && /转嫁/.test(r.bodyText) && /偷看/.test(r.bodyText) && /五龙/.test(r.bodyText) && /小呆/.test(r.bodyText) && /老K/.test(r.bodyText) && /读心者/.test(r.bodyText) && /Esc/.test(r.bodyText) &&
    r.scrollable && r.overflowY === 'auto' && r.panel.x >= r.stage.x && r.panel.y >= r.stage.y && r.panel.x + r.panel.w <= r.stage.x + r.stage.w + 1 && r.panel.y + r.panel.h <= r.stage.y + r.stage.h + 1 &&
    startByKey.phase !== 'betting' && startByKey.round === 1 && afterKeys.phase === 'roundOver' && nextBefore === 'roundOver' && afterSpace.phase === 'betting' &&
    afterP.chips === 198 && afterP.peekUsed === true && afterP.revealAI === true &&
    li.scrollTop + li.clientH >= li.scrollH - 2 && li.scrollH > li.clientH && li.overflowY === 'auto' && li.entries > 0 && /^\d+ 条$/.test(li.count) && logBefore.hasPeek &&
    /破产/.test(bankModalText) && /200/.test(bankModalText) && afterKeyReset.chips === 200 && afterKeyReset.phase === 'betting' &&
    errs.consoleErrors.length === 0 && errs.exceptions.length === 0 && errs.logErrors.length === 0;
  record('TC-55/TC-47/T13', '规则弹窗(Esc/按钮关闭、可滚动)、快捷键 空格/H/S/P、破产空格重置、日志滚动', ok,
    JSON.stringify({ rules: { title: r.title, scrollable: r.scrollable, overflowY: r.overflowY, panel: r.panel, stage: r.stage }, startByKey, afterKeys: { phase: afterKeys.phase, chips: afterKeys.chips }, afterSpace: afterSpace.phase, afterP: { chips: afterP.chips, peekUsed: afterP.peekUsed }, logInfoBefore: logBefore, logInfo: li, bankModalText: bankModalText.slice(0, 80), afterKeyReset: { chips: afterKeyReset.chips, phase: afterKeyReset.phase } }).slice(0, 2000));
} catch (e) {
  record('TC-55/TC-47/T13', '键盘/弹窗/音效/日志', false, e.stack || e.message);
}

// ============================================================================
// T14 响应式：桌面 1280/1366/1920/640 · 移动竖屏 320×568/375×667 · 横屏 568×320
// ============================================================================
try {
  // ---------- A. 桌面端（>=640px 维持 640×360 舞台整数倍缩放）----------
  const desktopVps = [
    { w: 1280, h: 720, name: '1280x720', scale: 2, sx: 0, sy: 0 },
    { w: 1366, h: 768, name: '1366x768', scale: 2, sx: 43, sy: 24 },
    { w: 1920, h: 1080, name: '1920x1080', scale: 3, sx: 0, sy: 0 },
    { w: 640, h: 360, name: '640x360', scale: 1, sx: 0, sy: 0 },
  ];
  const reports = {};
  await cdp.setViewport(1280, 720, { mobile: false });
  await loadApp();
  for (const vp of desktopVps) {
    await cdp.setViewport(vp.w, vp.h, { mobile: false });
    await sleep(220);
    await cdp.evaluate('window.dispatchEvent(new Event("resize"))');
    await sleep(80);
    const L = await cdp.evaluate('__T.layout()');
    const inside = (r, s, tol = 1.5) => r && r.w > 0 && r.h > 0 && r.x >= s.x - tol && r.y >= s.y - tol && r.x + r.w <= s.x + s.w + tol && r.y + r.h <= s.y + s.h + tol;
    const keys = ['topbar', 'opp', 'table', 'player', 'sidebar', 'actionbar', 'betControls', 'btnStart', 'btnRules', 'btnSound', 'hint', 'logList'];
    const outside = keys.filter((k) => !inside(L[k], L.stage));
    const btnsOutside = [...L.betBtns, ...L.playBtns].filter((b) => b.w > 0 && (b.x < L.stage.x - 1 || b.x + b.w > L.stage.x + L.stage.w + 1 || b.y < L.stage.y - 1 || b.y + b.h > L.stage.y + L.stage.h + 1));
    const visibleTexts = await cdp.evaluate(`(() => {
      const out = [];
      const walk = (el) => {
        if (!(el instanceof HTMLElement)) return;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return;
        if (el.children.length === 0 && (el.textContent || '').trim()) {
          const r = el.getBoundingClientRect();
          if (r.width > 0 && r.height > 0 && el.scrollWidth > el.clientWidth + 2 && cs.overflowX !== 'visible') out.push({ tag: el.tagName, cls: el.className, id: el.id, text: el.textContent.trim().slice(0, 40), sw: el.scrollWidth, cw: el.clientWidth });
        }
        for (const c of el.children) walk(c);
      };
      walk(document.body);
      return out;
    })()`);
    const scale = L.stage.w / 640;
    const fontInfo = await cdp.evaluate(`(() => {
      const pick = (sel) => { const el = document.querySelector(sel); if (!el) return null; const cs = getComputedStyle(el); const r = el.getBoundingClientRect(); return { fontSize: parseFloat(cs.fontSize), lineHeight: parseFloat(cs.lineHeight), w: +r.width.toFixed(1), h: +r.height.toFixed(1) }; };
      return { title: pick('.title'), btnStart: pick('#btnStart'), btnHit: pick('#btnHit'), betBtn: pick('.bet-btn'), logEntry: pick('.log-entry'), hint: pick('#hintRow') };
    })()`);
    reports[vp.name] = {
      mode: 'desktop', scale: +scale.toFixed(4), stage: { x: L.stage.x, y: L.stage.y, w: L.stage.w, h: L.stage.h },
      docScroll: [L.docSW, L.docSH], viewport: [L.vw, L.vh], zoom: L.zoom, transform: L.transform,
      overflowX: L.docSW > L.vw + 1, overflowY: L.docSH > L.vh + 1,
      outside, btnsOutside, visibleTextOverflow: visibleTexts,
      effectiveFontPx: Object.fromEntries(Object.entries(fontInfo).map(([k, v]) => [k, v ? +(v.fontSize * scale).toFixed(2) : null])),
      buttonRects: { bet: L.betBtns[0], start: L.btnStart, rules: L.btnRules },
    };
    if (vp.name === '640x360') {
      await cdp.click('.bet-btn[data-bet="10"]');
      await cdp.click('#btnStart');
      await cdp.waitFor(`!__BD21.getUi().busy && __BD21.getState().playerHand.length===3`, { timeout: 15000 });
      await callScenario({ player: ['h10', 'd6', 'c5'], ai: ['s10', 'h6', 'd4'], phase: 'playerTurn', bet: 10, chips: 200, roundStartChips: 200 });
      await cdp.click('#btnStand');
      await waitSettled();
      const end640 = await info();
      await cdp.evaluate('__BD21.onNext()');
      await cdp.waitFor(`__BD21.getState().phase === 'betting'`);
      reports[vp.name].roundSmoke = { winner: end640.lastResult?.winner, chips: end640.chips, resultPanel: end640.resultPanel.slice(0, 80), nextPhase: (await info()).phase };
    }
    await cdp.screenshot(path.join(SHOTS, `04-responsive-${vp.name}.png`));
  }
  const desktopOk = desktopVps.every((vp) => {
    const x = reports[vp.name];
    return !x.overflowX && !x.overflowY && x.outside.length === 0 && x.btnsOutside.length === 0 && x.visibleTextOverflow.length === 0 &&
      Math.abs(x.stage.w - vp.w * (vp.name === '1366x768' ? 1280 / 1366 : 1)) < 1 && Math.abs(x.stage.x - vp.sx) <= 1 && Math.abs(x.stage.y - vp.sy) <= 1 &&
      Math.abs(x.stage.w - 640 * vp.scale) <= 1 && Math.abs(x.stage.h - 360 * vp.scale) <= 1;
  }) && reports['640x360'].roundSmoke?.winner === 'player' && reports['640x360'].roundSmoke?.chips === 212 && reports['640x360'].roundSmoke?.nextPhase === 'betting';

  // ---------- B. 移动竖屏 320×568 / 375×667（<=639px 单列流式布局）----------
  const portraitVps = [
    { w: 320, h: 568, name: '320x568' },
    { w: 375, h: 667, name: '375x667' },
  ];
  for (const vp of portraitVps) {
    await cdp.setViewport(vp.w, vp.h, { mobile: true });
    await sleep(200);
    await loadApp();
    await sleep(150);
    const initAudit = await mobileAudit();
    const mrep = { mode: 'portrait', viewport: [vp.w, vp.h], initial: initAudit, checks: {} };
    reports[vp.name] = mrep;

    const checkAudit = (label, a, { allowFit = false } = {}) => {
      const scrollStyleOk = a.bodyOverflowY === 'auto' || a.htmlOverflowY === 'auto';
      const scrollableY = allowFit ? scrollStyleOk : (a.docSH > a.vh + 1 && scrollStyleOk);
      mrep.checks[label] = {
        docSW: a.docSW, docSH: a.docSH, overflowX: a.docSW > a.vw + 1, scrollStyleOk, scrollableY,
        stage: a.stage, stageZoom: a.stageZoom, innerTransform: a.innerTransform,
        minFont: a.minFont, under11: a.under11, nonKeyUnder12: a.nonKeyUnder12,
        minButtonH: a.minButtonH, minPrimaryButtonH: a.minPrimaryButtonH,
        smallButtons: a.smallButtons, primarySmallButtons: a.primarySmallButtons, below44Primary: a.below44Primary,
        logToggle: a.logToggle, visibleButtonFontUnder12: a.visibleButtonFontUnder12,
        offenders: a.offenders, phase: a.phase, modal: a.modal,
      };
      return a.docSW <= a.vw + 1 && scrollableY &&
        a.offenders.length === 0 && a.under11.length === 0 && a.nonKeyUnder12.length === 0 && a.visibleButtonFontUnder12.length === 0 &&
        a.primarySmallButtons.length === 0 && a.below44Primary.length === 0 &&
        Math.abs(a.stage.x) <= 1 && Math.abs(a.stage.w - a.vw) <= 1 && !a.stageZoom && !a.innerTransform;
    };
    let ok = checkAudit('initial', initAudit, { allowFit: true });
    mrep.logToggleVisibleFirstScreen = initAudit.logToggle.length > 0 && await cdp.evaluate(`(() => { const r = document.getElementById('btnLogToggle').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })()`);

    // 开始一局（真实滚动点击），构造 3 张牌检查 64×96 卡面
    await clickScrolled('.opp-btn[data-opp="medium"]');
    await clickScrolled('.bet-btn[data-bet="10"]');
    await clickScrolled('#btnStart');
    await cdp.waitFor(`!__BD21.getUi().busy && __BD21.getState().playerHand.length===3`, { timeout: 15000 });
    await callScenario({ player: ['h10', 'd5', 'c3'], ai: ['s10', 'h5', 'dA'], deckTop: ['c4', 'd10'], phase: 'playerTurn', bet: 10, chips: 200, roundStartChips: 200 });
    await sleep(80);
    const cardAudit = await cdp.evaluate(`(() => {
      const cards = [...document.querySelectorAll('#playerHand .card')].map((el) => {
        const r = el.getBoundingClientRect(); const cs = getComputedStyle(el);
        return { id: el.dataset.card, w: +r.width.toFixed(1), h: +r.height.toFixed(1), left: +r.left.toFixed(1), right: +r.right.toFixed(1),
          bgSize: el.style.backgroundSize || cs.backgroundSize, pos: el.style.backgroundPosition || cs.backgroundPosition, ir: cs.imageRendering };
      });
      const ai = [...document.querySelectorAll('#aiHand .card')].map((el) => {
        const r = el.getBoundingClientRect(); const cs = getComputedStyle(el);
        return { id: el.dataset.card, cls: el.className, w: +r.width.toFixed(1), h: +r.height.toFixed(1), bgSize: cs.backgroundSize, pos: cs.backgroundPosition, ir: cs.imageRendering };
      });
      const wrap = document.querySelector('#playerHand').parentElement.getBoundingClientRect();
      return { cards, ai, wrap: { left: +wrap.left.toFixed(1), right: +wrap.right.toFixed(1), w: +wrap.width.toFixed(1), h: +wrap.height.toFixed(1) } };
    })()`);
    const expPos = { h10: '-148px -108px', d5: '-292px -4px', c3: '-148px -4px' };
    const cardsOk = cardAudit.cards.length === 3 && cardAudit.cards.every((c) => c.w === 64 && c.h === 96 && c.bgSize === '504px 208px' && c.pos === expPos[c.id] && c.ir.includes('pixelated') && c.left >= cardAudit.wrap.left - 1 && c.right <= cardAudit.wrap.right + 1);
    const aiOk = cardAudit.ai.length === 3 && cardAudit.ai[2].cls.includes('back') && cardAudit.ai[2].bgSize === '68px 100px' && cardAudit.ai[2].pos === '-2px -2px' && cardAudit.ai.every((c) => c.w === 64 && c.h === 96);
    const turnAudit = await mobileAudit();
    const turnOk = checkAudit('playerTurn', turnAudit);
    ok = ok && cardsOk && aiOk && turnOk;
    mrep.cards = cardAudit;
    mrep.checks.playerTurn.cardsOk = cardsOk;
    mrep.checks.playerTurn.aiOk = aiOk;
    await cdp.screenshot(path.join(SHOTS, `D1-${vp.name}-cards.png`));

    // 多张手牌换行不溢出（10 张小牌）
    await callScenario({ player: ['hA', 'dA', 'sA', 'cA', 'h2', 'd2', 's2', 'c2', 'h3', 'd3'], ai: ['s9', 'h7', 'c4'], deckTop: ['s5'], phase: 'playerTurn', bet: 10, chips: 200, roundStartChips: 200 });
    await sleep(80);
    const multi = await cdp.evaluate(`(() => {
      const cards = [...document.querySelectorAll('#playerHand .card')].map((el) => { const r = el.getBoundingClientRect(); return { id: el.dataset.card, x: +r.x.toFixed(1), y: +r.y.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1), right: +r.right.toFixed(1), bottom: +r.bottom.toFixed(1) }; });
      const wrap = document.querySelector('#playerHand').parentElement.getBoundingClientRect();
      const rows = [...new Set(cards.map((c) => Math.round(c.y)))];
      return { count: cards.length, cards, rows: rows.length, wrap: { x: +wrap.x.toFixed(1), y: +wrap.y.toFixed(1), w: +wrap.width.toFixed(1), h: +wrap.height.toFixed(1), right: +wrap.right.toFixed(1), bottom: +wrap.bottom.toFixed(1) } };
    })()`);
    const multiAudit = await mobileAudit();
    const multiCheckOk = checkAudit('multiHand10', multiAudit);
    const multiOk = multi.count === 10 && multi.rows >= 2 &&
      multi.cards.every((c) => c.w === 64 && c.h === 96 && c.x >= multi.wrap.x - 1 && c.right <= multi.wrap.right + 1 && c.y >= multi.wrap.y - 1 && c.bottom <= multi.wrap.bottom + 1) &&
      multiAudit.docSW <= multiAudit.vw + 1 && multiAudit.offenders.length === 0;
    ok = ok && multiOk && multiCheckOk;
    mrep.multi = { count: multi.count, rows: multi.rows, wrap: multi.wrap, cardsOk: multiOk };
    await cdp.screenshot(path.join(SHOTS, `D1-${vp.name}-multi10.png`));

    // 爆牌选弃（ART-08 仅转嫁+认输同行；非法牌实色遮罩）+ 转嫁结算
    await callScenario({ player: ['h10', 'd8', 'c2', 's5'], ai: ['s10', 'h8', 'c6'], deckTop: ['s9'], phase: 'playerBust', bet: 10, chips: 200, roundStartChips: 200 });
    await sleep(80);
    const bustAudit = await mobileAudit();
    const bustData = await cdp.evaluate(`(() => {
      const cards = [...document.querySelectorAll('#playerHand .card')].map((el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return { id: el.dataset.card, cls: el.className, w: +r.width.toFixed(1), h: +r.height.toFixed(1), tag: (el.querySelector('.card-tag') || {}).textContent || '', opacity: cs.opacity, filter: cs.filter, tabindex: el.getAttribute('tabindex') }; });
      const tag = document.querySelector('#playerHand .card-tag'); let tagRect = null, zone = null;
      if (tag) { const tr = tag.getBoundingClientRect(); const zr = document.getElementById('playerZone').getBoundingClientRect(); tagRect = { x: +tr.x.toFixed(1), y: +tr.y.toFixed(1), w: +tr.width.toFixed(1), h: +tr.height.toFixed(1), top: +tr.top.toFixed(1), bottom: +tr.bottom.toFixed(1) }; zone = { top: +zr.top.toFixed(1), bottom: +zr.bottom.toFixed(1) }; }
      const play = {};
      for (const id of ['btnHit', 'btnStand', 'btnPeek', 'btnTransfer', 'btnConcede']) {
        const el = document.getElementById(id); const r = el.getBoundingClientRect(); const cs = getComputedStyle(el);
        play[id] = { hidden: el.classList.contains('hidden'), w: +r.width.toFixed(1), h: +r.height.toFixed(1), x: +r.x.toFixed(1), y: +r.y.toFixed(1), right: +r.right.toFixed(1), bottom: +r.bottom.toFixed(1), display: cs.display };
      }
      const visiblePlay = Object.entries(play).filter(([, v]) => !v.hidden && v.w > 0 && v.h > 0 && v.display !== 'none').map(([k]) => k);
      return { cards, tagRect, zone, play, visiblePlay, vw: innerWidth, vh: innerHeight };
    })()`);
    const bestCard = bustData.cards.find((c) => c.id === 's5');
    const illegalCard = bustData.cards.find((c) => c.id === 'c2');
    const bustCardsOk = bustData.cards.length === 4 && bustData.cards.every((c) => c.w === 64 && c.h === 96) &&
      bustData.cards.filter((c) => /(^|\s)legal(\s|$)/.test(c.cls)).length === 3 && bustData.cards.filter((c) => /(^|\s)illegal(\s|$)/.test(c.cls)).length === 1 &&
      bestCard && bestCard.cls.includes('best') && bestCard.tag === '最优' && bestCard.tabindex === '0' &&
      illegalCard && illegalCard.opacity === '1' && illegalCard.filter === 'none' && !illegalCard.tabindex &&
      bustData.tagRect && bustData.tagRect.top >= bustData.zone.top - 2 && bustData.tagRect.bottom <= bustData.zone.bottom + 2;
    const t = bustData.play.btnTransfer, c = bustData.play.btnConcede;
    const bustPlayOk = JSON.stringify(bustData.visiblePlay) === JSON.stringify(['btnTransfer', 'btnConcede']) &&
      bustData.play.btnHit.hidden && bustData.play.btnStand.hidden && bustData.play.btnPeek.hidden &&
      t.h >= 44 && c.h >= 44 && Math.abs(t.y - c.y) <= 2 && t.bottom <= bustData.vh + 1 && c.bottom <= bustData.vh + 1 && t.y >= -1 && c.y >= -1;
    await clickScrolled('#playerHand .card[data-card="c2"]');
    await sleep(150);
    const afterIllegalM = await info();
    const illegalOk = afterIllegalM.phase === 'playerBust' && afterIllegalM.chips === 200 && afterIllegalM.transfers === 0;
    await clickScrolled('#playerHand .card[data-card="s5"]');
    await waitSettled();
    const endM = await info();
    const resultAudit = await mobileAudit();
    const resultBox = await cdp.evaluate(`(() => { const p = document.getElementById('resultPanel'); const r = p.getBoundingClientRect(); return { x: +r.x.toFixed(1), y: +r.y.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1), vw: innerWidth, vh: innerHeight, text: p.innerText.slice(0, 120) }; })()`);
    const resultVisible = !(await cdp.evaluate(`document.getElementById('resultPanel').classList.contains('hidden')`));
    const resultFits = resultBox.x >= -1 && resultBox.x + resultBox.w <= resultBox.vw + 1 && resultBox.y >= -1 && resultBox.y + resultBox.h <= resultBox.vh + 1;
    const bustOk = bustCardsOk && bustPlayOk && illegalOk && endM.lastResult?.winner === 'player' && endM.chips === 204 && endM.lastResult.transferDelta === -6 &&
      resultVisible && resultFits && resultAudit.docSW <= resultAudit.vw + 1 && resultAudit.nonKeyUnder12.length === 0 && resultAudit.primarySmallButtons.length === 0;
    const bustCheckOk = checkAudit('bustSelect', bustAudit);
    const resultCheckOk = checkAudit('resultPanel', resultAudit);
    ok = ok && bustOk && bustCheckOk && resultCheckOk;
    mrep.bust = { cardsOk: bustCardsOk, playOk: bustPlayOk, visiblePlay: bustData.visiblePlay, play: bustData.play, tagRect: bustData.tagRect, zone: bustData.zone, illegalOk, winner: endM.lastResult?.winner, chips: endM.chips, resultBox, resultFits };
    await cdp.screenshot(path.join(SHOTS, `D1-${vp.name}-bust-result.png`));

    await clickScrolled('#btnNextPanel');
    await cdp.waitFor(`__BD21.getState().phase === 'betting'`, { timeout: 5000 });
    const bettingAgain = await info();
    ok = ok && bettingAgain.phase === 'betting' && bettingAgain.chips === 204;

    // 偷看 + 老K行为变化完整局
    await clickScrolled('.opp-btn[data-opp="medium"]');
    await clickScrolled('.bet-btn[data-bet="10"]');
    await clickScrolled('#btnStart');
    await cdp.waitFor(`!__BD21.getUi().busy && __BD21.getState().playerHand.length===3`, { timeout: 15000 });
    await callScenario({ player: ['c10', 'd6', 'h2'], ai: ['s10', 'h5', 'dA'], deckTop: ['c4', 'd10'], phase: 'playerTurn', bet: 10, chips: 204, roundStartChips: 204 });
    await clickScrolled('#btnPeek');
    await cdp.waitFor(`!__BD21.getUi().busy && __BD21.getState().peekUsed === true`, { timeout: 8000 });
    const peekM = await info();
    const peekUiM = await cdp.evaluate(`JSON.stringify({ backs: document.querySelectorAll('#aiHand .card.back').length, peekDis: document.getElementById('btnPeek').disabled, cost: document.querySelector('#btnPeek .cost').textContent, chipsTop: document.getElementById('topChips').textContent })`);
    await clickScrolled('#btnStand');
    await cdp.waitFor(`!__BD21.getUi().busy && (__BD21.getState().phase === 'roundOver' || __BD21.getState().phase === 'playerForcedBust')`, { timeout: 25000 });
    let stM = await info();
    if (stM.phase === 'playerForcedBust') { await clickScrolled('#btnConcede'); }
    await waitSettled();
    const peekEndM = await info();
    const peekAudit = await mobileAudit();
    const pu = JSON.parse(peekUiM);
    const peekOk = peekM.chips === 202 && peekM.peekUsed === true && peekM.revealAI === true && pu.backs === 0 && pu.peekDis === true && pu.cost === '已用' && pu.chipsTop === '202' &&
      peekEndM.lastResult?.winner === 'player' && peekEndM.chips === 212 && peekEndM.logTexts.some((t) => t.includes('偷看暗牌')) &&
      peekAudit.docSW <= peekAudit.vw + 1 && peekAudit.nonKeyUnder12.length === 0;
    const peekCheckOk = checkAudit('afterPeek', peekAudit);
    ok = ok && peekOk && peekCheckOk;
    mrep.peek = { chipsAfterPeek: peekM.chips, peekUi: pu, end: { winner: peekEndM.lastResult?.winner, chips: peekEndM.chips }, peekOk };
    await cdp.screenshot(path.join(SHOTS, `D1-${vp.name}-peek.png`));
    await clickScrolled('#btnNextPanel');
    await cdp.waitFor(`__BD21.getState().phase === 'betting'`, { timeout: 5000 });

    // 规则弹窗（可读/可滚动/可关闭）
    await clickScrolled('#btnRules');
    await cdp.waitFor(`!document.getElementById('modalRoot').classList.contains('hidden')`, { timeout: 3000 });
    const rulesM = await cdp.evaluate(`(() => {
      const p = document.querySelector('.modal-panel').getBoundingClientRect();
      const body = document.getElementById('rulesBody');
      const close = document.getElementById('btnRulesClose');
      const cr = close.getBoundingClientRect();
      const cs = getComputedStyle(body);
      const details = body.querySelector('details.rules-details');
      return { modal: __BD21.getUi().modal, panel: { x: +p.x.toFixed(1), y: +p.y.toFixed(1), w: +p.width.toFixed(1), h: +p.height.toFixed(1) }, vw: innerWidth, vh: innerHeight,
        font: parseFloat(cs.fontSize), lineHeight: parseFloat(cs.lineHeight), scrollH: body.scrollHeight, clientH: body.clientHeight,
        scrollable: body.scrollHeight > body.clientHeight, overflowY: cs.overflowY, closeH: +cr.height.toFixed(1), closeFs: parseFloat(getComputedStyle(close).fontSize),
        detailsExists: !!details, detailsOpenByDefault: details ? details.open : null, summary: details && details.querySelector('summary') ? details.querySelector('summary').textContent : '',
        textSample: body.innerText.slice(0, 80) };
    })()`);
    const rulesAudit = await mobileAudit();
    const rulesCheckOk = checkAudit('rules', rulesAudit);
    const rulesFits = rulesM.panel.x >= -1 && rulesM.panel.y >= -1 && rulesM.panel.x + rulesM.panel.w <= rulesM.vw + 1 && rulesM.panel.y + rulesM.panel.h <= rulesM.vh + 1;
    const rulesOk = rulesM.modal === 'rules' && rulesFits && rulesM.font >= 12 && rulesM.scrollable && rulesM.overflowY === 'auto' && rulesM.closeH >= 43.5 && rulesM.closeFs >= 12 &&
      rulesM.detailsExists && rulesM.detailsOpenByDefault === false && /三档对手详细阈值/.test(rulesM.summary) && rulesCheckOk;
    ok = ok && rulesOk;
    mrep.rules = { ...rulesM, fits: rulesFits, rulesOk };
    await cdp.screenshot(path.join(SHOTS, `D1-${vp.name}-rules.png`));
    await cdp.pressKey('Escape');
    await cdp.waitFor(`document.getElementById('modalRoot').classList.contains('hidden')`, { timeout: 3000 });
    await clickScrolled('#btnRules');
    await cdp.waitFor(`!document.getElementById('modalRoot').classList.contains('hidden')`, { timeout: 3000 });
    await cdp.realClick('#btnRulesOk');
    await cdp.waitFor(`document.getElementById('modalRoot').classList.contains('hidden')`, { timeout: 3000 });
    const closedByOk = await cdp.evaluate(`document.getElementById('modalRoot').classList.contains('hidden') && __BD21.getUi().modal === null`);
    ok = ok && closedByOk;

    // 破产弹窗
    await cdp.evaluate(`(() => { const s = __BD21.getState(); s.chips = 5; s.phase = 'betting'; s.bet = 0; __BD21.renderAll(); })()`);
    await cdp.waitFor(`__BD21.getUi().modal === 'bankrupt'`, { timeout: 3000 });
    const bankM = await cdp.evaluate(`(() => { const p = document.querySelector('.modal-panel').getBoundingClientRect(); const btn = document.getElementById('btnResetBankrupt'); const br = btn.getBoundingClientRect(); const text = document.querySelector('.bankrupt-text'); const stats = document.querySelector('.bankrupt-stats'); return { panel: { x: +p.x.toFixed(1), y: +p.y.toFixed(1), w: +p.width.toFixed(1), h: +p.height.toFixed(1) }, vw: innerWidth, vh: innerHeight, btnH: +br.height.toFixed(1), btnFs: parseFloat(getComputedStyle(btn).fontSize), textFs: parseFloat(getComputedStyle(text).fontSize), statsFs: parseFloat(getComputedStyle(stats).fontSize), text: document.getElementById('modalRoot').innerText.slice(0, 100) }; })()`);
    const bankAudit = await mobileAudit();
    const bankAuditOk = checkAudit('bankrupt', bankAudit);
    const bankFits = bankM.panel.x >= -1 && bankM.panel.y >= -1 && bankM.panel.x + bankM.panel.w <= bankM.vw + 1 && bankM.panel.y + bankM.panel.h <= bankM.vh + 1;
    const bankOk = bankFits && bankM.btnH >= 44 && bankM.textFs >= 12 && bankM.statsFs >= 12 && bankM.btnFs >= 12 && bankAuditOk;
    await cdp.screenshot(path.join(SHOTS, `D1-${vp.name}-bankrupt.png`));
    await cdp.realClick('#btnResetBankrupt');
    await cdp.waitFor(`__BD21.getState().phase === 'betting' && __BD21.getUi().modal === null && __BD21.getState().chips === 200`, { timeout: 3000 });
    const resetM = await info();
    ok = ok && bankOk && resetM.chips === 200 && resetM.phase === 'betting';
    mrep.bankrupt = { ...bankM, fits: bankFits, bankOk, reset: { chips: resetM.chips, phase: resetM.phase } };
    mrep.ok = ok;
    await cdp.screenshot(path.join(SHOTS, `04-responsive-${vp.name}-final.png`));
  }
  const portraitOk = portraitVps.every((vp) => reports[vp.name].ok);

  // ---------- C. 移动横屏 568×320（ART-05 首屏紧凑布局）----------
  let landscapeResult = false;
  {
    const vp = { w: 568, h: 320, name: '568x320' };
    await cdp.setViewport(vp.w, vp.h, { mobile: true });
    await sleep(200);
    await loadApp();
    await sleep(150);
    const lrep = { mode: 'landscape', viewport: [vp.w, vp.h], checks: {} };
    reports[vp.name] = lrep;
    const fitsVp = (r, vw = vp.w, vh = vp.h) => r && r.w > 0 && r.h > 0 && r.x >= -1 && r.y >= -1 && r.right <= vw + 1 && r.bottom <= vh + 1;
    const initAudit = await mobileAudit();
    const initRects = await cdp.evaluate(`(() => { const rr = (sel) => { const el = document.querySelector(sel); if (!el) return null; const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return { x: +r.x.toFixed(1), y: +r.y.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1), right: +r.right.toFixed(1), bottom: +r.bottom.toFixed(1), display: cs.display }; }; return { scrollY: window.scrollY, docSW: document.documentElement.scrollWidth, docSH: document.documentElement.scrollHeight, stage: rr('#stage'), actionbar: rr('.actionbar'), bet10: rr('.bet-btn[data-bet="10"]'), bet20: rr('.bet-btn[data-bet="20"]'), bet50: rr('.bet-btn[data-bet="50"]'), btnStart: rr('#btnStart'), btnSound: rr('#btnSound'), btnRules: rr('#btnRules'), playerZone: rr('#playerZone'), sidebar: rr('.sidebar'), logToggle: rr('#btnLogToggle') }; })()`);
    const initOk = initAudit.docSW <= vp.w + 1 && initAudit.offenders.length === 0 && Math.abs(initAudit.stage.w - vp.w) <= 1 && !initAudit.stageZoom && !initAudit.innerTransform &&
      fitsVp(initRects.bet10) && fitsVp(initRects.bet20) && fitsVp(initRects.bet50) && fitsVp(initRects.btnStart) && fitsVp(initRects.actionbar) && fitsVp(initRects.btnSound) && fitsVp(initRects.btnRules) &&
      initRects.scrollY === 0 && initRects.docSH <= vp.h + 1;
    lrep.initial = { audit: initAudit, rects: initRects, ok: initOk };
    await cdp.screenshot(path.join(SHOTS, '04-responsive-568x320.png'));

    // 首屏直接点击下注 10 / 开始（无需滚动）
    await cdp.realClick('.bet-btn[data-bet="10"]');
    await cdp.realClick('#btnStart');
    await cdp.waitFor(`!__BD21.getUi().busy && __BD21.getState().playerHand.length===3`, { timeout: 15000 });
    const playRects = await cdp.evaluate(`(() => { const rr = (id) => { const el = document.getElementById(id); const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return { x: +r.x.toFixed(1), y: +r.y.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1), right: +r.right.toFixed(1), bottom: +r.bottom.toFixed(1), display: cs.display, hidden: el.classList.contains('hidden') }; }; const ab = document.querySelector('.actionbar').getBoundingClientRect(); return { scrollY: window.scrollY, docSW: document.documentElement.scrollWidth, docSH: document.documentElement.scrollHeight, hit: rr('btnHit'), stand: rr('btnStand'), peek: rr('btnPeek'), actionbar: { x: +ab.x.toFixed(1), y: +ab.y.toFixed(1), w: +ab.width.toFixed(1), h: +ab.height.toFixed(1), right: +ab.right.toFixed(1), bottom: +ab.bottom.toFixed(1) } }; })()`);
    const playOk = playRects.scrollY === 0 && playRects.docSW <= vp.w + 1 &&
      fitsVp(playRects.hit) && fitsVp(playRects.stand) && fitsVp(playRects.peek) && fitsVp(playRects.actionbar, vp.w, vp.h);
    await cdp.screenshot(path.join(SHOTS, 'D1-568x320-cards.png'));

    // 3 张牌卡面/暗牌 + 10 张手牌换行
    await callScenario({ player: ['h10', 'd5', 'c3'], ai: ['s10', 'h5', 'dA'], deckTop: ['c4', 'd10'], phase: 'playerTurn', bet: 10, chips: 200, roundStartChips: 200 });
    await sleep(80);
    const cardAudit = await cdp.evaluate(`(() => {
      const cards = [...document.querySelectorAll('#playerHand .card')].map((el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return { id: el.dataset.card, w: +r.width.toFixed(1), h: +r.height.toFixed(1), bgSize: el.style.backgroundSize || cs.backgroundSize, pos: el.style.backgroundPosition || cs.backgroundPosition, ir: cs.imageRendering }; });
      const ai = [...document.querySelectorAll('#aiHand .card')].map((el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return { id: el.dataset.card, cls: el.className, w: +r.width.toFixed(1), h: +r.height.toFixed(1), bgSize: cs.backgroundSize, pos: cs.backgroundPosition }; });
      const wrap = document.querySelector('#playerHand').parentElement.getBoundingClientRect();
      return { cards, ai, wrap: { left: +wrap.left.toFixed(1), right: +wrap.right.toFixed(1) } };
    })()`);
    const expPos = { h10: '-148px -108px', d5: '-292px -4px', c3: '-148px -4px' };
    const cardsOk = cardAudit.cards.length === 3 && cardAudit.cards.every((c) => c.w === 64 && c.h === 96 && c.bgSize === '504px 208px' && c.pos === expPos[c.id] && c.ir.includes('pixelated')) &&
      cardAudit.ai.length === 3 && cardAudit.ai[2].cls.includes('back') && cardAudit.ai[2].w === 64 && cardAudit.ai[2].h === 96 && cardAudit.ai[2].bgSize === '68px 100px' && cardAudit.ai[2].pos === '-2px -2px';
    await callScenario({ player: ['hA', 'dA', 'sA', 'cA', 'h2', 'd2', 's2', 'c2', 'h3', 'd3'], ai: ['s9', 'h7', 'c4'], deckTop: ['s5'], phase: 'playerTurn', bet: 10, chips: 200, roundStartChips: 200 });
    await sleep(80);
    const multi = await cdp.evaluate(`(() => {
      const cards = [...document.querySelectorAll('#playerHand .card')].map((el) => { const r = el.getBoundingClientRect(); return { x: +r.x.toFixed(1), y: +r.y.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1), right: +r.right.toFixed(1), bottom: +r.bottom.toFixed(1) }; });
      const wrap = document.querySelector('#playerHand').parentElement.getBoundingClientRect();
      const rows = [...new Set(cards.map((c) => Math.round(c.y)))];
      return { count: cards.length, rows: rows.length, cards, wrap: { x: +wrap.x.toFixed(1), y: +wrap.y.toFixed(1), w: +wrap.width.toFixed(1), h: +wrap.height.toFixed(1), right: +wrap.right.toFixed(1), bottom: +wrap.bottom.toFixed(1) }, docSW: document.documentElement.scrollWidth };
    })()`);
    const multiOk = multi.count === 10 && multi.rows >= 2 && multi.docSW <= vp.w + 1 &&
      multi.cards.every((c) => c.w === 64 && c.h === 96 && c.x >= multi.wrap.x - 1 && c.right <= multi.wrap.right + 1 && c.y >= multi.wrap.y - 1 && c.bottom <= multi.wrap.bottom + 1);
    lrep.cards = { cardsOk, multi: { count: multi.count, rows: multi.rows, wrap: multi.wrap, ok: multiOk } };

    // 爆牌选弃（仅转嫁+认输）、转嫁结算、结果面板适配
    await callScenario({ player: ['h10', 'd8', 'c2', 's5'], ai: ['s10', 'h8', 'c6'], deckTop: ['s9'], phase: 'playerBust', bet: 10, chips: 200, roundStartChips: 200 });
    await sleep(80);
    const bustData = await cdp.evaluate(`(() => {
      const cards = [...document.querySelectorAll('#playerHand .card')].map((el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return { id: el.dataset.card, cls: el.className, w: +r.width.toFixed(1), h: +r.height.toFixed(1), tag: (el.querySelector('.card-tag') || {}).textContent || '', opacity: cs.opacity, filter: cs.filter }; });
      const play = {};
      for (const id of ['btnHit', 'btnStand', 'btnPeek', 'btnTransfer', 'btnConcede']) { const el = document.getElementById(id); const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); play[id] = { hidden: el.classList.contains('hidden'), w: +r.width.toFixed(1), h: +r.height.toFixed(1), x: +r.x.toFixed(1), y: +r.y.toFixed(1), right: +r.right.toFixed(1), bottom: +r.bottom.toFixed(1), display: cs.display }; }
      const visiblePlay = Object.entries(play).filter(([, v]) => !v.hidden && v.w > 0 && v.h > 0 && v.display !== 'none').map(([k]) => k);
      return { cards, play, visiblePlay, docSW: document.documentElement.scrollWidth };
    })()`);
    const bustCardsOk = bustData.cards.length === 4 && bustData.cards.every((c) => c.w === 64 && c.h === 96) &&
      bustData.cards.filter((c) => /(^|\s)legal(\s|$)/.test(c.cls)).length === 3 && bustData.cards.filter((c) => /(^|\s)illegal(\s|$)/.test(c.cls)).length === 1 &&
      bustData.cards.find((c) => c.id === 's5').tag === '最优' && bustData.cards.find((c) => c.id === 'c2').opacity === '1';
    const bustPlayOk = JSON.stringify(bustData.visiblePlay) === JSON.stringify(['btnTransfer', 'btnConcede']) &&
      bustData.play.btnHit.hidden && bustData.play.btnStand.hidden && bustData.play.btnPeek.hidden &&
      bustData.play.btnTransfer.h >= 44 && bustData.play.btnConcede.h >= 44 &&
      bustData.play.btnTransfer.y >= -1 && bustData.play.btnConcede.bottom <= vp.h + 1 && bustData.docSW <= vp.w + 1;
    await cdp.click('#playerHand .card[data-card="c2"]');
    await sleep(120);
    const afterIllegalL = await info();
    const illegalOk = afterIllegalL.phase === 'playerBust' && afterIllegalL.chips === 200 && afterIllegalL.transfers === 0;
    await cdp.click('#playerHand .card[data-card="s5"]');
    await waitSettled();
    const endL = await info();
    const resultBoxL = await cdp.evaluate(`(() => { const p = document.getElementById('resultPanel'); const r = p.getBoundingClientRect(); return { x: +r.x.toFixed(1), y: +r.y.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1), vw: innerWidth, vh: innerHeight }; })()`);
    const resultFitsL = resultBoxL.x >= -1 && resultBoxL.y >= -1 && resultBoxL.x + resultBoxL.w <= resultBoxL.vw + 1 && resultBoxL.y + resultBoxL.h <= resultBoxL.vh + 1;
    const bustOk = bustCardsOk && bustPlayOk && illegalOk && endL.lastResult?.winner === 'player' && endL.chips === 204 && resultFitsL;
    await cdp.screenshot(path.join(SHOTS, 'D1-568x320-bust-result.png'));
    await cdp.realClick('#btnNextPanel');
    await cdp.waitFor(`__BD21.getState().phase === 'betting'`, { timeout: 5000 });

    // 规则弹窗横屏适配
    await cdp.realClick('#btnRules');
    await cdp.waitFor(`!document.getElementById('modalRoot').classList.contains('hidden')`, { timeout: 3000 });
    const rulesL = await cdp.evaluate(`(() => { const p = document.querySelector('.modal-panel').getBoundingClientRect(); const b = document.getElementById('rulesBody'); const cs = getComputedStyle(b); const d = b.querySelector('details.rules-details'); return { fits: p.x >= -1 && p.y >= -1 && p.x + p.width <= innerWidth + 1 && p.y + p.height <= innerHeight + 1, w: +p.width.toFixed(1), h: +p.height.toFixed(1), vw: innerWidth, vh: innerHeight, font: parseFloat(cs.fontSize), scrollable: b.scrollHeight > b.clientHeight, details: !!d, docSW: document.documentElement.scrollWidth }; })()`);
    await cdp.pressKey('Escape');
    await cdp.waitFor(`document.getElementById('modalRoot').classList.contains('hidden')`, { timeout: 3000 });
    const rulesOkL = rulesL.fits && rulesL.font >= 12 && rulesL.scrollable && rulesL.details && rulesL.docSW <= vp.w + 1;
    lrep.bust = { cardsOk: bustCardsOk, playOk: bustPlayOk, visiblePlay: bustData.visiblePlay, play: bustData.play, illegalOk, winner: endL.lastResult?.winner, chips: endL.chips, resultBox: resultBoxL, resultFits: resultFitsL };
    lrep.rules = { ...rulesL, rulesOk: rulesOkL };
    const landscapeOk = initOk && playOk && cardsOk && multiOk && bustOk && rulesOkL;
    lrep.ok = landscapeOk;
    await cdp.screenshot(path.join(SHOTS, '04-responsive-568x320-final.png'));
    landscapeResult = landscapeOk;
  }
  const landscapeOk = landscapeResult;
  const mobileOk = portraitOk && landscapeOk;
  const ok = desktopOk && mobileOk;
  fs.writeFileSync(path.join(ROOT, 'tests/ui/responsive-report.json'), JSON.stringify({ reports }, null, 2));
  record('TC-51/T14', '响应式：桌面 1280/1366/1920/640 无回归；移动 320×568/375×667 流式布局（字号/按钮/64×96/多牌/偷看/转嫁/弹窗/破产）+568×320 横屏首屏可操作', ok,
    JSON.stringify({ desktop: Object.fromEntries(desktopVps.map((vp) => [vp.name, { stage: reports[vp.name].stage, overflow: [reports[vp.name].overflowX, reports[vp.name].overflowY], outside: reports[vp.name].outside, smoke: reports[vp.name].roundSmoke }])), mobile: Object.fromEntries(['320x568', '375x667', '568x320'].map((k) => [k, reports[k]])) }).slice(0, 6000));
} catch (e) {
  record('TC-51/T14', '响应式与移动流式布局', false, e.stack || e.message);
}

// ============================================================================
// T15 运行时纯像素/视觉/卡牌裁切/中文/素材渲染尺寸审计
// ============================================================================
try {
  await cdp.setViewport(1280, 720, { mobile: false });
  await loadApp();
  const initialLogo = await cdp.evaluate(`(() => { const el=document.getElementById('logoImg'); const r=el.getBoundingClientRect(); return {nw:el.naturalWidth,nh:el.naturalHeight,w:r.width,h:r.height,ratio:+(r.width/r.height).toFixed(4),ir:getComputedStyle(el).imageRendering}; })()`);
  const initialScroll = await cdp.evaluate(`JSON.stringify({ stats: {sw:document.querySelector('.stats').scrollWidth,cw:document.querySelector('.stats').clientWidth}, hint: {sw:document.getElementById('hintRow').scrollWidth,cw:document.getElementById('hintRow').clientWidth}, topbar: {sw:document.querySelector('.topbar').scrollWidth,cw:document.querySelector('.topbar').clientWidth} })`);
  await startRoundUI('medium', 20);
  await callScenario({ player: ['h10', 'd5', 'c3'], ai: ['s10', 'h5', 'dA'], phase: 'playerTurn', bet: 20, chips: 200, roundStartChips: 200 });
  const audit = await cdp.evaluate(`(async () => {
    const __INITIAL_SCROLL__ = ${initialScroll};
    const cardPaths = ['assets/cards/deck-h.png','assets/cards/deck-d.png','assets/cards/deck-s.png','assets/cards/deck-c.png','assets/cards/card-back.png','assets/sprites/player-cat.png','assets/sprites/dealer-fox.png','assets/sprites/opp-easy.png','assets/sprites/opp-medium.png','assets/sprites/opp-hard.png','assets/sprites/chips.png','assets/sprites/token.png','assets/ui/icons.png','assets/fx/peek.png','assets/fx/transfer.png','assets/fx/bust.png','assets/fx/win.png','assets/bg/table.png','assets/bg/logo.png'];
    const loaded = await Promise.all(cardPaths.map((src) => new Promise((res) => { const i = new Image(); i.onload = () => res([src, i.naturalWidth, i.naturalHeight]); i.onerror = () => res([src, 0, 0]); i.src = src; })));
    const cs = (sel, prop) => { const el=document.querySelector(sel); return el ? getComputedStyle(el)[prop] : null; };
    const cardInfo = [...document.querySelectorAll('#playerHand .card')].map((el) => ({
      id: el.dataset.card, cls: el.className,
      bg: el.style.backgroundImage, pos: el.style.backgroundPosition, size: el.style.backgroundSize,
      ir: getComputedStyle(el).imageRendering,
      rect: (() => { const r=el.getBoundingClientRect(); return {x:+r.x.toFixed(1),y:+r.y.toFixed(1),w:+r.width.toFixed(1),h:+r.height.toFixed(1)}; })(),
    }));
    const aiInfo = [...document.querySelectorAll('#aiHand .card')].map((el) => ({
      id: el.dataset.card, cls: el.className, bg: getComputedStyle(el).backgroundImage, pos: getComputedStyle(el).backgroundPosition,
      ir: getComputedStyle(el).imageRendering,
      rect: (() => { const r=el.getBoundingClientRect(); return {x:+r.x.toFixed(1),y:+r.y.toFixed(1),w:+r.width.toFixed(1),h:+r.height.toFixed(1)}; })(),
    }));
    const logo = (() => { const el=document.getElementById('logoImg'); const r=el.getBoundingClientRect(); return {nw:el.naturalWidth,nh:el.naturalHeight,w:r.width,h:r.height,ratio:+(r.width/r.height).toFixed(4),ir:getComputedStyle(el).imageRendering}; })();
    const avatar = (() => { const el=document.querySelector('#playerAvatarFrame img'); const r=el.getBoundingClientRect(); return {nw:el.naturalWidth,nh:el.naturalHeight,w:r.width,h:r.height,ir:getComputedStyle(el).imageRendering}; })();
    const oppAv = (() => { const el=document.querySelector('#oppAvatarFrame img'); const r=el.getBoundingClientRect(); return {nw:el.naturalWidth,nh:el.naturalHeight,w:r.width,h:r.height,src:el.getAttribute('src'),ir:getComputedStyle(el).imageRendering}; })();
    const styles = {
      stageBg: cs('#stage-inner','backgroundImage'), stageBgSize: cs('#stage-inner','backgroundSize'),
      bgCanvasDisplay: cs('#bgCanvas','display'),
      cardBackBg: cs('#aiHand .card.back','backgroundImage'),
      chipBg: cs('.chip-sprite','backgroundImage'), chipIr: cs('.chip-sprite','imageRendering'),
      tokenBg: cs('.token-icon','backgroundImage'), tokenIr: cs('.token-icon','imageRendering'),
      iconBg: cs('.ui-icon','backgroundImage'), iconIr: cs('.ui-icon','imageRendering'),
      peekBg: (() => { const d=document.createElement('i'); d.className='peek-ico'; document.body.appendChild(d); const v=getComputedStyle(d).backgroundImage; d.remove(); return v; })(),
      peekIr: (() => { const d=document.createElement('i'); d.className='peek-ico'; document.body.appendChild(d); const v=getComputedStyle(d).imageRendering; d.remove(); return v; })(),
      fxCanvasIr: cs('#fxCanvas','imageRendering'), fxSmoothing: (() => { const ctx=document.getElementById('fxCanvas').getContext('2d'); return ctx.imageSmoothingEnabled; })(),
      crtBg: cs('.crt','backgroundImage'), crtPe: cs('.crt','pointerEvents'),
      flashPe: cs('.flash','pointerEvents'),
      logoBg: cs('#logoMini','backgroundImage').slice(0,40),
    };
    const text = document.body.innerText;
    const emoji = text.replace(/[♥♦♠♣]/g,'').match(/\\p{Extended_Pictographic}/gu) || [];
    const replacement = (text.match(/\\uFFFD/g) || []).length;
    // 初始/对局中关键区域重叠检查（逻辑坐标）
    const stage = document.getElementById('stage').getBoundingClientRect();
    const scale = stage.width / 640;
    const zones = ['.topbar','.opp-zone','.table-zone','.player-zone','.sidebar','.actionbar'].map((sel)=>{ const r=document.querySelector(sel).getBoundingClientRect(); return {sel,x:+((r.x-stage.x)/scale).toFixed(1),y:+((r.y-stage.y)/scale).toFixed(1),w:+(r.width/scale).toFixed(1),h:+(r.height/scale).toFixed(1)}; });
    const rr = (sel) => { const el=document.querySelector(sel); if(!el) return null; const r=el.getBoundingClientRect(); return {x:+((r.x-stage.x)/scale).toFixed(1),y:+((r.y-stage.y)/scale).toFixed(1),w:+(r.width/scale).toFixed(1),h:+(r.height/scale).toFixed(1)}; };
    const keyRects = { logo: rr('#betLogo img'), betLogo: rr('#betLogo'), pot: rr('#potRow'), hint: rr('#hintRow'), tableCenter: rr('.table-center'), deck: rr('#deckPile'), discard: rr('#discardPile'), oppAvatar: rr('#oppAvatarFrame'), playerAvatar: rr('#playerAvatarFrame'), playerHand: rr('#playerHand'), aiHand: rr('#aiHand'), bubble: rr('#bubble'), oppSelect: rr('#oppSelect') };
    const scrollMetrics = __INITIAL_SCROLL__;
    const chinese = { title: document.title, sample: document.querySelector('.title').textContent, sample2: document.getElementById('hintRow').textContent, replacement, hasChinese: /[\\u4e00-\\u9fff]/.test(text) };
    return { loaded, cardInfo, aiInfo, logo, avatar, oppAv, styles, emoji, chinese, zones, keyRects, scrollMetrics, scale };
  })()`);
  const loadedFail = audit.loaded.filter(([, w, h]) => w === 0 || h === 0);
  const expectedPos = { h10: '-74px -54px', d5: '-146px -2px', c3: '-74px -2px' };
  const cardsOk = audit.cardInfo.length === 3 && audit.cardInfo.every((c) => c.id && expectedPos[c.id] && c.pos === expectedPos[c.id] && c.ir.includes('pixelated') && c.rect.w === 64 && c.rect.h === 96 && c.bg.includes('deck-'));
  const aiOk = audit.aiInfo.length === 3 && audit.aiInfo[0].cls.includes('back') === false && audit.aiInfo[1].cls.includes('back') === false && audit.aiInfo[2].cls.includes('back') === true && audit.aiInfo[2].pos === '-1px -1px' && audit.aiInfo[2].ir.includes('pixelated') && audit.aiInfo.every((c) => c.rect.w === 64 && c.rect.h === 96);
  const stylesOk = audit.styles.stageBg.includes('table.png') && audit.styles.stageBgSize === '640px 360px' && audit.styles.bgCanvasDisplay === 'none' &&
    audit.styles.cardBackBg.includes('card-back.png') && audit.styles.chipBg.includes('chips.png') && audit.styles.tokenBg.includes('token.png') &&
    audit.styles.iconBg.includes('icons.png') && audit.styles.peekBg.includes('peek.png') &&
    [audit.styles.chipIr, audit.styles.tokenIr, audit.styles.iconIr, audit.styles.peekIr, audit.styles.fxCanvasIr].every((x) => x && x.includes('pixelated')) &&
    audit.styles.crtPe === 'none' && audit.styles.flashPe === 'none' && /gradient/.test(audit.styles.crtBg) && audit.styles.logoBg.startsWith('url("data:image/png') &&
    audit.styles.fxSmoothing === false;
  const logoOk = initialLogo.nw === 240 && initialLogo.nh === 64 && initialLogo.w === 480 && initialLogo.h === 128 && Math.abs(initialLogo.ratio - 3.75) < 0.001 && initialLogo.ir.includes('pixelated') &&
    audit.avatar.nw === 46 && audit.avatar.nh === 50 && audit.avatar.ir.includes('pixelated') && audit.oppAv.nw === 46 && audit.oppAv.nh === 50 && /opp-medium\.png/.test(audit.oppAv.src);
  const fxSmoothingNote = { fxCanvasImageSmoothingEnabled: audit.styles.fxSmoothing, bgCanvasImageSmoothingEnabled: await cdp.evaluate(`document.getElementById('bgCanvas').getContext('2d').imageSmoothingEnabled`) };
  const textOk = audit.emoji.length === 0 && audit.chinese.replacement === 0 && audit.chinese.hasChinese && audit.chinese.title === '21点：爆点转嫁' && audit.chinese.sample === '爆点转嫁·21';
  const zonesOk = audit.scrollMetrics.stats.sw <= audit.scrollMetrics.stats.cw && audit.scrollMetrics.hint.sw <= audit.scrollMetrics.hint.cw && audit.scrollMetrics.topbar.sw <= audit.scrollMetrics.topbar.cw;
  // keyRects 在 640 逻辑坐标内不越界
  const inStage = (r, tol = 1) => r && r.x >= -tol && r.y >= -tol && r.x + r.w <= 640 + tol && r.y + r.h <= 360 + tol;
  const rectsOk = Object.entries(audit.keyRects).filter(([, r]) => r).every(([, r]) => inStage(r));
  const ok = loadedFail.length === 0 && cardsOk && aiOk && stylesOk && logoOk && textOk && zonesOk && rectsOk;
  await cdp.screenshot(path.join(SHOTS, '06-inround-1280x720.png'));
  record('TC-52/T15', '运行时纯像素审计：PNG/素材尺寸、卡牌裁切坐标、logo/头像整数倍、Canvas平滑关闭、无emoji/乱码、区域不越界', ok,
    JSON.stringify({ loadedFail, cardsOk, aiOk, stylesOk, logoOk, textOk, zonesOk, rectsOk, cards: audit.cardInfo, ai: audit.aiInfo, logo: initialLogo, avatar: audit.avatar, oppAv: audit.oppAv, fxSmoothingNote, styles: audit.styles, emoji: audit.emoji, chinese: audit.chinese, zones: audit.zones, keyRects: audit.keyRects, scrollMetrics: audit.scrollMetrics }).slice(0, 2600));
} catch (e) {
  record('TC-52/T15', '运行时视觉/像素审计', false, e.stack || e.message);
}

// ============================================================================
// T16 素材缺失降级（TC-53）—— 通过 http 阻断部分资源
// ============================================================================
try {
  const blocked = ['*assets/bg/table.png', '*assets/sprites/opp-hard.png', '*assets/cards/deck-h.png', '*assets/fx/peek.png', '*assets/ui/icons.png'];
  await cdp.send('Network.setBlockedURLs', { urls: blocked });
  cdp.resetTelemetry();
  await cdp.navigate(HTTP_URL);
  await cdp.waitFor(`window.__BD21 && document.querySelectorAll('.opp-btn').length === 3 && __BD21.getState().log.length >= 1`, { timeout: 12000 });
  await cdp.evaluate(HELPERS);
  const assets = await cdp.evaluate('__BD21.assets()');
  const init = await cdp.evaluate(`JSON.stringify({
    bgCanvasHidden: document.getElementById('bgCanvas').classList.contains('hidden'),
    bgCanvasVisible: getComputedStyle(document.getElementById('bgCanvas')).display,
    stageBg: getComputedStyle(document.getElementById('stage-inner')).backgroundImage,
    noPeek: document.body.classList.contains('no-peek-icon'),
    noIcons: document.body.classList.contains('no-ui-icons'),
  })`);
  await cdp.click('.opp-btn[data-opp="hard"]');
  const oppAvatar = await cdp.evaluate(`JSON.stringify({hasCanvas: !!document.querySelector('#oppAvatarFrame canvas'), hasImg: !!document.querySelector('#oppAvatarFrame img')})`);
  await cdp.click('.bet-btn[data-bet="20"]');
  await cdp.click('#btnStart');
  await cdp.waitFor(`!__BD21.getUi().busy && __BD21.getState().playerHand.length===3`, { timeout: 15000 });
  await callScenario({ player: ['h10', 'd5', 'c3'], ai: ['s10', 'h5', 'dA'], deckTop: ['c2'], phase: 'playerTurn', bet: 20, chips: 200, roundStartChips: 200 });
  const cardFallback = await cdp.evaluate(`JSON.stringify({cards:[...document.querySelectorAll('#playerHand .card')].map(el=>({id:el.dataset.card,bg:el.style.backgroundImage.slice(0,30),pos:el.style.backgroundPosition,size:el.style.backgroundSize})), aiBack:[...document.querySelectorAll('#aiHand .card')].map(el=>({cls:el.className,bg:getComputedStyle(el).backgroundImage.slice(0,40)}))})`);
  // 结束本轮
  const st = await info();
  if (st.phase === 'playerBust') await cdp.click('#btnConcede'); else await cdp.click('#btnStand');
  await waitSettled();
  const end = await info();
  const exc = cdp.exceptions.slice();
  const hasUncaught = exc.length > 0;
  await cdp.send('Network.setBlockedURLs', { urls: [] });
  const a = assets, cf = JSON.parse(cardFallback), op = JSON.parse(oppAvatar), ini = JSON.parse(init);
  const ok = a.table === false && a.opp_hard === false && a.cards_h === false && a.peek === false && a.icons === false && a.logo === true && a.opp_easy === true &&
    ini.bgCanvasHidden === false && ini.bgCanvasVisible !== 'none' && !ini.stageBg.includes('table.png') && ini.noPeek && ini.noIcons &&
    op.hasCanvas && !op.hasImg &&
    cf.cards.length === 3 && cf.cards.some((c) => c.id.startsWith('h') && c.bg.startsWith('url("data:image/png')) && cf.cards.some((c) => c.bg.startsWith('url("data:image/png')) &&
    !hasUncaught && end.phase === 'roundOver' && !!end.lastResult;
  record('TC-53/T16', '素材缺失降级（table/deck-h/opp-hard/peek/icons 阻断）：占位降级、可完成对局、无未捕获异常', ok,
    JSON.stringify({ assetsBlocked: Object.entries(a).filter(([, v]) => !v).map(([k]) => k), init: ini, oppAvatar: op, cardFallback: cf, end: { phase: end.phase, winner: end.lastResult?.winner }, exceptions: exc, logErrors: cdp.logErrors.slice(0, 6).map((e) => e.text) }).slice(0, 1700));
} catch (e) {
  try { await cdp.send('Network.setBlockedURLs', { urls: [] }); } catch {}
  record('TC-53/T16', '素材缺失降级', false, e.stack || e.message);
}

// ============================================================================
// T17 http:// 协议 + 离线 file:// + 请求域名检查
// ============================================================================
try {
  // HTTP
  cdp.resetTelemetry();
  await cdp.navigate(HTTP_URL);
  await cdp.waitFor(`window.__BD21 && document.querySelectorAll('.opp-btn').length === 3 && __BD21.getState().log.length >= 1`, { timeout: 12000 });
  await cdp.evaluate(HELPERS);
  const httpAssets = await cdp.evaluate('__BD21.assets()');
  const httpFaviconLink = await cdp.evaluate(`(document.querySelector('link[rel="icon"]') || {}).href || ''`);
  const httpReq = [...cdp.requestUrls];
  const httpExternal = httpReq.filter((u) => !(u.startsWith(`http://127.0.0.1:${httpPort}/`) || u.startsWith('data:')));
  const httpBad = cdp.responses.filter((r) => r.status >= 400);
  await cdp.click('.opp-btn[data-opp="hard"]');
  await cdp.click('.bet-btn[data-bet="10"]');
  await cdp.click('#btnStart');
  await cdp.waitFor(`!__BD21.getUi().busy && __BD21.getState().playerHand.length===3`, { timeout: 15000 });
  const httpEnd = await finishSimpleRound();
  await cdp.click('#btnNext');
  await cdp.waitFor(`__BD21.getState().phase === 'betting'`, { timeout: 5000 });
  const httpErrors = { c: cdp.consoleErrors.slice(), e: cdp.exceptions.slice(), l: cdp.logErrors.slice() };
  const httpAllReq = [...cdp.requestUrls];
  const httpFaviconReq = httpAllReq.some((u) => /favicon\.ico/.test(u)) || cdp.failures.some((f) => /favicon/i.test(f.errorText || ''));
  const httpFailures = cdp.failures.slice();

  // 离线 file://
  await cdp.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
  cdp.resetTelemetry();
  await cdp.navigate(FILE_URL);
  await cdp.waitFor(`window.__BD21 && document.querySelectorAll('.opp-btn').length === 3 && __BD21.getState().log.length >= 1`, { timeout: 12000 });
  await cdp.evaluate(HELPERS);
  const offAssets = await cdp.evaluate('__BD21.assets()');
  const offFail = Object.entries(offAssets).filter(([, v]) => !v).map(([k]) => k);
  await cdp.click('.bet-btn[data-bet="10"]');
  await cdp.click('#btnStart');
  await cdp.waitFor(`!__BD21.getUi().busy && __BD21.getState().playerHand.length===3`, { timeout: 15000 });
  const offEnd = await finishSimpleRound();
  const offErrors = { c: cdp.consoleErrors.slice(), e: cdp.exceptions.slice(), l: cdp.logErrors.slice() };
  const offFailures = cdp.failures.slice();
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });

  const allAssets = Object.values(httpAssets).every(Boolean);
  const ok = allAssets && httpExternal.length === 0 && httpBad.length === 0 && httpErrors.c.length === 0 && httpErrors.e.length === 0 && httpErrors.l.length === 0 &&
    httpFailures.length === 0 && httpFaviconLink.startsWith('data:image/png;base64,') && !httpFaviconReq &&
    httpEnd.phase === 'roundOver' && !!httpEnd.lastResult &&
    offFail.length === 0 && Object.values(offAssets).every(Boolean) && offEnd.phase === 'roundOver' && !!offEnd.lastResult &&
    offErrors.c.length === 0 && offErrors.e.length === 0 && offErrors.l.length === 0 && offFailures.length === 0;
  record('TC-54/T17A', 'http://127.0.0.1 与离线 file:// 双协议完整流程、零外部请求、无脚本/业务报错、无 favicon.ico 请求', ok,
    JSON.stringify({ http: { assetsAll: allAssets, reqCount: httpAllReq.length, external: httpExternal, bad: httpBad, faviconLink: httpFaviconLink.slice(0,40), faviconReq: httpFaviconReq, failures: httpFailures, errors: httpErrors, end: { phase: httpEnd.phase, winner: httpEnd.lastResult?.winner, chips: httpEnd.chips } }, offline: { assetsAll: Object.values(offAssets).every(Boolean), end: { phase: offEnd.phase, winner: offEnd.lastResult?.winner, chips: offEnd.chips }, errors: offErrors, failures: offFailures } }).slice(0, 2000));
  const faviconErrors = httpErrors.l.filter((e) => /favicon\.ico/.test(e.url || ''));
  record('TC-54/T17B', 'http 协议控制台零 error / 无 /favicon.ico 请求（内联 data URI favicon）', faviconErrors.length === 0 && !httpFaviconReq,
    JSON.stringify({ faviconErrors, faviconReq: httpFaviconReq, faviconLink: httpFaviconLink.slice(0,40), consoleErrors: httpErrors.c, exceptions: httpErrors.e }));
} catch (e) {
  try { await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }); } catch {}
  record('TC-54/T17', 'http/离线双协议', false, e.stack || e.message);
}

// ============================================================================
// 汇总输出
// ============================================================================
const summary = {
  total: results.length,
  passed: results.filter((r) => r.pass).length,
  failed: results.filter((r) => !r.pass).length,
  results,
  telemetryLog,
};
fs.writeFileSync(path.join(ROOT, 'tests/ui/e2e-results.json'), JSON.stringify(summary, null, 2));
console.log(`\n=== E2E 汇总: passed=${summary.passed} failed=${summary.failed} total=${summary.total} ===`);
for (const f of results.filter((r) => !r.pass)) console.log(`FAIL ${f.id} ${f.name}: ${String(f.detail).slice(0, 500)}`);
await cdp.close();
try { httpSrv.proc.kill(); } catch {}
process.exit(summary.failed ? 1 : 0);
