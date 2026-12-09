import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Box,
  Typography,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TableSortLabel,
  TablePagination,
  Button,
  CircularProgress,
  Alert,
  AlertTitle,
  TextField,
  Select,
  MenuItem,
  FormControl,
  InputLabel,
  Stack,
  Tooltip,
  FormControlLabel,
  Checkbox,
  LinearProgress,
} from '@mui/material';
import { alpha } from '@mui/material/styles';
import RefreshIcon from '@mui/icons-material/Refresh';
import SearchIcon from '@mui/icons-material/Search';
import ArrowDropUpIcon from '@mui/icons-material/ArrowDropUp';
import ArrowDropDownIcon from '@mui/icons-material/ArrowDropDown';
import api from '../../lib/api';
import AdminPageShell from '../../components/AdminPageShell';
import PageHeader from '../../components/PageHeader';
import SectionCard from '../../components/SectionCard';
import StatusChip from '../../components/StatusChip';
import { BRAND_DARK, BRAND_YELLOW_DARK } from '../../constants/brandTheme';
import {
  tableHeaderCellSx,
  tableBodyRowSx,
  tableBodyCellSx,
  tableContainerSx,
} from '../../theme/tableStyles';
import { errorMessage } from '../../utils/errorMessage';
import CampaignListingsDialog from './CampaignListingsDialog';

// ─── Enum → display ──────────────────────────────────────────────────────────
const STATUS_LABELS = {
  RUNNING: 'Active',
  PAUSED: 'Paused',
  ENDED: 'Ended',
  SCHEDULED: 'Scheduled',
  PENDING: 'Pending',
  SYSTEM_PAUSED: 'Paused by eBay',
  ENDING_SOON: 'Ending soon',
  DELETED: 'Deleted',
};
const STATUS_TONES = { RUNNING: 'success', PAUSED: 'warning', SYSTEM_PAUSED: 'warning', SCHEDULED: 'info', PENDING: 'info' };
// Seller Hub sorts Active campaigns first
const STATUS_ORDER = { RUNNING: 0, SCHEDULED: 1, PENDING: 2, PAUSED: 3, SYSTEM_PAUSED: 4, ENDED: 5 };

const TYPE_OPTIONS = [
  { value: 'ALL', label: 'All campaign types' },
  { value: 'General', label: 'Promoted Listings General' },
  { value: 'Priority', label: 'Promoted Listings Priority' },
  { value: 'Offsite', label: 'Promoted Offsite' },
];
// `match`: the eBay statuses each option shows. "Paused" includes campaigns
// paused by eBay; "Paused by eBay" shows only those.
const STATUS_OPTIONS = [
  { value: 'ALL', label: 'All statuses' },
  { value: 'RUNNING', label: 'Active', match: ['RUNNING', 'ENDING_SOON'] },
  { value: 'PAUSED', label: 'Paused', match: ['PAUSED', 'SYSTEM_PAUSED'] },
  { value: 'SYSTEM_PAUSED', label: 'Paused by eBay', match: ['SYSTEM_PAUSED'] },
  { value: 'SCHEDULED', label: 'Scheduled', match: ['SCHEDULED'] },
  { value: 'PENDING', label: 'Pending', match: ['PENDING'] },
  { value: 'ENDED', label: 'Ended', match: ['ENDED'] },
];
const statusMatches = (filter, status) =>
  (STATUS_OPTIONS.find((o) => o.value === filter)?.match || [filter]).includes(status);

