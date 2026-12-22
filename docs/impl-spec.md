# 《21点：爆点转嫁》实现级规则规格（impl-spec）

> **变更说明（2026-12-22）**：第一轮已按 `docs/review-rules.md`（R-04）对齐最终裁定与修复后的 `js/core.js` 实现；**2026-12-22 平衡调参第二轮**更新：初始筹码/破产重置/最高筹码下限 100→**200**；21点胜赔率 3:2（1.5×）→**6:5（1.2×；10→+12、20→+24、50→+60）**；偷看费 5→**2 筹码**。**2026-12-22 平衡调参最终微调（转嫁费 75%→60%）**：转嫁费 `ceil(3B/4)`→**`ceil(3B/5)`**（10→6、20→12、50→30）；其余参数与规则/AI 策略/反甩裁定不变。
> - 筹码钳制 0：结算扣款不超过当前筹码，不出现负数；
> - RNG 改为实际 `createRng(seed)`（mulberry32 闭包，状态字段 `state.rng`），移除旧 LCG 描述；
> - 反甩按最终裁定：**AI 反甩仅检查基本转嫁条件**；小呆每次掷 70% 骰（`roll < 0.7` 反甩，否则认输，不因 `R < 19` 跳过）；老K/读心者 100% 反甩（不看 R、玩家点数或 25% 直接输率阈值）；普通主动转嫁阈值保持不变（小呆 R≥19；老K R≥17 且≥玩家；读心者对手直接输率>25%）；
> - 牌堆耗尽时读心者概率池按待重洗的弃牌堆组成计算（R-03）；
> - 破产重置后 `chips=200`、`tokenPlayer = tokenAI = 1`、`maxChips >= 200`、`roundStartChips = 200`（R-02）；
> - API/内部模型改为实际实现：卡牌对象 `{suit, rank, id}`、`deck` 尾部为顶（`pop`）、`playerHand/aiHand`、实际 phase 列表、动作原地修改 `state` 并返回 `{ok, ...}`；导出函数表以 `js/core.js` 为准；
> - `docs/rule-cases.md` 同步更新（含 C16/C17 确定性种子、C28 钳制 0、C40–C42 反甩负向用例、C43 牌堆空概率池用例）。
>
> 权威规则来源仍是 `docs/GDD.md`；与 GDD 冲突处以 GDD 与最终裁定为准。

---

## 0. 约定与内部模型

### 0.1 卡牌表示

- 牌是对象：`{ suit, rank, id }`，`id = suit + rank`。
- `SUITS = ['h','d','s','c']`（红桃/方块/黑桃/梅花）；`RANKS = ['A','2','3','4','5','6','7','8','9','10','J','Q','K']`（**十点用 `'10'`，不是 `'T'`**）。
- 例：`{suit:'s', rank:'K', id:'sK'}`、`{suit:'h', rank:'10', id:'h10'}`。`cardLabel` 输出中文：`黑桃K`、`红桃10`。
- `createDeck()` 顺序固定为 `hA..hK, dA..dK, sA..sK, cA..cK`（仅用于默认构造，每局 `startRound` 用 `shuffle` 重新洗牌）。
- 单副 52 张，每张 `id` 唯一。

### 0.2 牌堆方向与发牌

- **栈顶是 `deck` 的最后一个元素**；`drawCard(state)` 使用 `state.deck.pop()` 从尾部抽牌。测试/构造牌顶顺序 `deckTop = ['sA','h2',...]` 时，需要 `deck = rest.concat(deckTop.slice().reverse())`，这样第 0 个牌顶最后入栈、最先被 `pop` 出。
- 发牌顺序：`P1, A1, P2, A2, P3, A3`（玩家先发，轮流各 3 张），均由 `drawCard` 从牌堆顶抽取。
- 玩家 3 张全明；AI 第 1、2 张明牌，第 3 张（`hiddenIndex = 2`）为暗牌；`revealAI` 为 `true` 时暗牌公开（偷看、转嫁摊牌、结算时置 `true`）。
- AI 的手牌评估始终包含暗牌（AI 知道自己的暗牌与玩家全部明牌）。

### 0.3 筹码、下注与费用（最终裁定：筹码钳制 0）

- 初始筹码 **200**（`createGame` 默认 `chips=200`）；下注 `BET_OPTIONS = [10, 20, 50]`，且下注不能超过当前 `chips`。
- 筹码 `< 10` 视为破产：无法 `startRound`，可 `resetBankrupt` 重置为 **200**。
- **下注不预扣**：`startRound` 不改变 `chips`，只在 `settle` 时按净输赢结算。
- 转嫁费 **`feeFor(bet) = Math.ceil(3 * bet / 5)`**（60%）：`10→6, 20→12, 50→30`。发起方立即支付：玩家发起 `chips -= fee`；AI 发起 `chips += fee`（AI 不维护独立筹码，恒视为付得起）。
- 偷看费固定 **`PEEK_COST = 2`**，立即扣除；筹码不足 2 不能偷看。
- **筹码永不为负**：玩家胜时 `baseDelta = +Math.round(bet * payoutMultiplier(evP))`；玩家负时 `baseDelta = -Math.min(bet, Math.max(0, chips))`（最多扣到 0）。例如 C28 初始 10，先付偷看 2 + 转嫁费 6 后剩 2，输掉下注时 `baseDelta = -min(10, 2) = -2`，最终 `chips = 0`（不出现负数）。
- `maxChips`（会话最高筹码）在任何 `adjustChips` 使 `chips` 增加时更新；`resetBankrupt` 置 `chips=200`、`maxChips = Math.max(maxChips, 200)`。费用/平局不退款，已计入 `chips` / `roundDelta`。
- 所有筹码与结算金额均为整数（21点 6:5：`1.2×10/20/50 = 12/24/60`；`Math.round` 无舍入偏差）。

### 0.4 随机数（RNG，实际实现）

- `createRng(seed)` 返回一个 **mulberry32 闭包函数**，状态保存在 `state.rng`（函数本身），不是数字种子字段：

```js
function createRng(seed) {
  var a = (seed >>> 0) || 0x9e3779b9;       // seed 0/未传时退回默认常量
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    var t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
```

- 测试可通过 `createGame({ rng: createRng(seed) })` 注入确定性 RNG；不传时默认 `Math.random`。
- 实测首值（Node 直接调用 `createRng(seed)()`）：
  - `seed = 1` → 第 1 次 `0.627074`（`< 0.7`）；
  - `seed = 2` → 第 1 次 `0.734251`（`≥ 0.7`）。
- RNG 消耗点（顺序严格）：
  1. `startRound` 洗牌（Fisher-Yates，`i` 从 51 递减到 1，`j = floor(rng()*(i+1))`）；
  2. `drawCard` 牌堆耗尽、把弃牌堆重洗回牌堆时（同一 Fisher-Yates）；
  3. **小呆反甩决策**：当 `aiBustDecision` 处于 `aiForcedBust`、基本转嫁条件满足（`getTransferInfo(state,'ai').can` 为真）时，**每次**调用 `state.rng()` 掷一次 70% 骰（无论 `R` 大小）；`roll < 0.7` 反甩，`roll >= 0.7` 认输。
- 普通主动转嫁（`aiBust`，如小呆 R≥19 转嫁）不掷骰；`resetBankrupt`/`nextRound` 不重置 `state.rng`（保持测试序列连续）。

### 0.5 核心状态形状（`createGame(opts)`）

```js
C.createGame({ chips = 200, personality = 'medium', rng = Math.random })
=> {
  chips, maxChips, round, bet,
  phase,                 // 见下表
  personality,           // 'easy' | 'medium' | 'hard'
  rng,                   // () => [0,1)
  deck: Card[], discard: Card[],
  playerHand: Card[], aiHand: Card[],
  hiddenIndex: 2, revealAI: false,
  peekUsed: false, peekedByPlayer: false,
  tokenPlayer: 1, tokenAI: 1,
  stoodPlayer: false, stoodAI: false,
  roundStartChips, roundDelta: 0, peekDelta: 0, transferDelta: 0,
  transfers: [],         // { by:'player'|'ai', fee, card, reverse }
  lastResult: null,
  log: [], logSeq: 0,
  stats: { wins: 0, losses: 0, ties: 0 },
  reshuffles: 0
}
```

