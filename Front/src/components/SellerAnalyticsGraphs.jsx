import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert, Box, CircularProgress, FormControlLabel, MenuItem, Paper, Stack, Switch, TextField, Tooltip, Typography,
} from '@mui/material';
import {
  Bar, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Scatter, ScatterChart,
  Tooltip as ChartTooltip, XAxis, YAxis,
} from 'recharts';
import api from '../lib/api';
import { getTodayPtDateString } from '../lib/pacificDate.js';

const COLORS = {
  orders: '#2a78d6',
  profit: '#eb6834',
  deduction: '#e34948',
  adjustment: '#8a8f98',
  ink: '#191919',
  muted: '#666666',
  grid: '#e7e7e7',
  axis: '#c2c2c2',
};
const CHART_HEIGHT = 320;

const num = (v) => Number(v) || 0;
const signed = (v, symbol, locale, digits) =>
  `${v < 0 ? '-' : ''}${symbol}${Math.abs(v).toLocaleString(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
const usd = (v, digits = 2) => signed(v, '$', 'en-US', digits);
const inr = (v, digits = 2) => signed(v, '₹', 'en-IN', digits);
const inrShort = (v) => {
  const abs = Math.abs(v);
  const sign = v < 0 ? '-' : '';
  const trim = (n) => Number(n.toFixed(1));
  if (abs >= 1e7) return `${sign}₹${trim(abs / 1e7)}Cr`;
  if (abs >= 1e5) return `${sign}₹${trim(abs / 1e5)}L`;
  if (abs >= 1e3) return `${sign}₹${trim(abs / 1e3)}k`;
  return inr(v, 0);
};

// ─── Periods ────────────────────────────────────────────────────────────────
const ymd = (ms) => new Date(ms).toISOString().slice(0, 10);
const monthRange = (month) => {
  const [y, m] = month.split('-').map(Number);
  return { startDate: `${month}-01`, endDate: ymd(Date.UTC(y, m, 0)) };
};
const shiftMonth = (month, by) => {
  const [y, m] = month.split('-').map(Number);
  return ymd(Date.UTC(y, m - 1 + by, 1)).slice(0, 7);
};
const formatDay = (day, withYear = false) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'short', day: 'numeric', ...(withYear ? { year: 'numeric' } : {}), timeZone: 'UTC',
  });
const periodLabel = (period) => {
  if (/^\d{4}-\d{2}-\d{2}$/.test(period)) return formatDay(period);
  const week = /-W(\d+)$/.exec(period);
  return week ? `Week ${Number(week[1])}` : period;
};
const rangeTitle = (range) => {
  if (!range) return 'No period selected';
  const { startDate, endDate } = range;
  const full = monthRange(startDate.slice(0, 7));
  if (full.startDate === startDate && full.endDate === endDate) {
    return new Date(`${startDate}T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  }
  return startDate === endDate ? formatDay(startDate, true) : `${formatDay(startDate, true)} to ${formatDay(endDate, true)}`;
};

const newPicker = (month) => ({ mode: 'month', month, from: `${month}-01`, to: monthRange(month).endDate });

/** null while the picked dates are incomplete or reversed. */
function pickerRange(p) {
  if (p.mode === 'month') return p.month ? monthRange(p.month) : null;
  return p.from && p.to && p.from <= p.to ? { startDate: p.from, endDate: p.to } : null;
}

// ─── Data ───────────────────────────────────────────────────────────────────
/** Analytics rows for one period. `range` null = nothing to load. */
function usePeriodRows(range, groupBy, sellerId, marketplace) {
  const startDate = range?.startDate;
  const endDate = range?.endDate;
  const [state, setState] = useState({ rows: [], loading: false, error: '' });

  useEffect(() => {
    if (!startDate || !endDate) {
      setState({ rows: [], loading: false, error: '' });
      return undefined;
    }
    const controller = new AbortController();
    setState({ rows: [], loading: true, error: '' });
    const params = { groupBy, startDate, endDate };
    if (sellerId) params.sellerId = sellerId;
    if (marketplace) params.marketplace = marketplace;
    api.get('/ebay/seller-analytics', { params, signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted) setState({ rows: data.analytics || [], loading: false, error: '' });
      })
      .catch((e) => {
        if (controller.signal.aborted) return;
        setState({ rows: [], loading: false, error: e?.response?.data?.error || 'Could not load this period. Change the dates or reload the page.' });
      });
    return () => controller.abort();
  }, [startDate, endDate, groupBy, sellerId, marketplace]);

  return state;
}

