# 《21点：爆点转嫁》规则一致性终审报告（review-rules）

> 审核范围：`docs/GDD.md`（权威规则 + Lead 已裁定口径）、`docs/impl-spec.md`、`docs/rule-cases.md`、`js/core.js`、`js/game.js`、`index.html`、规则/README 文案，以及无头 Chrome 实测关键 UI 流程。
> 审核日期：2026-12-22（以项目当前文件状态为准）。
> 说明：本轮只产出本报告，未修改任何源码/文档/assets。

---

## 0. 审核结论（先行摘要）

**当前版本不能直接作为“规则定稿”交付。** 存在 1 个必须改代码的 P1 规则偏差：

- **R-01（P1，必须改）**：`js/core.js` 的 `aiBustDecision` 在**反甩（被强制摸牌后爆牌）**分支仍套用各性格的主动转嫁阈值：
  - 小呆先要求 `R >= 19` 才掷 70% 骰；
  - 老K 要求 `R >= 17 且 R >= 玩家点数` 才反甩；
  - 读心者要求转嫁胜率 `> 25%` 才反甩。
  
  这与 Lead 已裁定口径（**AI 反甩仅检查基本转嫁条件；小呆 70% 掷骰；老K/读心者 100% 反甩**）以及 UI 规则弹窗/角色说明/README 的“必定反甩”“反甩 70% 概率”直接冲突。

另发现 2 个建议同版修复的 P2 代码问题：

- **R-02（P2）**：`resetBankrupt` 未重置 `tokenPlayer/tokenAI`（且未在核心层将 `maxChips` 抬到 100）；无头 Chrome 实测破产重置后下注界面仍显示“令牌×0、used 状态”。
- **R-03（P2，边界）**：读心者概率池 `unseenCards` 在牌堆为空、弃牌堆非空时返回 0 张，而下一张实际来自将被洗回的弃牌堆；导致 GDD §9.10 牌堆耗尽边界下安全率/转嫁胜率错误为 0。

其余为**文档口径/API 漂移**与 P3 文案细节，不改代码即可（或可顺手优化）。详见问题清单。

**结论分级：**
- **必须改代码**：R-01（阻塞规则定稿）；建议同版修 R-02、R-03（成本低，修复后无已知规则/边界偏差）。
- **文档口径更新即可**：R-04（`impl-spec.md`/`rule-cases.md` 旧裁决/旧 RNG/旧 API）、R-05（规则弹窗“−1×下注”未体现筹码 0 下限）。
- **P3 可选/建议**：R-06（`setPersonality` 核心层无对局中禁用）、R-07（双爆防御分支）、R-08（UI 文案/日志细节）。

---

## 1. 审核依据与方法

- 权威规则：`docs/GDD.md`；最终裁定口径（来自 Lead 任务说明）：
  1. 先比点数，五龙只影响胜方赔率；
  2. AI 反甩仅检查基本转嫁条件，小呆 70% 掷骰，老K/读心者 100% 反甩；
  3. 筹码钳制 0（余额不足时最多扣到 0，不出现负筹码）。
- 静态审读：逐函数核对 `js/core.js`（全部 960 行）、`js/game.js`（关键流程、规则弹窗、结算/破产/按钮状态）、`index.html`、`README.md`、`docs/impl-spec.md`、`docs/rule-cases.md`。
- 单测基线：`node tests/run-core-tests.mjs` 当前 **47 passed / 0 failed**；但现有反甩用例（TC-25/26/27）只覆盖了满足性格阈值的场景，未覆盖最终裁定的反甩差异（见 R-01）。
- 无头 Chrome 实测：使用 `tests/ui/cdp.mjs` 启动本机 Chrome，加载 本地 `index.html` 的 `file://` 地址，抽样验证初始化、规则弹窗、自然对局、偷看、爆牌转嫁高亮、AI 反甩日志、破产重置；全程 `exceptions=[]、consoleErrors=[]、logErrors=[]`。

---

## 2. 已核验通过项（与 GDD/最终口径一致）