- **实际 phase 列表**：`betting | playerTurn | playerBust | aiTurn | aiBust | aiForcedBust | playerForcedBust | roundOver`。
  - 没有单独的 `dealing` / `forcedDraw` / `settle` / `bankrupt` phase：`startRound` 直接发牌并进入 `playerTurn/playerBust`；强制摸牌与结算在 `playerTransfer`/`aiTransfer`/`playerConcede`/`aiConcede`/`settle` 内同步完成；`roundOver` 后通过 `nextRound` 检查破产。
- **修改模型**：所有动作/流程函数**原地修改 `state`** 并返回结果对象 `{ ok:boolean, ... }`；非法动作返回 `{ ok:false, reason }` 且不改变状态（`playerHit` 等先检查 guard）。
- `lastResult`（`settle` 后）字段：`{ winner:'player'|'ai'|'tie', bet, baseDelta, multiplier, peekDelta, transferDelta, totalDelta, roundDelta, playerEval, aiEval, playerHand, aiHand, transfers, round, personality, chipsAfter }`。
- `playerEval` / `aiEval`：`evaluateHand` 的返回值（见 §1.2）。

---

## 1. 手牌求值、牌型与赔率

### 1.1 单手牌点数 `handValue(cards)`

```js
function handValue(cards) {          // 返回 { total, soft, aces }
  let total = 0, aces = 0;
  for (const c of cards || []) {
    const v = cardValue(c);          // A=11, 2..9 面值, 10/J/Q/K=10
    total += v;
    if (v === 11) aces++;
  }
  let softAces = aces;
  while (total > 21 && softAces > 0) { total -= 10; softAces--; }
  return { total, soft: softAces > 0, aces: softAces };
}
```

- A 的取法：先全部当 11，再逐个从 11 降为 1，直到 `<=21` 或没有可降的 A。
- 若存在取值使 `total <= 21`：返回可行的最大 ≤21 值；若怎么取都 `>21`：返回全 A 当 1 的最小总和（爆牌点数，用于显示）。
- `soft`：`softAces > 0`，即最优值中至少有一张 A 按 11 计算；爆牌时 `soft=false`。
- 软 17 判定：`total === 17 && ev.soft === true`（如 `hA,c3,d3`、`hA,c2,d4`；三张牌也可以是软 17）。

### 1.2 牌型与赔率 `evaluateHand(cards)`

```js
evaluateHand(cards) => {
  total, soft, bust, fiveDragon, twentyOne,
  type: 'bust' | 'five' | '21' | 'normal',
  multiplier: 0 | 2 | 1.2 | 1,   // 1.2 = 21点 6:5
  count
}
```

- 优先级：`bust`（`total > 21`）> `five`（`count >= 5 && !bust`）> `21`（`total === 21`）> `normal`。
- **五龙与 21 点重叠按五龙**（`type='five'`，`multiplier=2`）。
- `payoutMultiplier(cardsOrEval)`：爆牌 0；五龙 2；21 点 **1.2（6:5）**；普通 1。
- `payout(bet, cardsOrEval) = Math.round(bet * payoutMultiplier(...))`。

**胜负与赔付口径（最终裁定）：**
- 先比点数：爆牌者输；双方都未爆则点数高者胜；同点平局（`winner='tie'`，`baseDelta=0`）。
- 五龙**不是**大小等级，只影响**获胜方**赔率：五龙 18 输普通 20；五龙 21 与普通 21 平局；五龙+21 胜按 2:1。
- 玩家胜：按**玩家当前手牌**牌型 `+bet × multiplier`（普通 1×、21 点 **1.2×（6:5，10→+12、20→+24、50→+60）**、五龙 2×；即使 AI 爆牌/认输，玩家 21 点或五龙也照给 1.2×/2×）。
- AI 胜：只收本金，`baseDelta = -min(bet, max(0, chips))`。
- **认输强制判负**：玩家认输 `settle(state,'ai')`（即使 AI 也爆仍玩家负）；AI 认输 `settle(state,'player')`（按玩家牌型赔付）。

---

## 2. 弃牌、转嫁与合法性

### 2.1 合法弃牌 `legalDiscards(hand)`

```js
legalDiscards(hand) => {
  legal: number[],             // 弃掉后剩余手牌 handValue(rest).total <= 21 的下标（升序）
  best: number[],              // 其中剩余点数 === maxRemaining 的全部下标（并列可多张）
  remainingByIndex: { [idx]: number },
  maxRemaining: number         // 无法合法弃牌时为 -1
}
```

- 每个下标 `i` 用 `hand.slice(0,i).concat(hand.slice(i+1))` 重新计算 `handValue`，不是面值相减。
- **并列规则**：`best` 包含所有并列最大剩余点数的下标；玩家可点击 `legal` 中任意牌；玩家/AI 的默认自动弃牌取 `best[0]`（手牌下标最小/最左）。
- 弃牌进入 `state.discard` 弃牌堆；不补牌；费用不退。
- 反例（必须用枚举重算）：
  1. 朴素“弃最小点数牌”非法：`[s10,h10,d5,c5]` 合计 30，弃 5 后剩 `10+10+5=25>21` 非法；合法只有两张 10，弃后剩 20，`best=[0,1]`，默认 `best[0]=0`。
  2. 不能“原总点数 − 牌面值”：`[sA,hA,d10,c10]` 爆 22；弃 A 后 `[A,10,10]=21`，弃 10 后 `[A,A,10]=12`；A 的取值会变化，必须重算。
  3. 并列：`[s10,h10,d10]` 爆 30，三种弃法都剩 20，`best=[0,1,2]`，默认 `0`。

### 2.2 转嫁合法性 `getTransferInfo(state, who)`

`who = 'player' | 'ai'`（默认 `'player'`）。返回 `{ who, can, reason, bust, total, fee, token, affordable, chips, legal, best, remainingByIndex, maxRemaining }`。

`can === true` 必须同时满足 GDD §5 四条件：
1. 自己当前爆牌：`evaluateHand(hand).bust === true`；否则 `reason='notBust'`；
2. 本局自己的转嫁令牌未用：`tokenPlayer/tokenAI > 0`；否则 `'noToken'`；
3. 付得起转嫁费：玩家 `state.chips >= fee`；AI 恒为 `true`（`affordable=true`）；否则 `'noChips'`；
4. 能弃 1 张牌使剩余点数 `<=21`：`legalDiscards(hand).legal.length > 0`；否则 `'noDiscard'`。

- **【说明】** 标准合法对局中，条件 3、4 通常不会自然阻塞：下注时 `chips >= bet`，玩家本局最多先付一次偷看费 2，故 `chips' >= bet - 2 >= ceil(3bet/5)`（10:8≥6、20:18≥12、50:48≥30 均成立）；起手 3 张爆牌任意弃 1 张剩 2 张（最大 20）必合法，加牌/强制摸牌爆牌弃掉刚加的牌即回到 ≤21。但 `getTransferInfo` 必须完整实现这些 guard，并有构造测试（C31、C32）。

### 2.3 转嫁效果（`playerTransfer` / `aiTransfer` 内同步执行）

发起方转嫁/反甩时：
1. 取 `info = getTransferInfo(state, who)`；校验 `info.can`；
2. 弃牌：玩家默认 `discardIndex = info.best[0]`（传入下标需在 `info.legal` 内）；AI 固定取 `info.best[0]`；弃牌进入 `state.discard`；
3. 付费：`adjustChips(state, -fee)`（玩家）或 `adjustChips(state, +fee)`（AI），同步累加 `roundDelta`/`transferDelta`；
4. 发起方 `tokenPlayer=0` 或 `tokenAI=0`；`transfers.push({by, fee, card, reverse})`；`revealAI=true`；
5. **立即**给对手强制摸 1 张（`drawCard`；若牌堆空先重洗弃牌堆；若两者皆空走兜底重建）并置对手 `stood...=true`；
6. 评估对手手牌：
   - 若对手爆牌：若对手 `getTransferInfo(..., opponent).can === true`，进入反甩阶段（玩家转嫁后 AI 可反甩 → `phase='aiForcedBust'`；AI 转嫁后玩家可反甩 → `phase='playerForcedBust'`），**不结算**；若对手不满足基本转嫁条件（无令牌/无筹码/无合法弃牌），**立即按发起方胜结算**（`settle(state, by === 'player' ? 'player' : 'ai')`），不进入对手决策；
   - 若对手未爆（≤21）：**立即摊牌结算**（`settle(state, null)`），不再给任何一方加牌/换牌机会。
