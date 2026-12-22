# 《21点：爆点转嫁》规则用例集（rule-cases）

> **变更说明（2026-12-22）**：
> - 第一轮已按 `docs/review-rules.md`（R-04）对齐最终裁定与修复后的 `js/core.js` 实现；
> - **2026-12-22 平衡调参第二轮**同步更新参数：初始筹码/破产重置/最高筹码下限 100→**200**；21点胜赔率 3:2（1.5×）→**6:5（1.2×；10→+12、20→+24、50→+60）**；偷看费 5→**2 筹码**。
> - **2026-12-22 平衡调参最终微调（转嫁费 75%→60%）**：转嫁费 `ceil(3B/4)`→**`ceil(3B/5)`**（10→6、20→12、50→30）；其余参数/规则/AI 策略/反甩裁定不变。
> - 全部用例使用实际卡牌对象/ID（`sA`、`h10` 等，十点为 `10`）与实际 core API（`createGame`/`playerHand`/`aiHand`/`deck.pop()` 等）。
> - C16/C17 使用 mulberry32 `createRng(seed)` 实际首值（seed=1 → `0.627074`；seed=2 → `0.734251`）。
> - C28 为筹码钳制 0（初始 10，偷看 2 + 转嫁 6 后剩 2，落败 `baseDelta=-2`，最终 `chips=0`）+ 破产重置 200 + `token=1 / maxChips=200 / roundStartChips=200`。
> - C40（老K R=16 对18仍反甩）、C41（读心者直接输率≤25%仍反甩）、C42a/C42b（小呆 R=18 的 70% 骰两分支）、C43（牌堆空时读心者按待重洗弃牌堆组成计算概率）保持覆盖。
> - 本文所有用例已用 Node 直接加载当前 `js/core.js` 逐条核验（44 条用例 / 45 项检查全部通过；含 C28 重置检查与 C42a/C42b 两分支）。

## 通用约定与可复现夹具

- 卡牌 ID：`h/d/s/c` + `A,2..9,10,J,Q,K`（10 点为 `'10'`，不是 `'T'`）；`createDeck()` 返回 `{suit,rank,id}` 对象，`byId(id)` 从 52 张中查找。
- 牌堆是栈：**`deck` 末尾是顶**，`drawCard` 用 `deck.pop()`。`makeState` 接受 `deckTop`（数组首项先抽），内部用 `rest.concat(deckTop.slice().reverse())` 构造牌堆，使其 `pop()` 顺序严格等于 `deckTop`。
- 默认初始 `chips=200`、`bet=10`（注明初始 10 等边界用例除外）；`makeState` 自动把 52 张中未出现在 `player/ai/deckTop/discard` 的剩余牌按 `createDeck()` 顺序放入 `deck`，保证读心者概率池是完整剩余牌组成。
- 费用/赔率参数：初始/重置筹码 **200**；21点胜 **1.2×（6:5）**；五龙 2×；普通 1×；转嫁费 **`ceil(3×bet/5)`（60%）**（10→6、20→12、50→30）；偷看费 **2**；破产线仍为 `<10`；下注 10/20/50。
- 动作函数均**原地修改 `state`** 并返回结果对象；用例中的 `runAi(s)`、`handleAiBust(s)` 是测试辅助函数，按 `js/game.js` 的真实调用顺序封装 core 函数：

```js
const Core = require('./js/core.js');
const ALL = Core.createDeck();
const byId = id => { const c = ALL.find(x => x.id === id); if (!c) throw new Error('bad card ' + id); return c; };

function makeState({ chips=200, personality='medium', bet=10, player, ai, deckTop=[], discard=[],
                     phase='playerTurn', tokenPlayer=1, tokenAI=1, rng=Core.createRng(1),
                     roundStartChips, revealAI=false, peekUsed=false, peekedByPlayer=false }) {
  const s = Core.createGame({ chips, personality, rng });
  s.bet = bet; s.round = 1; s.roundStartChips = roundStartChips != null ? roundStartChips : chips;
  s.playerHand = player.map(byId); s.aiHand = ai.map(byId);
  const used = new Set([...player, ...ai, ...deckTop, ...discard]);
  const rest = ALL.filter(c => !used.has(c.id));
  s.deck = rest.concat(deckTop.slice().reverse().map(byId)); // pop 顺序 = deckTop
  s.discard = discard.map(byId);
  s.phase = phase; s.tokenPlayer = tokenPlayer; s.tokenAI = tokenAI;
  s.revealAI = revealAI; s.peekUsed = peekUsed; s.peekedByPlayer = peekedByPlayer;
  return s;
}

function handleAiBust(s) {                 // 仅在 phase 为 aiBust/aiForcedBust 时调用
  const dec = Core.aiBustDecision(s);
  if (dec.action === 'transfer') return { dec, res: Core.aiTransfer(s) };
  if (dec.action === 'concede')  return { dec, res: Core.aiConcede(s) };
  throw new Error('bad decision ' + JSON.stringify(dec));
}

function runAi(s) {                        // 对应 game.js：aiBeginTurn -> 循环 aiNextMove/aiHit/aiStand -> handleAiBust
  const begin = Core.aiBeginTurn(s);
  if (begin.bust) return handleAiBust(s);
  let guard = 0;
  while (s.phase === 'aiTurn' && guard++ < 30) {
    const mv = Core.aiNextMove(s);
    if (mv.action === 'hit') {
      Core.aiHit(s);
      if (s.phase === 'aiBust') return handleAiBust(s);
    } else if (mv.action === 'stand') {
      Core.aiStand(s); return;
    } else if (mv.action === 'bust') {
      Core.aiBeginTurn(s); return handleAiBust(s);
    } else throw new Error('bad move ' + JSON.stringify(mv));
  }
  if (s.phase === 'aiBust' || s.phase === 'aiForcedBust') return handleAiBust(s);
}
```

