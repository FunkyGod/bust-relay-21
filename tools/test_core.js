/*
 * 核心规则自测：node tools/test_core.js
 * 直接加载 js/core.js（无 DOM 依赖）
 */
'use strict';
const path = require('path');
const G = require(path.join(__dirname, '..', 'js', 'core.js'));

let pass = 0, fail = 0;
function ok(cond, msg) {
  if (cond) { pass++; }
  else { fail++; console.error('FAIL: ' + msg); }
}
function eq(a, b, msg) {
  ok(a === b, msg + ' (expected ' + JSON.stringify(b) + ', got ' + JSON.stringify(a) + ')');
}
function C(suit, rank) { return { suit: suit, rank: rank, id: suit + rank }; }
function handOf(spec) { return spec.split(' ').map(function (s) { return C(s[0], s.slice(1)); }); }

/* ---------- 1. 点数 / A / 牌型 ---------- */
eq(G.handValue(handOf('hA dK')).total, 21, 'A+K = 21');
ok(G.handValue(handOf('hA dK')).soft, 'A+K soft');
eq(G.handValue(handOf('hA dA d9')).total, 21, 'A+A+9 = 21');
ok(G.handValue(handOf('hA dA d9')).soft, 'A+A+9 soft (one ace = 11)');
eq(G.handValue(handOf('hA dA dA d8')).total, 21, 'A+A+A+8 = 21');
eq(G.handValue(handOf('hA dA')).total, 12, 'A+A = 12 soft');
ok(G.handValue(handOf('hA dA')).soft, 'A+A soft 12');
eq(G.handValue(handOf('hA dA dK')).total, 12, 'A+A+K = 12');
ok(!G.handValue(handOf('hA dA dK')).soft, 'A+A+K hard 12');
eq(G.handValue(handOf('hA dA dA dA')).total, 14, 'A*4 = 14');
eq(G.handValue(handOf('hK dQ dJ')).total, 30, 'K+Q+J = 30');
ok(G.isBust(handOf('hK dQ dJ')), '30 bust');
eq(G.evaluateHand(handOf('hA d2 d3 d4 dA')).type, 'five', 'A,2,3,4,A = 21 in 5 cards => five dragon precedence');
eq(G.evaluateHand(handOf('hA d2 d3 d4 dA')).multiplier, 2, 'five dragon multiplier 2');
eq(G.evaluateHand(handOf('hA dK')).type, '21', 'A,K = 21 type');
eq(G.evaluateHand(handOf('hA dK')).multiplier, 1.2, '21 multiplier 1.2 (6:5)');
eq(G.evaluateHand(handOf('h10 d9')).type, 'normal', '19 normal');
eq(G.evaluateHand(handOf('h10 d9')).multiplier, 1, 'normal mult 1');
eq(G.evaluateHand(handOf('h10 d2 d3 d4 d5')).type, 'bust', '10+2+3+4+5=24 bust');
eq(G.evaluateHand(handOf('h2 d3 d4 d5 d6')).type, 'five', '2+3+4+5+6=20 five');
eq(G.evaluateHand(handOf('h2 d3 d4 d5 d7')).type, 'five', '2+3+4+5+7=21 five precedence over 21');
eq(G.evaluateHand(handOf('h10 d10 d2')).type, 'bust', '22 bust');
eq(G.evaluateHand([]).total, 0, 'empty 0');

/* ---------- 2. 赔率 / 费用 ---------- */
eq(G.PEEK_COST, 2, 'PEEK_COST = 2');
eq(G.feeFor(10), 6, 'fee 10 = ceil(10*3/5) = 6');
eq(G.feeFor(20), 12, 'fee 20 = 12');
eq(G.feeFor(50), 30, 'fee 50 = 30');
eq(G.feeFor(0), 0, 'fee 0 = 0');
eq(G.feeFor(1), 1, 'fee 1 = ceil(0.6) = 1');
eq(G.payoutMultiplier(handOf('hA dK')), 1.2, '21 payoutMultiplier 1.2');
eq(G.payout(10, handOf('hA dK')), 12, '21 payout 10 -> +12 (6:5)');
eq(G.payout(20, handOf('hA dK')), 24, '21 payout 20 -> +24 (6:5)');
eq(G.payout(50, handOf('hA dK')), 60, '21 payout 50 -> +60 (6:5)');
eq(G.payout(20, handOf('h2 d3 d4 d5 d6')), 40, 'five payout 20 -> +40 (2:1)');
eq(G.payout(20, handOf('h2 d3 d4 d5 d7')), 40, 'five+21 payout 20 -> +40 (five precedence)');
eq(G.payout(20, handOf('h10 d9')), 20, 'normal payout 20 -> 20');
eq(G.payout(20, handOf('h10 d10 d2')), 0, 'bust payout 0');

/* ---------- 3. 合法弃牌 ---------- */
eq(G.legalDiscards(handOf('h10 d10 d5')).legal.join(','), '0,1,2', 'all single discards legal when 25');
eq(G.legalDiscards(handOf('h10 d10 d5')).best.join(','), '2', 'best discard is 5 (remain 20)');
eq(G.legalDiscards(handOf('h10 d10 d10 d5')).legal.length, 0, '10,10,10,5 none legal');
eq(G.legalDiscards(handOf('h10 d9 d8')).best.join(','), '2', '10,9,8 best discard 8 remain 19');
eq(G.legalDiscards(handOf('h10 d9 d8')).remainingByIndex[0], 17, 'discard 10 remain 17');
eq(G.legalDiscards(handOf('h6 d5 d10 dA')).legal.length > 0, true, 'some legal');
// 并列最优
const tieDisc = G.legalDiscards(handOf('h5 d5 d10 dK')); // total 30: discard 5 =>25 no, discard 10=>20, discard K=>20
eq(tieDisc.best.join(','), '2,3', 'tied best discards (discard 10 or K leaves 20)');

/* ---------- 4. 开局 / 牌堆 ---------- */
{
  const st = G.createGame({ rng: G.createRng(1) });
  eq(st.chips, 200, 'initial chips 200');
  eq(st.maxChips, 200, 'initial maxChips 200');
  eq(st.phase, 'betting', 'initial phase betting');
  eq(G.startRound(st, 15).ok, false, 'invalid bet rejected');
  eq(G.startRound(st, 20).ok, true, 'startRound 20 ok');
  eq(st.playerHand.length, 3, 'player 3 cards');
  eq(st.aiHand.length, 3, 'ai 3 cards');
  eq(st.deck.length, 46, 'deck 46');
  eq(st.tokenPlayer, 1, 'player token 1');
  eq(st.tokenAI, 1, 'ai token 1');
  eq(st.peekUsed, false, 'peek reset');
  eq(st.revealAI, false, 'ai hidden');
  const ids = new Set(st.playerHand.concat(st.aiHand, st.deck).map(c => c.id));
  eq(ids.size, 52, '52 unique cards');
  eq(st.phase === 'playerBust' || st.phase === 'playerTurn', true, 'phase after deal');
  // 新的一局重新洗牌 & 重置令牌/偷看
  st.tokenPlayer = 0; st.peekUsed = true; st.peekedByPlayer = true;
  st.phase = 'betting';
  eq(G.startRound(st, 10).ok, true, 'second round ok');
  eq(st.tokenPlayer, 1, 'token reset next round');
  eq(st.peekUsed, false, 'peek reset next round');
  eq(st.deck.length, 46, 'deck resets 46');
}
{
  const st = G.createGame({ chips: 10 });
  eq(G.startRound(st, 20).ok, false, 'bet > chips rejected');
  eq(G.startRound(st, 10).ok, true, 'bet == chips allowed');
  const st2 = G.createGame({ chips: 9 });
  eq(G.startRound(st2, 10).ok, false, 'chips < 10 cannot start');
  eq(G.startRound(st2, 10).reason, 'bankrupt', 'bankrupt reason');
}
{
  const st = G.createGame({ chips: 5, rng: G.createRng(2) });
  eq(G.startRound(st, 10).ok, false, 'chips 5 cannot bet');
}