- 令牌每方每局 1 枚，因此强制摸牌链最多 2 次；转嫁不改 `bet`；费用不退还。
- `revealedNow = !wasRevealed`（转嫁前是否已揭示，用于 UI 翻牌动画）；`peekedByPlayer` 只由偷看置位，转嫁摊牌不改变它。

---

## 3. 状态机与动作函数（实际 `js/core.js`）

### 3.1 phase 与整体流转

```text
betting --startRound--> playerTurn / playerBust
playerTurn --playerHit(未爆)--> playerTurn
playerTurn --playerHit(爆)--> playerBust
playerTurn --playerStand--> aiTurn
playerTurn --playerPeek--> playerTurn（不消耗行动）
playerBust / playerForcedBust --playerTransfer--> forced AI draw:
      AI 未爆 -> roundOver（立即摊牌）
      AI 爆且可反甩 -> aiForcedBust
      AI 爆且不可反甩 -> roundOver（玩家胜）
playerBust / playerForcedBust --playerConcede--> roundOver（玩家负）
aiTurn --aiBeginTurn--> aiTurn（未爆）/ aiBust（AI 起手或当前已爆）
aiTurn --aiHit(未爆)--> aiTurn；--aiHit(爆)--> aiBust
aiTurn --aiStand--> roundOver（摊牌）
aiBust / aiForcedBust --aiBustDecision--> transfer / concede
      transfer -> aiTransfer -> forced player draw:
          player 未爆 -> roundOver（立即摊牌）
          player 爆且可反甩 -> playerForcedBust
          player 爆且不可反甩 -> roundOver（AI 胜）
      concede -> aiConcede -> roundOver（玩家胜）
roundOver --nextRound (chips>=10)--> betting；nextRound(chips<10) 返回 {ok:false, reason:'bankrupt'}（phase 仍 roundOver）
roundOver --next round 失败后 resetBankrupt--> betting（chips=200, tokens=1, maxChips>=200）
```

### 3.2 生命周期函数

| 函数 | Guard | 行为/副作用 | 返回 |
|---|---|---|---|
| `setPersonality(state, p)` | **仅 `phase==='betting'`**（R-06 已修；非 betting 直接不改） | 设置 `state.personality=p`（合法性格 `easy/medium/hard`） | 返回当前 `state.personality` |
| `startRound(state, bet)` | `phase==='betting'`；`bet∈[10,20,50]`；`chips>=10`；`chips>=bet` | `round++`；`bet`；`deck=shuffle(createDeck(),state.rng)`；清空 `discard`；清手牌；`hiddenIndex=2`；`revealAI=false`；`peekUsed=false`；`peekedByPlayer=false`；`tokenPlayer=tokenAI=1`；`stood*=false`；`roundStartChips=chips`；`roundDelta/peekDelta/transferDelta=0`；`transfers=[]`；`lastResult=null`；发 `P1,A1,P2,A2,P3,A3`；玩家起手爆则 `phase='playerBust'` 否则 `phase='playerTurn'`；**不扣下注** | `{ok:true,phase,playerEval}`；失败 `{ok:false,reason:'phase'|'badBet'|'bankrupt'|'noChips'}` |
| `nextRound(state)` | `phase==='roundOver'`；`chips>=10` | `phase='betting'`；清桌（bet=0、deck=createDeck、discard=[]、手牌空、reveal/peek/stood/transfers/各 delta/lastResult 重置）；`tokenPlayer=tokenAI=1` | `{ok:true,phase}`；失败 `{ok:false,reason:'phase'|'bankrupt'}`（bankrupt 时不改 phase） |
| `resetBankrupt(state)` | （无显式 phase guard，由 UI 破产弹窗调用） | `chips=200`；`phase='betting'`；清桌同 nextRound；`tokenPlayer=tokenAI=1`；`roundStartChips=chips=200`；`maxChips=max(maxChips,200)`；保留 `round/personality/stats/log/旧峰值`；写日志“筹码重置为 200…” | `{ok:true,chips:200}` |

### 3.3 玩家动作

| 函数 | Guard | 行为/副作用 | 返回 |
|---|---|---|---|
| `playerHit(state)` | `phase==='playerTurn'` | `drawCard` 抽 1 张追加 `playerHand`；评估；爆牌 → `phase='playerBust'`；日志（含 21 点/五龙/软牌提示） | `{ok:true,card,eval,bust,phase}`；无牌 `{ok:false,reason:'noCard'}`；错阶段 `'phase'` |
| `playerStand(state)` | `phase==='playerTurn'` | `stoodPlayer=true`；日志；`phase='aiTurn'` | `{ok:true,phase}` |
| `playerPeek(state)` | `phase==='playerTurn'`；`!peekUsed`；`chips>=PEEK_COST(2)` | `peekUsed=true`；`peekedByPlayer=true`；`revealAI=true`；`adjustChips(-2)`；`roundDelta-=2`；`peekDelta-=2`；日志公开 `aiHand[hiddenIndex]`；仍留在 `playerTurn`（不消耗行动） | `{ok:true,card,cost:2,chips,phase}`；失败 `reason:'phase'|'used'|'poor'` |
| `playerTransfer(state, discardIndex?)` | `phase==='playerBust'` 或 `'playerForcedBust'`；`getTransferInfo(state,'player').can`；若传入下标须在 `info.legal` 内（省略/`null` 取 `info.best[0]`） | 按 §2.3：弃牌→扣费→玩家令牌=0→`revealAI=true`→日志→立即强制 AI 摸 1 张→若 AI 爆且可反甩 `phase='aiForcedBust'`，否则立即 `settle`（AI 不可反甩时玩家胜；AI ≤21 按点数摊牌） | `{ok:true, discarded, discardIndex, fee, reverse, revealedNow, forcedCard, aiEval, phase, settled}`；失败 `{ok:false,reason}` |
| `playerConcede(state)` | `phase==='playerBust'` 或 `'playerForcedBust'` | 日志；`settle(state,'ai')`（强制玩家负） | `{ok:true,phase,result}` |

### 3.4 AI 回合函数（由 UI/测试循环调用）

| 函数 | Guard | 行为/副作用 | 返回 |
|---|---|---|---|
| `aiBeginTurn(state)` | `phase==='aiTurn'` | 评估 AI 手牌；若已爆（起手爆/当前爆）→ `phase='aiBust'` 并日志“起手爆牌”；否则保持 `aiTurn` | `{ok:true,bust,phase,eval}` |
| `aiShouldHit(state)` | 无 phase guard（供决策；AI 已爆时返回不 hit） | 只读决策（见 §5）；不抽牌/不改 phase | `{hit, reason, total, safeRate?}` |
| `aiNextMove(state)` | `phase==='aiTurn'` | 若 AI 手牌已爆 `{action:'bust',reason:'起手爆牌',total}`；否则调 `aiShouldHit` → `{action:'hit'|'stand', reason, total, safeRate, line:null}` | 决策对象 |
| `aiHit(state)` | `phase==='aiTurn'` | 抽 1 张追加 `aiHand`；日志（显示牌名；`revealAI` 时附点数）；爆牌 → `phase='aiBust'` | `{ok:true,card,eval,bust,phase}`；失败 `'phase'|'noCard'` |
| `aiStand(state)` | `phase==='aiTurn'` | `stoodAI=true`；`revealAI=true`；日志；`settle(state,null)` | `{ok:true,phase,result}` |
| `aiBustDecision(state)` | `phase==='aiBust'` 或 `'aiForcedBust'` | 只做决策、不弃牌/不扣费；先 `getTransferInfo(state,'ai')`，`!can` 直接认输；反甩/普通分支见 §5.4。**副作用：小呆反甩分支每次消耗一次 `state.rng()`** | 决策对象 `{action:'transfer'|'concede'|'none', reverse, remaining, bestIndex?, roll?, winProb?, reason}` |
| `aiTransfer(state)` | `phase==='aiBust'` 或 `'aiForcedBust'`；`getTransferInfo(state,'ai').can` | 按 §2.3：弃 `info.best[0]`→`adjustChips(+fee)`→`tokenAI=0`→`revealAI=true`→日志→立即强制玩家摸 1 张→若玩家爆且可反甩 `phase='playerForcedBust'`，否则立即 `settle`（玩家不可反甩时 AI 胜；玩家 ≤21 按点数摊牌） | `{ok:true, discarded, discardIndex, fee, reverse, forcedCard, playerEval, settled, phase}` |
| `aiConcede(state)` | `phase==='aiBust'` 或 `'aiForcedBust'` | 日志；`settle(state,'player')`（强制玩家胜） | `{ok:true,phase,result}` |