- 断言字段缩写：`winner=lastResult.winner`；`pt=lastResult.playerEval.type`（`'normal'|'21'|'five'|'bust'`）；`aiType=lastResult.aiEval.type`；`baseΔ=lastResult.baseDelta`；`totalΔ=lastResult.totalDelta`；`transferΔ=lastResult.transferDelta`；`peekΔ=lastResult.peekDelta`；`pv/av=lastResult.playerEval.total/aiEval.total`；`chips/peak=maxChips`。
- 牌顶说明：`deckTop` 只列会被实际抽到的牌；其余牌自动由 `makeState` 补全为完整 52 张剩余牌。

---

## 用例索引

| 分组 | 编号 | 覆盖点 |
|---|---|---|
| 牌型与结算 | C01–C06 | 普通胜、21点胜（6:5）、五龙胜、五龙+21、平局、玩家负 |
| 玩家爆牌/转嫁 | C07–C12 | 起手爆认输、转嫁后赢/输/平、转嫁链玩家爆/不爆 |
| AI 转嫁/起手爆 | C13–C15, C39 | AI 主动转嫁、AI 转嫁→玩家反甩、AI 起手爆、小呆普通转嫁不掷骰 |
| 小呆 70% 反甩 | C16–C17 | seed=1（0.627074）反甩；seed=2（0.734251）忘记认输 |
| 偷看与性格调整 | C18–C20, C36 | 偷看费 2、偷看改变小呆、偷看后转嫁、偷看+老K停、偷看+平局不退费 |
| 老K 决策 | C21–C22 | 17 平点加牌、领先停牌 |
| 小呆 决策 | C23, C37 | 15 加牌、16 停牌 |
| 读心者 决策 | C24–C27 | 落后加牌、普通转嫁 >25%、≤25% 认输、被偷看软17加牌 |
| 强制摸牌与五龙 | C33 | 强制摸牌成五龙按 2:1 |
| 费用/钳制0/破产/重置 | C28–C29 | 初始10、偷看2+转嫁6→钳制0→破产→重置200（含 token/maxChips/roundStartChips） |
| 认输优先级/赔付 | C34–C35 | 玩家认输时 AI 也爆、AI 认输时玩家 21 按 6:5（1.2×） |
| 边界守卫/牌堆 | C30–C32, C38 | 牌堆耗尽重洗、无合法弃牌、筹码不足转嫁费、偷看守卫（<2） |
| 反甩负向 | C40–C42 | 老K R=16 仍反甩、读心者 ≤25% 仍反甩、小呆 R=18 掷骰两分支 |
| 牌堆空概率池 | C43 | deck=[] 时读心者按待重洗 discard 组成计算 safeRate |

---

## C01 普通胜（小呆）

- 状态：`makeState({personality:'easy', bet:10, player:['sK','d9','cA'], ai:['h8','c7','d2'], phase:'playerTurn'})`（玩家 20，AI 17；初始 200）。
- 动作：`playerStand(s); runAi(s);`
- 断言：`phase==='roundOver'`，`winner==='player'`，`pt==='normal'`，`baseΔ===10`，`totalΔ===10`，`chips===210`，`peak===210`，`tokenPlayer/tokenAI===1`。

## C02 21点胜（老K，20 不追；6:5 赔率）

- 状态：`makeState({personality:'medium', bet:20, player:['sA','dK','cQ'], ai:['hQ','c5','d5'], phase:'playerTurn'})`（玩家 21，AI 20）。
- 动作：`playerStand(s); runAi(s);`（老K 20≥20 停）
- 断言：`winner==='player'`，`pt==='21'`，`baseΔ===24`（1.2×20，即 6:5），`totalΔ===24`，`chips===224`，`peak===224`。

## C03 五龙胜

- 状态：`makeState({personality:'easy', bet:10, player:['s3','d4','c5'], ai:['s8','d8','hA'], deckTop:['h2','c6'], phase:'playerTurn'})`（玩家 12，AI 17）。
- 动作：`playerHit(s);`（h2→14）`playerHit(s);`（c6→20，5 张）`playerStand(s); runAi(s);`
- 断言：`winner==='player'`，`pt==='five'`，`pv===20`，`baseΔ===20`（2×10），`chips===220`，`peak===220`。

## C04 五龙 + 21 重叠（按五龙 2:1）

- 状态：`makeState({personality:'medium', bet:20, player:['s2','d3','c4'], ai:['hQ','c6','s4'], deckTop:['h5','d7'], phase:'playerTurn'})`（玩家 9，AI 20）。
- 动作：`playerHit(s);`（h5→14）`playerHit(s);`（d7→21，5 张）`playerStand(s); runAi(s);`
- 断言：`winner==='player'`，`pt==='five'`，`pv===21`，`baseΔ===40`（2×20，不是 1.2×20=24），`chips===240`。

## C05 平局

- 状态：`makeState({personality:'easy', bet:20, player:['sK','d6','c3'], ai:['hQ','c7','d2'], phase:'playerTurn'})`（双方 19）。
- 动作：`playerStand(s); runAi(s);`
- 断言：`winner==='tie'`，`baseΔ===0`，`totalΔ===0`，`chips===200`。

## C06 玩家负（老K 20 停）

- 状态：`makeState({personality:'medium', bet:10, player:['sK','d5','c3'], ai:['hQ','c8','d2'], phase:'playerTurn'})`（玩家 18，AI 20）。
- 动作：`playerStand(s); runAi(s);`
- 断言：`winner==='ai'`，`baseΔ===-10`，`totalΔ===-10`，`chips===190`，`peak===200`。

## C07 玩家起手爆牌认输（含合法/最优弃牌）

- 状态：`makeState({personality:'medium', bet:10, player:['sK','dQ','c5'], ai:['h9','c6','d2'], phase:'playerBust'})`（玩家 25）。
- 动作前检查：`info = getTransferInfo(s,'player')` → `info.legal.join(',')==='0,1,2'`、`info.best.join(',')==='2'`、`info.maxRemaining===20`、`info.fee===6`。
- 动作：`playerConcede(s);`
- 断言：`winner==='ai'`，`baseΔ===-10`，`chips===190`，`peak===200`。