/* ---------- 5. 偷看 ---------- */
{
  const st = G.createGame({ rng: G.createRng(3) });
  G.startRound(st, 20);
  if (st.phase === 'playerBust') { /* 极小概率 */ st.playerHand = handOf('h10 d9 d2'); st.phase = 'playerTurn'; }
  const hidden = st.aiHand[2];
  const res = G.playerPeek(st);
  eq(res.ok, true, 'peek ok');
  eq(res.card.id, hidden.id, 'peek reveals hidden card');
  eq(res.cost, 2, 'peek cost returned 2');
  eq(st.chips, 198, 'peek costs 2 immediately');
  eq(st.revealAI, true, 'peek permanently reveals');
  eq(st.peekedByPlayer, true, 'ai notices peek');
  eq(st.roundDelta, -2, 'peek roundDelta -2');
  eq(st.peekDelta, -2, 'peek peekDelta -2');
  eq(G.playerPeek(st).ok, false, 'peek only once per round');
  eq(st.chips, 198, 'second peek no charge');
  // 未爆状态可继续行动
  eq(st.phase, 'playerTurn', 'peek does not consume turn');
  // 筹码不足 2
  const st2 = G.createGame({ rng: G.createRng(4), chips: 14 });
  G.startRound(st2, 10);
  st2.playerHand = handOf('h5 d5 d2'); st2.phase = 'playerTurn';
  st2.chips = 1;
  const poor = G.playerPeek(st2);
  eq(poor.ok, false, 'peek fails when chips < 2');
  eq(poor.reason, 'poor', 'peek poor reason');
  eq(st2.chips, 1, 'no charge on failed peek');
  eq(st2.peekUsed, false, 'failed peek does not consume peek');
  // 筹码恰好 2 可以偷看
  const st2b = G.createGame({ rng: G.createRng(4), chips: 10 });
  G.startRound(st2b, 10);
  st2b.playerHand = handOf('h5 d5 d2'); st2b.phase = 'playerTurn';
  st2b.chips = 2;
  eq(G.playerPeek(st2b).ok, true, 'peek allowed with exactly 2 chips');
  eq(st2b.chips, 0, 'chips 2 -> 0 after peek');
  // 爆牌时不可偷看
  const st3 = G.createGame({ rng: G.createRng(5) });
  G.startRound(st3, 20);
  st3.playerHand = handOf('h10 d10 d5'); st3.phase = 'playerBust';
  eq(G.playerPeek(st3).ok, false, 'peek not allowed when bust');
}

/* ---------- 6. 玩家转嫁：对手未爆 → 摊牌 ---------- */
{
  // 玩家 [10,10,5] 爆 25；弃 5 → 20；AI [10,8,2]=20 + 强制摸 A → 21 → 玩家输
  const st = G.createGame({ rng: G.createRng(6) });
  G.startRound(st, 20);
  st.playerHand = handOf('h10 d10 d5');
  st.aiHand = handOf('s10 c8 s2');
  st.deck = [C('d', 'A')]; // pop() 先取最后一张
  st.discard = [];
  st.phase = 'playerBust';
  st.chips = 100; st.roundStartChips = 100; st.roundDelta = 0; st.peekDelta = 0; st.transferDelta = 0;
  const info = G.getTransferInfo(st, 'player');
  eq(info.can, true, 'can transfer');
  eq(info.fee, 12, 'fee 12 for bet 20 (ceil(20*3/5))');
  eq(info.legal.join(','), '0,1,2', 'legal all');
  eq(info.best.join(','), '2', 'best discard 5');
  const res = G.playerTransfer(st, 2);
  eq(res.ok, true, 'playerTransfer ok');
  eq(res.fee, 12, 'playerTransfer fee 12');
  eq(st.chips, 100 - 12 - 20, 'chips after fee 12 and loss 20 = 68');
  eq(st.playerHand.length, 2, 'player hand 2 after discard');
  eq(st.aiHand.length, 4, 'ai forced draw 1');
  eq(st.discard.length, 1, 'discard has card');
  eq(st.tokenPlayer, 0, 'player token used');
  eq(st.phase, 'roundOver', 'roundOver');
  eq(st.lastResult.winner, 'ai', 'player loses 20 vs 21');
  eq(st.lastResult.baseDelta, -20, 'baseDelta -20');
  eq(st.lastResult.transferDelta, -12, 'transferDelta -12');
  eq(st.lastResult.totalDelta, -32, 'totalDelta -32');
  eq(st.revealAI, true, 'revealed');
}
{
  // 玩家 [10,10,5] 爆 25；弃 5 → 20；AI [10,8,K]=28 被强制摸 2 → 30 爆 → 无法弃牌? 弃 K 留 20? 10+8+2=20 合法 → AI 可反甩
  // 先测 AI 无令牌时直接输
  const st = G.createGame({ rng: G.createRng(7) });
  G.startRound(st, 20);
  st.playerHand = handOf('h10 d10 d5');
  st.aiHand = handOf('s10 c8 sK');
  st.deck = [C('d', '2')];
  st.phase = 'playerBust';
  st.tokenAI = 0;
  st.chips = 100; st.roundStartChips = 100; st.roundDelta = 0;
  const res = G.playerTransfer(st, 2);
  eq(res.ok, true, 'transfer ok');
  eq(res.aiEval.bust, true, 'ai forced draw busts');
  eq(st.phase, 'roundOver', 'AI no token -> settle');
  eq(st.lastResult.winner, 'player', 'player wins');
  // 玩家弃 5 后是 20 点普通胜 → +20；转嫁费 -12 → 净 +8
  eq(st.lastResult.baseDelta, 20, 'base +20');
  eq(st.lastResult.totalDelta, 8, 'net +8');
  eq(st.chips, 108, 'chips 108');
  eq(st.lastResult.multiplier, 1, 'normal mult 1');
}
{
  // 玩家弃牌后 21 点且对手爆 → 按玩家 21 点 6:5（1.2 倍）
  const st = G.createGame({ rng: G.createRng(8) });
  G.startRound(st, 50);
  st.playerHand = handOf('h10 d10 dA d5'); // 36? 10+10+11+5=36 -> A=1 =>26 bust; discard 5 => 21 (A=11)
  st.aiHand = handOf('s10 c9 s3'); // 22 bust
  st.deck = [C('d', 'K')]; // AI 22+10=32 bust, no legal discard? 10+9+3+10: discard 10 =>22 no, 9=>23 no, 3=>29 no → none
  st.phase = 'playerBust';
  st.chips = 100; st.roundStartChips = 100; st.roundDelta = 0;
  const info = G.getTransferInfo(st, 'player');
  eq(info.can, true, 'can transfer');
  eq(info.best.join(','), '3', 'discard 5 leaves 21');
  const res = G.playerTransfer(st, 3);
  eq(res.ok, true, 'ok');
  eq(st.phase, 'roundOver', 'settle');
  eq(st.lastResult.winner, 'player', 'player wins');
  eq(st.lastResult.playerEval.total, 21, 'player 21');
  eq(st.lastResult.baseDelta, 60, '21 point payout 50 -> 60 (6:5)');
  eq(st.lastResult.totalDelta, 60 - 30, 'net 30 (fee 30)');
  eq(st.chips, 130, 'chips 130');
}
{
  // 弃牌后五龙（5 张）且对手爆 → 五龙 2 倍；手牌 6 张弃 1 剩 5 张
  const st = G.createGame({ rng: G.createRng(9) });
  G.startRound(st, 20);
  st.playerHand = handOf('h2 d3 s4 c5 h6 dK'); // 30; discard K => 20 five dragon
  st.aiHand = handOf('s10 c10 d5'); // 25 bust
  st.deck = [C('d', 'K')]; // AI 25+10=35: remove 10 ->25 no; remove 5 ->30 no → none
  st.phase = 'playerBust';
  st.chips = 100; st.roundStartChips = 100; st.roundDelta = 0;
  const res = G.playerTransfer(st);
  eq(res.ok, true, 'transfer ok');
  eq(st.lastResult.winner, 'player', 'player wins');
  eq(st.lastResult.playerEval.fiveDragon, true, 'five dragon');
  eq(st.lastResult.baseDelta, 40, 'five payout +40');
  eq(st.chips, 100 - 12 + 40, 'net +28 (fee 12)');
}
{
  // 转嫁条件不满足：筹码不足 / 令牌已用 / 无可弃牌
  const st = G.createGame({ rng: G.createRng(10) });
  G.startRound(st, 50);
  st.phase = 'playerBust';
  st.playerHand = handOf('h10 d10 d5');
  eq(G.getTransferInfo(st, 'player').fee, 30, 'bet 50 fee = 30');
  st.chips = 29; // fee 30
  eq(G.getTransferInfo(st, 'player').can, false, 'chips < fee cannot transfer');
  eq(G.getTransferInfo(st, 'player').reason, 'noChips', 'reason noChips');
  st.chips = 30;
  eq(G.getTransferInfo(st, 'player').can, true, 'chips == fee can transfer');
  st.tokenPlayer = 0;
  eq(G.getTransferInfo(st, 'player').can, false, 'no token cannot');
  st.tokenPlayer = 1;
  st.playerHand = handOf('h10 d10 d10 d5');
  eq(G.getTransferInfo(st, 'player').can, false, 'no legal discard cannot');
  eq(G.getTransferInfo(st, 'player').reason, 'noDiscard', 'reason noDiscard');
  eq(G.playerTransfer(st).ok, false, 'transfer rejected');
}
{
  // 非法弃牌被拒绝（弃 10 留 15/25?）手牌 [10,10,5] 弃 10 留 15 合法
  // 用 [10,10,10,5]? 没有合法牌；用 [10,9,5,2]=26：弃 2 留 24 不合法；弃 5 留 21 合法；弃 10 留 16；弃 9 留 17
  const st = G.createGame({ rng: G.createRng(11) });
  G.startRound(st, 20);
  st.playerHand = handOf('h10 d9 s5 c2');
  st.phase = 'playerBust';
  const info = G.getTransferInfo(st, 'player');
  eq(info.legal.indexOf(3), -1, 'discard 2 illegal (leaves 24)');
  eq(info.legal.indexOf(2) >= 0, true, 'discard 5 legal (leaves 21)');
  eq(G.playerTransfer(st, 3).ok, false, 'illegal discard rejected');
  eq(st.phase, 'playerBust', 'state unchanged on illegal discard');
}