| 规则点 | 实现证据（文件:行） | 核验结果 |
|---|---|---|
| 初始筹码 100、下注 10/20/50、不能超过当前筹码、筹码 <10 不可开局 | `js/core.js:336-340`、`js/game.js:846-866` | 通过 |
| 下注不预扣，结算时按净输赢计 | `js/core.js:336-380`、`js/game.js:1332-1400` 起始无扣款 | 通过 |
| 发牌：玩家先发、轮流各 3 张；AI 第 3 张暗牌 | `js/core.js:363-368`、`js/game.js:470-520`（`renderInfos`）、`js/game.js:573-640`（`renderHandInto`） | 通过；暗牌索引 `hiddenIndex=2` |
| A 取最优值（≤21 最大；全爆取最小 >21）；J/Q/K=10 | `js/core.js:105-135` | 通过；`handValue` 同时给出 `soft` |
| 牌型优先级：爆牌 > 五龙 > 21点；五龙+21 按五龙 2:1 | `js/core.js:137-170`、`js/core.js:172-184` | 通过 |
| 点数比较：先比点数、同点平局；五龙不改变大小 | `js/core.js:834-854` | 通过（与最终裁定一致） |
| 赔付按胜方牌型：普通 1×、21点 1.5×、五龙 2×；AI 胜只收本金 | `js/core.js:857-865`；UI 结果 `js/game.js:797-830` | 通过；AI 胜金额受筹码 0 下限钳制（符合最终裁定） |
| 转嫁基本条件：自己爆牌、令牌未用、付得起 fee（AI 恒付）、弃 1 张后 ≤21 | `js/core.js:218-249`、`js/core.js:497-505`、`js/game.js:694-704` | 通过 |
| 转嫁费 ceil(bet/2)（10→5、20→10、50→25），即时支付不退还；AI 发起玩家 +F | `js/core.js:186-188`、`js/core.js:492-496`、`js/core.js:773-779` | 通过 |
| 转嫁效果：弃牌进弃牌堆→付费→双方摊牌→对手强制摸 1 张并停牌 | `js/core.js:478-560`、`js/core.js:762-833` | 通过 |
| 强制摸牌后 ≤21 立即摊牌（含五龙 2:1）；爆牌可反甩，令牌用尽/无法则输 | `js/core.js:514-560`、`js/core.js:800-833` | 正常路径通过；反甩 AI 决策见 R-01 |
| 偷看：仅 `playerTurn` 未爆、5 筹码、每局 1 次、永久揭示暗牌、AI 察觉并调整打法 | `js/core.js:462-477`、`js/core.js:600-695`、`js/game.js:1431-1457` | 通过；无头实测揭示/扣费/按钮禁用/日志正确 |
| 小呆/老K/读心者加牌与主动转嫁策略（未被偷看/被偷看分支） | `js/core.js:600-695`、`js/core.js:748-770` | 通过（按 GDD 与最终裁定核对） |
| 强制摸牌形成五龙按 2:1 | `js/core.js:514-527`、`js/core.js:800-813`、`js/core.js:137-170` | 通过 |
| 平局净变化 0，费用不退 | `js/core.js:844-865`、`js/game.js:890-895` | 通过 |
| 爆牌后合法弃牌子集/默认最优/并列可选 | `js/core.js:195-216`、`js/game.js:642-657`、`js/game.js:1459-1478` | 通过；无头实测 K/Q/5 高亮合法全部 3 张、最优 c5 |
| 破产判定 `<10`、重置 100、最高筹码保留 | `js/core.js:336-340`、`js/core.js:384-434`、`js/game.js:1702-1742` | 主流程通过；重置时令牌/核心 maxChips 见 R-02 |
| 牌堆耗尽重洗弃牌堆继续 | `js/core.js:312-334` | 抽牌路径通过；读心者概率池见 R-03 |
| 输入锁定/动画与规则解耦 | `js/game.js:1324-1700`（`ui.busy` 贯穿动作与 AI 循环） | 通过；AI 回合计按钮禁用、动画期间阻止点击 |
| 规则弹窗核心赔率/牌型/转嫁条件文案 | `js/game.js:947-995` | 大部分准确；反甩与筹码下限文案见 R-01/R-05 |

---

## 3. 问题清单

### R-01【P1，必须改代码】AI 反甩仍套用性格主动转嫁阈值，与最终裁定及 UI 规则文案冲突

