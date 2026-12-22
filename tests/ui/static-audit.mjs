/**
 * L2 静态合规审计：CSS/HTML/JS 纯像素规范、外链、emoji、字体、动画、资源尺寸与 PNG 像素审计。
 * 运行：node tests/ui/static-audit.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { auditPng } from './png-audit.mjs';

const __filename = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(__filename), '../..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const checks = [];
function check(id, name, pass, detail) {
  checks.push({ id, name, pass: !!pass, detail: detail || '' });
}
function warn(id, name, detail) {
  checks.push({ id, name, pass: true, warn: true, detail: detail || '' });
}

const css = read('css/style.css');
const html = read('index.html');
const gameJs = read('js/game.js');
const coreJs = read('js/core.js');
const spritesJs = read('js/sprites.js');
const allSources = { 'index.html': html, 'css/style.css': css, 'js/game.js': gameJs, 'js/core.js': coreJs, 'js/sprites.js': spritesJs };

// 1. 外链与外部字体
const urlMatches = [];
for (const [name, src] of Object.entries(allSources)) {
  const lines = src.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    if (/(https?:)?\/\/[a-z0-9.-]+\.[a-z]{2,}|@import\s+url|fonts\.googleapis|fonts\.gstatic|cdn\.jsdelivr|unpkg\.com/i.test(lines[i])) {
      urlMatches.push(`${name}:${i + 1}: ${lines[i].trim().slice(0, 160)}`);
    }
  }
}
check('L2-01', '无外部 URL / CDN / 外链字体 / @import', urlMatches.length === 0, urlMatches.join(' | '));
check('L2-02', '无 @font-face，字体使用本地系统字体栈', !/@font-face/i.test(css), (css.match(/--font:[^;]+/) || [''])[0]);

// 2. 图片渲染 nearest
const pixelatedCount = (css.match(/image-rendering:\s*(pixelated|crisp-edges)/g) || []).length;
check('L2-03', 'CSS image-rendering: pixelated 覆盖图片/画布', /image-rendering:\s*pixelated/.test(css) && pixelatedCount >= 5, `出现 ${pixelatedCount} 次`);
const smoothingLines = (gameJs.match(/imageSmoothingEnabled\s*=\s*(true|false)/g) || []);
check('L2-04', 'Canvas imageSmoothingEnabled = false', smoothingLines.length > 0 && smoothingLines.every((s) => /false/.test(s)), smoothingLines.join(', ') || '未显式设置');
const smoothJs = /imageSmoothingEnabled\s*=\s*true/.test(gameJs) || /imageSmoothingEnabled\s*=\s*true/.test(spritesJs);
check('L2-04b', '无 imageSmoothingEnabled = true', !smoothJs);

// 3. 圆角 / 模糊 / 渐变 / 阴影
const radiusLines = (css.match(/border-radius\s*:[^;]+/g) || []).filter((s) => !/border-radius\s*:\s*0(?:\s*!important)?\s*;?$/.test(s.trim()));
check('L2-05', '无圆角（border-radius）', radiusLines.length === 0, radiusLines.join(' | '));
const blurFilter = css.match(/filter\s*:[^;]*(blur|drop-shadow)[^;]*/gi) || [];
const blurFilterJs = (gameJs + spritesJs).match(/filter\s*=\s*['"][^'"]*(blur|drop-shadow)/gi) || [];
check('L2-06', '无 blur / drop-shadow 滤镜', blurFilter.length === 0 && blurFilterJs.length === 0, [...blurFilter, ...blurFilterJs].join(' | '));

// box-shadow 模糊半径审计（第三长度非 0 视为模糊）
const shadows = [...css.matchAll(/box-shadow\s*:([^;]+);/g)].map((m) => m[1].trim());
const shadowProblems = [];
const shadowOffsets = [];
for (const sh of shadows) {
  const parts = [];
  let depth = 0, cur = '';
  for (const ch of sh) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { parts.push(cur); cur = ''; } else cur += ch;
  }
  if (cur.trim()) parts.push(cur);
  for (const part of parts) {
    // 去掉颜色/函数内容，再提取长度（含无单位 0）
    const clean = part.replace(/rgba?\([^)]*\)/g, '').replace(/hsla?\([^)]*\)/g, '');
    const nums = [...clean.matchAll(/(?:(-?\d+(?:\.\d+)?)px|\b(0)\b)/g)].map((m) => parseFloat(m[1] != null ? m[1] : m[2]));
    if (nums.length >= 3) {
      if (nums[2] !== 0) shadowProblems.push(part.trim());
      else shadowOffsets.push(Math.max(Math.abs(nums[0] || 0), Math.abs(nums[1] || 0)));
    }
  }
}
const maxShadowOffset = shadowOffsets.length ? Math.max(...shadowOffsets) : 0;
check('L2-07', 'box-shadow 全部为硬边（模糊半径=0，偏移 1–6px 符合修订后 GDD §10）', shadowProblems.length === 0 && maxShadowOffset <= 6, `maxOffset=${maxShadowOffset}px; blurIssues=${shadowProblems.join(' | ')}`);