/** Chart rows; days without orders are filled in so gaps stay visible. */
function toChartRows(rows, groupBy, range) {
  const byPeriod = new Map(rows.map((r) => [r.period, r]));
  const periods = [];
  if (groupBy === 'day' && range && rows.length) {
    const today = getTodayPtDateString();
    const end = range.endDate < today ? range.endDate : today;
    for (let t = Date.parse(`${range.startDate}T00:00:00Z`); ymd(t) <= end; t += 86400000) periods.push(ymd(t));
  } else {
    periods.push(...byPeriod.keys());
  }
  return periods.map((period) => {
    const r = byPeriod.get(period) || {};
    const orders = num(r.totalOrders);
    const profit = num(r.totalProfit);
    return {
      period,
      label: periodLabel(period),
      orders,
      profit,
      aov: orders ? num(r.totalSubtotal) / orders : null,
      profitPerOrder: orders ? profit / orders : null,
    };
  });
}

// ─── Shared scales ──────────────────────────────────────────────────────────
function niceStep(raw, integer = false) {
  if (!(raw > 0)) return 1;
  const base = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].map((k) => k * base).find((s) => s >= raw * 0.9999);
  return integer ? Math.max(1, Math.ceil(step)) : step;
}

/** Two y-axes with the same number of steps, so zero sits at the same height on both. */
function dualScale(rows) {
  const maxProfit = Math.max(0, ...rows.map((r) => r.profit));
  const minProfit = Math.min(0, ...rows.map((r) => r.profit));
  const profitStep = niceStep((maxProfit - minProfit) / 5);
  const up = Math.max(1, Math.ceil(maxProfit / profitStep));
  const down = Math.ceil(-minProfit / profitStep);
  const orderStep = niceStep(Math.max(1, ...rows.map((r) => r.orders)) / up, true);
  const steps = Array.from({ length: up + down + 1 }, (_, i) => i - down);
  return {
    profitTicks: steps.map((s) => s * profitStep),
    orderTicks: steps.map((s) => s * orderStep),
  };
}

function rangeTicks(values) {
  if (!values.length) return [0, 1];
  let min = Math.min(...values);
  let max = Math.max(...values);
  if (min === max) {
    min -= Math.abs(min) * 0.1 || 1;
    max += Math.abs(max) * 0.1 || 1;
  }
  const step = niceStep((max - min) / 5);
  const ticks = [];
  for (let i = Math.floor(min / step); i <= Math.ceil(max / step); i++) ticks.push(Number((i * step).toFixed(6)));
  return ticks;
}

const domainOf = (ticks) => [ticks[0], ticks[ticks.length - 1]];

// ─── Waterfall ──────────────────────────────────────────────────────────────
const SUM_FIELDS = [
  'totalSubtotal', 'totalSubtotalINR', 'totalShipping', 'totalSalesTax', 'totalDiscount', 'totalTransactionFees',
  'totalAdFees', 'totalEarnings', 'totalTds', 'totalTid', 'totalPBalanceINR', 'totalAmazonCosts',
  'totalCreditCardFees', 'totalPromoAdFees', 'totalPromoAdFeesINR', 'totalProfit',
];

/**
 * Subtotal down to Profit, everything as % of Subtotal. USD steps are measured
 * against Subtotal in USD and INR steps against the same Subtotal in INR.
 */
