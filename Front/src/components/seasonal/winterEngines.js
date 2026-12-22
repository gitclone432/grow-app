// Canvas engines for the winter theme. One canvas per effect, no DOM particles.
// Every loop pauses when the tab is hidden or the canvas is off screen.

const rand = (a, b) => a + Math.random() * (b - a);
const TAU = Math.PI * 2;

export function isLowEndDevice() {
  const cores = navigator.hardwareConcurrency || 4;
  const narrow = window.matchMedia?.('(max-width: 767px)').matches;
  return cores <= 4 || !!narrow;
}

function makeCrystalSprite(size, color) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  const m = size / 2;
  g.strokeStyle = color;
  g.lineWidth = Math.max(1, size / 14);
  g.lineCap = 'round';
  g.translate(m, m);
  for (let i = 0; i < 6; i += 1) {
    g.rotate(Math.PI / 3);
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(0, -m * 0.9);
    g.moveTo(0, -m * 0.52);
    g.lineTo(-m * 0.24, -m * 0.72);
    g.moveTo(0, -m * 0.52);
    g.lineTo(m * 0.24, -m * 0.72);
    g.stroke();
  }
  return c;
}

// Depth layers: far (small, slow, dim) → near (bigger, faster, brighter).
const LAYERS = [
  { size: [0.7, 1.4], speed: [12, 22], alpha: [0.3, 0.5], sway: 8 },
  { size: [1.4, 2.4], speed: [24, 38], alpha: [0.5, 0.75], sway: 14 },
  { size: [2.4, 3.6], speed: [42, 62], alpha: [0.7, 0.95], sway: 22 },
];

/**
 * Falling snow on a canvas that fills its CSS box.
 * Returns { blizzard(ms), destroy() }.
 */
export function createSnowField(canvas, {
  count = 60,
  layers = [0, 1, 2],
  weights = [0.45, 0.35, 0.2],
  color = '255,255,255',
  crystals = 0,
  speedScale = 1,
  maxPool = 1,
  minCount = 12,
} = {}) {
  const ctx = canvas.getContext('2d');
  const sprite = crystals ? makeCrystalSprite(28, `rgba(${color},0.95)`) : null;

  let w = 0;
  let h = 0;
  let raf = 0;
  let running = false;
  let visible = !document.hidden;
  let onScreen = true;
  let last = 0;
  let time = 0;
  let base = count;
  let active = count;
  let speedMul = 1;
  let targetSpeed = 1;
  let wind = 0;
  let targetWind = 0;
  let blizzardTimer = 0;
  let fpsAcc = 0;
  let fpsFrames = 0;

  const pickLayer = () => {
    const r = Math.random();
    let acc = 0;
    for (let i = 0; i < layers.length; i += 1) {
      acc += weights[i];
      if (r <= acc) return layers[i];
    }
    return layers[layers.length - 1];
  };

  const pool = [];
  for (let i = 0; i < count * maxPool; i += 1) {
    const crystal = i < crystals;
    pool.push({ on: i < count, crystal, layer: crystal ? (i % 2 ? 2 : 1) : 1 });
  }

  function init(f, fromTop) {
    if (!f.crystal) f.layer = pickLayer();
    const L = LAYERS[f.layer];
    f.r = f.crystal ? rand(4.5, 7.5) : rand(L.size[0], L.size[1]);
    f.vy = rand(L.speed[0], L.speed[1]) * speedScale * (f.crystal ? 0.6 : 1);
    f.a = rand(L.alpha[0], L.alpha[1]);
    f.sway = L.sway;
    f.ph = Math.random() * TAU;
    f.fq = rand(0.4, 1.1);
    f.x = Math.random() * w;
    f.y = fromTop ? -f.r - Math.random() * 40 : Math.random() * h;
    f.rot = Math.random() * TAU;
    f.vr = rand(-0.6, 0.6);
  }

  function draw() {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = `rgb(${color})`;
    for (let i = 0; i < pool.length; i += 1) {
      const f = pool[i];
      if (!f.on || f.crystal) continue;
      ctx.globalAlpha = f.a;
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, TAU);
      ctx.fill();
    }
    if (sprite) {
      for (let i = 0; i < crystals; i += 1) {
        const f = pool[i];
        if (!f.on) continue;
        ctx.globalAlpha = f.a;
        ctx.save();
        ctx.translate(f.x, f.y);
        ctx.rotate(f.rot);
        ctx.drawImage(sprite, -f.r, -f.r, f.r * 2, f.r * 2);
        ctx.restore();
      }
    }
    ctx.globalAlpha = 1;
  }

  function frame(t) {
    raf = requestAnimationFrame(frame);
    let dt = (t - last) / 1000;
    last = t;
    if (dt > 0.1) dt = 0.1;

    // Adaptive quality: if frames run slower than ~45 fps for 2 s, thin the snow.
    fpsAcc += dt;
    fpsFrames += 1;
    if (fpsAcc >= 2) {
      if (targetSpeed === 1 && fpsAcc / fpsFrames > 1 / 45 && base > minCount) {
        base = Math.max(minCount, Math.floor(base * 0.7));
        active = base;
      }
      fpsAcc = 0;
      fpsFrames = 0;
    }

    const k = Math.min(1, dt * 2);
    speedMul += (targetSpeed - speedMul) * k;
    wind += (targetWind - wind) * k;
    time += dt;

    for (let i = 0; i < pool.length; i += 1) {
      const f = pool[i];
      if (!f.on) continue;
      f.y += f.vy * speedMul * dt;
      f.x += (Math.sin(f.ph + time * f.fq) * f.sway + wind * (0.5 + f.layer * 0.35)) * dt;
      f.rot += f.vr * dt;
      if (f.y > h + f.r) {
        if (i >= active) { f.on = false; continue; } // retire extra flakes after a blizzard / downgrade
        init(f, true);
      }
      if (f.x < -10) f.x += w + 20;
      else if (f.x > w + 10) f.x -= w + 20;
    }
    draw();
  }

  function update() {
    const should = visible && onScreen && w > 0;
    if (should && !running) {
      running = true;
      last = performance.now();
      raf = requestAnimationFrame(frame);
    } else if (!should && running) {
      running = false;
      cancelAnimationFrame(raf);
    }
  }

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const nw = Math.max(1, rect.width);
    const nh = Math.max(1, rect.height);
    canvas.width = Math.round(nw * dpr);
    canvas.height = Math.round(nh * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const first = w === 0;
    const sx = first ? 1 : nw / w;
    w = nw;
    h = nh;
    for (const f of pool) {
      if (first) init(f, false);
      else f.x *= sx;
    }
    if (!running) draw();
    update();
  }

  const onVis = () => { visible = !document.hidden; update(); };
  document.addEventListener('visibilitychange', onVis);
  const io = new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; update(); });
  io.observe(canvas);
  const ro = new ResizeObserver(() => resize());
  ro.observe(canvas);
  resize();

  return {
    blizzard(ms = 3000) {
      targetSpeed = 2.4;
      targetWind = 70 * (Math.random() < 0.5 ? -1 : 1);
      active = Math.min(pool.length, base * 3);
      for (let i = 0; i < active; i += 1) {
        const f = pool[i];
        if (!f.on) {
          f.on = true;
          init(f, true);
          f.y = -Math.random() * h * 0.6;
        }
      }
      clearTimeout(blizzardTimer);
      blizzardTimer = setTimeout(() => {
        targetSpeed = 1;
        targetWind = 0;
        active = base;
      }, ms);
    },
    destroy() {
      running = false;
      cancelAnimationFrame(raf);
      clearTimeout(blizzardTimer);
      document.removeEventListener('visibilitychange', onVis);
      io.disconnect();
      ro.disconnect();
    },
  };
}