/* ---------- 7. 反甩链 ---------- */
{
  // 玩家转嫁 → AI 被强制摸爆 → AI 反甩 → 玩家被强制摸爆 → 玩家令牌已用 → 输
  const st = G.createGame({ rng: G.createRng(12) });
  G.startRound(st, 20);
  st.playerHand = handOf('h10 d10 d5'); // bust 25; discard 5 -> 20
  st.aiHand = handOf('s10 c9 d2'); // 21
  st.deck = [C('d', '10'), C('d', 'K')]; // pop: 先 K 给 AI（21+10=31? K=10）→ AI 爆 31；再 10 给玩家（20+10=30 爆）
  st.phase = 'playerBust';
  st.chips = 100; st.roundStartChips = 100; st.roundDelta = 0;
  const res = G.playerTransfer(st, 2);
  eq(res.ok, true, 'transfer ok');
  eq(st.phase, 'aiForcedBust', 'AI can reverse -> aiForcedBust');
  eq(res.aiEval.total, 31, 'AI 31 after forced draw');
  // AI 爆 31，手牌 [10,9,2,K]：弃 10 ->21; 弃 9->22 no; 弃 2->29 no; 弃 K->21 → best 21 (弃 10 或 K)
  const infoAI = G.getTransferInfo(st, 'ai');
  eq(infoAI.can, true, 'AI can reverse');
  eq(infoAI.best.length, 2, 'AI has 2 best discards (remaining 21)');
  const dec = G.aiBustDecision(st);
  eq(dec.action, 'transfer', 'medium always reverses');
  const chipsBefore = st.chips; // 100 - 12 = 88
  eq(chipsBefore, 88, 'after player transfer fee 12: chips 88');
  const res2 = G.aiTransfer(st);
  eq(res2.ok, true, 'aiTransfer ok');
  eq(st.chips, chipsBefore + 12 - 20, 'AI pays fee +12, then player loses 20 -> 80');
  eq(res2.forcedCard.id, 'd10', 'player forced draw d10');
  eq(res2.playerEval.bust, true, 'player busts on forced draw');
  eq(st.phase, 'roundOver', 'player token used -> settle');
  eq(st.lastResult.winner, 'ai', 'AI wins');
  eq(st.chips, 100 - 12 + 12 - 20, 'chips net -20 = 80');
  eq(st.lastResult.totalDelta, -20, 'totalDelta -20');
  eq(st.tokenPlayer, 0, 'player token 0');
  eq(st.tokenAI, 0, 'ai token 0');
  eq(st.transfers.length, 2, 'chain of 2 transfers');
}
{
  // 玩家转嫁 → AI 被强制摸爆 → 小呆反甩失败(认输) → 玩家胜
  const st = G.createGame({ rng: G.createRng(13), personality: 'easy' });
  G.startRound(st, 20);
  st.playerHand = handOf('h10 d10 d5');
  st.aiHand = handOf('s10 c9 d2');
  st.deck = [C('d', 'K'), C('d', '10')];
  st.phase = 'playerBust';
  st.chips = 100; st.roundStartChips = 100; st.roundDelta = 0;
  // 强制 rng 返回 0.9 让 70% 判定失败
  st.rng = function () { return 0.9; };
  G.playerTransfer(st, 2);
  eq(st.phase, 'aiForcedBust', 'aiForcedBust');
  const dec = G.aiBustDecision(st);
  eq(dec.action, 'concede', 'easy forgot to reverse (roll 0.9)');
  const r = G.aiConcede(st);
  eq(r.ok, true, 'aiConcede ok');
  eq(st.lastResult.winner, 'player', 'player wins');
  eq(st.chips, 100 - 12 + 20, 'chips 108 (fee -12, win +20)');
}
{
  // AI 普通回合爆牌，老K 判定转嫁：剩余 19 ≥ 17 且 ≥ 玩家 18
  const st = G.createGame({ rng: G.createRng(14), personality: 'medium' });
  G.startRound(st, 20);
  st.playerHand = handOf('h10 d8 dA'); // 19? 10+8+11=29 -> A=1 =>19
  st.aiHand = handOf('s10 c10 d5'); // 25 bust; discard 5 -> 20
  st.deck = [C('d', 'A')]; // player 19 + A = 20? 10+8+1 + 11 = 30 -> A=1 =>20 (not bust) => AI 20 vs player 20 tie
  st.phase = 'aiBust';
  st.chips = 100; st.roundStartChips = 100; st.roundDelta = 0;
  const dec = G.aiBustDecision(st);
  eq(dec.action, 'transfer', 'medium transfers with remaining 20 >= 17 and >= player 19');
  const res = G.aiTransfer(st);
  eq(res.ok, true, 'aiTransfer ok');
  eq(st.chips, 112, 'player receives fee +12');
  eq(st.phase, 'roundOver', 'settled');
  eq(st.lastResult.winner, 'tie', '20 vs 20 tie');
  eq(st.lastResult.baseDelta, 0, 'tie base 0');
  eq(st.lastResult.totalDelta, 12, 'fee kept +12');
}
{
  // 老K 面对玩家 21 点，AI 爆牌剩余 20 < 玩家 21 → 不转嫁认输
  const st = G.createGame({ rng: G.createRng(15), personality: 'medium' });
  G.startRound(st, 20);
  st.playerHand = handOf('h10 d8 d3'); // 21
  st.aiHand = handOf('s10 c10 d5'); // 25 -> discard 5 = 20
  st.phase = 'aiBust';
  const dec = G.aiBustDecision(st);
  eq(dec.action, 'concede', 'medium concedes since remaining 20 < player 21');
  G.aiConcede(st);
  eq(st.lastResult.winner, 'player', 'player wins');
  eq(st.lastResult.baseDelta, 24, 'player 21 wins 1.2x on bet 20 = 24 (6:5)');
}
{
  // 小呆：剩余 19 才转嫁；18 不转
  const mk = rem => {
    const st = G.createGame({ rng: G.createRng(16), personality: 'easy' });
    G.startRound(st, 20);
    st.playerHand = handOf('h10 d2 d3');
    // [10,9,3]=22 discard 10 ->12, 9->13, 3->19 => R=19 ; [10,8,4]=22 discard 10->12, 8->14, 4->18 => R=18
    st.aiHand = rem === 19 ? handOf('s10 c9 d3') : handOf('s10 c8 d4');
    st.phase = 'aiBust';
    return st;
  };
  eq(G.aiBustDecision(mk(19)).action, 'transfer', 'easy transfers at remaining 19');
  eq(G.aiBustDecision(mk(18)).action, 'concede', 'easy concedes at remaining 18');
}
{
  // 读心者：胜率>25% 转嫁；无合法弃牌认输
  const st = G.createGame({ rng: G.createRng(17), personality: 'hard' });
  G.startRound(st, 20);
  st.playerHand = handOf('h10 d8'); // 18
  st.aiHand = handOf('s10 c10 d2'); // 22 -> discard 2 leaves 20 => R=20
  st.phase = 'aiBust';
  const dec = G.aiBustDecision(st);
  eq(dec.action, 'transfer', 'hard transfers if winProb > 25%');
  ok(dec.winProb > 0.25, 'winProb > 0.25 (' + dec.winProb + ')');
  const st2 = G.createGame({ rng: G.createRng(18), personality: 'hard' });
  G.startRound(st2, 20);
  st2.aiHand = handOf('s10 c10 d10 d10', 'h10'); // 4 tens = 40, no legal discard
  st2.phase = 'aiBust';
  eq(G.aiBustDecision(st2).action, 'concede', 'hard concedes when no legal discard');
}
{
  // 反甩小呆 70% 概率（统计）
  const st = G.createGame({ rng: G.createRng(12345), personality: 'easy' });
  G.startRound(st, 20);
  st.aiHand = handOf('s10 c10 d5'); // 25 -> discard 5 -> 20 (legal)
  st.phase = 'aiForcedBust';
  let transfers = 0;
  const N = 4000;
  for (let i = 0; i < N; i++) {
    const d = G.aiBustDecision(st);
    if (d.action === 'transfer') transfers++;
  }
  const rate = transfers / N;
  ok(rate > 0.66 && rate < 0.74, 'easy reverse ~70% (got ' + rate.toFixed(3) + ')');
}
{
  // R-01 终审裁定：反甩仅检查基本转嫁条件（不套主动转嫁阈值）
  // 老K / 读心者满足基本条件时 100% 反甩
  for (const p of ['medium', 'hard']) {
    const st = G.createGame({ rng: G.createRng(19), personality: p });
    G.startRound(st, 20);
    st.playerHand = handOf('h10 d8'); // 18
    st.aiHand = handOf('s10 c10 d5'); // 22 -> R=20
    st.phase = 'aiForcedBust';
    const d = G.aiBustDecision(st);
    eq(d.action, 'transfer', p + ' reverses when conditions met');
    eq(d.reverse, true, p + ' reverse flag true');
  }
  // 老K 负向：被迫摸爆 R=16 对玩家 18（旧阈值要求 R>=17 且 >=玩家）仍必须反甩
  {
    const st = G.createGame({ rng: G.createRng(21), personality: 'medium' });
    G.startRound(st, 20);
    st.playerHand = handOf('h10 d8'); // 18
    st.aiHand = handOf('s10 c6 d6'); // 22 -> 弃 6 剩 16
    st.phase = 'aiForcedBust';
    const info = G.getTransferInfo(st, 'ai');
    eq(info.can, true, 'medium reverse basic condition can');
    eq(info.remainingByIndex[info.best[0]], 16, 'medium reverse R=16');
    const d = G.aiBustDecision(st);
    eq(d.action, 'transfer', 'medium reverses at R=16 even vs player 18 (no threshold)');
    eq(d.reverse, true, 'medium reverse flag');
    eq(d.remaining, 16, 'medium reverse remaining 16');
  }
  // 小呆反甩：不管 R 是否 <19 都掷 70% 骰，每次都消耗 RNG
  {
    // R=18 < 19，roll=0.1 → 反甩且消耗 1 次 RNG
    const st = G.createGame({ rng: () => { st._calls = (st._calls || 0) + 1; return 0.1; }, personality: 'easy' });
    G.startRound(st, 20);
    st.playerHand = handOf('h10 d9'); // 19
    st.aiHand = handOf('s10 c8 d4'); // 22 -> discard 4 => R=18 < 19
    st.phase = 'aiForcedBust';
    st._calls = 0;
    const d = G.aiBustDecision(st);
    eq(d.action, 'transfer', 'easy reverse R=18 roll=0.1 -> transfer');
    eq(d.reverse, true, 'easy reverse flag');
    eq(d.remaining, 18, 'easy reverse R=18');
    eq(st._calls || 0, 1, 'easy reverse consumes RNG exactly once (R<19)');
  }
  {
    // R=18，roll=0.7 → 认输且消耗 1 次 RNG
    const st = G.createGame({ rng: () => { st._calls = (st._calls || 0) + 1; return 0.7; }, personality: 'easy' });
    G.startRound(st, 20);
    st.playerHand = handOf('h10 d9');
    st.aiHand = handOf('s10 c8 d4'); // R=18
    st.phase = 'aiForcedBust';
    st._calls = 0;
    const d = G.aiBustDecision(st);
    eq(d.action, 'concede', 'easy reverse R=18 roll=0.7 -> concede');
    eq(d.reverse, true, 'easy reverse flag on concede');
    eq(st._calls || 0, 1, 'easy reverse roll=0.7 consumes RNG exactly once');
  }
  {
    // R=20 >= 19，roll=0.7 → 同样掷骰认输（反甩不套 R>=19 门槛）
    const st = G.createGame({ rng: () => { st._calls = (st._calls || 0) + 1; return 0.7; }, personality: 'easy' });
    G.startRound(st, 20);
    st.playerHand = handOf('h10 d9');
    st.aiHand = handOf('s10 c10 d5'); // 25 -> discard 5 => R=20
    st.phase = 'aiForcedBust';
    st._calls = 0;
    const d = G.aiBustDecision(st);
    eq(d.action, 'concede', 'easy reverse R=20 roll=0.7 -> concede');
    eq(d.remaining, 20, 'easy reverse R=20');
    eq(st._calls || 0, 1, 'easy reverse R=20 roll=0.7 consumes RNG');
  }
  // 读心者负向：胜率 <=25% 仍必须反甩（玩家 11，R=16，低牌全已见 -> 胜率 0）
  {
    const st = G.createGame({ rng: G.createRng(22), personality: 'hard' });
    G.startRound(st, 20);
    st.playerHand = handOf('h2 d3 s6'); // 11
    st.aiHand = handOf('h10 c6 s6'); // 22 -> best discard c6 => R=16
    const lowIds = ['sA', 'hA', 'dA', 'cA', 's2', 'd2', 'c2', 's3', 'h3', 'c3', 's4', 'h4', 'd4', 'c4'];
    st.discard = handOf(lowIds.join(' '));
    const used = new Set(st.playerHand.concat(st.aiHand, st.discard).map(c => c.id));
    st.deck = G.createDeck().filter(c => !used.has(c.id));
    st.phase = 'aiForcedBust';
    const info = G.getTransferInfo(st, 'ai');
    eq(info.remainingByIndex[info.best[0]], 16, 'hard reverse R=16');
    eq(G.transferWinProbability(st, 16), 0, 'hard reverse winProb 0 with all low cards seen');
    const d = G.aiBustDecision(st);
    eq(d.action, 'transfer', 'hard reverses even when winProb <= 25% (no threshold)');
    eq(d.reverse, true, 'hard reverse flag');
  }
  // 普通回合（主动转嫁）阈值保持不变：读心者胜率 <=25% 不转嫁；G-05 文案为“对手直接输率（未计反甩）”
  {
    const st = G.createGame({ rng: G.createRng(22), personality: 'hard' });
    G.startRound(st, 20);
    st.playerHand = handOf('h2 d3 s6'); // 11
    st.aiHand = handOf('h10 c6 s6'); // 22 -> R=16
    const lowIds = ['sA', 'hA', 'dA', 'cA', 's2', 'd2', 'c2', 's3', 'h3', 'c3', 's4', 'h4', 'd4', 'c4'];
    st.discard = handOf(lowIds.join(' '));
    const used = new Set(st.playerHand.concat(st.aiHand, st.discard).map(c => c.id));
    st.deck = G.createDeck().filter(c => !used.has(c.id));
    st.phase = 'aiBust';
    const dLow = G.aiBustDecision(st);
    eq(dLow.action, 'concede', 'hard active bust still requires winProb > 25%');
    ok(dLow.reason.indexOf('对手直接输率') !== -1 && dLow.reason.indexOf('未计反甩') !== -1 && dLow.reason.indexOf('转嫁胜率') === -1, 'G-05 hard concede reason wording: ' + dLow.reason);
  }
  {
    // 池 B：对手直接输率 50% > 25% → 转嫁且日志用词为“对手直接输率（未计反甩）”
    const st = G.createGame({ rng: G.createRng(23), personality: 'hard' });
    G.startRound(st, 20);
    st.playerHand = handOf('h2 d3 s6'); // 11
    st.aiHand = handOf('h10 c6 s6'); // 22 -> R=16
    const lowIds = ['sA', 'hA', 'dA', 'cA', 's2', 'd2', 'c2', 's3', 'h3', 'c3', 's4', 'h4'];
    st.discard = handOf(lowIds.join(' '));
    st.deck = handOf('sA s2 s3 s4'); // 玩家 11 摸 A=12 / 2=13 / 3=14 / 4=15 均 < 16 → 4/4 直接输
    st.phase = 'aiBust';
    const dHigh = G.aiBustDecision(st);
    eq(dHigh.action, 'transfer', 'hard active bust transfers when direct-loss rate > 25%');
    ok(G.transferWinProbability(st, 16) > 0.25, 'G-05 probability value unchanged');
    ok(dHigh.reason.indexOf('对手直接输率') !== -1 && dHigh.reason.indexOf('未计反甩') !== -1 && dHigh.reason.indexOf('转嫁胜率') === -1, 'G-05 hard transfer reason wording: ' + dHigh.reason);
    ok(G.PERSONALITIES.hard.desc.indexOf('对手直接输率（未计反甩）') !== -1, 'G-05 hard personality desc wording');
  }
  // 小呆主动转嫁阈值保持不变：R=18 认输、R=19 转嫁
  {
    const mk = aiStr => {
      const st = G.createGame({ rng: G.createRng(21), personality: 'easy' });
      G.startRound(st, 20);
      st.playerHand = handOf('h10 d9');
      st.aiHand = handOf(aiStr);
      st.phase = 'aiBust';
      return st;
    };
    eq(G.aiBustDecision(mk('s10 c8 d4')).action, 'concede', 'easy active bust R=18 concedes');
    eq(G.aiBustDecision(mk('s10 c9 d4')).action, 'transfer', 'easy active bust R=19 transfers');
  }
}

