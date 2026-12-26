/* Lumen hero scene — an interactive Gaussian-splat field, drawn with Canvas 2D.
   It is decorative, pauses off-screen / in background tabs, and renders a static
   frame when the visitor prefers reduced motion. */
(function () {
  'use strict';

  var canvas = document.querySelector('[data-splats]');
  if (!canvas) return;
  var hero = canvas.closest('[data-hero]') || canvas.parentNode;
  var ctx = canvas.getContext ? canvas.getContext('2d') : null;
  if (!ctx) return;

  var reduceQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  var reduced = reduceQuery.matches;
  var TAU = Math.PI * 2;
  var width = 0, height = 0, dpr = 1;
  var mobile = false;
  var orbit = [], dust = [], bursts = [];
  var time = reduced ? 14.2 : 0;
  var raf = 0, last = 0, running = false, visible = true;
  var pointer = { x: 0, y: 0, tx: 0, ty: 0 };
  var burstRandom = mulberry32(0x5a17c0de);

  var palette = [
    { rgb: [190, 215, 255], weight: 4.0 },   // ice blue
    { rgb: [112, 148, 255], weight: 2.6 },   // deep blue
    { rgb: [255, 190, 128], weight: 1.35 },  // warm amber
    { rgb: [188, 170, 255], weight: 1.3 },   // violet
    { rgb: [242, 246, 255], weight: 4.4 }    // soft white
  ];

  function mulberry32(seed) {
    var value = seed >>> 0;
    return function () {
      value += 0x6D2B79F5;
      var t = value;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function makeSprite(rgb) {
    var sprite = document.createElement('canvas');
    sprite.width = sprite.height = 96;
    var s = sprite.getContext('2d');
    var gradient = s.createRadialGradient(48, 48, 0, 48, 48, 48);
    gradient.addColorStop(0, 'rgba(' + rgb.join(',') + ',0.98)');
    gradient.addColorStop(0.13, 'rgba(' + rgb.join(',') + ',0.78)');
    gradient.addColorStop(0.34, 'rgba(' + rgb.join(',') + ',0.3)');
    gradient.addColorStop(0.64, 'rgba(' + rgb.join(',') + ',0.075)');
    gradient.addColorStop(1, 'rgba(' + rgb.join(',') + ',0)');
    s.fillStyle = gradient;
    s.fillRect(0, 0, 96, 96);
    return sprite;
  }
  var sprites = palette.map(function (item) { return makeSprite(item.rgb); });

  function pickColor(rand, allowed) {
    var total = 0;
    var indexes = allowed || palette.map(function (_, index) { return index; });
    indexes.forEach(function (index) { total += palette[index].weight; });
    var value = rand() * total;
    for (var i = 0; i < indexes.length; i++) {
      value -= palette[indexes[i]].weight;
      if (value <= 0) return indexes[i];
    }
    return indexes[indexes.length - 1];
  }

  function build() {
    var rect = canvas.getBoundingClientRect();
    width = Math.max(1, rect.width || window.innerWidth);
    height = Math.max(1, rect.height || window.innerHeight);
    mobile = width < 720;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    var rand = mulberry32(0x0d0c2026);
    var orbitCount = mobile ? 48 : (width < 1100 ? 64 : 90);
    var dustCount = mobile ? 46 : (width < 1200 ? 66 : 96);
    var orbitRadius = mobile ? width * 0.66 : Math.min(width * 0.27, height * 0.51);

    orbit = [];
    for (var i = 0; i < orbitCount; i++) {
      var band = Math.pow(rand(), 0.72);
      var radius = orbitRadius * (0.17 + 0.83 * band);
      var bokeh = rand() < 0.15;
      var size = bokeh ? (28 + rand() * 44) : (1.8 + Math.pow(rand(), 2.1) * 9.4);
      if (mobile) size *= 0.84;
      orbit.push({
        kind: 'orbit',
        angle: rand() * TAU,
        radius: radius,
        tilt: -0.3 + (rand() - 0.5) * 0.58,
        flat: 0.23 + rand() * 0.32,
        speed: (0.022 + rand() * 0.055) * (rand() < 0.14 ? -1 : 1),
        size: size,
        alpha: bokeh ? (0.075 + rand() * 0.12) : (0.24 + rand() * 0.38),
        color: bokeh ? pickColor(rand, [1, 2, 3]) : pickColor(rand),
        phase: rand() * TAU,
        depth: 0.65 + rand() * 0.35
      });
    }
    orbit.sort(function (a, b) { return b.size - a.size; });

    dust = [];
    for (var j = 0; j < dustCount; j++) {
      var colorRoll = rand();
      dust.push({
        kind: 'dust',
        x: rand() * width,
        y: rand() * height,
        vx: (rand() - 0.5) * 6.5,
        vy: -(1.8 + rand() * 7.9),
        size: 0.7 + rand() * 1.6,
        alpha: 0.22 + rand() * 0.5,
        color: colorRoll < 0.64 ? 4 : (colorRoll < 0.88 ? 0 : 2),
        depth: 0.3 + rand() * 0.7
      });
    }
    bursts = [];
    hero.dataset.splatCount = String(orbit.length + dust.length);
  }

  function drawBursts(dt) {
    for (var i = bursts.length - 1; i >= 0; i--) {
      var p = bursts[i];
      p.age += dt;
      var t = p.age / p.life;
      if (t >= 1) {
        bursts.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      var drag = Math.pow(0.08, dt);
      p.vx *= drag;
      p.vy *= drag;
      p.vy -= 13 * dt;
      var size = p.size * (1 - t * 0.45);
      var alpha = p.alpha * Math.pow(1 - t, 1.7);
      ctx.globalAlpha = alpha;
      ctx.drawImage(sprites[p.color], p.x - size / 2, p.y - size / 2, size, size);
    }
  }

  function draw(dt) {
    ctx.clearRect(0, 0, width, height);

    var cx = width * (mobile ? 0.71 : 0.715) + pointer.x * 20;
    var cy = height * (mobile ? 0.655 : 0.47) + pointer.y * 14;
    var orbitRadius = mobile ? width * 0.66 : Math.min(width * 0.27, height * 0.51);

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // Faint orbital guides give the cloud a sense of geometry and depth.
    var rings = [
      { r: 1.0, flat: 0.285, tilt: -0.3, alpha: 0.07 },
      { r: 0.68, flat: 0.265, tilt: -0.47, alpha: 0.09, dash: true },
      { r: 0.42, flat: 0.235, tilt: 0.15, alpha: 0.052 }
    ];
    rings.forEach(function (ring) {
      ctx.beginPath();
      ctx.setLineDash(ring.dash ? [2, 8] : []);
      ctx.lineDashOffset = ring.dash ? -time * 7 : 0;
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(188, 211, 252,' + ring.alpha + ')';
      ctx.ellipse(cx, cy, ring.r * orbitRadius, ring.r * orbitRadius * ring.flat, ring.tilt, 0, TAU);
      ctx.stroke();
    });
    ctx.setLineDash([]);

    orbit.forEach(function (p) {
      var angle = p.angle + time * p.speed;
      var ox = Math.cos(angle) * p.radius;
      var oy = Math.sin(angle) * p.radius * p.flat;
      var cosTilt = Math.cos(p.tilt);
      var sinTilt = Math.sin(p.tilt);
      var x = cx + ox * cosTilt - oy * sinTilt + pointer.x * p.depth * 25;
      var y = cy + ox * sinTilt + oy * cosTilt + pointer.y * p.depth * 17;
      var breathe = 0.5 + 0.5 * Math.sin(angle + p.phase);
      var size = p.size * (0.82 + breathe * 0.26);
      ctx.globalAlpha = p.alpha * (0.68 + breathe * 0.32);
      ctx.drawImage(sprites[p.color], x - size / 2, y - size / 2, size, size);
    });

    dust.forEach(function (p) {
      if (!reduced && dt > 0) {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (p.y < -18) { p.y = height + 18; p.x = (p.x * 1.37 + width * 0.19) % width; }
        if (p.x < -18) p.x = width + 18;
        if (p.x > width + 18) p.x = -18;
      }
      var size = p.size;
      ctx.globalAlpha = p.alpha * (0.8 + 0.2 * Math.sin(time * 0.45 + p.x * 0.015));
      ctx.drawImage(sprites[p.color], p.x - size / 2, p.y - size / 2, size, size);
    });

    drawBursts(dt);
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  function loop(now) {
    if (!running) return;
    if (!last) last = now;
    var dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    if (dt > 0) time += dt;
    var ease = Math.min(1, dt * 2.8);
    pointer.x += (pointer.tx - pointer.x) * ease;
    pointer.y += (pointer.ty - pointer.y) * ease;
    draw(dt);
    raf = window.requestAnimationFrame(loop);
  }

  function updateRunning() {
    var shouldRun = visible && !document.hidden && !reduced;
    if (shouldRun && !running) {
      running = true;
      last = 0;
      hero.dataset.splatsState = 'running';
      raf = window.requestAnimationFrame(loop);
    } else if (!shouldRun && running) {
      running = false;
      window.cancelAnimationFrame(raf);
      raf = 0;
      hero.dataset.splatsState = reduced ? 'static' : 'paused';
    }
    if (!running) {
      if (reduced && visible) {
        time = 14.2;
        pointer.x = pointer.y = 0;
        draw(0);
      }
      hero.dataset.splatsState = reduced ? 'static' : (visible ? 'paused' : 'offscreen');
    }
  }

  function spawnBurst(x, y) {
    if (reduced) return;
    var count = mobile ? 8 : 12;
    for (var i = 0; i < count; i++) {
      var angle = burstRandom() * TAU;
      var speed = 42 + burstRandom() * 135;
      bursts.push({
        x: x,
        y: y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: 3 + burstRandom() * 13,
        color: [1, 2, 3, 4][Math.floor(burstRandom() * 4)],
        age: 0,
        life: 0.75 + burstRandom() * 0.65,
        alpha: 0.5 + burstRandom() * 0.4
      });
    }
  }

  hero.addEventListener('pointermove', function (event) {
    if (reduced || !visible) return;
    pointer.tx = Math.max(-1, Math.min(1, (event.clientX / width - 0.5) * 2));
    pointer.ty = Math.max(-1, Math.min(1, (event.clientY / height - 0.5) * 2));
  }, { passive: true });
  hero.addEventListener('pointerleave', function () {
    pointer.tx = 0;
    pointer.ty = 0;
  });
  hero.addEventListener('pointerdown', function (event) {
    if (event.button > 0 && event.pointerType === 'mouse') return;
    if (event.target && event.target.closest && event.target.closest('a, button, input, select, textarea, [role="button"]')) return;
    var rect = canvas.getBoundingClientRect();
    spawnBurst(event.clientX - rect.left, event.clientY - rect.top);
  }, { passive: true });

  var resizeTimer = 0;
  window.addEventListener('resize', function () {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(function () {
      build();
      if (!running) draw(0);
    }, 140);
  }, { passive: true });

  document.addEventListener('visibilitychange', updateRunning);

  if ('IntersectionObserver' in window) {
    var sceneObserver = new IntersectionObserver(function (entries) {
      visible = entries[0].isIntersecting;
      updateRunning();
    }, { threshold: 0.01 });
    sceneObserver.observe(hero);
  }

  function onReducedChange(event) {
    reduced = event.matches;
    if (reduced) {
      bursts = [];
      pointer.tx = pointer.ty = 0;
    }
    updateRunning();
  }
  if (reduceQuery.addEventListener) reduceQuery.addEventListener('change', onReducedChange);
  else if (reduceQuery.addListener) reduceQuery.addListener(onReducedChange);

  build();
  updateRunning();
  window.__LUMEN_SPLATS__ = {
    isReduced: function () { return reduced; },
    isRunning: function () { return running; },
    count: function () { return orbit.length + dust.length; }
  };
})();