**UI/测试的 AI 回合编排（`js/game.js` 实际做法）：**
1. `playerStand` 后：`aiBeginTurn`；若返回 `bust` → 进入 `handleAiBust`。
2. 否则循环：`aiNextMove`；`hit` → `aiHit`（若爆则离开循环）；`stand` → `aiStand`（内部 `settle` 并结束）。
3. 若 phase 为 `aiBust/aiForcedBust`：`aiBustDecision`；`transfer` → `aiTransfer`（若返回后 `phase==='playerForcedBust'` 等玩家反甩，否则已 `roundOver`）；`concede` → `aiConcede`（已 `roundOver`）。
4. 玩家 `playerTransfer`/`aiTransfer` 已同步完成强制摸牌；不存在单独的 `forcedDraw` 事件函数。

### 3.5 结算 `settle(state, forceWinner?)`

- 若 `phase==='roundOver'` 直接返回已有 `state.lastResult`（幂等）。
- 设 `evP = evaluateHand(playerHand)`、`evA = evaluateHand(aiHand)`；`revealAI=true`；`phase='roundOver'`。
- 胜负：
  - `forceWinner === 'player'` → `'player'`；`forceWinner === 'ai'` → `'ai'`；
  - 否则：`evP.bust && !evA.bust` → `'ai'`；`!evP.bust && evA.bust` → `'player'`；`evP.bust && evA.bust` → `'tie'`（防御分支，正常可达流程不会双方同时爆牌）；`evP.total>evA.total` → `'player'`；小于 → `'ai'`；相等 → `'tie'`。
- 金额：玩家胜 `baseDelta = Math.round(bet * payoutMultiplier(evP))`，`multiplier = payoutMultiplier(evP)`；AI 胜 `baseDelta = -Math.min(bet, Math.max(0, chips))`，`multiplier=0`；平局 `baseDelta=0`。
- `adjustChips(state, baseDelta)`；`roundDelta += baseDelta`；`totalDelta = chips - roundStartChips`。
- 写 `lastResult`（见 §0.5），更新 `stats`（wins/losses/ties），追加结算日志，返回 result。

### 3.6 牌堆耗尽 `drawCard`（内部）

- 若 `deck.length === 0`：
  - 若 `discard.length > 0`：取出整个 `discard`（`splice` 清空），`shuffle(recycled, state.rng)` 作为新 `deck`，`state.reshuffles++`，日志“牌堆耗尽，弃牌堆洗回牌堆继续。”；
  - 若 `discard` 也为空：用 52 张中不在双方手牌的牌重建牌堆（极端兜底）；仍无牌返回 `null`；
- 返回 `state.deck.pop()`。
- 刚被弃掉的转嫁弃牌在 `discard` 中，牌堆耗尽重洗后可能被再次抽到（C30 验证）。

---

## 4. 结算公式与完整算例

### 4.1 公式

设下注 `B`，转嫁费 **`F = ceil(3B/5)`**（60%），偷看次数 `P ∈ {0,1}`：

```text
settlementDelta =
    winner==='player' ? +B * payoutMultiplier(playerEval)   // 五龙 2 / 21点 1.2 / 普通 1
  : winner==='ai'     ? -min(B, max(0, chips_before_settle)) // 筹码钳制 0
  : 0                                                        // 平局

totalDelta = chips_after - chips_at_round_start
           = settlementDelta - (玩家转嫁? F:0) + (AI转嫁? F:0) - 2*P
```

- 费用在发生时已即时计入 `chips`/`roundDelta`/`peekDelta`/`transferDelta`；`result.totalDelta` 是与实际筹码变化对齐的净变动。
- 平局不退费用；`result.baseDelta=0`、`totalDelta` 为负费用。
- AI 胜只收本金；玩家胜 21 点/五龙照给加成（包括 AI 爆牌或认输时）。

### 4.2 算例表（初始 `chips=200`；注明初始 10 的边界用例除外；无额外费用列默认 0；均对应 `docs/rule-cases.md`）