// ─── Dates (Pacific, like Seller Hub) ────────────────────────────────────────
const ymd = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(d);
const addDays = (s, n) => {
  const d = new Date(`${s}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
// Ranges end yesterday: eBay only has complete data for finished days
// (the server applies the same rule).
const yesterdayYmd = () => addDays(ymd(new Date()), -1);
function presetRange(key) {
  const today = ymd(new Date());
  const end = yesterdayYmd();
  const [y, m] = today.split('-').map(Number);
  switch (key) {
    case 'last7': return { from: addDays(end, -6), to: end };
    case 'last14': return { from: addDays(end, -13), to: end };
    case 'last31': return { from: addDays(end, -30), to: end };
    case 'thisMonth': {
      // On the 1st there is no finished day this month yet: show yesterday
      const first = `${today.slice(0, 7)}-01`;
      return { from: first > end ? end : first, to: end };
    }
    case 'lastMonth': {
      const first = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 10);
      const last = new Date(Date.UTC(y, m - 1, 0)).toISOString().slice(0, 10);
      return { from: first, to: last };
    }
    default: return null;
  }
}
const PRESETS = [
  { value: 'last7', label: 'Last 7 days' },
  { value: 'last14', label: 'Last 14 days' },
  { value: 'last31', label: 'Last 31 days' },
  { value: 'thisMonth', label: 'This month' },
  { value: 'lastMonth', label: 'Last month' },
  { value: 'custom', label: 'Custom' },
];
const fmtRangeDate = (s) => (s ? `${s.slice(5, 7)}/${s.slice(8, 10)}/${s.slice(0, 4)}` : '');
const fmtDate = (d) =>
  d ? new Date(d).toLocaleDateString('en-US', { timeZone: 'America/Los_Angeles', month: '2-digit', day: '2-digit', year: 'numeric' }) : '—';

// ─── Number formatting ───────────────────────────────────────────────────────
const fmtInt = (n) => (n == null ? '—' : Math.round(n).toLocaleString('en-US'));
// Always pass the campaign's / total's currency: amounts are never USD by default
const fmtMoney = (n, cur) => {
  if (n == null) return '—';
  try {
    return n.toLocaleString('en-US', { style: 'currency', currency: cur || 'USD', minimumFractionDigits: 2 });
  } catch {
    return `${n.toFixed(2)} ${cur}`; // unknown currency code
  }
};
const fmtPct = (n) => (n == null ? '—' : `${n.toFixed(2)}%`);
const fmtRoas = (n) => (n == null ? '—' : n.toFixed(2));

// % change vs prior; null when there is nothing to compare
const pctChange = (cur, prev) => {
  if (cur == null || prev == null || prev === 0) return null;
  return ((cur - prev) / Math.abs(prev)) * 100;
};

function Change({ value, size = 'small' }) {
  if (value == null || !Number.isFinite(value)) return null;
  const up = value >= 0;
  const Icon = up ? ArrowDropUpIcon : ArrowDropDownIcon;
  return (
    <Box
      component="span"
      sx={{
        display: 'inline-flex',
        alignItems: 'center',
        color: up ? 'success.main' : 'error.main',
        fontSize: size === 'small' ? '0.7rem' : '0.8rem',
        fontWeight: 700,
        lineHeight: 1,
      }}
    >
      <Icon sx={{ fontSize: size === 'small' ? 16 : 20, ml: -0.5 }} />
      {Math.abs(value).toFixed(2)}%
    </Box>
  );
}

// ─── Columns (same as Seller Hub's Campaigns table) ──────────────────────────
// metric: key in row.metrics, compared against row.prior for the change line
const COLUMNS = [
  { id: 'name', label: 'Campaign', sort: (r) => r.name.toLowerCase(), minWidth: 220 },
  { id: 'type', label: 'Campaign type', sort: (r) => `${r.typeLabel} ${r.typeSub}`, minWidth: 160 },
  { id: 'performance', label: 'Performance', minWidth: 110 },
  { id: 'status', label: 'Status', sort: (r) => STATUS_ORDER[r.status] ?? 9, minWidth: 100 },
  { id: 'budget', label: 'Target daily budget', sort: (r) => r.dailyBudget?.value ?? -1, align: 'right', minWidth: 140 },
  { id: 'listings', label: 'Listings', sort: (r) => r.listings ?? -1, align: 'right', minWidth: 100 },
  { id: 'automation', label: 'Campaign automation', minWidth: 130 },
  { id: 'impressions', label: 'Impressions', metric: 'impressions', fmt: fmtInt, align: 'right' },
  { id: 'clicks', label: 'Clicks', metric: 'clicks', fmt: fmtInt, align: 'right' },
  { id: 'ctr', label: 'Click-through rate', metric: 'ctr', fmt: fmtPct, align: 'right', diff: true },
  { id: 'qtySold', label: 'Qty. sold', metric: 'qtySold', fmt: fmtInt, align: 'right' },
  { id: 'sales', label: 'Sales', metric: 'sales', fmt: (n, r) => fmtMoney(n, r?.currency), align: 'right' },
  { id: 'adFees', label: 'Ad fees', metric: 'adFees', fmt: (n, r) => fmtMoney(n, r?.currency), align: 'right' },
  { id: 'roas', label: 'ROAS', metric: 'roas', fmt: fmtRoas, align: 'right' },
  { id: 'acos', label: 'ACOS', metric: 'acos', fmt: fmtPct, align: 'right', diff: true },
  { id: 'adRate', label: 'Ad rate', sort: (r) => r.adRate ?? -1, align: 'right' },
  { id: 'startDate', label: 'Start date', sort: (r) => r.startDate || '', minWidth: 110 },
  { id: 'endDate', label: 'End date', sort: (r) => r.endDate || '', minWidth: 110 },
];

const MARKETPLACE_LABELS = {
  EBAY_US: 'eBay US',
  EBAY_MOTORS_US: 'eBay Motors',
  EBAY_GB: 'eBay UK',
  EBAY_DE: 'eBay DE',
  EBAY_AU: 'eBay AU',
  EBAY_CA: 'eBay CA',
};
const marketplaceLabel = (id) => MARKETPLACE_LABELS[id] || id || '—';

// Metrics eBay gave no data for, plus the ones calculated from them
const withDerivedMissing = (list) => {
  const set = new Set(list || []);
  if (set.has('impressions') || set.has('clicks')) set.add('ctr');
  if (set.has('sales') || set.has('adFees')) { set.add('roas'); set.add('acos'); }
  return set;
};

// No listings and no activity in the range: Seller Hub does not list these.
// Only values we actually know count: a failed listing count (null), a failed
// report or a metric eBay did not provide never makes a campaign "empty".
const isEmptyCampaign = (r) => {
  if (r.listingsLabel || r.listings !== 0) return false;
  if (r.metricsUnavailable || r.metricsPending) return false;
  const missing = r.missingMetrics || [];
  if (missing.includes('impressions') || missing.includes('sales')) return false;
  return !(r.metrics?.impressions > 0) && !(r.metrics?.sales > 0);
};

const typeKey = (r) => r.typeKey || (r.typeLabel === 'Promoted Offsite' ? 'Offsite' : r.typeSub);
const TYPE_NAMES = { General: 'Promoted Listings General', Priority: 'Promoted Listings Priority', Offsite: 'Promoted Offsite' };

// Per-category breakdown under each currency's cards
function TypeBreakdown({ byType, currency }) {
  const entries = Object.entries(byType || {});
  if (entries.length < 2) return null;
  return (
    <Table size="small" sx={{ mt: 1.5, '& td, & th': { py: 0.75 } }}>
      <TableHead>
        <TableRow>
          {['Campaign type', 'Campaigns', 'Impressions', 'Clicks', 'Qty. sold', 'Sales', 'Ad fees', 'ROAS'].map((h, i) => (
            <TableCell key={h} align={i ? 'right' : 'left'} sx={{ fontWeight: 700, fontSize: '0.75rem', color: 'text.secondary' }}>{h}</TableCell>
          ))}
        </TableRow>
      </TableHead>
      <TableBody>
        {entries.map(([k, t]) => {
          const na = withDerivedMissing(t.missingMetrics);
          const v = (m, fmt) => (na.has(m) ? 'n/a' : fmt(t.totals[m]));
          return (
            <TableRow key={k}>
              <TableCell sx={{ fontWeight: 600 }}>
                {TYPE_NAMES[k] || k}
                {t.incomplete && (
                  <Typography component="span" variant="caption" color={t.pending ? 'text.secondary' : 'warning.main'} sx={{ ml: 1 }}>
                    {t.pending ? 'loading…' : 'report failed'}
                  </Typography>
                )}
              </TableCell>
              <TableCell align="right">{t.campaignCount}</TableCell>
              <TableCell align="right">{v('impressions', fmtInt)}</TableCell>
              <TableCell align="right">{v('clicks', fmtInt)}</TableCell>
              <TableCell align="right">{v('qtySold', fmtInt)}</TableCell>
              <TableCell align="right">{v('sales', (n) => fmtMoney(n, currency))}</TableCell>
              <TableCell align="right">{v('adFees', (n) => fmtMoney(n, currency))}</TableCell>
              <TableCell align="right">{v('roas', fmtRoas)}</TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

// CTR change is shown in percentage points (as Seller Hub does)
const changeFor = (col, row) => {
  if (!row.prior || row.metricsUnavailable) return null;
  const cur = row.metrics[col.metric];
  const prev = row.prior[col.metric];
  if (col.diff) return cur != null && prev != null ? cur - prev : null;
  return pctChange(cur, prev);
};

// ─── Totals table (overview) ─────────────────────────────────────────────────
// Change of a totals object (server's totalsFor) against its prior period.
// CTR in percentage points, like the campaign rows.
const totalsChange = (t, metric) => {
  if (!t?.priorTotals || t.incomplete) return null;
  const cur = t.totals[metric];
  const prev = t.priorTotals[metric];
  if (metric === 'ctr') return cur != null && prev != null ? cur - prev : null;
  return pctChange(cur, prev);
};

const TOTALS_COLUMNS = [
  { metric: 'impressions', label: 'Impressions', fmt: fmtInt },
  { metric: 'clicks', label: 'Clicks', fmt: fmtInt },
  { metric: 'ctr', label: 'CTR', fmt: fmtPct },
  { metric: 'qtySold', label: 'Qty. sold', fmt: fmtInt },
  { metric: 'sales', label: 'Sales', money: true },
  { metric: 'adFees', label: 'Ad fees', money: true },
  { metric: 'roas', label: 'ROAS', fmt: fmtRoas },
];

// rows: [{ key, label, sub?, currency, t (totals object), onClick? }]
function TotalsTable({ firstLabel, rows, extraLabel, extra }) {
  if (!rows.length) return null;
  return (
    <TableContainer sx={{ width: '100%', overflowX: 'auto' }}>
      <Table size="small" sx={{ minWidth: 980, '& td, & th': { py: 0.75 } }}>
        <TableHead>
          <TableRow>
            {[firstLabel, extraLabel, 'Campaigns', ...TOTALS_COLUMNS.map((c) => c.label)].filter(Boolean).map((h, i) => (
              <TableCell key={h} align={i ? 'right' : 'left'} sx={{ fontWeight: 700, fontSize: '0.75rem', color: 'text.secondary', whiteSpace: 'nowrap' }}>{h}</TableCell>
            ))}
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((r) => {
            const na = withDerivedMissing(r.t.missingMetrics);
            return (
              <TableRow key={r.key} hover={Boolean(r.onClick)}>
                <TableCell sx={{ fontWeight: 600, whiteSpace: 'nowrap' }}>
                  {r.onClick ? (
                    <Tooltip title="Open this seller's campaigns" arrow placement="top-start">
                      <Box component="span" onClick={r.onClick} sx={{ cursor: 'pointer', color: BRAND_YELLOW_DARK, fontWeight: 700 }}>{r.label}</Box>
                    </Tooltip>
                  ) : r.label}
                  {r.sub && <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>{r.sub}</Typography>}
                  {r.t.incomplete && (
                    <Typography variant="caption" color={r.t.pending ? 'text.secondary' : 'warning.main'} sx={{ display: 'block' }}>
                      {r.t.pending ? 'loading…' : 'some reports failed'}
                    </Typography>
                  )}
                </TableCell>
                {extraLabel && <TableCell align="right">{extra(r)}</TableCell>}
                <TableCell align="right">{r.t.campaignCount}</TableCell>
                {TOTALS_COLUMNS.map((c) => (
                  <TableCell key={c.metric} align="right" sx={{ whiteSpace: 'nowrap', verticalAlign: 'top' }}>
                    {na.has(c.metric) ? 'n/a' : (c.money ? fmtMoney(r.t.totals[c.metric], r.currency) : c.fmt(r.t.totals[c.metric]))}
                    {!na.has(c.metric) && (
                      <Box><Change value={totalsChange(r.t, c.metric)} /></Box>
                    )}
                  </TableCell>
                ))}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

// ─── All sellers overview ────────────────────────────────────────────────────
// `typeFilter`: ALL or one category; every figure then shows that category only
function AdCampaignsOverview({ data, typeFilter, onOpenSeller, onLoadAll }) {
  const pick = (t) => (typeFilter === 'ALL' ? t : t.byType?.[typeFilter]);
  const markets = data.marketplaces
    .map((m) => ({ m, t: pick(m) }))
    .filter(({ t }) => t);
  const notLoaded = data.sellers.filter((s) => s.status === 'not_loaded');
  const failed = data.sellers.filter((s) => s.status === 'error');

  return (
    <Box>
      {notLoaded.length > 0 && (
        <Alert severity="info" sx={{ mb: 2 }}
          action={<Button color="inherit" size="small" onClick={onLoadAll} sx={{ fontWeight: 700 }}>Load all sellers</Button>}>
          {notLoaded.length} seller(s) have not been loaded yet, so they are not in these totals:{' '}
          {notLoaded.map((s) => s.name).join(', ')}. Loading fetches their campaigns from eBay once; after that they are stored.
        </Alert>
      )}
      {failed.length > 0 && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          <AlertTitle sx={{ fontWeight: 700 }}>Could not load some sellers (not in the totals)</AlertTitle>
          {failed.map((s) => <Typography key={s.sellerId} variant="body2">{s.name}: {s.error}</Typography>)}
        </Alert>
      )}

      {!markets.length ? (
        <Paper variant="outlined" sx={{ p: 4, textAlign: 'center', color: 'text.secondary', borderRadius: 2 }}>
          {typeFilter === 'ALL' ? 'No campaigns stored for these sellers yet.' : `No ${TYPE_NAMES[typeFilter]} campaigns.`}
        </Paper>
      ) : (
        <>
          {/* Marketplaces side by side (each in its own currency) */}
          <SectionCard sx={{ p: { xs: 2, md: 2.5 }, mb: 3 }}>
            <Typography sx={{ fontWeight: 800, mb: 1 }}>
              Marketplaces{typeFilter !== 'ALL' ? ` · ${TYPE_NAMES[typeFilter]}` : ''}
            </Typography>
            <TotalsTable
              firstLabel="Marketplace"
              extraLabel="Sellers"
              extra={(r) => r.sellerCount}
              rows={markets.map(({ m, t }) => ({
                key: `${m.marketplaceId}|${m.currency}`,
                label: marketplaceLabel(m.marketplaceId),
                sub: m.currency,
                currency: m.currency,
                sellerCount: typeFilter === 'ALL' ? m.sellerCount : m.sellers.filter((s) => s.byType?.[typeFilter]).length,
                t,
              }))}
            />
          </SectionCard>

          {markets.map(({ m, t }) => {
            const p = t.priorTotals;
            const hasPrior = p && (p.impressions > 0 || p.sales > 0 || p.adFees > 0);
            const na = withDerivedMissing(t.missingMetrics);
            const card = (metric, label, fmt) => (
              <SummaryCard label={label}
                value={na.has(metric) ? 'n/a' : fmt(t.totals[metric])}
                change={hasPrior && !na.has(metric) && !t.incomplete ? pctChange(t.totals[metric], p[metric]) : null} />
            );
            const sellers = m.sellers
              .map((s) => ({ s, st: pick(s) }))
              .filter(({ st }) => st);
            return (
              <SectionCard key={`${m.marketplaceId}|${m.currency}`} sx={{ p: { xs: 2, md: 2.5 }, mb: 3 }}>
                <Stack direction="row" alignItems="baseline" spacing={1} sx={{ mb: 1.5 }} flexWrap="wrap">
                  <Typography sx={{ fontWeight: 800, fontSize: '1.1rem' }}>{marketplaceLabel(m.marketplaceId)}</Typography>
                  <Typography variant="body2" color="text.secondary">
                    {m.currency} · {sellers.length} seller(s) · {t.campaignCount} campaign(s)
                    {typeFilter !== 'ALL' ? ` · ${TYPE_NAMES[typeFilter]}` : ''}
                  </Typography>
                </Stack>
                {t.incomplete && (
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1, fontWeight: 600 }}>
                    {t.pending ? 'Still loading from eBay: totals leave out campaigns not loaded yet' : 'Totals leave out campaigns whose report failed'}
                  </Typography>
                )}
                <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5}>
                  {card('clicks', 'Clicks', fmtInt)}
                  {card('sales', 'Sales', (n) => fmtMoney(n, m.currency))}
                  {card('adFees', 'Ad fees', (n) => fmtMoney(n, m.currency))}
                  {card('roas', 'ROAS', fmtRoas)}
                </Stack>

                {typeFilter === 'ALL' && Object.keys(m.byType || {}).length > 0 && (
                  <Box sx={{ mt: 2.5 }}>
                    <Typography variant="body2" sx={{ fontWeight: 700, mb: 0.5 }}>By campaign type</Typography>
                    <TotalsTable
                      firstLabel="Campaign type"
                      rows={Object.entries(m.byType).map(([k, bt]) => ({ key: k, label: TYPE_NAMES[k] || k, currency: m.currency, t: bt }))}
                    />
                  </Box>
                )}

                <Box sx={{ mt: 2.5 }}>
                  <Typography variant="body2" sx={{ fontWeight: 700, mb: 0.5 }}>By seller</Typography>
                  <TotalsTable
                    firstLabel="Seller"
                    extraLabel={typeFilter === 'ALL' ? 'Campaign types' : null}
                    extra={(r) => Object.keys(r.byType || {}).map((k) => (k === 'Offsite' ? 'Offsite' : k)).join(', ')}
                    rows={sellers.map(({ s, st }) => ({
                      key: s.sellerId,
                      label: s.name,
                      currency: m.currency,
                      byType: s.byType,
                      t: st,
                      onClick: () => onOpenSeller(s.sellerId),
                    }))}
                  />
                </Box>
              </SectionCard>
            );
          })}
        </>
      )}
    </Box>
  );
}

// ─── Summary card ────────────────────────────────────────────────────────────
function SummaryCard({ label, value, change, hint }) {
  return (
    <Paper variant="outlined" sx={{ p: 2, borderRadius: 2, flex: 1, minWidth: 180 }}>
      <Tooltip title={hint || ''} arrow placement="top-start">
        <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600 }}>{label}</Typography>
      </Tooltip>
      <Typography sx={{ fontSize: '1.6rem', fontWeight: 800, mt: 0.5, lineHeight: 1.2 }}>{value}</Typography>
      <Stack direction="row" spacing={0.5} alignItems="center" sx={{ mt: 0.75, minHeight: 18 }}>
        <Change value={change} size="large" />
        {change != null && Number.isFinite(change) && (
          <Typography variant="caption" color="text.secondary">vs. prior time period</Typography>
        )}
      </Stack>
    </Paper>
  );
}

// Seller dropdown value for the all-sellers overview
const ALL_SELLERS = 'ALL';

// ─── Page ────────────────────────────────────────────────────────────────────
export default function AdCampaignsPage() {
  const [sellers, setSellers] = useState([]);
  const [sellerId, setSellerId] = useState('');
  const [preset, setPreset] = useState('last31');
  // `range` is what is loaded; `draft` is what the custom date fields show.
  // Custom dates load only on Apply, so editing them never fires requests.
  const [range, setRange] = useState(() => presetRange('last31'));
  const [draft, setDraft] = useState(() => presetRange('last31'));
  const requestSeq = useRef(0);
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [marketplaceFilter, setMarketplaceFilter] = useState('ALL');
  const [hideEmpty, setHideEmpty] = useState(true);
  const [orderBy, setOrderBy] = useState('status');
  const [order, setOrder] = useState('asc');
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(25);

  const [data, setData] = useState(null);
  const [openCampaign, setOpenCampaign] = useState(null); // campaign row whose listings are shown
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  // Background polls failed in a row (drives the retry backoff)
  const [pollFailures, setPollFailures] = useState(0);
  const [tabVisible, setTabVisible] = useState(() => typeof document === 'undefined' || !document.hidden);

  // Sellers this user can see
  useEffect(() => {
    let alive = true;
    api.get('/sellers/all')
      .then(({ data: list }) => {
        if (!alive) return;
        const sorted = (list || [])
          .map((s) => ({ id: s._id, name: s.user?.username || s._id }))
          .sort((a, b) => a.name.localeCompare(b.name));
        setSellers(sorted);
        // Opens on the all-sellers overview
        if (sorted.length) setSellerId((cur) => cur || ALL_SELLERS);
      })
      .catch((err) => alive && setError(`Failed to load sellers: ${errorMessage(err)}`));
    return () => { alive = false; };
  }, []);

  // The server answers from stored data. `quiet`: a background poll while
  // eBay days are still being fetched; it updates the numbers in place
  // without the loading state or jumping back to page 1.
  const isOverview = sellerId === ALL_SELLERS;

  // `loadAll` (overview): also fetch sellers never loaded before
  const load = useCallback(async (refresh = false, quiet = false, loadAll = false) => {
    if (!sellerId || !range?.from || !range?.to) return;
    // Only the latest request may update the page (seller/range switched mid-load)
    const seq = ++requestSeq.current;
    if (!quiet) {
      setLoading(true);
      setError('');
    }
    try {
      const overview = sellerId === ALL_SELLERS;
      const { data: res } = await api.get(overview ? '/ebay/ad-campaigns/overview' : '/ebay/ad-campaigns', {
        params: {
          ...(overview ? {} : { sellerId }),
          from: range.from,
          to: range.to,
          ...(refresh ? { refresh: 'true' } : {}),
          ...(loadAll ? { loadAll: 'true' } : {}),
        },
        // loadAll fetches campaign lists from eBay for sellers never loaded.
        // A single seller's first load, and its Refresh, fetch its campaign
        // list from eBay inside the request. The overview otherwise reads
        // stored data only (its Refresh too).
        timeout: loadAll ? 300000 : overview ? 120000 : 240000,
      });
      if (seq !== requestSeq.current) return;
      setData(res);
      setPollFailures(0);
      if (!quiet) setPage(0);
    } catch (err) {
      if (seq !== requestSeq.current) return;
      if (quiet) {
        // Schedules the next poll (with backoff) instead of stopping for good
        setPollFailures((n) => n + 1);
      } else {
        // Keep what is on screen; the error shows above it
        setError(errorMessage(err));
      }
    } finally {
      if (seq === requestSeq.current && !quiet) setLoading(false);
    }
  }, [sellerId, range]);

  // Leaving the page drops any in-flight response
  useEffect(() => () => { requestSeq.current += 1; }, []);

  // Switching between a seller and the overview: the old response has another shape
  useEffect(() => { setData(null); setError(''); setPollFailures(0); }, [sellerId]);

  useEffect(() => { load(); }, [load]);

  // Polls only while the tab is visible (pages are often left open)
  useEffect(() => {
    const onVisibility = () => setTabVisible(!document.hidden);
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  // Days still being fetched from eBay in the background: check again shortly.
  // The overview rebuilds every seller's view per poll, so it polls less often.
  // After failed polls the wait doubles each time, up to 2 minutes.
  const syncPending = data?.sync?.pending || 0;
  useEffect(() => {
    if (loading || !syncPending || !tabVisible) return undefined;
    const base = isOverview ? 30000 : 8000;
    const delay = Math.min(base * 2 ** pollFailures, 120000);
    const t = setTimeout(() => load(false, true), delay);
    return () => clearTimeout(t);
  }, [data, loading, syncPending, load, isOverview, pollFailures, tabVisible]);

  const onPreset = (value) => {
    setPreset(value);
    if (value === 'custom') setDraft(range);
    else setRange(presetRange(value));
  };

  const draftValid = Boolean(draft.from && draft.to && draft.from <= draft.to);
  const draftChanged = draft.from !== range.from || draft.to !== range.to;
  const applyDraft = () => { if (draftValid) setRange({ ...draft }); };

  // Data for the mode on screen only (a response may arrive for the other one)
  const single = data && !data.overview && !isOverview ? data : null;
  const overviewData = data?.overview && isOverview ? data : null;

  const rows = useMemo(() => {
    let list = single?.campaigns || [];
    if (hideEmpty) list = list.filter((r) => !isEmptyCampaign(r));
    if (marketplaceFilter !== 'ALL') list = list.filter((r) => (r.marketplaceId || '') === marketplaceFilter);
    if (typeFilter !== 'ALL') list = list.filter((r) => typeKey(r) === typeFilter);
    if (statusFilter !== 'ALL') list = list.filter((r) => statusMatches(statusFilter, r.status));
    if (search.trim()) {
      const t = search.trim().toLowerCase();
      list = list.filter((r) => r.name.toLowerCase().includes(t) || String(r.campaignId).includes(t));
    }
    const col = COLUMNS.find((c) => c.id === orderBy);
    const getter = col?.metric ? (r) => r.metrics[col.metric] ?? -1 : col?.sort;
    if (getter) {
      list = [...list].sort((a, b) => {
        const x = getter(a);
        const y = getter(b);
        const cmp = x < y ? -1 : x > y ? 1 : 0;
        return order === 'asc' ? cmp : -cmp;
      });
    }
    return list;
  }, [single, typeFilter, statusFilter, search, orderBy, order, hideEmpty, marketplaceFilter]);

  const marketplaces = useMemo(
    () => [...new Set((single?.campaigns || []).map((r) => r.marketplaceId || ''))].filter(Boolean).sort(),
    [single]
  );
  const emptyCount = useMemo(() => (single?.campaigns || []).filter(isEmptyCampaign).length, [single]);

  // A marketplace filter left over from another seller would hide everything
  useEffect(() => {
    if (marketplaceFilter !== 'ALL' && !marketplaces.includes(marketplaceFilter)) setMarketplaceFilter('ALL');
  }, [marketplaces, marketplaceFilter]);

  const pagedRows = rows.slice(page * rowsPerPage, page * rowsPerPage + rowsPerPage);
  // Any filter changed from its default (Hide empty is on by default)
  const filtersActive = typeFilter !== 'ALL' || statusFilter !== 'ALL' || Boolean(search)
    || marketplaceFilter !== 'ALL' || !hideEmpty;
  const clearFilters = () => {
    setTypeFilter('ALL');
    setStatusFilter('ALL');
    setSearch('');
    setMarketplaceFilter('ALL');
    setHideEmpty(true);
    setPage(0);
  };

  const handleSort = (id) => {
    if (orderBy === id) setOrder(order === 'asc' ? 'desc' : 'asc');
    else { setOrderBy(id); setOrder(COLUMNS.find((c) => c.id === id)?.metric ? 'desc' : 'asc'); }
  };

  const METRIC_NAMES = { impressions: 'Impressions', clicks: 'Clicks', qtySold: 'Qty. sold', sales: 'Sales', adFees: 'Ad fees' };

  // Totals come per currency (a seller can sell on several marketplaces).
  // With a campaign type picked, the cards show that category's totals only.
  const currencyTotals = useMemo(() => {
    const all = single?.totalsByCurrency || [];
    if (typeFilter === 'ALL') return all;
    return all
      .filter((g) => g.byType?.[typeFilter])
      .map((g) => ({ ...g, ...g.byType[typeFilter], byType: null }));
  }, [single, typeFilter]);

  const renderCell = (col, r) => {
    if (col.metric && r.metricsPending) {
      return (
        <Tooltip title="Still loading this campaign's days from eBay; the page updates by itself" arrow>
          <Typography variant="body2" color="text.secondary">…</Typography>
        </Tooltip>
      );
    }
    if (col.metric && r.metricsUnavailable) {
      return (
        <Tooltip title="eBay's report for this campaign failed (see the warning above)" arrow>
          <Typography variant="body2" color="text.secondary">—</Typography>
        </Tooltip>
      );
    }
    if (col.metric && withDerivedMissing(r.missingMetrics).has(col.metric)) {
      return (
        <Tooltip title="eBay's report did not provide this metric" arrow>
          <Typography variant="body2" color="text.secondary">n/a</Typography>
        </Tooltip>
      );
    }
    if (col.metric) {
      return (
        <Stack alignItems="flex-end" spacing={0.25}>
          <Typography variant="body2">{r.hasMetrics ? col.fmt(r.metrics[col.metric], r) : (['ctr', 'roas', 'acos'].includes(col.metric) ? '—' : col.fmt(0, r))}</Typography>
          <Change value={changeFor(col, r)} />
        </Stack>
      );
    }
    switch (col.id) {
      case 'name':
        return (
          <Tooltip title={`${r.name} (ID ${r.campaignId})`} arrow placement="top-start">
            <Typography variant="body2" onClick={single ? () => setOpenCampaign(r) : undefined}
              sx={{ fontWeight: 700, color: BRAND_YELLOW_DARK, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 240, cursor: single ? 'pointer' : 'default', '&:hover': single ? { textDecoration: 'underline' } : undefined }}>
              {r.name}
            </Typography>
          </Tooltip>
        );
      case 'type':
        return (
          <Box>
            <Typography variant="body2">{r.typeLabel}</Typography>
            <Typography variant="caption" color="text.secondary">
              {[r.typeSub, marketplaces.length > 1 ? marketplaceLabel(r.marketplaceId) : null].filter(Boolean).join(' · ')}
            </Typography>
          </Box>
        );
      case 'performance':
        return <Typography variant="body2" color="text.secondary">—</Typography>;
      case 'status':
        return <StatusChip label={STATUS_LABELS[r.status] || r.status || '—'} tone={STATUS_TONES[r.status] || 'neutral'} />;
      case 'budget':
        return r.dailyBudget ? fmtMoney(r.dailyBudget.value, r.dailyBudget.currency) : '—';
      case 'listings':
        return r.listingsLabel || fmtInt(r.listings);
      case 'automation':
        return (
          <Tooltip title="Dynamic ad rate or smart targeting" arrow>
            <Typography variant="body2" sx={{ fontWeight: 600, color: r.automation ? 'success.main' : 'text.secondary' }}>
              {r.automation ? 'On' : 'Off'}
            </Typography>
          </Tooltip>
        );
      case 'adRate':
        return r.adRate != null ? `${r.adRate}%` : '—';
      case 'startDate':
        return fmtDate(r.startDate);
      case 'endDate':
        return fmtDate(r.endDate);
      default:
        return null;
    }
  };

  return (
    <AdminPageShell sx={{ minWidth: 0, maxWidth: '100%' }}>
      {/* ── Header ── */}
      <SectionCard sx={{ p: { xs: 2, md: 3 }, mb: 3 }}>
        <Stack direction={{ xs: 'column', lg: 'row' }} justifyContent="space-between" alignItems={{ xs: 'flex-start', lg: 'center' }} gap={2.5}>
          <Box>
            <PageHeader
              title="Ad Campaigns"
              subtitle={overviewData
                ? `All sellers · ${overviewData.sellers.filter((s) => s.status === 'ok').length} of ${overviewData.sellers.length} loaded · ${fmtRangeDate(overviewData.range.from)} - ${fmtRangeDate(overviewData.range.to)} vs ${fmtRangeDate(overviewData.priorRange.from)} - ${fmtRangeDate(overviewData.priorRange.to)}`
                : single
                  ? `Showing ${rows.length ? page * rowsPerPage + 1 : 0}-${Math.min((page + 1) * rowsPerPage, rows.length)} out of ${rows.length} · ${fmtRangeDate(single.range.from)} - ${fmtRangeDate(single.range.to)}`
                  : 'Manage performance across all of your eBay advertising campaigns.'}
              sx={{ pt: 0, pb: 0 }}
            />
            {data && !loading && (data.dataFetchedAt || data.campaignsFetchedAt) && (
              <Typography variant="caption" color="text.secondary" sx={{ mt: 0.5, display: 'block' }}>
                {data.dataFetchedAt
                  ? `Data updated from eBay: ${new Date(data.dataFetchedAt).toLocaleString()}`
                  : `Campaigns updated from eBay: ${new Date(data.campaignsFetchedAt).toLocaleString()}`}
              </Typography>
            )}
          </Box>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} useFlexGap flexWrap="wrap" sx={{ width: { xs: '100%', lg: 'auto' } }}>
            <FormControl size="small" sx={{ minWidth: 200 }}>
              <InputLabel>Seller</InputLabel>
              <Select value={sellerId} label="Seller" onChange={(e) => setSellerId(e.target.value)}>
                {sellers.length > 0 && <MenuItem value={ALL_SELLERS} sx={{ fontWeight: 700 }}>All sellers (overview)</MenuItem>}
                {sellers.map((s) => <MenuItem key={s.id} value={s.id}>{s.name}</MenuItem>)}
              </Select>
            </FormControl>
            {isOverview && (
              <FormControl size="small" sx={{ minWidth: 220 }}>
                <InputLabel>Campaign type</InputLabel>
                <Select value={typeFilter} label="Campaign type" onChange={(e) => setTypeFilter(e.target.value)}>
                  {TYPE_OPTIONS.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
                </Select>
              </FormControl>
            )}
            <FormControl size="small" sx={{ minWidth: 150 }}>
              <InputLabel>Date range</InputLabel>
              <Select value={preset} label="Date range" onChange={(e) => onPreset(e.target.value)}>
                {PRESETS.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
              </Select>
            </FormControl>
            {preset === 'custom' && (
              <>
                <TextField size="small" type="date" label="From" InputLabelProps={{ shrink: true }}
                  inputProps={{ max: yesterdayYmd() }}
                  value={draft.from} onChange={(e) => setDraft((r) => ({ ...r, from: e.target.value }))}
                  error={Boolean(draft.from && draft.to && draft.from > draft.to)} />
                <TextField size="small" type="date" label="To" InputLabelProps={{ shrink: true }}
                  inputProps={{ max: yesterdayYmd() }}
                  value={draft.to} onChange={(e) => setDraft((r) => ({ ...r, to: e.target.value }))}
                  error={Boolean(draft.from && draft.to && draft.from > draft.to)} />
                <Tooltip open={draftValid && draftChanged && !loading} title="Click Apply to load these dates" arrow placement="bottom">
                  <span>
                    <Button variant={draftValid && draftChanged ? 'contained' : 'outlined'} color="warning" onClick={applyDraft}
                      disabled={!draftValid || !draftChanged || loading} sx={{ fontWeight: 700, minHeight: 40 }}>
                      Apply
                    </Button>
                  </span>
                </Tooltip>
              </>
            )}
            <Button
              variant="contained"
              startIcon={loading ? <CircularProgress size={16} sx={{ color: '#fff' }} /> : <RefreshIcon />}
              onClick={() => load(true)}
              disabled={loading || !sellerId}
              sx={{
                bgcolor: BRAND_DARK, color: '#fff', fontWeight: 700, minHeight: 40,
                '&:hover': { bgcolor: alpha(BRAND_DARK, 0.82) },
                '&.Mui-disabled': { color: alpha('#fff', 0.35), bgcolor: alpha(BRAND_DARK, 0.38) },
              }}
            >
              {loading ? 'Loading…' : 'Refresh'}
            </Button>
          </Stack>
        </Stack>

        {/* ── Summary cards: Clicks, Sales, Ad fees, ROAS ── */}
        {/* One row of cards per currency: amounts are never added across currencies */}
        {!loading && single && typeFilter !== 'ALL' && !currencyTotals.length && (
          <Typography variant="body2" color="text.secondary" sx={{ mt: 3 }}>
            This seller has no {TYPE_NAMES[typeFilter]} campaigns.
          </Typography>
        )}
        {!loading && currencyTotals.map((g) => {
          const t = g.totals;
          const p = g.priorTotals;
          const hasPrior = p && (p.impressions > 0 || p.sales > 0 || p.adFees > 0);
          const na = withDerivedMissing(g.missingMetrics);
          const card = (metric, label, fmt, hint) => (
            <SummaryCard label={label} hint={hint}
              value={na.has(metric) ? 'n/a' : fmt(t[metric])}
              change={hasPrior && !na.has(metric) ? pctChange(t[metric], p[metric]) : null} />
          );
          return (
            <Box key={g.currency} sx={{ mt: 3 }}>
              {(currencyTotals.length > 1 || g.incomplete || g.priorIncomplete || typeFilter !== 'ALL') && (
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 0.75, fontWeight: 600 }}>
                  {[
                    typeFilter !== 'ALL' ? TYPE_NAMES[typeFilter] : null,
                    currencyTotals.length > 1 ? `${g.currency} · ${g.marketplaces.map(marketplaceLabel).join(', ')}` : null,
                    g.incomplete
                      ? (g.pending ? 'Still loading from eBay: totals leave out campaigns not loaded yet' : 'Totals leave out campaigns whose report failed')
                      : null,
                    // The server sends no prior totals then, so no "% vs prior" is shown
                    g.priorIncomplete && !g.incomplete ? 'No comparison: the prior period\'s report failed' : null,
                  ].filter(Boolean).join(' — ')}
                </Typography>
              )}
              <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5}>
                {card('clicks', 'Clicks', fmtInt, 'Clicks on your promoted listings in this period')}
                {card('sales', 'Sales', (n) => fmtMoney(n, g.currency), 'Sales attributed to your campaigns')}
                {card('adFees', 'Ad fees', (n) => fmtMoney(n, g.currency), 'Ad fees charged for this period')}
                {card('roas', 'ROAS', fmtRoas, 'Return on ad spend: sales ÷ ad fees')}
              </Stack>
              {typeFilter === 'ALL' && <TypeBreakdown byType={g.byType} currency={g.currency} />}
            </Box>
          );
        })}
      </SectionCard>

      {error && (
        <Alert severity="error" onClose={() => setError('')} sx={{ mb: 2 }}>
          <AlertTitle sx={{ fontWeight: 700 }}>
            {data ? 'Could not update campaigns: showing the data loaded earlier' : 'Could not load campaigns'}
          </AlertTitle>
          {error}
        </Alert>
      )}

      {!loading && syncPending > 0 && (
        <Alert severity="info" sx={{ mb: 2 }}>
          <AlertTitle sx={{ fontWeight: 700 }}>Loading data from eBay</AlertTitle>
          <Typography variant="body2" sx={{ mb: 1 }}>
            {data.sync.total - syncPending} of {data.sync.total} campaign-type days saved. Each day is fetched once and then
            read from the database; the page updates by itself.
          </Typography>
          <LinearProgress
            variant="determinate"
            value={data.sync.total ? ((data.sync.total - syncPending) / data.sync.total) * 100 : 0}
            sx={{ height: 6, borderRadius: 3 }}
          />
        </Alert>
      )}

      {!loading && single?.campaignListError && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          <AlertTitle sx={{ fontWeight: 700 }}>Campaign list could not be refreshed from eBay</AlertTitle>
          Showing the list saved {single.campaignsFetchedAt ? new Date(single.campaignsFetchedAt).toLocaleString() : 'earlier'}: new
          or changed campaigns may be missing. {single.campaignListError}
        </Alert>
      )}

      {!loading && data?.reportErrors?.length > 0 && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          <AlertTitle sx={{ fontWeight: 700 }}>Some performance data is missing</AlertTitle>
          {data.reportErrors.map((e) => <Typography key={e} variant="body2">{e}</Typography>)}
        </Alert>
      )}

      {!loading && data?.missingMetrics?.length > 0 && (
        <Alert severity="info" sx={{ mb: 2 }}>
          eBay's report does not provide: {data.missingMetrics.map((m) => METRIC_NAMES[m] || m).join(', ')} for some campaigns. Those values show n/a.
        </Alert>
      )}

      {isOverview ? (
        loading ? (
          <Paper variant="outlined" sx={{ p: 6, textAlign: 'center', borderRadius: 2 }}>
            <CircularProgress size={36} sx={{ color: BRAND_YELLOW_DARK }} />
            <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5 }}>Loading all sellers…</Typography>
          </Paper>
        ) : overviewData && (
          <AdCampaignsOverview
            data={overviewData}
            typeFilter={typeFilter}
            onOpenSeller={(id) => setSellerId(id)}
            onLoadAll={() => load(false, false, true)}
          />
        )
      ) : (
      <>
      {/* ── Filters ── */}
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} alignItems={{ sm: 'center' }} sx={{ mb: 1.5 }}>
        <FormControl size="small" sx={{ minWidth: 220 }}>
          <InputLabel>Campaign type</InputLabel>
          <Select value={typeFilter} label="Campaign type" onChange={(e) => { setTypeFilter(e.target.value); setPage(0); }}>
            {TYPE_OPTIONS.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
          </Select>
        </FormControl>
        <FormControl size="small" sx={{ minWidth: 150 }}>
          <InputLabel>Status</InputLabel>
          <Select value={statusFilter} label="Status" onChange={(e) => { setStatusFilter(e.target.value); setPage(0); }}>
            {STATUS_OPTIONS.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
          </Select>
        </FormControl>
        <TextField
          size="small"
          placeholder="Search campaign name or ID"
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(0); }}
          InputProps={{ startAdornment: <SearchIcon sx={{ fontSize: 18, mr: 0.5, color: 'text.secondary' }} /> }}
          sx={{ minWidth: 240 }}
        />
        {marketplaces.length > 1 && (
          <FormControl size="small" sx={{ minWidth: 160 }}>
            <InputLabel>Marketplace</InputLabel>
            <Select value={marketplaceFilter} label="Marketplace" onChange={(e) => { setMarketplaceFilter(e.target.value); setPage(0); }}>
              <MenuItem value="ALL">All marketplaces</MenuItem>
              {marketplaces.map((m) => <MenuItem key={m} value={m}>{marketplaceLabel(m)}</MenuItem>)}
            </Select>
          </FormControl>
        )}
        <Tooltip title="Campaigns with no listings and no impressions or sales in this date range. Campaigns whose listing count or performance data could not be loaded are always shown." arrow>
          <FormControlLabel
            control={<Checkbox size="small" checked={hideEmpty} onChange={(e) => { setHideEmpty(e.target.checked); setPage(0); }} />}
            label={<Typography variant="body2">Hide empty campaigns{emptyCount ? ` (${emptyCount})` : ''}</Typography>}
          />
        </Tooltip>
        {filtersActive && (
          <Button size="small" onClick={clearFilters}>
            Clear all
          </Button>
        )}
      </Stack>

      {/* ── Campaigns table ── */}
      {/* Wide table: scrolls sideways inside its own box (tableContainerSx sets overflow: hidden) */}
      <TableContainer component={Paper} sx={{ ...tableContainerSx, width: '100%', maxWidth: '100%', overflowX: 'auto' }}>
        <Table size="small" sx={{ minWidth: 2000 }}>
          <TableHead>
            <TableRow>
              {COLUMNS.map((col) => (
                <TableCell key={col.id} align={col.align || 'left'} sx={{ ...tableHeaderCellSx, minWidth: col.minWidth || 100, whiteSpace: 'nowrap' }}>
                  {col.sort || col.metric ? (
                    <TableSortLabel active={orderBy === col.id} direction={orderBy === col.id ? order : 'asc'} onClick={() => handleSort(col.id)}>
                      {col.label}
                    </TableSortLabel>
                  ) : col.label}
                </TableCell>
              ))}
            </TableRow>
          </TableHead>
          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={COLUMNS.length} align="center" sx={{ py: 7 }}>
                  <CircularProgress size={36} sx={{ color: BRAND_YELLOW_DARK }} />
                  <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5 }}>
                    Loading campaigns…
                  </Typography>
                </TableCell>
              </TableRow>
            ) : pagedRows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={COLUMNS.length} align="center" sx={{ py: 5, color: 'text.secondary' }}>
                  {single
                    ? (single.campaigns?.length ? 'No campaigns match these filters.' : 'This seller has no campaigns.')
                    : error ? 'Campaigns could not be loaded (see the error above).'
                    : sellerId ? 'No data loaded yet.' : 'Select a seller to load campaigns.'}
                </TableCell>
              </TableRow>
            ) : (
              pagedRows.map((r) => (
                <TableRow key={r.campaignId} sx={tableBodyRowSx}>
                  {COLUMNS.map((col) => (
                    <TableCell key={col.id} align={col.align || 'left'} sx={{ ...tableBodyCellSx, verticalAlign: 'top', whiteSpace: 'nowrap' }}>
                      {renderCell(col, r)}
                    </TableCell>
                  ))}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </TableContainer>
      <TablePagination
        component="div"
        count={rows.length}
        page={page}
        onPageChange={(_, n) => setPage(n)}
        rowsPerPage={rowsPerPage}
        onRowsPerPageChange={(e) => { setRowsPerPage(parseInt(e.target.value, 10)); setPage(0); }}
        rowsPerPageOptions={[10, 25, 50, 100]}
        labelRowsPerPage="Items per page"
      />
      </>
      )}
      <CampaignListingsDialog
        open={Boolean(openCampaign)}
        onClose={() => setOpenCampaign(null)}
        sellerId={sellerId}
        campaign={openCampaign}
        range={range}
      />
    </AdminPageShell>
  );
}