## C08 起手爆转嫁 → AI 被迫摸爆且无合法弃牌（立即结算玩家胜）

- 状态：`makeState({personality:'medium', bet:10, player:['sK','dQ','c5'], ai:['hK','cQ','d10'], deckTop:['sJ'], phase:'playerBust'})`（玩家 25，AI 30）。
- 动作：`r = playerTransfer(s, 2);`
  - 弃 `c5` → 玩家 `[sK,dQ]=20`；fee **6** → `chips=194`；玩家令牌=0；强制 AI 摸 `sJ` → `[hK,cQ,d10,sJ]=40`；
  - AI 无合法弃牌（任意弃 1 张剩 30>21）→ `getTransferInfo(s,'ai').can===false` → `playerTransfer` **直接结算玩家胜**，`r.settled===true`，`phase==='roundOver'`。
- 断言：`winner==='player'`，`pt==='normal'`，`baseΔ===10`，`totalΔ===4`，`transferΔ===-6`，`chips===204`，`peak===204`，`tokenPlayer===0`，`tokenAI===1`，`aiHand` id 为 `hK,cQ,d10,sJ`。

## C09 玩家转嫁 → AI 被迫摸 21 点，AI 胜

- 状态：`makeState({personality:'medium', bet:10, player:['sK','dQ','c5'], ai:['h7','c8','d2'], deckTop:['d4'], phase:'playerBust'})`（玩家 25，AI 17）。
- 动作：`r = playerTransfer(s, 2);` → 玩家 20；fee 6 `chips=194`；AI 抽 `d4` → `[h7,c8,d2,d4]=21` ≤21 立即 `settle`，`r.settled===true`。
- 断言：`winner==='ai'`，`aiType==='21'`，`av===21`，`baseΔ===-10`，`totalΔ===-16`，`transferΔ===-6`，`chips===184`，`peak===200`。

## C10 玩家转嫁 → AI 被迫摸 20 点，平局

- 状态：`makeState({personality:'medium', bet:10, player:['sK','dQ','c5'], ai:['h7','c8','d2'], deckTop:['c3'], phase:'playerBust'})`。
- 动作：`r = playerTransfer(s, 2);` → AI 抽 `c3` → 20。
- 断言：`winner==='tie'`，`baseΔ===0`，`totalΔ===-6`，`transferΔ===-6`，`chips===194`，`peak===200`。

## C11 转嫁链：玩家甩 → 老K 反甩 → 玩家二次摸爆、令牌已用（自动结算玩家负）

- 状态：`makeState({personality:'medium', bet:10, player:['sK','dQ','c5'], ai:['h9','c8','d7'], deckTop:['d4','h5'], phase:'playerBust'})`（玩家 25，AI 24）。
- 动作：
  1. `playerTransfer(s, 2)`：玩家弃 `c5`→20；fee 6 → `chips=194`；`tokenPlayer=0`；AI 抽 `d4` → `[h9,c8,d7,d4]=28` 爆 → `phase==='aiForcedBust'`。
  2. `h = handleAiBust(s)`：AI `legalDiscards` 最优 `d7`（index 2，R=21）；老K 反甩 `action==='transfer'`，`aiTransfer` 弃 `d7`、`chips+=6`→200、`tokenAI=0`、强制玩家抽 `h5` → `[sK,dQ,h5]=25` 爆；玩家令牌已用 → `getTransferInfo(s,'player').can===false` → `aiTransfer` **直接结算 AI 胜**，`h.res.settled===true`。
- 断言：`phase==='roundOver'`，`winner==='ai'`，`baseΔ===-10`，`totalΔ===-10`，`transferΔ===0`，`chips===190`，`peak===200`，双方令牌 0，AI 手牌 `h9,c8,d4`。

## C12 转嫁链：玩家甩 → 老K 反甩 → 玩家摸到 21 点胜（6:5）

- 状态：`makeState({personality:'medium', bet:10, player:['sK','dQ','c5'], ai:['h9','c8','d5'], deckTop:['d3','sA'], phase:'playerBust'})`（玩家 25，AI 22）。
- 动作：
  1. `playerTransfer(s, 2)`：玩家弃 `c5`→20，fee 6 → `chips=194`；AI 抽 `d3` → `[h9,c8,d5,d3]=25` 爆 → `phase==='aiForcedBust'`。
  2. `handleAiBust(s)`：AI 最优弃 `d5`（index 2，R=20）；老K 反甩；`aiTransfer` 弃 `d5`、`chips+=6`→200、强制玩家抽 `sA` → `[sK,dQ,sA]=21` ≤21 → 立即 `settle`。
- 断言：`phase==='roundOver'`，`winner==='player'`，`pt==='21'`，`pv===21`，`baseΔ===12`（1.2×10），`totalΔ===12`，`transferΔ===0`，`chips===212`，`peak===212`，AI 手牌 `h9,c8,d3`。

## C13 AI 主动转嫁（老K）→ 玩家摸 19 → AI 21 胜（峰值含 +F）

- 状态：`makeState({personality:'medium', bet:10, player:['sK','d5','c3'], ai:['h9','c5','d2'], deckTop:['hK','sA'], phase:'playerTurn'})`（玩家 18，AI 16）。
- 动作：`playerStand(s); runAi(s);`
  - AI 16≤16 加 `hK` → 26 爆（`phase='aiBust'`）；`aiBustDecision`：最优弃 `c5`（R=21）；老K 普通转嫁条件 `R>=17 && R>=18` → transfer；`aiTransfer` 弃 `c5`、`chips+=6`→206、`peak=206`、`tokenAI=0`、强制玩家抽 `sA` → 19 ≤21 立即 `settle`。
- 断言：`winner==='ai'`，`baseΔ===-10`，`totalΔ===-4`，`transferΔ===6`，`chips===196`，`peak===206`，`tokenAI===0`。

## C14 AI 转嫁 → 玩家被迫摸爆 → 玩家反甩 → AI 被迫摸爆无令牌（自动结算玩家胜）