| # | 场景 | 性格 | B | 玩家手牌（处理） | AI 手牌（处理） | 结果 | 结算Δ | 费用/偷看Δ | 最终 chips（峰值） |
|---|---|---|---|---|---|---|---|---|---|
| C01 | 普通胜 | 小呆 | 10 | `sK,d9,cA`=20 | `h8,c7,d2`=17 停 | 玩家胜 normal | +10 | 0 | 210（210） |
| C02 | 21点胜（6:5） | 老K | 20 | `sA,dK,cQ`=21 | `hQ,c5,d5`=20 停 | 玩家胜 21 | +24（1.2×20） | 0 | 224（224） |
| C03 | 五龙胜 | 小呆 | 10 | `s3,d4,c5`+`h2`+`c6`=20（5张） | `s8,d8,hA`=17 停 | 玩家胜 five | +20 | 0 | 220（220） |
| C04 | 五龙+21（按五龙 2:1） | 老K | 20 | `s2,d3,c4`+`h5`+`d7`=21（5张） | `hQ,c6,s4`=20 停 | 玩家胜 five | +40 | 0 | 240（240） |
| C05 | 平局 | 小呆 | 20 | `sK,d6,c3`=19 | `hQ,c7,d2`=19 | tie | 0 | 0 | 200（200） |
| C06 | 玩家负 | 老K | 10 | `sK,d5,c3`=18 | `hQ,c8,d2`=20 | AI 胜 | -10 | 0 | 190（200） |
| C07 | 起手爆认输 | 老K | 10 | `sK,dQ,c5`=25 → concede | `h9,c6,d2`=17（不比较） | 玩家负 | -10 | 0 | 190（200） |
| C08 | 起手爆转嫁，AI 摸爆且无合法弃牌 | 老K | 10 | `sK,dQ,c5` 弃`c5`→20；AI+`sJ`=40 | 无合法弃牌 → 立即结算玩家胜 | 玩家胜 normal | +10 | -6 | 204（204） |
| C09 | 玩家转嫁后 AI 摸 21 胜 | 老K | 10 | `sK,dQ,c5` 弃`c5`→20；AI+`d4`=21 | `h7,c8,d2`+`d4`=21 自动停 | AI 胜（只收本金） | -10 | -6 | 184（200） |
| C10 | 玩家转嫁后平 | 老K | 10 | `sK,dQ,c5` 弃`c5`→20；AI+`c3`=20 | `h7,c8,d2`+`c3`=20 | tie | 0 | -6 | 194（200） |
| C11 | 反甩链：玩家甩→老K反甩→玩家二次摸爆、令牌已用 | 老K | 10 | `sK,dQ,c5` 弃`c5`→20；被迫+`h5`=25，不可反甩 → 自动判负 | `h9,c8,d7`+`d4`=28 弃`d7`→21 反甩 | 玩家负 | -10 | -6+6=0 | 190（200） |
| C12 | 反甩链：玩家甩→老K反甩→玩家摸到 21 胜 | 老K | 10 | `sK,dQ` 被迫+`sA`=21 | `h9,c8,d5`+`d3`=25 弃`d5`→20 反甩 | 玩家胜 21 | +12（1.2×10） | 0 | 212（212） |
| C13 | AI 主动转嫁（老K）→玩家摸 19→AI 21 胜 | 老K | 10 | 18 被迫+`sA`=19 | 16+`hK`=26 弃`c5`→21 转嫁 | AI 胜 | -10 | +6 | 196（206） |
| C14 | AI 转嫁→玩家反甩→AI 爆无令牌 | 老K | 10 | 18→被迫+`hQ`=28→弃`hQ`反甩→18；AI+`d4`=25 无令牌自动负 | 21 转嫁 | 玩家胜 normal | +10 | 0 | 210（210） |
| C15 | AI 起手爆，小呆普通转嫁 R=18<19 认输 | 小呆 | 10 | `sQ,d5,c3`=18 | `hK,c8,d7`=25；弃一张 R=18 → 认输 | 玩家胜 normal | +10 | 0 | 210（210） |
| C16 | 小呆反甩（seed=1，roll=0.627074<0.7）→反甩→玩家爆输 | 小呆 | 10 | `sK,dQ,c5` 弃`c5`→20；被迫+`h2`=22 不可反甩→负 | `h9,c8,d4`+`hK`=31 弃`hK`→21，反甩 | AI 胜 | -10 | -6+6=0 | 190（200） |
| C17 | 小呆反甩（seed=2，roll=0.734251≥0.7）→忘记认输 | 小呆 | 10 | `sK,dQ,c5` 弃`c5`→20 | `h9,c8,d4`+`hK`=31，R=21 掷骰失败→concede | 玩家胜 normal | +10 | -6 | 204（204） |
| C18 | 偷看（2）+ 小呆 15 被偷看后停 | 小呆 | 10 | `sK,d6,c2`=18，偷看后停 | `h7,c5,d3`=15（停） | 玩家胜 normal | +10 | 偷看-2 | 208（208） |
| C19 | 偷看→加牌爆→转嫁（合法牌并列）→输 | 老K | 10 | 16+`dQ`=26，弃`dQ`→16（legal/best [0,3]） | `h9,c5,d3`+`h2`=19 | AI 胜 | -10 | 偷看-2+转嫁-6 | 182（200） |
| C20 | 偷看后老K 16 提前停→平 | 老K | 10 | `sK,d4,c2`=16 | `hQ,c5,dA`=16（被偷看停） | tie | 0 | 偷看-2 | 198（200） |
| C21 | 老K 17 平点加牌→19 胜 | 老K | 10 | `sK,d5,c2`=17 | 17+`s2`=19 停 | AI 胜 | -10 | 0 | 190（200） |
| C22 | 老K 领先停（19 vs 17） | 老K | 10 | 17 | 19 停 | AI 胜 | -10 | 0 | 190（200） |
| C23 | 小呆 15 加牌到 17 停 | 小呆 | 10 | 18 | 15+`s2`=17 停 | 玩家胜 normal | +10 | 0 | 210（210） |
| C24 | 读心者落后加牌到 20 平 | 读心者 | 10 | 20 | 18+`s2`=20 停 | tie | 0 | 0 | 200（200） |
| C25 | 读心者普通转嫁（对手直接输率 13/46=28.26%>25%） | 读心者 | 10 | `s2,d3,c5`=10；被迫+`s7`=17 | 起手爆22，弃`h6`→R16，转嫁 | 玩家胜 normal | +10 | +6 | 216（216） |
| C26 | 读心者普通转嫁（直接输率 9/43=20.93%≤25%）→认输 | 读心者 | 10 | `s2,d3,c4`=9 | 12→加至 24 爆，弃`d10`→R14 → 认输 | 玩家胜 normal | +10 | 0 | 210（210） |
| C27 | 读心者被偷看软 17 继续加 | 读心者 | 10 | `sK,d5,c2`=17 | `hA,c3,d3`=17软+`h2`=19 | AI 胜 | -10 | 偷看-2 | 188（200） |
| C28 | 筹码紧张：初始10，偷看2+转嫁6+输 → 钳制 0 → 破产重置 | 老K | 10 | 16+`dQ`=26 弃`dQ`→16；AI+`h2`=19 | 17 | AI 胜；baseΔ=-2（余额2，只扣到0） | -2 | 偷看-2+转嫁-6 | 0（峰值10）→重置200（200） |
| C29 | 普通破产（初始 chips=10） | 老K | 10 | 18 | 20 | AI 胜 -10 | -10 | 0 | 0→重置200（200） |
| C30 | 牌堆耗尽重洗弃牌堆 | — | 10 | `sK,d5,c3` 加牌；`deck=[]`、`discard=[s2]` → 洗回抽 `s2` 成 20 | — | 抽牌成功，`reshuffles=1` | — | — | 200（构造测试） |
| C33 | 强制摸牌成五龙 2:1 | 老K | 10 | `s2,d3,c4,h5`=14；被迫+`d6`=20（5张） | 起手爆22，弃`s3`→19 转嫁 | 玩家胜 five | +20 | +6 | 226（226） |
| C34 | 玩家认输优先级（AI 也爆仍负） | 小呆 | 10 | `sK,dQ,c5`=25 concede | `hK,c8,d7`=25 | 玩家负 | -10 | 0 | 190（200） |
| C35 | AI 认输时玩家 21 按 6:5（1.2×） | 小呆 | 10 | `sA,dK,cQ`=21 | 起手爆25，R18<19 认输 | 玩家胜 21 | +12 | 0 | 212（212） |
| C36 | 偷看（2）+平局不退费 | 老K | 10 | `sK,d6,c2`=18 | `hQ,c7,dA`=18（被偷看停） | tie | 0 | 偷看-2 | 198（200） |
| C37 | 小呆 16 停牌 | 小呆 | 10 | 18 | 16 停 | 玩家胜 normal | +10 | 0 | 210（210） |
| C39 | 小呆自己回合起手爆 R=19 转嫁（不掷骰）→平 | 小呆 | 10 | 18 被迫+`sA`=19 | 22，弃`d3`→19 转嫁（不消耗 RNG） | tie | 0 | +6 | 206（206） |
| C40 | 老K 反甩 R=16 对 18 仍反甩（基本条件） | 老K | 10 | 23 弃 `c5`→18；被迫+`s2`=20 | 起手 16，被迫加 `d7`→23；弃 `h7`→R16 反甩 | 玩家胜 normal | +10 | 0 | 210（210） |
| C41 | 读心者反甩直接输率 9/42=21.43%≤25% 仍反甩（构造状态） | 读心者 | 10 | `s2,d3,c4`=9；被迫+`s7`=16 | 构造 6 张爆牌 24，弃 `d10`→R14 反甩 | 玩家胜 normal | +10 | 0（先前玩家 -6 + AI +6） | 210（210） |
| C42a | 小呆反甩 R=18，seed=1 roll=0.627074<0.7 →反甩 | 小呆 | 10 | 23 弃 `c5`→18；被迫+`s2`=20 | 起手爆22，被迫+`c6`→28 弃 `s10`→R18 反甩 | 玩家胜 normal | +10 | 0 | 210（210） |
| C42b | 小呆反甩 R=18，seed=2 roll=0.734251≥0.7 →认输 | 小呆 | 10 | 23 弃 `c5`→18 | 起手爆22，被迫+`c6`→28，R18 掷骰失败 → 认输 | 玩家胜 normal | +10 | -6 | 204（204） |
| C43 | 牌堆空时读心者概率池按待重洗弃牌堆组成 | 读心者 | 10 | `sK,d5,c3`=18 | `h7,c8,d2`=17；deck空、discard=其余46张 | safeRate=14/46，aiShouldHit=true | — | — | 200（构造测试） |

> 表中 C40/C41/C42 为反甩负向用例，C43 为 R-03 修复后的牌堆耗尽概率池用例；完整断言见 `docs/rule-cases.md`。C28 初始筹码 10，偷看 2 + 转嫁费 6 后剩 2，落败时 `baseDelta = -min(10, max(0,2)) = -2`，故结算后 `chips=0`（不出现负数）；随后破产并 `resetBankrupt` 重置为 200。

---

## 5. AI 三档性格（确定性决策，实际 `aiShouldHit`/`aiBustDecision`）

输入统一为 `state`：AI 手牌 `state.aiHand`（含暗牌，AI 知道）、玩家手牌 `state.playerHand`（全明）、`state.peekedByPlayer`、`state.tokenAI`、`state.phase`、`state.deck/discard`。所有策略不读牌堆顺序。

