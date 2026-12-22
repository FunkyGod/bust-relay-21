# 素材清单（纯像素 · 硬边 · 离线本地文件）

> 所有 PNG 必须用 **nearest-neighbor** 绘制/缩放：CSS `image-rendering: pixelated;`，Canvas `ctx.imageSmoothingEnabled = false;`，只在 **整数倍** 下缩放。
> 所有新生成素材均为 **硬边像素**：无抗锯齿、无半透明像素（alpha 只有 0 / 255）、无平滑渐变（明暗过渡全部用固定调色板 + 有序抖动色带）；禁止外发光模糊、柔和投影、滤镜。

- 路径均相对于项目根目录。
- 重新生成：`node tools/gen_assets.mjs`（零依赖 Node 纯 JS 像素画脚本；一次重写背景/logo/筹码/令牌/偷看/图标/特效/读心者头像）。卡牌配方见 `tools/gen_deck.mjs`，本脚本**不会**改动卡牌、`player-cat.png`、`dealer-fox.png`、`opp-easy.png`、`opp-medium.png`。
- 审查拼图：`tools/preview_sheet.png`（仅开发预览用，游戏不加载）。
- 主调色板（`tools/gen_assets.mjs` 内 `C`）：`#15122a` `#12071f` `#1a0b2e` `#22103c` `#2e1654` `#3a1c5c` `#5a2a8f` `#8a5fd6` `#341a5e` `#241147` `#7a3a12` `#4a2410` `#3fe0ff` `#12708a` `#9ff4ff` `#ff4d9d` `#9c235c` `#c23a78` `#ffb3d4` `#ffd447` `#a4781a` `#fff1a8` `#f4efe1` `#cfc6b0` `#ff4d6d` `#b0242e` `#5c1626` `#ff9d2e` `#c45a1e` `#2ee6a8` `#128a6a` `#2a2a4a` `#4a4a78` `#fff4c2` `#5a4a78` `#3a2a56` `#241040`。
  - 每个新素材文件只用到该表的子集（≤ 26 色），可用 `tools/gen_assets.mjs` 重新生成校验。
  - `player-cat.png` / `dealer-fox.png` / `opp-easy.png` / `opp-medium.png` 是既有 Pixelbolt 导出的小调色板精灵（各自 10–12 色，alpha 同样只有 0/255），未改动。

---

## 1. 卡牌（既有，未改动）

| 文件（相对 / 绝对） | 尺寸 | 帧网格 / padding | 帧顺序 / 用途 |
| --- | --- | --- | --- |
| `assets/cards/deck-h.png` | 252×104 | 7 列 × 2 行；单帧 32×48；padding 2；帧起点 `col=i%7, row=floor(i/7), x=2+col*36, y=2+row*52` | 红桃 13 帧：hA,h2,h3,h4,h5,h6,h7,h8,h9,h10,hJ,hQ,hK |
| `assets/cards/deck-d.png` | 252×104 | 同上 | 方块：dA…dK |
| `assets/cards/deck-s.png` | 252×104 | 同上 | 黑桃：sA…sK |
| `assets/cards/deck-c.png` | 252×104 | 同上 | 梅花：cA…cK |
| `assets/cards/*.atlas.json` | — | TexturePacker 风格 | 每个帧名（如 `hA`）→ `frames[名].frame = {x,y,w,h}`；前端也可直接按上面公式裁切 |
| `assets/cards/card-back.png` | 34×50 | 单帧，含 1px 透明边；前端按 `background-position:-1px -1px` 裁切为 32×48 显示 | 牌背 |

## 2. 角色头像（透明 PNG，单帧）

绘制规格统一为 **46×50** 画布（`dealer-fox.png` 为 46×48），主体四周留 1–2px 透明边，风格：近身半身像 + 2px 深色墨线描边（`#15122a`）+ 有限色块明暗 + 像素高光。