**证据（代码）：**
- `js/core.js:712-746`（`aiBustDecision` 的 `if (reverse)` 分支）：
  - `js/core.js:715-724`：小呆在 `R < 19` 时直接 `concede`，不掷骰；`roll` 只在 `R>=19` 才消耗。
  - `js/core.js:726-731`：老K 在 `R >= 17 && R >= playerTotal` 才 `transfer`，否则 `concede`。
  - `js/core.js:732-740`：读心者按 `transferWinProbability(state, R) > 0.25` 才 `transfer`，否则 `concede`。
- 注意：`js/core.js:751-769` 的**普通回合（主动转嫁）**分支是正确的（小呆 R≥19、老K R≥17 且≥玩家、读心者胜率>25%）；问题仅在 `reverse` 反甩分支。

**证据（静态/无头 Chrome 复现）：**

1. 老K（`medium`）被迫摸牌后爆牌 22 点，玩家 18 点，`bestDiscard` 后 `R=16`：
   - 实际 `aiBustDecision` 返回：`{"action":"concede","reverse":true,"remaining":16,"reason":"弃牌后 16 点（需 ≥17 且 ≥ 你的 18 点），放弃反甩"}`。
   - UI 流程实测（构造玩家爆牌转嫁、AI 手牌 `h6,d6,s10` 被迫摸 `s2` → 24 点）：日志输出 `老K 爆牌了（24 点）！` → `老K 认输（弃牌后 18 点（需 ≥17 且 ≥ 你的 20 点），放弃反甩）。`
   - 按最终裁定：基本转嫁条件满足（爆牌、令牌未用、能弃牌、AI 恒付得起）→ **老K 应 100% 反甩**，不应认输。
2. 读心者（`hard`）被迫摸爆 24 点，`R=14`，对玩家 9 点胜率 `9/43=20.9%`：
   - 实际返回 `{"action":"concede","reverse":true,"remaining":14,"winProb":0.2093,"reason":"反甩胜率 21% ≤ 25%"}`；按最终裁定应 **100% 反甩**。
3. 小呆（`easy`）被迫摸爆 25 点，`R=18`，`rng=()=>0.1`：
   - 实际返回 `{"action":"concede","reverse":true,"remaining":18,"reason":"弃牌后仅 18 点 < 19，放弃反甩"}`，且未消耗 RNG。
   - 按最终裁定：基本条件满足后应 **掷 70% 骰**；`roll=0.1 < 0.7` 应反甩（若 `roll>=0.7` 才认输）。

**证据（UI/文档文案冲突）：**
- 规则弹窗：`js/game.js:988` 老K“**必定反甩**”，`js/game.js:989` 读心者“**必定反甩**”，`js/game.js:987` 小呆“反甩 70% 概率（30% 忘记）”。
- 角色描述：`js/core.js:41` 老K“必定反甩”、`js/core.js:53` 读心者“必定反甩”；`README.md:43-44` 同样写“必定反甩”。
- 即：**UI 文案符合最终裁定，核心实现与之矛盾**；且 UI 实际日志会按错误逻辑输出“放弃反甩”，玩家可直接看到。

**影响：** 转嫁链核心机制在大量真实手牌下走向错误（老K/读心者少反甩、小呆在 R<19 时直接放弃反甩/不掷骰），直接改变胜负与筹码；属于规则定稿阻塞项。

**建议修复（代码）：** 重写 `aiBustDecision` 的 `reverse` 分支：
```js
if (reverse) {
  // 反甩仅检查基本转嫁条件（getTransferInfo 已经校验: 爆牌/令牌/可弃牌; AI 恒付得起）
  if (p === 'easy') {
    var roll = state.rng();
    if (roll < 0.7) return { action: 'transfer', reverse: true, remaining: R, bestIndex: bestIdx, roll: roll, reason: '反甩（小呆没忘）' };
    return { action: 'concede', reverse: true, remaining: R, roll: roll, reason: '反甩？（小呆挠头忘了…）' };
  }
  return { action: 'transfer', reverse: true, remaining: R, bestIndex: bestIdx, reason: '基本条件满足，反甩' };
}
```
并补充负向单测：老K R=16/玩家18 仍反甩；读心者胜率≤25% 仍反甩；小呆 R=18 且 roll=0.1 反甩、roll=0.7 认输（均消耗 RNG）。现有 `tests/run-core-tests.mjs` 的 TC-25/26/27（`tests/run-core-tests.mjs:797,829,851`）未覆盖这些负向分支。

---

