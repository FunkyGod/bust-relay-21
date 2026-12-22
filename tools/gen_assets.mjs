// 《21点：爆点转嫁》纯像素美术生成器（零依赖 Node 脚本）
// 运行： node tools/gen_assets.mjs
// 约束：固定调色板；所有像素 alpha 只有 0 或 255；无抗锯齿/无平滑渐变（用抖动分级）；
//       nearest-neighbor 绘制。输出到 assets/。
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = (p) => path.join(root, p);
for (const d of ['assets/bg', 'assets/sprites', 'assets/fx', 'assets/ui']) fs.mkdirSync(out(d), { recursive: true });

/* ================= PNG encoder ================= */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td), 0);
  return Buffer.concat([len, td, crc]);
}
function encodePNG(w, h, rgba) {
  const stride = w * 4;
  const raw = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (stride + 1)] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

/* ================= 固定调色板 ================= */
const C = {
  K: '#15122a',      // 统一描边墨色
  BG0: '#12071f',    // 最暗夜色
  BG1: '#1a0b2e',    // 深紫夜色底
  BG2: '#22103c',    // 墙面亮部/砖缝
  BG3: '#2e1654',    // 深紫
  PUR: '#3a1c5c',    // 紫
  PUR_L: '#5a2a8f',  // 亮紫
  PUR_H: '#8a5fd6',  // 紫高光
  FELT: '#341a5e',   // 绒面
  FELT_D: '#241147', // 绒面暗部
  WOOD: '#7a3a12',   // 桌沿木色
  WOOD_D: '#4a2410', // 桌沿暗木
  CYAN: '#3fe0ff',
  CYAN_D: '#12708a',
  CYAN_L: '#9ff4ff',
  MAG: '#ff4d9d',
  MAG_D: '#9c235c',
  MAG_M: '#c23a78',
  MAG_L: '#ffb3d4',
  GOLD: '#ffd447',
  GOLD_D: '#a4781a',
  GOLD_L: '#fff1a8',
  CREAM: '#f4efe1',
  SHADE: '#cfc6b0',
  RED: '#ff4d6d',
  RED_D: '#b0242e',
  RED_DD: '#5c1626',
  ORANGE: '#ff9d2e',
  ORANGE_D: '#c45a1e',
  BROWN: '#7a3a12',
  GREEN: '#2ee6a8',
  GREEN_D: '#128a6a',
  SLATE: '#2a2a4a',
  SLATE_L: '#4a4a78',
  WHITE: '#fff4c2',
  SMOKE: '#5a4a78',
  SMOKE_D: '#3a2a56'
};
const rgbCache = new Map();
function rgb(hex) {
  let v = rgbCache.get(hex);
  if (v) return v;
  const h = hex.replace('#', '');
  v = [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  rgbCache.set(hex, v);
  return v;
}

/* ================= 像素画布（只写不透明/全透明两种 alpha） ================= */
const BAYER4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5]
];
const bayer = (x, y) => (BAYER4[y & 3][x & 3] + 0.5) / 16;
const PAT = {
  check: (x, y) => ((x + y) & 1) === 0,
  sparse: (x, y) => ((x + y) & 3) === 0,
  sparseX: (x, y) => (x & 3) === 0 && (y & 1) === 0,
  sparseY: (x, y) => (y & 3) === 0 && (x & 1) === 0,
  dense: (x, y) => ((x + y) & 3) !== 0,
  dot4: (x, y) => (x & 1) === 0 && (y & 1) === 0,
  none: () => true
};

class Pix {
  constructor(w, h) {
    this.w = w;
    this.h = h;
    this.d = new Uint8Array(w * h * 4);
  }
  inb(x, y) { return x >= 0 && y >= 0 && x < this.w && y < this.h; }
  set(x, y, c) {
    x = Math.round(x); y = Math.round(y);
    if (!this.inb(x, y)) return;
    const [r, g, b] = rgb(c);
    const i = (y * this.w + x) * 4;
    this.d[i] = r; this.d[i + 1] = g; this.d[i + 2] = b; this.d[i + 3] = 255;
  }
  del(x, y) {
    x = Math.round(x); y = Math.round(y);
    if (!this.inb(x, y)) return;
    const i = (y * this.w + x) * 4;
    this.d[i] = this.d[i + 1] = this.d[i + 2] = this.d[i + 3] = 0;
  }
  get(x, y) {
    if (!this.inb(x, y)) return null;
    const i = (y * this.w + x) * 4;
    if (this.d[i + 3] === 0) return null;
    return [this.d[i], this.d[i + 1], this.d[i + 2]];
  }
  isOpaque(x, y) { return this.inb(x, y) && this.d[(y * this.w + x) * 4 + 3] === 255; }
  rect(x, y, w, h, c, pat) {
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) {
      if (!pat || pat(xx, yy)) this.set(xx, yy, c);
    }
  }
  frame(x, y, w, h, c, t = 1) {
    this.rect(x, y, w, t, c);
    this.rect(x, y + h - t, w, t, c);
    this.rect(x, y, t, h, c);
    this.rect(x + w - t, y, t, h, c);
  }
  // 以像素中心 (x+0.5, y+0.5) 判断椭圆
  ellipse(cx, cy, rx, ry, c, pat) {
    for (let y = Math.floor(cy - ry) - 1; y <= Math.ceil(cy + ry) + 1; y++) {
      for (let x = Math.floor(cx - rx) - 1; x <= Math.ceil(cx + rx) + 1; x++) {
        const dx = (x + 0.5 - cx) / rx;
        const dy = (y + 0.5 - cy) / ry;
        if (dx * dx + dy * dy <= 1 && (!pat || pat(x, y))) this.set(x, y, c);
      }
    }
  }
  ring(cx, cy, rx, ry, thick, c, pat) {
    const irx = Math.max(0.01, rx - thick), iry = Math.max(0.01, ry - thick);
    for (let y = Math.floor(cy - ry) - 1; y <= Math.ceil(cy + ry) + 1; y++) {
      for (let x = Math.floor(cx - rx) - 1; x <= Math.ceil(cx + rx) + 1; x++) {
        const dx = (x + 0.5 - cx) / rx, dy = (y + 0.5 - cy) / ry;
        const ix = (x + 0.5 - cx) / irx, iy = (y + 0.5 - cy) / iry;
        if (dx * dx + dy * dy <= 1 && ix * ix + iy * iy > 1 && (!pat || pat(x, y))) this.set(x, y, c);
      }
    }
  }
  // 以像素中心做距离带（用于冲击波/发光硬色带）
  distBand(cx, cy, r0, r1, c, pat) {
    for (let y = Math.floor(cy - r1) - 1; y <= Math.ceil(cy + r1) + 1; y++) {
      for (let x = Math.floor(cx - r1) - 1; x <= Math.ceil(cx + r1) + 1; x++) {
        const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
        if (d >= r0 && d <= r1 && (!pat || pat(x, y))) this.set(x, y, c);
      }
    }
  }
  line(x0, y0, x1, y1, c) {
    x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      this.set(x0, y0, c);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  }
  polygon(points, c, pat) {
    let minY = Infinity, maxY = -Infinity;
    for (const [, y] of points) { minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
    for (let y = Math.floor(minY) - 1; y <= Math.ceil(maxY) + 1; y++) {
      const yc = y + 0.5;
      const xs = [];
      for (let i = 0; i < points.length; i++) {
        const [x1, y1] = points[i];
        const [x2, y2] = points[(i + 1) % points.length];
        if ((y1 <= yc && y2 > yc) || (y2 <= yc && y1 > yc)) xs.push(x1 + ((yc - y1) / (y2 - y1)) * (x2 - x1));
      }
      xs.sort((a, b) => a - b);
      for (let i = 0; i + 1 < xs.length; i += 2) {
        const xa = Math.ceil(xs[i] - 0.5), xb = Math.floor(xs[i + 1] - 0.5);
        for (let x = xa; x <= xb; x++) if (!pat || pat(x, y)) this.set(x, y, c);
      }
    }
  }
  // 字符画：map 把字符映射为颜色，#/其它未定义字符透明
  stamp(rows, map, ox = 0, oy = 0) {
    for (let y = 0; y < rows.length; y++) {
      for (let x = 0; x < rows[y].length; x++) {
        const ch = rows[y][x];
        if (ch === ' ' || ch === '.') continue;
        const col = map[ch];
        if (col) this.set(ox + x, oy + y, col);
      }
    }
  }
  sprite(other, ox, oy) {
    for (let y = 0; y < other.h; y++) for (let x = 0; x < other.w; x++) {
      const i = (y * other.w + x) * 4;
      if (other.d[i + 3] === 0) continue;
      this.set(ox + x, oy + y, `#${[other.d[i], other.d[i + 1], other.d[i + 2]].map(v => v.toString(16).padStart(2, '0')).join('')}`);
    }
  }
  save(relPath) {
    fs.writeFileSync(out(relPath), encodePNG(this.w, this.h, this.d));
    console.log('wrote', relPath, `${this.w}x${this.h}`);
  }
}

