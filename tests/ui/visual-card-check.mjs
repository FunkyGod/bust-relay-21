/** 截图采样验证卡牌帧裁切（桌面 1280×720 与移动 320×568 / 375×667） */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchChrome, sleep } from './cdp.mjs';
import { decodePNG } from './png-audit.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const cdp = await launchChrome();

const configs = [
  { name: 'desktop-1280x720', w: 1280, h: 720, mobile: false, scale: 2, frame: { x: 74, y: 54, w: 32, h: 48 }, expBgSize: null, expPos: '-74px -54px', cardW: 32, cardH: 48 },
  { name: 'mobile-320x568', w: 320, h: 568, mobile: true, scale: 2, frame: { x: 74, y: 54, w: 32, h: 48 }, expBgSize: '504px 208px', expPos: '-148px -108px', cardW: 64, cardH: 96 },
  { name: 'mobile-375x667', w: 375, h: 667, mobile: true, scale: 2, frame: { x: 74, y: 54, w: 32, h: 48 }, expBgSize: '504px 208px', expPos: '-148px -108px', cardW: 64, cardH: 96 },
  { name: 'mobile-568x320', w: 568, h: 320, mobile: true, scale: 2, frame: { x: 74, y: 54, w: 32, h: 48 }, expBgSize: '504px 208px', expPos: '-148px -108px', cardW: 64, cardH: 96 },
];

const atlas = decodePNG(fs.readFileSync(path.join(ROOT, 'assets/cards/deck-h.png')));
const results = [];

for (const cfg of configs) {
  await cdp.setViewport(cfg.w, cfg.h, { mobile: cfg.mobile });
  await cdp.navigate(new URL('../../../index.html', import.meta.url).href);
  await cdp.waitFor('window.__BD21 && document.querySelectorAll(".opp-btn").length===3 && __BD21.getState().log.length>=1', { timeout: 15000 });
  await cdp.evaluate(`(() => { document.querySelector('.bet-btn[data-bet="10"]').click(); document.getElementById('btnStart').click(); })()`);
  await cdp.waitFor('!__BD21.getUi().busy && __BD21.getState().playerHand.length===3', { timeout: 15000 });
  await cdp.evaluate(`(() => {
    const s = __BD21.getState(), u = __BD21.getUi();
    const card = (id) => GameCore.createDeck().find((c) => c.id === id);
    s.playerHand = ['h10', 'd5', 'c3'].map(card);
    s.aiHand = ['s10', 'h5', 'dA'].map(card);
    const top = ['c2'].map(card);
    const ids = new Set([...s.playerHand, ...s.aiHand, ...top].map((c) => c.id));
    s.deck = GameCore.createDeck().filter((c) => !ids.has(c.id)).concat(top.reverse());
    s.phase = 'playerTurn'; s.bet = 10; s.chips = 200; s.roundStartChips = 200;
    s.tokenPlayer = 1; s.tokenAI = 1; s.peekUsed = false; s.revealAI = false;
    u.busy = false; u.reveal = null; u.newCardIds = []; u.flipCardId = null; u.modal = null;
    document.getElementById('crt').style.display = 'none';
    __BD21.renderAll();
    if (matchMedia('(max-width: 639px)').matches) document.getElementById('playerZone').scrollIntoView({ block: 'center' });
  })()`);
  await sleep(180);
  const info = await cdp.evaluate(`(() => {
    const el = document.querySelector('#playerHand .card[data-card="h10"]');
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    const back = document.querySelector('#aiHand .card.back');
    const bcs = back ? getComputedStyle(back) : null;
    const br = back ? back.getBoundingClientRect() : null;
    return { x: r.x, y: r.y, w: r.width, h: r.height, bgSize: el.style.backgroundSize || cs.backgroundSize, pos: el.style.backgroundPosition || cs.backgroundPosition, ir: cs.imageRendering,
      back: back ? { w: br.width, h: br.height, bgSize: bcs.backgroundSize, pos: bcs.backgroundPosition, ir: bcs.imageRendering } : null,
      mobile: matchMedia('(max-width: 600px)').matches };
  })()`);
  const shotPath = path.join(ROOT, `tests/ui/screenshots/card-sample-${cfg.name}.png`);
  await cdp.screenshot(shotPath);
  const shot = decodePNG(fs.readFileSync(shotPath));
  const fx = cfg.frame.x, fy = cfg.frame.y;
  let total = 0, match = 0, mismatches = 0;
  for (let sy = 0; sy < 48; sy++) {
    for (let sx = 0; sx < 32; sx++) {
      const src = atlas.pixels[(fy + sy) * atlas.width + (fx + sx)];
      if (src[3] !== 255) continue;
      total++;
      let ok = true;
      for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
        const px = Math.round(info.x) + sx * 2 + dx;
        const py = Math.round(info.y) + sy * 2 + dy;
        if (px < 0 || py < 0 || px >= shot.width || py >= shot.height) { ok = false; continue; }
        const dst = shot.pixels[(py * shot.width + px)];
        if (!dst || dst[0] !== src[0] || dst[1] !== src[1] || dst[2] !== src[2]) ok = false;
      }
      if (ok) match++; else mismatches++;
    }
  }
  const expectedElW = cfg.mobile ? 64 : 32 * 2;
  const expectedElH = cfg.mobile ? 96 : 48 * 2;
  const entry = {
    name: cfg.name,
    mobile: info.mobile,
    rect: { x: +info.x.toFixed(1), y: +info.y.toFixed(1), w: info.w, h: info.h },
    expectedRect: { w: expectedElW, h: expectedElH },
    bgSize: info.bgSize,
    pos: info.pos,
    ir: info.ir,
    back: info.back,
    frame: { x: fx, y: fy, w: 32, h: 48 },
    opaquePixels: total,
    matched: match,
    mismatches,
    matchRate: +(match / total).toFixed(4),
    pass: info.w === expectedElW && info.h === expectedElH &&
      (cfg.mobile ? info.bgSize === cfg.expBgSize && info.pos === cfg.expPos : info.pos === cfg.expPos) &&
      info.ir.includes('pixelated') && (!cfg.mobile || (info.back && info.back.w === 64 && info.back.h === 96 && info.back.bgSize === '68px 100px' && info.back.pos === '-2px -2px')) &&
      mismatches === 0 && total === 1536,
  };
  results.push(entry);
  console.log(JSON.stringify(entry));
}
fs.writeFileSync(path.join(ROOT, 'tests/ui/card-visual-check.json'), JSON.stringify({ results }, null, 2));
await cdp.close();
if (results.some((r) => !r.pass)) process.exit(1);