/* ---------- 8. 转嫁链：AI 发起 → 玩家反甩 → AI 被强制摸爆且令牌已用 → 玩家胜 ---------- */
{
  const st = G.createGame({ rng: G.createRng(20), personality: 'medium' });
  G.startRound(st, 20);
  st.playerHand = handOf('h10 d9 d2'); // 21
  st.aiHand = handOf('s10 c10 d5'); // 25 bust -> discard 5 => 20
  st.deck = [C('d', 'K'), C('d', '3')]; // pop: 3 给玩家(21+3=24 爆)，K 给 AI(20+10=30 爆)
  st.phase = 'aiBust';
  st.chips = 100; st.roundStartChips = 100; st.roundDelta = 0;
  // AI 转嫁：弃 5，付 12，玩家强制摸 3 → 24 爆；玩家有令牌、有筹码、手牌 [10,9,2,3] 可弃 3 ->21
  const r1 = G.aiTransfer(st);
  eq(r1.ok, true, 'aiTransfer ok');
  eq(st.chips, 112, 'player got fee +12');
  eq(st.phase, 'playerForcedBust', 'player may reverse');
  const info = G.getTransferInfo(st, 'player');
  eq(info.can, true, 'player can reverse');
  eq(info.best.join(','), '3', 'discard the forced 3 leaves 21');
  const r2 = G.playerTransfer(st, 3);
  eq(r2.ok, true, 'player reverse ok');
  eq(r2.aiEval.total, 30, 'AI forced draw K -> 30 bust');
  eq(r2.aiEval.bust, true, 'AI bust');
  eq(st.phase, 'roundOver', 'AI token used -> settle');
  eq(st.lastResult.winner, 'player', 'player wins');
  // 玩家反甩后 21 点胜 → +24（6:5）；AI 转嫁费 +12、玩家反甩费 -12 抵消；总 +24 → 124
  eq(st.lastResult.baseDelta, 24, '21 payout +24 (6:5)');
  eq(st.lastResult.totalDelta, 24, 'net +24');
  eq(st.chips, 124, 'chips 124');
  eq(st.transfers.length, 2, '2 transfers');
  eq(st.tokenPlayer, 0, 'player token used');
  eq(st.tokenAI, 0, 'ai token used');
}
{
  // 玩家被强制摸牌爆牌但筹码不足 fee → 只能认输
  const st = G.createGame({ rng: G.createRng(21), personality: 'medium' });
  G.startRound(st, 50); // fee 30
  st.playerHand = handOf('h10 d9 d2'); // 21
  st.aiHand = handOf('s10 c10 d5'); // 25
  st.deck = [C('d', 'K')]; // player forced K → 31 bust
  st.phase = 'aiBust';
  st.chips = 30; st.roundStartChips = 30; st.roundDelta = 0;
  const r = G.aiTransfer(st);
  eq(st.chips, 30 + 30, 'player receives fee 30 -> 60');
  eq(st.phase, 'playerForcedBust', 'playerForcedBust');
  // 玩家现在筹码 60 >= 30 可以反甩！为了测试不足，改用筹码 0
  const st2 = G.createGame({ rng: G.createRng(22), personality: 'medium' });
  G.startRound(st2, 50);
  st2.playerHand = handOf('h10 d9 d2');
  st2.aiHand = handOf('s10 c10 d5');
  st2.deck = [C('d', 'K')];
  st2.phase = 'aiBust';
  st2.chips = 10; st2.roundStartChips = 10; st2.roundDelta = 0;
  // AI 付 30 → 玩家 30 >= 30 仍可反甩。 让玩家筹码为负数不可行；改为玩家令牌已用
  st2.chips = 0; st2.roundStartChips = 0;
  G.aiTransfer(st2);
  eq(st2.phase, 'playerForcedBust', 'forced bust');
  const info2 = G.getTransferInfo(st2, 'player');
  // 玩家 0 + AI fee 30 = 30 >= 30，仍够反甩；故这里应 can=true。仅测试筹码检查逻辑：
  eq(info2.can, true, 'after receiving fee player can afford');
  // 再测：玩家令牌已用 → 不能反甩 → 直接结算
  const st3 = G.createGame({ rng: G.createRng(23), personality: 'medium' });
  G.startRound(st3, 20);
  st3.playerHand = handOf('h10 d9 d2');
  st3.aiHand = handOf('s10 c10 d5');
  st3.deck = [C('d', 'K')];
  st3.phase = 'aiBust';
  st3.tokenPlayer = 0;
  st3.chips = 100; st3.roundStartChips = 100; st3.roundDelta = 0;
  const r3 = G.aiTransfer(st3);
  eq(st3.phase, 'roundOver', 'no token -> settle');
  eq(st3.lastResult.winner, 'ai', 'player loses');
  eq(st3.chips, 100 + 12 - 20, 'chips 92 (fee +12, lose -20)');
}