### R-02【P2，建议同版修代码】破产重置未重置令牌，核心 maxChips 未同步 100

**证据：**
- `js/core.js:409-429`（`resetBankrupt`）重置了 `chips/phase/bet/deck/discard/playerHand/aiHand/revealAI/peekUsed/peekedByPlayer/stood*/transfers/*Delta/lastResult`，但**没有重置 `tokenPlayer`、`tokenAI`**（也没有更新 `maxChips`/`roundStartChips`）。
- 对比 `nextRound`（`js/core.js:384-407`）和 `startRound`（`js/core.js:336-380`）都重置了 `tokenPlayer=1/tokenAI=1`。
- 无头 Chrome 复现（将状态置为 `phase=roundOver, chips=5, tokenPlayer=0, tokenAI=0` → 点击“筹码不足 · 继续” → 破产弹窗 → 点击“重置为 100 继续”）：
  - 重置后：`phase=betting, chips=100, maxChips=110（保留）, tokenPlayer=0, tokenAI=0`；
  - DOM：`playerToken`/`aiToken` 文本均为 **`令牌×0`**，class 含 `token used`。
- `maxChips`：默认初始 100 时 UI `syncMaxChips`（`js/game.js:425-436`）会兜底 `max(...,100)` 并写入，所以正常 UI 不暴露；但直接调用核心 `resetBankrupt` 在低初始筹码测试下 `maxChips` 保持旧值（例如 10）。

**影响：** 下一局 `startRound` 会重置令牌，故不改变后续规则结果；但破产重置后的下注界面显示“令牌×0 / 已用”，与 GDD“双方转嫁令牌为 1 枚”以及重置后干净状态的预期不一致，属于可见状态/跨局重置遗漏。核心级 maxChips 不变量也不完整。

**建议修复：**
- `resetBankrupt` 补齐 `state.tokenPlayer = 1; state.tokenAI = 1; state.roundStartChips = state.chips; state.maxChips = Math.max(state.maxChips || 0, 100);`（与 `nextRound`/`startRound` 共用桌面清理函数，避免再次漏字段）。
- 增补单测：破产重置后 token 均为 1、`maxChips>=100`；无头断言重置后令牌文案恢复“令牌×1”。

---

### R-03【P2，边界，建议同版修代码】牌堆为空且弃牌堆非空时，读心者概率池错误为 0

**证据：**
- `js/core.js:563-574`（`unseenCards`）用“52 张 − 双方手牌 − 弃牌堆”计算未知牌池；`drawPool`/`safeRate`/`transferWinProbability` 均依赖它。
- 当 `state.deck.length === 0` 且 `state.discard.length > 0` 时，`drawCard`（`js/core.js:312-326`）会先把整个弃牌堆洗回牌堆再抽；因此读心者此时下一张牌应来自**弃牌堆组成**。但 `unseenCards` 把弃牌堆全部减掉，合法牌局中（手牌+弃牌=52）返回空数组：
  - 构造合法状态：双方 6 张手牌 + 弃牌堆 46 张、`deck=[]` → `unseenCards.length = 0`；`safeRate = 0`；而按弃牌堆 46 张真实计算安全率 = `14/46 = 30.43%`（AI 手牌 `h7,c8,d2` = 17；弃牌堆 46 张中使 ≤21 的牌 14 张）。
- `transferWinProbability` 同样返回 0（而非按弃牌堆计算），会导致 AI 爆牌时错误认输。

**影响：** 仅当牌堆被抽空（GDD §9.10 明确要求处理的边界，正常 52 张对局极少触发）时，读心者的加牌/转嫁/反甩概率判断退化为 0：落后时该加不加、该转嫁不转嫁。属于边界规则正确性遗漏。

**建议修复：** 概率池改用“下一张实际会来自的牌堆组成”：
```js
function drawPool(state) {
  if (state.deck.length > 0) return state.deck;          // 牌堆组成 = 未知先验（顺序不读）
  if (state.discard.length > 0) return state.discard;    // 即将重洗的弃牌堆组成
  return [];
}
```
（若保留“仅未知牌”语义，可在 `deck.length===0 && discard.length>0` 时返回 `state.discard`；非空牌堆时 `52 − 手牌 − 弃牌` 与当前牌堆组成等价。）并加一条“牌堆空 + 弃牌堆非空时 safeRate/transferWinProbability 按弃牌堆计算”的单元测试。