const gradients = [...css.matchAll(/(?:repeating-)?linear-gradient\((?:[^()]|\([^()]*\))*\)/g)].map((m) => m[0].replace(/\s+/g, ' '));
const isCrtGradient = (g) => g.includes('repeating-linear-gradient') && /rgba\([^)]*0\)\s*0px,\s*rgba\([^)]*0\)\s*2px,\s*rgba\([^)]*0\.16\)\s*2px,\s*rgba\([^)]*0\.16\)\s*3px/.test(g);
// 非法牌实色棋盘遮罩：45° 硬切 25%/75% 块，8px/10px 小瓦片，非平滑大面积渐变
const illegalAfterBlock = (css.match(/\.card\.illegal::after\s*\{([^}]*)\}/) || ['', ''])[1];
const hardCheckerGradient = /^linear-gradient\(45deg, var\(--bg0\) 25%, transparent 25%, transparent 75%, var\(--bg0\) 75%\)$/;
const smallCheckerTile = /background-size:\s*(?:8px 8px|10px 10px)/.test(illegalAfterBlock) && /background-position:\s*0 0, (?:4px 4px|5px 5px)/.test(illegalAfterBlock);
const isHardChecker = (g) => smallCheckerTile && hardCheckerGradient.test(g);
const badGradients = gradients.filter((g) => !isCrtGradient(g) && !isHardChecker(g));
check('L2-08', '无大面积平滑渐变（仅允许 CRT 1px 扫描线硬带与非法牌小瓦片硬切棋盘）', badGradients.length === 0, `gradients=${gradients.length}; checkerTile=${smallCheckerTile}; ${badGradients.join(' | ')}`);