/* ================= 5x7 像素字体 ================= */
const FONT = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01111', '10000', '10000', '10000', '10000', '10000', '01111'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01111', '10000', '10000', '10111', '10001', '10001', '01111'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['11111', '00100', '00100', '00100', '00100', '00100', '11111'],
  J: ['01111', '00010', '00010', '00010', '00010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  0: ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  1: ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  2: ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
  3: ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  4: ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  5: ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  6: ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
  7: ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  8: ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  9: ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
  '!': ['00100', '00100', '00100', '00100', '00100', '00000', '00100'],
  '-': ['00000', '00000', '00000', '01110', '00000', '00000', '00000'],
  '?': ['01110', '10001', '00001', '00010', '00100', '00000', '00100']
};
const textWidth = (str, s = 1) => str.length * 6 * s - s;
function glyphPixels(str, x0, y0, s, cb) {
  let cx = x0;
  for (const ch of str.toUpperCase()) {
    const g = FONT[ch] || FONT[' '];
    for (let ry = 0; ry < 7; ry++) for (let rx = 0; rx < 5; rx++) {
      if (g[ry][rx] === '1') {
        for (let sy = 0; sy < s; sy++) for (let sx = 0; sx < s; sx++) cb(cx + rx * s + sx, y0 + ry * s + sy, ry);
      }
    }
    cx += 6 * s;
  }
}
function drawText(p, str, x, y, c, s = 1) {
  glyphPixels(str, x, y, s, (px, py) => p.set(px, py, c));
}
// 带 1px 墨线描边 + 硬投影 + 上下色带高光的标题字
function drawTextStyled(p, str, x, y, s, opt) {
  const { fill, hi, lo, outline = C.K, shadow = null } = opt;
  if (shadow) {
    for (const [dx, dy] of [[shadow.dx ?? 2, shadow.dy ?? 2]]) {
      glyphPixels(str, x + dx, y + dy, s, (px, py) => p.set(px, py, shadow.color));
      // 补足描边宽度的投影
      for (let yy = -1; yy <= 1; yy++) for (let xx = -1; xx <= 1; xx++) glyphPixels(str, x + dx + xx, y + dy + yy, s, (px, py) => p.set(px, py, shadow.color));
    }
  }
  for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, 1], [-1, 1], [1, -1]]) {
    glyphPixels(str, x + dx, y + dy, s, (px, py) => p.set(px, py, outline));
  }
  glyphPixels(str, x, y, s, (px, py, ry) => {
    let c = fill;
    if (ry === 0 && hi) c = hi;
    else if (ry === 6 && lo) c = lo;
    p.set(px, py, c);
  });
}

/* ================= 3x5 小数字（筹码面额） ================= */
const MINI = {
  0: ['111', '101', '101', '101', '111'],
  1: ['010', '110', '010', '010', '111'],
  2: ['111', '001', '111', '100', '111'],
  3: ['111', '001', '111', '001', '111'],
  4: ['101', '101', '111', '001', '001'],
  5: ['111', '100', '111', '001', '111'],
  6: ['111', '100', '111', '101', '111'],
  7: ['111', '001', '010', '010', '010'],
  8: ['111', '101', '111', '101', '111'],
  9: ['111', '101', '111', '001', '111']
};
function drawMini(p, str, cx, cy, c) {
  const w = str.length * 4 - 1;
  let x = Math.round(cx - w / 2);
  let y = Math.round(cy - 2.5);
  for (const ch of str) {
    const g = MINI[ch];
    for (let ry = 0; ry < 5; ry++) for (let rx = 0; rx < 3; rx++) {
      if (g[ry][rx] === '1') p.set(x + rx, y + ry, c);
    }
    x += 4;
  }
}

