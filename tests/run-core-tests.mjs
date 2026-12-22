#!/usr/bin/env node
/**
 * 《21点：爆点转嫁》核心规则单测（零 npm 依赖，Node ≥18）
 *
 * 运行：
 *   node tests/run-core-tests.mjs
 *   node tests/run-core-tests.mjs --strict   # 核心缺失/接口待适配时退出码 2
 *
 * 规则唯一依据：docs/GDD.md；牌例详见 docs/test-cases.md。
 * 通过 Node vm 注入 window 垫片加载 js/core.js，兼容浏览器/CommonJS 导出。
 */

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const CORE_PATH = path.join(ROOT, 'js', 'core.js');

const args = new Set(process.argv.slice(2));
const STRICT = args.has('--strict');

const results = { passed: 0, failed: 0, pending: 0, notes: [], failures: [] };

function log(msg = '') {
  console.log(msg);
}

function note(msg) {
  results.notes.push(msg);
  log(`[NOTE] ${msg}`);
}

function pending(name, reason) {
  results.pending++;
  log(`[PENDING] ${name}: ${reason}`);
}

function test(name, fn) {
  try {
    fn();
    results.passed++;
    log(`[PASS] ${name}`);
  } catch (err) {
    results.failed++;
    const message = err?.message || String(err);
    results.failures.push({ name, message });
    log(`[FAIL] ${name}: ${message}`);
  }
}

function skip(name, reason) {
  results.pending++;
  log(`[SKIP] ${name}: ${reason}`);
}

