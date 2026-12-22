/**
 * 终版验收补充回归：ART-01/05/08/09/10/11/12/13 + 玩法文案/日志 G-05/08/09/10/11
 * 运行：node tests/ui/final-regression.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchChrome, sleep } from './cdp.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PAGE_URL = new URL('../../index.html', import.meta.url).href;
const SHOTS = path.join(ROOT, 'tests/ui/screenshots');
fs.mkdirSync(SHOTS, { recursive: true });

const results = [];
function record(id, name, pass, detail) {
  results.push({ id, name, pass: !!pass, detail: detail || '' });
  console.log(`${pass ? '[PASS]' : '[FAIL]'} ${id} ${name}${detail ? ' :: ' + String(detail).slice(0, 500) : ''}`);
}

const cdp = await launchChrome({ width: 1280, height: 720 });
await cdp.setViewport(1280, 720, { mobile: false });

async function loadApp(w = 1280, h = 720, mobile = false) {
  await cdp.setViewport(w, h, { mobile });
  await cdp.navigate(PAGE_URL);
  await cdp.waitFor(`window.__BD21 && document.querySelectorAll('.opp-btn').length === 3 && __BD21.getState().log.length >= 1`, { timeout: 15000, desc: 'app init' });
}

async function scenario(cfg) {
  return cdp.evaluate(`(() => {
    const cfg = ${JSON.stringify(cfg)};
    const s = window.__BD21.getState(), u = window.__BD21.getUi();
    const all = window.GameCore.createDeck();
    const card = (id) => { const c = all.find((x) => x.id === id); if (!c) throw new Error('unknown card ' + id); return c; };
    const toCards = (a) => (a || []).map(card);
    const pIds = cfg.player || [], aIds = cfg.ai || [], topIds = cfg.deckTop || [], discIds = cfg.discard || [];
    const used = new Set([...pIds, ...aIds, ...topIds, ...discIds]);
    if (used.size !== pIds.length + aIds.length + topIds.length + discIds.length) throw new Error('scenario duplicate cards');
    s.playerHand = toCards(pIds);
    s.aiHand = toCards(aIds);
    const top = toCards(topIds);
    const rest = all.filter((c) => !used.has(c.id));
    s.deck = rest.concat(top.slice().reverse());
    s.discard = toCards(discIds);
    s.chips = cfg.chips != null ? cfg.chips : 200;
    s.maxChips = cfg.maxChips != null ? cfg.maxChips : Math.max(200, s.chips);
    s.bet = cfg.bet != null ? cfg.bet : 20;
    s.round = cfg.round != null ? cfg.round : 1;
    s.roundStartChips = cfg.roundStartChips != null ? cfg.roundStartChips : s.chips;
    s.phase = cfg.phase || 'playerTurn';
    if (cfg.personality) s.personality = cfg.personality;
    s.hiddenIndex = 2;
    s.tokenPlayer = cfg.tokenPlayer != null ? cfg.tokenPlayer : 1;
    s.tokenAI = cfg.tokenAI != null ? cfg.tokenAI : 1;
    s.peekUsed = !!cfg.peekUsed;
    s.peekedByPlayer = !!cfg.peekedByPlayer;
    s.revealAI = !!cfg.revealAI;
    s.stoodPlayer = false; s.stoodAI = false;
    s.roundDelta = 0; s.peekDelta = 0; s.transferDelta = 0;
    s.transfers = []; s.lastResult = null;
    u.busy = false; u.showResult = false; u.bustFx = null; u.reveal = null;
    u.newCardIds = []; u.flipCardId = null; u.modal = null; u.bubble = null;
    window.__BD21.renderAll();
    return { phase: s.phase, logs: (s.log || []).length };
  })()`);
}

async function waitSettled(timeout = 25000) {
  await cdp.waitFor(`__BD21.getState().phase === 'roundOver' && !__BD21.getUi().busy && __BD21.getUi().showResult === true`, { timeout, desc: 'round settled' });
}

async function logsSince(n) {
  return cdp.evaluate(`(__BD21.getState().log || []).slice(${n}).map((l) => l.text)`);
}

/* ============================================================
 * 1. ART-01：移动端 FX / 发牌动画可见；桌面 FX 不回归
 * ============================================================ */