- 状态：`makeState({personality:'medium', bet:10, player:['sK','d5','c3'], ai:['h9','c5','d2'], deckTop:['hK','hQ','d4'], phase:'playerTurn'})`。
- 动作：
  1. `playerStand(s); runAi(s);`：AI 16 加 `hK`→26 爆；`aiBustDecision` transfer（R21）；`aiTransfer` 弃 `c5`、+6（206）、强制玩家抽 `hQ` → `[sK,d5,c3,hQ]=28` 爆；玩家令牌未用且 `legal=[0,3]` → `phase==='playerForcedBust'`。
  2. `playerTransfer(s, 3)`：玩家弃 `hQ`→`[sK,d5,c3]=18`，fee 6 → `chips=200`，`tokenPlayer=0`，强制 AI 抽 `d4` → `[h9,d2,hK,d4]=25` 爆；AI 令牌已用 → `getTransferInfo(s,'ai').can===false` → 直接结算玩家胜，`settled===true`。
- 断言：`phase==='roundOver'`，`winner==='player'`，`pt==='normal'`，`pv===18`，`baseΔ===10`，`totalΔ===10`，`transferΔ===0`，`chips===210`，`peak===210`，双方令牌 0，AI 手牌 `h9,d2,hK,d4`。

## C15 AI 起手爆（小呆）：普通转嫁 R=18<19 直接认输

- 状态：`makeState({personality:'easy', bet:10, player:['sQ','d5','c3'], ai:['hK','c8','d7'], phase:'playerTurn'})`（玩家 18，AI 25 起手爆）。
- 动作：`playerStand(s); runAi(s);`
  - `aiBeginTurn` 检测 AI>21 → `phase='aiBust'`；`aiBustDecision`（`reverse=false`）：`bestDiscard([hK,c8,d7])` 弃 `d7`→R=18<19 → concede；`aiConcede` 强制玩家胜。
- 断言：`winner==='player'`，`pt==='normal'`，`baseΔ===10`，`totalΔ===10`，`chips===210`，`peak===210`，`tokenAI===1`。

## C16 小呆反甩 70% 骰：seed=1（roll=0.627074<0.7）反甩 → 玩家爆输

- 状态：`makeState({personality:'easy', bet:10, player:['sK','dQ','c5'], ai:['h9','c8','d4'], deckTop:['hK','h2'], phase:'playerBust', rng:Core.createRng(1)})`（玩家 25，AI 21）。
- 动作：
  1. `playerTransfer(s, 2)`：弃 `c5`→20；fee 6 → `chips=194`；`tokenPlayer=0`；AI 抽 `hK` → `[h9,c8,d4,hK]=31` 爆 → `phase==='aiForcedBust'`。
  2. `h = handleAiBust(s)`：AI 基本条件满足（R=21，`bestIndex=3` 弃 `hK`）；`aiBustDecision` 为 `easy` 反甩 → 消耗 RNG，`roll = 0.627074 < 0.7` → `action='transfer'`, `reverse=true`；`aiTransfer` 弃 `hK`、`chips+=6`→200、`tokenAI=0`、强制玩家抽 `h2` → `[sK,dQ,h2]=22` 爆；玩家令牌已用 → 直接结算 AI 胜（`h.res.settled===true`）。
- 断言：`phase==='roundOver'`，`winner==='ai'`，`baseΔ===-10`，`totalΔ===-10`，`transferΔ===0`，`chips===190`，`peak===200`，双方令牌 0；`Math.abs(h.dec.roll-0.627074)<1e-6`。

## C17 小呆反甩 70% 骰：seed=2（roll=0.734251≥0.7）忘记认输 → 玩家胜

- 状态：`makeState({personality:'easy', bet:10, player:['sK','dQ','c5'], ai:['h9','c8','d4'], deckTop:['hK','h2'], phase:'playerBust', rng:Core.createRng(2)})`。
- 动作：`playerTransfer(s, 2)`（fee 6 → `chips=194`）→ `phase='aiForcedBust'`；`handleAiBust(s)`：`roll = 0.734251 >= 0.7` → `action='concede'`, `reverse=true`；`aiConcede` 强制玩家胜（玩家 `[sK,dQ]=20`）。
- 断言：`winner==='player'`，`pt==='normal'`，`baseΔ===10`，`totalΔ===4`，`transferΔ===-6`，`chips===204`，`peak===204`，`tokenPlayer===0`，`tokenAI===1`；`Math.abs(h.dec.roll-0.734251)<1e-6`。

## C18 偷看费（2）+ 改变小呆决策（15 点被偷看后停牌）

- 状态：`makeState({personality:'easy', bet:10, player:['sK','d6','c2'], ai:['h7','c5','d3'], deckTop:['s2'], phase:'playerTurn'})`（玩家 18，AI 15）。
- 动作：`p=playerPeek(s);`（`p.card.id==='d3'`；`p.cost===2`；`chips=198`；`peekUsed=true`；`peekedByPlayer=true`；`revealAI=true`）→ `playerStand(s); runAi(s);`
  - 小呆被偷看阈值 14：15≥15 停牌，不抽 `s2`。
- 断言：`winner==='player'`，`pt==='normal'`，`baseΔ===10`，`peekΔ===-2`，`totalΔ===8`，`chips===208`，`peak===208`。

## C19 偷看后加牌爆 → 转嫁（合法/并列弃牌，暗牌已公开无额外效果）

- 状态：`makeState({personality:'medium', bet:10, player:['sK','d4','c2'], ai:['h9','c5','d3'], deckTop:['dQ','h2'], phase:'playerTurn'})`（玩家 16，AI 17）。
- 动作：
  1. `playerPeek(s)`：fee 2 → `chips=198`，`peekedByPlayer=true`，`revealAI=true`（揭示 `d3`）。
  2. `playerHit(s)`：抽 `dQ` → `[sK,d4,c2,dQ]=26`，`phase='playerBust'`；`getTransferInfo`：`legal=[0,3]`（弃 `d4`/`c2` 剩 22/24 非法），`best=[0,3]`，`maxRemaining=16`。
  3. `playerTransfer(s, 3)`（玩家选合法牌 `dQ`，默认会取 `best[0]=0`）：弃 `dQ`→`[sK,d4,c2]=16`；fee 6 → `chips=192`；`tokenPlayer=0`；强制 AI 抽 `h2` → `[h9,c5,d3,h2]=19` ≤21 → 立即 `settle`。