function loadCore(file) {
  const code = fs.readFileSync(file, 'utf8');
  const sandbox = {
    console, Math, Date, JSON, Object, Array, Number, String, Boolean, Symbol,
    Map, Set, Error, TypeError, RangeError, parseInt, parseFloat, isNaN, isFinite,
    setTimeout, clearTimeout,
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.module = { exports: {} };
  sandbox.exports = sandbox.module.exports;
  const context = vm.createContext(sandbox);
  vm.runInContext(code, context, { filename: file, timeout: 5000 });
  return sandbox.window?.GameCore || sandbox.module?.exports;
}

log('=== 《21点：爆点转嫁》核心规则测试 ===');
log(`Node ${process.version} | 项目: ${ROOT}`);

if (!fs.existsSync(CORE_PATH)) {
  pending('js/core.js 存在性检查', `未找到 ${path.relative(ROOT, CORE_PATH)}（开发并行实现中）`);
  log('核心规则测试尚未可运行：js/core.js 未交付。已预置 55 条用例与牌例（docs/test-cases.md）。');
  log(`汇总: passed=${results.passed} failed=${results.failed} pending=${results.pending}`);
  process.exit(STRICT ? 2 : 0);
}

const coreBytes = fs.readFileSync(CORE_PATH);
const sha = crypto.createHash('sha256').update(coreBytes).digest('hex').slice(0, 12);
const stat = fs.statSync(CORE_PATH);
log(`核心文件: ${path.relative(ROOT, CORE_PATH)} | ${coreBytes.length} bytes | mtime=${stat.mtime.toISOString()} | sha256=${sha}…`);

let C;
try {
  C = loadCore(CORE_PATH);
  if (!C || typeof C !== 'object') throw new Error('未导出 GameCore / module.exports');
} catch (err) {
  console.error(`[FAIL] js/core.js 加载失败: ${err?.message || err}`);
  process.exit(1);
}

/* ---------------- 测试辅助 ---------------- */

const ALL_CARDS = C.createDeck();

function card(id) {
  const c = ALL_CARDS.find((x) => x.id === id);
  if (!c) throw new Error(`未知牌 id: ${id}`);
  return c;
}

function hand(...ids) {
  return ids.map(card);
}

function ids(cards) {
  return (cards || []).map((c) => c.id);
}

function assertArr(actual, expected, msg) {
  const a = Array.from(actual || []);
  assert.equal(JSON.stringify(a), JSON.stringify(expected), msg || `expected ${JSON.stringify(expected)}, got ${JSON.stringify(a)}`);
}

function assertIds(actualCards, expectedIds, msg) {
  assertArr(ids(actualCards), expectedIds, msg);
}

/**
 * 构造确定性洗牌序列：使 startRound 洗出的牌堆从栈顶（pop）依次按 drawOrder 发出。
 * 依赖 core.shuffle 的 Fisher-Yates 顺序（i 从 51 递减到 1，j=floor(rng()*(i+1))）。
 */
function buildShuffleValues(finalDeckCards) {
  const arr = ALL_CARDS.map((c) => c.id);
  const target = finalDeckCards.map((c) => c.id);
  const values = [];
  for (let i = 51; i > 0; i--) {
    const idx = arr.indexOf(target[i]);
    if (idx < 0 || idx > i) throw new Error(`无法构造洗牌序列: i=${i}, idx=${idx}, card=${target[i]}`);
    values.push((idx + 0.5) / (i + 1));
    const tmp = arr[i];
    arr[i] = arr[idx];
    arr[idx] = tmp;
  }
  assertArr(arr, target, '洗牌辅助自检');
  return values;
}

function makeDeal({ chips = 200, personality = 'medium', bet = 20, drawOrder }) {
  const desired = drawOrder.map(card);
  const used = new Set(desired.map((c) => c.id));
  if (used.size !== desired.length) throw new Error('drawOrder 含重复牌');
  if (desired.length > 52) throw new Error('drawOrder 超过 52 张');
  const rest = ALL_CARDS.filter((c) => !used.has(c.id));
  // 栈顶（数组末尾）是 drawOrder[0]
  const finalDeck = rest.concat(desired.slice().reverse());
  const values = buildShuffleValues(finalDeck);
  let vi = 0;
  const rng = () => (vi < values.length ? values[vi++] : 0.5);
  const state = C.createGame({ chips, personality, rng });
  const res = C.startRound(state, bet);
  if (!res || !res.ok) throw new Error(`startRound 失败: ${JSON.stringify(res)}`);
  return state;
}

/** 直接构造任意阶段/手牌的测试状态（用于 §9 防御边界与决策纯函数测试） */
function rawState({
  chips = 200,
  personality = 'medium',
  bet = 20,
  player = [],
  ai = [],
  deckTop = [],       // 牌顶摸牌顺序（数组首项先摸）
  discard = [],
  phase = 'playerTurn',
  roundStartChips,
  tokenPlayer = 1,
  tokenAI = 1,
}) {
  const s = C.createGame({ chips, personality, rng: C.createRng(12345) });
  s.bet = bet;
  s.round = 1;
  s.roundStartChips = roundStartChips != null ? roundStartChips : chips;
  s.playerHand = typeof player[0] === 'string' || player.length === 0 ? player.map(card) : player;
  s.aiHand = typeof ai[0] === 'string' || ai.length === 0 ? ai.map(card) : ai;
  s.deck = deckTop.slice().reverse().map(card); // pop 顺序 = deckTop
  s.discard = discard.map(card);
  s.phase = phase;
  s.tokenPlayer = tokenPlayer;
  s.tokenAI = tokenAI;
  return s;
}

/** 用真实 startRound 开局后替换手牌并直接结算，用于筹码/赔率/破产累计测试 */
function simRound(s, bet, pIds, aIds, forceWinner = null) {
  const r = C.startRound(s, bet);
  assert.equal(r.ok, true, `startRound(${bet}) 应成功: ${JSON.stringify(r)}`);
  s.playerHand = hand(...pIds);
  s.aiHand = hand(...aIds);
  s.phase = 'aiTurn';
  C.settle(s, forceWinner);
  return s.lastResult;
}

/* ---------------- TC-01 ~ TC-10 下注与筹码 ---------------- */

test('TC-01/TC-10 下注校验、不预扣与筹码边界', () => {
  const s = C.createGame({ chips: 200, rng: C.createRng(1) });
  assert.equal(C.startRound(s, 60).reason, 'badBet');
  assert.equal(C.startRound(s, 30).reason, 'badBet');
  assert.equal(s.round, 0);
  s.chips = 15;
  assert.equal(C.startRound(s, 20).reason, 'noChips');
  assert.equal(C.startRound(s, 50).reason, 'noChips');
  const r = C.startRound(s, 10);
  assert.equal(r.ok, true);
  assert.equal(s.chips, 15, '下注不预扣');
  assert.equal(s.playerHand.length, 3);
  assert.equal(s.aiHand.length, 3);
  assert.equal(s.tokenPlayer, 1);
  assert.equal(s.tokenAI, 1);
  assert.equal(s.peekUsed, false);
  assert.equal(new Set(ids(s.playerHand).concat(ids(s.aiHand))).size, 6);

  const s2 = C.createGame({ chips: 9, rng: C.createRng(2) });
  assert.equal(C.startRound(s2, 10).reason, 'bankrupt');

  const s3 = C.createGame({ chips: 10, rng: C.createRng(3) });
  assert.equal(C.startRound(s3, 10).ok, true);
  assert.equal(s3.chips, 10);
});

test('TC-02 普通胜 1:1（小呆 17 停牌）', () => {
  const s = makeDeal({
    personality: 'easy', bet: 20,
    drawOrder: ['h10', 's10', 'd5', 'h4', 'c3', 'd3'],
  });
  assertIds(s.playerHand, ['h10', 'd5', 'c3']);
  assertIds(s.aiHand, ['s10', 'h4', 'd3']);
  assert.equal(C.handValue(s.playerHand).total, 18);
  assert.equal(C.handValue(s.aiHand).total, 17);
  C.playerStand(s);
  assert.equal(C.aiBeginTurn(s).bust, false);
  assert.equal(C.aiShouldHit(s).hit, false);
  C.aiStand(s);
  assert.equal(s.phase, 'roundOver');
  assert.equal(s.lastResult.winner, 'player');
  assert.equal(s.lastResult.totalDelta, 20);
  assert.equal(s.chips, 220);
});

test('TC-03 21 点赔率 6:5（三档注额 +1.2×）', () => {
  for (const [bet, expectedChips, expectedBase] of [[10, 212, 12], [20, 224, 24], [50, 260, 60]]) {
    const s = makeDeal({
      personality: 'easy', bet,
      drawOrder: ['h10', 's10', 'd6', 'h6', 'c5', 'd4'],
    });
    assert.equal(C.handValue(s.playerHand).total, 21);
    assert.equal(C.handValue(s.aiHand).total, 20);
    C.playerStand(s);
    C.aiBeginTurn(s);
    assert.equal(C.aiShouldHit(s).hit, false);
    C.aiStand(s);
    assert.equal(s.lastResult.winner, 'player');
    assert.equal(s.lastResult.multiplier, 1.2);
    assert.equal(s.lastResult.baseDelta, expectedBase);
    assert.equal(s.chips, expectedChips);
  }
});

test('TC-04 五龙胜 2:1', () => {
  const s = makeDeal({
    personality: 'easy', bet: 20,
    drawOrder: ['c2', 's10', 'd3', 'c6', 'h4', 'dA', 'd5', 'c4'],
  });
  assert.equal(C.handValue(s.playerHand).total, 9);
  assert.equal(C.handValue(s.aiHand).total, 17);
  const h1 = C.playerHit(s);
  assert.equal(h1.ok, true);
  assert.equal(h1.eval.total, 14);
  const h2 = C.playerHit(s);
  assert.equal(h2.eval.total, 18);
  assert.equal(h2.eval.fiveDragon, true);
  assert.equal(h2.eval.count, 5);
  C.playerStand(s);
  C.aiBeginTurn(s);
  assert.equal(C.aiShouldHit(s).hit, false);
  C.aiStand(s);
  assert.equal(s.lastResult.winner, 'player');
  assert.equal(s.lastResult.multiplier, 2);
  assert.equal(s.lastResult.baseDelta, 40);
  assert.equal(s.chips, 240);
});

test('TC-05 五龙 + 21 按 2:1 赔付', () => {
  const s = makeDeal({
    personality: 'easy', bet: 20,
    drawOrder: ['c2', 's10', 'd3', 'c6', 'h5', 'd4', 'd10', 'cA'],
  });
  C.playerHit(s);
  const h = C.playerHit(s);
  assert.equal(h.eval.total, 21);
  assert.equal(h.eval.twentyOne, true);
  assert.equal(h.eval.fiveDragon, true);
  assert.equal(h.eval.type, 'five');
  assert.equal(h.eval.count, 5);
  C.playerStand(s);
  C.aiBeginTurn(s);
  assert.equal(C.aiShouldHit(s).hit, false);
  C.aiStand(s);
  assert.equal(s.lastResult.winner, 'player');
  assert.equal(s.lastResult.multiplier, 2);
  assert.equal(s.lastResult.baseDelta, 40);
  assert.equal(s.chips, 240);
});

test('TC-06 玩家负 −B，AI 五龙+21 也只收本金', () => {
  const s = makeDeal({
    personality: 'easy', bet: 20,
    drawOrder: ['h10', 's10', 'd5', 'c6', 'c3', 'd4'],
  });
  C.playerStand(s);
  C.aiBeginTurn(s);
  assert.equal(C.aiShouldHit(s).hit, false);
  C.aiStand(s);
  assert.equal(s.lastResult.winner, 'ai');
  assert.equal(s.lastResult.baseDelta, -20);
  assert.equal(s.lastResult.multiplier, 0);
  assert.equal(s.chips, 180);

  // AI 五龙 21 胜：小呆 2,3,4 → 5 → 7 = 21（5 张）
  const s2 = makeDeal({
    personality: 'easy', bet: 20,
    drawOrder: ['h10', 'c2', 'd5', 'd3', 'c3', 'h4', 's5', 'h7'],
  });
  C.playerStand(s2);
  C.aiBeginTurn(s2);
  assert.equal(C.aiShouldHit(s2).hit, true);
  C.aiHit(s2);
  assert.equal(C.handValue(s2.aiHand).total, 14);
  assert.equal(C.aiShouldHit(s2).hit, true);
  C.aiHit(s2);
  assert.equal(C.handValue(s2.aiHand).total, 21);
  assert.equal(C.evaluateHand(s2.aiHand).fiveDragon, true);
  assert.equal(C.aiShouldHit(s2).hit, false);
  C.aiStand(s2);
  assert.equal(s2.lastResult.winner, 'ai');
  assert.equal(s2.lastResult.baseDelta, -20);
  assert.equal(s2.chips, 180);
});

test('TC-07 平局退注 0；偷看费不退', () => {
  const deal = ['h10', 's10', 'd5', 'h5', 'c3', 'd3'];
  const s = makeDeal({ personality: 'easy', bet: 20, drawOrder: deal });
  C.playerStand(s);
  C.aiBeginTurn(s);
  assert.equal(C.aiShouldHit(s).hit, false);
  C.aiStand(s);
  assert.equal(s.lastResult.winner, 'tie');
  assert.equal(s.lastResult.totalDelta, 0);
  assert.equal(s.chips, 200);

  const s2 = makeDeal({ personality: 'easy', bet: 20, drawOrder: deal });
  const pk = C.playerPeek(s2);
  assert.equal(pk.ok, true);
  assert.equal(pk.card.id, 'd3');
  assert.equal(s2.chips, 198);
  C.playerStand(s2);
  C.aiBeginTurn(s2);
  assert.equal(C.aiShouldHit(s2).hit, false);
  C.aiStand(s2);
  assert.equal(s2.lastResult.winner, 'tie');
  assert.equal(s2.lastResult.totalDelta, -2);
  assert.equal(s2.lastResult.peekDelta, -2);
  assert.equal(s2.chips, 198);
});

test('TC-08 转嫁后平局：退注但转嫁费不退', () => {
  const s = makeDeal({
    personality: 'medium', bet: 20,
    drawOrder: ['d9', 'h10', 's8', 'd4', 'c5', 'c2', 'hA'],
  });
  assert.equal(s.phase, 'playerBust');
  assert.equal(C.handValue(s.playerHand).total, 22);
  const r = C.playerTransfer(s, 2);
  assert.equal(r.ok, true);
  assert.equal(r.fee, 12);
  assert.equal(r.forcedCard.id, 'hA');
  assert.equal(C.handValue(s.aiHand).total, 17);
  assert.equal(s.lastResult.winner, 'tie');
  assert.equal(s.lastResult.transferDelta, -12);
  assert.equal(s.lastResult.totalDelta, -12);
  assert.equal(s.chips, 188);
  assert.equal(s.phase, 'roundOver');
});

test('TC-09 破产（<10）重置 200 并保留最高筹码', () => {
  const s = C.createGame({ chips: 200, rng: C.createRng(7) });
  // 普通胜 18 vs 17：+50 → 250
  let r = simRound(s, 50, ['c10', 'd5', 'h3'], ['s10', 'h4', 'd3']);
  assert.equal(r.winner, 'player');
  assert.equal(r.totalDelta, 50);
  assert.equal(s.chips, 250);
  assert.equal(s.maxChips, 250);

  for (const expected of [200, 150, 100, 50, 0]) {
    assert.equal(C.nextRound(s).ok, true);
    r = simRound(s, 50, ['c10', 'd5', 'h3'], ['s10', 'c6', 'd4']);
    assert.equal(r.winner, 'ai');
    assert.equal(s.chips, expected);
  }
  assert.equal(s.maxChips, 250);
  assert.equal(s.phase, 'roundOver');
  assert.equal(C.nextRound(s).reason, 'bankrupt');
  const reset = C.resetBankrupt(s);
  assert.equal(reset.ok, true);
  assert.equal(s.chips, 200);
  assert.equal(s.maxChips, 250);
  assert.equal(s.phase, 'betting');
  assert.equal(C.startRound(s, 10).ok, true);
});

/* ---------------- TC-11 ~ TC-15 点数、牌型、弃牌 ---------------- */

test('TC-11 A 自动取最优值（≤21 最大值）', () => {
  const v = (...hd) => C.handValue(hand(...hd));
  assert.equal(v('hA', 's7').total, 18);
  assert.equal(v('hA', 's7').soft, true);
  assert.equal(v('hA', 'sA').total, 12);
  assert.equal(v('hA', 'sA').soft, true);
  assert.equal(v('hA', 's9', 'd5').total, 15);
  assert.equal(v('hA', 's9', 'd5').soft, false);
  assert.equal(v('hA', 'sA', 'dA').total, 13);
  assert.equal(v('hA', 'sA', 'dA').soft, true);
  assert.equal(v('hA', 'sA', 'd10').total, 12);
  assert.equal(v('hA', 'sA', 'd10').soft, false);
  assert.equal(v('hA', 'sK').total, 21);
  assert.equal(v('hA', 'sK').soft, true);
});

test('TC-12 花牌=10 与爆牌边界', () => {
  const ev = (...hd) => C.evaluateHand(hand(...hd));
  assert.equal(ev('hK', 'sQ', 'dJ').total, 30);
  assert.equal(ev('hK', 'sQ', 'dJ').bust, true);
  assert.equal(ev('h10', 's9', 'd2').total, 21);
  assert.equal(ev('h10', 's9', 'd2').bust, false);
  assert.equal(ev('h10', 's9', 'd2').type, '21');
  assert.equal(ev('h10', 's9', 'd3').total, 22);
  assert.equal(ev('h10', 's9', 'd3').bust, true);
  assert.equal(ev('hK', 'sK', 'dK', 'cK', 'hQ').total, 50);
  assert.equal(ev('hK', 'sK', 'dK', 'cK', 'hQ').fiveDragon, false);
});

test('TC-13 五龙判定（≥5 张且 ≤21；6 张也算；叠 21）', () => {
  const five18 = C.evaluateHand(hand('c3', 'd3', 'h3', 's4', 'c5'));
  assert.equal(five18.total, 18);
  assert.equal(five18.fiveDragon, true);
  assert.equal(five18.twentyOne, false);
  assert.equal(five18.type, 'five');
  assert.equal(five18.multiplier, 2);

  const six9 = C.evaluateHand(hand('hA', 'dA', 'sA', 'cA', 'h2', 'd3'));
  assert.equal(six9.total, 19); // 最优：一张 A=11，其余 A=1
  assert.equal(six9.count, 6);
  assert.equal(six9.fiveDragon, true);
  assert.equal(six9.type, 'five');

  const five21 = C.evaluateHand(hand('c2', 'd3', 'h5', 'd10', 'cA'));
  assert.equal(five21.total, 21);
  assert.equal(five21.twentyOne, true);
  assert.equal(five21.fiveDragon, true);
  assert.equal(five21.type, 'five');
  assert.equal(five21.multiplier, 2);
  assert.equal(C.payoutMultiplier(five21), 2);
  assert.equal(C.payout(20, five21), 40);
  assert.equal(C.payout(10, five21), 20);

  const four21 = C.evaluateHand(hand('h10', 's6', 'd5'));
  assert.equal(four21.type, '21');
  assert.equal(C.payout(10, four21), 12);
  assert.equal(C.payout(20, four21), 24);
  assert.equal(C.payout(50, four21), 60);

  const normal18 = C.evaluateHand(hand('h10', 's5', 'd3'));
  assert.equal(C.payoutMultiplier(normal18), 1);
  assert.equal(C.payout(20, normal18), 20);

  const bust = C.evaluateHand(hand('h10', 's10', 'd5'));
  assert.equal(bust.bust, true);
  assert.equal(C.payoutMultiplier(bust), 0);

  assert.equal(C.feeFor(10), 6);
  assert.equal(C.feeFor(20), 12);
  assert.equal(C.feeFor(50), 30);
});

test('TC-15 合法弃牌、最优弃牌与并列最优', () => {
  const a = C.legalDiscards(hand('h10', 'd8', 's5', 'c2'));
  assertArr(a.legal, [0, 1, 2]);
  assertArr(a.best, [2]);
  assert.equal(a.maxRemaining, 20);
  assert.equal(a.remainingByIndex[0], 15);
  assert.equal(a.remainingByIndex[1], 17);
  assert.equal(a.remainingByIndex[2], 20);

  const b = C.legalDiscards(hand('h9', 's9', 'd5', 'c4'));
  assertArr(b.legal, [0, 1]);
  assertArr(b.best, [0, 1]);
  assert.equal(b.maxRemaining, 18);
  assert.equal(b.remainingByIndex[2], undefined);
  assert.equal(b.remainingByIndex[3], undefined);

  const c = C.legalDiscards(hand('h10', 's9', 'd8', 'c7'));
  assertArr(c.legal, []);
  assertArr(c.best, []);
  assert.equal(c.maxRemaining, -1);

  // 非法弃牌索引不改状态；省略索引自动选最优
  const s = rawState({
    chips: 200, bet: 20, phase: 'playerBust',
    player: ['h10', 'd8', 's5', 'c2'],
    ai: ['s10', 'h9', 'd4'],
    deckTop: ['h3'],
  });
  const bad = C.playerTransfer(s, 3);
  assert.equal(bad.ok, false);
  assert.equal(bad.reason, 'illegalCard');
  assert.equal(s.chips, 200);
  assert.equal(s.playerHand.length, 4);
  assert.equal(s.transfers.length, 0);
  const good = C.playerTransfer(s);
  assert.equal(good.ok, true);
  assert.equal(good.discardIndex, 2);
  assert.equal(good.discarded.id, 's5');
});

/* ---------------- TC-14 ~ TC-21 玩家爆牌处理 ---------------- */

test('TC-14 起手爆牌转嫁成功（弃牌、扣费、摊牌、强制摸牌、AI 无合法弃牌输）', () => {
  const s = makeDeal({
    personality: 'medium', bet: 20,
    drawOrder: ['h10', 'c10', 's10', 'd8', 'd5', 'h6', 's9'],
  });
  assert.equal(s.phase, 'playerBust');
  assert.equal(C.handValue(s.playerHand).total, 25);
  assert.equal(C.handValue(s.aiHand).total, 24);
  const info = C.getTransferInfo(s, 'player');
  assert.equal(info.can, true);
  assert.equal(info.fee, 12);
  assertArr(info.legal, [0, 1, 2]);
  assertArr(info.best, [2]);
  const r = C.playerTransfer(s, 2);
  assert.equal(r.ok, true);
  assert.equal(r.discarded.id, 'd5');
  assert.equal(r.fee, 12);
  assert.equal(r.forcedCard.id, 's9');
  assert.equal(r.settled, true);
  assert.equal(s.phase, 'roundOver');
  assert.equal(s.revealAI, true);
  assert.equal(C.handValue(s.aiHand).total, 33);
  assert.equal(s.aiHand.length, 4);
  assert.equal(C.evaluateHand(s.aiHand).bust, true);
  assert.equal(s.lastResult.winner, 'player');
  assert.equal(s.lastResult.baseDelta, 20);
  assert.equal(s.lastResult.transferDelta, -12);
  assert.equal(s.lastResult.totalDelta, 8);
  assert.equal(s.chips, 208);
  assert.equal(s.transfers.length, 1);
  assert.equal(s.tokenPlayer, 0);
  assertArr(ids(s.discard), ['d5']);
});

test('TC-16 筹码不足转嫁费：不能转嫁，只能认输（状态注入）', () => {
  const s = rawState({
    chips: 4, bet: 10, phase: 'playerBust',
    player: ['hK', 's9', 'd5'],
    ai: ['c10', 'd8', 'h6'],
    deckTop: ['s9'],
  });
  const info = C.getTransferInfo(s, 'player');
  assert.equal(info.can, false);
  assert.equal(info.reason, 'noChips');
  const r = C.playerTransfer(s);
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'noChips');
  assert.equal(s.chips, 4);
  assert.equal(s.playerHand.length, 3);
  assert.equal(s.transfers.length, 0);
  assert.equal(s.aiHand.length, 3);
  const c = C.playerConcede(s);
  assert.equal(c.ok, true);
  assert.equal(s.lastResult.winner, 'ai');
  // 防御性钳制：注入非法态 chips=4、bet=10 时最多扣到 0，筹码不为负
  assert.equal(s.chips, 0);
  assert.equal(s.lastResult.baseDelta, -4);
  assert.equal(s.lastResult.totalDelta, -4);
  assert.ok(s.chips < 10, '认输后筹码应 <10 触发破产');
});