try {
  const viewports = [
    { name: 'desktop-1280x720', w: 1280, h: 720, mobile: false, mobileCss: false, sizes: { transfer: 64, bust: 128, win: 128 } },
    { name: 'm320x568', w: 320, h: 568, mobile: true, mobileCss: true, sizes: { transfer: 64, bust: 128, win: 128 } },
    { name: 'm375x667', w: 375, h: 667, mobile: true, mobileCss: true, sizes: { transfer: 64, bust: 128, win: 128 } },
    { name: 'm568x320', w: 568, h: 320, mobile: true, mobileCss: true, sizes: { transfer: 64, bust: 128, win: 128 } },
  ];
  const art01 = [];
  for (const vp of viewports) {
    await loadApp(vp.w, vp.h, vp.mobile);
    const layer = await cdp.evaluate(`(() => {
      const fl = document.getElementById('fxLayer'), fc = document.getElementById('fxCanvas');
      const lr = fl.getBoundingClientRect(), cr = fc.getBoundingClientRect();
      return { fxLayerDisplay: getComputedStyle(fl).display, fxCanvasDisplay: getComputedStyle(fc).display,
        layer: { w: lr.width, h: lr.height }, canvas: { w: cr.width, h: cr.height } };
    })()`);
    const layerOk = layer.fxLayerDisplay !== 'none' && layer.fxCanvasDisplay !== 'none' && layer.layer.w > 0 && layer.layer.h > 0 && layer.canvas.w > 0 && layer.canvas.h > 0;

    // 发牌 card-enter / flip-in（渲染路径注入 ui.newCardIds / ui.flipCardId）
    await scenario({ phase: 'playerTurn', player: ['h10', 'd5', 'c3'], ai: ['s10', 'h5', 'dA'], deckTop: ['c4'], bet: 10 });
    const dealAnim = await cdp.evaluate(`(() => {
      const s = __BD21.getState(), u = __BD21.getUi();
      u.newCardIds = [s.playerHand[0].id, s.aiHand[2].id];
      __BD21.renderAll();
      const enter = [...document.querySelectorAll('.card.card-enter')].map((el) => { const r = el.getBoundingClientRect(), cs = getComputedStyle(el); return { id: el.dataset.card, w: r.width, h: r.height, animationName: cs.animationName, cls: el.className }; });
      u.newCardIds = [];
      u.flipCardId = s.aiHand[2].id;
      __BD21.renderAll();
      const flip = [...document.querySelectorAll('.card.flip-in')].map((el) => { const r = el.getBoundingClientRect(), cs = getComputedStyle(el); return { id: el.dataset.card, w: r.width, h: r.height, animationName: cs.animationName, cls: el.className }; });
      u.flipCardId = null;
      __BD21.renderAll();
      return { enter, flip };
    })()`);
    const dealOk = dealAnim.enter.length >= 2 && dealAnim.enter.every((e) => e.w === 64 || e.w === 32 || e.w > 0) &&
      dealAnim.enter.some((e) => /cardEnter/.test(e.animationName)) &&
      dealAnim.flip.length === 1 && /flipIn/.test(dealAnim.flip[0].animationName) && dealAnim.flip[0].w > 0;

    const captureSheet = async (kind, trigger) => {
      await trigger();
      try {
        await cdp.waitFor(`document.querySelectorAll('#fxLayer .fly-sheet.sheet-${kind}').length > 0`, { timeout: kind === 'win' ? 7000 : 3500, interval: 15 });
      } catch (e) { /* captured below as empty */ }
      const sheets = await cdp.evaluate(`[...document.querySelectorAll('#fxLayer .fly-sheet')].map((el) => {
        const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
        return { cls: el.className, w: +r.width.toFixed(1), h: +r.height.toFixed(1), x: +r.x.toFixed(1), y: +r.y.toFixed(1), display: cs.display, visibility: cs.visibility, animationName: cs.animationName };
      })`);
      const hit = sheets.find((s) => s.cls.includes('sheet-' + kind));
      const expectClass2x = vp.mobileCss;
      const ok = hit && hit.w === vp.sizes[kind] && hit.h === vp.sizes[kind] && hit.display !== 'none' && hit.visibility !== 'hidden' &&
        new RegExp('sheet' + kind[0].toUpperCase() + kind.slice(1)).test(hit.animationName) &&
        hit.cls.includes('fx-2x') === expectClass2x;
      return { hit, sheets, ok };
    };

    // 转嫁 sheet
    await scenario({ phase: 'playerBust', player: ['h10', 'd8', 'h6'], ai: ['s10', 'c4', 'd2'], deckTop: ['c10', 's2'], bet: 20, chips: 200 });
    const transferFx = await captureSheet('transfer', () => cdp.click('#btnTransfer'));

    // 爆牌 sheet
    await loadApp(vp.w, vp.h, vp.mobile);
    await scenario({ phase: 'playerTurn', player: ['h10', 'd8'], ai: ['s10', 'h5', 'dA'], deckTop: ['c5', 's2'], bet: 20 });
    const bustFx = await captureSheet('bust', () => cdp.click('#btnHit'));

    // 胜利 sheet（五龙 2:1）
    await loadApp(vp.w, vp.h, vp.mobile);
    await scenario({ phase: 'playerTurn', personality: 'easy', player: ['c2', 'd3', 'h4', 's5', 'd6'], ai: ['s10', 'h5', 'd2'], deckTop: ['s2'], bet: 20 });
    const winFx = await captureSheet('win', () => cdp.click('#btnStand'));

    const ok = layerOk && dealOk && transferFx.ok && bustFx.ok && winFx.ok;
    const entry = { vp: vp.name, layerOk, layer, dealOk, dealAnim, transferOk: transferFx.ok, transferHit: transferFx.hit, bustOk: bustFx.ok, bustHit: bustFx.hit, winOk: winFx.ok, winHit: winFx.hit };
    art01.push(entry);
    await cdp.screenshot(path.join(SHOTS, `ART01-${vp.name}.png`));
  }
  await loadApp(1280, 720, false);
  record('ART-01', '移动端 320/375/568×320 与桌面：FX 层可见、发牌 card-enter/flip-in、转嫁/爆牌/胜利 fly-sheet 尺寸>0 且为 2×（桌面不回归）',
    art01.every((x) => x.layerOk && x.dealOk && x.transferOk && x.bustOk && x.winOk),
    JSON.stringify(art01.map((x) => ({ vp: x.vp, layerOk: x.layerOk, dealOk: x.dealOk, transfer: x.transferHit, bust: x.bustHit, win: x.winHit }))));
} catch (e) {
  record('ART-01', '移动端/桌面特效回归', false, e.stack || e.message);
}