/**
 * One fireworks show (~4 s) on a canvas, then calls onDone.
 * Returns a cancel function.
 */
export function runFireworks(canvas, { colors, duration = 4200, bursts = 7 }, onDone) {
  const ctx = canvas.getContext('2d');
  const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(1, rect.width);
  const h = Math.max(1, rect.height);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const pick = () => colors[(Math.random() * colors.length) | 0];
  const span = duration - 1800; // leave time for the last sparks to fade
  const plan = Array.from({ length: bursts }, (_, i) => ({ at: (i / bursts) * span + rand(0, 220), fired: false }));
  const rockets = [];
  const sparks = [];
  const start = performance.now();
  let last = start;
  let raf = 0;
  let finished = false;

  function explode(x, y, c) {
    const n = 44;
    const speed = rand(70, 130);
    const c2 = pick();
    for (let i = 0; i < n; i += 1) {
      const a = (i / n) * TAU + rand(-0.05, 0.05);
      const s = speed * rand(0.55, 1);
      sparks.push({
        x, y,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s,
        life: 0,
        max: rand(1, 1.6),
        c: i % 3 === 0 ? c2 : c,
        r: rand(1.1, 1.9),
      });
    }
  }

  function frame(t) {
    const el = t - start;
    const dt = Math.min(0.05, (t - last) / 1000);
    last = t;

    for (const p of plan) {
      if (!p.fired && el >= p.at) {
        p.fired = true;
        rockets.push({ x: rand(0.15, 0.85) * w, y0: h + 4, ty: rand(0.18, 0.45) * h, t0: t, dur: rand(600, 800), c: pick() });
      }
    }

    ctx.clearRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'lighter';

    for (let i = rockets.length - 1; i >= 0; i -= 1) {
      const r = rockets[i];
      const p = Math.min(1, (t - r.t0) / r.dur);
      const e = 1 - (1 - p) ** 3;
      const y = r.y0 - (r.y0 - r.ty) * e;
      ctx.fillStyle = r.c;
      ctx.globalAlpha = 0.35;
      ctx.fillRect(r.x - 0.6, y, 1.2, 16 * (1 - p) + 2);
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.arc(r.x, y, 1.8, 0, TAU);
      ctx.fill();
      if (p >= 1) {
        explode(r.x, y, r.c);
        rockets.splice(i, 1);
      }
    }

    const drag = 0.985 ** (dt * 60);
    for (let i = sparks.length - 1; i >= 0; i -= 1) {
      const s = sparks[i];
      s.life += dt;
      if (s.life >= s.max) { sparks.splice(i, 1); continue; }
      s.vx *= drag;
      s.vy = s.vy * drag + 60 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      const k = 1 - s.life / s.max;
      ctx.globalAlpha = k;
      ctx.fillStyle = s.c;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r * (0.6 + 0.4 * k), 0, TAU);
      ctx.fill();
    }

    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    if (el > span + 300 && rockets.length === 0 && sparks.length === 0) {
      finished = true;
      if (onDone) onDone();
      return;
    }
    raf = requestAnimationFrame(frame);
  }

  raf = requestAnimationFrame(frame);
  return () => {
    if (!finished) cancelAnimationFrame(raf);
  };
}