---

### R-04【P2，文档口径更新即可（但需改文档）】`docs/impl-spec.md` 与 `docs/rule-cases.md` 仍停留在旧裁决/旧 RNG/旧 API

**证据：**
- `docs/impl-spec.md:31`：“不把筹码下限截断为 0……允许暂时为负（例：…=-10）”；与最终裁定“筹码钳制 0”及 `js/core.js:857-860`（`baseDelta = -Math.min(bet, Math.max(0, chips))`）矛盾。
- `docs/impl-spec.md:41-47`：RNG 为 LCG（seed 状态、`1664525/1013904223`、seed=1→0.2365、seed=1200→0.7011），而 `js/core.js:66-76` 实际为 mulberry32 闭包 `state.rng`；因此 `docs/rule-cases.md` C16/C17 的 seed 期望值无法在现实现复现。
- `docs/impl-spec.md:336-340, 480-492, 509-518, 540-549, 710-712`：规定老K/读心者反甩按性格阈值、小呆 R≥19 才掷骰；与最终裁定（仅基本条件、小呆70%、老K/读心者100%）及修复后的代码不符。
- `docs/rule-cases.md` C28（“负筹码→最终 chips=-10”）与钳制 0 冲突；C11/C12/C15/C39 等旧记法/旧 RNG/旧 API 与现核心不一致。
- API/内部模型漂移：`impl-spec.md` 用字符串牌（`sA`）、`deck[0]` 牌堆顶、`player.cards/ai.cards`、9 个英文 phase（`playerBustChoice/aiBustChoice/forcedDraw/settle/bankrupt` 等）、返回新状态对象；`js/core.js` 实际用卡牌对象 `{suit,rank,id}`、`deck.pop()`（尾为顶）、`playerHand/aiHand`、phase（`betting/playerTurn/playerBust/aiTurn/aiBust/aiForcedBust/playerForcedBust/roundOver`）、返回 `{ok,...}` 并原地修改状态。

**影响：** 后续开发/测试若照 `impl-spec`/`rule-cases` 写代码或断言，会与现实现及最终裁决不一致；规则用例不能直接作为现核心的验收夹具。

**建议：** 以本次修复后的实现 + 最终裁定为准，同步更新 `docs/impl-spec.md`（§0.3 筹码 0 下限、§0.4 RNG、§3.5/§5.2–5.4 反甩、§9 裁决汇总）与 `docs/rule-cases.md`（C16/C17 seed、C28 期望、牌/API 记法、反甩负向用例）。这类属于文档更新，不需要为此改代码。

---

### R-05【P3，文档/UI 口径更新即可】规则弹窗“你输：−1×下注”未说明筹码 0 下限

**证据：**
- `js/game.js:976`：规则弹窗写“你输：−1×下注（对手胜只收本金，无额外赔付）”；`docs/GDD.md` §6 也写“玩家负：−1×下注”。
- `js/core.js:857-860` 实际先按 `-min(bet, max(0, chips))` 扣款（筹码永不为负），符合 Lead 裁定的“筹码钳制 0”。当玩家先付偷看/转嫁费后剩余筹码小于下注时，结算只扣到 0，而不是字面上的 `-bet`。

**影响：** 仅影响规则说明的精确性，不改变代码行为。

**建议：** 若保留钳制 0，则在规则弹窗/文档补一句“结算时筹码最多扣到 0”；否则若希望坚持 GDD 字面 −1×下注，需改代码（但当前裁定为钳制 0，故归为文档口径更新）。

---

### R-06【P3，可选】核心 `setPersonality` 未限制只能在 `betting` 阶段调用

**证据：**
- `js/core.js:307-310`：`setPersonality(state, personality)` 只判断性格是否存在，不检查 `state.phase`。
- UI 层 `js/game.js:597-600` 及 `renderOppSelect` 已限制 `phase==='betting' && !busy && !modal`，且对局中对手选择区域隐藏，所以**用户正常操作无法违规切换**。
- GDD §7“每局开始前玩家可选择对手（对局中不可切换）”在 UI 层满足；核心 API 作为公共导出却允许对局中改性格，测试/二次集成可能绕过。

**建议：** 给核心 `setPersonality` 加 `if (state.phase !== 'betting') return ...`（或明确注释该函数只应由 UI 在下注阶段调用）。非阻塞。