test('TC-17 无合法弃牌只能认输（状态注入）', () => {
  const s = rawState({
    chips: 200, bet: 20, phase: 'playerBust',
    player: ['h10', 's9', 'd8', 'c7'],
    ai: ['s10', 'h8', 'd3'],
  });
  assertArr(C.legalDiscards(s.playerHand).legal, []);
  const info = C.getTransferInfo(s, 'player');
  assert.equal(info.can, false);
  assert.equal(info.reason, 'noDiscard');
  assert.equal(C.playerTransfer(s).reason, 'noDiscard');
  C.playerConcede(s);
  assert.equal(s.lastResult.winner, 'ai');
  assert.equal(s.lastResult.baseDelta, -20);
  assert.equal(s.chips, 180);
});

test('TC-18 令牌已用不可转嫁（状态注入）', () => {
  const s = rawState({
    chips: 200, bet: 20, phase: 'playerBust', tokenPlayer: 0,
    player: ['hK', 's9', 'd5'],
    ai: ['c10', 'd8', 'h6'],
  });
  const info = C.getTransferInfo(s, 'player');
  assert.equal(info.can, false);
  assert.equal(info.reason, 'noToken');
  assert.equal(C.playerTransfer(s).reason, 'noToken');
  C.playerConcede(s);
  assert.equal(s.chips, 180);
  assert.equal(s.lastResult.transferDelta, 0);
});

test('TC-19 认输直接判负、不扣费、不强制摸牌', () => {
  const s = makeDeal({
    personality: 'medium', bet: 20,
    drawOrder: ['hK', 'c10', 's9', 'd8', 'd5', 'h6', 'c9'],
  });
  assert.equal(s.phase, 'playerBust');
  const aiBefore = ids(s.aiHand);
  const r = C.playerConcede(s);
  assert.equal(r.ok, true);
  assert.equal(s.phase, 'roundOver');
  assert.equal(s.lastResult.winner, 'ai');
  assert.equal(s.lastResult.baseDelta, -20);
  assert.equal(s.lastResult.transferDelta, 0);
  assert.equal(s.chips, 180);
  assert.equal(s.transfers.length, 0);
  assertArr(ids(s.aiHand), aiBefore);
  assert.equal(s.discard.length, 0);
});

test('TC-20 偷看后爆牌转嫁：费用叠加、暗牌已公开、无额外影响', () => {
  const s = makeDeal({
    personality: 'medium', bet: 20,
    drawOrder: ['h10', 'c10', 's8', 'd8', 'd2', 'h6', 's5', 's9'],
  });
  assert.equal(C.handValue(s.playerHand).total, 20);
  assert.equal(C.handValue(s.aiHand).total, 24);
  const pk = C.playerPeek(s);
  assert.equal(pk.ok, true);
  assert.equal(pk.card.id, 'h6');
  assert.equal(s.chips, 198);
  assert.equal(s.revealAI, true);
  const hit = C.playerHit(s);
  assert.equal(hit.bust, true);
  assert.equal(hit.eval.total, 25);
  assert.equal(s.phase, 'playerBust');
  const tr = C.playerTransfer(s, 3);
  assert.equal(tr.ok, true);
  assert.equal(tr.discarded.id, 's5');
  assert.equal(tr.forcedCard.id, 's9');
  assert.equal(s.lastResult.winner, 'player');
  assert.equal(s.lastResult.baseDelta, 20);
  assert.equal(s.lastResult.peekDelta, -2);
  assert.equal(s.lastResult.transferDelta, -12);
  assert.equal(s.lastResult.totalDelta, 6);
  assert.equal(s.chips, 206);
});

test('TC-21 强制摸牌未爆立即停牌结算（不再加牌）', () => {
  const s = makeDeal({
    personality: 'medium', bet: 20,
    drawOrder: ['h10', 'c10', 's10', 'd6', 'd5', 'h2', 'hA', 'c9'],
  });
  assert.equal(s.phase, 'playerBust');
  const r = C.playerTransfer(s, 2);
  assert.equal(r.ok, true);
  assert.equal(r.forcedCard.id, 'hA');
  assert.equal(s.aiHand.length, 4);
  assert.equal(C.handValue(s.aiHand).total, 19);
  assert.equal(s.lastResult.winner, 'player');
  assert.equal(s.lastResult.aiEval.total, 19);
  assert.equal(s.chips, 208);
  // 第二张牌 c9 未被摸走（AI 强制摸牌后停牌，不再执行老K加牌）
  assert.equal(s.aiHand.some((c) => c.id === 'c9'), false);
  assert.equal(s.playerHand.some((c) => c.id === 'c9'), false);
});

test('TC-21b 转嫁后强制摸牌未爆：按点数判定（玩家低分应输）', () => {
  const s = makeDeal({
    personality: 'medium', bet: 20,
    drawOrder: ['h10', 'c10', 'd9', 'd8', 'c5', 'h2', 'hA'],
  });
  assert.equal(C.handValue(s.playerHand).total, 24);
  assert.equal(C.handValue(s.aiHand).total, 20);
  const r = C.playerTransfer(s, 2); // 弃 c5 剩 19
  assert.equal(r.ok, true);
  assert.equal(r.forcedCard.id, 'hA');
  assert.equal(C.handValue(s.aiHand).total, 21);
  assert.equal(s.lastResult.winner, 'ai', '玩家 19 vs AI 强制摸到 21，应判 AI 胜');
  assert.equal(s.lastResult.baseDelta, -20);
  assert.equal(s.lastResult.totalDelta, -32);
  assert.equal(s.chips, 168);
});

/* ---------------- TC-22 ~ TC-29 AI 爆牌与反甩链 ---------------- */

test('TC-22 小呆起手爆牌转嫁成功；玩家被迫爆后认输', () => {
  const s = makeDeal({
    personality: 'easy', bet: 20,
    drawOrder: ['c10', 's10', 'd6', 'h10', 'h2', 'd5', 's9'],
  });
  C.playerStand(s);
  assert.equal(s.phase, 'aiTurn');
  const begin = C.aiBeginTurn(s);
  assert.equal(begin.bust, true);
  assert.equal(s.phase, 'aiBust');
  const dec = C.aiBustDecision(s);
  assert.equal(dec.action, 'transfer');
  assert.equal(dec.reverse, false);
  assert.equal(dec.remaining, 20);
  const tr = C.aiTransfer(s);
  assert.equal(tr.ok, true);
  assert.equal(tr.discarded.id, 'd5');
  assert.equal(tr.fee, 12);
  assert.equal(tr.forcedCard.id, 's9');
  assert.equal(s.chips, 212);
  assert.equal(C.handValue(s.aiHand).total, 20);
  assert.equal(s.lastResult, null, '玩家被迫爆且可反甩时尚未结算');
  assert.equal(s.phase, 'playerForcedBust');
  assert.equal(C.handValue(s.playerHand).total, 27);
  const pInfo = C.getTransferInfo(s, 'player');
  assert.equal(pInfo.can, true);
  const c = C.playerConcede(s);
  assert.equal(c.ok, true);
  assert.equal(s.lastResult.winner, 'ai');
  assert.equal(s.lastResult.baseDelta, -20);
  assert.equal(s.lastResult.transferDelta, 12);
  assert.equal(s.lastResult.totalDelta, -8);
  assert.equal(s.chips, 192);
});

test('TC-23 小呆爆牌剩余<19 直接认输', () => {
  const s = makeDeal({
    personality: 'easy', bet: 20,
    drawOrder: ['c10', 's10', 'd6', 'd8', 'h2', 'c7'],
  });
  C.playerStand(s);
  C.aiBeginTurn(s);
  const dec = C.aiBustDecision(s);
  assert.equal(dec.action, 'concede');
  assert.equal(dec.remaining, 18);
  C.aiConcede(s);
  assert.equal(s.lastResult.winner, 'player');
  assert.equal(s.lastResult.baseDelta, 20);
  assert.equal(s.chips, 220);
});