/* ---------- 9. AI 加牌策略 ---------- */
function mkState(personality, aiSpec, playerSpec, opts) {
  opts = opts || {};
  const st = G.createGame({ rng: G.createRng(100), personality: personality });
  st.phase = 'aiTurn';
  st.aiHand = handOf(aiSpec);
  st.playerHand = handOf(playerSpec);
  st.bet = 20;
  st.peekedByPlayer = !!opts.peeked;
  st.revealAI = !!opts.peeked;
  if (opts.discard) st.discard = handOf(opts.discard);
  const used = new Set(st.aiHand.concat(st.playerHand, st.discard).map(c => c.id));
  st.deck = opts.deck || G.createDeck().filter(c => !used.has(c.id));
  return st;
}
{
  // 小呆
  eq(G.aiShouldHit(mkState('easy', 'h10 d5', 'h10 d8')).hit, true, 'easy 15 hits');
  eq(G.aiShouldHit(mkState('easy', 'h10 d6', 'h10 d8')).hit, false, 'easy 16 stands');
  eq(G.aiShouldHit(mkState('easy', 'h10 d4', 'h10 d8', { peeked: true })).hit, true, 'easy peeked 14 hits');
  eq(G.aiShouldHit(mkState('easy', 'h10 d5', 'h10 d8', { peeked: true })).hit, false, 'easy peeked 15 stands');
  // 老K
  eq(G.aiShouldHit(mkState('medium', 'h10 d6', 'h10 d5')).hit, true, 'medium 16 hits (leading or not)');
  eq(G.aiShouldHit(mkState('medium', 'h10 d7', 'h10 d6')).hit, false, 'medium 17 > player 16 stands');
  eq(G.aiShouldHit(mkState('medium', 'h10 d7', 'h10 d8')).hit, true, 'medium 17 <= player 18 hits');
  eq(G.aiShouldHit(mkState('medium', 'h10 d9', 'h10 d9')).hit, true, 'medium 19 <= player 19 hits');
  eq(G.aiShouldHit(mkState('medium', 'h10 d10', 'h10 d9')).hit, false, 'medium 20 > player 19 stands');
  eq(G.aiShouldHit(mkState('medium', 'h10 d10', 'h10 d10')).hit, false, 'medium 20 <= player 20 stands (not <20)');
  eq(G.aiShouldHit(mkState('medium', 'hA dK', 'h10 d10')).hit, false, 'medium 21 stands');
  eq(G.aiShouldHit(mkState('medium', 'h10 d7', 'h10 d6', { peeked: true })).hit, false, 'medium peeked 17 leading stands');
  eq(G.aiShouldHit(mkState('medium', 'h10 d7', 'h10 d8', { peeked: true })).hit, false, 'medium peeked 17 trailing stands early');
  eq(G.aiShouldHit(mkState('medium', 'h10 d6', 'h10 d8', { peeked: true })).hit, false, 'medium peeked 16 trailing stands early');
  eq(G.aiShouldHit(mkState('medium', 'h10 d5', 'h10 d8', { peeked: true })).hit, true, 'medium peeked 15 hits');
  // 读心者：16 必加
  eq(G.aiShouldHit(mkState('hard', 'h10 d6', 'h10 d10')).hit, true, 'hard 16 hits');
  eq(G.aiShouldHit(mkState('hard', 'h10 d7', 'h10 d8')).hit, true, 'hard 17 behind 18 with safe cards hits');
  eq(G.aiShouldHit(mkState('hard', 'h10 d7', 'h10 d8')).safeRate > 0, true, 'hard safeRate > 0');
  // 构造无安全牌：17 点，所有剩余牌都是 5+（把 4 张 A、2、3、4 都放进玩家手/弃牌堆）
  {
    const st = mkState('hard', 'h10 d7', 'h10 d8', { discard: 'hA dA sA cA h2 d2 s2 c2 h3 d3 s3 c3 h4 d4 s4 c4' });
    eq(st.aiHand.concat(st.playerHand).some(c => c.id === 'h10'), true, 'sanity');
    const d = G.aiShouldHit(st);
    eq(d.total, 17, 'hard 17');
    eq(d.safeRate, 0, 'hard safeRate 0 when all low cards seen');
    eq(d.hit, false, 'hard 17 behind but no safe card -> stand');
  }
  // 17 平点停；17 领先停
  {
    const st = mkState('hard', 'h10 d7', 'h10 d7');
    // 牌堆里仍有 A?? 不行 玩家手牌重复 h10 已经不可能（两副牌 id 重复）... 换无重复手牌
    const st2 = mkState('hard', 'h9 d8', 'h10 d7');
    eq(G.aiShouldHit(st2).hit, false, 'hard 17 tie 17 stands');
    const st3 = mkState('hard', 'h10 d7', 'h9 d8'); // tie 17
    eq(G.aiShouldHit(st3).hit, false, 'hard 17 tie 17 stands (2)');
    const st4 = mkState('hard', 'h10 d8', 'h9 d7'); // 18 vs 16 leading
    eq(G.aiShouldHit(st4).hit, false, 'hard 18 leading 16 stands');
  }
  // 读心者被偷看后软 17 继续加（即使领先）
  {
    const st = mkState('hard', 'hA d6', 'h9 d6', { peeked: true }); // AI soft 17 (A=11), player 15
    eq(G.handValue(st.aiHand).soft, true, 'soft 17');
    const d = G.aiShouldHit(st);
    eq(d.hit, true, 'hard peeked soft 17 hits (press)');
    const st2 = mkState('hard', 'h10 d7', 'h9 d6', { peeked: true }); // hard 17 leading
    eq(G.aiShouldHit(st2).hit, false, 'hard peeked hard 17 leading stands');
    const st3 = mkState('hard', 'hA d6', 'h9 d6', { peeked: false }); // soft 17 leading, not peeked
    eq(G.aiShouldHit(st3).hit, false, 'hard soft 17 leading not peeked stands');
    // 软 17 被偷看后即使无安全牌也按字面继续加（反着施压）
    const st4 = mkState('hard', 'hA d6', 'h9 d6', { peeked: true, discard: 'h2 d2 s2 c2 h3 d3 s3 c3 h4 d4 s4 c4 h5 d5 s5 c5' });
    eq(G.aiShouldHit(st4).hit, true, 'hard peeked soft 17 hits even with no safe card');
  }
  // 读心者概率池：牌堆非空时取牌堆组成；牌堆空时取弃牌堆组成；都空返回 []
  {
    const st = mkState('easy', 'h10 d6', 'hA d2', { discard: 's3 c4' });
    eq(G.unseenCards(st).length, 46, 'pool is current deck (46 cards) when deck non-empty');
    const st2 = G.createGame({ rng: G.createRng(101), personality: 'hard' });
    st2.aiHand = handOf('h10 d6'); // 16
    st2.playerHand = handOf('hA d2');
    const poolCards = handOf('sA s2 s3 sK sQ');
    const seen2 = new Set(st2.aiHand.concat(st2.playerHand, poolCards).map(c => c.id));
    st2.deck = poolCards;
    st2.discard = G.createDeck().filter(c => !seen2.has(c.id));
    eq(G.drawPool(st2).length, 5, 'drawPool = 5 remaining unknown cards');
    eq(G.safeRate(st2).toFixed(4), '0.6000', 'safeRate: A,2,3 safe out of 5 = 0.6');
    // R-03：牌堆空 + 弃牌堆非空 → 概率池取即将重洗的弃牌堆组成
    const st3 = G.createGame({ rng: G.createRng(102), personality: 'hard' });
    st3.aiHand = handOf('h10 d6'); // 16，安全牌 A/2/3（14 张）
    st3.playerHand = handOf('hA d2');
    st3.discard = handOf('sA s2 s3 sK sQ'); // 5 张，其中 A/2/3 三张安全（A 按 1 不爆）
    st3.deck = []; // 牌堆抽空，下一张来自重洗的弃牌堆
    eq(G.drawPool(st3).length, 5, 'R-03 drawPool uses discard when deck empty');
    eq(G.safeRate(st3).toFixed(4), '0.6000', 'R-03 safeRate from discard pool: 3/5 = 0.6');
    // 转嫁胜率：玩家 [A,2]=13 或 3，R=16；玩家摸任意牌后 <= 16 且 < 16? 玩家摸牌后点数 <16 则 AI 胜；摸 A/2/3 仍 <16 → 3/5
    const b = mkState('hard', 'h10 d6', 'hA d2');
    b.deck = [];
    b.discard = handOf('sA s2 sK sQ sJ'); // 玩家 13 + A=14 / +2=15 均 <16；+K/+Q/+J 爆 → 5/5 全胜
    eq(G.transferWinProbability(b, 16), 1, 'R-03 transferWinProbability from discard pool (all 5 win)');
    const b2 = mkState('hard', 'h10 d6', 'hA d2');
    b2.deck = [];
    b2.discard = [];
    eq(G.drawPool(b2).length, 0, 'R-03 drawPool empty when deck and discard empty');
    eq(G.safeRate(b2), 0, 'R-03 safeRate 0 when pool empty');
    eq(G.transferWinProbability(b2, 16), 0, 'R-03 winProb 0 when pool empty');
    // 牌堆非空时忽略弃牌堆，只看牌堆组成（等价 unseenCards）
    const b3 = mkState('hard', 'h10 d6', 'hA d2');
    b3.deck = handOf('s7 s8'); // AI 16+7=23 / +8=24 均爆 → 安全率 0
    b3.discard = handOf('sA s2 s3');
    eq(G.drawPool(b3).length, 2, 'R-03 drawPool uses deck when non-empty');
    eq(G.safeRate(b3), 0, 'R-03 safeRate uses deck not discard when deck non-empty');
  }
}