- 断言：`phase==='roundOver'`，`winner==='ai'`，`baseΔ===-10`，`peekΔ===-2`，`transferΔ===-6`，`totalΔ===-18`，`chips===182`，`peak===200`。

## C20 偷看后老K 16 点提前停 → 平局（仅扣偷看费 2）

- 状态：`makeState({personality:'medium', bet:10, player:['sK','d4','c2'], ai:['hQ','c5','dA'], deckTop:['s8'], phase:'playerTurn'})`（双方 16）。
- 动作：`playerPeek(s)`（chips198）→ `playerStand(s); runAi(s);`（老K 被偷看、`v=16<=player=16`、`v>=16` → 停牌）
- 断言：`winner==='tie'`，`baseΔ===0`，`peekΔ===-2`，`totalΔ===-2`，`chips===198`，`peak===200`。

## C21 老K 17 平点继续加 → 19 点领先停，AI 胜

- 状态：`makeState({personality:'medium', bet:10, player:['sK','d5','c2'], ai:['hQ','c4','d3'], deckTop:['s2'], phase:'playerTurn'})`（双方 17）。
- 动作：`playerStand(s); runAi(s);`（老K 17≤player17 且 <20 → 加 `s2`→19；再判断 19>17 → 停）
- 断言：`winner==='ai'`，`baseΔ===-10`，`totalΔ===-10`，`chips===190`，`pv===17`，`av===19`。

## C22 老K 领先停牌（19 vs 17）

- 状态：`makeState({personality:'medium', bet:10, player:['sK','d5','c2'], ai:['hQ','c6','d3'], phase:'playerTurn'})`（玩家 17，AI 19）。
- 动作：`playerStand(s); runAi(s);`（19>17 → 停）
- 断言：`winner==='ai'`，`baseΔ===-10`，`chips===190`。

## C23 小呆 15 点加牌到 17 停牌

- 状态：`makeState({personality:'easy', bet:10, player:['sK','d6','c2'], ai:['h7','c5','d3'], deckTop:['s2'], phase:'playerTurn'})`（玩家 18，AI 15）。
- 动作：`playerStand(s); runAi(s);`（小呆 15≤15 加 `s2`→17；17≥16 停）
- 断言：`winner==='player'`，`pt==='normal'`，`baseΔ===10`，`chips===210`，`av===17`。

## C24 读心者落后加牌到平点停

- 状态：`makeState({personality:'hard', bet:10, player:['sK','d6','c4'], ai:['hK','c5','d3'], deckTop:['s2'], phase:'playerTurn'})`（玩家 20，AI 18）。
- 动作：`playerStand(s); runAi(s);`（读心者 18<20，安全率>0 → 加 `s2`→20；再判断 20===20 且 ≥17 → 停）
- 断言：`winner==='tie'`，`baseΔ===0`，`chips===200`，`av===20`。

## C25 读心者普通转嫁（对手直接输率 13/46=28.26%>25%）→ 转嫁 → 玩家胜

- 状态：`makeState({personality:'hard', bet:10, player:['s2','d3','c5'], ai:['h6','c6','d10'], deckTop:['s7'], phase:'playerTurn'})`（玩家 10，AI 22 起手爆）。
- 动作：`playerStand(s); b=aiBeginTurn(s);`（`b.bust===true`）→ `dec=aiBustDecision(s)`：
  - `bestDiscard`：`legalDiscards([h6,c6,d10])` 最优 `best=[0,1]` → `bestIndex=0`（弃 `h6`），`R=16`；
  - `winProb = 13/46 = 0.2826 > 0.25` → `action='transfer'`；
  - `aiTransfer(s)`：弃 `h6`，+6 → `chips=206`，`tokenAI=0`，强制玩家抽 `s7` → `[s2,d3,c5,s7]=17`；AI 剩 `[c6,d10]=16` → 点高玩家胜。
- 断言：`winner==='player'`，`pt==='normal'`，`pv===17`，`av===16`，`baseΔ===10`，`totalΔ===16`，`transferΔ===6`，`chips===216`，`peak===216`，AI 手牌 `c6,d10`。

## C26 读心者普通转嫁（对手直接输率 9/43=20.93%≤25%）→ 认输 → 玩家胜

- 状态：`makeState({personality:'hard', bet:10, player:['s2','d3','c4'], ai:['hA','cA','d10'], deckTop:['sA','dA','c10'], phase:'playerTurn'})`（玩家 9，AI 12）。
- 动作：`playerStand(s); runAi(s);`
  - AI 12→加 `sA`=13→加 `dA`=14→加 `c10`=24 爆（`phase='aiBust'`）；
  - `getTransferInfo(s,'ai')`：6 张 `[hA,cA,d10,sA,dA,c10]`，合法弃牌仅两张 10（`legal=[2,5]`, `best=[2,5]`，默认 `best[0]=2` 弃 `d10`），`R=14`；`aiBustDecision` 返回 `{action:'concede', reverse:false, remaining:14, winProb:9/43}`（认输决策不带 `bestIndex`）；
  - 剩余牌堆 43 张，玩家 9 摸 2/3/4（各 3 张）得 11/12/13 <14，共 9 张 → `9/43=0.2093 ≤ 0.25` → concede。
- 断言：`winner==='player'`，`pt==='normal'`，`pv===9`，`baseΔ===10`，`totalΔ===10`，`chips===210`，`peak===210`，`tokenAI===1`，AI 手牌 6 张 `hA,cA,d10,sA,dA,c10`。