/* ================= 1) 读心者头像 opp-hard.png 46x50 ================= */
// 紫袍占卜师 + 狐面 + 霓虹青眼；与 player-cat/opp-easy/opp-medium 同画布规格（46x50）
{
  const M = {
    K: C.K, D: C.BG3, P: C.PUR, V: C.PUR_L, U: C.PUR_H,
    W: C.CREAM, w: C.SHADE, G: C.GOLD, g: C.GOLD_D, L: C.GOLD_L,
    c: C.CYAN_L, e: C.CYAN, M: C.MAG, m: C.MAG_D
  };
  // 用左半 23 列镜像成 46 列，保证左右对称、不越界（四周留 >=2px 透明边）
  const S23 = '                       ';
  const seg = (specs) => {
    const r = S23.split('');
    for (const [a, b, ch] of specs) for (let i = a; i < b; i++) r[i] = ch;
    return r.join('');
  };
  const half = new Array(50).fill(S23);
  half[2] = seg([[10, 12, 'K']]);
  half[3] = seg([[9, 10, 'K'], [10, 11, 'V'], [11, 12, 'K']]);
  half[4] = seg([[9, 10, 'K'], [10, 11, 'V'], [11, 12, 'K']]);
  half[5] = seg([[8, 9, 'K'], [9, 12, 'V'], [12, 13, 'K']]);
  half[6] = seg([[8, 9, 'K'], [9, 10, 'V'], [10, 11, 'L'], [11, 12, 'V'], [12, 13, 'K']]);
  half[7] = seg([[7, 8, 'K'], [8, 10, 'V'], [10, 11, 'L'], [11, 14, 'V'], [14, 15, 'K']]);
  half[8] = seg([[7, 8, 'K'], [8, 10, 'V'], [10, 11, 'L'], [11, 14, 'V'], [14, 15, 'K']]);
  half[9] = seg([[6, 7, 'K'], [7, 9, 'V'], [9, 11, 'L'], [11, 14, 'V'], [14, 15, 'K']]);
  half[10] = seg([[6, 7, 'K'], [7, 9, 'V'], [9, 12, 'L'], [12, 14, 'V'], [14, 23, 'K']]);
  half[11] = seg([[5, 6, 'K'], [6, 9, 'V'], [9, 12, 'L'], [12, 23, 'V']]);
  half[12] = seg([[5, 6, 'K'], [6, 8, 'V'], [8, 10, 'U'], [10, 12, 'L'], [12, 23, 'V']]);
  half[13] = seg([[4, 5, 'K'], [5, 13, 'V'], [13, 23, 'K']]);
  half[14] = seg([[4, 5, 'K'], [5, 12, 'V'], [12, 13, 'K'], [13, 23, 'W']]);
  half[15] = seg([[4, 5, 'K'], [5, 7, 'V'], [7, 8, 'U'], [8, 12, 'V'], [12, 13, 'K'], [13, 21, 'W'], [21, 23, 'G']]);
  half[16] = seg([[4, 5, 'K'], [5, 7, 'V'], [7, 8, 'U'], [8, 12, 'V'], [12, 13, 'K'], [13, 20, 'W'], [20, 21, 'G'], [21, 22, 'L'], [22, 23, 'G']]);
  half[17] = seg([[4, 5, 'K'], [5, 7, 'V'], [7, 8, 'U'], [8, 12, 'V'], [12, 13, 'K'], [13, 20, 'W'], [20, 23, 'G']]);
  half[18] = seg([[4, 5, 'K'], [5, 7, 'V'], [7, 8, 'U'], [8, 12, 'V'], [12, 13, 'K'], [13, 21, 'W'], [21, 23, 'G']]);
  half[19] = seg([[4, 5, 'K'], [5, 7, 'V'], [7, 8, 'U'], [8, 12, 'V'], [12, 13, 'K'], [13, 17, 'W'], [17, 23, 'K']]);
  half[20] = seg([[3, 4, 'K'], [4, 6, 'V'], [6, 7, 'U'], [7, 12, 'V'], [12, 13, 'K'], [13, 17, 'W'], [17, 18, 'K'], [18, 21, 'e'], [21, 23, 'K']]);
  half[21] = seg([[3, 4, 'K'], [4, 6, 'V'], [6, 7, 'U'], [7, 12, 'V'], [12, 13, 'K'], [13, 17, 'W'], [17, 18, 'K'], [18, 19, 'c'], [19, 21, 'e'], [21, 23, 'K']]);
  half[22] = seg([[3, 4, 'K'], [4, 6, 'V'], [6, 7, 'U'], [7, 12, 'V'], [12, 13, 'K'], [13, 17, 'W'], [17, 18, 'K'], [18, 21, 'e'], [21, 23, 'K']]);
  half[23] = seg([[3, 4, 'K'], [4, 6, 'V'], [6, 7, 'U'], [7, 12, 'V'], [12, 13, 'K'], [13, 17, 'W'], [17, 23, 'K']]);
  half[24] = seg([[3, 4, 'K'], [4, 6, 'V'], [6, 7, 'U'], [7, 12, 'V'], [12, 13, 'K'], [13, 15, 'W'], [15, 17, 'M'], [17, 23, 'W']]);
  half[25] = half[24];
  half[26] = seg([[4, 5, 'K'], [5, 12, 'V'], [12, 13, 'K'], [13, 23, 'W']]);
  half[27] = seg([[4, 5, 'K'], [5, 7, 'V'], [7, 8, 'U'], [8, 12, 'V'], [12, 13, 'K'], [13, 15, 'W'], [15, 16, 'M'], [16, 23, 'W']]);
  half[28] = seg([[5, 6, 'K'], [6, 8, 'V'], [8, 9, 'U'], [9, 12, 'V'], [12, 13, 'K'], [13, 21, 'W'], [21, 23, 'K']]);
  half[29] = seg([[5, 6, 'K'], [6, 8, 'V'], [8, 9, 'U'], [9, 12, 'V'], [12, 13, 'K'], [13, 19, 'W'], [19, 23, 'K']]);
  half[30] = seg([[6, 7, 'K'], [7, 9, 'V'], [9, 10, 'U'], [10, 12, 'V'], [12, 13, 'K'], [13, 18, 'W'], [18, 19, 'K'], [19, 21, 'w'], [21, 23, 'K']]);
  half[31] = seg([[7, 8, 'K'], [8, 10, 'V'], [10, 11, 'U'], [11, 12, 'V'], [12, 13, 'K'], [13, 18, 'W'], [18, 19, 'K'], [19, 22, 'w'], [22, 23, 'K']]);
  half[32] = seg([[8, 9, 'K'], [9, 12, 'V'], [12, 13, 'K'], [13, 17, 'W'], [17, 23, 'K']]);
  // 肩部与袍身
  half[33] = seg([[6, 8, 'K'], [8, 15, 'V'], [15, 23, 'K']]);
  half[34] = seg([[4, 6, 'K'], [6, 8, 'U'], [8, 15, 'V'], [15, 23, 'K']]);
  half[35] = seg([[3, 4, 'K'], [4, 5, 'V'], [5, 6, 'U'], [6, 17, 'V'], [17, 18, 'K'], [18, 23, 'D']]);
  half[36] = seg([[2, 3, 'K'], [3, 4, 'V'], [4, 5, 'U'], [5, 17, 'V'], [17, 18, 'K'], [18, 23, 'D']]);
  for (let r = 37; r <= 43; r++) {
    half[r] = seg([[2, 3, 'K'], [3, 4, 'V'], [4, 5, 'U'], [5, 18, 'V'], [18, 19, 'K'], [19, 23, 'D']]);
  }
  half[44] = seg([[2, 3, 'K'], [3, 4, 'V'], [4, 5, 'U'], [5, 19, 'V'], [19, 20, 'K'], [20, 23, 'D']]);
  half[45] = seg([[2, 3, 'K'], [3, 4, 'V'], [4, 5, 'U'], [5, 20, 'V'], [20, 21, 'K'], [21, 23, 'D']]);
  half[46] = seg([[2, 3, 'K'], [3, 4, 'V'], [4, 5, 'U'], [5, 21, 'V'], [21, 22, 'K'], [22, 23, 'D']]);
  half[47] = seg([[3, 4, 'K'], [4, 6, 'V'], [6, 7, 'U'], [7, 21, 'V'], [21, 22, 'K'], [22, 23, 'D']]);
  half[48] = seg([[5, 7, 'K'], [7, 9, 'V'], [9, 20, 'V'], [20, 22, 'K'], [22, 23, 'D']]);
  const p = new Pix(46, 50);
  const rows = half.map((h) => {
    if (h.length !== 23) throw new Error('opp-hard half row len ' + h.length);
    return h + [...h].reverse().join('');
  });
  p.stamp(rows, M);
  // 胸前菱形护符（硬边：墨线→品红外框→金→亮金→青宝石）
  const cxE = 23;
  const dia = (cx, cy, hw, hh, c) => p.polygon([[cx, cy - hh], [cx + hw, cy], [cx, cy + hh], [cx - hw, cy]], c);
  dia(cxE, 41.5, 6.2, 7.4, C.K);
  dia(cxE, 41.5, 5.2, 6.4, C.MAG);
  dia(cxE, 41.5, 4.2, 5.4, C.MAG_D);
  dia(cxE, 41.5, 3.4, 4.6, C.GOLD);
  dia(cxE, 41.5, 2.2, 3.4, C.GOLD_L);
  dia(cxE, 41.5, 1.2, 2.2, C.CYAN);
  p.rect(cxE - 1, 40, 2, 2, C.CYAN_L);
  p.set(cxE, 41, C.K);
  p.set(cxE, 47, C.GOLD_D);
  // 护符上下金色小饰点
  p.rect(cxE - 1, 35, 2, 2, C.GOLD);
  p.rect(cxE - 1, 48, 2, 1, C.GOLD_D);
  // 肩部金色滚边与品红符文
  for (const sx of [7, 38]) {
    p.rect(sx, 34, 2, 2, C.GOLD);
    p.set(sx, 34, C.GOLD_L);
  }
  for (const [rx, ry] of [[5, 39], [5, 44], [40, 39], [40, 44]]) p.set(rx, ry, C.MAG);
  for (const [rx, ry] of [[6, 41], [39, 41]]) p.set(rx, ry, C.MAG_D);
  p.save('assets/sprites/opp-hard.png');
}

/* ================= 2) 筹码表 chips.png 24x24 x 4 帧 ================= */
{
  const S = 24, F = 4;
  const sheet = new Pix(S * F, S);
  const drawChip = (ox, base, dark, light, ink, label) => {
    const cx = ox + 12, cy = 12;
    sheet.ellipse(cx, cy, 11.2, 11.2, C.K);       // 外描边
    sheet.ellipse(cx, cy, 10.0, 10.0, base);      // 筹码体
    // 右下外缘暗色块（硬边月牙）
    for (let y = 0; y < 24; y++) for (let x = 0; x < 24; x++) {
      const dx = x + 0.5 - 12, dy = y + 0.5 - 12;
      const d2 = dx * dx + dy * dy;
      if (d2 <= 100 && d2 > 70 && dx + dy > 8.4) sheet.set(ox + x, y, dark);
    }
    // 8 个等距边点（2x2 亮块）
    for (let a = 0; a < 8; a++) {
      const rad = (a / 8) * Math.PI * 2 + Math.PI / 8;
      const x = Math.round(cx + Math.cos(rad) * 7.2 - 0.5);
      const y = Math.round(cy + Math.sin(rad) * 7.2 - 0.5);
      sheet.rect(x, y, 2, 2, light);
    }
    // 内圈与面额盘
    sheet.ellipse(cx, cy, 7.0, 7.0, dark);
    sheet.ellipse(cx, cy, 6.2, 6.2, light);
    // 面额盘右下压暗 + 左上高光（硬边月牙）
    for (let y = 0; y < 24; y++) for (let x = 0; x < 24; x++) {
      const dx = x + 0.5 - 12, dy = y + 0.5 - 12;
      if (dx * dx + dy * dy <= 6.2 * 6.2) {
        if (dx + dy > 5.4) sheet.set(ox + x, y, dark);
        else if (dx + dy < -6.8) sheet.set(ox + x, y, C.CREAM);
      }
    }
    // 面额数字（深色墨线）
    drawMini(sheet, label, cx, 12, ink);
    // 左上角高光点
    sheet.set(cx - 6, cy - 7, C.CREAM);
  };
  drawChip(0, C.CYAN, C.CYAN_D, C.CYAN_L, C.K, '10');
  drawChip(24, C.MAG, C.MAG_D, C.MAG_L, C.K, '20');
  drawChip(48, C.GOLD, C.GOLD_D, C.GOLD_L, C.K, '50');
  // 第 4 帧：底池图标（三色筹码堆 + 星点）
  {
    const ox = 72, cx = ox + 12;
    const stack = (cy, rx, ry, body, rim, hi) => {
      sheet.ellipse(cx, cy + 1.2, rx + 1.1, ry + 1.1, C.K);
      sheet.ellipse(cx, cy, rx, ry, rim);
      sheet.ellipse(cx, cy - 1.2, rx - 1.4, ry - 0.9, body);
      sheet.rect(Math.round(cx - rx + 3), Math.round(cy - 2.2), Math.max(2, Math.round(rx - 4)), 1, hi);
    };
    stack(18.0, 8.2, 2.6, C.CYAN, C.CYAN_D, C.CYAN_L);
    stack(14.2, 8.2, 2.6, C.MAG, C.MAG_D, C.MAG_L);
    stack(10.4, 8.2, 2.6, C.GOLD, C.GOLD_D, C.GOLD_L);
    sheet.ellipse(cx, 8.6, 4.6, 1.6, C.GOLD_L);
    sheet.rect(cx - 1, 8, 2, 2, C.K);
    const star = (x, y, c) => { sheet.set(x, y, c); sheet.set(x - 1, y, c); sheet.set(x + 1, y, c); sheet.set(x, y - 1, c); sheet.set(x, y + 1, c); };
    star(ox + 4, 4, C.GOLD_L);
    star(ox + 19, 3, C.CYAN_L);
    sheet.set(ox + 6, 19, C.GOLD_L);
    sheet.set(ox + 18, 20, C.MAG_L);
  }
  sheet.save('assets/sprites/chips.png');
}

