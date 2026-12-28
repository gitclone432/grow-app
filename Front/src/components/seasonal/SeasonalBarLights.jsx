// Fairy lights hanging under the app's top bar, on every page, during the season.
// Kept as its own small component so its clock never re-renders AdminLayout,
// and the visuals are lazy-loaded (same chunk as the Welcome page theme).

import { lazy, Suspense } from 'react';
import { useLocation } from 'react-router-dom';
import { getSeason, useSeasonClock, useWinterMotion } from './season';

const AppBarLights = lazy(() =>
  import('./WinterTheme.jsx').then((m) => ({ default: m.AppBarLights })),
);

export default function SeasonalBarLights() {
  const now = useSeasonClock();
  const season = getSeason(now);
  const { motion } = useWinterMotion();
  const { pathname } = useLocation();

  if (!season) return null;
  return (
    <Suspense fallback={null}>
      <AppBarLights season={season} motion={motion} chaseKey={pathname} />
    </Suspense>
  );
}
