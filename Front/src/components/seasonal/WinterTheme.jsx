// Winter theme visuals for the Welcome page. Lazy-loaded: only downloaded
// while getSeason() returns a season, so outside Dec 18–Jan 3 it costs nothing.

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createSnowField, isLowEndDevice, runFireworks } from './winterEngines';
import { getNow } from './season';
import './winter.css';

// Lights → hero snow ("blizzard" easter egg).
const bus = new EventTarget();

const BULB_COLORS = {
  christmas: ['#ff4b4b', '#ffd23f', '#2fd27a', '#f5f9ff'],
  newyear: ['#ffd23f', '#f3dfbf', '#d7dde8'],
};
const FIREWORK_COLORS = ['#ffd23f', '#f3dfbf', '#e8edf5', '#ffb347', '#ff8fb1', '#8fd3ff'];

function seeded(seedStr) {
  let h = 2166136261;
  for (let i = 0; i < seedStr.length; i += 1) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return () => {
    h ^= h << 13;
    h ^= h >>> 17;
    h ^= h << 5;
    return ((h >>> 0) % 10000) / 10000;
  };
}

/* ─── Hero ─────────────────────────────────────────────────────────────── */

/**
 * Everything decorative inside the hero. Render it as the first child of the
 * hero (position: relative; overflow: hidden; isolation: isolate).
 * Backdrop layers sit behind the hero content; the fairy lights sit above it.
 */
export function HeroWinter({ season, motion, duskLevel = 0, pageBg }) {
  return (
    <>
      <div className="gm-hero-backdrop" aria-hidden="true">
        <div className="gm-dusk" style={{ opacity: duskLevel }} />
        <Frost side="left" />
        <Frost side="right" />
        {motion && <HeroSnow />}
        <Fireworks season={season} motion={motion} />
        <Drift pageBg={pageBg} />
      </div>
      <FairyLights season={season} motion={motion} />
    </>
  );
}

function HeroSnow() {
  const ref = useRef(null);
  useEffect(() => {
    const low = isLowEndDevice();
    const field = createSnowField(ref.current, {
      count: low ? 36 : 70,
      crystals: low ? 2 : 4,
      maxPool: 3,
    });
    const onBlizzard = (e) => field.blizzard(e.detail || 3000);
    bus.addEventListener('blizzard', onBlizzard);
    return () => {
      bus.removeEventListener('blizzard', onBlizzard);
      field.destroy();
    };
  }, []);
  return <canvas ref={ref} className="gm-hero-canvas" />;
}