---

### R-07【P3，观察项】结算“双爆判平局”为不可达防御分支

**证据：**
- `js/core.js:846`：`else if (evP.bust && evA.bust) winner = 'tie'; // 理论上不可达，defensive`。
- 正常可达流程中：玩家爆牌只能进入 `playerBust/playerForcedBust` 后转嫁或认输（认输 `settle(state,'ai')` 强制 AI 胜）；AI 爆牌只能 `aiBust/aiForcedBust` 后转嫁或认输（认输 `settle(state,'player')` 强制玩家胜）；转嫁弃牌后发起方 ≤21，强制摸牌爆牌者必须再转嫁或认输，故摊牌时不会双方同时爆牌。
- 该分支只在直接调用 `settle` 且双方手牌均爆时触发，与 GDD“爆牌的一方输”（未定义双爆）不冲突但语义偏平局。

**建议：** 保持/改为断言或记录为明确规则即可，当前不影响用户流程。非阻塞。

---

### R-08【P3，可选 UI 文案/日志细节】

1. **结果面板重复措辞**：`js/game.js:797-817` 的 `resultHtml`，当 AI 以 21 点胜玩家时 `handTag(r.aiEval,false)` 返回“21点”，拼出“老K 以 21 点（21点）胜你的 20 点”（无头实测 `resultText` 原文）。建议对 `twentyOne` 括号标签改为“21点×1.5（不适用于 AI 胜）”或直接去掉重复标签；同理玩家胜 AI 爆时“你以 21 点（21点×1.5）结算”也略重复。
2. **玩家 21 点提示“锁定 3:2 赔付”**：`js/game.js:699` 写“可停牌锁定 3:2 赔付，或继续加牌”，但若 AI 同点则平局退注、并不“锁定赔付”；且如果已 5 张 21 点会先走五龙分支。建议改为“停牌后若获胜按 3:2 赔付”更准确。
3. **AI 暗牌未揭示时加牌日志隐藏牌名，但界面展示新摸牌为明牌**：`js/core.js:679` 在 `revealAI=false` 时日志只写“小呆 加牌。”；`js/game.js:573-640` 的 `renderHandInto` 只把 `hiddenIndex=2` 背面，AI 后续摸到的牌（索引 3+）是正面显示，`renderInfos` 也会把其计入“明牌”点数。规则不冲突（新摸牌可视作明牌），但日志隐藏牌名/点数与界面信息不完全一致，建议统一（要么日志也公开新牌，要么保持暗牌）。无头实测自然局中确实出现“小呆 加牌。”而界面亮出新牌。

---

## 4. 无头 Chrome 实测记录（抽样）

环境：Chrome headless new，CDP 脚本 `tests/ui/cdp.mjs`，页面 本地 `index.html` 的 `file://` 地址。