/* ============================================================
 * 2. ART-08：爆牌/反甩选弃阶段按钮可见性 + 竖屏同行
 * ============================================================ */
try {
  const rows = [];
  for (const vp of [{ w: 320, h: 568, name: '320x568' }, { w: 375, h: 667, name: '375x667' }]) {
    await loadApp(vp.w, vp.h, true);
    await scenario({ phase: 'playerBust', player: ['h10', 'd8', 'c2', 's5'], ai: ['s10', 'h8', 'c6'], deckTop: ['s9'], bet: 10 });
    const r = await cdp.evaluate(`(() => {
      const play = {};
      for (const id of ['btnHit', 'btnStand', 'btnPeek', 'btnTransfer', 'btnConcede']) {
        const el = document.getElementById(id); const b = el.getBoundingClientRect(); const cs = getComputedStyle(el);
        play[id] = { hidden: el.classList.contains('hidden'), w: +b.width.toFixed(1), h: +b.height.toFixed(1), x: +b.x.toFixed(1), y: +b.y.toFixed(1), right: +b.right.toFixed(1), bottom: +b.bottom.toFixed(1), display: cs.display };
      }
      const visible = Object.entries(play).filter(([, v]) => !v.hidden && v.w > 0 && v.h > 0 && v.display !== 'none').map(([k]) => k);
      return { play, visible, vw: innerWidth, vh: innerHeight };
    })()`);
    const t = r.play.btnTransfer, c = r.play.btnConcede;
    const ok = JSON.stringify(r.visible) === JSON.stringify(['btnTransfer', 'btnConcede']) &&
      r.play.btnHit.hidden && r.play.btnStand.hidden && r.play.btnPeek.hidden &&
      t.h >= 44 && c.h >= 44 && Math.abs(t.y - c.y) <= 2 && t.bottom <= r.vh + 1 && c.bottom <= r.vh + 1 &&
      r.play.btnHit.hidden && r.play.btnHit.w === 0;
    rows.push({ vp: vp.name, ok, visible: r.visible, transfer: t, concede: c });
  }
  record('ART-08', '爆牌/反甩选弃阶段仅显示 转嫁+认输 且移动竖屏同行（不再显示禁用的加牌/停牌/偷看）',
    rows.every((x) => x.ok), JSON.stringify(rows));
} catch (e) {
  record('ART-08', '爆牌选弃按钮布局', false, e.stack || e.message);
}

/* ============================================================
 * 3. ART-09 / ART-10：键盘选弃（Tab/Enter/Space、非法不可选、焦点环）与 hover/focus
 * ============================================================ */