### 5.1 概率工具（R-03 修复后实际实现）

```js
// 下一次抽牌实际会来自的牌堆组成（不看顺序）
function drawPool(state) {
  if (state.deck && state.deck.length > 0) return state.deck.slice();
  if (state.discard && state.discard.length > 0) return state.discard.slice();
  return [];
}

function safeRate(state) {                 // 下一张使 AI 不爆的比例
  const pool = drawPool(state);
  if (!pool.length) return 0;
  let safe = 0;
  for (const c of pool) if (handValue(state.aiHand.concat([c])).total <= 21) safe++;
  return safe / pool.length;
}

function transferWinProbability(state, R) { // 读心者“对手直接输率”（未计反甩）
  const pool = drawPool(state);
  if (!pool.length) return 0;
  let win = 0;
  for (const c of pool) {
    const ev = evaluateHand(state.playerHand.concat([c]));
    if (ev.bust || ev.total < R) win++;      // 玩家爆牌或最终点数 <R 算 AI 胜；=R 平局不算胜
  }
  return win / pool.length;
}
```

- **牌堆非空**：概率池 = 当前 `deck` 组成（在正常状态等于“52 − 双方手牌 − 弃牌堆”的未知牌，因为 `deck` 未洗回时正是剩余牌）；**牌堆为空且弃牌堆非空**：概率池 = 将被 `drawCard` 重洗的 `discard` 组成；两者皆空返回 0（R-03 已修）。
- `unseenCards(state)` 仍导出（返回 52 减去双方手牌与弃牌堆的牌），但 `safeRate`/`transferWinProbability` 现在使用 `drawPool`；构造概率测试时请使用真实完整牌堆（或 `deck` 空时把待重洗牌放入 `discard`），不要把“已见死牌”放进空牌堆状态的 `discard` 来模拟小概率池（否则会被当成待重洗牌堆）。
- 概率计算不消耗 RNG、不改变牌堆顺序。

### 5.2 小呆（`easy`）

**加牌（`aiShouldHit`）：**
```text
v = handValue(aiHand).total
if v === 21: stand
th = peekedByPlayer ? 14 : 15
hit if v <= th else stand          // 基础 ≤15 加/≥16 停；被偷看后 ≤14 加/≥15 停
```

**主动转嫁（`phase==='aiBust'`）：**
```text
if !getTransferInfo(state,'ai').can: concede
R = remainingByIndex[best[0]]
transfer iff R >= 19 else concede           // 不掷骰
```

**反甩（`phase==='aiForcedBust'`，最终裁定）：**
```text
if !getTransferInfo(state,'ai').can: concede     // 仅基本条件（爆牌/令牌/可弃牌；AI 恒付得起）
roll = state.rng()                              // 每次反甩都掷骰，不论 R（即使 R<19 也掷）
if roll < 0.7: transfer(bestIndex = best[0])    // 70% 反甩
else: concede                                   // 30% 忘记认输
```
- 自己回合起手爆/主动加牌爆（`aiBust`）按 R≥19 直接转嫁，不掷骰（C39）；被强制摸牌后爆（`aiForcedBust`）仅基本条件 + 70% 骰（C16/C17/C42）。
- 实测确定性：`createRng(1)` 首值 `0.627074` → 反甩；`createRng(2)` 首值 `0.734251` → 认输（`>= 0.7`）。

### 5.3 老K（`medium`，默认）

**加牌：**
```text
v = handValue(aiHand).total; pv = player 点数（玩家爆则视作 99）
if v === 21: stand
if peekedByPlayer && v >= 16 && v <= pv: stand   // 被偷看后未领先 ≥16 即停（含 16）
if v <= 16: hit                                  // 基础 ≤16 加
if v > pv: stand                                 // ≥17 领先停
if v >= 20: stand                                // 20 不追、21 已停
hit                                              // 17..19 且未领先（v<=pv）继续加
```
- 被偷看且老K领先（`v > pv`）时仍按基础：`v<=16` 加、≥17 停；`v===21` 必停。

**主动转嫁（`aiBust`）：** `R >= 17 && R >= playerTotal` 才转嫁，否则认输（不掷骰）。

**反甩（`aiForcedBust`，最终裁定）：** 只要 `getTransferInfo(state,'ai').can` 为真，**100% 转嫁**，不检查 `R>=17`、不比较玩家点数、不掷骰；`can` 为假（无令牌/无合法弃牌）时认输。（C40：R=16 对玩家 18 仍反甩。）

### 5.4 读心者（`hard`）

**加牌：**
```text
v = handValue(aiHand).total; pv = 玩家点数（玩家爆则视作 99）
sr = safeRate(state)
if v === 21: stand
if v <= 16: hit                                  // 基础 ≤16 加（即使安全率为 0）
if peekedByPlayer && v === 17 && isSoft(aiHand): hit   // 被偷看后软17继续施压（无条件）
if v > pv: stand                                 // ≥17 领先停
if v === pv: stand                               // ≥17 平点停
if sr > 0: hit else stand                        // 落后：安全率>0 继续加，否则停
```
- 软 17 判定：`v === 17 && ev.soft === true`（如 `hA,c3,d3`、`hA,c2,d4`）。被偷看后的软 17 优先于基础分支，无条件加牌。

**主动转嫁（`aiBust`，普通回合爆牌）：** `prob = transferWinProbability(state, R)`（对手直接输率，未计反甩）；`prob > 0.25`（严格大于）转嫁，否则认输（不掷骰）。R 取 `getTransferInfo(state,'ai').remainingByIndex[best[0]]`；`best[0]` 为剩余最大合法弃法。

**反甩（`aiForcedBust`，最终裁定）：** 只要 `getTransferInfo(state,'ai').can` 为真，**100% 转嫁**，不检查 `transferWinProbability`（即使 ≤25% 也反甩，C41）；`can` 为假时认输；不掷骰。

### 5.5 AI 弃牌算法与反例

AI 与玩家默认最优弃牌统一使用 `legalDiscards`/`getTransferInfo` 的 `best[0]`：
1. 枚举每个下标 `i`，对剩余手牌重新计算 `evaluateHand(rest).total`；
2. 仅保留 `total <= 21` 的合法下标；
3. 取剩余点数最大的下标集合 `best`（并列保留全部）；自动/默认取 `best[0]`（最左）；
4. 没有合法下标时 `legal=[]`、`maxRemaining=-1`、`best=[]` → 不可转嫁（C31）。
- 玩家在 `legal` 中可点任意一张（C19：`legal=[0,3]`、`best=[0,3]`，默认高亮 `0`，玩家选择 `3` 仍合法）。
- 反例与并列见 §2.1（`[s10,h10,d5,c5]`、`[sA,hA,d10,c10]`、`[s10,h10,d10]`）。

### 5.6 可观察表现（`PERSONALITIES` / `game.js`）

- 小呆：`小呆挠了挠头…` 等；老K：`老K敲了敲桌面。` 等；读心者：`读心者盯着你…` 等（`PERSONALITIES[].hitLines/standLines/transferLine/concedeLine/reverseLine`）。
- 规则弹窗/角色描述：小呆“弃牌后≥19才转嫁；反甩 70% 概率（30% 忘记）”；老K“弃牌后≥17 且不低于你才转嫁；必定反甩”；读心者“估算对手直接输率（未计反甩）>25% 才转嫁；必定反甩”。与当前 `PERSONALITIES[].desc` 及实现一致。
- 每次加牌/停牌/转嫁/反甩/认输/结算均写入公开行动日志（`state.log`，上限 400 条）。

---

## 6. GDD §9 边界条件逐条对应（修复后实现）

