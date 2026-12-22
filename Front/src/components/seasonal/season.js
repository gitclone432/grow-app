// Seasonal (Christmas / New Year) helpers.
// This file is tiny and always loaded. The heavy visual parts live in
// WinterTheme.jsx, which is only downloaded while a season is active.
//
// QA overrides (kept in sessionStorage for the tab, so SPA navigation keeps them):
//   ?season=christmas | newyear | off | auto   force a season, or go back to the real date
//   ?seasonNow=2026-12-31T23:59:30             pretend the clock is at this time (it keeps ticking)

import { useCallback, useEffect, useState } from 'react';

const SEASON_KEY = 'gm-season-override';
const OFFSET_KEY = 'gm-season-now-offset';
const MOTION_KEY = 'gm-winter-motion';
const MOTION_EVENT = 'gm-winter-motion-change';

function readOverrides() {
  try {
    const params = new URLSearchParams(window.location.search);
    const s = params.get('season');
    if (s === 'auto') {
      sessionStorage.removeItem(SEASON_KEY);
      sessionStorage.removeItem(OFFSET_KEY);
    } else if (s) {
      sessionStorage.setItem(SEASON_KEY, s);
    }
    const n = params.get('seasonNow');
    if (n) {
      const t = Date.parse(n);
      if (!Number.isNaN(t)) sessionStorage.setItem(OFFSET_KEY, String(t - Date.now()));
    }
    return {
      season: sessionStorage.getItem(SEASON_KEY),
      offset: Number(sessionStorage.getItem(OFFSET_KEY)) || 0,
    };
  } catch {
    return { season: null, offset: 0 };
  }
}

/** Current time, shifted by the ?seasonNow override when one is set. */
export function getNow() {
  return new Date(Date.now() + readOverrides().offset);
}

/** 'christmas' (Dec 18–26), 'newyear' (Dec 27–Jan 3) or null, by the viewer's local date. */
export function getSeason(now = getNow()) {
  const forced = readOverrides().season;
  if (forced === 'off') return null;
  if (forced === 'christmas' || forced === 'xmas') return 'christmas';
  if (forced === 'newyear') return 'newyear';

  const m = now.getMonth();
  const d = now.getDate();
  if (m === 11 && d >= 18 && d <= 26) return 'christmas';
  if ((m === 11 && d >= 27) || (m === 0 && d <= 3)) return 'newyear';
  return null;
}

function pad(n) {
  return String(n).padStart(2, '0');
}

/** The greeting line shown under the role chip. */
export function getSeasonGreeting(season, now = getNow()) {
  const h = now.getHours();
  const m = now.getMonth();
  const d = now.getDate();
  const late = h >= 22 || h < 5;

  if (season === 'christmas') {
    if (m === 11 && d === 24) {
      return h >= 17
        ? 'Working late on Christmas Eve? Go home soon 🎅'
        : "It's Christmas Eve! Thanks for all the work you put in this year.";
    }
    if (m === 11 && d === 25) {
      if (late) return "Merry Christmas! Don't stay up too late 🎄";
      return h < 12
        ? 'Merry Christmas! Hope today is full of good food and good company.'
        : "Merry Christmas! Hope you're spending today with people you love.";
    }
    if (m === 11 && d === 26) return 'Hope you had a wonderful Christmas! Ease back in gently.';
    if (late) return 'Burning the midnight oil? Merry Christmas, and get some rest ✨';
    if (h >= 17) return 'Merry Christmas! Thanks for all the work you put in this year. Enjoy your evening.';
    return 'Merry Christmas! Thanks for all the work you put in this year.';
  }

  if (season === 'newyear') {
    if (m === 0) {
      const y = now.getFullYear();
      if (d === 1 && late) return 'Happy New Year! 🎆 Up early, or still up from last night?';
      return `Happy New Year! Wishing you a great ${y}.`;
    }
    const next = now.getFullYear() + 1;
    const msLeft = new Date(next, 0, 1).getTime() - now.getTime();

    if (d === 31) {
      if (msLeft <= 3600000) {
        const s = Math.max(0, Math.ceil(msLeft / 1000));
        return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)} until ${next} 🎆`;
      }
      if (h >= 17) {
        const hrs = Math.ceil(msLeft / 3600000);
        return `${hrs} hours until ${next}. Wrap up and go celebrate! 🥂`;
      }
      return `Last day of ${next - 1}! Happy New Year in advance!`;
    }

    const days = 32 - d; // calendar days from Dec d to Jan 1
    if (late) return `${days} days until ${next}. Don't work too late ✨`;
    return `${days} days until ${next}. Happy New Year in advance!`;
  }

  return null;
}

