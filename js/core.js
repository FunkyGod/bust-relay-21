/*
 * 《21点：爆点转嫁》核心规则逻辑（无 DOM / 无 UI 依赖，可同时在浏览器与 Node 中运行）
 * 权威规则来源：docs/GDD.md
 *
 * 浏览器：window.GameCore
 * Node  ：module.exports
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.GameCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var SUITS = ['h', 'd', 's', 'c']; // 红桃 ♥ / 方块 ♦ / 黑桃 ♠ / 梅花 ♣
  var RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  var SUIT_SYMBOL = { h: '♥', d: '♦', s: '♠', c: '♣' };
  var SUIT_NAME = { h: '红桃', d: '方块', s: '黑桃', c: '梅花' };
  var SUIT_COLOR = { h: '#ff4d6d', d: '#ff4d6d', s: '#f4efe1', c: '#f4efe1' };
  var BET_OPTIONS = [10, 20, 50];
  var PEEK_COST = 2;

  var PERSONALITIES = {
    easy: {
      id: 'easy',
      name: '小呆',
      title: '简单',
      desc: '憨憨的新手：点数≤15 必加牌；被偷看后≤14 就加；弃牌后≥19 才敢转嫁；反甩 70% 概率（30% 忘记）。',
      hitLines: ['小呆挠了挠头…', '小呆掰着手指算了算…', '小呆挠了挠头，又要了一张。'],
      standLines: ['小呆：不、不要了！', '小呆松了口气，停牌。'],
      peekReact: '咦？你、你干嘛偷看我的牌…',
      transferLine: '小呆：这牌太烫了，给你给你！',
      concedeLine: '小呆：呜…我认输。',
      reverseLine: '小呆：啊！我想起来了，反甩！',
      reverseForgetLine: '小呆：糟糕，忘了还能反甩…'
    },
    medium: {
      id: 'medium',
      name: '老K',
      title: '普通',
      desc: '稳健的老手：≤16 加牌、≥17 看局势；领先就停、不领先继续压；弃牌后≥17 且不低于你才转嫁；必定反甩。',
      hitLines: ['老K敲了敲桌面。', '老K眯起眼，敲了敲桌面。'],
      standLines: ['老K：就到这里。', '老K把牌一扣，停牌。'],
      peekReact: '哼，看见底牌也赢不了我。',
      transferLine: '老K：烫手山芋，还是你来接。',
      concedeLine: '老K：这局算你的。',
      reverseLine: '老K：想甩给我？原样奉还！'
    },
    hard: {
      id: 'hard',
      name: '读心者',
      title: '困难',
      desc: '算牌的怪才：按已见牌算下一张安全率；落后时只要有安全牌就追；被偷看后软 17 反而继续压；估算对手直接输率（未计反甩）>25% 才转嫁；必定反甩。',
      hitLines: ['读心者盯着你…', '读心者盯着你的眼睛，缓缓抬手…'],
      standLines: ['读心者：我已经看见了结局。', '读心者合上眼，停牌。'],
      peekReact: '……有意思，你看见了我的底牌。',
      transferLine: '读心者：这张牌，早该属于你。',
      concedeLine: '读心者：……算漏了一步。',
      reverseLine: '读心者：因果循环，还给你。'
    }
  };

  /* ---------------- 随机数 ---------------- */

  // mulberry32：可注入种子的确定性 RNG（测试用）
  function createRng(seed) {
    var a = (seed >>> 0) || 0x9e3779b9;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* ---------------- 牌组 ---------------- */

  function createDeck() {
    var deck = [];
    for (var s = 0; s < SUITS.length; s++) {
      for (var r = 0; r < RANKS.length; r++) {
        var suit = SUITS[s];
        var rank = RANKS[r];
        deck.push({ suit: suit, rank: rank, id: suit + rank });
      }
    }
    return deck;
  }

  function shuffle(arr, rng) {
    var rand = rng || Math.random;
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(rand() * (i + 1));
      var tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  function cardValue(card) {
    if (!card) return 0;
    var r = card.rank;
    if (r === 'A') return 11;
    if (r === 'J' || r === 'Q' || r === 'K') return 10;
    return parseInt(r, 10) || 0;
  }

  function cardLabel(card) {
    if (!card) return '?';
    // 使用中文花色名，避免依赖系统符号字体
    return (SUIT_NAME[card.suit] || '') + card.rank;
  }

  /* ---------------- 点数与牌型 ---------------- */

  // 返回 { total, soft, aces(按 11 计的 A 数) }
  // A 自动取 1 或 11 中最有利的值：总点数取 ≤21 的最大值；若怎么都 >21 则为爆牌（返回最小可能值 >21）
  function handValue(cards) {
    var total = 0;
    var aces = 0;
    cards = cards || [];
    for (var i = 0; i < cards.length; i++) {
      var v = cardValue(cards[i]);
      total += v;
      if (v === 11) aces++;
    }
    var softAces = aces;
    while (total > 21 && softAces > 0) {
      total -= 10;
      softAces--;
    }
    return { total: total, soft: softAces > 0, aces: softAces };
  }

  function evaluateHand(cards) {
    var hv = handValue(cards);
    var len = (cards || []).length;
    var bust = hv.total > 21;
    var fiveDragon = len >= 5 && !bust;
    var twentyOne = hv.total === 21;
    var type = 'normal';
    if (bust) type = 'bust';
    else if (fiveDragon) type = 'five';
    else if (twentyOne) type = '21';
    var multiplier = 0;
    if (type === 'normal') multiplier = 1;
    else if (type === '21') multiplier = 1.2; // 21点 6:5 赔付（净赢利 1.2×下注）
    else if (type === 'five') multiplier = 2;
    return {
      total: hv.total,
      soft: hv.soft,
      bust: bust,
      fiveDragon: fiveDragon,
      twentyOne: twentyOne,
      type: type,
      multiplier: multiplier,
      count: len
    };
  }

  function isBust(cards) {
    return handValue(cards).total > 21;
  }

  function hasFiveDragon(cards) {
    return (cards || []).length >= 5 && handValue(cards).total <= 21;
  }

  // 获胜方牌型对应净赢利倍数：普通 1、21点 1.2（6:5）、五龙 2（五龙与 21 重叠按五龙）
  function payoutMultiplier(cardsOrEval) {
    var ev = cardsOrEval && typeof cardsOrEval === 'object' && 'type' in cardsOrEval
      ? cardsOrEval
      : evaluateHand(cardsOrEval);
    if (ev.bust) return 0;
    if (ev.fiveDragon) return 2;
    if (ev.twentyOne) return 1.2;
    return 1;
  }

  // 庄家视角的赔率（仅玩家胜时使用），返回净赢利整数（下注 10→+12、20→+24、50→+60）
  function payout(bet, cardsOrEval) {
    var mult = payoutMultiplier(cardsOrEval);
    return Math.round(bet * mult);
  }

  // 转嫁费 = ceil(下注 × 3/5)（60%，向上取整）：下注 10→6、20→12、50→30
  function feeFor(bet) {
    return Math.ceil((bet * 3) / 5 - 1e-9);
  }

  /* ---------------- 弃牌 / 转嫁条件 ---------------- */

  // 合法弃牌：弃 1 张后剩余手牌点数 ≤21；返回 { legal:[idx], best:[idx], remainingByIndex }
  function legalDiscards(hand) {
    var legal = [];
    var remainingByIndex = {};
    var maxRem = -1;
    hand = hand || [];
    for (var i = 0; i < hand.length; i++) {
      var rest = hand.slice(0, i).concat(hand.slice(i + 1));
      var v = handValue(rest);
      if (v.total <= 21) {
        legal.push(i);
        remainingByIndex[i] = v.total;
        if (v.total > maxRem) maxRem = v.total;
      }
    }
    var best = [];
    if (maxRem >= 0) {
      for (var k = 0; k < legal.length; k++) {
        if (remainingByIndex[legal[k]] === maxRem) best.push(legal[k]);
      }
    }
    return { legal: legal, best: best, remainingByIndex: remainingByIndex, maxRemaining: maxRem };
  }

  function getTransferInfo(state, who) {
    who = who || 'player';
    var hand = who === 'player' ? state.playerHand : state.aiHand;
    var ev = evaluateHand(hand);
    var token = who === 'player' ? state.tokenPlayer : state.tokenAI;
    var fee = feeFor(state.bet);
    var affordable = who === 'player' ? state.chips >= fee : true; // AI 视为总能支付
    var disc = legalDiscards(hand);
    var can = true;
    var reason = '';
    if (!ev.bust) { can = false; reason = 'notBust'; }
    else if (token <= 0) { can = false; reason = 'noToken'; }
    else if (!affordable) { can = false; reason = 'noChips'; }
    else if (disc.legal.length === 0) { can = false; reason = 'noDiscard'; }
    return {
      who: who,
      can: can,
      reason: reason,
      bust: ev.bust,
      total: ev.total,
      fee: fee,
      token: token,
      affordable: affordable,
      chips: state.chips,
      legal: disc.legal,
      best: disc.best,
      remainingByIndex: disc.remainingByIndex,
      maxRemaining: disc.maxRemaining
    };
  }

  /* ---------------- 日志与筹码 ---------------- */

  function addLog(state, text, kind) {
    if (!state.log) state.log = [];
    state.logSeq = (state.logSeq || 0) + 1;
    state.log.push({ id: state.logSeq, text: text, kind: kind || 'sys', round: state.round });
    if (state.log.length > 400) state.log.splice(0, state.log.length - 400);
    return state.log[state.log.length - 1];
  }

  function updateMaxChips(state) {
    if (state.chips > state.maxChips) state.maxChips = state.chips;
  }

  function adjustChips(state, delta) {
    state.chips += delta;
    updateMaxChips(state);
  }

  /* ---------------- 游戏状态 ---------------- */

  function createGame(opts) {
    opts = opts || {};
    var startChips = opts.chips != null ? opts.chips : 200;
    var state = {
      chips: startChips,
      maxChips: startChips,
      round: 0,
      bet: 0,
      phase: 'betting', // betting | playerTurn | playerBust | aiTurn | aiBust | aiForcedBust | playerForcedBust | roundOver
      personality: opts.personality || 'medium',
      rng: opts.rng || Math.random,
      deck: createDeck(),
      discard: [],
      playerHand: [],
      aiHand: [],
      hiddenIndex: 2,          // AI 第 3 张（索引 2）为暗牌
      revealAI: false,         // 暗牌永久揭示（偷看 / 转嫁 / 摊牌）
      peekUsed: false,
      peekedByPlayer: false,   // AI 是否察觉被偷看
      tokenPlayer: 1,
      tokenAI: 1,
      stoodPlayer: false,
      stoodAI: false,
      roundStartChips: startChips,
      roundDelta: 0,
      peekDelta: 0,
      transferDelta: 0,
      transfers: [],
      lastResult: null,
      log: [],
      logSeq: 0,
      stats: { wins: 0, losses: 0, ties: 0 },
      reshuffles: 0
    };
    return state;
  }

  function setPersonality(state, personality) {
    // 仅下注阶段可切换对手，避免对局中途变更 AI 策略
    if (state.phase !== 'betting') return state.personality;
    if (PERSONALITIES[personality]) state.personality = personality;
    return state.personality;
  }

  function drawCard(state) {
    if (!state.deck.length) {
      if (state.discard.length) {
        var recycled = state.discard.splice(0, state.discard.length);
        state.deck = shuffle(recycled, state.rng);
        state.reshuffles++;
        addLog(state, '牌堆耗尽，弃牌堆洗回牌堆继续。', 'sys');
      } else {
        // 极端兜底：用未在手中的牌重建牌堆
        var used = {};
        state.playerHand.concat(state.aiHand).forEach(function (c) { used[c.id] = true; });
        state.deck = shuffle(createDeck().filter(function (c) { return !used[c.id]; }), state.rng);
        if (!state.deck.length) return null;
      }
    }
    return state.deck.pop();
  }

  function removeAt(arr, idx) {
    return arr.splice(idx, 1)[0];
  }

  /* ---------------- 开局 ---------------- */

  function startRound(state, bet) {
    if (state.phase !== 'betting') return { ok: false, reason: 'phase' };
    if (BET_OPTIONS.indexOf(bet) === -1) return { ok: false, reason: 'badBet' };
    if (state.chips < 10) return { ok: false, reason: 'bankrupt' };
    if (state.chips < bet) return { ok: false, reason: 'noChips' };

    state.round++;
    state.bet = bet;
    state.deck = shuffle(createDeck(), state.rng);
    state.discard = [];
    state.playerHand = [];
    state.aiHand = [];
    state.hiddenIndex = 2;
    state.revealAI = false;
    state.peekUsed = false;
    state.peekedByPlayer = false;
    state.tokenPlayer = 1;
    state.tokenAI = 1;
    state.stoodPlayer = false;
    state.stoodAI = false;
    state.roundStartChips = state.chips;
    state.roundDelta = 0;
    state.peekDelta = 0;
    state.transferDelta = 0;
    state.transfers = [];
    state.lastResult = null;
    state.phase = 'playerTurn';

    // 轮流发 3 张：玩家一张、AI 一张……
    for (var i = 0; i < 3; i++) {
      state.playerHand.push(drawCard(state));
      state.aiHand.push(drawCard(state));
    }

    var p = state.personality ? PERSONALITIES[state.personality] : null;
    addLog(state, '—— 第 ' + state.round + ' 局开始 · 下注 ' + bet + ' · 对手 ' + (p ? p.name + '（' + p.title + '）' : '') + ' ——', 'sys');

    var pev = evaluateHand(state.playerHand);
    if (pev.bust) {
      state.phase = 'playerBust';
      addLog(state, '起手 3 张即爆牌（' + pev.total + ' 点）！请选择弃牌转嫁或认输。', 'bad');
    } else {
      addLog(state, '发牌完成，你的回合。', 'player');
    }
    return { ok: true, phase: state.phase, playerEval: pev };
  }

  // 从 roundOver 回到下注阶段（筹码不足 10 时返回失败）
  function nextRound(state) {
    if (state.phase !== 'roundOver') return { ok: false, reason: 'phase' };
    if (state.chips < 10) return { ok: false, reason: 'bankrupt' };
    state.phase = 'betting';
    state.bet = 0;
    state.deck = createDeck();
    state.discard = [];
    state.playerHand = [];
    state.aiHand = [];
    state.revealAI = false;
    state.peekUsed = false;
    state.peekedByPlayer = false;
    state.tokenPlayer = 1;
    state.tokenAI = 1;
    state.stoodPlayer = false;
    state.stoodAI = false;
    state.transfers = [];
    state.roundDelta = 0;
    state.peekDelta = 0;
    state.transferDelta = 0;
    state.lastResult = null;
    return { ok: true, phase: state.phase };
  }

  // 破产重置：筹码恢复 200，保留最高筹码记录与局数
  function resetBankrupt(state) {
    state.chips = 200;
    state.phase = 'betting';
    state.bet = 0;
    state.deck = createDeck();
    state.discard = [];
    state.playerHand = [];
    state.aiHand = [];
    state.revealAI = false;
    state.peekUsed = false;
    state.peekedByPlayer = false;
    state.tokenPlayer = 1;
    state.tokenAI = 1;
    state.stoodPlayer = false;
    state.stoodAI = false;
    state.roundStartChips = state.chips;
    state.maxChips = Math.max(state.maxChips || 0, 200);
    state.transfers = [];
    state.roundDelta = 0;
    state.peekDelta = 0;
    state.transferDelta = 0;
    state.lastResult = null;
    addLog(state, '筹码重置为 200，重新开始！（最高筹码 ' + state.maxChips + ' 保留）', 'good');
    return { ok: true, chips: state.chips };
  }

  /* ---------------- 玩家行动 ---------------- */

  function playerHit(state) {
    if (state.phase !== 'playerTurn') return { ok: false, reason: 'phase' };
    var card = drawCard(state);
    if (!card) return { ok: false, reason: 'noCard' };
    state.playerHand.push(card);
    var ev = evaluateHand(state.playerHand);
    addLog(state, '你加牌：' + cardLabel(card) + '，当前 ' + ev.total + ' 点。', 'player');
    if (ev.bust) {
      state.phase = 'playerBust';
      addLog(state, '爆牌！(' + ev.total + ' 点) 弃一张牌付转嫁费，或认输。', 'bad');
    } else if (ev.fiveDragon) {
      addLog(state, '五龙！' + ev.count + ' 张牌 ' + ev.total + ' 点，获胜按 2:1 赔付！', 'good');
    } else if (ev.twentyOne) {
      addLog(state, '21 点！停牌后若获胜按 6:5（+1.2×）赔付。', 'good');
    } else if (ev.soft) {
      addLog(state, '（软 ' + ev.total + '：A 按 11 计算）', 'sys');
    }
    return { ok: true, card: card, eval: ev, bust: ev.bust, phase: state.phase };
  }

  function playerStand(state) {
    if (state.phase !== 'playerTurn') return { ok: false, reason: 'phase' };
    state.stoodPlayer = true;
    var ev = evaluateHand(state.playerHand);
    addLog(state, '你停牌（' + ev.total + ' 点' + (ev.fiveDragon ? ' · 五龙' : ev.twentyOne ? ' · 21点' : '') + '）。', 'player');
    state.phase = 'aiTurn';
    return { ok: true, phase: state.phase };
  }

  function playerPeek(state) {
    if (state.phase !== 'playerTurn') return { ok: false, reason: 'phase' };
    if (state.peekUsed) return { ok: false, reason: 'used' };
    if (state.chips < PEEK_COST) return { ok: false, reason: 'poor' };
    state.peekUsed = true;
    state.peekedByPlayer = true;
    state.revealAI = true;
    adjustChips(state, -PEEK_COST);
    state.roundDelta -= PEEK_COST;
    state.peekDelta -= PEEK_COST;
    var hidden = state.aiHand[state.hiddenIndex];
    addLog(state, '你支付 ' + PEEK_COST + ' 筹码偷看暗牌：' + cardLabel(hidden) + '。对手已察觉。', 'peek');
    return { ok: true, card: hidden, cost: PEEK_COST, chips: state.chips, phase: state.phase };
  }

  // 玩家发起转嫁 / 反甩；discardIndex 省略时自动取最优弃牌（剩余点数最大）
  function playerTransfer(state, discardIndex) {
    if (state.phase !== 'playerBust' && state.phase !== 'playerForcedBust') return { ok: false, reason: 'phase' };
    var info = getTransferInfo(state, 'player');
    if (!info.can) return { ok: false, reason: info.reason || 'cannot' };
    var idx = discardIndex == null ? info.best[0] : discardIndex;
    if (info.legal.indexOf(idx) === -1) return { ok: false, reason: 'illegalCard' };

    var reverse = state.phase === 'playerForcedBust';
    var wasRevealed = state.revealAI;
    var discarded = removeAt(state.playerHand, idx);
    state.discard.push(discarded);

    var fee = info.fee;
    adjustChips(state, -fee);
    state.roundDelta -= fee;
    state.transferDelta -= fee;
    state.tokenPlayer = 0;
    state.transfers.push({ by: 'player', fee: fee, card: discarded, reverse: reverse });
    state.revealAI = true;
    var me = PERSONALITIES[state.personality];
    addLog(state, '你' + (reverse ? '反甩' : '转嫁') + '：弃掉 ' + cardLabel(discarded) + '，支付转嫁费 ' + fee + '。双方摊牌！', 'transfer');

    // 对手被强制摸 1 张并停牌
    var forced = drawCard(state);
    if (forced) state.aiHand.push(forced);
    state.stoodAI = true;
    var evA = evaluateHand(state.aiHand);
    addLog(state, me.name + ' 被强制摸牌：' + (forced ? cardLabel(forced) : '无牌') + '。', 'ai');

    var out = {
      ok: true,
      discarded: discarded,
      discardIndex: idx,
      fee: fee,
      reverse: reverse,
      revealedNow: !wasRevealed,
      forcedCard: forced,
      aiEval: evA,
      phase: state.phase,
      settled: false
    };

    if (evA.bust) {
      addLog(state, me.name + ' 爆牌了（' + evA.total + ' 点）！', 'bad');
      var aiInfo = getTransferInfo(state, 'ai');
      if (aiInfo.can) {
        state.phase = 'aiForcedBust';
        out.phase = state.phase;
        return out;
      }
      addLog(state, me.name + ' 无法反甩，输掉本局。', 'bad');
      settle(state, 'player');
      out.settled = true;
      out.phase = state.phase;
      return out;
    }

    settle(state, null);
    out.settled = true;
    out.phase = state.phase;
    return out;
  }

  function playerConcede(state) {
    if (state.phase !== 'playerBust' && state.phase !== 'playerForcedBust') return { ok: false, reason: 'phase' };
    addLog(state, '你选择认输。', 'bad');
    settle(state, 'ai');
    return { ok: true, phase: state.phase, result: state.lastResult };
  }

  /* ---------------- AI 行动 ---------------- */

  // 玩家停牌后进入 AI 回合；若 AI 起手已爆牌，直接进入爆牌处理
  function aiBeginTurn(state) {
    if (state.phase !== 'aiTurn') return { ok: false, reason: 'phase' };
    var ev = evaluateHand(state.aiHand);
    if (ev.bust) {
      state.phase = 'aiBust';
      addLog(state, PERSONALITIES[state.personality].name + ' 起手爆牌（' + ev.total + ' 点）！', 'bad');
      return { ok: true, bust: true, phase: state.phase, eval: ev };
    }
    return { ok: true, bust: false, phase: state.phase, eval: ev };
  }

  // 计算 AI 未知牌：52 张减去 AI 自己手牌、玩家手牌与弃牌堆（均为已见牌）
  function unseenCards(state) {
    var seen = {};
    var mark = function (c) { if (c) seen[c.id] = true; };
    state.aiHand.forEach(mark);
    state.playerHand.forEach(mark);
    state.discard.forEach(mark);
    return createDeck().filter(function (c) { return !seen[c.id]; });
  }

  // 读心者概率池：下一张实际会来自的牌堆组成（不看顺序）
  // 牌堆非空 → 牌堆组成（等价未知牌语义）；牌堆空且弃牌堆非空 → 即将洗回的弃牌堆；都空 → []
  function drawPool(state) {
    if (state.deck && state.deck.length > 0) return state.deck.slice();
    if (state.discard && state.discard.length > 0) return state.discard.slice();
    return [];
  }

  // 下一张牌使 AI 不爆的比例（安全率）
  function safeRate(state) {
    var pool = drawPool(state);
    if (!pool.length) return 0;
    var safe = 0;
    for (var i = 0; i < pool.length; i++) {
      if (handValue(state.aiHand.concat([pool[i]])).total <= 21) safe++;
    }
    return safe / pool.length;
  }

  // 读心者转嫁“对手直接输率”估算（未计反甩）：
  // 弃牌取剩余最大合法值 R；对手被迫摸 1 张后，若爆牌或最终点数 < R 则记为对手直接输（平局不算胜）。
  // 注意：该概率未计入对手随后反甩的连锁（对手也是爆牌且满足反甩条件时本局并不直接结束），仅用于 >25% 阈值判断。
  function transferWinProbability(state, R) {
    var pool = drawPool(state);
    if (!pool.length) return 0;
    var win = 0;
    for (var i = 0; i < pool.length; i++) {
      var ev = evaluateHand(state.playerHand.concat([pool[i]]));
      if (ev.bust || ev.total < R) win++;
    }
    return win / pool.length;
  }

  function aiShouldHit(state) {
    var p = state.personality;
    var ev = evaluateHand(state.aiHand);
    var total = ev.total;
    var pv = evaluateHand(state.playerHand);
    var playerTotal = pv.bust ? 99 : pv.total;
    var peeked = state.peekedByPlayer;

    if (ev.bust) return { hit: false, reason: '已爆牌', total: total };
    if (total > 21) return { hit: false, reason: '已爆牌', total: total };

    if (p === 'easy') {
      // 小呆：≤15 必加，≥16 停；被偷看后 ≤14 加，≥15 停
      var th = peeked ? 14 : 15;
      if (total <= th) return { hit: true, reason: '点数 ' + total + ' ≤ ' + th + '，加牌', total: total };
      return { hit: false, reason: '点数 ' + total + ' ≥ ' + (th + 1) + '，停牌', total: total };
    }

    if (p === 'medium') {
      // 老K：≤16 加，≥17 看领先；被偷看后未领先时 ≥16 即停
      if (total <= 16) {
        if (peeked && total === 16 && total <= playerTotal) {
          return { hit: false, reason: '被偷看后未领先，16 点提前停牌', total: total };
        }
        return { hit: true, reason: '点数 ' + total + ' ≤ 16，加牌', total: total };
      }
      if (total === 21) return { hit: false, reason: '21 点必停', total: total };
      if (total > playerTotal) {
        return { hit: false, reason: '点数 ' + total + ' 领先对手 ' + playerTotal + '，停牌', total: total };
      }
      if (total >= 20) {
        return { hit: false, reason: '点数 ' + total + ' ≥ 20，停牌', total: total };
      }
      if (peeked) {
        return { hit: false, reason: '被偷看后未领先，' + total + ' 点提前停牌', total: total };
      }
      return { hit: true, reason: '点数 ' + total + ' 未领先对手 ' + playerTotal + '，加牌', total: total };
    }

    // 读心者：安全率估算
    var sr = safeRate(state);
    if (total <= 16) return { hit: true, reason: '点数 ' + total + ' ≤ 16，加牌', total: total, safeRate: sr };
    if (total === 21) return { hit: false, reason: '21 点必停', total: total, safeRate: sr };

    // 被偷看后反着施压：软 17（有一张 A 按 11 计算时总点数为 17）则继续加
    if (peeked && total === 17 && ev.soft) {
      return { hit: true, reason: '被偷看后软 17 继续施压（安全率 ' + Math.round(sr * 100) + '%）', total: total, safeRate: sr };
    }

    if (total > playerTotal) return { hit: false, reason: '领先对手 ' + playerTotal + '，停牌', total: total, safeRate: sr };
    if (total === playerTotal) return { hit: false, reason: '平点 ' + total + ' 且 ≥17，停牌', total: total, safeRate: sr };
    // 落后：只要还有安全牌就继续加
    if (sr > 0) return { hit: true, reason: '落后对手 ' + playerTotal + '，安全率 ' + Math.round(sr * 100) + '%，加牌', total: total, safeRate: sr };
    return { hit: false, reason: '落后但已无安全牌，停牌', total: total, safeRate: sr };
  }

  function aiNextMove(state) {
    if (state.phase !== 'aiTurn') return { action: 'none', reason: 'phase' };
    var ev = evaluateHand(state.aiHand);
    if (ev.bust) return { action: 'bust', reason: '起手爆牌', total: ev.total };
    var d = aiShouldHit(state);
    return {
      action: d.hit ? 'hit' : 'stand',
      reason: d.reason,
      total: d.total,
      safeRate: d.safeRate,
      line: d.hit
        ? null // 台词由 UI 按性格从 PERSONALITIES[].hitLines 取
        : null
    };
  }

  function aiHit(state) {
    if (state.phase !== 'aiTurn') return { ok: false, reason: 'phase' };
    var card = drawCard(state);
    if (!card) return { ok: false, reason: 'noCard' };
    state.aiHand.push(card);
    var ev = evaluateHand(state.aiHand);
    var p = PERSONALITIES[state.personality];
    addLog(state, p.name + ' 加牌：' + cardLabel(card) + (state.revealAI ? '，' + ev.total + ' 点。' : '。'), 'ai');
    if (ev.bust) {
      state.phase = 'aiBust';
      addLog(state, p.name + ' 爆牌了！', 'bad');
    }
    return { ok: true, card: card, eval: ev, bust: ev.bust, phase: state.phase };
  }

  function aiStand(state) {
    if (state.phase !== 'aiTurn') return { ok: false, reason: 'phase' };
    state.stoodAI = true;
    state.revealAI = true;
    addLog(state, PERSONALITIES[state.personality].name + ' 停牌，摊牌结算。', 'ai');
    settle(state, null);
    return { ok: true, phase: state.phase, result: state.lastResult };
  }

  // AI 爆牌（普通回合 / 被强制摸牌后）是否转嫁或认输；返回决策，不改变状态
  function aiBustDecision(state) {
    if (state.phase !== 'aiBust' && state.phase !== 'aiForcedBust') {
      return { action: 'none', reason: 'phase' };
    }
    var p = state.personality;
    var info = getTransferInfo(state, 'ai');
    if (!info.can) {
      return { action: 'concede', reason: info.reason || 'cannot', remaining: null, reverse: state.phase === 'aiForcedBust' };
    }
    var reverse = state.phase === 'aiForcedBust';
    var bestIdx = info.best[0];
    var R = info.remainingByIndex[bestIdx];
    var pv = evaluateHand(state.playerHand);
    var playerTotal = pv.bust ? 99 : pv.total;

    if (reverse) {
      // 反甩（被强制摸牌后爆牌）：仅检查基本转嫁条件（getTransferInfo 已校验：爆牌/令牌未用/可弃牌/费用，AI 恒付得起）
      // 旧版误套性格主动转嫁阈值（小呆 R≥19、老K R≥17 且≥玩家、读心者胜率>25%）已按终审裁定移除
      if (p === 'easy') {
        // 小呆：无论 R 多少都掷 70% 骰（每次消耗一次 RNG）
        var roll = state.rng();
        if (roll < 0.7) {
          return { action: 'transfer', reverse: true, remaining: R, bestIndex: bestIdx, roll: roll, reason: '反甩（小呆这次没忘）' };
        }
        return { action: 'concede', reverse: true, remaining: R, roll: roll, reason: '反甩？（小呆挠头忘了…）' };
      }
      // 老K / 读心者：100% 反甩，不看 R、玩家点数或胜率
      return { action: 'transfer', reverse: true, remaining: R, bestIndex: bestIdx, reason: '基本条件满足，反甩' };
    }

    // 普通回合爆牌
    if (p === 'easy') {
      // 弃牌后剩余点数 ≥19 才转嫁
      if (R >= 19) return { action: 'transfer', reverse: false, remaining: R, bestIndex: bestIdx, reason: '弃牌后 ' + R + ' 点 ≥ 19' };
      return { action: 'concede', reverse: false, remaining: R, reason: '弃牌后仅 ' + R + ' 点 < 19' };
    }
    if (p === 'medium') {
      // 弃牌后剩余 ≥17 且 ≥ 玩家当前点数
      if (R >= 17 && R >= playerTotal) {
        return { action: 'transfer', reverse: false, remaining: R, bestIndex: bestIdx, reason: '弃牌后 ' + R + ' 点 ≥ 17 且不低于你的 ' + playerTotal + ' 点' };
      }
      return { action: 'concede', reverse: false, remaining: R, reason: '弃牌后 ' + R + ' 点（需 ≥17 且 ≥ 你的 ' + playerTotal + ' 点）' };
    }
    // 读心者：对手直接输率（未计反甩）> 25% 才转嫁
    var prob = transferWinProbability(state, R);
    if (prob > 0.25) {
      return { action: 'transfer', reverse: false, remaining: R, bestIndex: bestIdx, winProb: prob, reason: '对手直接输率 ' + Math.round(prob * 100) + '% > 25%（未计反甩）' };
    }
    return { action: 'concede', reverse: false, remaining: R, winProb: prob, reason: '对手直接输率 ' + Math.round(prob * 100) + '% ≤ 25%（未计反甩）' };
  }

  // AI 执行转嫁 / 反甩（自动选最优弃牌：剩余点数最大）
  function aiTransfer(state) {
    if (state.phase !== 'aiBust' && state.phase !== 'aiForcedBust') return { ok: false, reason: 'phase' };
    var info = getTransferInfo(state, 'ai');
    if (!info.can) return { ok: false, reason: info.reason || 'cannot' };
    var p = PERSONALITIES[state.personality];
    var reverse = state.phase === 'aiForcedBust';
    var idx = info.best[0];
    var discarded = removeAt(state.aiHand, idx);
    state.discard.push(discarded);
    var fee = info.fee;
    // AI 付转嫁费给玩家：玩家筹码增加
    adjustChips(state, fee);
    state.roundDelta += fee;
    state.transferDelta += fee;
    state.tokenAI = 0;
    state.transfers.push({ by: 'ai', fee: fee, card: discarded, reverse: reverse });
    state.revealAI = true;
    state.stoodAI = true;
    addLog(state, p.name + (reverse ? ' 反甩' : ' 转嫁') + '：弃掉 ' + cardLabel(discarded) + '，支付转嫁费 ' + fee + '。双方摊牌！', 'transfer');

    // 玩家被强制摸 1 张并停牌
    var forced = drawCard(state);
    if (forced) state.playerHand.push(forced);
    state.stoodPlayer = true;
    var evP = evaluateHand(state.playerHand);
    addLog(state, '你被强制摸牌：' + (forced ? cardLabel(forced) : '无牌') + (state.revealAI ? '，' + evP.total + ' 点。' : '。'), 'player');

    var out = {
      ok: true,
      discarded: discarded,
      discardIndex: idx,
      fee: fee,
      reverse: reverse,
      forcedCard: forced,
      playerEval: evP,
      settled: false,
      phase: state.phase
    };

    if (evP.bust) {
      addLog(state, '你被强制摸牌后爆牌（' + evP.total + ' 点）！', 'bad');
      var pInfo = getTransferInfo(state, 'player');
      if (pInfo.can) {
        state.phase = 'playerForcedBust';
        out.phase = state.phase;
        return out;
      }
      var why = pInfo.reason === 'noChips' ? '筹码不足以支付转嫁费' : pInfo.reason === 'noToken' ? '转嫁令牌已用' : pInfo.reason === 'noDiscard' ? '没有可弃的牌' : '无法反甩';
      addLog(state, '你' + why + '，输掉本局。', 'bad');
      settle(state, 'ai');
      out.settled = true;
      out.phase = state.phase;
      return out;
    }

    settle(state, null);
    out.settled = true;
    out.phase = state.phase;
    return out;
  }

  function aiConcede(state) {
    if (state.phase !== 'aiBust' && state.phase !== 'aiForcedBust') return { ok: false, reason: 'phase' };
    var p = PERSONALITIES[state.personality];
    addLog(state, p.name + ' 认输。', 'bad');
    settle(state, 'player');
    return { ok: true, phase: state.phase, result: state.lastResult };
  }

  /* ---------------- 摊牌结算 ---------------- */

  // forceWinner: 用于认输场景指定赢家；一般场景自动判定
  function settle(state, forceWinner) {
    if (state.phase === 'roundOver') return state.lastResult;
    var evP = evaluateHand(state.playerHand);
    var evA = evaluateHand(state.aiHand);
    state.revealAI = true;
    state.phase = 'roundOver';

    var winner = 'tie';
    if (forceWinner === 'player') winner = 'player';
    else if (forceWinner === 'ai') winner = 'ai';
    else if (evP.bust && !evA.bust) winner = 'ai';
    else if (!evP.bust && evA.bust) winner = 'player';
    else if (evP.bust && evA.bust) winner = 'tie'; // 理论上不可达，defensive
    else if (evP.total > evA.total) winner = 'player';
    else if (evP.total < evA.total) winner = 'ai';
    else winner = 'tie';

    var baseDelta = 0;
    var multiplier = 0;
    if (winner === 'player') {
      // 赔付按获胜方（玩家）牌型：五龙 2 / 21点 1.2（6:5） / 普通 1
      multiplier = payoutMultiplier(evP);
      baseDelta = Math.round(state.bet * multiplier);
    } else if (winner === 'ai') {
      // AI 胜只收本金；若此前已支付费用导致剩余筹码不足本金，最多扣到 0（筹码永不为负）
      baseDelta = -Math.min(state.bet, Math.max(0, state.chips));
    }

    adjustChips(state, baseDelta);
    state.roundDelta += baseDelta;

    // roundDelta 与真实筹码变动对齐（费用已在发生时即时计入）
    var totalDelta = state.chips - state.roundStartChips;

    var result = {
      winner: winner,
      bet: state.bet,
      baseDelta: baseDelta,
      multiplier: multiplier,
      peekDelta: state.peekDelta,
      transferDelta: state.transferDelta,
      totalDelta: totalDelta,
      roundDelta: state.roundDelta,
      playerEval: evP,
      aiEval: evA,
      playerHand: state.playerHand.slice(),
      aiHand: state.aiHand.slice(),
      transfers: state.transfers.slice(),
      round: state.round,
      personality: state.personality,
      chipsAfter: state.chips
    };
    state.lastResult = result;
    if (winner === 'player') state.stats.wins++;
    else if (winner === 'ai') state.stats.losses++;
    else state.stats.ties++;

    // 结算日志
    var pName = PERSONALITIES[state.personality].name;
    var pType = evP.bust ? '爆牌' : evP.total + ' 点' + (evP.fiveDragon ? '·五龙' : evP.twentyOne ? '·21点' : '');
    var aType = evA.bust ? '爆牌' : evA.total + ' 点' + (evA.fiveDragon ? '·五龙' : evA.twentyOne ? '·21点' : '');
    var head = winner === 'player' ? '你赢了！' : winner === 'ai' ? '你输了。' : '平局。';
    var why = winner === 'player'
      ? (evA.bust ? pName + '爆牌' : '你以 ' + pType + ' 胜 ' + pName + ' ' + aType)
      : winner === 'ai'
        ? (evP.bust ? '你爆牌' : pName + ' 以 ' + aType + ' 胜你的 ' + pType)
        : '双方 ' + evP.total + ' 点，退回下注';
    addLog(state, head + why + ' 净变动 ' + (totalDelta >= 0 ? '+' : '') + totalDelta + '（底注 ' + (baseDelta >= 0 ? '+' : '') + baseDelta + '，偷看 ' + state.peekDelta + '，转嫁 ' + (state.transferDelta >= 0 ? '+' : '') + state.transferDelta + '）。', winner === 'player' ? 'good' : winner === 'ai' ? 'bad' : 'sys');
    return result;
  }

  /* ---------------- 导出 ---------------- */

  return {
    SUITS: SUITS,
    RANKS: RANKS,
    SUIT_SYMBOL: SUIT_SYMBOL,
    SUIT_NAME: SUIT_NAME,
    SUIT_COLOR: SUIT_COLOR,
    BET_OPTIONS: BET_OPTIONS,
    PEEK_COST: PEEK_COST,
    PERSONALITIES: PERSONALITIES,

    createRng: createRng,
    createDeck: createDeck,
    shuffle: shuffle,
    cardValue: cardValue,
    cardLabel: cardLabel,
    handValue: handValue,
    evaluateHand: evaluateHand,
    isBust: isBust,
    hasFiveDragon: hasFiveDragon,
    payoutMultiplier: payoutMultiplier,
    payout: payout,
    feeFor: feeFor,
    legalDiscards: legalDiscards,
    getTransferInfo: getTransferInfo,

    addLog: addLog,
    createGame: createGame,
    setPersonality: setPersonality,
    startRound: startRound,
    nextRound: nextRound,
    resetBankrupt: resetBankrupt,

    playerHit: playerHit,
    playerStand: playerStand,
    playerPeek: playerPeek,
    playerTransfer: playerTransfer,
    playerConcede: playerConcede,

    aiBeginTurn: aiBeginTurn,
    aiShouldHit: aiShouldHit,
    aiNextMove: aiNextMove,
    aiHit: aiHit,
    aiStand: aiStand,
    aiBustDecision: aiBustDecision,
    aiTransfer: aiTransfer,
    aiConcede: aiConcede,

    drawPool: drawPool,
    unseenCards: unseenCards,
    safeRate: safeRate,
    transferWinProbability: transferWinProbability,
    settle: settle
  };
});
