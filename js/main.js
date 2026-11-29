(function () {
  'use strict';

  function initFadeUp() {
    var items = document.querySelectorAll('.fade-up');

    if (!('IntersectionObserver' in window)) {
      items.forEach(function (el) { el.classList.add('visible'); });
      return;
    }

    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) {
          en.target.classList.add('visible');
          io.unobserve(en.target);
        }
      });
    }, { threshold: 0.15 });

    items.forEach(function (el) { io.observe(el); });
  }

  var MAX_TILT_DEG = 14;
  var TILT_LERP = 0.14;

  function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }

  function initTiltButton(wrap) {
    var btn = wrap.querySelector('.hero-tilt-btn');
    if (!btn) return;

    var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    var finePointer = window.matchMedia('(pointer: fine)');

    var curRx = 0, curRy = 0;
    var targetRx = 0, targetRy = 0;
    var isHovered = false;
    var rafId = 0;

    function isEnabled() {
      return !reduceMotion.matches && finePointer.matches;
    }

    function applyTransform(rx, ry) {
      btn.style.transform =
      'rotateX(' + rx.toFixed(2) + 'deg) rotateY(' + ry.toFixed(2) + 'deg) scale(var(--tilt-scale, 1))';
    }

    function tick() {
      rafId = 0;
      curRx += (targetRx - curRx) * TILT_LERP;
      curRy += (targetRy - curRy) * TILT_LERP;

      var settled = !isHovered &&
      Math.abs(curRx - targetRx) < 0.01 &&
      Math.abs(curRy - targetRy) < 0.01;

      if (settled) {
        curRx = 0;
        curRy = 0;
        applyTransform(0, 0);
        return;
      }

      applyTransform(curRx, curRy);
      rafId = requestAnimationFrame(tick);
    }

    function ensureTicking() {
      if (!rafId) rafId = requestAnimationFrame(tick);
    }

    applyTransform(0, 0);

    wrap.addEventListener('mousemove', function (e) {
      if (!isEnabled()) return;
      isHovered = true;

      var rect = wrap.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      var nx = clamp((e.clientX - (rect.left + rect.width * 0.5)) / (rect.width * 0.5), -1, 1);
      var ny = clamp((e.clientY - (rect.top + rect.height * 0.5)) / (rect.height * 0.5), -1, 1);
      targetRx = -ny * MAX_TILT_DEG;
      targetRy = nx * MAX_TILT_DEG;
      ensureTicking();
    });

    wrap.addEventListener('mouseleave', function () {
      isHovered = false;
      targetRx = 0;
      targetRy = 0;
      if (isEnabled() || curRx !== 0 || curRy !== 0) ensureTicking();
    });
  }

  function initTiltButtons() {
    document.querySelectorAll('.hero-tilt-wrap').forEach(initTiltButton);
  }

  var ASCII_CFG = { hue: 255, fontSize: 14, speed: 1 };
  var RAMP = ' .·:-~=+*#%@';
  var MAX_LEVEL = RAMP.length - 1;
  var FONT_STACK = "ui-monospace, 'JetBrains Mono', Menlo, Consolas, monospace";

  var BG_PIXEL_U32 = (255 << 24) | (16 << 16) | (10 << 8) | 11;

  function buildLevelColors(hue, maxLevel) {
    var colors = [];
    for (var i = 0; i <= maxLevel; i++) {
      var k = i / maxLevel;
      colors.push(
        'hsla(' + (hue + k * 25) + ',80%,' + (15 + k * 45) + '%,' + (0.35 + 0.5 * k).toFixed(3) + ')'
      );
    }
    return colors;
  }

  function fillNoiseTables(cols, rows, t, T) {
    var t04 = t * 0.4, t025 = t * 0.25, t02 = t * 0.2, t03 = t * 0.3, t035 = t * 0.35;
    var x, y;

    for (x = 0; x < cols; x++) {
      var u = x * 0.045;
      T.colTermA[x] = u + t04;
      T.colSinB[x] = Math.sin(u * 1.7 + t025) * 1.8;
      var uc = u * 0.8 + t02;
      T.colCosC[x] = Math.cos(uc);
      T.colSinC[x] = Math.sin(uc);
    }

    for (y = 0; y < rows; y++) {
      var w = y * 0.095;
      T.rowTermB[y] = w * 1.1 - t035;
      T.rowSinA[y] = Math.sin(w * 1.3 - t03) * 1.5;
      var wc = w * 0.8;
      T.rowCosC[y] = Math.cos(wc);
      T.rowSinC[y] = Math.sin(wc);
    }
  }

  function initAsciiHero() {
    var canvas = document.getElementById('asciiCanvas');
    if (!canvas) return;
    var ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var L = MAX_LEVEL;
    var totalStamps = L + 1;

    var W = 0, H = 0;
    var fs = ASCII_CFG.fontSize;
    var cellW = 9, cellH = 16;
    var cols = 0, rows = 0;
    var aspect = 1;

    var frameImageData = null;
    var framePixels = new Uint32Array(0);

    var stampStarts = new Int32Array(totalStamps);
    var stampEnds = new Int32Array(totalStamps);
    var stampOffsets = new Int32Array(0);
    var stampColors = new Uint32Array(0);

    var tables = {};

    var mouse = { x: -999, y: -999, s: 0 };
    var ripples = [];
    var rafId = 0;
    var isVisible = true;

    function buildGlyphStamps() {
      var tile = document.createElement('canvas');
      tile.width = cellW;
      tile.height = cellH;
      var tctx = tile.getContext('2d', { willReadFrequently: true });
      if (!tctx) return;

      var levelColors = buildLevelColors(ASCII_CFG.hue, L);
      var tempOffsets = [];
      var tempColors = [];

      stampStarts[0] = 0;
      stampEnds[0] = 0;

      for (var i = 1; i <= L; i++) {
        stampStarts[i] = tempOffsets.length;

        tctx.fillStyle = '#0B0A10';
        tctx.fillRect(0, 0, cellW, cellH);
        tctx.font = fs + 'px ' + FONT_STACK;
        tctx.textBaseline = 'middle';
        tctx.fillStyle = levelColors[i];
        tctx.fillText(RAMP.charAt(i), 0, cellH * 0.5);

        var data = tctx.getImageData(0, 0, cellW, cellH).data;
        var u32 = new Uint32Array(data.buffer);

        for (var py = 0; py < cellH; py++) {
          for (var px = 0; px < cellW; px++) {
            var idx = py * cellW + px;
            if (data[idx * 4] > 15 || data[idx * 4 + 1] > 14 || data[idx * 4 + 2] > 22) {
              tempOffsets.push(py * W + px);
              tempColors.push(u32[idx]);
            }
          }
        }
        stampEnds[i] = tempOffsets.length;
      }

      stampOffsets = new Int32Array(tempOffsets);
      stampColors = new Uint32Array(tempColors);
    }

    function setup() {
      var rect = canvas.getBoundingClientRect();
      W = Math.max(1, Math.floor(rect.width || window.innerWidth));
      H = Math.max(1, Math.floor(rect.height || window.innerHeight));
      canvas.width = W;
      canvas.height = H;

      fs = W < 600 ? Math.max(10, ASCII_CFG.fontSize - 3) : ASCII_CFG.fontSize;
      ctx.font = fs + 'px ' + FONT_STACK;
      cellW = Math.max(6, Math.round(ctx.measureText('M').width || fs * 0.6));
      cellH = Math.max(10, Math.round(fs * 1.15));
      cols = Math.floor(W / cellW);
      rows = Math.floor(H / cellH);
      aspect = cellH / cellW;

      tables = {
        colTermA: new Float32Array(cols),
 colSinB: new Float32Array(cols),
 colCosC: new Float32Array(cols),
 colSinC: new Float32Array(cols),
 rowTermB: new Float32Array(rows),
 rowSinA: new Float32Array(rows),
 rowCosC: new Float32Array(rows),
 rowSinC: new Float32Array(rows)
      };

      buildGlyphStamps();

      frameImageData = ctx.createImageData(W, H);
      framePixels = new Uint32Array(frameImageData.data.buffer);
    }

    function startLoop() {
      if (!rafId && !reduceMotion && isVisible && !document.hidden) {
        rafId = requestAnimationFrame(frame);
      }
    }

    function stopLoop() {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    }

    function frame(now) {
      rafId = 0;
      if (!frameImageData || !isVisible || document.hidden) return;

      var t = now * 0.001 * ASCII_CFG.speed;

      mouse.s = Math.max(0, mouse.s - 0.012);
      for (var i = ripples.length - 1; i >= 0; i--) {
        if (t - ripples[i].t0 > 3) ripples.splice(i, 1);
      }

      framePixels.fill(BG_PIXEL_U32);
      fillNoiseTables(cols, rows, t, tables);

      var colTermA = tables.colTermA, colSinB = tables.colSinB;
      var colCosC = tables.colCosC, colSinC = tables.colSinC;
      var rowTermB = tables.rowTermB, rowSinA = tables.rowSinA;
      var rowCosC = tables.rowCosC, rowSinC = tables.rowSinC;

      var hasMouse = mouse.s > 0.005;
      var mx = mouse.x;
      var my = mouse.y;
      var ms = mouse.s * 0.6;
      var t7 = t * 7;
      var mouseMaxRadiusSq = 48 * 48;
      var rippleCount = ripples.length;

      for (var y = 0; y < rows; y++) {
        var rTermB = rowTermB[y];
        var rSinA = rowSinA[y];
        var rCosC = rowCosC[y];
        var rSinC = rowSinC[y];
        var rowPixelBase = y * cellH * W;

        var dyMouse = (y - my) * aspect;
        var dyMouseSq = dyMouse * dyMouse;
        var rowNearMouse = hasMouse && dyMouseSq < mouseMaxRadiusSq;

        for (var x = 0; x < cols; x++) {
          var a = Math.sin(colTermA[x] + rSinA);
          var b = Math.sin(rTermB + colSinB[x]);
          var c = colSinC[x] * rCosC + colCosC[x] * rSinC;
          var raw = (a + b + c) * 0.16666667 + 0.5;
          var v = raw * raw * 1.3;

          if (rowNearMouse) {
            var dx = x - mx;
            var dSq = dx * dx + dyMouseSq;
            if (dSq < mouseMaxRadiusSq) {
              var d = Math.sqrt(dSq);
              v += ms * Math.sin(d * 0.5 - t7) * Math.exp(-d * 0.06);
            }
          }

          for (var rIdx = 0; rIdx < rippleCount; rIdx++) {
            var r = ripples[rIdx];
            var age = t - r.t0;
            var waveR = age * 40;
            var dyR = (y - r.y) * aspect;
            var dxR = x - r.x;
            if (Math.abs(dxR) <= waveR + 12 && Math.abs(dyR) <= waveR + 12) {
              var dd = Math.sqrt(dxR * dxR + dyR * dyR) - waveR;
              if (dd > -12 && dd < 12) {
                v += 0.8 * Math.exp(-dd * dd * 0.0416667) * Math.exp(-age);
              }
            }
          }

          var stampId = v <= 0 ? 0 : v >= 1 ? L : (v * L) | 0;
          if (stampId > 0) {
            var basePixel = rowPixelBase + x * cellW;
            var sEnd = stampEnds[stampId];
            for (var k = stampStarts[stampId]; k < sEnd; k++) {
              framePixels[basePixel + stampOffsets[k]] = stampColors[k];
            }
          }
        }
      }

      ctx.putImageData(frameImageData, 0, 0);
      startLoop();
    }

    function updatePointer(e) {
      var rect = canvas.getBoundingClientRect();
      if (e.clientY < rect.top || e.clientY > rect.bottom) return false;
      mouse.x = (e.clientX - rect.left) / cellW;
      mouse.y = (e.clientY - rect.top) / cellH;
      mouse.s = 1;
      return true;
    }

    var resizeTimer = 0;
    function onResize() {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () {
        setup();
        if (reduceMotion) frame(performance.now());
      }, 100);
    }

    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (entries) {
        for (var i = 0; i < entries.length; i++) isVisible = entries[i].isIntersecting;
        if (isVisible) startLoop(); else stopLoop();
      }, { threshold: 0.01 }).observe(canvas);
    }

    window.addEventListener('pointermove', updatePointer, { passive: true });
    window.addEventListener('pointerdown', function (e) {
      if (!updatePointer(e)) return;
      ripples.push({
        x: mouse.x,
        y: mouse.y,
        t0: performance.now() * 0.001 * ASCII_CFG.speed
      });
    }, { passive: true });
    window.addEventListener('resize', onResize);
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) stopLoop(); else startLoop();
    });

      setup();
      if (reduceMotion) {
        isVisible = true;
        frame(performance.now());
      } else {
        startLoop();
      }
  }

  initFadeUp();
  initTiltButtons();
  initAsciiHero();
})();