| 文件（相对 / 绝对） | 尺寸 | 说明 / 用途 | 来源 |
| --- | --- | --- | --- |
| `assets/sprites/player-cat.png` | 46×50 | 玩家头像：青绿卫衣猫、霓虹目镜、红围巾；玩家区/选人 | 既有（未改动） |
| `assets/sprites/dealer-fox.png` / `.../assets/sprites/dealer-fox.png` | 46×48 | 狐面荷官备用原图（备用/装饰） | 既有（未改动） |
| `assets/sprites/opp-easy.png` | 46×50 | **小呆（简单）**：呆萌小熊/柴犬、绿帽绿马甲、睡眼、挠头感 | 既有（Pixelbolt） |
| `assets/sprites/opp-medium.png` | 46×50 | **老K（普通）**：墨镜黑猫庄家、紫金马甲/礼服、红领结 | 既有（Pixelbolt） |
| `assets/sprites/opp-hard.png` | 46×50 | **读心者（困难）**：紫袍兜帽占卜师、金耳狐面、霓虹青眼、品红面纹、胸前菱形护符（青宝石）——独立新设计，不再是 `dealer-fox.png` 的复制 | 本轮 JS 生成 |

## 3. 筹码与令牌

| 文件（相对 / 绝对） | 尺寸 | 帧网格（列×行 / 单帧 / padding） | 帧顺序与用途 |
| --- | --- | --- | --- |
| `assets/sprites/chips.png` | 96×24 | **4 列 × 1 行**；单帧 24×24；padding 0（帧 x = 0, 24, 48, 72） | 帧 0 = **10** 筹码（青蓝 `#3fe0ff`）；帧 1 = **20** 筹码（品红 `#ff4d9d`）；帧 2 = **50** 筹码（金 `#ffd447`）；帧 3 = 底池筹码堆图标（青/品红/金三枚叠放 + 星点）。下注按钮、底池、筹码飞入动画用 |
| `assets/sprites/token.png` | 20×20 | 单帧 | **转嫁令牌**：金环徽章 + 深红底 + 硬边火焰（红→橙→金→亮心）。每方每局 1 枚；亮色=可用，前端自加 `.used` 压暗/灰化 |

## 4. 背景与标题 logo

| 文件（相对 / 绝对） | 尺寸 | 说明 / 用途 |
| --- | --- | --- |
| `assets/bg/table.png` | 640×360（16:9，不透明 RGB 全像素） | **牌桌场景**（直接按 640×360 逻辑分辨率绘制，1:1 使用；如需 320×180 可整数 2× 最近邻缩到 640×360）。深紫砖墙房间 + 两侧青/品红霓虹灯管 + 吊灯（抖动光锥）+ 花色霓虹（红桃/黑桃/方块/梅花）+ 中央品红霓虹「21 / BUST RELAY」灯牌 + 金木边弧形牌桌 + 紫色绒面（下部抖动压暗、青色虚线弧、两侧花色水印）。**中央绒面（约 x 170–470、y 250–340）保持干净留空**用于放牌/底池/提示。CRT 扫描线建议由前端叠加层绘制（不烘焙进背景，避免遮挡可读性）。 |
| `assets/bg/logo.png` | 240×64（透明底） | **英文像素标题** `BUST RELAY 21`：第一行金色 `BUST RELAY`（scale 3，奶白高光/橙暗底/深墨描边/硬投影），第二行青色 `21`（scale 4，奶白高光/青暗底/品红硬投影），左侧炸弹（金引线火花）、右侧火焰（红橙金亮心），点缀 4 颗像素星。内容包围盒 x=31..211, y=4..62，居中；中文标题由前端 DOM 渲染。

## 5. 特效帧动画（sprite sheet，透明底）

全部为**横向 1 行排列、无 padding**：帧 `i` 的裁切矩形 = `(i * 单帧宽, 0, 单帧宽, 单帧高)`。