## C27 读心者被偷看：软 17 继续加牌 → 19 点停牌，AI 胜

- 状态：`makeState({personality:'hard', bet:10, player:['sK','d5','c2'], ai:['hA','c3','d3'], deckTop:['h2'], phase:'playerTurn'})`（双方 17；AI 为软 17）。
- 动作：`playerPeek(s)`（fee 2→198，`peekedByPlayer=true`）→ `playerStand(s); runAi(s);`
  - 读心者被偷看且 `v=17 && ev.soft` → 加 `h2` → `[hA,c3,d3,h2]=19`；再判断 `19>17` → 停。
- 断言：`winner==='ai'`，`baseΔ===-10`，`peekΔ===-2`，`totalΔ===-12`，`chips===188`，`peak===200`，`pv===17`，`av===19`。

## C28 筹码紧张：初始 10，偷看 2 + 转嫁 6 + 输 → 筹码钳制 0 → 破产重置 200

- 状态：`makeState({chips:10, personality:'medium', bet:10, player:['sK','d4','c2'], ai:['h9','c5','d3'], deckTop:['dQ','h2'], phase:'playerTurn'})`（初始 chips=10，peak=10）。
- 动作：
  1. `playerPeek(s)`：fee 2 → `chips===8`，`roundDelta/peekDelta=-2`。
  2. `playerHit(s)`：抽 `dQ` → 26 爆，`phase='playerBust'`；`legalDiscards=[0,3]`。
  3. `playerTransfer(s, 3)`：弃 `dQ`→16，支付 fee 6 后余额 `2`；`tokenPlayer=0`；强制 AI 抽 `h2`→`[h9,c5,d3,h2]=19` ≤21 → 立即 `settle`。
     - AI 胜 `baseDelta = -Math.min(10, Math.max(0, 2)) = -2`（余额 2，只扣到 0，不出现负数），`chips` 变为 `0`，`totalDelta = -2 + (-6) + (-2) = -10`；`peekΔ=-2`，`transferΔ=-6`。
  4. `nr = nextRound(s)` → `{ok:false, reason:'bankrupt'}`（`phase` 仍 `'roundOver'`）。
  5. `resetBankrupt(s)` → `phase='betting'`, `chips=200`, `maxChips=200`, `tokenPlayer=1`, `tokenAI=1`, `roundStartChips=200`。
- 断言：结算后 `winner==='ai'`，`baseΔ===-2`，`totalΔ===-10`，`peekΔ===-2`，`transferΔ===-6`，`chips===0`，`peak===10`，`tokenPlayer===0`，`tokenAI===1`；重置后 `phase==='betting'`，`chips===200`，`peak===200`，`tokenPlayer===1`，`tokenAI===1`，`roundStartChips===200`。

## C29 普通破产：输掉最后 10 筹码后重置 200

- 状态：`makeState({chips:10, personality:'medium', bet:10, player:['sK','d5','c3'], ai:['hQ','c8','d2'], phase:'playerTurn'})`（玩家 18，AI 20）。
- 动作：`playerStand(s); runAi(s);` → `winner='ai'`, `baseΔ=-10`, `chips=0`；`nextRound(s)` → `{ok:false, reason:'bankrupt'}`；`resetBankrupt(s)`。
- 断言：重置后 `phase==='betting'`，`chips===200`，`maxChips===200`，`tokenPlayer===1`，`tokenAI===1`，`roundStartChips===200`。

## C30 牌堆耗尽：弃牌堆洗回牌堆后继续（构造状态）

- 状态：`makeState({personality:'medium', bet:10, player:['sK','d5','c3'], ai:['hQ','c8','d2'], phase:'playerTurn'})`，然后 `s.deck=[]; s.discard=[byId('s2')];`。
- 动作：`r = playerHit(s);`
- 断言：`r.ok===true`，`r.card.id==='s2'`，`s.reshuffles===1`，`s.deck.length===0`，`s.discard.length===0`，`playerHand` id 为 `sK,d5,c3,s2`（20 点），`phase==='playerTurn'`，`chips===200`。

## C31 无合法弃牌不可转嫁（构造测试）

- 手牌：`h=['s10','h10','d10','c10'].map(byId)`（40 点）；`r=legalDiscards(h)` → `r.legal.length===0`，`r.maxRemaining===-1`，`r.best.length===0`。
- 状态：`s=makeState({player:['s10','h10','d10','c10'], ai:['hQ','c8','d2'], phase:'playerBust'})`；`info=getTransferInfo(s,'player')` → `info.can===false`，`info.reason==='noDiscard'`。

## C32 筹码不足/令牌已用不可转嫁（构造测试）

- 转嫁费：下注 10 → `fee=6`。
- `s=makeState({chips:4, player:['sK','dQ','c5'], ai:['h7','c8','d2'], phase:'playerBust'})`：`info=getTransferInfo(s,'player')` → `can=false, reason='noChips'`（`chips=4<6`）。
- `s.chips=6` → `can===true`；再 `s.tokenPlayer=0` → `can=false, reason='noToken'`。
- AI：`sa=makeState({personality:'easy', player:['sK','dQ','c5'], ai:['hK','c8','d7'], phase:'aiBust'})`（AI 25 爆）→ `getTransferInfo(sa,'ai').can===true`；即使 `sa.chips=0`，`getTransferInfo(sa,'ai').can===true`（AI 恒付得起）。

## C33 强制摸牌形成五龙：按 2:1 赔付

- 状态：`makeState({personality:'medium', bet:10, player:['s2','d3','c4'], ai:['hK','c9','s3'], deckTop:['h5','d6'], phase:'playerTurn'})`（玩家 9，AI 22 起手爆）。
- 动作：`playerHit(s)`（`h5`→14）→ `playerStand(s); runAi(s);`
  - AI 起手爆 22；`bestDiscard([hK,c9,s3])` 弃 `s3`（index2）→R=19；老K 普通转嫁条件 `R>=17 && R>=14` → `aiTransfer` 弃 `s3`、+6→206、强制玩家抽 `d6` → `[s2,d3,c4,h5,d6]=20`（5 张）≤21 → 立即 `settle`。