function Fireworks({ season, motion }) {
  const [shows, setShows] = useState(0);
  const ref = useRef(null);

  useEffect(() => {
    if (season !== 'newyear' || !motion) return undefined;

    const keyFor = (year) => `gm-ny-fireworks-${year}`;
    const play = (year) => {
      try {
        if (localStorage.getItem(keyFor(year))) return;
        localStorage.setItem(keyFor(year), '1');
      } catch { /* storage blocked: still play once for this mount */ }
      setShows((s) => s + 1);
    };

    const n = getNow();
    // First visit of the new year (Jan 1–3): one show.
    if (n.getMonth() === 0) {
      if (n.getDate() <= 3) play(n.getFullYear());
      return undefined;
    }
    if (n.getMonth() !== 11) return undefined;

    // Still December: fire exactly at local midnight if the page is open.
    const year = n.getFullYear() + 1;
    const midnight = new Date(year, 0, 1).getTime();
    let timer;
    const arm = () => {
      clearTimeout(timer);
      const left = midnight - getNow().getTime();
      if (left <= 0) {
        if (left > -5 * 60000) play(year);
        return;
      }
      timer = setTimeout(arm, Math.min(left, 60000));
    };
    arm();
    const onVis = () => { if (!document.hidden) arm(); };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [season, motion]);

  useEffect(() => {
    if (!shows || !ref.current) return undefined;
    let alive = true;
    const cancel = runFireworks(ref.current, { colors: FIREWORK_COLORS }, () => {
      if (alive) setShows(0);
    });
    return () => {
      alive = false;
      cancel();
    };
  }, [shows]);

  if (!shows) return null;
  return <canvas ref={ref} className="gm-fw-canvas" />;
}

function Drift({ pageBg }) {
  return (
    <svg className="gm-drift" viewBox="0 0 1200 60" preserveAspectRatio="none">
      <path
        d="M0 34 C90 18 170 30 250 24 C340 16 420 34 520 26 C620 18 700 30 800 22 C900 14 980 30 1080 24 C1140 20 1180 26 1200 24 V60 H0Z"
        fill="#c9dbf3"
        opacity="0.3"
      />
      <path
        d="M0 44 C110 30 200 42 300 36 C400 30 470 44 580 38 C690 32 760 44 870 37 C980 30 1080 44 1200 36 V60 H0Z"
        fill="#e3edfa"
        opacity="0.65"
      />
      {/* Front layer uses the page colour so the hero melts into the page. */}
      <path
        d="M0 52 C120 42 220 54 340 48 C460 42 540 54 660 49 C780 44 880 55 1000 49 C1090 45 1160 51 1200 48 V60 H0Z"
        fill={pageBg}
      />
    </svg>
  );
}

function buildFrostPath(seed) {
  const rnd = seeded(seed);
  let d = '';
  const branch = (x, y, ang, len, depth) => {
    const x2 = x + Math.cos(ang) * len;
    const y2 = y + Math.sin(ang) * len;
    d += `M${x.toFixed(1)} ${y.toFixed(1)}L${x2.toFixed(1)} ${y2.toFixed(1)}`;
    if (depth <= 0 || len < 8) return;
    const n = 2 + Math.floor(rnd() * 2);
    for (let i = 1; i <= n; i += 1) {
      const t = i / (n + 1);
      const bx = x + (x2 - x) * t;
      const by = y + (y2 - y) * t;
      const l = len * (0.3 + rnd() * 0.15) * (1 - t * 0.4);
      branch(bx, by, ang - 0.95 - rnd() * 0.2, l, depth - 1);
      branch(bx, by, ang + 0.95 + rnd() * 0.2, l, depth - 1);
    }
  };
  const rays = 5;
  for (let i = 0; i < rays; i += 1) {
    const ang = 0.1 + (i / (rays - 1)) * (Math.PI / 2 - 0.2) + (rnd() - 0.5) * 0.12;
    branch(0, 0, ang, 60 + rnd() * 55, 2);
  }
  return d;
}

function Frost({ side }) {
  const gid = useId();
  const d = useMemo(() => buildFrostPath(`frost-${side}`), [side]);
  return (
    <svg className={`gm-frost gm-frost-${side}`} viewBox="0 0 240 160">
      <defs>
        <radialGradient id={gid} cx="0" cy="0" r="1">
          <stop offset="0" stopColor="#dbe9ff" stopOpacity="0.26" />
          <stop offset="1" stopColor="#dbe9ff" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="240" height="160" fill={`url(#${gid})`} />
      <path d={d} stroke="#e6f0ff" strokeOpacity="0.26" strokeWidth="0.8" fill="none" strokeLinecap="round" />
    </svg>
  );
}

const LIGHT_VARIANTS = {
  // Big swags across the Welcome hero; clickable (pop, chase, blizzard egg).
  hero: { swagWidth: 230, maxSwags: 7, per: 6, perNarrow: 5, top: 3, sag: 24, height: 56, drop: 3, wire: 1.6, interactive: true },
  // Small swags hanging under the app's top bar on every page; never catch clicks.
  bar: { swagWidth: 280, maxSwags: 8, per: 5, perNarrow: 4, top: 0, sag: 9, height: 22, drop: 2, wire: 1.2, interactive: false },
};

/** String of lights for the app's top bar. Render inside the AppBar. */
export function AppBarLights({ season, motion, chaseKey }) {
  return <FairyLights season={season} motion={motion} variant="bar" chaseKey={chaseKey} />;
}

function FairyLights({ season, motion, variant = 'hero', chaseKey }) {
  const wrapRef = useRef(null);
  const [width, setWidth] = useState(0);
  const clicks = useRef([]);
  const chaseTimer = useRef(0);
  const cooldownUntil = useRef(0);

  useEffect(() => {
    const el = wrapRef.current;
    const ro = new ResizeObserver(([e]) => setWidth(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => {
      ro.disconnect();
      clearTimeout(chaseTimer.current);
    };
  }, []);

  const cfg = LIGHT_VARIANTS[variant] || LIGHT_VARIANTS.hero;

  const { wire, bulbs } = useMemo(() => {
    if (!width) return { wire: '', bulbs: [] };
    const colors = BULB_COLORS[season] || BULB_COLORS.christmas;
    const swags = Math.max(3, Math.min(cfg.maxSwags, Math.round(width / cfg.swagWidth)));
    const per = width < 600 ? cfg.perNarrow : cfg.per;
    const seg = width / swags;
    const { top, sag } = cfg;
    let d = `M0 ${top}`;
    const list = [];
    for (let s = 0; s < swags; s += 1) {
      const x0 = s * seg;
      // Quadratic with the control point at 2×sag → the wire dips exactly `sag` px.
      d += ` Q${(x0 + seg / 2).toFixed(1)} ${top + sag * 2} ${(x0 + seg).toFixed(1)} ${top}`;
      for (let k = 0; k < per; k += 1) {
        const t = (k + 0.5) / per;
        const i = list.length;
        const slope = (sag * 4 * (1 - 2 * t)) / seg;
        list.push({
          i,
          x: x0 + seg * t,
          y: top + sag * 4 * t * (1 - t),
          r: (Math.atan(slope) * 180) / Math.PI * 0.6,
          c: colors[i % colors.length],
          d: ((i * 37) % 23) / 10,
          t: 2 + ((i * 53) % 17) / 10,
        });
      }
    }
    return { wire: d, bulbs: list };
  }, [width, season, cfg]);

  // Flash a light down the whole string (restarts the CSS animation).
  const chase = () => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    wrap.classList.remove('gm-chase');
    void wrap.offsetWidth;
    wrap.classList.add('gm-chase');
    clearTimeout(chaseTimer.current);
    chaseTimer.current = setTimeout(() => wrap.classList.remove('gm-chase'), bulbs.length * 22 + 600);
  };

  // Top-bar variant: run the chase each time the user opens another page.
  const firstChase = useRef(true);
  useEffect(() => {
    if (firstChase.current) { firstChase.current = false; return; }
    if (motion && chaseKey !== undefined) chase();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chaseKey]);

  const onBulb = (e) => {
    if (!motion || !cfg.interactive) return;
    const b = e.currentTarget;
    b.classList.remove('gm-pop');
    void b.offsetWidth;
    b.classList.add('gm-pop');
    chase();

    // Easter egg: 5 quick clicks → 3 s blizzard.
    const t = performance.now();
    clicks.current = clicks.current.filter((x) => t - x < 2500);
    clicks.current.push(t);
    if (clicks.current.length >= 5 && t > cooldownUntil.current) {
      clicks.current = [];
      cooldownUntil.current = t + 4000;
      bus.dispatchEvent(new CustomEvent('blizzard', { detail: 3000 }));
    }
  };

  return (
    <div
      ref={wrapRef}
      className={`gm-lights gm-lights-${variant}${motion ? '' : ' gm-still'}`}
      aria-hidden="true"
    >
      {width > 0 && (
        <svg width={width} height={cfg.height} viewBox={`0 0 ${width} ${cfg.height}`}>
          <path d={wire} fill="none" stroke="#2c3d5c" strokeWidth={cfg.wire} />
        </svg>
      )}
      {bulbs.map((b) => (
        <button
          key={b.i}
          type="button"
          tabIndex={-1}
          className="gm-bulb"
          onClick={cfg.interactive ? onBulb : undefined}
          style={{
            left: b.x,
            top: b.y + cfg.drop,
            '--c': b.c,
            '--i': b.i,
            '--d': `${b.d}s`,
            '--t': `${b.t}s`,
            '--r': `${b.r.toFixed(1)}deg`,
          }}
        />
      ))}
    </div>
  );
}

/* ─── Avatar ───────────────────────────────────────────────────────────── */

export function SantaHat() {
  return (
    <svg className="gm-hat" viewBox="0 0 64 52" aria-hidden="true">
      <path d="M8 40 C10 24 22 10 40 8 C50 7 57 11 59 19 C55 17 51 18 49 21 C53 28 55 34 55 40 Z" fill="#d62839" />
      <path d="M40 8 C50 7 57 11 59 19 C55 17 51 18 49 21 C46 16 43 12 40 8 Z" fill="#a81d2c" opacity="0.55" />
      <rect x="4" y="36" width="56" height="12" rx="6" fill="#f7f9fc" />
      <path d="M8 44 H56" stroke="#dbe3ef" strokeWidth="1.5" strokeLinecap="round" />
      <circle cx="59" cy="20" r="5.5" fill="#f7f9fc" />
    </svg>
  );
}

/* ─── Cards ────────────────────────────────────────────────────────────── */

function buildCapPath(seed) {
  const rnd = seeded(seed);
  const W = 200;
  const pts = [[0, 6 + rnd() * 3]];
  let x = 0;
  while (x < W) {
    x = Math.min(W, x + 10 + rnd() * 14);
    const drip = rnd() < 0.18;
    pts.push([x, drip ? 11 + rnd() * 4 : 5 + rnd() * 3.5]);
  }
  let d = `M0 0 L0 ${pts[0][1].toFixed(1)}`;
  for (let i = 1; i < pts.length; i += 1) {
    const [px, py] = pts[i - 1];
    const [cx, cy] = pts[i];
    d += ` Q${px.toFixed(1)} ${py.toFixed(1)} ${((px + cx) / 2).toFixed(1)} ${((py + cy) / 2).toFixed(1)}`;
  }
  const lastY = pts[pts.length - 1][1];
  return `${d} L${W} ${lastY.toFixed(1)} L${W} 0 Z`;
}

/**
 * Snow cap along a card's top edge. The card needs position: relative.
 * When the pointer enters the card, a few flakes fall off the cap.
 */
export function SnowCap({ seed = 'cap', motion }) {
  const ref = useRef(null);
  const gid = useId();
  const d = useMemo(() => buildCapPath(seed), [seed]);
  const [burst, setBurst] = useState(null);

  useEffect(() => {
    const card = ref.current?.parentElement;
    if (!card || !motion) return undefined;
    let lastT = 0;
    let timer = 0;
    const onEnter = () => {
      const t = performance.now();
      if (t - lastT < 1200) return;
      lastT = t;
      setBurst({
        id: t,
        flakes: Array.from({ length: 5 }, () => ({
          x: 8 + Math.random() * 84,
          delay: Math.random() * 180,
          size: 3 + Math.random() * 3,
          dx: (Math.random() - 0.5) * 16,
        })),
      });
      clearTimeout(timer);
      timer = setTimeout(() => setBurst(null), 1300);
    };
    card.addEventListener('mouseenter', onEnter);
    return () => {
      card.removeEventListener('mouseenter', onEnter);
      clearTimeout(timer);
    };
  }, [motion]);

  return (
    <div ref={ref} className="gm-snowcap" aria-hidden="true">
      <svg viewBox="0 0 200 16" preserveAspectRatio="none">
        <defs>
          <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#ffffff" />
            <stop offset="1" stopColor="#e8f0fb" />
          </linearGradient>
        </defs>
        <path d={d} fill={`url(#${gid})`} />
      </svg>
      {burst && burst.flakes.map((f, i) => (
        <span
          key={`${burst.id}-${i}`}
          className="gm-capflake"
          style={{
            left: `${f.x}%`,
            width: f.size,
            height: f.size,
            animationDelay: `${f.delay}ms`,
            '--dx': `${f.dx}px`,
          }}
        />
      ))}
    </div>
  );
}

/* ─── Page ─────────────────────────────────────────────────────────────── */

/**
 * Sparse pale-blue snow behind the page content. Render inside a container
 * with position: relative; isolation: isolate — the canvas sits at z-index -1,
 * so cards (and anything positioned) always paint over it.
 */
export function PageSnow() {
  const ref = useRef(null);
  useEffect(() => {
    const low = isLowEndDevice();
    const field = createSnowField(ref.current, {
      count: low ? 14 : 28,
      layers: [0, 1],
      weights: [0.6, 0.4],
      color: '150,185,228',
      speedScale: 0.6,
      minCount: 8,
    });
    return () => field.destroy();
  }, []);
  return <canvas ref={ref} className="gm-page-snow" aria-hidden="true" />;
}