test('TC-24 老K转嫁条件（≥17 且 ≥玩家点数）', () => {
  // A: 玩家18，AI剩19 → 转嫁
  const a = makeDeal({
    personality: 'medium', bet: 20,
    drawOrder: ['c10', 's10', 'd6', 'd9', 'h2', 'c5'],
  });
  C.playerStand(a);
  C.aiBeginTurn(a);
  const da = C.aiBustDecision(a);
  assert.equal(da.action, 'transfer');
  assert.equal(da.remaining, 19);
  assert.equal(da.bestIndex, 2);

  // B: 玩家20，AI剩18 → 不转嫁，认输
  const b = makeDeal({
    personality: 'medium', bet: 20,
    drawOrder: ['c10', 's10', 'd6', 'd8', 'h4', 'c6'],
  });
  C.playerStand(b);
  C.aiBeginTurn(b);
  const db = C.aiBustDecision(b);
  assert.equal(db.action, 'concede');
  assert.equal(db.remaining, 18);
  C.aiConcede(b);
  assert.equal(b.lastResult.winner, 'player');
  assert.equal(b.chips, 220);
});

test('TC-25 反甩两次链（玩家→老K→玩家），令牌用尽后玩家输', () => {
  const s = makeDeal({
    personality: 'medium', bet: 20,
    drawOrder: ['h10', 's10', 'd9', 'h7', 'c5', 'd5', 'h4', 's8'],
  });
  assert.equal(s.phase, 'playerBust');
  const r1 = C.playerTransfer(s, 2); // 弃 c5 剩 19，付 10
  assert.equal(r1.ok, true);
  assert.equal(s.chips, 188);
  assert.equal(r1.forcedCard.id, 'h4');
  assert.equal(s.phase, 'aiForcedBust');
  assert.equal(C.handValue(s.aiHand).total, 26);
  const d2 = C.aiBustDecision(s);
  assert.equal(d2.action, 'transfer');
  assert.equal(d2.reverse, true);
  assert.equal(d2.remaining, 21);
  assert.equal(d2.bestIndex, 2);
  const r2 = C.aiTransfer(s);
  assert.equal(r2.ok, true);
  assert.equal(r2.discarded.id, 'd5');
  assert.equal(r2.forcedCard.id, 's8');
  assert.equal(C.handValue(s.playerHand).total, 27);
  assert.equal(s.transfers.length, 2);
  assert.equal(s.tokenPlayer, 0);
  assert.equal(s.tokenAI, 0);
  assert.equal(s.lastResult.winner, 'ai');
  assert.equal(s.lastResult.baseDelta, -20);
  assert.equal(s.lastResult.transferDelta, 0);
  assert.equal(s.lastResult.totalDelta, -20);
  assert.equal(s.chips, 180);
});

test('TC-26 反甩后强制摸牌未爆：立即摊牌平局', () => {
  const s = makeDeal({
    personality: 'medium', bet: 20,
    drawOrder: ['h10', 's10', 'd9', 'h8', 'c5', 'd3', 's6', 'h2'],
  });
  const r1 = C.playerTransfer(s, 2);
  assert.equal(r1.ok, true);
  assert.equal(s.phase, 'aiForcedBust');
  assert.equal(C.handValue(s.aiHand).total, 27);
  const dec = C.aiBustDecision(s);
  assert.equal(dec.action, 'transfer');
  assert.equal(dec.remaining, 21);
  const r2 = C.aiTransfer(s);
  assert.equal(r2.ok, true);
  assert.equal(r2.forcedCard.id, 'h2');
  assert.equal(C.handValue(s.playerHand).total, 21);
  assert.equal(s.lastResult.winner, 'tie');
  assert.equal(s.lastResult.totalDelta, 0);
  assert.equal(s.chips, 200);
  assert.equal(s.phase, 'roundOver');
});

test('TC-27 小呆 70% 反甩（<0.7 反甩 / ≥0.7 忘记认输）', () => {
  const deal = ['h10', 's10', 'd9', 'd8', 'c5', 'c3', 'd10', 's8'];
  // 分支1：0.699 反甩
  const s1 = makeDeal({ personality: 'easy', bet: 20, drawOrder: deal });
  s1.rng = () => 0.699;
  C.playerTransfer(s1, 2);
  assert.equal(s1.phase, 'aiForcedBust');
  assert.equal(C.handValue(s1.aiHand).total, 31);
  assert.equal(C.getTransferInfo(s1, 'ai').maxRemaining, 21);
  const d1 = C.aiBustDecision(s1);
  assert.equal(d1.action, 'transfer');
  assert.equal(d1.reverse, true);
  assert.equal(d1.roll, 0.699);
  const t1 = C.aiTransfer(s1);
  assert.equal(t1.ok, true);
  assert.equal(t1.forcedCard.id, 's8');
  assert.equal(s1.lastResult.winner, 'ai');
  assert.equal(s1.chips, 180);

  // 边界：0.7 不满足 <0.7 → 忘记认输
  const s2 = makeDeal({ personality: 'easy', bet: 20, drawOrder: deal });
  s2.rng = () => 0.7;
  C.playerTransfer(s2, 2);
  const d2 = C.aiBustDecision(s2);
  assert.equal(d2.action, 'concede');
  assert.equal(d2.reverse, true);
  assert.equal(d2.roll, 0.7);
  C.aiConcede(s2);
  assert.equal(s2.lastResult.winner, 'player');
  assert.equal(s2.chips, 208);
});

test('TC-28 AI 被强制摸牌爆且无合法弃牌', () => {
  const s = makeDeal({
    personality: 'easy', bet: 20,
    drawOrder: ['h10', 's10', 'd9', 'h9', 'c5', 'd8', 'c7'],
  });
  const r = C.playerTransfer(s, 2);
  assert.equal(r.ok, true);
  assert.equal(r.forcedCard.id, 'c7');
  assert.equal(C.handValue(s.aiHand).total, 34);
  assertArr(C.legalDiscards(s.aiHand).legal, []);
  assert.equal(r.settled, true);
  assert.equal(s.lastResult.winner, 'player');
  assert.equal(s.lastResult.baseDelta, 20);
  assert.equal(s.chips, 208);
});

test('TC-29 AI 转嫁→玩家反甩→AI 二次被迫爆且令牌已用', () => {
  const s = makeDeal({
    personality: 'medium', bet: 20,
    drawOrder: ['c10', 's10', 'd6', 'd9', 'h2', 'c5', 's9', 'h10'],
  });
  C.playerStand(s);
  C.aiBeginTurn(s);
  const dec = C.aiBustDecision(s);
  assert.equal(dec.action, 'transfer');
  assert.equal(dec.remaining, 19);
  const a1 = C.aiTransfer(s);
  assert.equal(a1.ok, true);
  assert.equal(a1.discarded.id, 'c5');
  assert.equal(a1.forcedCard.id, 's9');
  assert.equal(s.chips, 212);
  assert.equal(s.phase, 'playerForcedBust');
  assert.equal(C.handValue(s.playerHand).total, 27);
  assert.equal(C.getTransferInfo(s, 'player').can, true);
  const p1 = C.playerTransfer(s, 3); // 弃 s9 剩 18，反甩付 10
  assert.equal(p1.ok, true);
  assert.equal(p1.reverse, true);
  assert.equal(p1.forcedCard.id, 'h10');
  assert.equal(C.handValue(s.aiHand).total, 29);
  assert.equal(s.tokenAI, 0);
  assert.equal(s.lastResult.winner, 'player');
  assert.equal(s.lastResult.baseDelta, 20);
  assert.equal(s.transfers.length, 2);
  assert.equal(s.chips, 220);
});

/* ---------------- TC-30 ~ TC-38 偷看与三档 AI ---------------- */

test('TC-30 偷看费用、揭示、次数限制与不可用状态', () => {
  const s = makeDeal({
    personality: 'medium', bet: 20,
    drawOrder: ['h10', 's10', 'd5', 'h7', 'c3', 'd4'],
  });
  const pk = C.playerPeek(s);
  assert.equal(pk.ok, true);
  assert.equal(pk.card.id, 'd4');
  assert.equal(s.chips, 198);
  assert.equal(s.peekUsed, true);
  assert.equal(s.peekedByPlayer, true);
  assert.equal(s.revealAI, true);
  assert.equal(s.peekDelta, -2);
  const again = C.playerPeek(s);
  assert.equal(again.ok, false);
  assert.equal(again.reason, 'used');
  assert.equal(s.chips, 198);
  C.playerStand(s);
  C.aiBeginTurn(s);
  assert.equal(C.aiShouldHit(s).hit, false); // 老K 21 必停
  C.aiStand(s);
  assert.equal(s.lastResult.winner, 'ai');
  assert.equal(s.lastResult.peekDelta, -2);
  assert.equal(s.lastResult.totalDelta, -22);
  assert.equal(s.chips, 178);

  // 爆牌时不能偷看
  const bustState = rawState({ chips: 200, phase: 'playerBust', player: ['hK', 's9', 'd5'], ai: ['c10', 'd8', 'h6'] });
  const pBust = C.playerPeek(bustState);
  assert.equal(pBust.ok, false);
  assert.equal(pBust.reason, 'phase');
  assert.equal(bustState.chips, 200);

  // 筹码不足 2（状态注入）
  const poor = rawState({ chips: 1, phase: 'playerTurn', player: ['h10', 's5', 'd3'], ai: ['c10', 'h7', 'd4'] });
  const pPoor = C.playerPeek(poor);
  assert.equal(pPoor.ok, false);
  assert.equal(pPoor.reason, 'poor');
  assert.equal(poor.chips, 1);
  assert.equal(poor.revealAI, false);

  // 恰好 2 筹码可偷看（状态注入）
  const exact = rawState({ chips: 2, phase: 'playerTurn', player: ['h10', 's5', 'd3'], ai: ['c10', 'h7', 'd4'] });
  assert.equal(C.playerPeek(exact).ok, true);
  assert.equal(exact.chips, 0);
});