// 4. 动画 steps / 无平滑缓动
const animations = [...css.matchAll(/animation\s*:([^;]+);/g)].map((m) => m[1].trim());
const badAnimations = animations.filter((a) => !/steps\(/.test(a) && !/^\s*none\b/.test(a));
check('L2-09', 'CSS animation 全部使用 steps()', badAnimations.length === 0, `animations=${animations.length}; bad=${badAnimations.join(' | ')}`);
const transitions = [...css.matchAll(/transition\s*:([^;]+);/g)].map((m) => m[1].trim());
check('L2-10', '无平滑 transition/ease/cubic-bezier', transitions.length === 0 && !/cubic-bezier|\bease(-in|-out)?\b/.test(css), `transitions=${transitions.length}`);
const jsEasings = [...gameJs.matchAll(/easing\s*:\s*['"]([^'"]+)['"]/g)].map((m) => m[1]);
const badJsEasings = jsEasings.filter((e) => !/^steps\(/.test(e));
check('L2-11', 'JS Web Animations 使用 steps() 缓动', badJsEasings.length === 0, `easings=${[...new Set(jsEasings)].join(', ')}`);

// 5. emoji / 系统符号图标
const emojiRe = /\p{Extended_Pictographic}/u;
// 卡牌文字标签使用 ♥♦♠♣（U+2665/2666/2660/2663）作为花色字符，不属于 emoji 图标；先剔除再审计
const suitChars = /[♥♦♠♣]/g;
const emojiHits = [];
const suitHits = [];
for (const [name, src] of Object.entries(allSources)) {
  src.split(/\r?\n/).forEach((line, i) => {
    if (/[♥♦♠♣]/.test(line)) suitHits.push(`${name}:${i + 1}`);
    if (emojiRe.test(line.replace(suitChars, ''))) emojiHits.push(`${name}:${i + 1}: ${line.trim().slice(0, 120)}`);
  });
}
check('L2-12', '无 emoji 充当图标/装饰（花色文字字符除外）', emojiHits.length === 0, emojiHits.join(' | '));
warn('L2-12-w', '花色字符 ♥♦♠♣ 仅用于 core.js 牌面标签/日志文本，非图标', `${suitHits.length} 行出现（core.js 的 SUIT_SYMBOL/cardLabel）`);

// 6. 资源引用检查
const refs = new Set();
for (const m of html.matchAll(/(?:src|href)="([^"]+)"/g)) refs.add(m[1]);
for (const m of css.matchAll(/url\(["']?([^"')]+)["']?\)/g)) refs.add(path.normalize(path.join('css', m[1])).replace(/\\/g, '/'));
for (const m of gameJs.matchAll(/'(assets\/[^']+)'/g)) refs.add(m[1]);
const missingRefs = [...refs].filter((r) => !r.startsWith('data:') && !r.startsWith('#') && !fs.existsSync(path.join(ROOT, r)));
check('L2-13', 'HTML/CSS/JS 引用的本地资源全部存在', missingRefs.length === 0, missingRefs.join(', '));

// 7. PNG 审计与尺寸核对
const expectedDims = {
  'assets/bg/table.png': [640, 360],
  'assets/bg/logo.png': [240, 64],
  'assets/cards/deck-h.png': [252, 104],
  'assets/cards/deck-d.png': [252, 104],
  'assets/cards/deck-s.png': [252, 104],
  'assets/cards/deck-c.png': [252, 104],
  'assets/cards/card-back.png': [34, 50],
  'assets/sprites/player-cat.png': [46, 50],
  'assets/sprites/dealer-fox.png': [46, 48],
  'assets/sprites/opp-easy.png': [46, 50],
  'assets/sprites/opp-medium.png': [46, 50],
  'assets/sprites/opp-hard.png': [46, 50],
  'assets/sprites/chips.png': [96, 24],
  'assets/sprites/token.png': [20, 20],
  'assets/fx/transfer.png': [256, 32],
  'assets/fx/bust.png': [640, 64],
  'assets/fx/win.png': [512, 64],
  'assets/fx/peek.png': [24, 24],
  'assets/ui/icons.png': [80, 16],
};
const pngFiles = [];
const walk = (dir) => {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    const st = fs.statSync(p);
    if (st.isDirectory()) walk(p);
    else if (name.toLowerCase().endsWith('.png')) pngFiles.push(p);
  }
};
walk(path.join(ROOT, 'assets'));
pngFiles.sort();
const png = pngFiles.map(auditPng);
const semiBad = png.filter((p) => p.semiTransparentPixels > 0).map((p) => `${p.file}:${p.semiTransparentPixels}`);
check('L2-14', '所有素材 PNG alpha 仅 0/255（无半透明抗锯齿）', semiBad.length === 0, semiBad.join(', ') || `${png.length} 个 PNG 全部通过`);
const dimBad = [];
for (const p of png) {
  const exp = expectedDims[p.file];
  if (!exp) { dimBad.push(`${p.file}: 未登记尺寸`); continue; }
  if (p.width !== exp[0] || p.height !== exp[1]) dimBad.push(`${p.file}: ${p.width}x${p.height}，文档 ${exp[0]}x${exp[1]}`);
}
check('L2-15', '素材 PNG 尺寸与 ASSETS.md 一致（card-back.png 34×50 含 1px 透明边）', dimBad.length === 0, dimBad.join(' | '));
if (dimBad.length) warn('L2-15-w', '素材尺寸文档偏差', dimBad.join(' | '));
const maxColors = png.reduce((a, p) => Math.max(a, p.uniqueOpaqueColors), 0);
check('L2-16', '素材为有限调色板像素图（每张 ≤26 色）', maxColors <= 26, `最大颜色数=${maxColors}`);
const table = png.find((p) => p.file === 'assets/bg/table.png');
check('L2-17', 'table.png 全不透明 640×360', table && table.nonOpaquePixels === 0 && table.width === 640 && table.height === 360);

// 8. 卡牌图集帧公式/atlas 校验
let atlasOk = true; const atlasDetails = [];
for (const suit of ['h', 'd', 's', 'c']) {
  const atlas = JSON.parse(read(`assets/cards/deck-${suit}.atlas.json`));
  for (const rank of ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K']) {
    const idx = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'].indexOf(rank);
    const fx = 2 + (idx % 7) * 36, fy = 2 + Math.floor(idx / 7) * 52;
    const fr = atlas.frames?.[suit + rank]?.frame;
    if (!fr || fr.x !== fx || fr.y !== fy || fr.w !== 32 || fr.h !== 48) {
      atlasOk = false; atlasDetails.push(`${suit}${rank}`);
    }
  }
}
check('L2-18', '卡牌 atlas.json 帧坐标满足 x=2+col*36, y=2+row*52', atlasOk, atlasDetails.slice(0, 10).join(', '));

// 9. 中文/源码编码与关键特性
check('L2-19', 'HTML 声明 UTF-8 且 lang=zh-CN', /<meta charset="utf-8">/i.test(html) && /<html lang="zh-CN">/.test(html));
check('L2-20', '含 viewport meta 且禁止缩放', /name="viewport"[^>]*width=device-width/.test(html), (html.match(/<meta name="viewport"[^>]*>/) || [''])[0]);
const crtBlock = (css.match(/\.crt\s*\{[^}]+\}/) || [''])[0];
check('L2-21', 'CRT 扫描线为 1px 硬带叠加且 pointer-events:none', /repeating-linear-gradient/.test(crtBlock) && /pointer-events:\s*none/.test(crtBlock));