function buildWaterfall(rows) {
  const t = Object.fromEntries(SUM_FIELDS.map((f) => [f, rows.reduce((s, r) => s + num(r[f]), 0)]));
  if (!(t.totalSubtotal > 0) || !(t.totalSubtotalINR > 0)) return null;
  const pUsd = (v) => (v / t.totalSubtotal) * 100;
  const pInr = (v) => (v / t.totalSubtotalINR) * 100;
  const steps = [];
  let level = 0;
  const total = (label, value, pct, note) => {
    steps.push({ kind: 'total', label, value, from: 0, to: pct, pct, note });
    level = pct;
  };
  const minus = (label, value, pct, note) => {
    steps.push({ kind: 'deduction', label, value, from: level, to: level - pct, pct: -pct, note });
    level -= pct;
  };
  // Whatever the listed steps do not explain is shown, never hidden
  const reconcile = (target, note) => {
    const gap = target - level;
    if (Math.abs(gap) < 0.05) return;
    steps.push({ kind: 'adjustment', label: 'Other adjustments', value: '', from: level, to: target, pct: gap, note });
    level = target;
  };

  const discount = Math.abs(t.totalDiscount);
  const taxAndTid = t.totalTds + t.totalTid;
  const cogs = t.totalAmazonCosts + t.totalCreditCardFees;

  total('Subtotal', usd(t.totalSubtotal), 100);
  minus('Shipping', usd(-t.totalShipping), pUsd(t.totalShipping));
  // Shown for its size only: Earnings is not reduced by sales tax, so the level stays
  const taxPct = pUsd(t.totalSalesTax);
  steps.push({
    kind: 'memo', label: 'Sales tax', value: usd(t.totalSalesTax), from: level, to: level - taxPct, pct: taxPct,
    note: 'Sales tax is not deducted from Earnings, so the next step continues from the same point',
  });
  minus('Discount', usd(-discount), pUsd(discount));
  minus('Transaction fees', usd(-t.totalTransactionFees), pUsd(t.totalTransactionFees));
  minus('Ad fees', usd(-t.totalAdFees), pUsd(t.totalAdFees), 'The Ad Fees column: ad fees charged on orders');
  reconcile(pUsd(t.totalEarnings), 'Difference between these fees and Earnings, for example AU, UK and CA orders, whose earnings come from the total due to seller');
  total('Earnings', usd(t.totalEarnings), pUsd(t.totalEarnings));
  minus('TDS and T.ID', usd(-taxAndTid), pUsd(taxAndTid), `TDS ${usd(t.totalTds)}, T.ID ${usd(t.totalTid)}`);
  reconcile(pInr(t.totalPBalanceINR), 'Exchange rates differ from order to order');
  total('Net revenue', inr(t.totalPBalanceINR), pInr(t.totalPBalanceINR), 'P.Balance (INR)');
  minus('COGS and card fees', inr(-cogs), pInr(cogs), `A_total-inr ${inr(t.totalAmazonCosts)}, credit card fees ${inr(t.totalCreditCardFees)}`);
  minus('Offsite and Priority ads', inr(-t.totalPromoAdFeesINR), pInr(t.totalPromoAdFeesINR), `${usd(t.totalPromoAdFees)} on eBay US`);
  total(
    'Profit', inr(t.totalProfit), pInr(t.totalProfit),
    t.totalPBalanceINR > 0 ? `${((t.totalProfit / t.totalPBalanceINR) * 100).toFixed(1)}% of net revenue` : undefined
  );

  const biggest = steps.filter((s) => s.kind === 'deduction').reduce((a, b) => (b.pct < a.pct ? b : a));
  if (biggest.pct < 0) biggest.biggest = true;
  return { steps };
}

const waterfallExtent = (list) => {
  const ends = list.filter(Boolean).flatMap((w) => w.steps.flatMap((s) => [s.from, s.to]));
  return { min: Math.min(0, ...ends), max: Math.max(100, ...ends) };
};

const stepColor = (s) => {
  if (s.kind === 'adjustment') return COLORS.adjustment;
  return s.kind === 'total' && s.to >= 0 ? COLORS.orders : COLORS.deduction;
};