test('TC-31 偷看改变小呆：15 停/加，14 仍加', () => {
  // 不偷看：小呆 15（5+5+5）必加，摸 7 → 22 爆，最佳剩 17<19 → 认输
  const s1 = makeDeal({
    personality: 'easy', bet: 20,
    drawOrder: ['c10', 's5', 'd6', 'h5', 'h2', 'd5', 'c7'],
  });
  assert.equal(C.handValue(s1.playerHand).total, 18);
  assert.equal(C.handValue(s1.aiHand).total, 15);
  C.playerStand(s1);
  C.aiBeginTurn(s1);
  assert.equal(C.aiShouldHit(s1).hit, true);
  C.aiHit(s1);
  assert.equal(s1.phase, 'aiBust');
  assert.equal(C.handValue(s1.aiHand).total, 22);
  const d1 = C.aiBustDecision(s1);
  assert.equal(d1.action, 'concede');
  assert.equal(d1.remaining, 17);
  C.aiConcede(s1);
  assert.equal(s1.lastResult.winner, 'player');
  assert.equal(s1.chips, 220);

  // 偷看后：小呆 15 ≥15 停牌，不消耗牌顶 c7
  const s2 = makeDeal({
    personality: 'easy', bet: 20,
    drawOrder: ['c10', 's5', 'd6', 'h5', 'h2', 'd5', 'c7'],
  });
  C.playerPeek(s2);
  assert.equal(s2.chips, 198);
  C.playerStand(s2);
  C.aiBeginTurn(s2);
  const d2 = C.aiShouldHit(s2);
  assert.equal(d2.hit, false);
  assert.equal(C.handValue(s2.aiHand).total, 15);
  C.aiStand(s2);
  assert.equal(s2.aiHand.length, 3);
  assert.equal(s2.lastResult.winner, 'player');
  assert.equal(s2.chips, 218);

  // 偷看后 14 仍加牌：10+3+A=14，摸 2 →16 停
  const s3 = makeDeal({
    personality: 'easy', bet: 20,
    drawOrder: ['c10', 's10', 'd6', 'h3', 'h2', 'dA', 'c2'],
  });
  assert.equal(C.handValue(s3.aiHand).total, 14);
  C.playerPeek(s3);
  C.playerStand(s3);
  C.aiBeginTurn(s3);
  assert.equal(C.aiShouldHit(s3).hit, true);
  const hit3 = C.aiHit(s3);
  assert.equal(hit3.ok, true);
  assert.equal(hit3.card.id, 'c2');
  assert.equal(C.handValue(s3.aiHand).total, 16);
  assert.equal(C.aiShouldHit(s3).hit, false);
  C.aiStand(s3);
  assert.equal(s3.aiHand.length, 4);
  assert.equal(s3.lastResult.winner, 'player');
  assert.equal(s3.chips, 218);
});

test('TC-32 偷看改变老K：16 未领先由加变停', () => {
  // 不偷看：老K 16 加 4 →20，停牌胜 18
  const s1 = makeDeal({
    personality: 'medium', bet: 20,
    drawOrder: ['c10', 's10', 'd6', 'h5', 'h2', 'dA', 'c4', 'd10'],
  });
  assert.equal(C.handValue(s1.playerHand).total, 18);
  assert.equal(C.handValue(s1.aiHand).total, 16);
  C.playerStand(s1);
  C.aiBeginTurn(s1);
  assert.equal(C.aiShouldHit(s1).hit, true);
  const h1 = C.aiHit(s1);
  assert.equal(h1.card.id, 'c4');
  assert.equal(C.handValue(s1.aiHand).total, 20);
  assert.equal(C.aiShouldHit(s1).hit, false);
  C.aiStand(s1);
  assert.equal(s1.lastResult.winner, 'ai');
  assert.equal(s1.chips, 180);

  // 偷看后：老K 16 未领先 → 停牌，18 胜 16
  const s2 = makeDeal({
    personality: 'medium', bet: 20,
    drawOrder: ['c10', 's10', 'd6', 'h5', 'h2', 'dA', 'c4', 'd10'],
  });
  C.playerPeek(s2);
  assert.equal(s2.chips, 198);
  C.playerStand(s2);
  C.aiBeginTurn(s2);
  assert.equal(C.aiShouldHit(s2).hit, false);
  C.aiStand(s2);
  assert.equal(s2.aiHand.length, 3);
  assert.equal(s2.aiHand.some((c) => c.id === 'c4'), false);
  assert.equal(s2.lastResult.winner, 'player');
  assert.equal(s2.chips, 218);
});

test('TC-33 读心者：平点 ≥17 停；落后安全牌>0 加牌', () => {
  // direct: 17 vs 17 平点停
  let s = rawState({
    personality: 'hard', phase: 'aiTurn',
    player: ['c10', 'd6', 'hA'],
    ai: ['s10', 'h6', 'dA'],
    deckTop: ['h2'],
  });
  assert.equal(C.handValue(s.playerHand).total, 17);
  assert.equal(C.handValue(s.aiHand).total, 17);
  let d = C.aiShouldHit(s);
  assert.equal(d.hit, false);
  assert.match(d.reason, /平点/);

  // 18 落后 19：安全牌>0 → 加 A 到 19，平点停
  const flow = makeDeal({
    personality: 'hard', bet: 20,
    drawOrder: ['c10', 's10', 'd6', 'h5', 'h3', 'c3', 'hA', 's8'],
  });
  assert.equal(C.handValue(flow.playerHand).total, 19);
  assert.equal(C.handValue(flow.aiHand).total, 18);
  C.playerStand(flow);
  C.aiBeginTurn(flow);
  assert.equal(C.aiShouldHit(flow).hit, true);
  const hit = C.aiHit(flow);
  assert.equal(hit.card.id, 'hA');
  assert.equal(C.handValue(flow.aiHand).total, 19);
  assert.equal(C.aiShouldHit(flow).hit, false);
  C.aiStand(flow);
  assert.equal(flow.aiHand.length, 4);
  assert.equal(flow.lastResult.winner, 'tie');
  assert.equal(flow.lastResult.totalDelta, 0);
  assert.equal(flow.chips, 200);

  // 16 vs 19 必加；21 必停
  s = rawState({
    personality: 'hard', phase: 'aiTurn',
    player: ['c10', 'd6', 'h3'],
    ai: ['s10', 'h4', 'd2'],
    deckTop: ['s2'],
  });
  assert.equal(C.handValue(s.aiHand).total, 16);
  assert.equal(C.aiShouldHit(s).hit, true);
  s.aiHand = hand('s10', 'h6', 'd5');
  assert.equal(C.handValue(s.aiHand).total, 21);
  assert.equal(C.aiShouldHit(s).hit, false);
});

test('TC-34 读心者安全率为 0 时停牌（自然牌序：玩家 11 张五龙+21）', () => {
  const s = makeDeal({
    personality: 'hard', bet: 20,
    drawOrder: [
      'hA', 'c10', 'dA', 'h6', 'sA', 'd3',
      'cA', 'h2', 'd2', 's2', 'c2', 's3', 'h3', 'c3',
    ],
  });
  assert.equal(C.handValue(s.aiHand).total, 19);
  const hitOrder = ['cA', 'h2', 'd2', 's2', 'c2', 's3', 'h3', 'c3'];
  for (let i = 0; i < hitOrder.length; i++) {
    const h = C.playerHit(s);
    assert.equal(h.ok, true);
    assert.equal(h.bust, false, `第 ${i + 1} 次加牌不应爆`);
    assert.equal(h.card.id, hitOrder[i]);
  }
  const evP = C.evaluateHand(s.playerHand);
  assert.equal(s.playerHand.length, 11);
  assert.equal(evP.total, 21);
  assert.equal(evP.fiveDragon, true);
  assert.equal(evP.twentyOne, true);
  assert.equal(C.safeRate(s), 0, '所有 A/2 都已公开，AI 19 无安全牌');
  const dec = C.aiShouldHit(s);
  assert.equal(s.phase, 'playerTurn');
  C.playerStand(s);
  C.aiBeginTurn(s);
  const aiDec = C.aiShouldHit(s);
  assert.equal(aiDec.hit, false);
  assert.match(aiDec.reason, /无安全牌/);
  C.aiStand(s);
  assert.equal(s.lastResult.winner, 'player');
  assert.equal(s.lastResult.multiplier, 2);
  assert.equal(s.lastResult.baseDelta, 40);
  assert.equal(s.chips, 240);
});

test('TC-35 读心者被偷看后：软 17 继续加，硬 17 按基础停', () => {
  // 软 17 不偷看：领先 16 → 停
  let s = rawState({
    personality: 'hard', phase: 'aiTurn',
    player: ['c10', 'd5', 'hA'],
    ai: ['sA', 'h5', 'dA'],
    deckTop: ['c2'],
  });
  assert.equal(C.handValue(s.aiHand).total, 17);
  assert.equal(C.handValue(s.aiHand).soft, true);
  assert.equal(C.aiShouldHit(s).hit, false);

  // 偷看后软 17 → 加 2 到 19
  const flow = makeDeal({
    personality: 'hard', bet: 20,
    drawOrder: ['c10', 'sA', 'd5', 'h5', 'hA', 'dA', 'c2'],
  });
  assert.equal(C.handValue(flow.aiHand).total, 17);
  assert.equal(C.handValue(flow.aiHand).soft, true);
  C.playerPeek(flow);
  assert.equal(flow.chips, 198);
  C.playerStand(flow);
  C.aiBeginTurn(flow);
  const dec = C.aiShouldHit(flow);
  assert.equal(dec.hit, true);
  const hit = C.aiHit(flow);
  assert.equal(hit.card.id, 'c2');
  assert.equal(C.handValue(flow.aiHand).total, 19);
  assert.equal(C.aiShouldHit(flow).hit, false);
  C.aiStand(flow);
  assert.equal(flow.lastResult.winner, 'ai');
  assert.equal(flow.chips, 178);

  // 硬 17 偷看后：仍 17>16 停牌
  const hard = makeDeal({
    personality: 'hard', bet: 20,
    drawOrder: ['c10', 's10', 'd5', 'h6', 'hA', 'dA', 'c2'],
  });
  assert.equal(C.handValue(hard.aiHand).total, 17);
  assert.equal(C.handValue(hard.aiHand).soft, false);
  C.playerPeek(hard);
  C.playerStand(hard);
  C.aiBeginTurn(hard);
  assert.equal(C.aiShouldHit(hard).hit, false);
  C.aiStand(hard);
  assert.equal(hard.aiHand.length, 3);
  assert.equal(hard.lastResult.winner, 'ai');
  assert.equal(hard.chips, 178);
});

test('TC-36 读心者转嫁 25% 阈值（25% 不转、>25% 转）与费用沉没', () => {
  const makeThresholdState = (poolIds, bet = 20) => {
    const aiIds = ['s10', 'h7', 'd7'];   // 24 点；弃 7 剩 17
    const playerIds = ['c10', 'd5', 's3']; // 18 点
    const seen = new Set([...aiIds, ...playerIds, ...poolIds]);
    const discard = ALL_CARDS.filter((c) => !seen.has(c.id)).map((c) => c.id);
    const s = rawState({
      chips: 200, personality: 'hard', bet, phase: 'aiBust',
      player: playerIds, ai: aiIds,
      deckTop: poolIds, // 概率池/未知牌放进非空牌堆（drawPool 新语义优先取牌堆组成）
      discard,          // 其余已见牌放进弃牌堆
    });
    assert.equal(s.deck.length, poolIds.length);
    assert.equal(discard.length, 52 - 6 - poolIds.length);
    assertArr(ids(C.drawPool(s)).slice().sort(), poolIds.slice().sort(), 'drawPool 应返回非空牌堆的组成');
    assertArr(ids(C.unseenCards(s)).sort(), poolIds.slice().sort());
    return s;
  };

  // 池 A {A,2,3,4}：玩家18，摸 ≥4 爆 → AI 赢 1/4 = 25%，不满足 >25% → 认输
  const a = makeThresholdState(['hA', 'h2', 'h3', 'h4']);
  const probA = C.transferWinProbability(a, 17);
  assert.equal(probA, 0.25);
  const da = C.aiBustDecision(a);
  assert.equal(da.action, 'concede');
  assert.equal(da.remaining, 17);
  assert.equal(da.winProb, 0.25);

  // 池 B {A,2,4,4}：2/4 = 50% → 转嫁
  const b = makeThresholdState(['hA', 'h2', 'h4', 's4']);
  const db = C.aiBustDecision(b);
  assert.equal(db.action, 'transfer');
  assert.equal(db.remaining, 17);
  assert.equal(db.bestIndex, 1);
  assert.equal(db.winProb, 0.5);

  // 池 C {A,2,4}：1/3 ≈ 33% → 转嫁
  const c = makeThresholdState(['hA', 'h2', 'h4']);
  const dc = C.aiBustDecision(c);
  assert.equal(dc.action, 'transfer');
  assert.ok(Math.abs(dc.winProb - 1 / 3) < 1e-9);

  // 费用沉没：不同下注档位决策不变
  for (const bet of [10, 50]) {
    const sb = makeThresholdState(['hA', 'h2', 'h4', 's4'], bet);
    const d = C.aiBustDecision(sb);
    assert.equal(d.action, 'transfer', `bet=${bet} 应转嫁`);
    assert.equal(C.feeFor(bet), bet === 10 ? 6 : 30);
  }
});