try {
  const bustCfg = { phase: 'playerBust', player: ['h10', 'd8', 'c2', 's5'], ai: ['s10', 'h8', 'c6'], deckTop: ['s9'], bet: 20, chips: 200 };
  const setup = async () => {
    await loadApp(1280, 720, false);
    await scenario(bustCfg);
    return cdp.evaluate(`(() => ({ cards: [...document.querySelectorAll('#playerHand .card')].map((el) => ({ id: el.dataset.card, cls: el.className, tabindex: el.getAttribute('tabindex'), role: el.getAttribute('role'), aria: el.getAttribute('aria-label') })) }))()`);
  };
  const attrs = await setup();
  const legal = attrs.cards.filter((c) => /(^|\s)legal(\s|$)/.test(c.cls));
  const illegal = attrs.cards.find((c) => /(^|\s)illegal(\s|$)/.test(c.cls));
  const attrsOk = legal.length === 3 && legal.every((c) => c.tabindex === '0' && c.role === 'button' && /^弃掉.+剩余 \d+ 点/.test(c.aria || '')) &&
    legal.find((c) => c.id === 's5').aria.includes('（最优）') && illegal && illegal.tabindex == null && illegal.role == null && !legal.some((c) => c.id === illegal.id);

  async function tabToLegalCard() {
    await cdp.evaluate(`document.activeElement && document.activeElement.blur()`);
    const seq = [];
    for (let i = 0; i < 20; i++) {
      await cdp.pressKey('Tab', { code: 'Tab', vk: 9 });
      await sleep(30);
      const a = await cdp.evaluate(`(() => { const el = document.activeElement; if (!el) return null; const cs = getComputedStyle(el); return { tag: el.tagName, id: el.id, cls: typeof el.className === 'string' ? el.className : '', card: el.dataset ? el.dataset.card || null : null, focusVisible: el.matches(':focus-visible'), outline: cs.outline, shadow: cs.boxShadow }; })()`);
      seq.push(a);
      if (a && a.cls && a.cls.includes('card')) break;
    }
    return seq;
  }
  const seqEnter = await tabToLegalCard();
  const focusedEnter = seqEnter[seqEnter.length - 1];
  const enterFocusOk = focusedEnter && focusedEnter.focusVisible && focusedEnter.cls.includes('legal') &&
    focusedEnter.shadow.includes('rgb(244, 239, 225)') && !seqEnter.some((s) => s && s.cls && s.cls.includes('illegal'));
  await cdp.pressKey('Enter');
  await waitSettled();
  const afterEnter = await cdp.evaluate(`(() => ({ phase: __BD21.getState().phase, transfers: __BD21.getState().transfers.length, logs: __BD21.getState().log.slice(-12).map((l) => l.text), chips: __BD21.getState().chips }))()`);
  const enterActionOk = afterEnter.phase === 'roundOver' && afterEnter.transfers === 1 && afterEnter.logs.some((t) => t.includes('你转嫁：弃掉 红桃10'));

  await setup();
  const seqSpace = await tabToLegalCard();
  const focusedSpace = seqSpace[seqSpace.length - 1];
  const spaceFocusOk = focusedSpace && focusedSpace.focusVisible && focusedSpace.cls.includes('legal') && !seqSpace.some((s) => s && s.cls && s.cls.includes('illegal'));
  await cdp.pressKey(' ');
  await waitSettled();
  const afterSpace = await cdp.evaluate(`(() => ({ phase: __BD21.getState().phase, transfers: __BD21.getState().transfers.length, logs: __BD21.getState().log.slice(-12).map((l) => l.text) }))()`);
  const spaceActionOk = afterSpace.phase === 'roundOver' && afterSpace.transfers === 1 && afterSpace.logs.some((t) => t.includes('你转嫁：弃掉 红桃10'));
  const art10Ok = attrsOk && enterFocusOk && enterActionOk && spaceFocusOk && spaceActionOk;

  // ART-09：hover 可见 + 静音键 focus-visible 可见
  await loadApp(1280, 720, false);
  const betBox = await cdp.evaluate(`(() => { const el = document.querySelector('.bet-btn[data-bet="10"]'); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, border: getComputedStyle(el).borderColor }; })()`);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: betBox.x, y: betBox.y });
  await sleep(60);
  const betHoverBorder = await cdp.evaluate(`getComputedStyle(document.querySelector('.bet-btn[data-bet="10"]')).borderColor`);
  const hoverOk = betHoverBorder !== betBox.border;
  await cdp.evaluate(`document.getElementById('btnSound').click()`);
  await cdp.evaluate(`document.activeElement && document.activeElement.blur()`);
  let soundFocus = null;
  for (let i = 0; i < 6; i++) {
    await cdp.pressKey('Tab', { code: 'Tab', vk: 9 });
    await sleep(30);
    const a = await cdp.evaluate(`(() => { const el = document.activeElement; if (!el) return null; const cs = getComputedStyle(el); return { id: el.id, cls: el.className, focusVisible: el.matches(':focus-visible'), outline: cs.outline, border: cs.borderColor, shadow: cs.boxShadow, text: el.textContent.trim() }; })()`);
    if (a && a.id === 'btnSound') { soundFocus = a; break; }
  }
  const soundFocusOk = soundFocus && soundFocus.cls.includes('off') && soundFocus.focusVisible && /2px solid/.test(soundFocus.outline) && soundFocus.border.includes('rgb(63, 224, 255)');
  const art09Ok = hoverOk && soundFocusOk;
  record('ART-10', '选牌键盘可达：Tab 跳过非法牌聚焦合法牌（焦点环可见），Enter/Space 均触发转嫁；tabindex/role/aria-label 完整', art10Ok,
    JSON.stringify({ attrsOk, legalCards: legal.map((c) => c.id), illegalTabindex: illegal ? illegal.tabindex : null, seqEnter, focusedEnter, enterActionOk, afterEnterPhase: afterEnter.phase, enterLogs: afterEnter.logs.slice(-3), seqSpace, focusedSpace, spaceActionOk, spaceLogs: afterSpace.logs.slice(-3) }));
  record('ART-09', '交互状态：下注按钮 hover 可见变化；静音关闭键 focus-visible 青色外环/边框可见', art09Ok,
    JSON.stringify({ hoverOk, betBefore: betBox.border, betHoverBorder, soundFocusOk, soundFocus }));
} catch (e) {
  record('ART-09/10', '键盘选牌与 hover/focus', false, e.stack || e.message);
}