/* ================= 3) 转嫁令牌 token.png 20x20 ================= */
{
  const p = new Pix(20, 20);
  const cx = 10, cy = 10;
  p.ellipse(cx, cy, 9.4, 9.4, C.K);          // 外描边
  p.ellipse(cx, cy, 8.4, 8.4, C.GOLD);       // 金环
  // 金环明暗（硬边分段）
  for (let a = 0; a < 360; a += 2) {
    const rad = (a * Math.PI) / 180;
    const x = cx + Math.cos(rad) * 7.9, y = cy + Math.sin(rad) * 7.9;
    const v = Math.sin(rad) * 0.6 + Math.cos(rad) * 0.8;
    if (v > 0.45) p.set(x, y, C.GOLD_D);
    if (v < -0.62) p.set(x, y, C.GOLD_L);
  }
  p.ellipse(cx, cy, 6.3, 6.3, C.K);          // 内描边
  p.ellipse(cx, cy, 5.8, 5.8, C.RED_DD);     // 深红底
  // 火焰：嵌套硬边水滴（墨线→红→橙→金→亮心）
  const flame = (s, dy, c) => {
    const bx = 10, base = 15.2 + dy;
    const pts = [
      [bx, base - 11.2 * s],
      [bx + 2.6 * s, base - 6.2 * s],
      [bx + 3.6 * s, base - 2.4 * s],
      [bx + 2.6 * s, base + 0.2 * s],
      [bx, base + 0.6 * s],
      [bx - 2.6 * s, base + 0.2 * s],
      [bx - 3.6 * s, base - 2.4 * s],
      [bx - 2.6 * s, base - 6.2 * s]
    ];
    p.polygon(pts, c);
  };
  flame(1.0, 0, C.K);
  flame(0.86, 0, C.RED);
  flame(0.68, 0.4, C.ORANGE);
  flame(0.48, 0.9, C.GOLD);
  flame(0.26, 1.3, C.WHITE);
  p.set(4, 4, C.CREAM);
  p.save('assets/sprites/token.png');
}

/* ================= 4) 偷看眼睛 peek.png 24x24 ================= */
{
  const p = new Pix(24, 24);
  const outer = [[2, 12], [4, 9], [8, 6], [12, 5], [16, 6], [20, 9], [22, 12], [20, 15], [16, 18], [12, 19], [8, 18], [4, 15]];
  const inner = [[4, 12], [6, 10], [9, 8], [12, 7], [15, 8], [18, 10], [20, 12], [18, 14], [15, 16], [12, 17], [9, 16], [6, 14]];
  p.polygon(outer, C.K);
  p.polygon(inner, C.CREAM);
  // 下眼睑阴影（硬边）
  p.polygon([[6, 13], [9, 15], [12, 16], [15, 15], [18, 13], [15, 16], [12, 17], [9, 16]], C.SHADE);
  p.ellipse(12, 12, 4.2, 4.2, C.CYAN_D);
  p.ellipse(12, 12, 3.4, 3.4, C.CYAN);
  p.ellipse(12, 12, 1.8, 1.8, C.K);
  p.rect(10, 10, 2, 2, C.CYAN_L);
  p.set(10, 10, C.CREAM);
  // 闪光
  p.set(4, 5, C.CYAN); p.set(5, 4, C.CYAN_L); p.set(3, 6, C.CYAN);
  p.set(19, 5, C.MAG); p.set(20, 6, C.MAG_L);
  p.set(12, 2, C.GOLD); p.set(11, 3, C.GOLD_L); p.set(13, 3, C.GOLD);
  p.save('assets/fx/peek.png');
}

/* ================= 5) 动作图标 icons.png 16x16 x 5 ================= */
{
  const p = new Pix(80, 16);
  const stampChecked = (rows, map, ox) => {
    rows.forEach((r, i) => { if (r.length !== 16) throw new Error(`icon@${ox} row ${i} len ${r.length}`); });
    p.stamp(rows, map, ox, 0);
  };
  // 0 加牌 Hit：奶白底牌（红方块）+ 金色加号
  const hit = [
    '................',
    '............GG..',
    '.KKKKKKK....GG..',
    '.KNNNNNK..GGGGGG',
    '.KNNNNNK..GGGGGG',
    '.KNNNNNK....GG..',
    '.KNNRNNK....GG..',
    '.KNRRRNK........',
    '.KNNRNNK........',
    '.KNNNNNK........',
    '.KNNNNNK........',
    '.KNNNNNK........',
    '.KNNNNNK........',
    '.KKKKKKK........',
    '................',
    '................'
  ];
  stampChecked(hit, { K: C.K, N: C.CREAM, R: C.RED, G: C.GOLD }, 0);
  // 1 停牌 Stand：红色八边形 + 奶白横杠
  p.polygon([[5, 1], [10, 1], [14, 5], [14, 10], [10, 14], [5, 14], [1, 10], [1, 5]].map(([a, b]) => [a + 16, b]), C.K);
  p.polygon([[5, 2], [10, 2], [13, 5], [13, 10], [10, 13], [5, 13], [2, 10], [2, 5]].map(([a, b]) => [a + 16, b]), C.RED);
  p.rect(19, 7, 10, 3, C.K);
  p.rect(20, 8, 8, 2, C.CREAM);
  // 2 偷看 Peek：眼睛
  p.ellipse(40, 8, 7, 4.2, C.K);
  p.ellipse(40, 8, 6, 3.2, C.CREAM);
  p.ellipse(40, 8, 3, 3, C.CYAN_D);
  p.ellipse(40, 8, 2.2, 2.2, C.CYAN);
  p.rect(40, 7, 1, 2, C.K);
  p.set(38, 6, C.CYAN_L);
  p.set(36, 4, C.MAG); p.set(45, 4, C.MAG);
  // 3 转嫁 Transfer：火焰尾 + 右向箭头
  const transfer = [
    '................',
    '................',
    '................',
    '....K..KKKK.....',
    '...KRKKGGGGKK...',
    '..KRRKGGGGGGGK..',
    '.KROKKGGGKGGGGK.',
    'KROOKKKKKGKKGGGK',
    'KROOKGGGGGGGGGGK',
    '.KOOKGGGGKKGGGK.',
    '..KOKKGGKKKGGK..',
    '...KK..KKK.KK...',
    '................',
    '................',
    '................',
    '................'
  ];
  stampChecked(transfer, { K: C.K, R: C.RED, O: C.ORANGE, G: C.GOLD }, 48);
  // 4 认输 Concede：白旗 + 红叉
  const concede = [
    '................',
    '..KK............',
    '..KNK...........',
    '..KNKKKKKKKKK...',
    '..KNNNNNNNNNNK..',
    '..KNNNRNNNRNNK..',
    '..KNNNNRNRNNNK..',
    '..KNNNNNRRNNNK..',
    '..KNNNNRNRNNNK..',
    '..KNNNRNNNRNNK..',
    '..KNKKKKKKKKKK..',
    '..KNK...........',
    '..KNK...........',
    '..KNK...........',
    '..KKK...........',
    '................'
  ];
  stampChecked(concede, { K: C.K, N: C.CREAM, R: C.RED }, 64);
  p.save('assets/ui/icons.png');
}