function WaterfallStep({ step: s, extent }) {
  const x = (v) => ((v - extent.min) / (extent.max - extent.min)) * 100;
  const isTotal = s.kind === 'total';
  const start = x(Math.min(s.from, s.to));
  return (
    <Tooltip title={s.note || ''} arrow placement="top">
      <Box
        component="li"
        tabIndex={s.note ? 0 : undefined}
        sx={{
          display: 'grid',
          gridTemplateColumns: { xs: '104px minmax(40px, 1fr) 112px', sm: '150px minmax(60px, 1fr) 124px' },
          alignItems: 'center',
          columnGap: 1.5,
          minHeight: 40,
          fontWeight: isTotal ? 700 : 400,
          '&:hover': { bgcolor: 'action.hover' },
        }}
      >
        <Box sx={{ fontSize: 13, lineHeight: 1.25, color: COLORS.ink }}>
          {s.label}
          {s.kind === 'memo' && (
            <Box component="span" sx={{ display: 'block', fontSize: 11.5, color: COLORS.muted }}>Not in Earnings</Box>
          )}
          {s.biggest && (
            <Box component="span" sx={{ display: 'block', fontSize: 11.5, fontWeight: 600, color: '#b42b2c' }}>Biggest cost</Box>
          )}
        </Box>
        <Box sx={{ position: 'relative', alignSelf: 'stretch' }}>
          <Box sx={{ position: 'absolute', top: 0, bottom: 0, left: `${x(0)}%`, width: '1px', bgcolor: COLORS.axis }} />
          <Box
            sx={{
              position: 'absolute',
              top: '50%',
              transform: 'translateY(-50%)',
              height: isTotal ? 22 : 14,
              left: `${start}%`,
              width: `${x(Math.max(s.from, s.to)) - start}%`,
              minWidth: Math.abs(s.pct) > 0.001 ? '2px' : 0,
              borderRadius: isTotal ? '0 4px 4px 0' : '2px',
              ...(s.kind === 'memo'
                ? { border: `1.5px dashed ${COLORS.deduction}`, boxSizing: 'border-box' }
                : { bgcolor: stepColor(s) }),
            }}
          />
        </Box>
        <Box sx={{ textAlign: 'right', fontSize: 13, lineHeight: 1.25, fontVariantNumeric: 'tabular-nums', color: COLORS.ink }}>
          {s.value}
          <Box component="span" sx={{ display: 'block', fontSize: 11.5, fontWeight: 400, color: COLORS.muted }}>
            {s.pct.toFixed(1).replace('-0.0', '0.0')}%
          </Box>
        </Box>
      </Box>
    </Tooltip>
  );
}

function Waterfall({ data, extent }) {
  return (
    <Box>
      <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
        {data.steps.map((s, i) => <WaterfallStep key={`${s.label}-${i}`} step={s} extent={extent} />)}
      </Box>
    </Box>
  );
}

// ─── Charts ─────────────────────────────────────────────────────────────────
const tickStyle = { fontSize: 12, fill: COLORS.muted };

function TooltipBox({ title, lines }) {
  return (
    <Paper elevation={3} sx={{ px: 1.5, py: 1, fontSize: 13 }}>
      <Box sx={{ fontWeight: 700, mb: 0.5 }}>{title}</Box>
      {lines.map(([name, value]) => (
        <Stack key={name} direction="row" justifyContent="space-between" spacing={2}>
          <Box sx={{ color: COLORS.muted }}>{name}</Box>
          <Box sx={{ fontVariantNumeric: 'tabular-nums' }}>{value}</Box>
        </Stack>
      ))}
    </Paper>
  );
}

function OrdersProfitTooltip({ active, payload }) {
  const p = active && payload?.[0]?.payload;
  return p ? <TooltipBox title={p.label} lines={[['Orders', p.orders], ['Profit', inr(p.profit)]]} /> : null;
}