/** 0 = full midnight sky. On Dec 31 the hero starts as dusk and darkens from 16:00 to 24:00. */
export function getDuskLevel(now = getNow()) {
  if (now.getMonth() !== 11 || now.getDate() !== 31) return 0;
  const mins = now.getHours() * 60 + now.getMinutes();
  const p = Math.min(1, Math.max(0, (mins - 960) / 480));
  return Number((0.6 * (1 - p)).toFixed(3));
}

function nextDelay(now, fast) {
  const s = getSeason(now);
  if (!s) return 60000;
  if (fast && s === 'newyear' && now.getMonth() === 11 && now.getDate() === 31 && now.getHours() === 23) {
    return 1000 - now.getMilliseconds() + 5;
  }
  return 30000;
}

/**
 * A clock for seasonal UI. Ticks every 30–60 s; with fast=true it ticks every
 * second during the last hour of the year (for the countdown). Keep fast clocks
 * in small components so only they re-render.
 */
export function useSeasonClock(fast = false) {
  const [now, setNow] = useState(getNow);
  useEffect(() => {
    let timer;
    const tick = () => {
      const n = getNow();
      setNow(n);
      timer = setTimeout(tick, nextDelay(n, fast));
    };
    timer = setTimeout(tick, nextDelay(getNow(), fast));
    const onVis = () => {
      if (!document.hidden) {
        clearTimeout(timer);
        tick();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [fast]);
  return now;
}

/** "Let it snow" preference + the system's reduced-motion setting. */
export function useWinterMotion() {
  const [pref, setPref] = useState(() => {
    try { return localStorage.getItem(MOTION_KEY) !== 'off'; } catch { return true; }
  });
  const [reduced, setReduced] = useState(
    () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
  );

  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!mq) return undefined;
    const onChange = (e) => setReduced(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Keep every user of this hook in sync (top-bar lights, Welcome page, other tabs).
  useEffect(() => {
    const read = () => {
      try { setPref(localStorage.getItem(MOTION_KEY) !== 'off'); } catch { /* ignore */ }
    };
    const onStorage = (e) => { if (e.key === MOTION_KEY) read(); };
    window.addEventListener(MOTION_EVENT, read);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(MOTION_EVENT, read);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const toggle = useCallback(() => {
    let next = true;
    try { next = localStorage.getItem(MOTION_KEY) === 'off'; } catch { /* ignore */ }
    try { localStorage.setItem(MOTION_KEY, next ? 'on' : 'off'); } catch { /* ignore */ }
    setPref(next);
    window.dispatchEvent(new Event(MOTION_EVENT));
  }, []);

  return { motion: pref && !reduced, pref, reduced, toggle };
}

/** Seasonal favicon + "come back" tab title while the tab is in the background. App-wide. */
export function useSeasonalTab() {
  useEffect(() => {
    const season = getSeason(getNow());
    if (!season) return undefined;

    const emoji = season === 'christmas' ? '🎄' : '✨';
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><text y=".9em" font-size="90">${emoji}</text></svg>`;
    let link = document.querySelector("link[rel~='icon']");
    const created = !link;
    const prevHref = link?.getAttribute('href');
    const prevType = link?.getAttribute('type');
    if (!link) {
      link = document.createElement('link');
      link.rel = 'icon';
      document.head.appendChild(link);
    }
    link.setAttribute('type', 'image/svg+xml');
    link.setAttribute('href', `data:image/svg+xml,${encodeURIComponent(svg)}`);

    let saved = null;
    let swapped = null;
    const restore = () => {
      if (saved !== null && document.title === swapped) document.title = saved;
      saved = null;
      swapped = null;
    };
    const onVis = () => {
      if (document.hidden) {
        const now = getNow();
        const s = getSeason(now);
        if (!s) return;
        saved = document.title;
        if (s === 'christmas') swapped = '🎄 Come back soon!';
        else if (now.getMonth() === 11) swapped = `✨ See you in ${now.getFullYear() + 1}`;
        else swapped = '✨ Happy New Year! Come back soon';
        document.title = swapped;
      } else {
        restore();
      }
    };
    document.addEventListener('visibilitychange', onVis);

    return () => {
      document.removeEventListener('visibilitychange', onVis);
      restore();
      if (created) {
        link.remove();
      } else {
        if (prevHref) link.setAttribute('href', prevHref); else link.removeAttribute('href');
        if (prevType) link.setAttribute('type', prevType); else link.removeAttribute('type');
      }
    };
  }, []);
}