/* ================= 6) 牌桌背景 table.png 640x360 ================= */
{
  const W = 640, H = 360;
  const p = new Pix(W, H);
  const BRICK = '#241040';
  // --- 墙面底色（有序抖动色带，无平滑渐变） ---
  p.rect(0, 0, W, H, C.BG1);
  for (let y = 0; y < 44; y++) {
    const t = Math.min(1, Math.max(0, (y - 12) / 28));
    for (let x = 0; x < W; x++) if (bayer(x, y) >= t) p.set(x, y, C.BG0);
  }
  // 砖缝
  for (let row = 0, y = 46; y < 204; row++, y += 14) {
    for (let x = 20; x < 620; x++) p.set(x, y, BRICK);
    const off = (row & 1) ? 10 : 32;
    for (let x = 20 + off; x < 620; x += 44) {
      for (let yy = y + 1; yy < y + 14; yy++) p.set(x, yy, BRICK);
    }
  }
  // --- 两侧立柱与霓虹灯管 ---
  p.rect(0, 0, 14, H, C.BG0);
  p.rect(14, 0, 2, H, C.K);
  p.rect(626, 0, 14, H, C.BG0);
  p.rect(624, 0, 2, H, C.K);
  // 左青灯管
  p.rect(19, 24, 3, 170, C.CYAN);
  p.rect(20, 26, 1, 166, C.CYAN_L);
  p.rect(17, 21, 7, 3, C.GOLD);
  p.rect(17, 194, 7, 3, C.GOLD);
  for (let y = 24; y < 194; y++) {
    for (let x = 15; x < 30; x++) {
      if (x >= 19 && x < 22) continue;
      const d = Math.abs(x - 20);
      const dens = d <= 3 ? 0.5 : d <= 5 ? 0.25 : 0.125;
      if (bayer(x, y) < dens) p.set(x, y, x > 21 ? C.CYAN_D : C.CYAN);
    }
  }
  // 右品红灯管
  p.rect(618, 24, 3, 170, C.MAG);
  p.rect(619, 26, 1, 166, C.MAG_L);
  p.rect(616, 21, 7, 3, C.GOLD);
  p.rect(616, 194, 7, 3, C.GOLD);
  for (let y = 24; y < 194; y++) {
    for (let x = 610; x < 625; x++) {
      if (x >= 618 && x < 621) continue;
      const d = Math.abs(x - 619);
      const dens = d <= 3 ? 0.5 : d <= 5 ? 0.25 : 0.125;
      if (bayer(x, y) < dens) p.set(x, y, x < 618 ? C.MAG_D : C.MAG);
    }
  }
  // --- 吊灯（硬边灯罩 + 抖动光锥） ---
  for (const lx of [132, 508]) {
    p.rect(lx, 0, 2, 34, C.SLATE_L);
    // 光锥：抖动加亮墙面
    const cone = [[lx - 22, 54], [lx + 22, 54], [lx + 92, 210], [lx - 92, 210]];
    p.polygon(cone, C.BG2, (x, y) => {
      const d = Math.hypot((x - lx) / 1.0, (y - 60) / 0.55);
      const dens = Math.max(0, 0.55 - d / 260);
      return bayer(x, y) < dens && y > 54;
    });
    // 灯罩
    p.polygon([[lx - 24, 54], [lx - 13, 34], [lx + 15, 34], [lx + 26, 54]], C.K);
    p.polygon([[lx - 20, 52], [lx - 11, 36], [lx + 13, 36], [lx + 22, 52]], C.PUR_L);
    p.rect(lx - 20, 38, 12, 2, C.PUR_H);
    p.rect(lx - 24, 53, 50, 3, C.GOLD);
    p.rect(lx - 16, 53, 30, 1, C.GOLD_L);
    p.ellipse(lx + 1, 57, 9, 4, C.GOLD_L);
    p.ellipse(lx + 1, 57, 5, 3, C.WHITE);
  }
  // --- 墙面霓虹花色 ---
  const HEART = ['0110110', '1111111', '1111111', '0111110', '0011100', '0001000'];
  const SPADE = ['0001000', '0011100', '0111110', '1111111', '0111110', '0001000', '0011100'];
  const CLUB = ['0011100', '0011100', '1110111', '1111111', '0111110', '0011100', '0111110'];
  const DIAMOND = ['0001000', '0011100', '0111110', '1111111', '0111110', '0011100', '0001000'];
  const drawGlyph = (rowsG, ox, oy, s, color, edge, halo) => {
    // 抖动光晕
    const gw = rowsG[0].length * s, gh = rowsG.length * s;
    for (let y = oy - 8; y < oy + gh + 8; y++) for (let x = ox - 8; x < ox + gw + 8; x++) {
      const d = Math.max(Math.abs(x - (ox + gw / 2)) / (gw / 2 + 8), Math.abs(y - (oy + gh / 2)) / (gh / 2 + 8));
      if (d <= 1 && bayer(x, y) < (1 - d) * 0.5) p.set(x, y, color);
    }
    // 描边
    for (const [dx, dy] of [[-2, 0], [2, 0], [0, -2], [0, 2], [-1, -1], [1, 1], [1, -1], [-1, 1], [-1, 0], [1, 0], [0, -1], [0, 1]]) {
      rowsG.forEach((r, y) => [...r].forEach((v, x) => { if (v === '1') p.rect(ox + x * s + dx, oy + y * s + dy, s, s, edge); }));
    }
    rowsG.forEach((r, y) => [...r].forEach((v, x) => {
      if (v === '1') {
        p.rect(ox + x * s, oy + y * s, s, s, color);
        if (y === 0 || (y === 1 && x < 3)) p.rect(ox + x * s, oy + y * s, s, Math.max(1, s - 1), C.CREAM);
      }
    }));
  };
  drawGlyph(HEART, 62, 92, 4, C.MAG, C.K, C.MAG);
  drawGlyph(SPADE, 548, 88, 4, C.CYAN, C.K, C.CYAN);
  drawGlyph(DIAMOND, 46, 158, 3, C.RED, C.K, C.RED);
  drawGlyph(CLUB, 572, 156, 3, C.GREEN, C.K, C.GREEN);
  // 星点
  const sparkle = (x, y, c) => {
    p.set(x, y, C.CREAM); p.set(x - 1, y, c); p.set(x + 1, y, c); p.set(x, y - 1, c); p.set(x, y + 1, c);
  };
  for (const [x, y, c] of [[42, 62, C.CYAN], [210, 44, C.GOLD], [440, 40, C.CYAN], [486, 152, C.MAG], [96, 148, C.GOLD], [588, 68, C.GOLD], [214, 136, C.CYAN], [420, 132, C.MAG]]) sparkle(x, y, c);

  // --- 中央霓虹灯牌 "21" ---
  const sx0 = 254, sy0 = 26, sw = 132, sh = 88; // 灯管外框
  // 外框抖动光晕
  for (let y = sy0 - 16; y < sy0 + sh + 16; y++) for (let x = sx0 - 16; x < sx0 + sw + 16; x++) {
    const dx = Math.max(sx0 - x, 0, x - (sx0 + sw - 1));
    const dy = Math.max(sy0 - y, 0, y - (sy0 + sh - 1));
    const d = Math.hypot(dx, dy);
    if (d > 0 && d < 16 && bayer(x, y) < (1 - d / 16) * 0.55) p.set(x, y, dx === 0 || dy === 0 ? C.MAG : C.PUR_L);
  }
  p.rect(sx0 - 4, sy0 - 4, sw + 8, sh + 8, C.K);
  p.rect(sx0, sy0, sw, sh, C.MAG);
  p.rect(sx0 + 2, sy0 + 2, sw - 4, sh - 4, C.MAG_L, (x, y) => y === sy0 + 2 || y === sy0 + 3);
  p.rect(sx0 + 4, sy0 + 4, sw - 8, sh - 8, C.K);
  p.rect(sx0 + 7, sy0 + 7, sw - 14, sh - 14, C.BG0);
  // 灯牌内扫描线
  for (let y = sy0 + 8; y < sy0 + sh - 7; y += 4) p.rect(sx0 + 8, y, sw - 16, 1, C.BG1);
  // 四角青色螺栓
  for (const [bx, by] of [[sx0 + 8, sy0 + 8], [sx0 + sw - 12, sy0 + 8], [sx0 + 8, sy0 + sh - 12], [sx0 + sw - 12, sy0 + sh - 12]]) {
    p.rect(bx, by, 4, 4, C.CYAN); p.rect(bx, by, 2, 2, C.CYAN_L);
  }
  // "21" 大字：scale 8
  {
    const s = 8;
    const tw = textWidth('21', s); // 88
    const tx = 320 - Math.round(tw / 2); // 276
    const ty = 36;
    for (const [dx, dy] of [[-2, 0], [2, 0], [0, -2], [0, 2], [-1, -1], [1, 1], [-1, 1], [1, -1], [-2, -1], [2, 1], [-1, -2], [1, 2], [0, -1], [0, 1], [-1, 0], [1, 0]]) {
      drawText(p, '21', tx + dx, ty + dy, C.K, s);
    }
    glyphPixels('21', tx, ty, s, (px, py, ry) => {
      let col = C.MAG;
      if (ry === 0) col = C.MAG_L;
      else if (ry === 1) col = C.CREAM;
      else if (ry === 6) col = C.MAG_D;
      p.set(px, py, col);
    });
    // 管体横向高光条（CRT 扫描感）
    for (let y = ty; y < ty + 56; y += 8) {
      for (let x = tx; x < tx + tw; x++) {
        const c = p.get(x, y);
        if (c && c[0] === rgb(C.MAG)[0] && y % 16 === 0) p.set(x, y, C.MAG_M);
      }
    }
    // 小字 BUST RELAY
    const small = 'BUST RELAY';
    const sw2 = textWidth(small, 1);
    drawText(p, small, 320 - Math.round(sw2 / 2), 100, C.K, 1);
    drawText(p, small, 320 - Math.round(sw2 / 2), 99, C.CYAN, 1);
  }

  // --- 地面与桌影 ---
  p.rect(0, 203, W, H - 203, C.BG0);
  p.rect(0, 203, W, 2, C.K);
  for (let y = 206; y < 230; y += 2) {
    for (let x = 20; x < 620; x += 2) if ((x * 7 + y * 3) % 23 === 0) p.set(x, y, C.BG2);
  }

  // --- 牌桌（弧形绒面，中央留空） ---
  const TX = 320, TY = 374;
  p.ellipse(TX, TY, 360, 173, C.K);          // 最外描边
  p.ellipse(TX, TY, 357, 170, C.WOOD_D);     // 暗木外沿
  p.ellipse(TX, TY - 3, 353, 166, C.WOOD);   // 木沿
  // 木沿高光（上弧硬边短划）
  for (let a = 0; a < 160; a++) {
    const ang = Math.PI + (a / 159) * Math.PI;
    const x = TX + Math.cos(ang) * 349;
    const y = TY - 4 + Math.sin(ang) * 162;
    if (a % 5 < 3) p.set(x, y, C.GOLD_D);
    if (a % 11 < 2) p.set(x, y - 1, C.GOLD_L);
  }
  p.ellipse(TX, TY - 6, 345, 158, C.GOLD_D); // 金边内圈
  p.ellipse(TX, TY - 9, 337, 150, C.PUR_L);  // 紫色扶手台边
  p.ellipse(TX, TY - 9, 333, 146, C.K);      // 内描边
  p.ellipse(TX, TY - 11, 330, 143, C.FELT);  // 绒面

  // 绒面下缘抖动压暗（色带，不是渐变）
  for (let y = 250; y < 360; y++) {
    for (let x = 0; x < W; x++) {
      const dx = (x + 0.5 - TX) / 330, dy = (y + 0.5 - (TY - 11)) / 143;
      if (dx * dx + dy * dy > 1) continue;
      const t = Math.min(1, Math.max(0, (y - 268) / 96));
      if (bayer(x, y) < t * 0.55) p.set(x, y, C.FELT_D);
    }
  }
  // 绒面织点（稀疏棋盘，离中心留空）
  for (let y = 236; y < 360; y += 6) {
    for (let x = 70 + ((y / 6) % 2) * 3; x < 580; x += 6) {
      const dx = (x - TX) / 310, dy = (y - (TY - 11)) / 132;
      if (dx * dx + dy * dy > 0.9) continue;
      const cx0 = Math.abs(x - TX), cy0 = Math.abs(y - 292);
      if (cx0 < 150 && cy0 < 62) continue; // 中央放牌区保持干净
      p.set(x, y, C.PUR);
    }
  }
  // 绒面青色虚线弧（霓虹装饰线）
  for (let i = 0; i <= 180; i++) {
    const ang = Math.PI + (i / 180) * Math.PI;
    const x = Math.round(TX + Math.cos(ang) * 286);
    const y = Math.round(TY - 11 + Math.sin(ang) * 118);
    if (i % 9 < 4) p.set(x, y, C.CYAN);
    if (i % 9 === 0) p.set(x, y - 1, C.CYAN_D);
  }
  // 绒面两侧花色水印（远离中央）
  const wm = (rowsG, ox, oy, s, color) => {
    rowsG.forEach((r, y) => [...r].forEach((v, x) => {
      if (v === '1' && ((x + y) & 1) === 0) p.rect(ox + x * s, oy + y * s, s, s, color);
    }));
  };
  wm(DIAMOND, 88, 286, 3, C.PUR_L);
  wm(CLUB, 506, 286, 3, C.PUR_L);

  // --- CRT 暗角（抖动） ---
  for (let y = 0; y < 26; y++) for (let x = 0; x < W; x++) {
    const d = Math.min(1, (26 - y) / 26);
    if (bayer(x, y) < d * 0.65) p.set(x, y, C.BG0);
  }
  for (let y = 0; y < 14; y++) for (let x = 0; x < 14; x++) {
    const d = Math.max(0, 1 - Math.hypot(14 - x, 14 - y) / 14);
    if (d > 0.15 && bayer(x, y) < d) p.set(x, y, C.K);
    if (d > 0.15 && bayer(x, y) < d) p.set(W - 1 - x, y, C.K);
  }
  p.save('assets/bg/table.png');
}