/* ---------- 10. AI 加牌动作 / 起手爆 ---------- */
{
  const st = mkState('easy', 'h10 d6', 'h10 d6'); // duplicate ids not matter for aiHit
  st.deck = [C('d', 'K')];
  const r = G.aiHit(st);
  eq(r.ok, true, 'aiHit ok');
  eq(r.bust, true, 'AI busts on 10');
  eq(st.phase, 'aiBust', 'phase aiBust');
  eq(st.aiHand.length, 3, 'ai 3 cards');
  // R-08：暗牌未揭示时日志显示新摸牌牌名但不显示总点数；揭示后显示牌名+总点
  const stHidden = mkState('medium', 'h10 d6', 'h8 d7');
  stHidden.deck = [C('d', '2')];
  stHidden.revealAI = false;
  G.aiHit(stHidden);
  const logHidden = stHidden.log[stHidden.log.length - 1].text;
  ok(/加牌：.+2。$/.test(logHidden), 'R-08 hidden aiHit log includes new card name: ' + logHidden);
  ok(!/点/.test(logHidden), 'R-08 hidden aiHit log does not reveal total: ' + logHidden);
  const stReveal = mkState('medium', 'h10 d6', 'h8 d7');
  stReveal.deck = [C('d', '2')];
  stReveal.revealAI = true;
  G.aiHit(stReveal);
  const logReveal = stReveal.log[stReveal.log.length - 1].text;
  ok(/加牌：.+2，18 点。$/.test(logReveal), 'R-08 revealed aiHit log includes card name + total: ' + logReveal);
}
{
  const st = G.createGame({ rng: G.createRng(30), personality: 'easy' });
  G.startRound(st, 20);
  st.playerHand = handOf('h10 d9 d2'); // 21
  st.aiHand = handOf('s10 c10 d5'); // 25 bust at deal
  st.phase = 'aiTurn';
  st.deck = [C('d', 'A')]; // if AI were to hit
  const b = G.aiBeginTurn(st);
  eq(b.ok, true, 'aiBeginTurn ok');
  eq(b.bust, true, 'AI dealt bust detected');
  eq(st.phase, 'aiBust', 'phase aiBust');
  eq(st.aiHand.length, 3, 'AI did not draw extra card');
  const dec = G.aiBustDecision(st);
  eq(dec.remaining >= 17, true, 'easy remaining for [10,10,5] is 20');
  eq(dec.action, 'transfer', 'easy transfers with remaining 20');
}