| 文件（相对 / 绝对） | 尺寸 | 帧网格（列×行 / 单帧 / padding） | 帧顺序 / 播放建议 / 用途 |
| --- | --- | --- | --- |
| `assets/fx/transfer.png` | 256×32 | **8 列 × 1 行**；单帧 32×32；padding 0 | 帧 0→7 循环：**热土豆/火球**向右飞行（尾焰摆动、火球呼吸、火星绕行）。朝右（尾在左）；向左飞时用 `scaleX(-1)` 镜像。建议 60–80ms/帧循环。转嫁/反甩飞行用 |
| `assets/fx/bust.png` | 640×64 | **10 列 × 1 行**；单帧 64×64；padding 0 | 帧 0→9 单次播放：帧 0 亮核四向星芒 → 1–4 火球+放射光针+扩张冲击波环 → 5–7 空心环→分段断环+烟团+碎片 → 8–9 烟团缩小+余烬。建议 55–65ms/帧，播完停在末帧或隐藏。爆牌爆炸/红闪用（可叠加全屏红色 1px 抖动闪层） |
| `assets/fx/win.png` | 512×64 | **8 列 × 1 行**；单帧 64×64；padding 0 | 帧 0→7 单次播放：中心金色十字星芒脉动 + 放射光线 + 24 片彩带（金/青/品红/奶白/青绿/红）+ 小金币 + 四角小星。建议 60–80ms/帧。胜利结算/横幅用 |
| `assets/fx/peek.png` | 24×24 | 单帧（1×1） | 偷看图标：深墨眼廓 + 奶白眼白 + 青色虹膜/亮瞳 + 高光 + 青/品红/金三颗像素星闪光。偷看按钮/提示条/揭示暗牌时用 |

## 6. 动作图标（一行 5 枚）

| 文件（相对 / 绝对） | 尺寸 | 帧网格（列×行 / 单帧 / padding） | 帧顺序与用途 |
| --- | --- | --- | --- |
| `assets/ui/icons.png` | 80×16 | **5 列 × 1 行**；单帧 16×16；padding 0（帧 x = 0, 16, 32, 48, 64） | 帧 0 = **加牌 Hit**（奶白底牌红方块 + 金色加号）；帧 1 = **停牌 Stand**（红色八角牌 + 奶白横杠）；帧 2 = **偷看 Peek**（眼睛）；帧 3 = **转嫁 Transfer**（火焰尾 + 金色右箭头）；帧 4 = **认输 Concede**（白旗 + 红叉）。按钮 `<i>` 图标用 |

---

## 7. 绘制 / 接入注意事项

1. **nearest-neighbor**：`image-rendering: pixelated;`（必要时 `-moz-crisp-edges` / `crisp-edges`），Canvas 同时设 `ctx.imageSmoothingEnabled = false`；所有素材只按整数倍缩放（640×360 舞台整体做整数倍或 CSS 缩放，不要对单张素材做小数缩放）。
2. **禁止**：`filter: blur()/drop-shadow()`、`box-shadow` 模糊光晕、半透明叠加产生的新颜色、CSS 渐变叠加在像素素材上、把透明 PNG 用 `bilinear` 缩放。
3. **透明规则**：除 `table.png`（全不透明背景）与卡牌/头像/图标/特效（透明底）外，所有像素 alpha 仅 0 或 255；直接叠在深紫底（`#12071f` / `#1a0b2e`）上即可。
4. **阴影/高光**：需要额外光影时，用 1–2px 硬边偏移或已有素材的抖动图案；不要给素材加模糊投影。
5. **特效帧驱动**：`steps()` 或 `setInterval`/`requestAnimationFrame` 按固定帧时长切帧，不要做连续缓动缩放；`transfer.png` 循环，`bust.png` / `win.png` 单次。
6. **帧坐标**：`chips.png`、`icons.png`、`transfer.png`、`bust.png`、`win.png` 均为单行横向排列、无 padding：`sx = frame * frameW`。卡牌见第 1 节公式/atlas。
7. **不改动文件**：`assets/cards/*`、`assets/sprites/player-cat.png`、`assets/sprites/dealer-fox.png`、`assets/sprites/opp-easy.png`、`assets/sprites/opp-medium.png` 为既有素材（卡牌与玩家/狐狸图已由 Pixelbolt 导出）。重跑 `tools/gen_assets.mjs` 只会覆盖第 2 节 `opp-hard.png` 及第 3–6 节文件。
8. **自检结果**（生成后脚本校验）：新生成 10 个 PNG 全部仅含主调色板内颜色、无半透明像素、无越界裁剪；各 sprite sheet 每帧非空且四周留有像素边距；`table.png` 640×360 不透明；`logo.png` 240×64 透明底且内容居中。