/* ================= 7) 标题 logo.png 240x64（透明底） ================= */
{
  const W = 240, H = 64;
  const p = new Pix(W, H);
  // --- 第一行：BUST RELAY，scale 3 ---
  const line1 = 'BUST RELAY';
  const s1 = 3;
  const tw1 = textWidth(line1, s1); // 177
  const x1 = Math.round((W - tw1) / 2); // 32
  const y1 = 5;
  drawTextStyled(p, line1, x1, y1, s1, {
    fill: C.GOLD, hi: C.GOLD_L, lo: C.ORANGE_D, outline: C.K,
    shadow: { color: C.K, dx: 2, dy: 2 }
  });
  // 行内高光小点（奶油白）
  glyphPixels(line1, x1, y1, s1, (px, py, ry) => { if (ry === 0 && (px % 3 === 0)) p.set(px, py, C.CREAM); });

  // --- 第二行：炸弹 + 21 + 火焰 ---
  // 21：scale 4
  const s2 = 4;
  const tw2 = textWidth('21', s2); // 44
  const x2 = 98;
  const y2 = 32;
  drawTextStyled(p, '21', x2, y2, s2, {
    fill: C.CYAN, hi: C.CYAN_L, lo: C.CYAN_D, outline: C.K,
    shadow: { color: C.MAG_D, dx: 2, dy: 2 }
  });
  // 21 顶部奶油高光
  glyphPixels('21', x2, y2, s2, (px, py, ry) => { if (ry === 0) p.set(px, py, C.CREAM); });

  // 炸弹图标（左，22x22）
  const BOMB = [
    '......................',
    '.............KK.......',
    '.............KOKK.....',
    '............KK.KGK....',
    '...........KK...KK....',
    '.......KKKKKK.........',
    '......KGGGGGGK........',
    '.....KKKKKKKKKK.......',
    '....KSSSSSSSSSSK......',
    '...KSSSSSSSSSSSSK.....',
    '...KSSUUUUSSSSSSK.....',
    '..KSSUUUUUUSSSSSSK....',
    '..KSSUUUUSSSSSSSSK....',
    '..KSSSSSSSSSSSSSSK....',
    '..KSSSSSSSSSSSSSSK....',
    '..KSSSSSSSSSSSSSSK....',
    '..KSSSSSSSSSSSSSSK....',
    '...KSSSSSSSSSSSSK.....',
    '...KSSSSSSSSSSSSK.....',
    '....KSSSSSSSSSSK......',
    '.....KKSSSSSSKK.......',
    '.......KKKKKK.........'
  ];
  // 不要圆角加抗锯齿，保持硬边；补全底部描边
  BOMB.forEach((r, i) => { if (r.length !== 22) throw new Error('BOMB row ' + i + ' len ' + r.length); });
  p.stamp(BOMB, { K: C.K, S: C.SLATE, U: C.SLATE_L, G: C.GOLD, O: C.ORANGE }, 66, 36);
  // 炸弹左上高光与引线火花
  p.set(73, 45, C.CYAN_L); p.set(74, 45, C.CYAN_L); p.set(73, 46, C.CYAN);
  p.set(90, 39, C.GOLD_L); p.set(91, 39, C.GOLD_L);
  p.set(94, 35, C.GOLD); p.set(95, 34, C.GOLD_L); p.set(96, 35, C.GOLD); p.set(95, 33, C.ORANGE);

  // 火焰图标（右，16x24）
  const FLAME = [
    '.......KK.......',
    '......KRRK......',
    '.....KRRRRK.....',
    '....KRRORRRK....',
    '....KRROOORRK...',
    '...KRRROOGORRK..',
    '...KRRROGGGORK..',
    '..KRROOGGGGORK..',
    '..KRROGGLLGGORK.',
    '..KRROGLLLLGORK.',
    '..KRROGLLLLGORK.',
    '..KROOGGLLGGORK.',
    '...KROOGGGGORK..',
    '...KRROOGGORRK..',
    '....KROOOOORRK..',
    '....KRRROORRRK..',
    '.....KRRRRRRK...',
    '.....KRRRRRK....',
    '......KRRRK.....',
    '.......KKK......'
  ];
  FLAME.forEach((r, i) => { if (r.length !== 16) throw new Error('FLAME row ' + i + ' len ' + r.length); });
  p.stamp(FLAME, { K: C.K, R: C.RED, O: C.ORANGE, G: C.GOLD, L: C.WHITE }, 152, 38);

  // 零星火花
  const sp = (x, y, c) => { p.set(x, y, C.CREAM); p.set(x - 1, y, c); p.set(x + 1, y, c); p.set(x, y - 1, c); p.set(x, y + 1, c); };
  sp(56, 40, C.CYAN); sp(178, 36, C.GOLD); sp(146, 50, C.MAG); sp(60, 58, C.GOLD);
  p.save('assets/bg/logo.png');
}