function AovTooltip({ active, payload }) {
  const p = active && payload?.[0]?.payload;
  if (!p) return null;
  return (
    <TooltipBox
      title={p.label}
      lines={[['Average order value', usd(p.aov)], ['Profit per order', inr(p.profitPerOrder)], ['Orders', p.orders]]}
    />
  );
}

function OrdersProfitChart({ rows, scale }) {
  const { orderTicks, profitTicks } = scale;
  return (
    <ResponsiveContainer width="100%" height={CHART_HEIGHT}>
      <ComposedChart data={rows} margin={{ top: 8, right: 4, bottom: 4, left: 4 }}>
        <CartesianGrid vertical={false} stroke={COLORS.grid} yAxisId="orders" />
        <XAxis dataKey="label" tick={tickStyle} tickLine={false} axisLine={false} minTickGap={16} />
        <YAxis
          yAxisId="orders" width={44} ticks={orderTicks} domain={domainOf(orderTicks)} interval={0}
          tickFormatter={(v) => (v < 0 ? '' : v)} tick={tickStyle} tickLine={false} axisLine={false}
        />
        <YAxis
          yAxisId="profit" orientation="right" width={58} ticks={profitTicks} domain={domainOf(profitTicks)} interval={0}
          tickFormatter={inrShort} tick={tickStyle} tickLine={false} axisLine={false}
        />
        <ReferenceLine yAxisId="orders" y={0} stroke={COLORS.axis} />
        <ChartTooltip content={<OrdersProfitTooltip />} cursor={{ fill: 'rgba(0,0,0,0.05)' }} />
        <Bar yAxisId="orders" dataKey="orders" fill={COLORS.orders} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
        <Line
          yAxisId="profit" dataKey="profit" stroke={COLORS.profit} strokeWidth={2} isAnimationActive={false}
          dot={rows.length <= 31 ? { r: 4, fill: COLORS.profit, stroke: '#fff', strokeWidth: 2 } : false}
          activeDot={{ r: 5 }}
        />
      </ComposedChart>
    </ResponsiveContainer>
  );
}

/** Labels a dot only when no labelled dot is close by; hover names the rest. */
function withLabelFlags(points, xTicks, yTicks) {
  const [x0, x1] = domainOf(xTicks);
  const [y0, y1] = domainOf(yTicks);
  const labelled = [];
  return points.map((p) => {
    const x = (p.aov - x0) / (x1 - x0);
    const y = (p.profitPerOrder - y0) / (y1 - y0);
    const showLabel = !labelled.some((l) => Math.abs(l.x - x) < 0.09 && Math.abs(l.y - y) < 0.09);
    if (showLabel) labelled.push({ x, y });
    return { ...p, showLabel };
  });
}

function DayDot({ cx, cy, payload }) {
  if (!Number.isFinite(cx) || !Number.isFinite(cy)) return null;
  return (
    <g>
      <circle cx={cx} cy={cy} r={12} fill="transparent" />
      <circle cx={cx} cy={cy} r={5.5} fill={COLORS.orders} fillOpacity={0.8} stroke="#fff" strokeWidth={1.5} />
      {payload.showLabel && (
        <text x={cx} y={cy - 11} textAnchor="middle" fontSize={11.5} fill={COLORS.muted}>{payload.label}</text>
      )}
    </g>
  );
}

function AovProfitChart({ rows, xTicks, yTicks }) {
  const points = withLabelFlags(rows.filter((r) => r.aov != null), xTicks, yTicks);
  return (
    <ResponsiveContainer width="100%" height={CHART_HEIGHT}>
      <ScatterChart margin={{ top: 20, right: 24, bottom: 20, left: 4 }}>
        <CartesianGrid stroke={COLORS.grid} />
        <XAxis
          type="number" dataKey="aov" ticks={xTicks} domain={domainOf(xTicks)}
          tickFormatter={(v) => `$${v}`} tick={tickStyle} tickLine={false} axisLine={{ stroke: COLORS.axis }}
          label={{ value: 'Average order value', position: 'insideBottom', offset: -12, fontSize: 12, fill: COLORS.muted }}
        />
        <YAxis
          type="number" dataKey="profitPerOrder" width={58} ticks={yTicks} domain={domainOf(yTicks)}
          tickFormatter={inrShort} tick={tickStyle} tickLine={false} axisLine={false}
        />
        {yTicks[0] < 0 && <ReferenceLine y={0} stroke={COLORS.muted} />}
        <ChartTooltip content={<AovTooltip />} cursor={false} />
        <Scatter data={points} shape={<DayDot />} isAnimationActive={false} />
      </ScatterChart>
    </ResponsiveContainer>
  );
}