/* ---------- 11. 21点 / 五龙 / 平局 赔付 ---------- */
{
  // 玩家 21 胜 AI 五龙 20 → 按玩家 21 6:5（1.2 倍）
  const st = G.createGame({ rng: G.createRng(40) });
  st.phase = 'aiTurn'; st.bet = 20; st.chips = 100; st.roundStartChips = 100;
  st.playerHand = handOf('h10 d8 s3'); // 21
  st.aiHand = handOf('s2 c3 d4 h5 c6'); // 20 five dragon
  st.deck = [C('d', 'A')];
  G.aiStand(st);
  eq(st.lastResult.winner, 'player', 'player wins');
  eq(st.lastResult.aiEval.fiveDragon, true, 'AI has five dragon 20');
  eq(st.lastResult.baseDelta, 24, 'player 21 -> +24 (bet 20, 6:5)');
  eq(st.chips, 124, 'chips 124');
}
{
  // 玩家五龙 18 胜 AI 20 → +2B
  const st = G.createGame({ rng: G.createRng(41) });
  st.phase = 'aiTurn'; st.bet = 20; st.chips = 100; st.roundStartChips = 100;
  st.playerHand = handOf('h2 d3 s4 c5 d4'); // 18 five: 2+3+4+5+4=18
  st.aiHand = handOf('s10 c7'); // 17
  st.deck = [C('d', 'A')];
  G.aiStand(st);
  eq(st.lastResult.winner, 'player', 'player wins');
  eq(st.lastResult.playerEval.fiveDragon, true, 'player five dragon 18');
  eq(st.lastResult.baseDelta, 40, 'five -> +40');
}
{
  // 平局：退还下注，费用不退
  const st = G.createGame({ rng: G.createRng(42) });
  st.phase = 'aiTurn'; st.bet = 20; st.chips = 98; st.roundStartChips = 100;
  st.roundDelta = -2; st.peekDelta = -2;
  st.playerHand = handOf('h10 d9'); // 19
  st.aiHand = handOf('s10 c9'); // 19
  st.deck = [C('d', 'A')];
  G.aiStand(st);
  eq(st.lastResult.winner, 'tie', 'tie');
  eq(st.lastResult.baseDelta, 0, 'tie base 0');
  eq(st.lastResult.totalDelta, -2, 'peek fee 2 not refunded');
  eq(st.chips, 98, 'chips 98');
}
{
  // AI 胜只收本金：玩家 20 负 AI 21 → -B（不给 AI 1.2 倍）
  const st = G.createGame({ rng: G.createRng(43) });
  st.phase = 'aiTurn'; st.bet = 50; st.chips = 100; st.roundStartChips = 100;
  st.playerHand = handOf('h10 d10'); // 20
  st.aiHand = handOf('sA cK'); // 21
  st.deck = [C('d', 'A')];
  G.aiStand(st);
  eq(st.lastResult.winner, 'ai', 'ai wins');
  eq(st.lastResult.baseDelta, -50, 'AI win only takes stake -50');
  eq(st.chips, 50, 'chips 50');
}
{
  // 玩家停牌后 AI 停牌；AI 21 点时玩家普通 20 输
  const st = G.createGame({ rng: G.createRng(44), personality: 'easy' });
  G.startRound(st, 10);
  st.playerHand = handOf('h10 d9 d2'); // 21
  st.aiHand = handOf('s10 c9 d2'); // 21
  st.deck = [C('d', 'K')];
  eq(G.playerStand(st).ok, true, 'playerStand ok');
  eq(st.phase, 'aiTurn', 'aiTurn');
  const b = G.aiBeginTurn(st);
  eq(b.bust, false, 'not bust');
  const mv = G.aiNextMove(st);
  eq(mv.action, 'stand', 'easy 21 stands');
  G.aiStand(st);
  eq(st.lastResult.winner, 'tie', '21 vs 21 tie');
}
{
  // 玩家起手爆牌 → 直接 playerBust
  const st = G.createGame({ rng: G.createRng(45) });
  // 强制第一轮发牌爆牌：直接设置状态模拟
  G.startRound(st, 20);
  st.playerHand = handOf('h10 d10 d5');
  st.phase = 'playerBust';
  eq(G.playerHit(st).ok, false, 'cannot hit when bust');
  eq(G.playerStand(st).ok, false, 'cannot stand when bust');
  const r = G.playerConcede(st);
  eq(r.ok, true, 'playerConcede ok');
  eq(st.phase, 'roundOver', 'roundOver');
  eq(st.lastResult.winner, 'ai', 'player concedes -> loses');
  eq(st.lastResult.baseDelta, -20, 'lose 20');
}

/* ---------- 12. 牌堆耗尽洗回 ---------- */
{
  const st = G.createGame({ rng: G.createRng(50) });
  G.startRound(st, 20);
  st.playerHand = handOf('h2 d3 s4');
  st.phase = 'playerTurn';
  st.deck = [];
  st.discard = handOf('c5 d6 s7 h8 c9 d10');
  const r = G.playerHit(st);
  eq(r.ok, true, 'hit with empty deck works');
  eq(st.reshuffles, 1, 'reshuffled discard into deck');
  eq(st.playerHand.length, 4, 'player got a card');
  eq(st.discard.length, 0, 'discard emptied');
  eq(st.deck.length, 5, 'deck 5 left');
}