test('TC-56/R-01a 反甩回归：老K被迫摸爆 R=16 且玩家18（不满足 R≥17）仍反甩', () => {
  const s = rawState({
    personality: 'medium', bet: 20, phase: 'aiForcedBust',
    player: ['h10', 'd8'],        // 18 点
    ai: ['s10', 'c6', 'd6'],      // 22 点；弃 6 剩 16
  });
  assert.equal(C.handValue(s.playerHand).total, 18);
  assert.equal(C.handValue(s.aiHand).total, 22);
  const info = C.getTransferInfo(s, 'ai');
  assert.equal(info.can, true);
  assert.equal(info.remainingByIndex[info.best[0]], 16);
  assert.ok(16 < 17 && 16 < 18, 'R=16 既 <17 也 < 玩家 18，不满足主动转嫁阈值');
  const dec = C.aiBustDecision(s);
  assert.equal(dec.action, 'transfer');
  assert.equal(dec.reverse, true);
  assert.equal(dec.remaining, 16);
  assert.equal(dec.bestIndex, info.best[0]);
  // 实际执行反甩：AI 令牌消耗、付 fee 12 给玩家；玩家强制摸 s2 到 20 未爆→摊牌
  s.deck = hand('s2');
  s.discard = [];
  const tr = C.aiTransfer(s);
  assert.equal(tr.ok, true);
  assert.equal(tr.reverse, true);
  assert.equal(tr.fee, 12);
  assert.equal(tr.forcedCard.id, 's2');
  assert.equal(s.tokenAI, 0);
  assert.equal(C.handValue(s.aiHand).total, 16);
  assert.equal(C.handValue(s.playerHand).total, 20);
  assert.equal(s.phase, 'roundOver');
  assert.equal(s.lastResult.winner, 'player');
  assert.equal(s.chips, 232, '玩家 200 + AI 转嫁费 12 + 胜 20 = 232');
});

test('TC-57/R-01b 反甩回归：读心者被迫摸爆胜率25%≤25%仍反甩（主动爆牌仍按>25%）', () => {
  const poolIds = ['h4', 'h5', 'h6', 'h7'];
  const mk = (phase) => {
    const handIds = ['h2', 'd3', 's6', 'h10', 'c6', 'd6'];
    const seen = new Set([...handIds, ...poolIds]);
    const discard = ALL_CARDS.filter((c) => !seen.has(c.id)).map((c) => c.id);
    return rawState({
      personality: 'hard', bet: 20, phase,
      player: ['h2', 'd3', 's6'], // 11 点
      ai: ['h10', 'c6', 'd6'],    // 22 点；弃 6 剩 16
      deckTop: poolIds,           // 池：+4→15(<16,AI胜)；+5→16、+6→17、+7→18(AI负)
      discard,
    });
  };
  const s = mk('aiForcedBust');
  assert.equal(C.handValue(s.playerHand).total, 11);
  assert.equal(C.handValue(s.aiHand).total, 22);
  const info = C.getTransferInfo(s, 'ai');
  assert.equal(info.can, true);
  assert.equal(info.remainingByIndex[info.best[0]], 16);
  const prob = C.transferWinProbability(s, 16);
  assert.ok(Math.abs(prob - 0.25) < 1e-9, `期望胜率 0.25，实际 ${prob}`);
  const dec = C.aiBustDecision(s);
  assert.equal(dec.action, 'transfer');
  assert.equal(dec.reverse, true);
  assert.equal(dec.remaining, 16);
  // 同一 25% 在普通爆牌（主动转嫁）仍不满足 >25% → 认输
  const active = mk('aiBust');
  assert.ok(Math.abs(C.transferWinProbability(active, 16) - 0.25) < 1e-9);
  assert.equal(C.aiBustDecision(active).action, 'concede');
});

test('TC-58/R-01c 反甩回归：小呆 R=18<19 仍掷 70% 骰（0.1反甩 / 0.7认输，均消耗RNG）', () => {
  const make = (roll) => {
    const s = rawState({
      personality: 'easy', bet: 20, phase: 'aiForcedBust',
      player: ['h10', 'd9'],      // 19 点
      ai: ['s10', 'c8', 'd4'],    // 22 点；弃 4 剩 18
    });
    let calls = 0;
    s.rng = () => { calls++; return roll; };
    return { s, calls: () => calls };
  };
  for (const roll of [0.1, 0.7]) {
    const { s, calls } = make(roll);
    assert.equal(C.handValue(s.aiHand).total, 22);
    const info = C.getTransferInfo(s, 'ai');
    assert.equal(info.can, true);
    assert.equal(info.remainingByIndex[info.best[0]], 18);
    assert.ok(18 < 19, 'R=18 低于小呆主动转嫁阈值');
    const dec = C.aiBustDecision(s);
    assert.equal(dec.reverse, true);
    assert.equal(dec.remaining, 18);
    assert.equal(dec.roll, roll);
    assert.equal(calls(), 1, `roll=${roll} 应消耗一次 RNG`);
    assert.equal(dec.action, roll === 0.1 ? 'transfer' : 'concede');
  }
});

test('TC-59/R-02 resetBankrupt 重置双方令牌=1、roundStartChips=200、maxChips≥200', () => {
  const s = rawState({
    chips: 5, bet: 20, phase: 'roundOver',
    player: ['h10', 'd8', 'h6'], ai: ['s10', 'c6', 'd6'],
    tokenPlayer: 0, tokenAI: 0, roundStartChips: 200,
  });
  s.maxChips = 10; // 低峰值应被抬到 200
  s.discard = hand('h2');
  s.peekUsed = true;
  s.peekedByPlayer = true;
  const r = C.resetBankrupt(s);
  assert.equal(r.ok, true);
  assert.equal(s.chips, 200);
  assert.equal(s.phase, 'betting');
  assert.equal(s.bet, 0);
  assert.equal(s.tokenPlayer, 1);
  assert.equal(s.tokenAI, 1);
  assert.equal(s.roundStartChips, 200);
  assert.ok(s.maxChips >= 200);
  assert.equal(s.maxChips, 200);
  assert.equal(s.playerHand.length, 0);
  assert.equal(s.aiHand.length, 0);
  assert.equal(s.discard.length, 0);
  assert.equal(s.peekUsed, false);
  // 已有更高历史峰值时保留
  const s2 = rawState({ chips: 5, phase: 'roundOver', tokenPlayer: 0, tokenAI: 0 });
  s2.maxChips = 350;
  C.resetBankrupt(s2);
  assert.equal(s2.maxChips, 350);
  assert.equal(s2.tokenPlayer, 1);
  assert.equal(s2.tokenAI, 1);
  assert.equal(s2.roundStartChips, 200);
  assert.ok(s2.maxChips >= 200);
});

test('TC-60/R-03 牌堆空+弃牌非空：drawPool/safeRate/transferWinProbability 按弃牌堆组成', () => {
  // 46 张弃牌堆：AI 17 点 h7,c8,d2；玩家 hA,d9,c10 已占 hA 与 d2 两张安全牌
  // 安全牌 A/2/3/4 共 16 张，手牌占 2 张 → 弃牌堆中 14 张 → 安全率 14/46
  const aiIds = ['h7', 'c8', 'd2'];
  const playerIds = ['hA', 'd9', 'c10'];
  const seen = new Set([...aiIds, ...playerIds]);
  const discardIds = ALL_CARDS.filter((c) => !seen.has(c.id)).map((c) => c.id);
  const s = rawState({
    personality: 'hard', phase: 'aiTurn',
    player: playerIds, ai: aiIds,
    deckTop: [], discard: discardIds,
  });
  assert.equal(s.deck.length, 0);
  assert.equal(s.discard.length, 46);
  assert.equal(C.handValue(s.aiHand).total, 17);
  const pool = C.drawPool(s);
  assert.equal(pool.length, 46);
  assertArr(ids(pool).slice().sort(), discardIds.slice().sort());
  const sr = C.safeRate(s);
  assert.ok(Math.abs(sr - 14 / 46) < 1e-12, `安全率应为 14/46，实际 ${sr}`);
  // transferWinProbability 按弃牌堆组成：玩家 A,2=13；R=16；池中仅 s9(13+9=22爆)使 AI 胜 → 1/5
  const b = rawState({
    personality: 'hard', phase: 'aiBust',
    player: ['hA', 'd2'], ai: ['h10', 'd6'],
    deckTop: [], discard: ['s5', 'h6', 'd7', 'c8', 's9'],
  });
  assert.equal(b.deck.length, 0);
  assert.equal(C.drawPool(b).length, 5);
  const wp = C.transferWinProbability(b, 16);
  assert.ok(Math.abs(wp - 0.2) < 1e-9, `转嫁胜率应为 0.2，实际 ${wp}`);
  // 对照：牌堆非空时优先取牌堆组成，不取弃牌堆
  const c = rawState({
    personality: 'hard', phase: 'aiBust',
    player: ['hA', 'd2'], ai: ['h10', 'd6'],
    deckTop: ['s2'], discard: ['s5', 'h6', 'd7', 'c8', 's9'],
  });
  assertArr(ids(C.drawPool(c)), ['s2']);
  // 牌堆/弃牌堆均空 → 空池，安全率/胜率 0
  const e = rawState({
    personality: 'hard', phase: 'aiBust',
    player: ['hA', 'd2'], ai: ['h10', 'd6'],
  });
  assert.equal(C.drawPool(e).length, 0);
  assert.equal(C.safeRate(e), 0);
  assert.equal(C.transferWinProbability(e, 16), 0);
});

test('TC-37 老K自动弃牌取剩余最大并转嫁', () => {
  const s = makeDeal({
    personality: 'medium', bet: 20,
    drawOrder: ['c10', 's10', 'd5', 'h9', 'h2', 'c7', 'dA'],
  });
  assert.equal(C.handValue(s.playerHand).total, 17);
  assert.equal(C.handValue(s.aiHand).total, 26);
  C.playerStand(s);
  C.aiBeginTurn(s);
  const dec = C.aiBustDecision(s);
  assert.equal(dec.action, 'transfer');
  assert.equal(dec.remaining, 19);
  assert.equal(dec.bestIndex, 2);
  const tr = C.aiTransfer(s);
  assert.equal(tr.ok, true);
  assert.equal(tr.discarded.id, 'c7');
  assertArr(ids(s.aiHand.slice(0, 2)), ['s10', 'h9']);
  assert.equal(C.handValue(s.aiHand.slice(0, 2)).total, 19);
  assert.equal(tr.fee, 12);
  assert.equal(s.chips, 192);
  assert.equal(s.lastResult.winner, 'ai');
  assert.equal(s.lastResult.transferDelta, 12);
  assert.equal(s.lastResult.totalDelta, -8);
});