/* ============================================================
 * 4. ART-11：601–639px 断点（无小数 zoom）与 640px 桌面边界
 * ============================================================ */
try {
  const bpRows = [];
  for (const t of [
    { w: 610, h: 400, name: '610x400' },
    { w: 620, h: 800, name: '620x800' },
    { w: 639, h: 400, name: '639x400' },
    { w: 640, h: 400, name: '640x400' },
  ]) {
    await loadApp(t.w, t.h, false);
    const m = await cdp.evaluate(`(() => {
      const st = document.getElementById('stage'), inner = document.getElementById('stage-inner');
      const sr = st.getBoundingClientRect(); const ab = document.querySelector('.actionbar').getBoundingClientRect();
      const bs = document.getElementById('btnStart').getBoundingClientRect(); const b10 = document.querySelector('.bet-btn[data-bet="10"]').getBoundingClientRect();
      return { vw: innerWidth, vh: innerHeight, docSW: document.documentElement.scrollWidth, docSH: document.documentElement.scrollHeight,
        mobileQuery: matchMedia('(max-width: 639px)').matches,
        stage: { w: sr.width, h: sr.height, x: sr.x, y: sr.y }, stageZoom: st.style.zoom || '', innerTransform: inner.style.transform || '', flexDir: getComputedStyle(inner).flexDirection,
        actionbar: { x: ab.x, y: ab.y, w: ab.width, h: ab.height, right: ab.right, bottom: ab.bottom },
        btnStart: { x: bs.x, y: bs.y, w: bs.width, h: bs.height, right: bs.right, bottom: bs.bottom },
        bet10: { x: b10.x, y: b10.y, w: b10.width, h: b10.height, right: b10.right, bottom: b10.bottom },
        scrollY: window.scrollY };
    })()`);
    const isMobile = t.w <= 639;
    let ok;
    if (isMobile) {
      ok = m.mobileQuery === true && m.docSW <= t.w + 1 && m.stageZoom === '' && m.innerTransform === '' &&
        Math.abs(m.stage.w - t.w) <= 1 && m.stage.x >= -1 && m.actionbar.w > 0 && m.btnStart.w > 0 && m.bet10.w > 0;
      if (t.w > t.h) {
        ok = ok && m.scrollY === 0 && m.btnStart.bottom <= t.h + 1 && m.bet10.bottom <= t.h + 1 && m.actionbar.right <= t.w + 1;
      }
    } else {
      // 640×400 桌面 1×：无小数 zoom，舞台 640×360
      ok = m.mobileQuery === false && m.docSW <= t.w + 1 && Math.abs(m.stage.w - 640) <= 1 && Math.abs(m.stage.h - 360) <= 1 &&
        (m.stageZoom === '' || m.stageZoom === '1') && !/0\.\d/.test(m.stageZoom) && m.innerTransform === '';
    }
    bpRows.push({ ...t, ok, m });
    await cdp.screenshot(path.join(SHOTS, `ART11-${t.name}.png`));
  }
  record('ART-11', '601–639px 统一进入移动流式布局（无小数 zoom）；640px 回到桌面 1× 舞台', bpRows.every((r) => r.ok), JSON.stringify(bpRows));
} catch (e) {
  record('ART-11', '601–639 断点', false, e.stack || e.message);
}

