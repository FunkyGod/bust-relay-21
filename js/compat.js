/*
 * 小工具 / Chrome 61 兼容基线检测（经典脚本，ES5）
 * - flex gap 需实际测量布局行为，不能用 CSS.supports('gap') 代替
 * - :focus-visible 不可用时回退到 :focus 基线样式
 */
(function () {
  'use strict';

  function supportsFlexGap() {
    var flex = document.createElement('div');
    flex.style.position = 'absolute';
    flex.style.visibility = 'hidden';
    flex.style.display = 'flex';
    flex.style.flexDirection = 'column';
    flex.style.rowGap = '1px';
    flex.appendChild(document.createElement('div'));
    flex.appendChild(document.createElement('div'));
    document.body.appendChild(flex);
    var supported = flex.scrollHeight === 1;
    if (flex.parentNode) flex.parentNode.removeChild(flex);
    return supported;
  }

  function supportsFocusVisible() {
    try {
      return !!(window.CSS && window.CSS.supports && window.CSS.supports('selector(:focus-visible)'));
    } catch (e) {
      return false;
    }
  }

  function detect() {
    var root = document.documentElement;
    if (!supportsFlexGap()) root.classList.add('no-flex-gap');
    if (!supportsFocusVisible()) root.classList.add('no-focus-visible');
  }

  if (document.body) detect();
  else document.addEventListener('DOMContentLoaded', detect);
})();
