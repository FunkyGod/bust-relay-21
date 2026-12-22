/**
 * 零依赖 PNG 解码与纯像素素材审计（Node 内置 zlib）
 * 输出 JSON：尺寸、colorType、alpha 分布、颜色数量、是否有半透明/平滑抗锯齿痕迹。
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '../..');

export function decodePNG(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('not PNG');
  let off = 8;
  let width = 0, height = 0, bitDepth = 0, colorType = 0, interlace = 0;
  const idat = [];
  let palette = null;
  let trns = null;
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      interlace = data[12];
    } else if (type === 'IDAT') idat.push(data);
    else if (type === 'PLTE') palette = data;
    else if (type === 'tRNS') trns = data;
    else if (type === 'IEND') break;
    off += 12 + len;
  }
  if (bitDepth !== 8 || interlace !== 0) throw new Error(`unsupported bitDepth=${bitDepth} interlace=${interlace}`);
  const bpp = colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 0 ? 1 : colorType === 4 ? 2 : colorType === 3 ? 1 : 0;
  if (!bpp) throw new Error(`unsupported colorType=${colorType}`);
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * bpp;
  const out = Buffer.alloc(stride * height);
  let pos = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[pos++];
    const row = raw.subarray(pos, pos + stride); pos += stride;
    const prev = y > 0 ? out.subarray((y - 1) * stride, y * stride) : null;
    const cur = out.subarray(y * stride, (y + 1) * stride);
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? cur[x - bpp] : 0;
      const b = prev ? prev[x] : 0;
      const c = prev && x >= bpp ? prev[x - bpp] : 0;
      let v = row[x];
      if (filter === 1) v = (v + a) & 255;
      else if (filter === 2) v = (v + b) & 255;
      else if (filter === 3) v = (v + ((a + b) >> 1)) & 255;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        const pr = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        v = (v + pr) & 255;
      }
      cur[x] = v;
    }
  }
  const pixels = [];
  for (let i = 0; i < width * height; i++) {
    const base = i * bpp;
    let r, g, b, a = 255;
    if (colorType === 6) { r = out[base]; g = out[base + 1]; b = out[base + 2]; a = out[base + 3]; }
    else if (colorType === 2) { r = out[base]; g = out[base + 1]; b = out[base + 2]; }
    else if (colorType === 0) { r = g = b = out[base]; }
    else if (colorType === 4) { r = g = b = out[base]; a = out[base + 1]; }
    else if (colorType === 3) {
      const pi = out[base] * 3;
      r = palette[pi]; g = palette[pi + 1]; b = palette[pi + 2];
      if (trns && out[base] < trns.length) a = trns[out[base]];
    }
    pixels.push([r, g, b, a]);
  }
  return { width, height, bitDepth, colorType, interlace, pixels };
}

export function auditPng(file) {
  const buf = fs.readFileSync(file);
  const img = decodePNG(buf);
  const alphaBuckets = new Map();
  const colors = new Map();
  let nonOpaque = 0, semi = 0;
  for (const [r, g, b, a] of img.pixels) {
    alphaBuckets.set(a, (alphaBuckets.get(a) || 0) + 1);
    if (a !== 255) nonOpaque++;
    if (a !== 0 && a !== 255) semi++;
    if (a > 0) {
      const hex = '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
      colors.set(hex, (colors.get(hex) || 0) + 1);
    }
  }
  const sortedColors = [...colors.entries()].sort((a, b) => b[1] - a[1]);
  return {
    file: path.relative(ROOT, file).replace(/\\/g, '/'),
    width: img.width,
    height: img.height,
    colorType: img.colorType,
    alphaValues: [...alphaBuckets.entries()].sort((a, b) => a[0] - b[0]).map(([a, n]) => ({ a, n })),
    semiTransparentPixels: semi,
    nonOpaquePixels: nonOpaque,
    uniqueOpaqueColors: colors.size,
    topColors: sortedColors.slice(0, 12).map(([hex, n]) => ({ hex, n })),
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const roots = ['assets'];
  const files = [];
  const walk = (dir) => {
    for (const name of fs.readdirSync(dir)) {
      const p = path.join(dir, name);
      const st = fs.statSync(p);
      if (st.isDirectory()) walk(p);
      else if (name.toLowerCase().endsWith('.png')) files.push(p);
    }
  };
  for (const r of roots) walk(path.join(ROOT, r));
  files.sort();
  const results = files.map(auditPng);
  console.log(JSON.stringify(results, null, 2));
}