/* ================= 8) 特效 transfer.png：8 帧 32x32 ================= */
{
  const F = 8, S = 32;
  const p = new Pix(S * F, S);
  for (let f = 0; f < F; f++) {
    const ox = f * S;
    const bob = [0, -1, 0, 1, 0, -1, 0, 1][f];
    const cx = ox + 20, cy = 16 + bob;
    // 火焰尾（3 层硬边多边形，随帧摆动；朝向右侧，可水平翻转）
    const w0 = Math.sin(f * 0.9) * 4.5;
    const w1 = Math.sin(f * 0.9 + 1.1) * 3.5;
    const w2 = Math.sin(f * 0.9 + 2.2) * 2.5;
    p.polygon([[ox + 1, cy + w0], [cx - 2, cy - 9], [cx - 2, cy + 9]], C.RED_DD);
    p.polygon([[ox + 5, cy + w1], [cx - 1, cy - 7], [cx - 1, cy + 7]], C.RED_D);
    p.polygon([[ox + 9, cy + w2], [cx, cy - 5], [cx, cy + 5]], C.RED);
    p.polygon([[ox + 12, cy + w2 * 0.5], [cx + 1, cy - 3.2], [cx + 1, cy + 3.2]], C.ORANGE);
    // 火球本体：同心硬边色带
    const wob = [0, 1, 0, -1, 0, 1, 0, -1][f];
    p.ellipse(cx, cy, 9.2 + wob * 0.4, 9.2 + wob * 0.4, C.K);
    p.ellipse(cx, cy, 8.3 + wob * 0.4, 8.3 + wob * 0.4, C.RED_DD);
    p.ellipse(cx - 0.5, cy, 7.2 + wob * 0.3, 7.0 + wob * 0.3, C.RED);
    p.ellipse(cx - 1.5, cy, 5.5, 5.2, C.ORANGE);
    p.ellipse(cx - 2.0, cy - 0.5, 3.6, 3.4, C.GOLD);
    p.ellipse(cx - 2.2, cy - 0.8, 2.1 + (f % 2) * 0.3, 2.0 + (f % 2) * 0.3, C.WHITE);
    // 表面火舌纹理（沿左缘的硬齿）
    for (let k = 0; k < 3; k++) {
      const ang = Math.PI * (0.78 + k * 0.22) + Math.sin(f * 1.3 + k) * 0.08;
      const x = cx + Math.cos(ang) * 10.2, y = cy + Math.sin(ang) * 10.2;
      p.set(x, y, C.ORANGE); p.set(x - 1, y, C.GOLD);
    }
    // 飞溅火星：4 颗贴近火焰绕行
    for (let k = 0; k < 4; k++) {
      const ang = (k / 4) * Math.PI * 2 + f * 0.78;
      const sx = Math.round(cx - 2 + Math.cos(ang) * 11.2);
      const sy = Math.round(cy + Math.sin(ang) * 10.8);
      if (sx > ox + 2 && sx < ox + 30 && sy > 2 && sy < 30) {
        const col = k % 2 === 0 ? C.CYAN : C.GOLD;
        p.set(sx, sy, col);
        if (k === (f % 4)) p.set(sx, sy - 1, C.CREAM);
      }
    }
  }
  p.save('assets/fx/transfer.png');
}