test('TC-38 AI 用暗牌总点数决策（暗牌 10 → 18 点停牌）', () => {
  const s = makeDeal({
    personality: 'medium', bet: 20,
    drawOrder: ['c10', 's6', 'd5', 'd2', 'h2', 'h10'],
  });
  assertIds(s.playerHand, ['c10', 'd5', 'h2']);
  assertIds(s.aiHand, ['s6', 'd2', 'h10']);
  assert.equal(C.handValue(s.playerHand).total, 17);
  assert.equal(C.handValue(s.aiHand).total, 18);
  C.playerStand(s);
  C.aiBeginTurn(s);
  const dec = C.aiShouldHit(s);
  assert.equal(dec.hit, false);
  assert.equal(dec.total, 18);
  C.aiStand(s);
  assert.equal(s.aiHand.length, 3, 'AI 不应加牌');
  assert.equal(s.lastResult.winner, 'ai');
  assert.equal(s.lastResult.aiEval.total, 18);
  assert.equal(s.chips, 180);
});

/* ---------------- TC-39 ~ TC-46 边界与状态流转 ---------------- */

test('TC-39/TC-46 新局重置令牌/偷看/手牌，下注阶段可切换对手', () => {
  const s = makeDeal({
    personality: 'easy', bet: 20,
    drawOrder: ['c10', 's10', 'd6', 'h4', 'h2', 'dA'],
  });
  assert.equal(s.phase, 'playerTurn');
  assert.equal(C.playerPeek(s).ok, true);
  assert.equal(s.chips, 198);
  assert.equal(s.peekUsed, true);
  C.settle(s); // 直接结算进入 roundOver
  assert.equal(s.phase, 'roundOver');
  assert.equal(C.nextRound(s).ok, true);
  assert.equal(s.phase, 'betting');
  assert.equal(s.playerHand.length, 0);
  assert.equal(s.aiHand.length, 0);
  assert.equal(s.revealAI, false);
  assert.equal(s.peekUsed, false);
  assert.equal(s.discard.length, 0);
  C.setPersonality(s, 'hard');
  assert.equal(s.personality, 'hard');
  assert.equal(C.startRound(s, 20).ok, true);
  assert.equal(s.round, 2);
  assert.equal(s.tokenPlayer, 1);
  assert.equal(s.tokenAI, 1);
  assert.equal(s.peekUsed, false);
  assert.equal(s.peekedByPlayer, false);
  assert.equal(s.revealAI, false);
  assert.equal(s.playerHand.length, 3);
  assert.equal(s.aiHand.length, 3);
  assert.equal(s.discard.length, 0);
  assert.equal(s.phase === 'playerTurn' || s.phase === 'playerBust', true);
});

test('TC-40 AI 起手 3 张已爆：轮到 AI 时直接进入爆牌处理', () => {
  const s = makeDeal({
    personality: 'medium', bet: 20,
    drawOrder: ['c10', 's10', 'd6', 'h9', 'h2', 'd5', 'd4'],
  });
  C.playerStand(s);
  const deckBefore = s.deck.length;
  const topBefore = s.deck[s.deck.length - 1].id;
  const begin = C.aiBeginTurn(s);
  assert.equal(begin.ok, true);
  assert.equal(begin.bust, true);
  assert.equal(s.phase, 'aiBust');
  assert.equal(s.aiHand.length, 3);
  assert.equal(s.deck.length, deckBefore, '不得先普通加牌');
  assert.equal(s.deck[s.deck.length - 1].id, topBefore);
  const dec = C.aiBustDecision(s);
  assert.equal(dec.action, 'transfer');
  assert.equal(dec.remaining, 19);
});

test('TC-41 牌堆耗尽：弃牌堆洗回继续；转嫁弃牌进入弃牌堆后可被重洗摸到', () => {
  // (a) 玩家加牌时牌堆空，弃牌堆 = 其余全部 46 张
  const s = rawState({
    chips: 200, personality: 'medium', phase: 'playerTurn',
    player: ['c2', 'd3', 'h4'], ai: ['s10', 'h6', 'd5'],
  });
  const used = new Set([...ids(s.playerHand), ...ids(s.aiHand)]);
  s.discard = ALL_CARDS.filter((c) => !used.has(c.id));
  s.deck = [];
  assert.equal(s.discard.length, 46);
  const h = C.playerHit(s);
  assert.equal(h.ok, true);
  assert.equal(s.reshuffles, 1);
  assert.equal(s.discard.length, 0);
  assert.equal(s.playerHand.length, 4);
  assert.equal(h.bust, false);
  const allAfter = ids(s.deck).concat(ids(s.discard), ids(s.playerHand), ids(s.aiHand));
  assert.equal(allAfter.length, 52);
  assert.equal(new Set(allAfter).size, 52, '洗回后不得出现重复牌');
  assert.ok(s.log.some((l) => l.text.includes('牌堆耗尽')));

  // (b) 转嫁弃牌后牌堆/弃牌均为空，强制摸牌必须重洗并摸到刚弃的牌
  const t = rawState({
    chips: 200, bet: 20, phase: 'playerBust', tokenPlayer: 1, tokenAI: 1,
    player: ['h10', 'd9', 'c5'], ai: ['s8', 'h7', 'd6'],
  });
  t.deck = [];
  t.discard = [];
  const tr = C.playerTransfer(t, 2);
  assert.equal(tr.ok, true);
  assert.equal(tr.discarded.id, 'c5');
  assert.equal(tr.forcedCard.id, 'c5');
  assert.equal(t.reshuffles, 1);
  assert.equal(t.discard.length, 0);
  assert.equal(t.aiHand.length, 4);
  assert.equal(C.handValue(t.aiHand).total, 26);
  assert.equal(t.phase, 'aiForcedBust');
});

test('TC-42 连续多次摸牌跨洗牌：全副 52 张唯一守恒', () => {
  // 全副 52 张：6 张手牌 + 牌堆顶 1 张 hA + 其余 45 张全部在弃牌堆。
  // 第 1 次摸 hA（9→10），第 2 次跨洗牌摸任意牌最多 +10（→≤20 不爆）。
  const s = rawState({
    chips: 200, personality: 'medium', phase: 'aiTurn',
    player: ['c10', 'h6', 'd5'], ai: ['c2', 'd3', 'h4'],
    deckTop: ['hA'],
  });
  const used = new Set([...ids(s.playerHand), ...ids(s.aiHand), 'hA']);
  s.deck = [card('hA')];
  s.discard = ALL_CARDS.filter((c) => !used.has(c.id));
  assert.equal(s.discard.length, 45);
  const drawn = [];
  for (let i = 0; i < 2; i++) {
    const r = C.aiHit(s);
    assert.equal(r.ok, true, `第 ${i + 1} 次 aiHit 应成功`);
    assert.equal(r.bust, false);
    drawn.push(r.card.id);
  }
  assert.equal(drawn[0], 'hA');
  assert.notEqual(drawn[1], 'hA');
  assert.equal(C.handValue(s.aiHand).total <= 21, true);
  assert.equal(s.aiHand.length, 5);
  assert.equal(s.reshuffles, 1);
  assert.equal(s.phase, 'aiTurn');
  const rest = ids(s.deck).concat(ids(s.discard));
  assert.equal(rest.length, 44); // 52 - 3 玩家手牌 - 5 AI 手牌（3+2 摸牌）
  const present = [...ids(s.aiHand), ...ids(s.playerHand), ...rest];
  assert.equal(present.length, 52);
  assert.equal(new Set(present).size, 52, '全副 52 张在 手牌+牌堆+弃牌 中唯一守恒');
});

test('TC-43 五龙与 21 点对局比较（点数低输 / 平局 0）', () => {
  const base = () => {
    const s = C.createGame({ chips: 200, personality: 'easy', rng: C.createRng(11) });
    s.round = 1; s.bet = 20; s.roundStartChips = 200; s.phase = 'aiTurn';
    return s;
  };
  // (a) 玩家五龙 20 输 AI 21：−20
  const a = base();
  a.playerHand = hand('c2', 'd3', 'h4', 's5', 'd6');
  a.aiHand = hand('s10', 'h6', 'c5');
  C.settle(a, null);
  assert.equal(C.evaluateHand(a.playerHand).fiveDragon, true);
  assert.equal(a.lastResult.winner, 'ai');
  assert.equal(a.lastResult.baseDelta, -20);
  assert.equal(a.chips, 180);

  // (b) 玩家五龙+21 对 AI 21：平局 0
  const b = base();
  b.playerHand = hand('c2', 'd3', 'h5', 'd10', 'cA');
  b.aiHand = hand('s10', 'h6', 'c5');
  C.settle(b, null);
  assert.equal(C.evaluateHand(b.playerHand).fiveDragon, true);
  assert.equal(C.handValue(b.playerHand).total, 21);
  assert.equal(b.lastResult.winner, 'tie');
  assert.equal(b.lastResult.baseDelta, 0);
  assert.equal(b.chips, 200);
});

test('TC-44 赔付按获胜方牌型；五龙不自动胜更高点数', () => {
  // (a) 玩家 21 胜 AI 五龙 20 → 按玩家 21 点 6:5，+24
  const s = makeDeal({
    personality: 'easy', bet: 20,
    drawOrder: ['c10', 's2', 'd6', 'h3', 'h5', 'd4', 's5', 'h6'],
  });
  assert.equal(C.handValue(s.playerHand).total, 21);
  assert.equal(C.handValue(s.aiHand).total, 9);
  C.playerStand(s);
  C.aiBeginTurn(s);
  assert.equal(C.aiShouldHit(s).hit, true);
  C.aiHit(s); // →14
  assert.equal(C.handValue(s.aiHand).total, 14);
  assert.equal(C.aiShouldHit(s).hit, true);
  C.aiHit(s); // →20 五龙
  const evA = C.evaluateHand(s.aiHand);
  assert.equal(evA.fiveDragon, true);
  assert.equal(evA.total, 20);
  assert.equal(C.aiShouldHit(s).hit, false);
  C.aiStand(s);
  assert.equal(s.lastResult.winner, 'player');
  assert.equal(s.lastResult.multiplier, 1.2);
  assert.equal(s.lastResult.baseDelta, 24);
  assert.equal(s.chips, 224);

  // (b) 已裁定按 §4 先比点数：玩家五龙 18 < AI 20 → AI 胜，只收本金 −20
  const b = C.createGame({ chips: 200, personality: 'easy', rng: C.createRng(12) });
  b.round = 1; b.bet = 20; b.roundStartChips = 200; b.phase = 'aiTurn';
  b.playerHand = hand('c2', 'd3', 'h4', 'd4', 's5');
  b.aiHand = hand('s10', 'h6', 'c4');
  C.settle(b, null);
  assert.equal(C.evaluateHand(b.playerHand).fiveDragon, true);
  assert.equal(C.handValue(b.playerHand).total, 18);
  assert.equal(C.handValue(b.aiHand).total, 20);
  assert.equal(b.lastResult.winner, 'ai');
  assert.equal(b.lastResult.baseDelta, -20);
  assert.equal(b.chips, 180);

  // (c) 玩家五龙 20 胜 AI 18 → 2:1，+40
  const c = makeDeal({
    personality: 'easy', bet: 20,
    drawOrder: ['c2', 's10', 'd3', 'h5', 'h4', 'c3', 's5', 'd6'],
  });
  C.playerHit(c);
  const h2 = C.playerHit(c);
  assert.equal(h2.eval.total, 20);
  assert.equal(h2.eval.fiveDragon, true);
  C.playerStand(c);
  C.aiBeginTurn(c);
  assert.equal(C.handValue(c.aiHand).total, 18);
  assert.equal(C.aiShouldHit(c).hit, false);
  C.aiStand(c);
  assert.equal(c.lastResult.winner, 'player');
  assert.equal(c.lastResult.multiplier, 2);
  assert.equal(c.lastResult.baseDelta, 40);
  assert.equal(c.chips, 240);
});