- 断言：`winner==='player'`，`pt==='five'`，`pv===20`，`av===19`，`baseΔ===20`，`totalΔ===26`，`transferΔ===6`，`chips===226`，`peak===226`。

## C34 玩家认输优先级：AI 也爆仍判玩家负

- 状态：`makeState({personality:'easy', bet:10, player:['sK','dQ','c5'], ai:['hK','c8','d7'], phase:'playerBust'})`（双方都 25）。
- 动作：`playerConcede(s);` → `settle(state,'ai')`。
- 断言：`winner==='ai'`，`pt==='bust'`，`aiType==='bust'`，`baseΔ===-10`，`chips===190`。

## C35 AI 认输时玩家 21 点：仍按 21 点 6:5（1.2×）赔付

- 状态：`makeState({personality:'easy', bet:10, player:['sA','dK','cQ'], ai:['hK','c8','d7'], phase:'playerTurn'})`（玩家 21，AI 25 起手爆）。
- 动作：`playerStand(s); runAi(s);`（小呆普通转嫁 R=18<19 → concede；`aiConcede` 强制玩家胜）
- 断言：`winner==='player'`，`pt==='21'`，`baseΔ===12`（1.2×10，即 6:5），`totalΔ===12`，`chips===212`，`peak===212`，`tokenAI===1`。

## C36 偷看（2）+ 平局：偷看费不退

- 状态：`makeState({personality:'medium', bet:10, player:['sK','d6','c2'], ai:['hQ','c7','dA'], phase:'playerTurn'})`（双方 18）。
- 动作：`playerPeek(s)`（chips198）→ `playerStand(s); runAi(s);`（老K 被偷看、`v=18<=player=18`、`v>=16` 停）
- 断言：`winner==='tie'`，`baseΔ===0`，`peekΔ===-2`，`totalΔ===-2`，`chips===198`，`peak===200`。

## C37 小呆 16 点停牌（未偷看）

- 状态：`makeState({personality:'easy', bet:10, player:['sK','d6','c2'], ai:['h7','c6','d3'], deckTop:['s2'], phase:'playerTurn'})`（玩家 18，AI 16）。
- 动作：`playerStand(s); runAi(s);`（小呆 16≥16 停）
- 断言：`winner==='player'`，`pt==='normal'`，`baseΔ===10`，`chips===210`，`peak===210`。

## C38 偷看守卫（构造状态；偷看费 2）

- C38a：`s=makeState({chips:1, player:['sK','d5','c6'], ai:['hQ','c8','d2'], phase:'playerTurn'})`；`r=playerPeek(s)` → `r.ok===false`，`r.reason==='poor'`，`s.chips===1`，`s.peekUsed===false`。
- C38b：`s2=makeState({player:['sK','d5','c6'], ai:['hQ','c8','d2'], phase:'playerTurn'})`（默认 chips=200）；第一次 `playerPeek(s2)` → `ok=true, card.id==='d2', cost=2`，`chips===198`，`peekUsed=true`，`peekedByPlayer=true`，`revealAI=true`；第二次 `playerPeek(s2)` → `ok=false, reason==='used'`，`chips===198`。

## C39 小呆自己回合起手爆转嫁：不掷 70% 骰（R=19），转嫁后平局

- 状态：`makeState({personality:'easy', bet:10, player:['sK','d5','c3'], ai:['hK','c9','d3'], deckTop:['sA'], phase:'playerTurn', rng: 计数包装函数})`（玩家 18，AI 22 起手爆；`rng` 包装器记录调用次数，返回 `0.1`）。
- 动作：`playerStand(s); runAi(s);`
  - `aiBeginTurn` 起手爆 → `phase='aiBust'`；`aiBustDecision`（`reverse=false`，普通转嫁）：`bestDiscard([hK,c9,d3])` 弃 `d3`（index2）→R=19≥19 → transfer（**不掷骰**，rng 调用次数为 0）；`aiTransfer` 弃 `d3`、+6→206、强制玩家抽 `sA` → `[sK,d5,c3,sA]=19`；AI 剩 `[hK,c9]=19` → 平局。
- 断言：`winner==='tie'`，`baseΔ===0`，`totalΔ===6`，`transferΔ===6`，`chips===206`，`peak===206`，`tokenAI===0`，`rngCalls===0`。

## C40 反甩负向：老K R=16 对玩家 18 仍反甩（仅基本条件）

- 状态：`makeState({personality:'medium', bet:10, player:['sK','d8','c5'], ai:['hA','h7','h8'], deckTop:['d7','s2'], phase:'playerBust'})`（玩家 23 爆，AI 16）。
- 动作：
  1. `playerTransfer(s, 2)`：玩家弃 `c5`→`[sK,d8]=18`；fee 6 → `chips=194`；`tokenPlayer=0`；强制 AI 抽 `d7` → `[hA,h7,h8,d7]=23` 爆；`phase==='aiForcedBust'`。
  2. `info=getTransferInfo(s,'ai')`：`maxRemaining===16`（弃 `h7` 或 `d7` 均剩 16）；`handValue(s.playerHand).total===18`。
  3. `dec=aiBustDecision(s)`：老K 反甩仅基本条件 → `action==='transfer'`，`reverse===true`，`remaining===16`，`bestIndex===1`（并列取最左 `h7`），**不检查 R>=17 或玩家点数**。
  4. `aiTransfer(s)`：弃 `h7`；`chips+=6`→200；`tokenAI=0`；强制玩家抽 `s2` → `[sK,d8,s2]=20`；AI 剩 `[hA,h8,d7]=16` → 玩家胜。
- 断言：`phase==='roundOver'`，`winner==='player'`，`pt==='normal'`，`pv===20`，`av===16`，`baseΔ===10`，`transferΔ===0`，`totalΔ===10`，`chips===210`，`peak===210`，双方令牌 0，AI 手牌 `hA,h8,d7`。