function LegendKey({ color, line, children }) {
  return (
    <Stack direction="row" alignItems="center" spacing={0.75} sx={{ fontSize: 13, color: COLORS.muted }}>
      <Box sx={{ width: line ? 16 : 10, height: line ? 2 : 10, borderRadius: line ? 0 : '2px', bgcolor: color }} />
      <span>{children}</span>
    </Stack>
  );
}

// ─── Layout ─────────────────────────────────────────────────────────────────
function PeriodPicker({ name, value, onChange }) {
  const set = (patch) => onChange({ ...value, ...patch });
  const reversed = Boolean(value.mode === 'range' && value.from && value.to && value.from > value.to);
  const field = (label, type, key, width, extra) => (
    <TextField
      type={type} size="small" label={label} value={value[key]} onChange={(e) => set({ [key]: e.target.value })}
      InputLabelProps={{ shrink: true }} sx={{ width }} {...extra}
    />
  );
  return (
    <Stack direction="row" useFlexGap flexWrap="wrap" spacing={1.5}>
      <TextField select size="small" label={name} value={value.mode} onChange={(e) => set({ mode: e.target.value })} sx={{ width: 130 }}>
        <MenuItem value="month">Month</MenuItem>
        <MenuItem value="range">Date range</MenuItem>
      </TextField>
      {value.mode === 'month' ? field('Month', 'month', 'month', 180) : (
        <>
          {field('From', 'date', 'from', 150)}
          {field('To', 'date', 'to', 150, { error: reversed, helperText: reversed ? 'Must be after From' : undefined })}
        </>
      )}
    </Stack>
  );
}

function ChartSection({ title, description, legend, panels, isEmpty, children }) {
  const body = (panel) => {
    if (panel.loading) {
      return <Stack alignItems="center" justifyContent="center" sx={{ height: CHART_HEIGHT }}><CircularProgress size={28} /></Stack>;
    }
    if (panel.error) return <Alert severity="error">{panel.error}</Alert>;
    if (!panel.range) return <Alert severity="info">Choose a period to see this chart.</Alert>;
    if (isEmpty(panel)) {
      return <Alert severity="info">No orders in this period. Choose other dates, or clear the seller or marketplace filter.</Alert>;
    }
    return children(panel);
  };
  return (
    <Paper component="section" variant="outlined" sx={{ p: { xs: 2, md: 3 }, borderRadius: 2 }}>
      <Stack direction={{ xs: 'column', md: 'row' }} justifyContent="space-between" spacing={1} sx={{ mb: 2 }}>
        <Box>
          <Typography component="h2" sx={{ fontSize: 18, fontWeight: 700 }}>{title}</Typography>
          <Typography sx={{ fontSize: 13, color: COLORS.muted, maxWidth: '75ch' }}>{description}</Typography>
        </Box>
        {legend && <Stack direction="row" spacing={2} alignItems="center" flexShrink={0}>{legend}</Stack>}
      </Stack>
      <Box sx={{ display: 'grid', gap: { xs: 4, lg: 5 }, gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: `repeat(${panels.length}, minmax(0, 1fr))` } }}>
        {panels.map((panel) => (
          <Box key={panel.key} sx={{ minWidth: 0 }}>
            <Typography component="h3" sx={{ fontSize: 14, fontWeight: 600, mb: 1 }}>{panel.title}</Typography>
            {body(panel)}
          </Box>
        ))}
      </Box>
    </Paper>
  );
}