/* ---------------- 三档 AI 决策矩阵 ---------------- */

function decisionState(personality, aiIds, pIds, peeked = false) {
  const s = rawState({ personality, phase: 'aiTurn', ai: aiIds, player: pIds });
  s.peekedByPlayer = !!peeked;
  return s;
}

/** 读心者概率池状态：未知/概率池放非空 deck，其余已见牌放 discard */
function poolState(personality, aiIds, pIds, poolIds, peeked = false) {
  const seen = new Set([...aiIds, ...pIds, ...poolIds]);
  const discard = ALL_CARDS.filter((c) => !seen.has(c.id)).map((c) => c.id);
  const s = rawState({ personality, phase: 'aiTurn', ai: aiIds, player: pIds, deckTop: poolIds, discard });
  s.peekedByPlayer = !!peeked;
  return s;
}

test('AI 小呆决策矩阵：15/16 基础；偷看后 14/15', () => {
  const P18 = ['c10', 'd6', 'h2'];
  let s = decisionState('easy', ['s10', 'h4', 'dA'], P18); // 15
  assert.equal(C.handValue(s.aiHand).total, 15);
  assert.equal(C.aiShouldHit(s).hit, true);
  s = decisionState('easy', ['s10', 'h5', 'dA'], P18); // 16
  assert.equal(C.handValue(s.aiHand).total, 16);
  assert.equal(C.aiShouldHit(s).hit, false);
  s = decisionState('easy', ['s10', 'h3', 'dA'], P18); // 14
  assert.equal(C.handValue(s.aiHand).total, 14);
  assert.equal(C.aiShouldHit(s).hit, true);

  s = decisionState('easy', ['s10', 'h4', 'dA'], P18, true); // 15 peeked
  assert.equal(C.aiShouldHit(s).hit, false);
  s = decisionState('easy', ['s10', 'h3', 'dA'], P18, true); // 14 peeked
  assert.equal(C.aiShouldHit(s).hit, true);
  s = decisionState('easy', ['s10', 'h5', 'dA'], P18, true); // 16 peeked
  assert.equal(C.aiShouldHit(s).hit, false);
});

test('AI 老K决策矩阵：基础、领先/落后/平点与偷看修正', () => {
  const P = {
    15: ['c10', 'd4', 'hA'],
    16: ['c10', 'd5', 'hA'],
    17: ['c10', 'd6', 'hA'],
    18: ['c10', 'd6', 'h2'],
    19: ['c10', 'd6', 'h3'],
    20: ['c10', 'd6', 'h4'],
    21: ['c10', 'd6', 'h5'],
  };
  // 16 vs 18：加；偷看后停
  let s = decisionState('medium', ['s10', 'h5', 'dA'], P[18]);
  assert.equal(C.handValue(s.aiHand).total, 16);
  assert.equal(C.aiShouldHit(s).hit, true);
  assert.equal(C.aiShouldHit(decisionState('medium', ['s10', 'h5', 'dA'], P[18], true)).hit, false);
  // 16 领先 15：基础≤16 仍加；偷看仅未领先时提前停
  assert.equal(C.aiShouldHit(decisionState('medium', ['s10', 'h5', 'dA'], P[15], true)).hit, true);
  // 17 vs 16 领先停；17 vs 17 平点加；17 vs 18 落后加
  s = decisionState('medium', ['s10', 'h6', 'dA'], P[16]);
  assert.equal(C.handValue(s.aiHand).total, 17);
  assert.equal(C.aiShouldHit(s).hit, false);
  assert.equal(C.aiShouldHit(decisionState('medium', ['s10', 'h6', 'dA'], P[17])).hit, true);
  assert.equal(C.aiShouldHit(decisionState('medium', ['s10', 'h6', 'dA'], P[17], true)).hit, false);
  assert.equal(C.aiShouldHit(decisionState('medium', ['s10', 'h6', 'dA'], P[18])).hit, true);
  assert.equal(C.aiShouldHit(decisionState('medium', ['s10', 'h6', 'dA'], P[18], true)).hit, false);
  // 18/19 落后加；19 平点加（<20）；偷看后停；20 平/落后停；21 必停
  assert.equal(C.aiShouldHit(decisionState('medium', ['s10', 'h5', 'd3'], P[19])).hit, true);
  assert.equal(C.aiShouldHit(decisionState('medium', ['s10', 'h5', 'd3'], P[19], true)).hit, false);
  s = decisionState('medium', ['s10', 'h6', 'd3'], P[19]);
  assert.equal(C.handValue(s.aiHand).total, 19);
  assert.equal(C.aiShouldHit(s).hit, true);
  assert.equal(C.aiShouldHit(decisionState('medium', ['s10', 'h6', 'd3'], P[19], true)).hit, false);
  assert.equal(C.aiShouldHit(decisionState('medium', ['s10', 'h6', 'd4'], P[20])).hit, false);
  assert.equal(C.aiShouldHit(decisionState('medium', ['s10', 'h6', 'd3'], P[20])).hit, true);
  assert.equal(C.aiShouldHit(decisionState('medium', ['s10', 'h6', 'd5'], P[21])).hit, false);
});

test('AI 读心者决策矩阵：基础、平点、安全率、偷看软17', () => {
  // 16 必加；21 必停
  let s = decisionState('hard', ['s10', 'h4', 'd2'], ['c10', 'd6', 'h3']); // 16 vs 19
  assert.equal(C.handValue(s.aiHand).total, 16);
  assert.equal(C.aiShouldHit(s).hit, true);
  s = decisionState('hard', ['s10', 'h6', 'd5'], ['c10', 'd6', 'h5']); // 21 vs 21
  assert.equal(C.aiShouldHit(s).hit, false);
  // 17 领先 16 → 停；17 平 17 → 停；17 落后 18 → 加（安全率>0）
  s = decisionState('hard', ['s10', 'h6', 'dA'], ['c10', 'd5', 'hA']);
  assert.equal(C.handValue(s.aiHand).total, 17);
  assert.equal(C.aiShouldHit(s).hit, false);
  s = decisionState('hard', ['s10', 'h6', 'dA'], ['c10', 'd6', 'hA']);
  assert.equal(C.aiShouldHit(s).hit, false);
  s = poolState('hard', ['s10', 'h6', 'dA'], ['c10', 'd6', 'h2'], ['s2', 'h3']); // 17 vs 18，牌堆池 2/3 安全
  assert.equal(C.handValue(s.aiHand).total, 17);
  assert.equal(C.handValue(s.playerHand).total, 18);
  assert.equal(C.safeRate(s), 1);
  assert.equal(C.aiShouldHit(s).hit, true);
  // 18 平 18 停
  s = decisionState('hard', ['s10', 'h5', 'd3'], ['c10', 'd6', 'h2']);
  assert.equal(C.handValue(s.aiHand).total, 18);
  assert.equal(C.aiShouldHit(s).hit, false);
  // 偷看后软 17（领先 16 仍加）/ 硬 17（停）
  const soft = decisionState('hard', ['sA', 'h5', 'dA'], ['c10', 'd5', 'hA'], true);
  assert.equal(C.handValue(soft.aiHand).soft, true);
  assert.equal(C.handValue(soft.aiHand).total, 17);
  assert.equal(C.aiShouldHit(soft).hit, true);
  const softNoPeek = decisionState('hard', ['sA', 'h5', 'dA'], ['c10', 'd5', 'hA'], false);
  assert.equal(C.aiShouldHit(softNoPeek).hit, false);
  const hard = decisionState('hard', ['s10', 'h6', 'dA'], ['c10', 'd5', 'hA'], true);
  assert.equal(C.handValue(hard.aiHand).soft, false);
  assert.equal(C.aiShouldHit(hard).hit, false);
});

test('TC-68 平衡调参显式断言：初始 200 / 21点 6:5 / 转嫁费 ceil(3B/5) / 偷看 2 / 五龙 2:1', () => {
  assert.equal(C.PEEK_COST, 2);
  const s = C.createGame({ rng: C.createRng(99) });
  assert.equal(s.chips, 200);
  assert.equal(s.maxChips, 200);
  assert.equal(s.roundStartChips, 200);

  assert.equal(C.feeFor(10), 6);
  assert.equal(C.feeFor(20), 12);
  assert.equal(C.feeFor(50), 30);

  // 21 点 6:5：下注 10/20/50 净 +12/+24/+60
  for (const [bet, delta] of [[10, 12], [20, 24], [50, 60]]) {
    const g = makeDeal({
      personality: 'easy', bet,
      drawOrder: ['h10', 's10', 'd6', 'h6', 'c5', 'd4'],
    });
    assert.equal(C.handValue(g.playerHand).total, 21);
    assert.equal(C.handValue(g.aiHand).total, 20);
    C.playerStand(g);
    C.aiBeginTurn(g);
    assert.equal(C.aiShouldHit(g).hit, false);
    C.aiStand(g);
    assert.equal(g.lastResult.winner, 'player');
    assert.equal(g.lastResult.multiplier, 1.2);
    assert.equal(g.lastResult.baseDelta, delta);
    assert.equal(g.lastResult.totalDelta, delta);
    assert.equal(g.chips, 200 + delta);
  }

  // 五龙仍 2:1；普通胜仍 1:1
  const five = C.evaluateHand(hand('c2', 'd3', 'h5', 'd10', 'cA'));
  assert.equal(five.fiveDragon, true);
  assert.equal(C.payoutMultiplier(five), 2);
  assert.equal(C.payout(20, five), 40);
  assert.equal(C.payoutMultiplier(C.evaluateHand(hand('h10', 's5', 'd3'))), 1);

  // 破产重置回 200，并把低于 200 的最高筹码抬到 200
  const b = rawState({ chips: 5, phase: 'roundOver' });
  b.maxChips = 10;
  assert.equal(C.resetBankrupt(b).ok, true);
  assert.equal(b.chips, 200);
  assert.equal(b.maxChips, 200);
  assert.ok(b.roundStartChips >= 200);
});

/* ---------------- 汇总 ---------------- */

log('');
log(`汇总: passed=${results.passed} failed=${results.failed} pending=${results.pending} notes=${results.notes.length}`);
if (results.failures.length) {
  log('失败项:');
  for (const f of results.failures) log(`  - ${f.name}: ${f.message}`);
}
if (results.notes.length) {
  log('备注:');
  for (const n of results.notes) log(`  - ${n}`);
}
if (results.failed > 0) process.exit(1);
if (results.pending > 0 && STRICT) process.exit(2);
process.exit(0);