/* ============================================================
 * 5. ART-12：移动主操作按钮 >=44 且日志入口首屏可见（记录日志收起键 36px 残留）
 * ============================================================ */
try {
  const rows = [];
  for (const vp of [{ w: 320, h: 568, name: '320x568' }, { w: 375, h: 667, name: '375x667' }]) {
    await loadApp(vp.w, vp.h, true);
    const r = await cdp.evaluate(`(() => {
      const vis = [...document.querySelectorAll('button')].filter((el) => { const b = el.getBoundingClientRect(), cs = getComputedStyle(el); return b.width > 0 && b.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden'; });
      const info = (el) => { const b = el.getBoundingClientRect(); return { id: el.id, cls: el.className, text: el.textContent.trim().slice(0, 14), w: +b.width.toFixed(1), h: +b.height.toFixed(1), top: +b.top.toFixed(1), bottom: +b.bottom.toFixed(1) }; };
      const all = vis.map(info);
      const logT = vis.find((el) => el.id === 'btnLogToggle');
      const lr = logT ? logT.getBoundingClientRect() : null;
      const primary = all.filter((x) => x.id !== 'btnLogToggle');
      return { vw: innerWidth, vh: innerHeight, docSW: document.documentElement.scrollWidth, all, primary, logToggle: logT ? info(logT) : null,
        logFirstScreen: !!lr && lr.top >= 0 && lr.bottom <= innerHeight, minPrimaryH: Math.min(...primary.map((x) => x.h)), minPrimaryId: primary.reduce((a, b) => (b.h < a.h ? b : a)).id || primary.reduce((a, b) => (b.h < a.h ? b : a)).cls };
    })()`);
    const ok = r.docSW <= vp.w + 1 && r.logFirstScreen && r.minPrimaryH >= 44;
    rows.push({ vp: vp.name, ok, minPrimaryH: r.minPrimaryH, minPrimaryId: r.minPrimaryId, logToggle: r.logToggle, logFirstScreen: r.logFirstScreen, finding: r.logToggle && r.logToggle.h < 40 ? `日志收起键 btnLogToggle 高 ${r.logToggle.h}px <40px（P3 残留）` : null });
  }
  record('ART-12', '移动 320/375：主操作按钮均≥44px、日志收起入口首屏可见（残留 P3：日志收起键高 36px）',
    rows.every((r) => r.ok), JSON.stringify(rows));
} catch (e) {
  record('ART-12', '移动触控与日志入口', false, e.stack || e.message);
}

/* ============================================================
 * 6. 玩法文案与日志：G-05 / G-08 / G-09 / G-10 / G-11
 * ============================================================ */