/* ================= 9) 特效 bust.png：10 帧 64x64 ================= */
{
  const F = 10, S = 64;
  const p = new Pix(S * F, S);
  const rnd = (n) => {
    let s = (n * 9301 + 49297) % 233280;
    s = (s * s + 233) % 233280;
    return s / 233280;
  };
  // 环形冲击波（按扇区裁剪，硬边断环）
  const arcRing = (cx, cy, r0, r1, c, keep) => {
    for (let y = Math.floor(cy - r1) - 1; y <= Math.ceil(cy + r1) + 1; y++) {
      for (let x = Math.floor(cx - r1) - 1; x <= Math.ceil(cx + r1) + 1; x++) {
        const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
        const d = Math.hypot(dx, dy);
        if (d < r0 || d > r1) continue;
        const a = Math.atan2(dy, dx);
        const seg = Math.floor(((a + Math.PI) / (Math.PI * 2)) * 32);
        if (!keep || keep(seg)) p.set(x, y, c);
      }
    }
  };
  const SHARDS = [C.GOLD, C.CYAN, C.MAG, C.CREAM, C.RED, C.ORANGE, C.GOLD_L];
  const plan = [
    { R: 0, core: 6, ray: 0 },    // 0 起爆闪核
    { R: 10, core: 9, ray: 5 },   // 1 光核 + 短射线
    { R: 17, core: 10, ray: 10 }, // 2 火球 + 冲击波
    { R: 23, core: 8, ray: 6 },   // 3 扩散
    { R: 27, core: 5, ray: 2 },   // 4 环离开中心
    { R: 29, core: 2, ray: 0 },   // 5 空心环
    { R: 30, core: 0, ray: 0 },   // 6 断环
    { R: 30, core: 0, ray: 0 },   // 7 稀疏断环
    { R: 0, core: 0, ray: 0 },    // 8 烟雾消散
    { R: 0, core: 0, ray: 0 }     // 9 余烬
  ];
  for (let f = 0; f < F; f++) {
    const ox = f * S, cx = ox + 32, cy = 32;
    const { R, core, ray } = plan[f];
    const t = f / (F - 1);
    // --- 爆裂射线（帧 1-4） ---
    if (ray > 0) {
      const rays = 14;
      for (let a = 0; a < rays; a++) {
        const ang = (a / rays) * Math.PI * 2 + 0.22;
        const long = a % 2 === 0;
        const r1 = Math.max(core + 3, R * 0.62);
        const r2 = Math.min(30, R + (long ? ray + 6 : ray * 0.55 + 3));
        if (r2 <= r1 + 1) continue;
        const col = long ? C.GOLD_L : (a % 4 === 0 ? C.CYAN : C.GOLD);
        const steps = Math.ceil(r2 - r1);
        for (let k = 0; k <= steps; k++) {
          if (k % 4 === 3) continue;
          const rr = r1 + ((r2 - r1) * k) / steps;
          const x = Math.round(cx + Math.cos(ang) * rr);
          const y = Math.round(cy + Math.sin(ang) * rr);
          p.set(x, y, col);
          if (long && k > steps * 0.58) p.set(x, y, C.GOLD_L);
        }
      }
    }
    // --- 冲击波环（帧 2-7） ---
    if (R > 0 && f >= 2) {
      const keep = f <= 5 ? null : f === 6 ? (s) => (s % 8) < 7 : (s) => (s % 8) < 4;
      const w = f <= 4 ? 4.2 : 3.2;
      arcRing(cx, cy, Math.max(0, R - w), R, C.RED_DD, keep);
      arcRing(cx, cy, Math.max(0, R - w + 0.9), R - 0.8, C.RED, keep);
      if (f <= 4) {
        arcRing(cx, cy, Math.max(0, R - w + 2.0), R - 1.7, C.ORANGE, keep);
        arcRing(cx, cy, Math.max(0, R - w + 3.2), R - 2.8, C.GOLD_L, keep);
      } else if (f === 5) {
        arcRing(cx, cy, Math.max(0, R - w + 2.0), R - 1.7, C.ORANGE, keep);
      }
    }
    // --- 中心火球（帧 0-5） ---
    if (core > 0) {
      if (core >= 4) p.ellipse(cx, cy, core + 2.6, core + 2.6, C.RED_D);
      if (core >= 3) p.ellipse(cx, cy, core + 1.5, core + 1.5, C.RED);
      if (core >= 2) p.ellipse(cx, cy, core + 0.5, core + 0.5, C.ORANGE);
      p.ellipse(cx, cy, core - 0.6, core - 0.6, C.GOLD);
      p.ellipse(cx, cy, Math.max(1.8, core * 0.52), Math.max(1.8, core * 0.52), C.WHITE);
      // 四向星芒：只从火球边缘向外伸出，不贯穿中心
      if (f <= 2) {
        const lim = Math.min(core + 8 + f * 3, 26);
        for (let rr = Math.floor(core + 2); rr <= lim; rr++) {
          const thick = rr <= lim - 4;
          const cArm = rr > lim - 2 ? C.CREAM : C.GOLD_L;
          const w = thick ? 2 : 1;
          const off = thick ? 1 : 0;
          // 上下
          p.rect(cx - off, cy - rr, w, 1, cArm);
          p.rect(cx - off, cy + rr, w, 1, cArm);
          // 左右
          p.rect(cx - rr, cy - off, 1, w, cArm);
          p.rect(cx + rr, cy - off, 1, w, cArm);
        }
      }
    }
    // --- 烟雾团（帧 4-9：实心团块，逐帧缩小散开） ---
    if (f >= 4) {
      const k = f - 4;
      const rr0 = 6.4 - k * 0.85;
      const dist = 2.2 + k * 1.7;
      const angles = [0.5, 1.45, 2.5, 3.45, 4.5, 5.55];
      for (let i = 0; i < angles.length; i++) {
        if (k >= 4 && i % 2 === 1) continue;
        if (k >= 5 && i % 3 !== 0) continue;
        const rr = rr0 * (i % 2 === 0 ? 1 : 0.86);
        const px = Math.round(cx + Math.cos(angles[i]) * dist * 0.7);
        const py = Math.round(cy + Math.sin(angles[i]) * dist * 0.55 - k * 1.1);
        p.ellipse(px, py, rr + 1.0, (rr + 1.0) * 0.84, C.SMOKE_D);
        p.ellipse(px - 0.5, py - 0.5, rr, rr * 0.82, C.SMOKE);
        if (rr >= 3) p.ellipse(px - rr * 0.3, py - rr * 0.35, rr * 0.42, rr * 0.32, C.SLATE_L);
      }
    }
    // --- 飞散碎片（帧 1-8） ---
    if (f >= 1 && f <= 8) {
      const count = 12;
      for (let k = 0; k < count; k++) {
        const ang = rnd(k * 7 + 3) * Math.PI * 2;
        const sp = 0.5 + rnd(k * 11 + 5) * 0.5;
        const d = 8 + (f - 1) * 2.8 * sp;
        if (d > 29) continue;
        const x = Math.round(cx + Math.cos(ang) * d);
        const y = Math.round(cy + Math.sin(ang) * d + t * t * 4);
        if (x < 3 || x > 60 || y < 3 || y > 60) continue;
        if (f >= 7 && (k + f) % 2 === 0) continue;
        if (f === 8 && k % 3 !== 0) continue;
        const col = SHARDS[k % SHARDS.length];
        if (f <= 4) {
          p.rect(x, y, 2, 2, col);
          p.set(x, y, C.CREAM);
        } else {
          p.set(x, y, col);
        }
      }
    }
    // --- 中央余烬（帧 8-9） ---
    if (f >= 8) {
      const cpx = cx + (f === 8 ? 0 : 1);
      p.rect(cpx - 1, 31, 2, 2, C.RED);
      p.set(cpx - 1, 31, C.GOLD);
      if (f === 8) { p.set(cpx - 3, 29, C.ORANGE); p.set(cpx + 2, 33, C.RED); }
    }
  }
  p.save('assets/fx/bust.png');
}

/* ================= 10) 特效 win.png：8 帧 64x64 ================= */
{
  const F = 8, S = 64;
  const p = new Pix(S * F, S);
  const rnd = (n) => {
    let s = (n * 7919 + 104729) % 233280;
    s = (s * s + 97) % 233280;
    return s / 233280;
  };
  const COLS = [C.GOLD, C.CYAN, C.MAG, C.CREAM, C.GREEN, C.RED, C.GOLD_L, C.CYAN_L, C.MAG_L];
  const N = 24;
  for (let f = 0; f < F; f++) {
    const ox = f * S, cx = ox + 32, cy = 32;
    const t = f / (F - 1);
    // --- 中心星芒（脉动，硬边） ---
    const starR = [2, 5, 9, 7, 4, 8, 6, 3][f];
    if (f <= 6) {
      // 斜向细光芒
      for (let k = 1; k <= starR; k++) {
        p.set(cx + k, cy + k, C.GOLD_L); p.set(cx - k, cy - k, C.GOLD_L);
        p.set(cx + k, cy - k, C.GOLD); p.set(cx - k, cy + k, C.GOLD);
      }
      // 十字主星
      p.rect(cx - 1, cy - starR, 2, starR * 2, C.WHITE);
      p.rect(cx - starR, cy - 1, starR * 2, 2, C.WHITE);
      // 金边外圈（硬边）
      const ringR = Math.max(3, starR + 2);
      p.ring(cx, cy, ringR, ringR, 1.2, C.GOLD, (x, y) => ((x + y) & 1) === 0);
      p.ellipse(cx, cy, Math.min(3, starR * 0.6), Math.min(3, starR * 0.6), C.GOLD_L);
      p.rect(cx - 1, cy - 1, 2, 2, C.WHITE);
    }
    // --- 放射光线（稀疏散点） ---
    for (let a = 0; a < 12; a++) {
      const ang = (a / 12) * Math.PI * 2 + 0.26;
      const r1 = 8 + t * 4, r2 = 12 + t * 16;
      const col = a % 3 === 0 ? C.CYAN : a % 3 === 1 ? C.GOLD : C.MAG;
      for (let rr = r1; rr <= r2; rr += 1) {
        if (f > 4 && Math.round(rr) % 2 === 0) continue;
        const x = Math.round(cx + Math.cos(ang) * rr);
        const y = Math.round(cy + Math.sin(ang) * rr);
        if (x > ox + 1 && x < ox + 62 && y > 1 && y < 62) p.set(x, y, col);
      }
    }
    // --- 彩带 + 金币 ---
    for (let k = 0; k < N; k++) {
      const ang = (k / N) * Math.PI * 2 + rnd(k + 1) * 0.5;
      const speed = 0.45 + rnd(k * 3 + 2) * 0.55;
      const dist = 4 + t * 20 * speed;
      const x = Math.round(cx + Math.cos(ang) * dist);
      const y = Math.round(cy + Math.sin(ang) * dist * 0.9 + t * t * 6 * speed);
      if (x < ox + 2 || x > ox + 61 || y < 2 || y > 61) continue;
      const col = COLS[k % COLS.length];
      if (k % 6 === 0) {
        // 小金币：2x2 金色 + 高光 + 深色边
        p.rect(x, y, 4, 4, C.K);
        p.rect(x + 1, y, 2, 4, C.GOLD);
        p.rect(x, y + 1, 4, 2, C.GOLD);
        p.set(x + 1, y + 1, C.GOLD_L);
        p.set(x + 3, y + 3, C.GOLD_D);
      } else {
        // 彩带：按帧旋转形状
        const shape = (k + f) % 4;
        if (shape === 0) p.rect(x, y, 2, 2, col);
        else if (shape === 1) p.rect(x, y, 4, 2, col);
        else if (shape === 2) p.rect(x, y, 2, 4, col);
        else { p.rect(x, y, 2, 2, col); p.set(x + 2, y + 2, col); p.set(x - 1, y - 1, col); }
        // 左上高光像素
        p.set(x, y, k % 2 ? C.CREAM : col);
      }
    }
    // --- 四角小星 ---
    for (const [sx, sy, c] of [[6, 8, C.CYAN], [57, 10, C.GOLD], [8, 55, C.MAG], [56, 54, C.CYAN]]) {
      if ((f + sx) % 3 !== 0) {
        p.set(ox + sx, sy, C.CREAM); p.set(ox + sx - 1, sy, c); p.set(ox + sx + 1, sy, c);
        p.set(ox + sx, sy - 1, c); p.set(ox + sx, sy + 1, c);
      }
    }
  }
  p.save('assets/fx/win.png');
}

console.log('All pure-pixel assets generated.');