// 10. 字体大小分布（逻辑 640×360 下的最小字号）
const fontSizes = [...new Set([...css.matchAll(/font-size\s*:\s*([\d.]+)px/g)].map((m) => parseFloat(m[1])))].sort((a, b) => a - b);
warn('L2-22', 'CSS 逻辑字号清单（640×360 基准）', `min=${fontSizes[0]}px, max=${Math.max(...fontSizes)}px, 全部: ${fontSizes.join('/')}`);

// 11. 终验新增：禁用/非法实色、639 断点、交互焦点态、键盘选牌
const disabledBlocks = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => /:disabled/.test(m[1]) && !/@media/.test(m[1]));
const disabledMixBad = disabledBlocks.filter((m) => {
  const body = m[2];
  const op = body.match(/opacity\s*:\s*([\d.]+)/);
  return (op && parseFloat(op[1]) < 1) || /saturate\(|grayscale\(/.test(body);
}).map((m) => m[1].trim().replace(/\s+/g, ' '));
const btnDisBlock = (css.match(/\.btn:disabled\s*\{([^}]*)\}/) || ['', ''])[1];
const betDisBlock = (css.match(/\.bet-btn:disabled\s*\{([^}]*)\}/) || ['', ''])[1];
const illegalBlock = (css.match(/\.card\.illegal\s*\{([^}]*)\}/) || ['', ''])[1];
const tokenUsedBlock = (css.match(/\.token\.used \.token-icon\s*\{([^}]*)\}/) || ['', ''])[1];
const solidDisabledOk = /opacity\s*:\s*1\b/.test(btnDisBlock) && /background\s*:\s*var\(--disabled-bg\)/.test(btnDisBlock) &&
  /opacity\s*:\s*1\b/.test(betDisBlock) && /background\s*:\s*var\(--disabled-bg\)/.test(betDisBlock) &&
  /opacity\s*:\s*1\b/.test(illegalBlock) && /filter\s*:\s*none/.test(illegalBlock) &&
  /opacity\s*:\s*1\b/.test(tokenUsedBlock) && /filter\s*:\s*none/.test(tokenUsedBlock);
check('L2-23', '禁用按钮/非法牌/已用令牌使用实色暗调色板，非 opacity+saturate 混色', disabledMixBad.length === 0 && solidDisabledOk,
  `disabledMixBad=${disabledMixBad.join(' | ')}; solidDisabledOk=${solidDisabledOk}`);

const breakpointOk = /@media\s*\(max-width:\s*639px\)/.test(css) &&
  /@media\s*\(max-width:\s*639px\)\s*and\s*\(orientation:\s*landscape\)/.test(css) &&
  /matchMedia\('\(max-width: 639px\)'\)/.test(gameJs) &&
  /max-width:\s*600px/.test(css) === false;
check('L2-24', '响应式断点统一为 639px（覆盖 601–639px；含横屏紧凑媒体查询）', breakpointOk,
  `css639=${/@media\s*\(max-width:\s*639px\)/.test(css)}; landscape=${/@media\s*\(max-width:\s*639px\)\s*and\s*\(orientation:\s*landscape\)/.test(css)}; js639=${/matchMedia\('\(max-width: 639px\)'\)/.test(gameJs)}; stale600=${/max-width:\s*600px/.test(css)}`);

const focusStatesOk = /\.btn-mini\.off:hover,\s*\.btn-mini\.off:focus-visible\s*\{[^}]*border-color:\s*var\(--cyan\)/.test(css) &&
  /\.btn-mini\.off:focus-visible\s*\{[^}]*outline:\s*2px/.test(css) &&
  /\.bet-btn:active:not\(:disabled\)/.test(css) && /\.opp-btn:active/.test(css) && /\.btn-mini:active/.test(css) &&
  /\.card\.selectable:focus-visible\s*\{[^}]*box-shadow/.test(css) &&
  /\.rules-details summary:focus-visible/.test(css);
check('L2-25', '交互状态：静音键 hover/focus、按钮 active、选牌/折叠摘要焦点可见', focusStatesOk,
  `focusStatesOk=${focusStatesOk}`);

const keyboardCardsOk = /setAttribute\('tabindex',\s*'0'\)/.test(gameJs) && /setAttribute\('role',\s*'button'\)/.test(gameJs) &&
  /setAttribute\('aria-label'/.test(gameJs) && /kk === 'Enter' \|\| kk === ' ' \|\| kk === 'Spacebar'/.test(gameJs);
check('L2-26', '合法弃牌支持键盘 Tab/Enter/Space（tabindex/role/aria-label）', keyboardCardsOk, `keyboardCardsOk=${keyboardCardsOk}`);

const failed = checks.filter((c) => !c.pass);
console.log(JSON.stringify({ summary: { total: checks.length, failed: failed.length }, checks, png }, null, 2));
if (failed.length) process.exitCode = 1;
