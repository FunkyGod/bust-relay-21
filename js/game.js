/*
 * 《21点：爆点转嫁》UI / 交互 / 动画 / 音效
 * 依赖：js/core.js (window.GameCore)、js/sprites.js (window.PixelSprites)
 * 纯普通脚本，无 ES module，可直接 file:// 打开。
 */
(function () {
  'use strict';

  var G = window.GameCore;
  var P = window.PixelSprites;

  /* ============================================================
   * 舞台几何常量（逻辑 640×360 坐标，避免受 CSS 缩放影响）
   * ============================================================ */
  var HAND_X = 170;          // 手牌区左边界（对手/玩家一致）
  var HAND_W = 298;          // 手牌区宽度
  var OPP_CARD_Y = 41;       // 对手手牌顶部（stage y）
  var PLAYER_CARD_Y = 241;   // 玩家手牌顶部（stage y）
  var DECK_X = 14, DECK_Y = 118; // 发牌起点（牌堆顶牌左上角）
  var DECK_C = { x: 30, y: 142 };
  var DISCARD_C = { x: 440, y: 142 };
  var POT_CENTER = { x: 238, y: 162 };
  var PLAYER_HAND_C = { x: 314, y: 266 };
  var AI_HAND_C = { x: 314, y: 66 };
  var PLAYER_AVATAR = { x: 33, y: 265 };
  var AI_AVATAR = { x: 33, y: 65 };
  var CHIPS_TOP = { x: 196, y: 12 };
  var CARD_SUIT_NAME = { h: '红桃', d: '方块', s: '黑桃', c: '梅花' };

  /* ============================================================
   * 素材清单（缺失时全部有像素降级，不崩溃）
   * ============================================================ */
  var ASSET_MAP = {
    cards_h: 'assets/cards/deck-h.png',
    cards_d: 'assets/cards/deck-d.png',
    cards_s: 'assets/cards/deck-s.png',
    cards_c: 'assets/cards/deck-c.png',
    cardBack: 'assets/cards/card-back.png',
    player: 'assets/sprites/player-cat.png',
    dealer: 'assets/sprites/dealer-fox.png',
    opp_easy: 'assets/sprites/opp-easy.png',
    opp_medium: 'assets/sprites/opp-medium.png',
    opp_hard: 'assets/sprites/opp-hard.png',
    chips: 'assets/sprites/chips.png',
    token: 'assets/sprites/token.png',
    icons: 'assets/ui/icons.png',
    peek: 'assets/fx/peek.png',
    fxTransfer: 'assets/fx/transfer.png',
    fxBust: 'assets/fx/bust.png',
    fxWin: 'assets/fx/win.png',
    table: 'assets/bg/table.png',
    logo: 'assets/bg/logo.png'
  };
  var ASSETS = {};
  var A = { ok: {}, img: {} };

  function loadAssets() {
    var keys = Object.keys(ASSET_MAP);
    var jobs = keys.map(function (k) {
      return new Promise(function (resolve) {
        var img = new Image();
        img.onload = function () { A.ok[k] = true; A.img[k] = img; resolve(); };
        img.onerror = function () { A.ok[k] = false; resolve(); };
        img.src = ASSET_MAP[k];
        ASSETS[k] = ASSET_MAP[k];
      });
    });
    var all = Promise.all(jobs);
    var timeout = new Promise(function (resolve) { setTimeout(resolve, 4500); });
    return Promise.race([all, timeout]);
  }

  /* ============================================================
   * 音效：WebAudio 合成（可静音）
   * ============================================================ */
  var Sfx = {
    ctx: null,
    enabled: true,
    init: function () {
      if (!this.ctx) {
        try {
          var AC = window.AudioContext || window.webkitAudioContext;
          if (AC) this.ctx = new AC();
        } catch (e) { this.ctx = null; }
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        try { this.ctx.resume(); } catch (e) { /* ignore */ }
      }
    },
    tone: function (freq, dur, opts) {
      if (!this.enabled) return;
      this.init();
      if (!this.ctx) return;
      opts = opts || {};
      try {
        var ctx = this.ctx;
        var t0 = ctx.currentTime + (opts.delay || 0);
        var osc = ctx.createOscillator();
        var gain = ctx.createGain();
        osc.type = opts.type || 'square';
        osc.frequency.setValueAtTime(freq, t0);
        if (opts.to) osc.frequency.exponentialRampToValueAtTime(Math.max(30, opts.to), t0 + dur);
        var vol = opts.vol == null ? 0.07 : opts.vol;
        gain.gain.setValueAtTime(0.0001, t0);
        gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.008);
        gain.gain.setValueAtTime(vol, t0 + Math.max(0.01, dur - 0.03));
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t0);
        osc.stop(t0 + dur + 0.02);
      } catch (e) { /* ignore */ }
    },
    noise: function (dur, opts) {
      if (!this.enabled) return;
      this.init();
      if (!this.ctx) return;
      opts = opts || {};
      try {
        var ctx = this.ctx;
        var t0 = ctx.currentTime + (opts.delay || 0);
        var len = Math.floor(ctx.sampleRate * dur);
        var buf = ctx.createBuffer(1, len, ctx.sampleRate);
        var data = buf.getChannelData(0);
        for (var i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
        var src = ctx.createBufferSource();
        src.buffer = buf;
        var gain = ctx.createGain();
        var vol = opts.vol == null ? 0.12 : opts.vol;
        gain.gain.setValueAtTime(vol, t0);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        var filter = ctx.createBiquadFilter();
        filter.type = opts.filter || 'lowpass';
        filter.frequency.setValueAtTime(opts.freq || 1200, t0);
        src.connect(filter);
        filter.connect(gain);
        gain.connect(ctx.destination);
        src.start(t0);
      } catch (e) { /* ignore */ }
    },
    play: function (name) {
      if (!this.enabled) return;
      this.init();
      switch (name) {
        case 'click': this.tone(660, 0.05, { vol: 0.06 }); break;
        case 'select': this.tone(880, 0.06, { vol: 0.07 }); break;
        case 'deal': this.tone(340, 0.06, { type: 'triangle', vol: 0.09, to: 240 }); this.noise(0.04, { vol: 0.05, freq: 2600 }); break;
        case 'hit': this.tone(420, 0.05, { vol: 0.07 }); this.tone(620, 0.06, { vol: 0.06, delay: 0.05 }); break;
        case 'flip': this.tone(520, 0.06, { type: 'triangle', vol: 0.08, to: 820 }); break;
        case 'chip': this.tone(900, 0.05, { vol: 0.06 }); this.tone(1180, 0.06, { vol: 0.06, delay: 0.05 }); break;
        case 'peek': this.tone(980, 0.1, { type: 'triangle', vol: 0.08, to: 1700 }); this.tone(1500, 0.12, { type: 'triangle', vol: 0.05, delay: 0.09 }); break;
        case 'alert': this.tone(520, 0.08, { type: 'square', vol: 0.05 }); this.tone(390, 0.1, { type: 'square', vol: 0.05, delay: 0.09 }); break;
        case 'transfer':
          this.tone(180, 0.3, { type: 'sawtooth', vol: 0.09, to: 760 });
          this.noise(0.26, { vol: 0.1, freq: 1800, filter: 'bandpass' });
          break;
        case 'bust':
          this.noise(0.38, { vol: 0.24, freq: 700 });
          this.tone(150, 0.38, { type: 'sawtooth', vol: 0.12, to: 55 });
          break;
        case 'win':
          [523, 659, 784, 1047].forEach(function (f, i) { Sfx.tone(f, 0.1, { vol: 0.08, delay: i * 0.08 }); });
          break;
        case 'bigwin':
          [523, 659, 784, 1047, 1319, 1568].forEach(function (f, i) { Sfx.tone(f, 0.11, { vol: 0.08, delay: i * 0.07 }); });
          this.tone(1568, 0.25, { type: 'triangle', vol: 0.07, delay: 0.45 });
          break;
        case 'lose':
          [330, 262, 196, 147].forEach(function (f, i) { Sfx.tone(f, 0.14, { type: 'sawtooth', vol: 0.07, delay: i * 0.11 }); });
          break;
        case 'tie':
          this.tone(440, 0.09, { type: 'triangle', vol: 0.07 });
          this.tone(440, 0.09, { type: 'triangle', vol: 0.07, delay: 0.12 });
          break;
        case 'five':
          [659, 784, 988, 1319, 1568].forEach(function (f, i) { Sfx.tone(f, 0.09, { vol: 0.07, delay: i * 0.06 }); });
          this.tone(1319, 0.32, { type: 'triangle', vol: 0.08, delay: 0.3 });
          break;
        case 'bankrupt':
          [392, 330, 262, 196, 131].forEach(function (f, i) { Sfx.tone(f, 0.18, { type: 'square', vol: 0.07, delay: i * 0.14 }); });
          break;
        case 'bingo':
          this.tone(880, 0.08, { vol: 0.08 });
          this.tone(1320, 0.16, { vol: 0.08, delay: 0.08 });
          break;
      }
    }
  };

  /* ============================================================
   * 存储
   * ============================================================ */
  var memStore = {};
  function inMiniTool() {
    return !!(window.xhs && window.xhs.miniTool);
  }
  function lsGet(key, def) {
    // TapTap Play 宿主存储（沙箱 iframe 中无 localStorage）
    if (window.__TAP_STORE__) {
      try {
        var tv = window.__TAP_STORE__.getItem(key);
        return tv == null ? def : tv;
      } catch (e) { return def; }
    }
    // 小工具容器内不使用 localStorage；偏好仅在本次会话内存中保留
    if (inMiniTool()) {
      return Object.prototype.hasOwnProperty.call(memStore, key) ? memStore[key] : def;
    }
    try {
      var v = window.localStorage.getItem(key);
      return v == null ? def : v;
    } catch (e) { return def; }
  }
  function lsSet(key, val) {
    if (window.__TAP_STORE__) {
      try { window.__TAP_STORE__.setItem(key, String(val)); } catch (e) { /* ignore */ }
      return;
    }
    if (inMiniTool()) {
      memStore[key] = String(val);
      return;
    }
    try { window.localStorage.setItem(key, String(val)); } catch (e) { /* ignore */ }
  }

  /* ============================================================
   * 全局状态
   * ============================================================ */
  var game = null;
  var ui = {
    busy: false,
    modal: null,            // null | 'rules' | 'bankrupt'
    selectedBet: 20,
    reveal: null,           // 发牌动画期间 {player:n, ai:n}
    newCardIds: [],
    flipCardId: null,
    showResult: false,
    bubble: null,           // {text, kind}
    bubbleTimer: null,
    toastTimer: null,
    logLastId: 0,
    bustFx: null,           // {round, player?, ai?}
    lineSeq: 0,
    lastChips: 200,
    logCollapsed: false
  };
  var START_CHIPS = 200;

  function $(id) { return document.getElementById(id); }
  var platformEpoch = 0;
  var platformFastDeal = false;
  function sleep(ms) {
    return new Promise(function (r) {
      var epoch = platformEpoch;
      setTimeout(function () { if (epoch === platformEpoch) r(); }, ms);
    });
  }
  function signed(n) { return (n > 0 ? '+' : '') + n; }
  function pickLine(arr) {
    ui.lineSeq++;
    return arr[(ui.lineSeq + Math.floor(Math.random() * arr.length)) % arr.length];
  }
  function log(text, kind) { G.addLog(game, text, kind || 'sys'); }

  /* ============================================================
   * 初始化
   * ============================================================ */
  var readyFlag = false;
  function init() {
    game = G.createGame({ personality: 'medium' });
    var savedMax = parseInt(lsGet('bd21_maxchips', '200'), 10);
    if (isNaN(savedMax) || savedMax < START_CHIPS) savedMax = START_CHIPS;
    game.maxChips = Math.max(game.maxChips, savedMax);
    Sfx.enabled = lsGet('bd21_sound', '1') !== '0';
    ui.lastChips = game.chips;
    setupCanvasSmoothing();
    syncFxCanvas();

    loadAssets().then(function () {
      applyAssetSetup();
      bindEvents();
      fitStage();
      window.addEventListener('resize', onResize);
      log('欢迎来到《21点：爆点转嫁》！选择对手与下注，开始第一局。', 'sys');
      renderAll();
      readyFlag = true;
    });
  }

  /* ---------- 素材与降级 ---------- */
  function setupCanvasSmoothing() {
    // 所有页面 canvas 在初始化时立即关闭平滑（D6）
    ['bgCanvas', 'fxCanvas'].forEach(function (id) {
      var cv = $(id);
      if (!cv) return;
      try {
        var ctx = cv.getContext('2d');
        if (ctx) ctx.imageSmoothingEnabled = false;
      } catch (e) { /* ignore */ }
    });
  }

  // 画布与视口对齐（ART-01）：移动端 fxCanvas 覆盖整个视口，桌面端保持 640×360 逻辑尺寸
  function syncFxCanvas() {
    var cv = $('fxCanvas');
    if (!cv) return;
    if (isMobileLayout()) {
      var vw = (document.documentElement && document.documentElement.clientWidth) || window.innerWidth || 320;
      var vh = (document.documentElement && document.documentElement.clientHeight) || window.innerHeight || 568;
      if (cv.width !== vw) cv.width = vw;
      if (cv.height !== vh) cv.height = vh;
      cv.style.width = vw + 'px';
      cv.style.height = vh + 'px';
      cv.style.left = '0px';
      cv.style.top = '0px';
    } else {
      if (cv.width !== 640) cv.width = 640;
      if (cv.height !== 360) cv.height = 360;
      cv.style.width = '';
      cv.style.height = '';
      cv.style.left = '';
      cv.style.top = '';
    }
    try {
      var ctx = cv.getContext('2d');
      if (ctx) ctx.imageSmoothingEnabled = false;
      if (ctx && typeof particles !== 'undefined' && particles && !particles.length) ctx.clearRect(0, 0, cv.width, cv.height);
    } catch (e) { /* ignore */ }
  }

  // 特效锚点：桌面返回 640×360 逻辑坐标；移动端按 DOM getBoundingClientRect 返回视口坐标
  function rectCenter(el) {
    if (!el) return null;
    var r = el.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }
  function fxAnchor(kind) {
    if (!isMobileLayout()) {
      if (kind === 'playerHand') return PLAYER_HAND_C;
      if (kind === 'aiHand') return AI_HAND_C;
      if (kind === 'playerAvatar') return PLAYER_AVATAR;
      if (kind === 'aiAvatar') return AI_AVATAR;
      if (kind === 'pot') return POT_CENTER;
      if (kind === 'discard') return DISCARD_C;
      if (kind === 'deck') return DECK_C;
      return { x: 320, y: 180 };
    }
    var vw = window.innerWidth || 320, vh = window.innerHeight || 568;
    var tableC = null;
    function tableCenter() {
      if (!tableC) {
        var el = $('tableZone');
        var c = rectCenter(el);
        tableC = c || { x: vw / 2, y: vh / 2 };
      }
      return tableC;
    }
    var c2;
    switch (kind) {
      case 'playerHand': return rectCenter($('playerHand')) || tableCenter();
      case 'aiHand': return rectCenter($('aiHand')) || tableCenter();
      case 'playerAvatar': return rectCenter($('playerAvatarFrame')) || tableCenter();
      case 'aiAvatar': return rectCenter($('oppAvatarFrame')) || tableCenter();
      case 'pot':
        c2 = $('potRow');
        if (c2 && !c2.classList.contains('hidden')) {
          var pc = rectCenter(c2);
          if (pc) return pc;
        }
        return tableCenter();
      case 'discard':
        c2 = rectCenter($('discardSlot'));
        return c2 || tableCenter();
      case 'deck':
        c2 = rectCenter($('miniDeck'));
        return c2 || tableCenter();
    }
    return tableCenter();
  }

  function applyAssetSetup() {
    setupCanvasSmoothing();
    var inner = $('stage-inner');
    if (A.ok.table) {
      $('bgCanvas').classList.add('hidden');
      inner.style.backgroundImage = 'url("' + ASSETS.table + '")';
    } else {
      P.drawStageBg($('bgCanvas'));
    }

    // 标题小图标（程序化像素筹码「21」）
    try {
      $('logoMini').style.backgroundImage = 'url("' + P.getSprite('logo').toDataURL() + '")';
    } catch (e) { /* ignore */ }

    if (A.ok.logo) {
      var li = $('logoImg');
      li.src = ASSETS.logo;
      // 按素材原始像素尺寸 1:1 展示（保持硬边像素锐利，不拉伸）
      li.width = A.img.logo.naturalWidth || 240;
      li.height = A.img.logo.naturalHeight || 64;
    } else {
      $('betLogo').classList.add('hidden');
    }
    if (!A.ok.peek) document.body.classList.add('no-peek-icon');

    if (!A.ok.icons) document.body.classList.add('no-ui-icons');

    if (!A.ok.chips) {
      var chips = document.querySelectorAll('.chip-sprite');
      for (var i = 0; i < chips.length; i++) {
        var el = chips[i];
        var name = el.classList.contains('chip-f0') ? 'chip10' : el.classList.contains('chip-f1') ? 'chip20' : 'chip50';
        el.style.backgroundImage = 'url("' + P.getSprite(name).toDataURL() + '")';
        el.style.backgroundPosition = '0 0';
        el.style.backgroundSize = '24px 24px';
      }
      var pot = $('potChip');
      pot.style.backgroundImage = 'url("' + P.getSprite('chip50').toDataURL() + '")';
      pot.style.backgroundPosition = '0 0';
      pot.style.backgroundSize = '24px 24px';
    }

    if (!A.ok.token) {
      var tokens = document.querySelectorAll('.token-icon');
      for (var j = 0; j < tokens.length; j++) {
        tokens[j].style.backgroundImage = 'url("' + P.getSprite('tokenOn').toDataURL() + '")';
        tokens[j].style.backgroundPosition = 'center';
        tokens[j].style.backgroundSize = '20px 20px';
      }
    }

    // 玩家头像
    var pf = $('playerAvatarFrame');
    pf.innerHTML = '';
    if (A.ok.player) {
      var pi = new Image();
      pi.src = ASSETS.player; pi.alt = '你'; pi.draggable = false;
      pf.appendChild(pi);
    } else {
      pf.appendChild(P.getSprite('portrait_player'));
    }
  }

  function setOppAvatar() {
    var frame = $('oppAvatarFrame');
    var p = game.personality;
    var key = 'opp_' + p;
    var sig = p + '|' + (A.ok[key] ? 'img' : 'gen');
    if (frame.dataset.sig === sig) return;
    frame.dataset.sig = sig;
    frame.innerHTML = '';
    if (A.ok[key]) {
      var img = new Image();
      img.src = ASSETS[key];
      img.alt = G.PERSONALITIES[p].name;
      img.draggable = false;
      frame.appendChild(img);
    } else {
      frame.appendChild(P.getSprite('avatar_' + p));
    }
  }

  /* ---------- 舞台缩放 ---------- */
  var useZoom = false;
  try { useZoom = !!(window.CSS && CSS.supports && CSS.supports('zoom', '2')); } catch (e) { useZoom = false; }

  // 窄屏（<=639px）走独立响应式流式布局，不再整体缩放 640×360 舞台
  // 断点覆盖 601–639px，消除该区间的小数 zoom（ART-11）
  function isMobileLayout() {
    try {
      if (window.matchMedia) return window.matchMedia('(max-width: 639px)').matches;
    } catch (e) { /* ignore */ }
    return (window.innerWidth || 960) <= 639;
  }
  // 移动横屏紧凑布局（568×320 等）：右侧吸顶行动栏，首屏可见按钮
  function isLandscapeMobile() {
    if (!isMobileLayout()) return false;
    try {
      if (window.matchMedia) return window.matchMedia('(max-width: 639px) and (orientation: landscape)').matches;
    } catch (e) { /* ignore */ }
    return (window.innerWidth || 960) > (window.innerHeight || 540);
  }

  // 窄屏滚动辅助：让关键区域保持在视口内（桌面端无操作）
  function isTapPlayHost() {
    return !!(document.documentElement && document.documentElement.classList && document.documentElement.classList.contains('tap-play'));
  }
  function mobileScrollTo(el, block) {
    if (isTapPlayHost()) return;
    if (!isMobileLayout() || isLandscapeMobile() || !el || !el.scrollIntoView) return;
    try { el.scrollIntoView({ block: block || 'center', inline: 'nearest' }); } catch (e) { /* ignore */ }
  }
  function mobileScrollTop() {
    if (isTapPlayHost() || !isMobileLayout()) return;
    try { window.scrollTo(0, 0); } catch (e) { /* ignore */ }
  }

  var lastMobileMode = null;
  var resizeTimer = null;

  function fitStage() {
    var mobile = isMobileLayout();
    var stage = $('stage');
    var inner = $('stage-inner');
    if (mobile) {
      stage.style.zoom = '';
      stage.style.width = '';
      stage.style.height = '';
      inner.style.transform = '';
      inner.style.transformOrigin = '';
      lastMobileMode = true;
      syncFxCanvas();
      return true;
    }
    var vw = window.innerWidth || 960;
    var vh = window.innerHeight || 540;
    var vpEl = $('viewport');
    if (vpEl) {
      var cs = null;
      try { cs = window.getComputedStyle(vpEl); } catch (e) { cs = null; }
      if (cs) {
        var availW = vpEl.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
        var availH = vpEl.clientHeight - (parseFloat(cs.paddingTop) || 0) - (parseFloat(cs.paddingBottom) || 0);
        if (availW > 0) vw = availW;
        if (availH > 0) vh = availH;
      }
    }
    var s = Math.min(vw / 640, vh / 360);
    if (s >= 1) s = Math.floor(s);
    if (s < 1) s = 1; // 桌面分支不再使用小数缩放（ART-11）
    if (useZoom) {
      stage.style.zoom = s;
      stage.style.width = '640px';
      stage.style.height = '360px';
      inner.style.transform = '';
      inner.style.transformOrigin = '';
    } else {
      stage.style.width = (640 * s) + 'px';
      stage.style.height = (360 * s) + 'px';
      inner.style.transform = 'scale(' + s + ')';
      inner.style.transformOrigin = '0 0';
    }
    lastMobileMode = false;
    syncFxCanvas();
    return false;
  }

  function onResize() {
    var was = lastMobileMode;
    var mobile = fitStage();
    // 切换布局模式，或窄屏下宽度变化时，需要重排手牌
    if (was !== null && (was !== mobile || mobile)) {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () {
        resizeTimer = null;
        if (game) renderAll();
      }, 50);
    }
  }

  /* ============================================================
   * 渲染：顶栏 / 信息 / 手牌 / 牌桌 / 控制 / 日志 / 弹窗
   * ============================================================ */
  function syncMaxChips() {
    // core 会即时更新 game.maxChips，这里负责与 localStorage 双向对齐并写入新峰值
    var raw = lsGet('bd21_maxchips', null);
    var stored = parseInt(raw, 10);
    if (isNaN(stored) || stored < START_CHIPS) stored = START_CHIPS;
    var peak = Math.max(stored, game.chips || 0, game.maxChips || START_CHIPS, START_CHIPS);
    if (game.maxChips !== peak) game.maxChips = peak;
    // 首次加载也写入（保证 >=200）；之后只要峰值变化就更新
    if (raw !== String(peak)) lsSet('bd21_maxchips', peak);
  }

  function renderTop() {
    syncMaxChips();
    var roundShown = game.phase === 'betting' ? game.round + 1 : Math.max(1, game.round);
    $('topRound').textContent = roundShown;
    $('topChips').textContent = game.chips;
    $('topBet').textContent = game.phase === 'betting' ? ui.selectedBet : game.bet;
    $('topMax').textContent = game.maxChips;
    var sb = $('btnSound');
    sb.textContent = Sfx.enabled ? '音效:开' : '音效:关';
    sb.classList.toggle('off', !Sfx.enabled);
  }

  function badgeHtml(ev) {
    if (!ev || ev.count === 0) return '';
    if (ev.bust) return '<span class="badge bbust show">爆牌</span>';
    if (ev.fiveDragon) return '<span class="badge bfive show">五龙</span>';
    if (ev.twentyOne) return '<span class="badge b21 show">21点</span>';
    return '';
  }
  function badgeClass(ev) {
    if (!ev || ev.count === 0) return '';
    if (ev.bust) return 'bbust';
    if (ev.fiveDragon) return 'bfive';
    if (ev.twentyOne) return 'b21';
    return '';
  }
  function setBadge(el, ev) {
    if (!ev || ev.count === 0) { el.textContent = ''; el.className = 'badge'; return; }
    var cls = badgeClass(ev);
    if (!cls) { el.textContent = ''; el.className = 'badge'; return; }
    el.className = 'badge ' + cls + ' show';
    el.textContent = cls === 'bbust' ? '爆牌' : cls === 'bfive' ? '五龙' : '21点';
  }

  function renderInfos() {
    var p = G.PERSONALITIES[game.personality];
    $('oppName').textContent = p.name;
    var tag = $('oppTag');
    tag.textContent = p.title;
    tag.className = 'ptag ' + p.id;
    setOppAvatar();

    var hasCards = game.playerHand.length > 0;
    var aiHas = game.aiHand.length > 0;

    // 对手点数
    if (!aiHas) {
      $('aiLabel').textContent = '点数';
      $('aiScore').textContent = '—';
      $('aiSoft').textContent = '';
      setBadge($('aiBadge'), null);
    } else {
      var hidden = !game.revealAI && game.aiHand.length > game.hiddenIndex;
      if (hidden) {
        var vis = game.aiHand.filter(function (_, i) { return i !== game.hiddenIndex; });
        var vev = G.evaluateHand(vis);
        $('aiLabel').textContent = '明牌';
        $('aiScore').textContent = vev.total;
        $('aiSoft').textContent = '+?';
        setBadge($('aiBadge'), null);
      } else {
        var aev = G.evaluateHand(game.aiHand);
        $('aiLabel').textContent = '点数';
        $('aiScore').textContent = aev.total;
        $('aiSoft').textContent = aev.soft ? '软' : '';
        setBadge($('aiBadge'), aev);
      }
    }

    // 玩家点数
    if (!hasCards) {
      $('playerScore').textContent = '—';
      $('playerSoft').textContent = '';
      setBadge($('playerBadge'), null);
    } else {
      var pev = G.evaluateHand(game.playerHand);
      $('playerScore').textContent = pev.total;
      $('playerSoft').textContent = (!pev.bust && pev.soft) ? '软' : '';
      setBadge($('playerBadge'), pev);
    }

    // 令牌
    setToken($('playerToken'), game.tokenPlayer);
    setToken($('aiToken'), game.tokenAI);
  }

  function setToken(el, count) {
    var txt = el.querySelector('.token-text');
    if (txt) txt.textContent = '令牌×' + count;
    el.classList.toggle('used', count <= 0);
  }

  function rankIndex(rank) { return G.RANKS.indexOf(rank); }

  // enlarged=true 时用于窄屏手牌：64×96（原生 32×48 的整数 2 倍），背景图集同步 2 倍裁切
  function makeCardEl(card, faceUp, enlarged) {
    var el = document.createElement('div');
    el.className = 'card';
    el.dataset.card = card.id;
    if (enlarged) {
      el.style.width = '64px';
      el.style.height = '96px';
    }
    if (faceUp) {
      var key = 'cards_' + card.suit;
      if (A.ok[key]) {
        var idx = rankIndex(card.rank);
        var fx = 2 + (idx % 7) * 36;
        var fy = 2 + Math.floor(idx / 7) * 52;
        el.style.backgroundImage = 'url("' + ASSETS[key] + '")';
        if (enlarged) {
          el.style.backgroundSize = '504px 208px';
          el.style.backgroundPosition = (-fx * 2) + 'px ' + (-fy * 2) + 'px';
        } else {
          el.style.backgroundPosition = (-fx) + 'px ' + (-fy) + 'px';
        }
      } else {
        el.style.backgroundImage = 'url("' + P.cardFaceDataURL(card) + '")';
        el.style.backgroundPosition = '0 0';
        el.style.backgroundSize = enlarged ? '64px 96px' : '32px 48px';
      }
    } else {
      el.classList.add('back');
      if (!A.ok.cardBack) {
        var fb = P.getSprite('cardBack');
        el.style.backgroundImage = 'url("' + fb.toDataURL() + '")';
        el.style.backgroundPosition = '0 0';
        el.style.backgroundSize = enlarged ? '64px 96px' : '32px 48px';
      } else if (enlarged) {
        // card-back.png 实际 34×50（含 1px 外边框）：2 倍后 68×100，从 (-2,-2) 裁切
        el.style.backgroundSize = '68px 100px';
        el.style.backgroundPosition = '-2px -2px';
      }
    }
    return el;
  }

  function renderHandInto(container, cards, count, opts) {
    container.innerHTML = '';
    var mobile = isMobileLayout();
    var wrap = container.parentElement;
    if (wrap) wrap.style.height = '';
    container.style.height = '';
    if (!count) return;
    var n = count;
    var positions = [];
    var i;
    if (mobile) {
      // 窄屏：64×96 大牌面；手牌多时自动换行，每行居中，不横向溢出
      var compact = isLandscapeMobile();
      var cardW = 64, cardH = 96, gap = compact ? 4 : 6, topPad = compact ? (opts.isAI ? 2 : 12) : 14;
      var avail = (wrap && wrap.clientWidth) || 304;
      var maxPerRow = Math.max(1, Math.min(n, Math.floor((avail + gap) / (cardW + gap))));
      var rows = Math.ceil(n / maxPerRow);
      var totalH = topPad + rows * cardH + (rows - 1) * gap;
      if (wrap) wrap.style.height = totalH + 'px';
      container.style.height = totalH + 'px';
      for (i = 0; i < n; i++) {
        var row = Math.floor(i / maxPerRow);
        var col = i % maxPerRow;
        var inRow = Math.min(maxPerRow, n - row * maxPerRow);
        var rowW = inRow * cardW + (inRow - 1) * gap;
        var startX = Math.max(0, Math.floor((avail - rowW) / 2));
        positions.push({ left: startX + col * (cardW + gap), top: topPad + row * (cardH + gap) });
      }
    } else {
      var spacing = n <= 1 ? 0 : Math.min(36, (HAND_W - 32) / (n - 1));
      for (i = 0; i < n; i++) positions.push({ left: i * spacing, top: null });
    }
    for (i = 0; i < n; i++) {
      var card = cards[i];
      if (!card) continue;
      var faceUp = opts.isAI ? (i !== game.hiddenIndex || game.revealAI) : true;
      var el = makeCardEl(card, faceUp, mobile);
      var pos = positions[i];
      el.style.left = pos.left + 'px';
      if (pos.top !== null) el.style.top = pos.top + 'px';
      if (ui.newCardIds && ui.newCardIds.indexOf(card.id) !== -1) {
        if (!mobile) {
          var slotX = HAND_X + pos.left;
          var slotY = opts.handY;
          el.style.setProperty('--dx', (DECK_X - slotX) + 'px');
          el.style.setProperty('--dy', (DECK_Y - slotY) + 'px');
          el.classList.add('card-enter');
        } else {
          // ART-01：移动端恢复发牌滑动（从牌堆位置短距离 steps 像素位移到落点）
          var cRect = container.getBoundingClientRect();
          var deckRect = null;
          var mdEl = $('miniDeck');
          if (mdEl) {
            var dr = mdEl.getBoundingClientRect();
            if (dr.width > 0 && dr.height > 0) deckRect = dr;
          }
          var cardCX = cRect.left + pos.left + cardW / 2;
          var cardCY = cRect.top + pos.top + cardH / 2;
          var dcx = deckRect ? (deckRect.left + deckRect.width / 2) : (cRect.left + cRect.width / 2);
          var dcy = deckRect ? (deckRect.top + deckRect.height / 2) : (cRect.top - 60);
          el.style.setProperty('--dx', Math.round(dcx - cardCX) + 'px');
          el.style.setProperty('--dy', Math.round(dcy - cardCY) + 'px');
          el.classList.add('card-enter');
        }
      }
      if (ui.flipCardId && card.id === ui.flipCardId) {
        el.classList.add('flip-in');
      }
      if (opts.selecting) {
        if (opts.legal.indexOf(i) !== -1) {
          el.classList.add('selectable', 'legal');
          if (opts.best.indexOf(i) !== -1) {
            el.classList.add('best');
            var tag = document.createElement('span');
            tag.className = 'card-tag';
            tag.textContent = '最优';
            el.appendChild(tag);
          }
          var rem = opts.remaining ? opts.remaining[i] : null;
          var ariaName = (CARD_SUIT_NAME[card.suit] || '') + card.rank;
          el.setAttribute('tabindex', '0');
          el.setAttribute('role', 'button');
          el.setAttribute('aria-label', '弃掉' + ariaName + (rem != null ? '，剩余 ' + rem + ' 点' : '') + (opts.best.indexOf(i) !== -1 ? '（最优）' : ''));
          (function (idx) {
            el.addEventListener('click', function () { onTransfer(idx); });
            el.addEventListener('keydown', function (ev) {
              var kk = ev.key || '';
              if (kk === 'Enter' || kk === ' ' || kk === 'Spacebar') {
                ev.preventDefault();
                ev.stopPropagation();
                onTransfer(idx);
              }
            });
          })(i);
        } else {
          el.classList.add('illegal');
        }
      }
      container.appendChild(el);
    }
  }

  function renderHands() {
    // 玩家
    var pCount = ui.reveal ? Math.min(ui.reveal.player, game.playerHand.length) : game.playerHand.length;
    $('playerZone').classList.toggle('empty-hand', pCount === 0);
    var selecting = false, legal = [], best = [];
    if ((game.phase === 'playerBust' || game.phase === 'playerForcedBust') && !ui.busy) {
      var info = G.getTransferInfo(game, 'player');
      if (info.can) { selecting = true; legal = info.legal; best = info.best; }
    }
    renderHandInto($('playerHand'), game.playerHand, pCount, {
      isAI: false, handY: PLAYER_CARD_Y, selecting: selecting, legal: legal, best: best,
      remaining: selecting ? info.remainingByIndex : null
    });
    // 对手
    var aCount = ui.reveal ? Math.min(ui.reveal.ai, game.aiHand.length) : game.aiHand.length;
    renderHandInto($('aiHand'), game.aiHand, aCount, {
      isAI: true, handY: OPP_CARD_Y, selecting: false, legal: [], best: []
    });
  }

  function renderOppSelect() {
    var box = $('oppSelect');
    var show = game.phase === 'betting';
    if (!show) { box.innerHTML = ''; box.classList.add('hidden'); return; }
    box.classList.remove('hidden');
    var ids = ['easy', 'medium', 'hard'];
    var html = '';
    for (var i = 0; i < ids.length; i++) {
      var p = G.PERSONALITIES[ids[i]];
      html += '<button type="button" class="opp-btn' + (game.personality === ids[i] ? ' selected' : '') + '" data-opp="' + ids[i] + '">' +
        '<span>' + p.name + '</span><small>' + p.title + '</small></button>';
    }
    box.innerHTML = html;
    var btns = box.querySelectorAll('.opp-btn');
    for (var j = 0; j < btns.length; j++) {
      btns[j].addEventListener('click', function (e) {
        if (ui.busy || ui.modal || game.phase !== 'betting') return;
        var id = e.currentTarget.getAttribute('data-opp');
        if (id && G.PERSONALITIES[id]) {
          game.personality = id;
          G.setPersonality(game, id);
          Sfx.play('select');
          renderAll();
        }
      });
    }
  }

  function hintFor() {
    var ph = game.phase;
    if (ph === 'betting') {
      var p = G.PERSONALITIES[game.personality];
      if (game.chips < 10) return '筹码不足 10，已破产，请重置筹码。';
      return '对手：' + p.name + '（' + p.title + '）｜ ' + p.desc;
    }
    if (ph === 'playerTurn') {
      var evP = G.evaluateHand(game.playerHand);
      if (evP.fiveDragon) return '五龙！' + evP.count + ' 张牌 ' + evP.total + ' 点，获胜按 2:1 赔付';
      if (evP.twentyOne) return '21 点！停牌后若获胜按 6:5 赔付（+1.2×下注），或继续加牌';
      var canPeek = !game.peekUsed && game.chips >= G.PEEK_COST;
      return canPeek ? '加牌 / 停牌 / 偷看暗牌（' + G.PEEK_COST + ' 筹码，每局 1 次）' : '加牌 / 停牌';
    }
    if (ph === 'playerBust' || ph === 'playerForcedBust') {
      var info = G.getTransferInfo(game, 'player');
      var verb = ph === 'playerForcedBust' ? '反甩' : '转嫁';
      if (info.can) {
        return '爆牌 ' + info.total + ' 点！点击高亮牌弃掉并' + verb + '（付 ' + info.fee + '），或认输';
      }
      var why = info.reason === 'noToken' ? '令牌已用' : info.reason === 'noChips' ? '筹码不足 ' + info.fee : info.reason === 'noDiscard' ? '弃 1 张后仍会爆牌' : '';
      return '爆牌 ' + info.total + ' 点！' + (why ? why + '，' : '') + '只能认输';
    }
    if (ph === 'aiTurn' || ph === 'aiBust' || ph === 'aiForcedBust') return '对手回合，请稍候…';
    if (ph === 'roundOver') return '';
    return '';
  }

  function renderTable() {
    var betting = game.phase === 'betting';
    $('tableZone').classList.toggle('betting', betting);

    // 牌堆
    var deckN = game.deck.length;
    $('deckLabel').textContent = '牌堆 ' + deckN;
    var md = $('miniDeck');
    md.innerHTML = '';
    var stacks = Math.min(3, Math.max(0, Math.ceil(deckN / 18)));
    for (var i = 0; i < stacks; i++) {
      var mc = document.createElement('div');
      mc.className = 'mini-card' + (A.ok.cardBack ? ' back-asset' : '');
      mc.style.left = ((stacks - 1 - i) * 2) + 'px';
      mc.style.top = (i * 2) + 'px';
      if (!A.ok.cardBack) {
        mc.style.backgroundImage = 'url("' + P.getSprite('cardBack').toDataURL() + '")';
        mc.style.backgroundPosition = '0 0';
        mc.style.backgroundSize = '32px 48px';
      }
      md.appendChild(mc);
    }

    // 弃牌堆
    var ds = $('discardSlot');
    ds.innerHTML = '';
    if (game.discard.length) {
      var top = game.discard[game.discard.length - 1];
      if (top) {
        var ce = makeCardEl(top, true);
        ds.appendChild(ce);
      }
    }
    $('discardLabel').textContent = '弃牌 ' + game.discard.length;

    // 中央：下注阶段显示 logo，对局中显示底池
    $('betLogo').classList.toggle('hidden', !betting || !A.ok.logo);
    $('potRow').classList.toggle('hidden', betting);
    if (!betting) {
      $('potValue').textContent = game.bet;
      var tags = '';
      if (game.playerHand.length) {
        if (game.peekUsed) tags += '<span class="tag peek"><i class="peek-ico"></i>已偷看</span>';
        if (game.revealAI) tags += '<span class="tag reveal">' + (game.peekedByPlayer ? '暗牌已揭示' : '已摊牌') + '</span>';
        else tags += '<span class="tag hidden">暗牌未揭</span>';
      }
      $('potTags').innerHTML = tags;
    }

    // 提示
    $('hintRow').textContent = hintFor();

    // 对话气泡
    var bubble = $('bubble');
    var showResult = ui.showResult && game.phase === 'roundOver' && game.lastResult;
    if (ui.bubble && !showResult) {
      bubble.textContent = ui.bubble.text;
      bubble.className = 'bubble ' + (ui.bubble.kind || 'ai');
    } else {
      bubble.className = 'bubble hidden';
      bubble.textContent = '';
    }

    // 结算面板
    var rp = $('resultPanel');
    if (showResult) {
      rp.className = 'result-panel ' + (game.lastResult.winner === 'player' ? 'win' : game.lastResult.winner === 'ai' ? 'lose' : 'tie');
      rp.innerHTML = resultHtml(game.lastResult);
      var nb = rp.querySelector('#btnNextPanel');
      if (nb) nb.addEventListener('click', onNext);
    } else {
      rp.className = 'result-panel hidden';
      rp.innerHTML = '';
    }
  }

  function handTag(ev, withMult) {
    if (ev.fiveDragon) return withMult ? '五龙 ×2' : '五龙';
    if (ev.twentyOne) return withMult ? '21点 ×1.2' : '21点';
    return '';
  }

  function resultHtml(r) {
    var p = G.PERSONALITIES[r.personality];
    var title, sub;
    if (r.winner === 'player') {
      title = '你赢了！';
      if (r.aiEval.bust) {
        var tagB = handTag(r.playerEval, true);
        sub = p.name + ' 爆牌' + (tagB ? ' · 你以 ' + r.playerEval.total + ' 点（' + tagB + '）结算' : '');
      } else {
        var tagP = handTag(r.playerEval, true);
        sub = '你的 ' + r.playerEval.total + ' 点' + (tagP ? '（' + tagP + '）' : '') + '胜' + p.name + '的 ' + r.aiEval.total + ' 点';
      }
    } else if (r.winner === 'ai') {
      title = '你输了';
      if (r.playerEval.bust) {
        sub = '你爆牌 ' + r.playerEval.total + ' 点' + (r.aiEval.bust ? '' : ' · ' + p.name + ' ' + r.aiEval.total + ' 点');
      } else {
        // AI 胜只收本金，不显示倍率 tag，避免“以 21 点（21点）胜…”重复括注
        sub = p.name + ' 以 ' + r.aiEval.total + ' 点胜你的 ' + r.playerEval.total + ' 点';
      }
    } else {
      title = '平局';
      sub = '双方都是 ' + r.playerEval.total + ' 点，退回下注' +
        (r.totalDelta !== 0 ? '（已付费用不退，净变化 ' + signed(r.totalDelta) + '）' : '');
    }
    function part(label, val) {
      if (!val) return '';
      return label + ' <span class="' + (val > 0 ? 'plus' : 'minus') + '">' + signed(val) + '</span>　';
    }
    var br = part('底注', r.baseDelta);
    if (r.peekDelta) br += part('偷看', r.peekDelta);
    if (r.transferDelta) br += part('转嫁费', r.transferDelta);
    br += '<span class="net">净 ' + signed(r.totalDelta) + '</span>';
    var nextLabel = game.chips < 10 ? '筹码不足 · 继续' : '下一局 [空格]';
    return '<div class="res-title">' + title + '</div>' +
      '<div class="res-sub">' + sub + '</div>' +
      '<div class="res-break">' + br + '</div>' +
      '<div class="res-actions"><button type="button" id="btnNextPanel" class="btn btn-gold">' + nextLabel + '</button></div>';
  }

  function renderControls() {
    var ph = game.phase;
    var busy = ui.busy;
    var betC = $('betControls'), playC = $('playControls'), resC = $('resultControls');
    var label = $('phaseLabel'), sub = $('phaseSub');

    betC.classList.add('hidden');
    playC.classList.add('hidden');
    resC.classList.add('hidden');

    if (ph === 'betting') {
      betC.classList.remove('hidden');
      if (ui.selectedBet > game.chips) adjustSelectedBet();
      var roundShown = game.round + 1;
      if (game.chips < 10) {
        label.textContent = '已破产';
        sub.textContent = '筹码不足 10';
        if (!ui.modal && !busy) ui.modal = 'bankrupt'; // 由本帧后续 renderModal 弹出
      } else {
        label.textContent = '请选择下注';
        sub.textContent = '第 ' + roundShown + ' 局 · 初始筹码 ' + START_CHIPS;
      }
      var btns = betC.querySelectorAll('.bet-btn');
      for (var i = 0; i < btns.length; i++) {
        var b = parseInt(btns[i].getAttribute('data-bet'), 10);
        btns[i].classList.toggle('selected', b === ui.selectedBet);
        btns[i].disabled = busy || b > game.chips || game.chips < 10;
      }
      $('btnStart').disabled = busy || game.chips < 10 || ui.selectedBet > game.chips;
      return;
    }

    if (ph === 'playerTurn') {
      playC.classList.remove('hidden');
      playC.classList.remove('bust-mode');
      $('btnHit').classList.remove('hidden');
      $('btnStand').classList.remove('hidden');
      $('btnPeek').classList.remove('hidden');
      var pev = G.evaluateHand(game.playerHand);
      label.textContent = '你的回合';
      sub.textContent = (pev.total) + ' 点' + (pev.soft && !pev.bust ? '（软）' : '');
      $('btnHit').disabled = busy;
      $('btnStand').disabled = busy;
      var peekBtn = $('btnPeek');
      peekBtn.disabled = busy || game.peekUsed || game.chips < G.PEEK_COST;
      var pt = peekBtn.querySelector('.cost');
      if (pt) pt.textContent = game.peekUsed ? '已用' : String(G.PEEK_COST);
      $('btnTransfer').classList.add('hidden');
      $('btnConcede').classList.add('hidden');
      return;
    }

    if (ph === 'playerBust' || ph === 'playerForcedBust') {
      playC.classList.remove('hidden');
      playC.classList.add('bust-mode');
      // ART-08：选弃阶段隐藏禁用的加牌/停牌/偷看，只保留 转嫁 + 认输
      $('btnHit').classList.add('hidden');
      $('btnStand').classList.add('hidden');
      $('btnPeek').classList.add('hidden');
      var info = G.getTransferInfo(game, 'player');
      var reverse = ph === 'playerForcedBust';
      label.textContent = reverse ? '反甩机会！' : '爆牌！';
      sub.textContent = '爆 ' + info.total + ' 点 · 请抉择';
      var tb = $('btnTransfer');
      if (info.can) {
        tb.classList.remove('hidden');
        tb.disabled = busy;
        $('transferLabel').textContent = (reverse ? '反甩' : '转嫁') + ' 付' + info.fee;
      } else {
        tb.classList.add('hidden');
      }
      $('btnConcede').classList.remove('hidden');
      $('btnConcede').disabled = busy;
      return;
    }

    if (ph === 'aiTurn' || ph === 'aiBust' || ph === 'aiForcedBust') {
      playC.classList.remove('hidden');
      playC.classList.remove('bust-mode');
      $('btnHit').classList.remove('hidden');
      $('btnStand').classList.remove('hidden');
      $('btnPeek').classList.remove('hidden');
      label.textContent = '对手回合';
      sub.textContent = '对手思考中…';
      $('btnHit').disabled = true;
      $('btnStand').disabled = true;
      $('btnPeek').disabled = true;
      $('btnTransfer').classList.add('hidden');
      $('btnConcede').classList.add('hidden');
      return;
    }

    if (ph === 'roundOver') {
      resC.classList.remove('hidden');
      label.textContent = '本局结束';
      var r = game.lastResult;
      sub.textContent = r ? '净变动 ' + signed(r.totalDelta) + ' 筹码' : '';
      var nextBtn = $('btnNext');
      nextBtn.disabled = busy;
      nextBtn.innerHTML = game.chips < 10 ? '筹码不足 · 继续' : '下一局 <kbd>空格</kbd>';
      return;
    }
  }

  function renderLogToggle() {
    var sb = document.querySelector('.sidebar');
    var btn = $('btnLogToggle');
    if (sb) sb.classList.toggle('log-collapsed', !!ui.logCollapsed);
    if (btn) {
      btn.textContent = ui.logCollapsed ? '展开' : '收起';
      btn.setAttribute('aria-expanded', ui.logCollapsed ? 'false' : 'true');
    }
  }

  function toggleLog() {
    ui.logCollapsed = !ui.logCollapsed;
    renderLogToggle();
  }

  function renderLog() {
    var list = $('logList');
    var entries = game.log || [];
    for (var i = 0; i < entries.length; i++) {
      var e = entries[i];
      if (e.id <= ui.logLastId) continue;
      ui.logLastId = e.id;
      var div = document.createElement('div');
      div.className = 'log-entry k-' + (e.kind || 'sys');
      div.textContent = e.text;
      list.appendChild(div);
      while (list.children.length > 260) list.removeChild(list.firstChild);
    }
    list.scrollTop = list.scrollHeight;
    $('logCount').textContent = entries.length + ' 条';
    renderLogToggle();
  }

  var R_PEEK = G.PEEK_COST;
  var R_FEE10 = G.feeFor(10), R_FEE20 = G.feeFor(20), R_FEE50 = G.feeFor(50);
  var R_PAY21 = Math.round(20 * 1.2), R_PAY5 = 40;
  var RULES_HTML =
    '<h3>目标</h3>' +
    '<p>你与一位 AI 对手各拿 3 张牌比点数，尽量靠近 21 点而不超过。起手 3 张，超过 21 点不再立刻输——弃 1 张牌、付转嫁费（下注的 60%，向上取整），把「强制摸 1 张」甩给对手！</p>' +
    '<h3>牌点与牌型</h3>' +
    '<ul>' +
    '<li>单副 52 张，每局重新洗牌；双方轮流各发 3 张。你的 3 张全明，对手前 2 张明、第 3 张暗。</li>' +
    '<li>A 自动取 1 或 11 中最有利的值；2–9 按面值；J / Q / K 算 10。</li>' +
    '<li><b>爆牌</b>：点数 &gt; 21。<b>21 点</b>：点数 = 21（胜时 +1.2×下注，即 6:5）。<b>五龙</b>：手牌 ≥ 5 张且 ≤ 21 点（胜时 +2×下注，与 21 点重叠按五龙）。先比点数，五龙只影响胜方赔率，不改变大小。</li>' +
    '<li>可以无限加牌，直到停牌或爆牌。</li>' +
    '</ul>' +
    '<h3>你的回合</h3>' +
    '<ul>' +
    '<li><b>加牌 [H]</b>：抽 1 张；未爆可继续行动。</li>' +
    '<li><b>停牌 [S]</b>：锁定手牌，轮到对手。</li>' +
    '<li><b>偷看 [P]（' + R_PEEK + ' 筹码，每局 1 次）</b>：仅未爆时可用；立即扣 ' + R_PEEK + ' 筹码，永久揭开对手第 3 张暗牌。对手会察觉并调整打法。偷看不消耗行动。</li>' +
    '<li>起手 3 张即爆牌时，同样由你先选择转嫁或认输。</li>' +
    '</ul>' +
    '<h3>爆点转嫁（核心）</h3>' +
    '<p>爆牌后若同时满足以下条件，可以<b>转嫁</b>：</p>' +
    '<ul>' +
    '<li>本局自己的<b>转嫁令牌</b>还没用（每方每局 1 枚）；</li>' +
    '<li>付得起<b>转嫁费 = 下注的 60%（即 3/5，向上取整）</b>：下注 10→' + R_FEE10 + '、20→' + R_FEE20 + '、50→' + R_FEE50 + '；</li>' +
    '<li>弃掉 1 张牌后，剩余手牌点数 ≤ 21。点击高亮牌弃掉（金框为默认最优：弃后剩余点数最大），也可点「转嫁」按钮直接采用最优弃牌。</li>' +
    '</ul>' +
    '<p>发动后：弃 1 张牌 → 立即付转嫁费给对手 → <b>双方手牌全部摊开</b> → 对手被<b>强制摸 1 张并停牌</b>。对手摸后若没爆，立即摊牌结算；若也爆了，且对手令牌未用、能弃牌，就可以<b>反甩</b>回来。每方只有 1 枚令牌，所以转嫁链最多 2 次。强制摸牌结算后不再追加普通加牌。不满足条件或放弃转嫁，只能<b>认输</b>。</p>' +
    '<h3>结算</h3>' +
    '<ul>' +
    '<li>爆牌的一方输；都未爆则先比点数（五龙只影响胜方赔率，不改变大小），点数高者胜；同点为平局：退回下注（下注净变化 0）；已付的偷看/转嫁费不退，实际净变化 = −已付费用。</li>' +
    '<li>赔付按<b>获胜方</b>牌型：普通胜 +1×下注；21 点 6:5（+1.2×）；五龙 +2×。例：下注 20，21 点胜 +' + R_PAY21 + '，五龙胜 +' + R_PAY5 + '。</li>' +
    '<li>你输：−1×下注（对手胜只收本金，无额外赔付；结算最多扣到 0，筹码不为负）。</li>' +
    '<li>偷看费、转嫁费都是即时支付、不退还（平局也不退）。AI 发起转嫁时，你会收到它的转嫁费。</li>' +
    '<li>下注不预扣，只在结算时算净输赢；所有额外费用必须当时付得起。</li>' +
    '</ul>' +
    '<h3>筹码与破产</h3>' +
    '<ul>' +
    '<li>初始筹码 ' + START_CHIPS + '；每局下注 10 / 20 / 50（不能超过当前筹码）。</li>' +
    '<li>筹码 &lt; 10 视为破产：弹出结算，可重置为 ' + START_CHIPS + ' 重新开始；最高筹码记录会保留。</li>' +
    '</ul>' +
    '<h3>三位对手（每局开始前可选择）</h3>' +
    '<p>小呆（简单，憨憨新手）、老K（普通，稳健老手）、读心者（困难，算牌怪才）；反甩：小呆 70% 概率（30% 忘记），老K / 读心者必定反甩。点开下方可看三档详细阈值。</p>' +
    '<details class="rules-details"><summary>三档对手详细阈值（点开）</summary>' +
    '<ul>' +
    '<li><b>小呆（简单）</b>：≤15 必加牌，≥16 停；被偷看后 ≤14 加、≥15 停；弃牌后剩余 ≥19 才转嫁；反甩 70% 概率（30% 忘记）。</li>' +
    '<li><b>老K（普通）</b>：≤16 加牌、≥17 看局势——领先就停，不领先且 &lt;20 继续加；被偷看后未领先 ≥16 就停；弃牌后剩余 ≥17 且不低于你才转嫁；必定反甩。</li>' +
    '<li><b>读心者（困难）</b>：按已见牌计算下一张安全率；落后时只要还有安全牌就继续加；被偷看后若有一张 A 按 11 计算且总点为 17（软 17）反而继续压；估算对手直接输率（未计反甩）&gt;25% 才转嫁；必定反甩。</li>' +
    '</ul></details>' +
    '<h3>操作</h3>' +
    '<ul>' +
    '<li>快捷键：<span class="hl-cyan">H</span> 加牌 · <span class="hl-cyan">S</span> 停牌 · <span class="hl-cyan">P</span> 偷看 · <span class="hl-cyan">空格</span> 开始 / 下一局 · <span class="hl-cyan">Esc</span> 关闭弹窗。</li>' +
    '<li>动画播放与对手回合期间输入会锁定，请稍候。</li>' +
    '</ul>';

  function renderModal() {
    var root = $('modalRoot');
    if (!ui.modal) {
      root.classList.add('hidden');
      root.dataset.modal = '';
      root.innerHTML = '';
      return;
    }
    if (root.dataset.modal === ui.modal) {
      root.classList.remove('hidden');
      return;
    }
    root.dataset.modal = ui.modal;
    root.classList.remove('hidden');
    mobileScrollTop(); // 窄屏弹窗为 fixed，滚动回顶部以保持弹窗完整位于首屏
    if (ui.modal === 'rules') {
      root.innerHTML =
        '<div class="modal-panel" role="dialog" aria-label="规则说明">' +
        '<div class="modal-head"><span>规则说明 · 爆点转嫁</span><button type="button" class="modal-x" id="btnRulesClose">关闭 [Esc]</button></div>' +
        '<div class="modal-body" id="rulesBody">' + RULES_HTML + '</div>' +
        '<div class="modal-foot"><button type="button" class="btn btn-cyan" id="btnRulesOk">知道了</button></div>' +
        '</div>';
      var close = function () { closeRules(); };
      $('btnRulesClose').addEventListener('click', close);
      $('btnRulesOk').addEventListener('click', close);
      $('rulesBody').scrollTop = 0;
    } else if (ui.modal === 'bankrupt') {
      root.innerHTML =
        '<div class="modal-panel red bankrupt" role="dialog" aria-label="破产">' +
        '<div class="modal-head"><span>破产结算</span></div>' +
        '<div class="bankrupt-body">' +
        '<div class="bankrupt-title">破 产 !</div>' +
        '<div class="bankrupt-text">筹码不足 <b>10</b>，无法继续下注。<br>可以重置为 <b>' + START_CHIPS + '</b> 筹码重新开始。</div>' +
        '<div class="bankrupt-stats">本局最高筹码：<span>' + game.maxChips + '</span>　｜　已进行 <span>' + game.round + '</span> 局</div>' +
        '</div>' +
        '<div class="bankrupt-actions"><button type="button" class="btn btn-gold" id="btnResetBankrupt">重置为 ' + START_CHIPS + ' 继续 [空格]</button></div>' +
        '</div>';
      $('btnResetBankrupt').addEventListener('click', onResetBankrupt);
    }
  }

  function renderAll() {
    renderTop();
    renderInfos();
    renderHands();
    renderOppSelect();
    renderTable();
    renderControls();
    renderLog();
    renderModal();
  }

  /* ============================================================
   * 特效 / 动画辅助
   * ============================================================ */
  function flash(color) {
    var f = $('flash');
    f.className = 'flash ' + (color || '');
    void f.offsetWidth;
    f.classList.add('go');
    setTimeout(function () { if (f.classList.contains('go')) f.className = 'flash ' + (color || ''); }, 460);
  }

  function shake() {
    var el = $('stage-inner');
    el.classList.remove('shake');
    void el.offsetWidth;
    el.classList.add('shake');
    setTimeout(function () { el.classList.remove('shake'); }, 400);
  }

  var bannerSeq = 0;
  function showBanner(text, color, duration) {
    var el = $('fxBanner');
    var epoch = platformEpoch;
    bannerSeq++;
    var seq = bannerSeq;
    el.textContent = text;
    el.className = 'fx-banner ' + (color || 'gold');
    void el.offsetWidth;
    el.classList.add('show');
    el.classList.remove('hidden');
    return new Promise(function (resolve) {
      setTimeout(function () {
        if (seq === bannerSeq) {
          el.className = 'fx-banner hidden';
        }
        // 平台重置/换局（resetForPlatform）后旧动画链不再恢复，避免改写新局 UI 状态
        if (epoch === platformEpoch) resolve();
      }, duration || 800);
    });
  }
  function hideBanner() {
    bannerSeq++;
    $('fxBanner').className = 'fx-banner hidden';
  }

  function isOnScreen(x, y) { return x > -60 && x < 700 && y > -60 && y < 420; }

  // 帧动画 sheet：kind = 'transfer' | 'bust' | 'win'
  // transfer 时 x,y 为终点，fromX,fromY 为起点
  function fxSheet(kind, x, y, fromX, fromY, short) {
    var layer = $('fxLayer');
    var mobile = isMobileLayout();
    var baseSize = kind === 'transfer' ? 32 : 64;
    var size = mobile ? baseSize * 2 : baseSize; // 移动端 2× 整数倍像素放大
    if (mobile) {
      // 固定在视口内的特效：锚点若在视口外（例如注入态），钳到视口内保证可见
      var vw = window.innerWidth || 320, vh = window.innerHeight || 568, hp = size / 2 + 4;
      x = Math.max(hp, Math.min(vw - hp, x));
      y = Math.max(hp, Math.min(vh - hp, y));
      if (fromX != null) {
        fromX = Math.max(hp, Math.min(vw - hp, fromX));
        fromY = Math.max(hp, Math.min(vh - hp, fromY));
      }
    }
    var okAsset = kind === 'transfer' ? A.ok.fxTransfer : kind === 'bust' ? A.ok.fxBust : A.ok.fxWin;
    if (okAsset) {
      var el = document.createElement('div');
      el.className = 'fly-sheet sheet-' + kind + (mobile ? ' fx-2x' : '') + (kind === 'win' && short ? ' short' : '');
      el.style.left = (x - size / 2) + 'px';
      el.style.top = (y - size / 2) + 'px';
      if (kind === 'transfer') {
        var fdx = (fromX == null ? x : fromX) - x;
        var fdy = (fromY == null ? y : fromY) - y;
        el.style.setProperty('--fx', fdx + 'px');
        el.style.setProperty('--fy', fdy + 'px');
        // 素材火球朝右（尾在左）：按飞行方向旋转 90°，保持整数像素硬边
        var rot = 0;
        if (Math.abs(fdy) >= Math.abs(fdx)) rot = fdy > 0 ? -90 : 90;
        else rot = fdx > 0 ? 0 : 180;
        el.style.setProperty('--rot', rot + 'deg');
      }
      layer.appendChild(el);
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 1100);
      return true;
    }
    if (kind === 'transfer') {
      // 降级：程序化像素箭头（移动端同样 2×）
      var a = document.createElement('div');
      a.className = 'fly-arrow';
      var as = mobile ? 64 : 32;
      a.style.left = (x - as / 2) + 'px';
      a.style.top = (y - as / 2) + 'px';
      a.style.width = as + 'px';
      a.style.height = as + 'px';
      a.style.backgroundImage = 'url("' + P.getSprite('arrow').toDataURL() + '")';
      a.style.backgroundSize = as + 'px ' + as + 'px';
      var fx = (fromX == null ? x : fromX) - x;
      var fy = (fromY == null ? y : fromY) - y;
      layer.appendChild(a);
      var arot = 0;
      if (Math.abs(fy) >= Math.abs(fx)) arot = fy > 0 ? -90 : 90; else arot = fx > 0 ? 0 : 180;
      try {
        var anim = a.animate([
          { transform: 'translate(' + fx + 'px,' + fy + 'px) rotate(' + arot + 'deg)' },
          { transform: 'translate(0,0) rotate(' + arot + 'deg)' }
        ], { duration: 520, easing: 'steps(8, end)', fill: 'forwards' });
        anim.onfinish = function () { if (a.parentNode) a.parentNode.removeChild(a); };
      } catch (e) { if (a.parentNode) a.parentNode.removeChild(a); }
      setTimeout(function () { if (a.parentNode) a.parentNode.removeChild(a); }, 900);
      return true;
    }
    return false;
  }

  // 像素粒子爆发（fxCanvas）
  var particles = [];
  var fxRaf = null;
  var fxLastT = 0;
  function fxBurst(x, y, colors, count) {
    var mobile = isMobileLayout();
    if (mobile) {
      syncFxCanvas();
      x = Math.max(10, Math.min((window.innerWidth || 320) - 10, x));
      y = Math.max(10, Math.min((window.innerHeight || 568) - 10, y));
    }
    var spBase = mobile ? 1.5 : 1.0, spRange = mobile ? 3.8 : 3.0;
    var szBig = mobile ? 4 : 3, szSm = mobile ? 3 : 2;
    for (var i = 0; i < count; i++) {
      var ang = Math.random() * Math.PI * 2;
      var sp = spBase + Math.random() * spRange;
      particles.push({
        x: x, y: y,
        vx: Math.cos(ang) * sp,
        vy: Math.sin(ang) * sp - 1.0,
        life: 0,
        max: 24 + Math.floor(Math.random() * 16),
        color: colors[i % colors.length],
        size: Math.random() < 0.35 ? szBig : szSm
      });
    }
    if (!fxRaf) {
      fxLastT = 0;
      fxRaf = requestAnimationFrame(fxTick);
    }
  }
  function fxTick(t) {
    var cv = $('fxCanvas');
    var ctx = cv.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    if (!fxLastT) fxLastT = t;
    var dt = Math.min(3, Math.max(0.3, (t - fxLastT) / 16.67));
    fxLastT = t;
    var W = cv.width || 640, H = cv.height || 360;
    ctx.clearRect(0, 0, W, H);
    for (var i = particles.length - 1; i >= 0; i--) {
      var p = particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 0.09 * dt;
      p.life += dt;
      if (p.life >= p.max) { particles.splice(i, 1); continue; }
      ctx.fillStyle = p.color;
      ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
    }
    if (particles.length) {
      fxRaf = requestAnimationFrame(fxTick);
    } else {
      fxRaf = null;
      ctx.clearRect(0, 0, W, H);
    }
  }

  function flyText(text, x, y, cls) {
    var mobile = isMobileLayout();
    if (mobile) {
      var vw = window.innerWidth || 320, vh = window.innerHeight || 568;
      x = Math.max(14, Math.min(vw - 14, x));
      y = Math.max(26, Math.min(vh - 14, y));
    }
    var el = document.createElement('div');
    el.className = 'fly-text ' + (cls || 'gold');
    el.textContent = text;
    el.style.left = x + 'px';
    el.style.top = y + 'px';
    el.style.transform = 'translate(-50%, 0)';
    $('fxLayer').appendChild(el);
    try {
      var a = el.animate([
        { transform: 'translate(-50%, 0)' },
        { transform: 'translate(-50%, ' + (mobile ? -28 : -18) + 'px)' }
      ], { duration: 700, easing: 'steps(4, end)', fill: 'both' });
      a.onfinish = function () { if (el.parentNode) el.parentNode.removeChild(el); };
    } catch (e) { /* ignore */ }
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 1000);
  }

  function chipBg(el, value, big) {
    if (A.ok.chips) {
      var frame = value === 50 ? 2 : value === 20 ? 1 : 0;
      el.style.backgroundImage = 'url("' + ASSETS.chips + '")';
      el.style.backgroundSize = big ? '192px 48px' : '96px 24px';
      el.style.backgroundPosition = (-frame * (big ? 48 : 24)) + 'px 0';
    } else {
      var name = value === 50 ? 'chip50' : value === 20 ? 'chip20' : 'chip10';
      el.style.backgroundImage = 'url("' + P.getSprite(name).toDataURL() + '")';
      el.style.backgroundSize = big ? '48px 48px' : '24px 24px';
      el.style.backgroundPosition = '0 0';
    }
  }

  function flyChips(from, to, value, count) {
    var layer = $('fxLayer');
    var mobile = isMobileLayout();
    if (mobile) {
      var vwC = window.innerWidth || 320, vhC = window.innerHeight || 568;
      from = { x: Math.max(24, Math.min(vwC - 24, from.x)), y: Math.max(24, Math.min(vhC - 24, from.y)) };
      to = { x: Math.max(24, Math.min(vwC - 24, to.x)), y: Math.max(24, Math.min(vhC - 24, to.y)) };
    }
    for (var i = 0; i < count; i++) {
      var el = document.createElement('div');
      el.className = 'fly-chip' + (mobile ? ' fx-2x' : '');
      chipBg(el, value, mobile);
      layer.appendChild(el);
      var ox = (i - (count - 1) / 2) * (mobile ? 16 : 10);
      var oy = (i % 2) * (mobile ? 8 : 5) - (mobile ? 4 : 2);
      var half = mobile ? 24 : 12;
      var sx = from.x - half + ox, sy = from.y - half + oy;
      var ex = to.x - half, ey = to.y - half;
      el.style.transform = 'translate(' + sx + 'px,' + sy + 'px)';
      (function (node, sxv, syv, exv, eyv, delay) {
        try {
          var a = node.animate([
            { transform: 'translate(' + sxv + 'px,' + syv + 'px)' },
            { transform: 'translate(' + exv + 'px,' + eyv + 'px)' }
          ], { duration: 420, delay: delay, easing: 'steps(6, end)', fill: 'both' });
          a.onfinish = function () { if (node.parentNode) node.parentNode.removeChild(node); };
        } catch (e) { /* ignore */ }
        setTimeout(function () { if (node.parentNode) node.parentNode.removeChild(node); }, 1400);
      })(el, sx, sy, ex, ey, i * 60);
    }
  }

  function flyCardToDiscard(card, fromPt, toPt) {
    if (!card) return;
    var mobile = isMobileLayout();
    var w = mobile ? 64 : 32, h = mobile ? 96 : 48;
    if (mobile) {
      var vwD = window.innerWidth || 320, vhD = window.innerHeight || 568;
      var cxD = function (v, lim) { return Math.max(lim / 2, Math.min(v - lim / 2, v)); };
      fromPt = { x: cxD(fromPt.x, vwD), y: cxD(fromPt.y, vhD) };
      toPt = { x: cxD(toPt.x, vwD), y: cxD(toPt.y, vhD) };
      // 保证完整卡面在视口内
      fromPt.x = Math.max(w / 2, Math.min(vwD - w / 2, fromPt.x));
      fromPt.y = Math.max(h / 2, Math.min(vhD - h / 2, fromPt.y));
      toPt.x = Math.max(w / 2, Math.min(vwD - w / 2, toPt.x));
      toPt.y = Math.max(h / 2, Math.min(vhD - h / 2, toPt.y));
    }
    var el = makeCardEl(card, true, mobile);
    el.style.left = '0';
    el.style.top = '0';
    var sx = fromPt.x - w / 2, sy = fromPt.y - h / 2;
    var ex = toPt.x - w / 2, ey = toPt.y - h / 2;
    el.style.transform = 'translate(' + sx + 'px,' + sy + 'px)';
    $('fxLayer').appendChild(el);
    try {
      var a = el.animate([
        { transform: 'translate(' + sx + 'px,' + sy + 'px)' },
        { transform: 'translate(' + ex + 'px,' + ey + 'px)' }
      ], { duration: 360, easing: 'steps(6, end)', fill: 'both' });
      a.onfinish = function () { if (el.parentNode) el.parentNode.removeChild(el); };
    } catch (e) { if (el.parentNode) el.parentNode.removeChild(el); }
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 700);
  }

  function showAiBubble(text, kind) {
    if (ui.bubbleTimer) clearTimeout(ui.bubbleTimer);
    ui.bubble = { text: text, kind: kind || 'ai' };
    renderTable();
    ui.bubbleTimer = setTimeout(function () {
      ui.bubble = null;
      ui.bubbleTimer = null;
      renderTable();
    }, 2300);
  }
  function clearBubble() {
    if (ui.bubbleTimer) { clearTimeout(ui.bubbleTimer); ui.bubbleTimer = null; }
    ui.bubble = null;
  }

  function toast(text) {
    var el = $('toast');
    el.textContent = text;
    el.classList.remove('hidden');
    if (ui.toastTimer) clearTimeout(ui.toastTimer);
    ui.toastTimer = setTimeout(function () { el.classList.add('hidden'); }, 1700);
  }

  /* ---------- 组合特效 ---------- */
  async function ensureBustFx(side) {
    if (!ui.bustFx || ui.bustFx.round !== game.round) ui.bustFx = { round: game.round };
    if (ui.bustFx[side]) return;
    ui.bustFx[side] = true;
    var p = G.PERSONALITIES[game.personality];
    var at = fxAnchor(side === 'player' ? 'playerHand' : 'aiHand');
    Sfx.play('bust');
    flash('');
    shake();
    fxSheet('bust', at.x, at.y - 6);
    await showBanner(side === 'player' ? '爆牌！' : p.name + ' 爆牌！', 'red', 760);
  }

  async function fiveFx(side) {
    var at = fxAnchor(side === 'player' ? 'playerHand' : 'aiHand');
    Sfx.play('five');
    flash('cyan');
    fxSheet('win', at.x, at.y - 6);
    fxBurst(at.x, at.y - 6, [P.PALETTE.c, P.PALETTE.g, P.PALETTE.m, P.PALETTE.w], 34);
    await showBanner('五龙！', 'gold', 950);
  }

  async function revealAiFlip() {
    if (!game.revealAI || game.aiHand.length <= game.hiddenIndex) return;
    var hiddenCard = game.aiHand[game.hiddenIndex];
    if (!hiddenCard) return;
    ui.flipCardId = hiddenCard.id;
    Sfx.play('flip');
    renderHands();
    await sleep(280);
    ui.flipCardId = null;
    renderHands();
  }

  /* ============================================================
   * 对局流程
   * ============================================================ */

  // 开局发牌
  async function startNewRound() {
    if (ui.busy || ui.modal) return;
    if (game.phase !== 'betting') return;
    if (game.chips < 10) { openBankrupt(); return; }
    if (ui.selectedBet > game.chips) { toast('筹码不足以下注 ' + ui.selectedBet); return; }
    var res = G.startRound(game, ui.selectedBet);
    if (!res.ok) {
      if (res.reason === 'bankrupt') openBankrupt();
      else toast('无法开始对局');
      renderAll();
      return;
    }
    Sfx.play('click');
    ui.busy = true;
    ui.showResult = false;
    ui.bustFx = null;
    ui.newCardIds = [];
    ui.flipCardId = null;
    clearBubble();
    ui.reveal = { player: 0, ai: 0 };
    renderAll();
    mobileScrollTo($('tableZone'), 'start');
    if (platformFastDeal) {
      platformFastDeal = false;
      ui.reveal = null;
      ui.newCardIds = [];
      ui.busy = false;
      renderAll();
      mobileScrollTo($('playerZone'), 'start');
      return;
    }
    await sleep(180);

    for (var i = 0; i < 3; i++) {
      ui.reveal.player = i + 1;
      ui.newCardIds = [game.playerHand[i].id];
      Sfx.play('deal');
      renderAll();
      await sleep(150);
      ui.reveal.ai = i + 1;
      ui.newCardIds = [game.aiHand[i].id];
      Sfx.play('deal');
      renderAll();
      await sleep(150);
    }
    ui.reveal = null;
    ui.newCardIds = [];
    renderAll();
    await sleep(140);

    if (game.phase === 'playerBust') {
      await ensureBustFx('player');
      renderAll();
    }
    ui.busy = false;
    renderAll();
    mobileScrollTo($('playerZone'), 'start');
  }

  // 玩家加牌
  async function onHit() {
    if (ui.busy || ui.modal) return;
    if (game.phase !== 'playerTurn') return;
    ui.busy = true;
    clearBubble();
    var res = G.playerHit(game);
    if (!res.ok) { ui.busy = false; renderAll(); return; }
    Sfx.play('hit');
    ui.newCardIds = [res.card.id];
    renderAll();
    ui.newCardIds = [];
    await sleep(280);

    if (res.bust) {
      await ensureBustFx('player');
      renderAll();
      ui.busy = false;
      renderAll();
      mobileScrollTo($('playerZone'), 'start');
      return;
    }
    if (res.eval.twentyOne) {
      Sfx.play('bingo');
      var ha1 = fxAnchor('playerHand');
      flyText('21 点！', ha1.x, ha1.y - 12, 'gold');
    } else if (res.eval.fiveDragon) {
      var ha2 = fxAnchor('playerHand');
      flyText('五龙！', ha2.x, ha2.y - 12, 'gold');
    }
    renderAll();
    ui.busy = false;
    renderAll();
    mobileScrollTo($('playerZone'), 'start'); // 手牌换行后仍保持手牌+按钮在视口内
  }

  // 玩家停牌 → AI 回合
  async function onStand() {
    if (ui.busy || ui.modal) return;
    if (game.phase !== 'playerTurn') return;
    ui.busy = true;
    clearBubble();
    var res = G.playerStand(game);
    if (!res.ok) { ui.busy = false; renderAll(); return; }
    Sfx.play('click');
    renderAll();
    await sleep(200);
    await runAiTurn();
  }

  // 玩家偷看
  async function onPeek() {
    if (ui.busy || ui.modal) return;
    if (game.phase !== 'playerTurn') return;
    var res = G.playerPeek(game);
    if (!res.ok) {
      toast(res.reason === 'poor' ? '筹码不足 ' + G.PEEK_COST + '，无法偷看' : res.reason === 'used' ? '本局已经偷看过了' : '现在不能偷看');
      return;
    }
    ui.busy = true;
    clearBubble();
    Sfx.play('peek');
    var pa5 = fxAnchor('playerAvatar');
    flyText('-5', pa5.x + 26, pa5.y - 18, 'minus');
    ui.flipCardId = res.card.id;
    renderAll();
    await sleep(320);
    ui.flipCardId = null;
    renderAll();
    var p = G.PERSONALITIES[game.personality];
    await sleep(120);
    showAiBubble(p.name + '：' + p.peekReact, 'peek');
    log(p.name + ' 察觉到被偷看，调整打法：「' + p.peekReact + '」', 'ai');
    Sfx.play('alert');
    await sleep(720);
    ui.busy = false;
    renderAll();
  }

  // 玩家转嫁 / 反甩
  async function onTransfer(chosenIndex) {
    if (ui.busy || ui.modal) return;
    if (game.phase !== 'playerBust' && game.phase !== 'playerForcedBust') return;
    var info = G.getTransferInfo(game, 'player');
    if (!info.can) return;
    var idx = typeof chosenIndex === 'number' ? chosenIndex : info.best[0];
    if (info.legal.indexOf(idx) === -1) return;

    var wasRevealed = game.revealAI;
    ui.busy = true;
    clearBubble();
    renderAll();
    var res = G.playerTransfer(game, idx);
    if (!res.ok) { ui.busy = false; renderAll(); return; }

    await animateTransfer('player', res, wasRevealed);

    if (game.phase === 'aiForcedBust') {
      await ensureBustFx('ai');
      await handleAiBust();
      return;
    }
    if (game.phase === 'roundOver') {
      await finishRound();
      return;
    }
    ui.busy = false;
    renderAll();
  }

  // 玩家认输
  async function onConcede() {
    if (ui.busy || ui.modal) return;
    if (game.phase !== 'playerBust' && game.phase !== 'playerForcedBust') return;
    ui.busy = true;
    clearBubble();
    var res = G.playerConcede(game);
    if (!res.ok) { ui.busy = false; renderAll(); return; }
    renderAll();
    await finishRound();
  }

  // 转嫁动画（状态已变更）
  async function animateTransfer(by, res, wasRevealed) {
    var mobile = isMobileLayout();
    var fromC, toC, fromAv, toAv, discardFrom, discardTo;
    if (mobile) {
      // 移动端：使用视口坐标锚点（DOM getBoundingClientRect）
      var byPlayer = by === 'player';
      fromC = fxAnchor(byPlayer ? 'playerHand' : 'aiHand');
      toC = fxAnchor(byPlayer ? 'aiHand' : 'playerHand');
      fromAv = fxAnchor(byPlayer ? 'playerAvatar' : 'aiAvatar');
      toAv = fxAnchor(byPlayer ? 'aiAvatar' : 'playerAvatar');
      discardFrom = fromC;
      discardTo = fxAnchor('discard');
    } else {
      fromC = by === 'player' ? PLAYER_HAND_C : AI_HAND_C;
      toC = by === 'player' ? AI_HAND_C : PLAYER_HAND_C;
      fromAv = by === 'player' ? PLAYER_AVATAR : AI_AVATAR;
      toAv = by === 'player' ? AI_AVATAR : PLAYER_AVATAR;
      discardFrom = { x: fromC.x - 70, y: fromC.y - 6 };
      discardTo = DISCARD_C;
    }

    Sfx.play('transfer');
    flyCardToDiscard(res.discarded, discardFrom, discardTo);
    if (mobile) {
      fxSheet('transfer', toC.x, toC.y, fromC.x, fromC.y);
      flyText('-' + res.fee, fromAv.x, fromAv.y - 22, 'minus');
      flyText('+' + res.fee, toAv.x, toAv.y - 22, 'plus');
    } else {
      fxSheet('transfer', toC.x, toC.y - 8, fromC.x, fromC.y - 8);
      flyText('-' + res.fee, fromAv.x + 26, fromAv.y - 18, 'minus');
      flyText('+' + res.fee, toAv.x + 26, toAv.y - 18, 'plus');
    }
    await sleep(160);

    if (!wasRevealed && res.forcedCard && game.aiHand.length > game.hiddenIndex) {
      ui.flipCardId = game.aiHand[game.hiddenIndex].id;
    }
    ui.newCardIds = res.forcedCard ? [res.forcedCard.id] : [];
    renderAll();
    ui.newCardIds = [];
    Sfx.play('flip');
    await sleep(300);
    ui.flipCardId = null;
    Sfx.play('deal');
    renderAll();
    await sleep(240);
    renderAll();
  }

  // AI 回合主循环（调用时 ui.busy = true）
  async function runAiTurn() {
    ui.busy = true;
    var begin = G.aiBeginTurn(game);
    renderAll();
    mobileScrollTo($('oppZone'), 'start');
    if (!begin.ok) { ui.busy = false; renderAll(); return; }
    if (begin.bust) {
      await handleAiBust();
      return;
    }
    var p = G.PERSONALITIES[game.personality];
    var guard = 0;
    while (game.phase === 'aiTurn' && guard++ < 40) {
      await sleep(360);
      var mv = G.aiNextMove(game);
      if (mv.action === 'bust') {
        G.aiBeginTurn(game);
        break;
      }
      if (mv.action === 'hit') {
        var line = pickLine(p.hitLines);
        showAiBubble(line, 'ai');
        log(line + '（' + mv.reason + '）', 'ai');
        Sfx.play('alert');
        await sleep(440);
        var res = G.aiHit(game);
        if (!res.ok) break;
        Sfx.play('hit');
        ui.newCardIds = [res.card.id];
        renderAll();
        ui.newCardIds = [];
        await sleep(300);
        if (res.bust) {
          await ensureBustFx('ai');
          renderAll();
          break;
        }
      } else {
        // 停牌
        var sline = pickLine(p.standLines);
        showAiBubble(sline, 'ai');
        log(sline + '（' + mv.reason + '）', 'ai');
        await sleep(400);
        var wasRev = game.revealAI;
        G.aiStand(game);
        if (!wasRev) await revealAiFlip();
        await finishRound();
        return;
      }
    }
    if (game.phase === 'aiBust' || game.phase === 'aiForcedBust') {
      await handleAiBust();
      return;
    }
    if (game.phase === 'roundOver') {
      await finishRound();
      return;
    }
    ui.busy = false;
    renderAll();
  }

  // AI 爆牌后的决策与执行（调用时 ui.busy = true）
  async function handleAiBust() {
    var p = G.PERSONALITIES[game.personality];
    renderAll();
    await sleep(260);
    var dec = G.aiBustDecision(game);
    if (dec.action === 'transfer') {
      var line = dec.reverse ? p.reverseLine : p.transferLine;
      showAiBubble(line, 'ai');
      log(p.name + ' 判定' + (dec.reverse ? '反甩' : '转嫁') + '：' + dec.reason + '。', 'ai');
      Sfx.play('alert');
      await sleep(480);

      var wasRevealed = game.revealAI;
      var res = G.aiTransfer(game);
      if (!res.ok) {
        G.aiConcede(game);
        if (!wasRevealed) await revealAiFlip();
        await finishRound();
        return;
      }
      await animateTransfer('ai', res, wasRevealed);

      if (game.phase === 'playerForcedBust') {
        await ensureBustFx('player');
        renderAll();
        ui.busy = false;
        renderAll();
        mobileScrollTo($('playerZone'), 'start');
        return;
      }
      await finishRound();
      return;
    }
    // 认输
    showAiBubble(p.concedeLine, 'ai');
    log(p.name + ' 认输（' + dec.reason + '）。', 'ai');
    await sleep(420);
    var wasRev = game.revealAI;
    G.aiConcede(game);
    await ensureBustFx('ai');
    if (!wasRev) await revealAiFlip();
    await finishRound();
  }

  // 结算演出（调用时 ui.busy = true、phase = roundOver）
  async function finishRound() {
    var r = game.lastResult;
    if (!r) { ui.busy = false; renderAll(); return; }
    renderAll();
    await sleep(140);

    if (r.playerEval.bust) {
      await ensureBustFx('player');
    }
    if (r.aiEval.bust) {
      await ensureBustFx('ai');
    }

    var fiveSide = null;
    if (r.winner === 'player' && r.playerEval.fiveDragon) fiveSide = 'player';
    else if (r.winner === 'ai' && r.aiEval.fiveDragon) fiveSide = 'ai';
    if (fiveSide) {
      await fiveFx(fiveSide);
    }

    // 筹码飞行动画与音效（移动端用视口锚点）
    var mobile = isMobileLayout();
    var potAt = fxAnchor('pot');
    var pAv = fxAnchor('playerAvatar');
    var winX = pAv.x + (mobile ? 40 : 10);
    if (r.totalDelta > 0) {
      flyChips(potAt, pAv, game.bet, 4);
      if (r.winner === 'player') {
        if (r.multiplier > 1) {
          Sfx.play('bigwin');
          fxSheet('win', winX, pAv.y);
        } else {
          // ART-13：普通胜也播一段短促的像素星光/彩带
          Sfx.play('win');
          fxSheet('win', winX, pAv.y, null, null, true);
        }
      } else {
        Sfx.play('chip');
      }
    } else if (r.totalDelta < 0) {
      flyChips(pAv, potAt, game.bet, 4);
      Sfx.play('lose');
    } else {
      Sfx.play('tie');
    }
    await sleep(430);

    // 破产音效提示
    if (game.chips < 10) Sfx.play('bankrupt');
    ui.showResult = true;
    ui.busy = false;
    renderAll();
    mobileScrollTo($('resultPanel'), 'center');
  }

  /* ============================================================
   * 下一局 / 破产 / 弹窗 / 事件
   * ============================================================ */
  function adjustSelectedBet() {
    if (ui.selectedBet > game.chips) {
      var opts = [50, 20, 10];
      ui.selectedBet = 10;
      for (var i = 0; i < opts.length; i++) {
        if (opts[i] <= game.chips) { ui.selectedBet = opts[i]; break; }
      }
    }
  }

  function onNext() {
    if (ui.busy) return;
    if (game.phase !== 'roundOver') return;
    if (game.chips < 10) { openBankrupt(); return; }
    var res = G.nextRound(game);
    if (!res.ok) {
      if (res.reason === 'bankrupt') openBankrupt();
      return;
    }
    ui.showResult = false;
    ui.bustFx = null;
    clearBubble();
    adjustSelectedBet();
    Sfx.play('click');
    renderAll();
    mobileScrollTop();
  }

  function openBankrupt() {
    ui.modal = 'bankrupt';
    Sfx.play('bankrupt');
    renderAll();
  }

  function onResetBankrupt() {
    if (ui.busy || ui.modal !== 'bankrupt') return;
    G.resetBankrupt(game);
    ui.modal = null;
    ui.showResult = false;
    ui.bustFx = null;
    clearBubble();
    adjustSelectedBet();
    Sfx.play('win');
    renderAll();
    mobileScrollTop();
  }

  function openRules() {
    if (ui.modal === 'bankrupt') return;
    ui.modal = 'rules';
    Sfx.play('click');
    renderAll();
  }
  function closeRules() {
    if (ui.modal !== 'rules') return;
    ui.modal = null;
    Sfx.play('click');
    renderAll();
  }

  function toggleSound() {
    Sfx.enabled = !Sfx.enabled;
    lsSet('bd21_sound', Sfx.enabled ? '1' : '0');
    if (Sfx.enabled) Sfx.play('click');
    renderTop();
  }

  function bindEvents() {
    // 下注按钮
    var betBtns = document.querySelectorAll('.bet-btn');
    for (var i = 0; i < betBtns.length; i++) {
      betBtns[i].addEventListener('click', function (e) {
        if (ui.busy || ui.modal || game.phase !== 'betting') return;
        var b = parseInt(e.currentTarget.getAttribute('data-bet'), 10);
        if (b > game.chips) return;
        ui.selectedBet = b;
        Sfx.play('select');
        renderAll();
      });
    }
    $('btnStart').addEventListener('click', startNewRound);
    $('btnHit').addEventListener('click', onHit);
    $('btnStand').addEventListener('click', onStand);
    $('btnPeek').addEventListener('click', onPeek);
    $('btnTransfer').addEventListener('click', function () { onTransfer(); });
    $('btnConcede').addEventListener('click', onConcede);
    $('btnNext').addEventListener('click', onNext);
    $('btnRules').addEventListener('click', openRules);
    $('btnSound').addEventListener('click', toggleSound);
    var lt = $('btnLogToggle');
    if (lt) lt.addEventListener('click', toggleLog);

    $('modalRoot').addEventListener('click', function (e) {
      if (e.target === $('modalRoot') && ui.modal === 'rules') closeRules();
    });

    // 首次交互解锁音频
    document.addEventListener('pointerdown', function () { Sfx.init(); }, { once: true });

    window.addEventListener('keydown', function (e) {
      if (e.repeat) return;
      var k = (e.key || '').toLowerCase();
      if (k === 'escape') {
        if (ui.modal === 'rules') closeRules();
        return;
      }
      if (ui.modal === 'bankrupt') {
        if (k === ' ' || k === 'enter') { e.preventDefault(); onResetBankrupt(); }
        return;
      }
      if (ui.modal) return;
      if (k === 'h') { e.preventDefault(); onHit(); }
      else if (k === 's') { e.preventDefault(); onStand(); }
      else if (k === 'p') { e.preventDefault(); onPeek(); }
      else if (k === ' ' || k === 'enter') {
        e.preventDefault();
        if (game.phase === 'betting') startNewRound();
        else if (game.phase === 'roundOver') onNext();
      }
    });
  }

  function resetForPlatform(chips, maxChips, personality, fastDeal) {
    platformEpoch++;
    platformFastDeal = !!fastDeal;
    hideBanner();
    var fxLayerEl = $('fxLayer');
    if (fxLayerEl) fxLayerEl.innerHTML = '';
    try { $('fxBanner').className = 'fx-banner hidden'; } catch (e) { /* ignore */ }
    var prev = game ? game.personality : 'medium';
    game = G.createGame({ chips: chips, personality: personality || prev });
    if (maxChips != null) game.maxChips = Math.max(game.maxChips || 0, maxChips);
    ui.busy = false;
    ui.modal = null;
    ui.showResult = false;
    ui.reveal = null;
    ui.newCardIds = [];
    ui.flipCardId = null;
    ui.bubble = null;
    ui.bustFx = null;
    ui.logLastId = 0;
    ui.selectedBet = 20;
    ui.lastChips = game.chips;
    if (ui.bubbleTimer) { clearTimeout(ui.bubbleTimer); ui.bubbleTimer = null; }
    if (ui.toastTimer) { clearTimeout(ui.toastTimer); ui.toastTimer = null; }
    var toastEl = $('toast'); if (toastEl) toastEl.classList.add('hidden');
    var modalRoot = $('modalRoot'); if (modalRoot) modalRoot.classList.add('hidden');
    adjustSelectedBet();
    renderAll();
    return game;
  }

  function selectBet(b) {
    b = parseInt(b, 10);
    if (G.BET_OPTIONS.indexOf(b) === -1) return false;
    if (b > game.chips) return false;
    ui.selectedBet = b;
    renderAll();
    return true;
  }

  function setMuted(muted) {
    Sfx.enabled = !muted;
    if (Sfx.enabled) Sfx.init();
    renderTop();
  }

  // 调试/自动化测试句柄（不影响游戏逻辑）
  window.__BD21 = {
    getState: function () { return game; },
    getUi: function () { return ui; },
    startNewRound: startNewRound,
    onHit: onHit,
    onStand: onStand,
    onPeek: onPeek,
    onTransfer: onTransfer,
    onConcede: onConcede,
    onNext: onNext,
    renderAll: renderAll,
    assets: function () { return A.ok; },
    isReady: function () { return readyFlag; },
    selectBet: selectBet,
    resetForPlatform: resetForPlatform,
    setMuted: setMuted,
    unlockAudio: function () { Sfx.init(); },
    evalHand: function (cards) { return G.evaluateHand(cards); }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