| §9 | 条件 | 实现处理 | 验证用例 |
|---|---|---|---|
| 1 | 起手 3 张即 >21 | 玩家：`startRound` 后 `phase='playerBust'`，可选转嫁/认输。AI：发牌后不判，玩家 `stand` 后 `aiBeginTurn` 若爆 → `phase='aiBust'`；若玩家转嫁使 AI 强制摸牌后爆 → `aiForcedBust`；均由 `aiBustDecision` 处理 | C07, C08, C15, C25, C34, C35, C39 |
| 2 | 玩家筹码不足转嫁费 | `getTransferInfo(state,'player')` 返回 `can=false, reason='noChips'`；`playerTransfer` 拒绝；UI 隐藏转嫁按钮、仅显示认输/提示原因。标准流程下通常不自然触发，guard 必留 | C32（构造） |
| 3 | 筹码不足 2 不能偷看 | `playerPeek` guard `chips>=PEEK_COST`；返回 `{ok:false,reason:'poor'}` 不改状态；另 `peekUsed` 每局 1 次 | C38（构造） |
| 4 | 弃任意 1 张后仍 >21 不可转嫁 | `legalDiscards(hand).legal.length===0` → `getTransferInfo.can=false, reason='noDiscard'`；只能认输（AI 认输/玩家认输） | C31（构造） |
| 5 | 玩家弃牌选择只允许使剩余 ≤21；不退款、不补牌 | `playerTransfer` 校验 `discardIndex ∈ info.legal`；非法下标返回 `{ok:false,reason:'illegalCard'}`；弃牌入 `discard`；强制摸牌只给对手 | C07, C19, C08–C12 |
| 6 | 偷看后再转嫁 | `playerPeek` 已置 `revealAI=true`；转嫁再次置 `true` 无额外效果；`peekedByPlayer` 保持 `true`；转嫁摊牌本身不置 `peekedByPlayer` | C19, C36 |
| 7 | 强制摸牌达 5 张且 ≤21 形成五龙 | `playerTransfer`/`aiTransfer` 强制摸牌后 ≤21 立即 `settle`；`evaluateHand` 优先 `five` → 2:1；与 21 点重叠也按五龙 | C33, C04 |
| 8 | 平局退还下注，不赔牌型；费用不退 | `winner='tie'` → `baseDelta=0`；已扣偷看费/已收付转嫁费保留在 `chips`，`totalDelta` 为负费用 | C05, C10, C12, C17, C20, C36, C39 |
| 9 | AI 暗牌揭晓前已爆（起手爆） | AI `aiHand` 内部始终含暗牌参与求值；`aiBeginTurn` 在轮到 AI 时发现 >21 → `phase='aiBust'`；`revealAI` 在偷看/转嫁/结算前置 `false`，转嫁或 `settle` 时置 `true` | C15, C25, C35, C39 |
| 10 | 牌堆耗尽 | `drawCard`：`deck` 空且 `discard` 非空 → `shuffle(discard)` 后继续抽并清空 `discard`；`reshuffles++`；两者皆空走 52 张兜底重建，仍无牌返回 null。读心者概率池 `drawPool` 在 `deck` 空时使用 `discard` 组成（R-03） | C30, C41, C43 |
| 11 | 破产：筹码 <10 不能下注，可重置 200 保留最高筹码 | `nextRound` 在 `chips<10` 返回 `{ok:false,reason:'bankrupt'}`（UI 弹破产框）；`resetBankrupt` 置 `chips=200`、`phase='betting'`、`tokenPlayer=tokenAI=1`、`roundStartChips=200`、`maxChips=max(old,200)`；`startRound` guard `chips>=10 && chips>=bet` | C28, C28-reset, C29 |
| 12 | 刷新/重开无存档要求 | 全部状态在内存 `state` 中，纯核心可重建；UI 可选 `localStorage` 仅保存最高筹码/音效偏好；刷新后从 `betting`、`chips=200` 开始 | UI 层约定 |
| 13 | AI 回合玩家不能操作；动画期间锁定输入 | 核心 action guard 拒绝错阶段动作；UI `game.js` 用 `ui.busy` 贯穿发牌/加牌/转嫁/AI 循环/结算，所有按钮 `disabled`、事件入口检查 `ui.busy/ui.modal` | UI 实测与 `game.js` 编排 |

---

## 7. 输入锁定与动画/规则解耦（实际 `js/game.js` 做法）

- **核心同步、原地更新**：`core.js` 不做 DOM/定时器；动作函数同步执行并返回结果对象/决策。`settle` 后 `state.lastResult` 保存展示所需数据。
- **UI 异步编排**：`game.js` 维护 `ui.busy`、`ui.reveal`、`ui.newCardIds`、`ui.flipCardId`、`ui.showResult`、`ui.modal`、`ui.bubble` 等展示状态；所有点击回调（`onHit/onStand/onPeek/onTransfer/onConcede/onNext/onResetBankrupt`）入口检查 `ui.busy/ui.modal/phase`，进入后置 `ui.busy=true`，在动画/等待结束后恢复 `false` 并 `renderAll()`。
- **发牌**：`startNewRound` 调 `G.startRound` 后置 `ui.busy=true`，用 `ui.reveal={player:n, ai:n}` 逐张展示 6 张牌；发牌期间输入被 `ui.busy` 锁定；发完若 `playerBust` 播放爆牌特效后解锁。
- **AI 回合**：`runAiTurn`（`ui.busy=true`）→ `aiBeginTurn`；若起手爆直接 `handleAiBust`；否则循环 `aiNextMove`（`hit` 播台词/气泡→`aiHit`→动画；`stand`→`aiStand`→翻暗牌→`finishRound`）。`handleAiBust`：`aiBustDecision` → `transfer` 播转移动画并 `aiTransfer`；若 `phase==='playerForcedBust'` 解锁等待玩家反甩，否则 `finishRound`；`concede` 则 `aiConcede` + 爆牌特效 + 翻暗牌 + `finishRound`。
- **玩家转嫁**：`onTransfer` 调 `G.playerTransfer`（内部已强制摸牌并可能直接结算）→ `animateTransfer` 播弃牌/飞火/翻暗牌/强制摸牌动画 → 若 `aiForcedBust` 调 `handleAiBust`，若 `roundOver` 调 `finishRound`。
- **结算/下一局/破产**：`finishRound` 播放爆牌/五龙/筹码动画，`ui.showResult=true`、`ui.busy=false`；`onNext` 若 `chips<10` 调 `openBankrupt()`（`ui.modal='bankrupt'`），否则 `G.nextRound` 回 `betting`；`onResetBankrupt` 调 `G.resetBankrupt`，清 `ui.modal`、`ui.showResult`、`ui.bustFx`、气泡，`renderAll`。
- **键盘/防重复**：`keydown` 忽略 `e.repeat`；`Esc` 关规则弹窗；破产弹窗下空格/回车重置；规则/破产弹窗打开时屏蔽其他快捷键；`window.__BD21` 暴露 `getState/getUi/onHit/...` 供自动化测试。
- **测试建议**：核心测试直接用 Node `require('./js/core.js')`（或 vm 注入 `window`）构造状态、调用动作函数并断言 `state.chips/phase/lastResult/token*/log`；UI 测试用 `tests/ui/cdp.mjs` 驱动无头 Chrome；不要把动画状态（`ui.busy`）放进核心 `state`。

---

## 8. `js/core.js` 导出接口清单（以当前实现为准）

### 8.1 常量与配置

```js
SUITS = ['h','d','s','c']
RANKS = ['A','2','3','4','5','6','7','8','9','10','J','Q','K']
SUIT_SYMBOL = { h:'♥', d:'♦', s:'♠', c:'♣' }
SUIT_NAME   = { h:'红桃', d:'方块', s:'黑桃', c:'梅花' }
SUIT_COLOR  = { h:'#ff4d6d', d:'#ff4d6d', s:'#f4efe1', c:'#f4efe1' }
BET_OPTIONS = [10, 20, 50]
PEEK_COST   = 2
PERSONALITIES = { easy:{...小呆}, medium:{...老K}, hard:{...读心者} }
  // 每项: { id, name, title, desc, hitLines, standLines, peekReact, transferLine, concedeLine, reverseLine, reverseForgetLine? }
```

### 8.2 创建/RNG/牌组/求值