/** Graphs tab. `range` is the period picked in the page filters, used when not comparing. */
export default function SellerAnalyticsGraphs({ range, groupBy, sellerId, marketplace }) {
  const [compare, setCompare] = useState(false);
  const [left, setLeft] = useState(() => newPicker(shiftMonth(getTodayPtDateString().slice(0, 7), -1)));
  const [right, setRight] = useState(() => newPicker(getTodayPtDateString().slice(0, 7)));

  // One month as a single bar says nothing: monthly grouping is drawn by day
  const chartGroup = groupBy === 'week' ? 'week' : 'day';
  const firstRange = compare ? pickerRange(left) : range;
  const secondRange = compare ? pickerRange(right) : null;
  const first = usePeriodRows(firstRange, chartGroup, sellerId, marketplace);
  const second = usePeriodRows(secondRange, chartGroup, sellerId, marketplace);

  const panels = useMemo(() => {
    const build = (key, data, r) => ({
      key,
      range: r,
      title: rangeTitle(r),
      loading: data.loading,
      error: data.error,
      rows: toChartRows(data.rows, chartGroup, r),
      waterfall: buildWaterfall(data.rows),
    });
    return [build('first', first, firstRange), ...(compare ? [build('second', second, secondRange)] : [])];
    // Range objects are rebuilt every render, so depend on their dates
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [first, second, compare, chartGroup, firstRange?.startDate, firstRange?.endDate, secondRange?.startDate, secondRange?.endDate]);

  // Both sides share every scale, so bar heights and positions compare directly
  const allRows = panels.flatMap((p) => p.rows);
  const scale = dualScale(allRows);
  const points = allRows.filter((r) => r.aov != null);
  const xTicks = rangeTicks(points.map((r) => r.aov));
  const yTicks = rangeTicks(points.map((r) => r.profitPerOrder));
  const extent = waterfallExtent(panels.map((p) => p.waterfall));
  const unit = chartGroup === 'week' ? 'week' : 'day';

  return (
    <Stack spacing={3}>
      <Paper variant="outlined" sx={{ p: 2, borderRadius: 2 }}>
        <FormControlLabel
          control={<Switch checked={compare} onChange={(e) => setCompare(e.target.checked)} />}
          label="Compare two periods"
        />
        {compare && (
          <>
            <Typography sx={{ fontSize: 13, color: COLORS.muted, mb: 2 }}>
              The seller and marketplace filters above apply to both sides. The date filter does not.
            </Typography>
            <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', lg: '1fr 1fr' } }}>
              <PeriodPicker name="Left side" value={left} onChange={setLeft} />
              <PeriodPicker name="Right side" value={right} onChange={setRight} />
            </Box>
          </>
        )}
      </Paper>

      <ChartSection
        title="Orders and profit"
        description={`Orders per ${unit} on the left axis, profit in INR on the right axis.`}
        legend={<><LegendKey color={COLORS.orders}>Orders</LegendKey><LegendKey color={COLORS.profit} line>Profit (INR)</LegendKey></>}
        panels={panels}
        isEmpty={(p) => !p.rows.length}
      >
        {(p) => <OrdersProfitChart rows={p.rows} scale={scale} />}
      </ChartSection>

      <ChartSection
        title="Profit per order by average order value"
        description={`Each dot is one ${unit}. Higher means more profit per order (INR), further right means larger orders.`}
        panels={panels}
        isEmpty={(p) => !p.rows.some((r) => r.aov != null)}
      >
        {(p) => <AovProfitChart rows={p.rows} xTicks={xTicks} yTicks={yTicks} />}
      </ChartSection>

      <ChartSection
        title="Where the subtotal goes"
        description="From subtotal down to profit. Percentages are shares of subtotal."
        legend={<><LegendKey color={COLORS.orders}>Balance</LegendKey><LegendKey color={COLORS.deduction}>Deduction</LegendKey></>}
        panels={panels}
        isEmpty={(p) => !p.waterfall}
      >
        {(p) => <Waterfall data={p.waterfall} extent={extent} />}
      </ChartSection>
    </Stack>
  );
}
