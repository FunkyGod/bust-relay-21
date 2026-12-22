/**
 * 规则终审修复（R-01/R-02/R-03/R-05/R-08）针对性 UI 回归
 * 运行：node tests/ui/regression-rules.mjs
 * 无头 Chrome + CDP（tests/ui/cdp.mjs），零 npm 依赖。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchChrome } from './cdp.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const FILE_URL = new URL('../../../index.html', import.meta.url).href;
const SHOTS = path.join(ROOT, 'tests/ui/screenshots');
fs.mkdirSync(SHOTS, { recursive: true });

const results = [];
function record(id, name, pass, detail) {
  results.push({ id, name, pass: !!pass, detail: detail || '' });
  console.log(`${pass ? '[PASS]' : '[FAIL]'} ${id} ${name}${detail ? ' :: ' + String(detail).slice(0, 600) : ''}`);
}

const cdp = await launchChrome({ width: 1280, height: 720 });
await cdp.setViewport(1280, 720, { mobile: false });

async function loadApp() {
  await cdp.navigate(FILE_URL);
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
    return { phase: s.phase, chips: s.chips };
  })()`);
}

async function waitSettled(timeout = 25000) {
  await cdp.waitFor(`__BD21.getState().phase === 'roundOver' && !__BD21.getUi().busy && __BD21.getUi().showResult === true`, { timeout, desc: 'round settled' });
}

async function readInfo() {
  return cdp.evaluate(`(() => {
    const s = __BD21.getState(), u = __BD21.getUi();
    return {
      phase: s.phase, chips: s.chips, maxChips: s.maxChips, bet: s.bet,
      tokenPlayer: s.tokenPlayer, tokenAI: s.tokenAI,
      playerTokenText: document.getElementById('playerToken').textContent.trim(),
      aiTokenText: document.getElementById('aiToken').textContent.trim(),
      playerTokenCls: document.getElementById('playerToken').className,
      aiTokenCls: document.getElementById('aiToken').className,
      hint: document.getElementById('hintRow').innerText.trim(),
      resultPanel: document.getElementById('resultPanel').classList.contains('hidden') ? '' : document.getElementById('resultPanel').innerText.trim(),
      resultCls: document.getElementById('resultPanel').className,
      logs: (s.log || []).map((l) => l.text),
      lastWinner: s.lastResult ? s.lastResult.winner : null,
      lastResultText: document.getElementById('resultPanel').innerText.trim(),
      modal: u.modal,
      battrs: u.busy,
    };
  })()`);
}

try {
  // ---------- 1. R-01a：老K被迫摸爆 R=16（玩家18）必须“反甩”而非“认输” ----------
  await loadApp();
  await scenario({
    phase: 'playerBust', player: ['h10', 'd8', 'h6'], ai: ['s10', 'c4', 'd2'],
    deckTop: ['c10', 's2'], bet: 20, chips: 200, roundStartChips: 200, tokenPlayer: 1, tokenAI: 1,
  });
  const beforeLogs = (await readInfo()).logs.length;
  await cdp.click('#btnTransfer');
  await waitSettled();
  const ui1 = await readInfo();
  const newLogs1 = ui1.logs.slice(beforeLogs);
  const hasReverseJudge = newLogs1.some((t) => t.includes('老K 判定反甩'));
  const hasReverseAction = newLogs1.some((t) => t.includes('老K 反甩：弃掉'));
  const hasConcede = newLogs1.some((t) => t.includes('老K 认输') || t.includes('放弃反甩') || t.includes('判定转嫁'));
  const ok1 = hasReverseJudge && hasReverseAction && !hasConcede && ui1.lastWinner === 'player' && ui1.chips === 220 && ui1.tokenAI === 0;
  record('UI-R01a', '老K被迫摸爆 R=16/玩家18：日志“老K 判定反甩/反甩”而非“认输”，实际完成反甩链', ok1,
    JSON.stringify({ newLogs: newLogs1.slice(-10), winner: ui1.lastWinner, chips: ui1.chips, tokenAI: ui1.tokenAI }));
  await cdp.screenshot(path.join(SHOTS, 'R01a-老K反甩.png'));

  // ---------- 2. R-02：破产重置后下注界面令牌显示 令牌×1 ----------
  await loadApp();
  await scenario({
    phase: 'playerTurn', player: ['c10', 'd6', 'h2'], ai: ['s10', 'h7', 'd2'],
    deckTop: ['s2'], bet: 10, chips: 15, roundStartChips: 15, tokenPlayer: 0, tokenAI: 0,
  });
  await cdp.click('#btnStand');
  await waitSettled();
  const preBank = await readInfo();
  const nextBtnText = await cdp.evaluate(`document.getElementById('btnNextPanel').textContent.trim()`);
  await cdp.click('#btnNextPanel');
  await cdp.waitFor(`__BD21.getUi().modal === 'bankrupt'`, { timeout: 4000, desc: 'bankrupt modal' });
  await cdp.screenshot(path.join(SHOTS, 'R02-破产弹窗.png'));
  await cdp.click('#btnResetBankrupt');
  await cdp.waitFor(`__BD21.getState().phase === 'betting' && __BD21.getUi().modal === null && __BD21.getState().chips === 200`, { timeout: 4000, desc: 'after reset' });
  const resetUi = await readInfo();
  const ok2 = preBank.chips === 5 && /筹码不足/.test(nextBtnText) && resetUi.chips === 200 &&
    resetUi.tokenPlayer === 1 && resetUi.tokenAI === 1 &&
    resetUi.playerTokenText === '令牌×1' && resetUi.aiTokenText === '令牌×1' &&
    !/used/.test(resetUi.playerTokenCls) && !/used/.test(resetUi.aiTokenCls) &&
    resetUi.maxChips >= 200 && resetUi.bet === 0;
  record('UI-R02', '破产重置后状态与下注界面令牌均恢复 令牌×1（非 used），maxChips≥200', ok2,
    JSON.stringify({ preBank: { chips: preBank.chips, nextBtnText }, reset: { chips: resetUi.chips, maxChips: resetUi.maxChips, tokenPlayer: resetUi.tokenPlayer, tokenAI: resetUi.tokenAI, playerTokenText: resetUi.playerTokenText, aiTokenText: resetUi.aiTokenText, playerTokenCls: resetUi.playerTokenCls, aiTokenCls: resetUi.aiTokenCls } }));
  await cdp.screenshot(path.join(SHOTS, 'R02-重置后下注令牌.png'));

  // ---------- 3. R-05/R-08：规则弹窗“最多扣到 0”与 21 点提示文案 ----------
  await loadApp();
  await cdp.click('#btnRules');
  await cdp.waitFor(`!document.getElementById('modalRoot').classList.contains('hidden') && __BD21.getUi().modal === 'rules'`, { timeout: 3000 });
  const rulesText = await cdp.evaluate(`document.getElementById('rulesBody').innerText`);
  const rulesHasZeroFloor = /最多扣到\s*0/.test(rulesText) && /筹码不为负/.test(rulesText);
  await cdp.pressKey('Escape');
  await cdp.waitFor(`document.getElementById('modalRoot').classList.contains('hidden')`, { timeout: 3000 });

  await scenario({
    phase: 'playerTurn', player: ['c10', 'd6', 'h5'], ai: ['s10', 'h9', 'd2'],
    deckTop: ['s2'], bet: 20, chips: 200, roundStartChips: 200,
  });
  const hintUi = await readInfo();
  const hintTw = hintUi.hint;
  const rulesBalanceOk = /初始筹码 200/.test(rulesText) && /21 点 6:5（\+1\.2×）/.test(rulesText) && /60%（即 3\/5，向上取整）/.test(rulesText) && /下注 10→6、20→12、50→30/.test(rulesText) && /偷看 \[P\]（2 筹码/.test(rulesText) && /21 点胜 \+24/.test(rulesText);
  const hintOk = hintTw.includes('21 点！停牌后若获胜按 6:5 赔付（+1.2×下注），或继续加牌') && !hintTw.includes('锁定 6:5');
  const ok3 = rulesHasZeroFloor && rulesBalanceOk && hintOk;
  record('UI-R05/R08-hint', '规则弹窗含“最多扣到 0/筹码不为负”及新平衡参数（200/6:5/60% 6·12·30/偷看2/+24）；21 点提示为“停牌后若获胜按 6:5 赔付”', ok3,
    JSON.stringify({ rulesHasZeroFloor, rulesBalanceOk, rulesLine: (rulesText.match(/[^\n]*最多扣到[^\n]*/) || [''])[0], hintTw, hintOk }));

  // ---------- 4. R-08：结果面板不出现“21 点（21点）”重复 ----------
  // A) AI 以 21 点胜玩家 20 点（旧文案：老K 以 21 点（21点）胜你的 20 点）
  await scenario({
    phase: 'playerTurn', player: ['c10', 'd6', 'h4'], ai: ['s10', 'h9', 'd2'],
    deckTop: ['s2'], bet: 20, chips: 200, roundStartChips: 200,
  });
  await cdp.click('#btnStand');
  await waitSettled();
  const resAiWin = await readInfo();
  const subAi = (resAiWin.resultPanel.split('\n')[1] || '').trim();
  const aiWinDedupOk = resAiWin.lastWinner === 'ai' && /老K 以 21\s*点胜你的 20\s*点/.test(resAiWin.resultPanel) &&
    !/[（(]\s*21\s*点\s*[）)]/.test(resAiWin.resultPanel) && !/21\s*点\s*[（(]\s*21\s*点/.test(resAiWin.resultPanel);
  await cdp.screenshot(path.join(SHOTS, 'R08-AI21胜.png'));

  // B) 玩家以 21 点胜 AI 20 点（记录实际文案，检查无“21 点（21点）”精确重复）
  await loadApp();
  await scenario({
    phase: 'playerTurn', player: ['c10', 'd6', 'h5'], ai: ['s10', 'h6', 'd4'],
    deckTop: ['s2'], bet: 20, chips: 200, roundStartChips: 200,
  });
  await cdp.click('#btnStand');
  await waitSettled();
  const resPlayerWin = await readInfo();
  const playerWinDedupOk = resPlayerWin.lastWinner === 'player' &&
    !/21\s*点\s*[（(]\s*21点\s*[）)]/.test(resPlayerWin.resultPanel) &&
    resPlayerWin.resultPanel.includes('21点 ×1.2');
  const ok4 = aiWinDedupOk && playerWinDedupOk;
  record('UI-R08-result', '结果面板去重：AI 21 胜玩家 20 不出现“21 点（21点）”；玩家 21 胜保留倍率标注', ok4,
    JSON.stringify({ aiWin: { winner: resAiWin.lastWinner, sub: subAi, panel: resAiWin.resultPanel, ok: aiWinDedupOk }, playerWin: { winner: resPlayerWin.lastWinner, panel: resPlayerWin.resultPanel, ok: playerWinDedupOk } }));

  // ---------- 5. 全程无控制台 error / 异常 / 资源失败 ----------
  const errs = {
    consoleErrors: cdp.consoleErrors.slice(),
    exceptions: cdp.exceptions.slice(),
    logErrors: cdp.logErrors.slice(),
    failures: cdp.failures.slice(),
  };
  const ok5 = errs.consoleErrors.length === 0 && errs.exceptions.length === 0 && errs.logErrors.length === 0 && errs.failures.length === 0;
  record('UI-ERR', '针对性 UI 回归全程无控制台 error / 未捕获异常 / 资源加载失败', ok5, JSON.stringify(errs));
} catch (e) {
  record('UI-ERR', '针对性 UI 回归执行', false, e.stack || e.message);
}

const summary = { passed: results.filter((r) => r.pass).length, failed: results.filter((r) => !r.pass).length, total: results.length };
fs.writeFileSync(path.join(ROOT, 'tests/ui/rules-regression.json'), JSON.stringify({ summary, results }, null, 2));
console.log(`[SUMMARY] passed=${summary.passed} failed=${summary.failed} total=${summary.total}`);
await cdp.close();
process.exit(summary.failed ? 1 : 0);