| 函数 | 说明/返回 |
|---|---|
| `createRng(seed)` | 返回 mulberry32 闭包 `() => [0,1)`；`seed>>>0 || 0x9e3779b9` |
| `createDeck()` | 返回 52 张卡牌对象数组（顺序 `hA..hK,dA..dK,sA..sK,cA..cK`） |
| `shuffle(arr, rng?)` | 原地 Fisher-Yates 洗牌并返回 `arr`；默认 `Math.random` |
| `cardValue(card)` | A=11；J/Q/K=10；`'10'`/2..9 = `parseInt`；空/未知=0 |
| `cardLabel(card)` | 中文花色+rank，如 `黑桃K`、`方块A` |
| `handValue(cards)` | `{ total, soft, aces }`（见 §1.1） |
| `evaluateHand(cards)` | `{ total, soft, bust, fiveDragon, twentyOne, type, multiplier, count }`（`type:'normal'|'21'|'five'|'bust'`） |
| `isBust(cards)` | `handValue(cards).total > 21` |
| `hasFiveDragon(cards)` | `cards.length >= 5 && handValue(cards).total <= 21` |
| `payoutMultiplier(cardsOrEval)` | 接收手牌或 evaluate 结果；返回爆牌 0 / 五龙 2 / 21点 1.2（6:5） / 普通 1 |
| `payout(bet, cardsOrEval)` | `Math.round(bet * payoutMultiplier(...))` |
| `feeFor(bet)` | `Math.ceil(3 * bet / 5)`（60%）：10→6、20→12、50→30 |
| `legalDiscards(hand)` | `{ legal, best, remainingByIndex, maxRemaining }` |
| `getTransferInfo(state, who='player')` | 转嫁合法性与弃牌信息（见 §2.2） |

### 8.3 状态/日志/生命周期

| 函数 | 说明 |
|---|---|
| `createGame({chips?, personality?, rng?})` | 创建初始 `phase:'betting'` 状态（默认 `chips=200`；见 §0.5） |
| `addLog(state, text, kind='sys')` | 追加 `{id,text,kind,round}` 到 `state.log`（上限 400），返回该条 |
| `setPersonality(state, personality)` | 仅 `betting` 阶段可改；返回当前性格 |
| `startRound(state, bet)` | 开局发牌；返回 `{ok,phase,playerEval}` / `{ok:false,reason}` |
| `nextRound(state)` | `roundOver → betting`；`chips<10` 返回 `{ok:false,reason:'bankrupt'}` |
| `resetBankrupt(state)` | 破产重置 200；重置令牌=1、`roundStartChips=200`、`maxChips>=200`；返回 `{ok,chips}` |

### 8.4 动作与流程

| 函数 | 说明 |
|---|---|
| `playerHit(state)` | 玩家加牌；返回 `{ok,card,eval,bust,phase}` / `{ok:false,reason}` |
| `playerStand(state)` | 玩家停牌 → `aiTurn`；返回 `{ok,phase}` |
| `playerPeek(state)` | 偷看（扣 2、揭示暗牌、设置 `peekedByPlayer`）；返回 `{ok,card,cost:2,chips,phase}` |
| `playerTransfer(state, discardIndex?)` | 玩家转嫁/反甩（同步强制 AI 摸牌并可能直接结算）；返回 `{ok,discarded,discardIndex,fee,reverse,revealedNow,forcedCard,aiEval,phase,settled}` |
| `playerConcede(state)` | 玩家认输（强制 AI 胜）；返回 `{ok,phase,result}` |
| `aiBeginTurn(state)` | 进入 AI 回合，检测起手爆；返回 `{ok,bust,phase,eval}` |
| `aiShouldHit(state)` | 只读决策；返回 `{hit,reason,total,safeRate?}` |
| `aiNextMove(state)` | AI 下一步：`{action:'hit'|'stand'|'bust'|'none',...}` |
| `aiHit(state)` | AI 加牌；返回 `{ok,card,eval,bust,phase}` |
| `aiStand(state)` | AI 停牌并 `settle`；返回 `{ok,phase,result}` |
| `aiBustDecision(state)` | AI 爆牌/反甩决策（不弃牌；小呆反甩会消耗一次 `state.rng()`）；返回决策对象 |
| `aiTransfer(state)` | AI 转嫁/反甩（同步强制玩家摸牌并可能直接结算）；返回 `{ok,discarded,discardIndex,fee,reverse,forcedCard,playerEval,settled,phase}` |
| `aiConcede(state)` | AI 认输（强制玩家胜）；返回 `{ok,phase,result}` |
| `settle(state, forceWinner?)` | 摊牌结算；`forceWinner:'player'|'ai'|null`；返回/写入 `lastResult`，`phase='roundOver'` |
| `drawPool(state)` | 概率池：`deck` 非空取 `deck.slice()`，否则 `discard.slice()`，否则 `[]` |
| `unseenCards(state)` | 兼容导出：52 张减去双方手牌与弃牌堆（概率函数不再使用它） |
| `safeRate(state)` | `drawPool` 上使 AI 不爆的比例（数值） |
| `transferWinProbability(state, R)` | `drawPool` 上玩家爆牌或最终点 <R 的比例（数值） |

> 常用断言字段：`state.phase`、`state.chips`、`state.maxChips`、`state.playerHand/aiHand`、`state.tokenPlayer/tokenAI`、`state.revealAI`、`state.peekUsed`、`state.peekedByPlayer`、`state.lastResult.{winner,baseDelta,multiplier,peekDelta,transferDelta,totalDelta,playerEval,aiEval,chipsAfter}`。

---

## 9. 最终裁定与歧义处理汇总

1. **先比点数，五龙只影响赔率**：五龙不是大小等级；爆牌者输，未爆比点数，同点平局；五龙+21 胜按 2:1；五龙 18 输普通 20。
2. **赔付按胜方牌型**：玩家胜按玩家牌型（含 AI 爆牌/认输时）；AI 胜只收本金。
3. **认输优先级**：玩家认输强制玩家负（即使 AI 也爆）；AI 认输强制玩家胜（按玩家牌型赔付）。
4. **AI 反甩（最终裁定）**：仅检查基本转嫁条件（爆牌、令牌未用、可弃牌、AI 恒付得起）；小呆每次掷 70% 骰（`roll<0.7` 反甩，否则认输，不因 `R<19` 跳过）；老K/读心者 100% 反甩（无 R/玩家点数/25% 阈值）。
5. **AI 主动转嫁（普通回合爆牌）**：保持 GDD 性格阈值：小呆 `R>=19`；老K `R>=17 && R>=玩家点数`；读心者 `winProb>0.25`；均不掷骰（小呆仅反甩掷骰）。
6. **筹码钳制 0**：AI 胜 `baseDelta=-min(bet,max(0,chips))`；不出现负筹码；`maxChips` 在筹码增加时更新，重置至少 200。
7. **RNG**：mulberry32 闭包 `state.rng`，seed 语义见 §0.4；测试用 `createRng(seed)`，C16/C17/C42 已按实际首值更新。
8. **弃牌并列**：`legalDiscards.best` 返回全部并列下标；默认/自动取 `best[0]`（最左）；玩家可点任意 `legal`。
9. **偷看 vs 转嫁揭示**：仅 `playerPeek` 设置 `peekedByPlayer=true`（触发 AI “被偷看后”策略）；转嫁摊牌只置 `revealAI=true`。
10. **AI 起手爆**：在 `aiBeginTurn` 或强制摸牌后检测；`aiForcedBust` 与 `aiBust` 区分反甩上下文（小呆仅 `aiForcedBust` 掷骰）。
11. **牌堆耗尽**：`drawCard` 重洗整个 `discard` 入 `deck`；读心者概率池在 `deck` 空时用 `discard` 组成（R-03）。
12. **破产重置（R-02）**：`resetBankrupt` 后 `tokenPlayer=tokenAI=1`、`chips=200`、`roundStartChips=200`、`maxChips=max(old,200)`、`phase='betting'`，保留 `round/personality/stats/log/旧峰值`。
13. **防御边界**：`settle` 双方均爆分支返回 `tie`（正常可达流程不会同时爆牌：认输强制胜者、转嫁弃至 ≤21、强制摸牌爆牌只能反甩或认输）；`getTransferInfo` 的 `noChips/noDiscard` 在标准流程中难以自然触发，但 guard 与构造用例保留（C31/C32）。
14. **对局中不可切换对手**：`setPersonality` 在核心层限制 `phase==='betting'`（R-06 已修），UI `renderOppSelect` 也仅下注阶段显示。
