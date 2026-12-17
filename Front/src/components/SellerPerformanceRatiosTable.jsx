import React from 'react';
import {
  Chip, Paper, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Tooltip,
} from '@mui/material';

const DAY_MS = 24 * 60 * 60 * 1000;
const ymdToUtc = (ymd) => Date.parse(`${ymd}T00:00:00Z`);

/** Inclusive number of calendar days. */
const countDays = (startMs, endMs) => Math.max(0, Math.round((endMs - startMs) / DAY_MS) + 1);

/** Days a row covers, limited to the selected range (a week can be cut by it). */
function daysInPeriod(period, groupBy, range) {
  if (groupBy === 'day') return 1;
  const rangeStart = ymdToUtc(range.startDate);
  const rangeEnd = ymdToUtc(range.endDate);
  let start = rangeStart;
  let end = rangeEnd;
  if (groupBy === 'week') {
    // ISO week "2026-W05": week 1 is the Monday-based week containing 4 January
    const [year, week] = period.split('-W').map(Number);
    const jan4 = Date.UTC(year, 0, 4);
    const mondayOffset = (new Date(jan4).getUTCDay() + 6) % 7;
    start = jan4 + ((week - 1) * 7 - mondayOffset) * DAY_MS;
    end = start + 6 * DAY_MS;
  } else if (groupBy === 'month') {
    const [year, month] = period.split('-').map(Number);
    start = Date.UTC(year, month - 1, 1);
    end = Date.UTC(year, month, 0);
  }
  return countDays(Math.max(start, rangeStart), Math.min(end, rangeEnd));
}

const divide = (a, b) => (b > 0 ? a / b : null);
const percent = (a, b) => (b > 0 ? (a / b) * 100 : null);

const SUM_FIELDS = [
  'totalOrders', 'totalSubtotal', 'totalSubtotalINR', 'totalDiscount', 'totalAdFees',
  'totalPromoAdFees', 'totalAmazonCosts', 'totalCreditCardFees', 'totalProfit',
];

const formatPercent = (v) => `${v.toFixed(2)}%`;
const formatUsd = (v) => `$${v.toFixed(2)}`;
const formatInr = (v) => `₹${v.toFixed(2)}`;

const COLUMNS = [
  {
    label: 'Ad Fees %',
    formula: '(Ad Fees + Offsite & Priority Ad Fees) ÷ Subtotal × 100',
    value: (r) => percent(r.totalAdFees + r.totalPromoAdFees, r.totalSubtotal),
    format: formatPercent,
    color: 'secondary.main',
  },
  {
    label: 'Discount Rate',
    formula: 'Discount ÷ Subtotal × 100',
    // eBay sends discounts as negative amounts
    value: (r) => percent(Math.abs(r.totalDiscount), r.totalSubtotal),
    format: formatPercent,
    color: 'secondary.main',
  },
  {
    label: 'ROI on COGS %',
    formula: 'Profit (INR) ÷ (A_total-inr + CC Fees) × 100',
    value: (r) => percent(r.totalProfit, r.totalAmazonCosts + r.totalCreditCardFees),
    format: formatPercent,
    color: 'success.main',
    signed: true,
  },
  {
    label: 'Gross Profit Margin %',
    formula: 'Profit (INR) ÷ Subtotal × 100, with Subtotal converted to INR at each order’s eBay exchange rate',
    value: (r) => percent(r.totalProfit, r.totalSubtotalINR),
    format: formatPercent,
    color: 'success.main',
    signed: true,
  },
  {
    label: 'Profit per Unit (INR)',
    formula: 'Profit (INR) ÷ Orders',
    value: (r) => divide(r.totalProfit, r.totalOrders),
    format: formatInr,
    color: 'success.main',
    signed: true,
  },
  {
    label: 'Avg Order Value',
    formula: 'Subtotal ÷ Orders',
    value: (r) => divide(r.totalSubtotal, r.totalOrders),
    format: formatUsd,
    color: 'info.main',
  },
  {
    label: 'Avg COG / Day (INR)',
    formula: '(A_total-inr + CC Fees) ÷ number of days in the period',
    value: (r) => divide(r.totalAmazonCosts + r.totalCreditCardFees, r.days),
    format: formatInr,
    color: 'warning.main',
  },
];

function MetricCells({ row, sx }) {
  return COLUMNS.map((col) => {
    const value = col.value(row);
    const color = col.signed && value != null ? (value >= 0 ? 'success.main' : 'error.main') : undefined;
    return (
      <TableCell key={col.label} align="right" sx={{ ...sx, color }}>
        {value == null ? '—' : col.format(value)}
      </TableCell>
    );
  });
}

/** Ratio view of the seller analytics rows. `range` is the range they were loaded for. */
export default function SellerPerformanceRatiosTable({ analytics, groupBy, range, getGroupLabel }) {
  const rows = analytics.map((row) => ({
    ...Object.fromEntries(SUM_FIELDS.map((f) => [f, Number(row[f]) || 0])),
    period: row.period,
    days: daysInPeriod(row.period, groupBy, range),
  }));

  // Ratios of the summed amounts, not averages of the rows' ratios
  const total = Object.fromEntries(SUM_FIELDS.map((f) => [f, rows.reduce((sum, r) => sum + r[f], 0)]));
  total.days = countDays(ymdToUtc(range.startDate), ymdToUtc(range.endDate));

  const headSx = { fontWeight: 'bold', color: 'white', whiteSpace: 'nowrap' };
  const totalSx = { fontWeight: 'bold', bgcolor: '#f5f5f5', borderTop: '2px solid #bdbdbd' };

  return (
    <TableContainer component={Paper} sx={{ maxHeight: 500, borderRadius: 2, border: 1, borderColor: 'divider' }}>
      <Table size="small" stickyHeader>
        <TableHead>
          <TableRow>
            <TableCell sx={{ ...headSx, bgcolor: 'primary.main' }}>
              {groupBy === 'day' ? 'Date' : groupBy === 'week' ? 'Week' : 'Month'}
            </TableCell>
            {COLUMNS.map((col) => (
              <TableCell key={col.label} align="right" sx={{ ...headSx, bgcolor: col.color }}>
                <Tooltip title={col.formula} arrow placement="top">
                  <span>{col.label}</span>
                </Tooltip>
              </TableCell>
            ))}
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.period} hover>
              <TableCell>
                <Chip label={getGroupLabel(row.period)} size="small" color="primary" variant="outlined" />
              </TableCell>
              <MetricCells row={row} />
            </TableRow>
          ))}
          <TableRow>
            <TableCell sx={{ ...totalSx, color: 'text.secondary' }}>OVERALL</TableCell>
            <MetricCells row={total} sx={totalSx} />
          </TableRow>
        </TableBody>
      </Table>
    </TableContainer>
  );
}