try {
  // 规则弹窗折叠/展开与关键文案
  await loadApp(1280, 720, false);
  await cdp.click('#btnRules');
  await cdp.waitFor(`!document.getElementById('modalRoot').classList.contains('hidden') && __BD21.getUi().modal === 'rules'`, { timeout: 3000 });
  const beforeOpen = await cdp.evaluate(`(() => {
    const d = document.querySelector('#rulesBody details.rules-details');
    const body = document.getElementById('rulesBody');
    return { exists: !!d, open: d ? d.open : null, summary: d && d.querySelector('summary') ? d.querySelector('summary').textContent : '', innerText: body.innerText, textContent: body.textContent, bodyH: body.scrollHeight, clientH: body.clientHeight };
  })()`);
  await cdp.click('.rules-details summary');
  await cdp.waitFor(`document.querySelector('.rules-details').open === true`, { timeout: 2000 });
  const afterOpen = await cdp.evaluate(`(() => { const body = document.getElementById('rulesBody'); return { open: document.querySelector('.rules-details').open, innerText: body.innerText, textContent: body.textContent }; })()`);
  const rulesChecks = {
    collapsedDefault: beforeOpen.exists && beforeOpen.open === false && beforeOpen.summary.includes('三档对手详细阈值'),
    closedTextLacksDetails: !/软 17/.test(beforeOpen.innerText) && !/对手直接输率/.test(beforeOpen.innerText),
    openAfterClick: afterOpen.open === true,
    directLossRate: /对手直接输率（未计反甩）/.test(afterOpen.innerText) && /未计反甩/.test(afterOpen.innerText),
    tieFees: /退回下注（下注净变化 0）；已付的偷看\/转嫁费不退，实际净变化 = −已付费用/.test(afterOpen.innerText.replace(/\s+/g, ' ')),
    fiveDragonOdds: /先比点数，五龙只影响胜方赔率，不改变大小/.test(afterOpen.innerText.replace(/\s+/g, ' ')),
    soft17: /有一张 A 按 11 计算且总点为 17（软 17）/.test(afterOpen.innerText.replace(/\s+/g, ' ')),
    collapsedReadable: beforeOpen.bodyH < afterOpen.innerText.length * 20, // 记录用，不单独参与判定
  };
  await cdp.pressKey('Escape');
  await cdp.waitFor(`document.getElementById('modalRoot').classList.contains('hidden')`, { timeout: 3000 });
  const g08Ok = rulesChecks.collapsedDefault && rulesChecks.closedTextLacksDetails && rulesChecks.openAfterClick && rulesChecks.directLossRate && rulesChecks.tieFees && rulesChecks.fiveDragonOdds && rulesChecks.soft17;
  record('G-05/08/09/11 规则文案', '规则弹窗：对手阈值默认折叠可展开；含“对手直接输率（未计反甩）”“平局退回下注…费用不退”“五龙只影响赔率”“软 17”解释',
    g08Ok, JSON.stringify({ checks: rulesChecks, closedBodyH: beforeOpen.bodyH, closedClientH: beforeOpen.clientH, openedSnippet: afterOpen.innerText.match(/[^\n]*对手直接输率[^\n]*/)?.[0] || '' }));

  // G-05：读心者主动转嫁日志使用“对手直接输率（未计反甩）”，不再写“转嫁胜率”
  const r5 = await scenario({ phase: 'playerTurn', personality: 'hard', player: ['c10', 'd5', 's3'], ai: ['s10', 'h7', 'd7'], deckTop: ['s2'], bet: 20, chips: 200 });
  await cdp.click('#btnStand');
  await waitSettled();
  const logs5 = await logsSince(r5.logs);
  const g05Ok = logs5.some((t) => t.includes('读心者 判定转嫁') && t.includes('对手直接输率') && t.includes('未计反甩')) && !logs5.some((t) => t.includes('转嫁胜率'));
  record('G-05', '读心者转嫁判定日志改为“对手直接输率…（未计反甩）”，不出现“转嫁胜率”', g05Ok, JSON.stringify(logs5.filter((t) => t.includes('判定') || t.includes('输率') || t.includes('胜率'))));

  // G-09：平局面板与日志净变化和费用一致（偷看费 -2 / 转嫁费 -12）
  await loadApp(1280, 720, false);
  const p1 = await scenario({ phase: 'playerTurn', personality: 'easy', player: ['c10', 'd6', 'h2'], ai: ['s10', 'h6', 'd2'], deckTop: ['s2'], bet: 20, chips: 200 });
  await cdp.click('#btnPeek');
  await cdp.waitFor(`!__BD21.getUi().busy && __BD21.getState().peekUsed === true`, { timeout: 5000 });
  await cdp.click('#btnStand');
  await waitSettled();
  const tiePeek = await cdp.evaluate(`(() => { const s = __BD21.getState(); return { winner: s.lastResult.winner, totalDelta: s.lastResult.totalDelta, peekDelta: s.lastResult.peekDelta, chips: s.chips, panel: document.getElementById('resultPanel').innerText, logs: s.log.slice(-4).map((l) => l.text) }; })()`);
  const tiePeekOk = tiePeek.winner === 'tie' && tiePeek.chips === 198 && tiePeek.totalDelta === -2 &&
    /退回下注（已付费用不退，净变化 -2）/.test(tiePeek.panel) && /偷看 -2/.test(tiePeek.panel) && /净 -2/.test(tiePeek.panel) &&
    tiePeek.logs.some((t) => t.includes('平局。双方 18 点，退回下注 净变动 -2（底注 +0，偷看 -2，转嫁 +0）'));

  await loadApp(1280, 720, false);
  const p2 = await scenario({ phase: 'playerBust', personality: 'easy', player: ['h10', 'd8', 'h6'], ai: ['s10', 'h5', 'd2'], deckTop: ['hA'], bet: 20, chips: 200 });
  await cdp.click('#btnTransfer');
  await waitSettled();
  const tieTransfer = await cdp.evaluate(`(() => { const s = __BD21.getState(); return { winner: s.lastResult.winner, totalDelta: s.lastResult.totalDelta, transferDelta: s.lastResult.transferDelta, chips: s.chips, panel: document.getElementById('resultPanel').innerText, logs: s.log.slice(-6).map((l) => l.text) }; })()`);
  const tieTransferOk = tieTransfer.winner === 'tie' && tieTransfer.chips === 188 && tieTransfer.totalDelta === -12 && tieTransfer.transferDelta === -12 &&
    /退回下注（已付费用不退，净变化 -12）/.test(tieTransfer.panel) && /转嫁费 -12/.test(tieTransfer.panel) && /净 -12/.test(tieTransfer.panel) &&
    tieTransfer.logs.some((t) => t.includes('平局。双方 18 点，退回下注 净变动 -12（底注 +0，偷看 0，转嫁 -12）'));
  const g09Ok = tiePeekOk && tieTransferOk;
  record('G-09', '平局净变化与费用一致：偷看平局净 -2、转嫁平局净 -12；面板/日志分解正确', g09Ok,
    JSON.stringify({ tiePeek: { ok: tiePeekOk, winner: tiePeek.winner, chips: tiePeek.chips, totalDelta: tiePeek.totalDelta, panel: tiePeek.panel.replace(/\n/g, ' | '), log: tiePeek.logs.slice(-1)[0] }, tieTransfer: { ok: tieTransferOk, winner: tieTransfer.winner, chips: tieTransfer.chips, totalDelta: tieTransfer.totalDelta, panel: tieTransfer.panel.replace(/\n/g, ' | '), log: tieTransfer.logs.slice(-1)[0] } }));

  // G-10：三档 AI 加/停牌日志带简短理由
  const aiCases = [
    { p: 'easy', player: ['c10', 'd6', 'h2'], ai: ['s10', 'h4', 'dA'], deckTop: ['s2'], expect: [/点数 15 ≤ 15，加牌/, /点数 17 ≥ 16，停牌/] },
    { p: 'medium', player: ['c10', 'd4', 'h2'], ai: ['s10', 'h6', 'dA'], deckTop: ['s2'], expect: [/点数 17 领先对手 16，停牌/] },
    { p: 'hard', player: ['c10', 'd6', 'h2'], ai: ['s10', 'h6', 'dA'], deckTop: ['s2', 's3'], expect: [/落后对手 18，安全率 \d+%，加牌/, /领先对手 18，停牌/] },
  ];
  const aiLogRows = [];
  for (const c of aiCases) {
    await loadApp(1280, 720, false);
    const rr = await scenario({ phase: 'playerTurn', personality: c.p, player: c.player, ai: c.ai, deckTop: c.deckTop, bet: 20, chips: 200 });
    await cdp.click('#btnStand');
    await waitSettled();
    const logs = await logsSince(rr.logs);
    const aiLogs = logs.filter((t) => /加牌|停牌/.test(t) && /（/.test(t));
    const ok = c.expect.every((re) => logs.some((t) => re.test(t)));
    aiLogRows.push({ personality: c.p, ok, aiLogs });
  }
  record('G-10', '三档 AI 加牌/停牌日志出现简短理由（点数阈值/领先落后/安全率）', aiLogRows.every((x) => x.ok), JSON.stringify(aiLogRows));
} catch (e) {
  record('G-05/08/09/10/11', '玩法文案与日志回归', false, e.stack || e.message);
}

/* ============================================================
 * 7. 全程控制台零 error / 异常 / 失败请求
 * ============================================================ */
const telemetry = { consoleErrors: cdp.consoleErrors.slice(), exceptions: cdp.exceptions.slice(), logErrors: cdp.logErrors.slice(), failures: cdp.failures.slice() };
record('FINAL-ERR', '终版补充回归全程无控制台 error / 未捕获异常 / 资源加载失败',
  telemetry.consoleErrors.length === 0 && telemetry.exceptions.length === 0 && telemetry.logErrors.length === 0 && telemetry.failures.length === 0,
  JSON.stringify(telemetry));

const summary = { passed: results.filter((r) => r.pass).length, failed: results.filter((r) => !r.pass).length, total: results.length };
fs.writeFileSync(path.join(ROOT, 'tests/ui/final-regression.json'), JSON.stringify({ summary, results }, null, 2));
console.log(`[SUMMARY] passed=${summary.passed} failed=${summary.failed} total=${summary.total}`);
await cdp.close();
process.exit(summary.failed ? 1 : 0);