/* ---------- 13. 破产与重置 ---------- */
{
  const st = G.createGame({ rng: G.createRng(60) });
  G.startRound(st, 20);
  st.phase = 'aiTurn'; st.bet = 20; st.chips = 15; st.roundStartChips = 35;
  st.playerHand = handOf('h10 d8'); // 18
  st.aiHand = handOf('sA cK'); // 21
  st.deck = [C('d', 'A')];
  G.aiStand(st);
  eq(st.chips, 0, 'insufficient remaining chips for full stake -> clamped to 0 (never negative)');
  eq(st.lastResult.baseDelta, -15, 'baseDelta limited to available chips');
  eq(st.phase, 'roundOver', 'roundOver');
  eq(G.nextRound(st).ok, false, 'chips < 10 -> bankrupt');
  eq(G.nextRound(st).reason, 'bankrupt', 'reason bankrupt');
  st.maxChips = 320;
  st.tokenPlayer = 0; st.tokenAI = 0;
  G.resetBankrupt(st);
  eq(st.chips, 200, 'reset chips 200');
  eq(st.maxChips, 320, 'maxChips preserved when > 200');
  eq(st.phase, 'betting', 'phase betting after reset');
  eq(st.tokenPlayer, 1, 'R-02 resetBankrupt restores tokenPlayer=1');
  eq(st.tokenAI, 1, 'R-02 resetBankrupt restores tokenAI=1');
  eq(st.roundStartChips, 200, 'R-02 resetBankrupt roundStartChips=chips=200');
  eq(G.startRound(st, 50).ok, true, 'can play after reset');
}
{
  // R-02：低 maxChips 时 resetBankrupt 抬到至少 200
  const st = G.createGame({ rng: G.createRng(63), chips: 100 });
  st.maxChips = 120;
  st.tokenPlayer = 0; st.tokenAI = 0;
  G.resetBankrupt(st);
  eq(st.chips, 200, 'R-02 low max reset chips 200');
  eq(st.maxChips, 200, 'R-02 resetBankrupt maxChips floor 200');
  eq(st.tokenPlayer, 1, 'R-02 low max tokenPlayer 1');
  eq(st.tokenAI, 1, 'R-02 low max tokenAI 1');
  st.maxChips = 10;
  G.resetBankrupt(st);
  eq(st.maxChips, 200, 'R-02 resetBankrupt maxChips floor 200 from 10');
}
{
  // R-06：setPersonality 仅下注阶段生效
  const st = G.createGame({ rng: G.createRng(64), personality: 'easy' });
  eq(G.setPersonality(st, 'hard'), 'hard', 'R-06 can switch in betting');
  G.startRound(st, 10);
  if (st.phase === 'playerBust') { st.playerHand = handOf('h10 d9 d2'); st.phase = 'playerTurn'; }
  eq(G.setPersonality(st, 'medium'), 'hard', 'R-06 ignored outside betting');
  eq(st.personality, 'hard', 'R-06 personality unchanged mid-round');
}
{
  // 筹码不足下注，但>=10：只能选较低注
  const st = G.createGame({ rng: G.createRng(61), chips: 30 });
  eq(G.startRound(st, 50).ok, false, '30 chips cannot bet 50');
  eq(G.startRound(st, 20).ok, true, '30 chips can bet 20');
}
{
  // 最高筹码追踪
  const st = G.createGame({ rng: G.createRng(62) });
  eq(st.maxChips, 200, 'max 200');
  G.startRound(st, 20);
  st.chips = 190; st.phase = 'playerTurn';
  st.phase = 'aiTurn'; st.bet = 20; st.roundStartChips = 190;
  st.playerHand = handOf('hA dK'); // 21
  st.aiHand = handOf('s10 c9'); // 19
  st.deck = [C('d', 'A')];
  G.aiStand(st);
  eq(st.chips, 214, 'chips 214 (190 + 24)');
  eq(st.maxChips, 214, 'maxChips updated to 214');
}

/* ---------- 14. 随机整局模拟（不变量检查） ---------- */
{
  function checkInvariants(st, label) {
    const all = st.playerHand.concat(st.aiHand, st.deck, st.discard);
    const ids = new Set(all.map(c => c.id));
    ok(ids.size === all.length, label + ': no duplicate cards in hands/deck/discard');
    ok(all.length === 52, label + ': 52 cards total (' + all.length + ')');
    ok(st.chips >= 0, label + ': chips non-negative (' + st.chips + ')');
    ok(Number.isInteger(st.chips), label + ': chips integer');
  }
  for (let seed = 1; seed <= 40; seed++) {
    const rng = G.createRng(seed * 977 + 13);
    const st = G.createGame({ rng: rng, personality: ['easy', 'medium', 'hard'][seed % 3] });
    let rounds = 0;
    while (rounds < 12) {
      if (st.phase === 'roundOver') {
        if (st.chips < 10) { G.resetBankrupt(st); continue; }
        const nr = G.nextRound(st);
        ok(nr.ok, 'seed ' + seed + ' nextRound ok');
        continue;
      }
      if (st.phase === 'betting') {
        const afford = G.BET_OPTIONS.filter(b => b <= st.chips);
        if (!afford.length) { G.resetBankrupt(st); continue; }
        const bet = afford[Math.floor(rng() * afford.length)];
        const r = G.startRound(st, bet);
        ok(r.ok, 'seed ' + seed + ' startRound ok');
        checkInvariants(st, 'seed ' + seed + ' after deal');
        rounds++;
        continue;
      }
      if (st.phase === 'playerBust') {
        const info = G.getTransferInfo(st, 'player');
        if (info.can && rng() < 0.7) {
          const tr = G.playerTransfer(st);
          ok(tr.ok, 'transfer ok (initial bust)');
          checkInvariants(st, 'seed ' + seed + ' after player transfer');
        } else {
          G.playerConcede(st);
        }
        continue;
      }
      if (st.phase === 'playerTurn') {
        const roll = rng();
        // 随机偷看 / 加牌 / 停牌
        if (roll < 0.12 && !st.peekUsed && st.chips >= G.PEEK_COST) {
          const pr = G.playerPeek(st);
          ok(pr.ok, 'peek ok');
        } else if (roll < 0.65) {
          const before = st.chips;
          const hr = G.playerHit(st);
          ok(hr.ok, 'hit ok');
          checkInvariants(st, 'seed ' + seed + ' after hit');
          if (st.phase === 'playerBust') {
            const info = G.getTransferInfo(st, 'player');
            if (info.can && rng() < 0.7) {
              const tr = G.playerTransfer(st);
              ok(tr.ok, 'transfer ok');
              checkInvariants(st, 'seed ' + seed + ' after player transfer');
            } else {
              G.playerConcede(st);
            }
          }
        } else {
          G.playerStand(st);
        }
        continue;
      }
      if (st.phase === 'aiTurn') {
        const b = G.aiBeginTurn(st);
        ok(b.ok, 'aiBeginTurn ok');
        if (b.bust) continue;
        let guard = 0;
        while (st.phase === 'aiTurn' && guard++ < 30) {
          const mv = G.aiNextMove(st);
          if (mv.action === 'hit') {
            G.aiHit(st);
            checkInvariants(st, 'seed ' + seed + ' after ai hit');
          } else if (mv.action === 'stand') {
            G.aiStand(st);
          } else {
            ok(false, 'unexpected ai move ' + mv.action);
            break;
          }
        }
        ok(guard < 30, 'AI turn terminates');
        continue;
      }
      if (st.phase === 'aiBust' || st.phase === 'aiForcedBust') {
        const dec = G.aiBustDecision(st);
        if (dec.action === 'transfer') {
          const tr = G.aiTransfer(st);
          ok(tr.ok, 'aiTransfer ok');
          checkInvariants(st, 'seed ' + seed + ' after ai transfer');
        } else {
          G.aiConcede(st);
        }
        continue;
      }
      if (st.phase === 'playerForcedBust') {
        const info = G.getTransferInfo(st, 'player');
        if (info.can && rng() < 0.5) {
          const tr = G.playerTransfer(st);
          ok(tr.ok, 'player reverse ok');
          checkInvariants(st, 'seed ' + seed + ' after player reverse');
        } else {
          G.playerConcede(st);
        }
        continue;
      }
      ok(false, 'unexpected phase ' + st.phase);
      break;
    }
    // 每个完成的 roundOver 校验 lastResult.totalDelta 与 chips 一致
    if (st.lastResult) {
      eq(st.lastResult.totalDelta, st.chips - st.roundStartChips, 'seed ' + seed + ' totalDelta matches chips');
    }
  }
}

console.log('\n核心规则测试完成：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
if (fail > 0) process.exit(1);