## C41 反甩负向：读心者对手直接输率 9/42=21.43%≤25% 仍反甩（构造状态）

- 状态（构造）：`makeState({personality:'hard', bet:10, player:['s2','d3','c4'], ai:['hA','cA','dA','sA','d10','c10'], deckTop:['s7'], discard:['c5'], phase:'aiForcedBust', chips:194, roundStartChips:200, tokenPlayer:0, tokenAI:1})`，并补记先前玩家转嫁：`s.roundDelta=-6; s.transferDelta=-6; s.transfers=[{by:'player',fee:6,card:byId('c5'),reverse:false}]`（玩家 9，AI 24 爆；`chips=194` 表示先前付过 6 费）。
- 动作/检查：
  - `info=getTransferInfo(s,'ai')` → `maxRemaining===14`（4 张 A 当 1，弃 `d10` 或 `c10` 后 `[A,A,A,A,10]=14`，`bestIndex=4`）。
  - `drawPool(s).length===42`（52−玩家3−AI6−弃牌c5）；`prob=transferWinProbability(s,14)`：玩家 9 摸 2/3/4 共 9 张得 11/12/13<14，其余不赢 → `9/42=0.2143 ≤ 0.25`。
  - `dec=aiBustDecision(s)`：读心者反甩仅基本条件 → `action==='transfer'`，`reverse===true`，`remaining===14`，`bestIndex===4`（**不检查 25% 阈值**）。
  - `aiTransfer(s)`：弃 `d10`，`chips+=6`→200，`tokenAI=0`，强制玩家抽 `s7` → `[s2,d3,c4,s7]=16`；AI 剩 `[hA,cA,dA,sA,c10]=14`（五龙 14）→ 玩家 16>14 胜。
- 断言：`phase==='roundOver'`，`winner==='player'`，`pt==='normal'`，`pv===16`，`av===14`，`aiType==='five'`，`baseΔ===10`，`totalΔ===10`，`transferΔ===0`，`chips===210`，`peak===210`，双方令牌 0，AI 手牌 `hA,cA,dA,sA,c10`。

## C42a 反甩负向：小呆 R=18，seed=1（roll=0.627074<0.7）→ 反甩

- 状态：`makeState({personality:'easy', bet:10, player:['sK','d8','c5'], ai:['h6','d6','s10'], deckTop:['c6','s2'], phase:'playerBust', rng:Core.createRng(1)})`（玩家 23，AI 22 起手爆）。
- 动作：
  1. `playerTransfer(s, 2)`：玩家弃 `c5`→`[sK,d8]=18`；fee 6→194；`tokenPlayer=0`；强制 AI 抽 `c6` → `[h6,d6,s10,c6]=28` 爆；`phase==='aiForcedBust'`；`getTransferInfo(s,'ai').maxRemaining===18`（唯一合法弃 `s10`，`bestIndex=2`）。
  2. `dec=aiBustDecision(s)`：`R=18`（<19 也要掷骰！）→ `roll = 0.627074 < 0.7` → `action==='transfer'`，`reverse=true`，`remaining=18`，`bestIndex=2`。
  3. `aiTransfer(s)`：弃 `s10`；`chips+=6`→200；`tokenAI=0`；强制玩家抽 `s2` → `[sK,d8,s2]=20`；AI 剩 `[h6,d6,c6]=18` → 玩家胜。
- 断言：`phase==='roundOver'`，`winner==='player'`，`pt==='normal'`，`pv===20`，`av===18`，`baseΔ===10`，`transferΔ===0`，`totalΔ===10`，`chips===210`，`peak===210`，双方令牌 0，AI 手牌 `h6,d6,c6`；`Math.abs(dec.roll-0.627074)<1e-6`。

## C42b 反甩负向：小呆 R=18，seed=2（roll=0.734251≥0.7）→ 认输

- 状态：`makeState({personality:'easy', bet:10, player:['sK','d8','c5'], ai:['h6','d6','s10'], deckTop:['c6','s2'], phase:'playerBust', rng:Core.createRng(2)})`。
- 动作：`playerTransfer(s, 2)`（fee 6 → chips194）→ 同上进入 `aiForcedBust`，R=18；`dec=aiBustDecision(s)`：`roll = 0.734251 >= 0.7` → `action==='concede'`，`reverse=true`，`remaining=18`；`aiConcede(s)` 强制玩家胜（玩家当前 `[sK,d8]=18`）。
- 断言：`phase==='roundOver'`，`winner==='player'`，`pt==='normal'`，`pv===18`，`av===28`，`baseΔ===10`，`transferΔ===-6`，`totalΔ===4`，`chips===204`，`peak===204`，`tokenPlayer===0`，`tokenAI===1`；`Math.abs(dec.roll-0.734251)<1e-6`。

## C43 牌堆空时读心者概率池按待重洗弃牌堆组成（R-03）

- 状态：`s=makeState({personality:'hard', bet:10, player:['sK','d5','c3'], ai:['h7','c8','d2'], phase:'aiTurn'})`（玩家 18，AI 17；默认 chips=200）；然后构造牌堆耗尽：
  - `used = new Set([...s.playerHand, ...s.aiHand].map(c=>c.id)); s.discard = ALL.filter(c=>!used.has(c.id)); s.deck = [];`
  - 此时 `s.discard.length===46`，`drawPool(s).length===46`（而不是旧实现的 0）。
- 检查：
  - `sr = safeRate(s)`：AI 17 点，下一张来自 46 张弃牌堆；安全牌为 A（4 张，A=1→18）、2（3 张，缺 d2）、3（3 张，缺 c3）、4（4 张）共 14 张 → `sr = 14/46 = 0.3043478`。
  - `mv = aiShouldHit(s)`：读心者 17 落后玩家 18，`sr > 0` → `mv.hit===true`（若按旧 bug 池为空 sr=0 会错误停牌）。
- 断言：`drawPool(s).length===46`，`Math.abs(sr-14/46)<1e-9`，`mv.hit===true`。
