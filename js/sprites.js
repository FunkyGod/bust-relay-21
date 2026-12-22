/*
 * PixelSprites —— JS Canvas 程序化像素素材（硬边、有限调色板、nearest-neighbor）
 * 用于：对手头像（小呆/老K/读心者）、筹码、转嫁令牌、眼睛图标、箭头特效、牌桌/舞台背景、
 *       缺失图片时的降级卡面/头像。
 * 不依赖任何外部库；所有图形按像素格（grid）生成后整数倍放大。
 */
(function (root) {
  'use strict';

  if (typeof document === 'undefined') {
    // Node 环境仅做语法/占位导出，不生成任何图像
    if (typeof module === 'object' && module.exports) module.exports = {};
    return;
  }

  // GDD §10 限定调色板
  var PALETTE = {
    o: '#12071f', // 深底 / 描边
    d: '#1a0b2e', // 深紫底
    p: '#3a1c5c', // 紫
    c: '#3fe0ff', // 霓虹青
    m: '#ff4d9d', // 品红
    g: '#ffd447', // 金
    w: '#f4efe1', // 奶白
    r: '#ff4d6d', // 红
    t: '#2ee6a8'  // 青绿
  };

  var DIGITS_3X5 = {
    '0': ['###', '#.#', '#.#', '#.#', '###'],
    '1': ['.#.', '##.', '.#.', '.#.', '###'],
    '2': ['###', '..#', '###', '#..', '###'],
    '3': ['###', '..#', '###', '..#', '###'],
    '4': ['#.#', '#.#', '###', '..#', '..#'],
    '5': ['###', '#..', '###', '..#', '###'],
    '6': ['###', '#..', '###', '#.#', '###'],
    '7': ['###', '..#', '..#', '..#', '..#'],
    '8': ['###', '#.#', '###', '#.#', '###'],
    '9': ['###', '#.#', '###', '..#', '###']
  };

  function makeCanvas(w, h) {
    var c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    var ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    return c;
  }

  /* ---------- 像素格工具 ---------- */

  function grid(w, h) {
    var g = [];
    for (var y = 0; y < h; y++) {
      var row = [];
      for (var x = 0; x < w; x++) row.push('.');
      g.push(row);
    }
    return g;
  }

  function px(g, x, y, c) {
    x = Math.round(x); y = Math.round(y);
    if (y >= 0 && y < g.length && x >= 0 && x < g[0].length) g[y][x] = c;
  }

  function rect(g, x, y, w, h, c) {
    for (var j = 0; j < h; j++) for (var i = 0; i < w; i++) px(g, x + i, y + j, c);
  }

  function ell(g, cx, cy, rx, ry, c) {
    for (var y = 0; y < g.length; y++) {
      for (var x = 0; x < g[0].length; x++) {
        var dx = (x + 0.5 - cx) / rx;
        var dy = (y + 0.5 - cy) / ry;
        if (dx * dx + dy * dy <= 1) px(g, x, y, c);
      }
    }
  }

  // 给所有非透明像素外圈描 1px 硬边
  function outline(g, c) {
    var h = g.length, w = g[0].length;
    var add = [];
    for (var y = 0; y < h; y++) {
      for (var x = 0; x < w; x++) {
        if (g[y][x] !== '.') continue;
        var n = false;
        var dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
        for (var k = 0; k < 4; k++) {
          var nx = x + dirs[k][0], ny = y + dirs[k][1];
          if (nx >= 0 && ny >= 0 && nx < w && ny < h) {
            var v = g[ny][nx];
            if (v !== '.' && v !== c) { n = true; break; }
          }
        }
        if (n) add.push([x, y]);
      }
    }
    for (var i = 0; i < add.length; i++) g[add[i][1]][add[i][0]] = c;
  }

  function gridToCanvas(g, scale, keyMap) {
    scale = scale || 1;
    var h = g.length, w = g[0].length;
    var cv = makeCanvas(w * scale, h * scale);
    var ctx = cv.getContext('2d');
    var map = keyMap || PALETTE;
    for (var y = 0; y < h; y++) {
      for (var x = 0; x < w; x++) {
        var ch = g[y][x];
        if (ch === '.' || !map[ch]) continue;
        ctx.fillStyle = map[ch];
        ctx.fillRect(x * scale, y * scale, scale, scale);
      }
    }
    return cv;
  }

  function drawDigits(ctx, text, x, y, color, scale) {
    scale = scale || 1;
    ctx.fillStyle = color || PALETTE.w;
    var cx = x;
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (ch === ' ') { cx += 2 * scale; continue; }
      var glyph = DIGITS_3X5[ch];
      if (!glyph) { cx += 3 * scale; continue; }
      for (var gy = 0; gy < 5; gy++) {
        for (var gx = 0; gx < 3; gx++) {
          if (glyph[gy][gx] === '#') ctx.fillRect(cx + gx * scale, y + gy * scale, scale, scale);
        }
      }
      cx += 4 * scale;
    }
  }

  function textWidth3(text, scale) {
    scale = scale || 1;
    var w = 0;
    for (var i = 0; i < text.length; i++) w += (text[i] === ' ' ? 2 : 4) * scale;
    return w - scale;
  }

  /* ---------- 筹码 ---------- */

  function makeChip(label, rimKey, notchKey) {
    var g = grid(16, 16);
    for (var y = 0; y < 16; y++) {
      for (var x = 0; x < 16; x++) {
        var dx = x + 0.5 - 8, dy = y + 0.5 - 8;
        var d2 = dx * dx + dy * dy;
        if (d2 > 60) continue;
        if (d2 > 48) { g[y][x] = 'o'; continue; }
        if (d2 > 27) {
          // 筹码边缘：上下左右四处奶白刻度
          var notch = Math.abs(dx) < 1.5 || Math.abs(dy) < 1.5;
          g[y][x] = notch ? notchKey : rimKey;
        } else {
          g[y][x] = 'o';
        }
      }
    }
    // 内部高光弧（左上）
    px(g, 4, 4, rimKey); px(g, 5, 3, rimKey); px(g, 3, 5, rimKey);
    // 中心底色略浅一圈（抖动）
    for (var yy = 6; yy <= 9; yy++) for (var xx = 6; xx <= 9; xx++) if (g[yy][xx] === 'o') g[yy][xx] = 'd';
    var cv = gridToCanvas(g, 1);
    var ctx = cv.getContext('2d');
    var tw = textWidth3(label, 1);
    var tx = Math.round((16 - tw) / 2);
    // 文字硬阴影 + 亮字
    drawDigits(ctx, label, tx + 1, 7, PALETTE.o, 1);
    drawDigits(ctx, label, tx, 6, PALETTE.w, 1);
    return cv;
  }

  /* ---------- 图标 / 令牌 ---------- */

  function makeToken(on) {
    var rows = [
      '.....gg.....',
      '....gggg....',
      '...gggggg...',
      '...ggmmgg...',
      '..gggmmggg..',
      '.ggggmmgggg.',
      '.gggmmmmggg.',
      '..ggmmmmgg..',
      '..gggmmggg..',
      '...gggggg...',
      '....gggg....',
      '.....gg.....'
    ];
    var g = grid(12, 12);
    for (var y = 0; y < rows.length; y++) {
      for (var x = 0; x < rows[y].length; x++) {
        var ch = rows[y][x];
        if (ch === '.') continue;
        if (!on) ch = ch === 'g' ? 'p' : 'd';
        g[y][x] = ch;
      }
    }
    if (on) {
      // 一点奶白高光
      px(g, 4, 4, 'w');
      px(g, 3, 5, 'w');
    }
    return gridToCanvas(g, 1);
  }

  function makeEye() {
    var rows = [
      '..oooooooo..',
      '.owwwwwwwwo.',
      'owwwccccwwwo',
      'owwccddccwwo',
      'owwwccccwwwo',
      '.owwwwwwwwo.',
      '..oooooooo..'
    ];
    var g = grid(12, 7);
    for (var y = 0; y < rows.length; y++) {
      for (var x = 0; x < rows[y].length; x++) {
        if (rows[y][x] !== '.') g[y][x] = rows[y][x];
      }
    }
    return gridToCanvas(g, 1);
  }

  function makeArrow() {
    var rows = [
      '....................',
      '......ooooooo.......',
      '....oogggggggooo....',
      '..oogggggmmmmgggoo..',
      'ooggggggmmmmmmgggggo',
      'ogggggggmmmmmmgggggo',
      'ooggggggmmmmmmgggggo',
      '..oogggggmmmmgggoo..',
      '....oogggggggooo....',
      '......ooooooo.......'
    ];
    var g = grid(20, 10);
    for (var y = 0; y < rows.length; y++) {
      for (var x = 0; x < rows[y].length; x++) {
        if (rows[y][x] !== '.') g[y][x] = rows[y][x];
      }
    }
    return gridToCanvas(g, 1);
  }

  function makeMiniCardBack() {
    var g = grid(32, 48);
    rect(g, 0, 0, 32, 48, 'w');
    rect(g, 2, 2, 28, 44, 'd');
    // 像素阶梯内框
    for (var i = 0; i < 28; i++) {
      px(g, 2 + i, 2, 'p'); px(g, 2 + i, 45, 'p');
    }
    for (var j = 0; j < 44; j++) {
      px(g, 2, 2 + j, 'p'); px(g, 29, 2 + j, 'p');
    }
    rect(g, 4, 4, 24, 40, 'o');
    // 菱形格纹（抖动）
    for (var y = 5; y < 43; y++) {
      for (var x = 5; x < 27; x++) {
        var v = (x + y) % 6;
        var u = Math.abs(x - 15.5) + Math.abs(y - 23.5);
        if (v === 0) px(g, x, y, 'p');
        if (u < 5) px(g, x, y, ((x + y) % 2 === 0) ? 'c' : 'm');
      }
    }
    // 中心菱形
    for (var yy = 12; yy < 36; yy++) {
      for (var xx = 8; xx < 24; xx++) {
        var d = Math.abs(xx - 15.5) + Math.abs(yy - 23.5);
        if (d < 5.5) px(g, xx, yy, d < 2.5 ? 'g' : 'm');
        else if (d < 8.5) px(g, xx, yy, 'd');
        else if (d < 10.5) px(g, xx, yy, 'p');
      }
    }
    return gridToCanvas(g, 1);
  }

  /* ---------- 三名对手头像（22×24 像素格 → 2 倍 = 44×48） ---------- */

  function makeAvatarEasy() {
    var g = grid(22, 24);
    // 耳朵
    ell(g, 4.5, 5.5, 2.6, 2.8, 't'); ell(g, 17.5, 5.5, 2.6, 2.8, 't');
    ell(g, 4.5, 6, 1.2, 1.4, 'm'); ell(g, 17.5, 6, 1.2, 1.4, 'm');
    // 脑袋
    ell(g, 11, 13, 8.2, 8.8, 't');
    // 肚皮 / 嘴套
    ell(g, 11, 17.5, 5.2, 3.4, 'w');
    // 呆呆的大眼睛
    ell(g, 7.6, 11, 2.2, 2.2, 'w'); ell(g, 14.4, 11, 2.2, 2.2, 'w');
    rect(g, 7, 11, 2, 2, 'o'); rect(g, 14, 11, 2, 2, 'o');
    px(g, 7, 11, 'w'); px(g, 14, 11, 'w');
    // 鼻子 + 嘴 + 舌头
    rect(g, 10, 15, 2, 1, 'o');
    px(g, 9, 16, 'o'); px(g, 10, 16, 'o'); px(g, 11, 16, 'o'); px(g, 12, 16, 'o');
    rect(g, 10, 17, 2, 2, 'm');
    // 腮红
    rect(g, 4, 14, 2, 1, 'm'); rect(g, 16, 14, 2, 1, 'm');
    outline(g, 'o');
    return gridToCanvas(g, 2);
  }

  function makeAvatarMedium() {
    var g = grid(22, 24);
    // 尖耳朵
    for (var y = 3; y <= 9; y++) {
      var half = Math.floor((y - 2) / 2);
      for (var x = 4 - half; x <= 4 + half; x++) px(g, x, y, 'p');
      for (var x2 = 17 - half; x2 <= 17 + half; x2++) px(g, x2, y, 'p');
    }
    for (var y2 = 5; y2 <= 8; y2++) {
      var half2 = Math.floor((y2 - 5) / 2);
      for (var x3 = 4 - half2; x3 <= 4 + half2; x3++) px(g, x3, y2, 'm');
      for (var x4 = 17 - half2; x4 <= 17 + half2; x4++) px(g, x4, y2, 'm');
    }
    // 头
    ell(g, 11, 14, 8.2, 8.2, 'p');
    // 脸侧毛
    rect(g, 2, 15, 2, 2, 'p'); rect(g, 18, 15, 2, 2, 'p');
    // 嘴套
    ell(g, 11, 17.5, 5.6, 4.2, 'w');
    // 眼睛（青色瞳孔）与浓眉
    rect(g, 6, 12, 3, 2, 'w'); rect(g, 13, 12, 3, 2, 'w');
    rect(g, 7, 12, 2, 2, 'c'); rect(g, 13, 12, 2, 2, 'c');
    px(g, 8, 13, 'o'); px(g, 13, 13, 'o');
    rect(g, 6, 11, 4, 1, 'o'); rect(g, 12, 11, 4, 1, 'o');
    // 鼻子和嘴
    rect(g, 10, 16, 2, 2, 'o');
    px(g, 9, 18, 'o'); px(g, 10, 18, 'o'); px(g, 11, 18, 'o'); px(g, 12, 18, 'o');
    // 脸颊上的青色伤疤
    px(g, 16, 15, 'c'); px(g, 16, 16, 'c'); px(g, 17, 17, 'c');
    outline(g, 'o');
    // 金冠（覆盖在头上，手动描边）
    var crown = grid(22, 24);
    rect(crown, 5, 2, 12, 2, 'g');
    rect(crown, 5, 1, 2, 1, 'g'); rect(crown, 10, 0, 2, 2, 'g'); rect(crown, 15, 1, 2, 1, 'g');
    px(crown, 10, 2, 'r'); px(crown, 11, 2, 'r'); px(crown, 11, 1, 'r');
    outline(crown, 'o');
    for (var yy = 0; yy < 24; yy++) {
      for (var xx = 0; xx < 22; xx++) {
        if (crown[yy][xx] === '.') continue;
        if (crown[yy][xx] === 'o' && g[yy][xx] !== '.') continue;
        g[yy][xx] = crown[yy][xx];
      }
    }
    return gridToCanvas(g, 2);
  }

  function makeAvatarHard() {
    var g = grid(22, 24);
    // 兜帽斗篷
    ell(g, 11, 13.5, 9, 10, 'p');
    ell(g, 11, 22, 8.5, 3, 'p');
    // 帽内暗影
    ell(g, 11, 14.5, 6.2, 6.6, 'd');
    // 额头第三只眼
    ell(g, 11, 8.2, 3.2, 2.4, 'g');
    ell(g, 11, 8.2, 2.2, 1.6, 'c');
    rect(g, 10, 8, 2, 1, 'o');
    px(g, 10, 7, 'w'); px(g, 11, 7, 'w');
    // 两只发光的品红眼睛
    rect(g, 7, 14, 2, 2, 'm'); rect(g, 13, 14, 2, 2, 'm');
    px(g, 7, 14, 'c'); px(g, 14, 14, 'c');
    // 嘴
    rect(g, 9, 18, 4, 1, 'p');
    // 青色滚边
    var trim = [[5, 8], [4, 11], [4, 13], [5, 17], [7, 20], [10, 22], [13, 22], [16, 20], [18, 17], [19, 13], [19, 11], [18, 8], [16, 6], [13, 4], [9, 4], [6, 6]];
    for (var i = 0; i < trim.length; i++) px(g, trim[i][0], trim[i][1], 'c');
    // 星屑
    px(g, 3, 5, 'g'); px(g, 19, 4, 'm'); px(g, 20, 19, 'g'); px(g, 2, 18, 'm');
    outline(g, 'o');
    return gridToCanvas(g, 2);
  }

  // 当 player-cat / dealer-fox 图片缺失时的像素占位头像（44×48）
  function makeFallbackPortrait(kind) {
    var g = grid(22, 24);
    var body = kind === 'player' ? 'w' : 'm';
    var ear = kind === 'player' ? 'c' : 'g';
    // 耳朵
    for (var y = 3; y <= 8; y++) {
      var half = Math.floor((y - 2) / 2);
      for (var x = 4 - half; x <= 4 + half; x++) px(g, x, y, body);
      for (var x2 = 17 - half; x2 <= 17 + half; x2++) px(g, x2, y, body);
    }
    ell(g, 11, 14, 8, 8, body);
    ell(g, 11, 18, 5, 3.5, kind === 'player' ? 'w' : 'w');
    rect(g, 7, 12, 2, 2, 'o'); rect(g, 13, 12, 2, 2, 'o');
    px(g, 7, 12, ear); px(g, 13, 12, ear);
    rect(g, 10, 16, 2, 1, 'o');
    px(g, 6, 17, 'c'); px(g, 15, 17, 'c');
    outline(g, 'o');
    return gridToCanvas(g, 2);
  }

  /* ---------- 背景 ---------- */

  function drawTableBg(cv) {
    var w = cv.width, h = cv.height;
    var ctx = cv.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, w, h);

    // 外框：深底 + 阶梯切角
    ctx.fillStyle = PALETTE.o;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = PALETTE.p;
    pixelSteppedRect(ctx, 0, 0, w, h, 4, 3);

    // 桌面内层
    ctx.fillStyle = PALETTE.d;
    pixelSteppedRect(ctx, 3, 3, w - 6, h - 6, 5, 4);

    // 内层深色凹槽
    ctx.fillStyle = PALETTE.o;
    pixelSteppedRect(ctx, 5, 5, w - 10, h - 10, 3, 2);
    ctx.fillStyle = PALETTE.d;
    pixelSteppedRect(ctx, 6, 6, w - 12, h - 12, 3, 2);

    // 抖动纹理（稀疏 2×1 像素点）
    ctx.fillStyle = PALETTE.p;
    for (var y = 9; y < h - 9; y += 4) {
      for (var x = 9 + ((y / 4) % 2) * 4; x < w - 9; x += 8) {
        ctx.fillRect(x, y, 2, 1);
      }
    }
    // 内圈虚线（色带）
    ctx.fillStyle = PALETTE.p;
    for (var x2 = 22; x2 < w - 22; x2 += 6) {
      if (x2 % 12 === 4) continue;
      ctx.fillRect(x2, 10, 4, 1);
      ctx.fillRect(x2, h - 11, 4, 1);
    }
    for (var y2 = 22; y2 < h - 22; y2 += 6) {
      ctx.fillRect(10, y2, 1, 4);
      ctx.fillRect(w - 11, y2, 1, 4);
    }
    // 左右金色 / 青色像素饰钉
    ctx.fillStyle = PALETTE.g;
    ctx.fillRect(14, 16, 2, 2); ctx.fillRect(14, h - 18, 2, 2);
    ctx.fillRect(w - 16, 16, 2, 2); ctx.fillRect(w - 16, h - 18, 2, 2);
    ctx.fillStyle = PALETTE.c;
    ctx.fillRect(w - 16, 16, 1, 1); ctx.fillRect(14, 16, 1, 1);

    // 左右两侧向内渐暗的像素抖动带
    ctx.fillStyle = PALETTE.o;
    for (var yy = 8; yy < h - 8; yy++) {
      var depthL = (yy < 18 || yy > h - 19) ? 0 : 2;
      for (var dxx = 0; dxx < depthL; dxx++) {
        if ((yy + dxx) % 2 === 0) ctx.fillRect(8 + dxx, yy, 1, 1);
      }
    }
  }

  function pixelSteppedRect(ctx, x, y, w, h, cut, step) {
    step = step || 1;
    // 每个角用阶梯切掉 cut 像素
    var steps = Math.ceil(cut / step);
    for (var i = 0; i < steps; i++) {
      var off = cut - i * step;
      if (off <= 0) break;
      var sw = (i + 1) * step;
      ctx.fillRect(x + off, y + i * step, w - off * 2, step);
      // 中间整段
    }
    ctx.fillRect(x, y + cut, w, h - cut * 2);
  }

  function drawStageBg(cv) {
    var w = cv.width, h = cv.height;
    var ctx = cv.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = PALETTE.d;
    ctx.fillRect(0, 0, w, h);

    // 抖动色带：顶部与底部偏深
    ctx.fillStyle = PALETTE.o;
    for (var y = 0; y < h; y++) {
      var edge = Math.min(y, h - 1 - y);
      var density = edge < 60 ? Math.floor((60 - edge) / 10) : 0;
      if (!density) continue;
      for (var x = (y % 2) * 2; x < w; x += 4) {
        if (((x >> 2) + (y >> 1)) % 2 === 0) ctx.fillRect(x, y, 2, 2);
      }
    }

    // 稀疏星点（确定性伪随机）
    var seed = 20241221;
    function rnd() {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    }
    for (var i = 0; i < 90; i++) {
      var sx = Math.floor(rnd() * w), sy = Math.floor(rnd() * h);
      var pick = rnd();
      ctx.fillStyle = pick < 0.62 ? PALETTE.p : pick < 0.82 ? PALETTE.o : pick < 0.93 ? PALETTE.c : PALETTE.m;
      ctx.fillRect(sx, sy, 1, 1);
    }

    // 大块像素棋盘暗纹（只在外围）
    ctx.fillStyle = PALETTE.o;
    for (var by = 0; by < h; by += 16) {
      for (var bx = 0; bx < w; bx += 16) {
        if (((bx + by) / 16) % 2 === 0) {
          ctx.fillRect(bx, by, 2, 2);
          ctx.fillRect(bx + 8, by + 8, 2, 2);
        }
      }
    }
  }

  /* ---------- 缺失卡面的降级卡面 ---------- */

  function cardFaceDataURL(card) {
    var cv = makeCanvas(32, 48);
    var ctx = cv.getContext('2d');
    var red = card.suit === 'h' || card.suit === 'd';
    var ink = red ? PALETTE.r : PALETTE.w;
    ctx.fillStyle = PALETTE.w;
    ctx.fillRect(0, 0, 32, 48);
    ctx.fillStyle = PALETTE.o;
    ctx.fillRect(0, 0, 32, 1); ctx.fillRect(0, 47, 32, 1);
    ctx.fillRect(0, 0, 1, 48); ctx.fillRect(31, 0, 1, 48);
    // 内框
    ctx.fillStyle = PALETTE.p;
    ctx.fillRect(2, 2, 28, 1); ctx.fillRect(2, 45, 28, 1);
    ctx.fillRect(2, 2, 1, 44); ctx.fillRect(29, 2, 1, 44);
    // 大号花色块
    ctx.fillStyle = ink;
    var sym = card.suit;
    var suitMap = {
      h: ['.#.#.', '#####', '#####', '.###.', '..#..'],
      d: ['..#..', '.###.', '#####', '.###.', '..#..'],
      s: ['..#..', '.###.', '#####', '#####', '#.#.#'],
      c: ['..#..', '.###.', '##.##', '.###.', '..#..']
    };
    var m = suitMap[sym] || suitMap.s;
    for (var gy = 0; gy < 5; gy++) {
      for (var gx = 0; gx < 5; gx++) {
        if (m[gy][gx] === '#') ctx.fillRect(11 + gx * 2, 18 + gy * 2, 2, 2);
      }
    }
    // 角标
    var label = card.rank === '10' ? '10' : card.rank;
    if (DIGITS_3X5[label]) {
      drawDigits(ctx, label, 4, 4, ink, 1);
      ctx.save();
      ctx.translate(28, 44);
      ctx.rotate(Math.PI);
      drawDigits(ctx, label, 0, 0, ink, 1);
      ctx.restore();
    } else {
      ctx.fillStyle = ink;
      ctx.font = 'bold 10px monospace';
      ctx.textBaseline = 'top';
      ctx.fillText(card.rank, 4, 4);
    }
    return cv.toDataURL('image/png');
  }

  // 顶栏 16×16 小图标：金边像素黑桃（比 3×5 数字筹码更易辨认）
  function makeLogoMini() {
    var rows = [
      '................',
      '.......oo.......',
      '......oooo......',
      '.....ogwwgo.....',
      '....oggwwggo....',
      '...oggggggggo...',
      '..oggggggggggo..',
      '.oggggggggggggo.',
      'oggggggggggggggo',
      'oggggggggggggggo',
      '.oggggggggggggo.',
      '..ooggggggggoo..',
      '...oooggggooo...',
      '.....oggggo.....',
      '....ooggggoo....',
      '...oggggggggo...'
    ];
    var g = grid(16, 16);
    for (var y = 0; y < 16; y++) {
      for (var x = 0; x < 16; x++) {
        var ch = rows[y][x];
        if (ch && ch !== '.') g[y][x] = ch;
      }
    }
    return gridToCanvas(g, 1);
  }

  /* ---------- 缓存与导出 ---------- */

  var cache = {};
  var builders = {
    tokenOn: function () { return makeToken(true); },
    tokenOff: function () { return makeToken(false); },
    eye: makeEye,
    arrow: makeArrow,
    cardBack: makeMiniCardBack,
    chip5: function () { return makeChip('5', 't', 'w'); },
    chip10: function () { return makeChip('10', 'c', 'w'); },
    chip20: function () { return makeChip('20', 'm', 'w'); },
    chip50: function () { return makeChip('50', 'g', 'w'); },
    logo: makeLogoMini,
    avatar_easy: makeAvatarEasy,
    avatar_medium: makeAvatarMedium,
    avatar_hard: makeAvatarHard,
    portrait_player: function () { return makeFallbackPortrait('player'); },
    portrait_dealer: function () { return makeFallbackPortrait('dealer'); }
  };

  function getSprite(name) {
    if (!cache[name]) {
      if (!builders[name]) return null;
      cache[name] = builders[name]();
    }
    return cache[name];
  }

  root.PixelSprites = {
    PALETTE: PALETTE,
    makeCanvas: makeCanvas,
    grid: grid,
    px: px,
    rect: rect,
    ell: ell,
    outline: outline,
    gridToCanvas: gridToCanvas,
    drawDigits: drawDigits,
    getSprite: getSprite,
    drawTableBg: drawTableBg,
    drawStageBg: drawStageBg,
    cardFaceDataURL: cardFaceDataURL
  };
})(typeof window !== 'undefined' ? window : this);