| 测试项 | 操作/观测 | 结果 |
|---|---|---|
| 初始化 | 等待 `.opp-btn` 3 个；读取顶栏/提示/令牌/对手 | 初始：筹码 100、下注 20、最高 100、对手老K（普通）、双方“令牌×1”；无控制台异常/日志错误 |
| 规则弹窗 | 点击 `#btnRules`；读取 `#rulesBody` 文本；截图 | 成功打开；包含牌点/牌型/转嫁/结算/三对手/操作全部章节；关键内容与 GDD 基本一致（反甩/筹码下限问题见 R-01/R-05） |
| 自然对局 | 选小呆、下注 10、开始；玩家 20 停牌；AI 加牌至 17 停牌 | 发牌阶段输入锁定；结果 `winner=player, baseDelta=+10, totalDelta=+10, chips=110`；结果面板“你赢了！你的 20 点胜小呆的 17 点 底注 +10 净 +10”；日志完整 |
| 偷看 | 构造玩家 18 / AI 17（暗牌 A）`playerTurn`；点击 `#btnPeek` | 扣至 95；`peekUsed=true, revealAI=true`；AI 点数由“明牌 17 +?”变为“18”；第三张背牌翻开；提示“已偷看/暗牌已揭示”；日志“你支付 5 筹码偷看暗牌：方块A。对手已察觉。”；按钮变“偷看 已用”并禁用；无错误 |
| 玩家爆牌转嫁 UI | 玩家 `sK,dQ,c5` 25、AI `h7,c8,d2` 17、下一张 `d4`；读取高亮并点击最优牌 | 合法 3 张均 `.legal`，`c5` 标记 `.best`；按钮“转嫁 付5”；点击后实际走 `transfer`→强制摸牌→结算：AI 21 胜，`baseDelta=-10, transferDelta=-5, totalDelta=-15, chips=85`；结果面板分解正确 |
| 老K 反甩 UI（错误行为） | 玩家 `sK,dQ,c5` 25 点击 `#btnTransfer`；AI `h6,d6,s10` 起手 22，强制摸 `s2` → 24，最优弃 6 后 R=18、玩家 20 | 实际日志：“老K 爆牌了（24 点）！”“老K 认输（弃牌后 18 点（需 ≥17 且 ≥ 你的 20 点），放弃反甩）。” 结果玩家胜 +10、退转嫁费后 net+5、chips=105；与规则“老K 必定反甩”冲突（R-01） |
| 小呆反甩 UI（RNG） | 玩家转嫁后 AI 手牌 `h10,c8,d7` 被迫摸 `s2` → 27，最优弃 c8 后 R=19；当前 `state.rng=Math.random` | 日志出现“小呆 认输（反甩？（小呆挠头忘了…））”，符合 70% 骰分支之一；但 R<19 时 core 直接认输不掷骰（R-01，见核心探针） |
| 破产重置 UI（R-02） | 置 `roundOver, chips=5, tokenPlayer=0, tokenAI=0`；点击“筹码不足 · 继续”→破产弹窗→点击重置 | 弹窗文本正确：“筹码不足 10…本局最高筹码：110｜已进行 1 局”；重置后 `phase=betting, chips=100, maxChips=110`，但 DOM 令牌仍为“令牌×0”且带 `used` class（R-02） |
| 页面异常 | 全程收集 `Runtime.exceptionThrown/console.error/Log.error` | 均为 0 |

---

## 5. 汇总与交付判断

### 问题统计
- 总计 **8 项**：P0 0 项；P1 1 项（R-01）；P2 3 项（R-02、R-03、R-04）；P3 4 项（R-05–R-08）。
- 按性质：
  - **必须改代码**：R-01（P1）；建议同版修 R-02、R-03（P2，均小改动）。
  - **文档口径更新即可**：R-04（impl-spec/rule-cases 旧裁决/旧 RNG/旧 API）、R-05（规则弹窗“−1×下注”与筹码 0 下限）。
  - **可选/非阻塞**：R-06、R-07、R-08。

### 必须修改项（代码）
1. **R-01**：`js/core.js:712-746` 反甩分支改为“仅基本转嫁条件；小呆 70% 掷骰；老K/读心者 100% 反甩”，并补负向单测；同步核对 `PERSONALITIES` 描述与 UI 规则文案（文案本身正确，修复后即一致）。
2. **R-02**（建议）：`js/core.js:409-429` `resetBankrupt` 重置 `tokenPlayer/tokenAI=1`、`roundStartChips=chips`、`maxChips=max(maxChips,100)`；或复用统一桌面重置函数。
3. **R-03**（建议）：`js/core.js:563-574` 概率池在 `deck.length===0 && discard.length>0` 时使用 `discard` 组成，修复读心者边界决策；补单测。

### 可作为后续迭代/文档更新的项
- R-04：更新 `docs/impl-spec.md`、`docs/rule-cases.md`（旧裁决、负筹码、LCG、旧 API 记法），使文档与最终实现一致；否则文档会误导后续开发/验收。
- R-05：规则弹窗/文档补充“结算最多扣到 0”。
- R-06/R-07/R-08：核心 API 守卫、双爆防御注释、UI 文案/日志细节优化。

### 最终结论
- **当前版本：不可作为规则定稿交付。** 阻塞项是 R-01：核心反甩规则与已裁定规则、UI 规则弹窗、角色说明与 README 均不一致，且可在正常对局中复现（无头 Chrome 已实测日志）。
- **修复 R-01（并建议同版修复 R-02/R-03）后：可以交付规则定稿。** 其余业务规则（下注/发牌/点值/五龙/21/赔率/转嫁基本条件/强制摸牌/偷看/费用/破产主流程/重洗/输入锁）经代码审读与 UI 抽样均一致；剩余差异属于文档口径或 P3 文案。
