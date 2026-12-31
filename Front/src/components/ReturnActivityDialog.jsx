import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Link,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import api from '../lib/api';

// "Who did what" on eBay returns: who approved, who gave the label, who refunded.
// Reads GET /ebay/return-activity-summary with the Return API page's seller/date filters.

const SECTIONS = [
  {
    key: 'decision',
    title: 'Approval',
    rows: [
      ['us', 'Approved by us'],
      ['ebay', 'Auto-approved by eBay'],
      ['declined', 'Declined by us'],
      ['buyer_closed', 'Buyer closed before a decision'],
      ['waiting', 'Waiting for a decision'],
      ['other', 'Other'],
    ],
  },
  {
    key: 'label',
    title: 'Return label',
    rows: [
      ['us', 'Provided by us (seller account)'],
      ['ebay', 'Issued by eBay'],
      ['buyer', "Buyer's own label"],
      ['unknown', 'Shipped, label source unknown'],
      ['waiting', 'Waiting for a label'],
      ['not_reached', 'Never reached the label step'],
    ],
  },
  {
    key: 'refund',
    title: 'Refund',
    rows: [
      ['us', 'Refunded by us'],
      ['ebay', 'Refunded by eBay'],
      ['none', 'No refund yet'],
    ],
  },
];

// By-seller columns: header, bucket field, bucket key.
const SELLER_COLUMNS = [
  ['Approved by us', 'decision', 'us'],
  ['eBay auto-approved', 'decision', 'ebay'],
  ['Label by us', 'label', 'us'],
  ['Label by eBay', 'label', 'ebay'],
  ['Refund by us', 'refund', 'us'],
  ['Refund by eBay', 'refund', 'ebay'],
];

const fmtOpened = (value) => (value ? new Date(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '-');

const HISTORY_BATCH = 150;
const MAX_HISTORY_ROUNDS = 10;

const pct = (n, total) => (total ? `${Math.round((n / total) * 100)}%` : '-');

// A count that opens the list of returns behind it; zero stays plain text.
function Count({ value, onClick, bold = false }) {
  const n = value || 0;
  if (!n || !onClick) return <>{n}</>;
  return (
    <Link component="button" type="button" underline="hover" onClick={onClick} sx={{ fontWeight: bold ? 600 : 'inherit', fontSize: 'inherit', verticalAlign: 'baseline' }}>
      {n}
    </Link>
  );
}

function CountTable({ title, rows, counts, total, onPick }) {
  return (
    <Box sx={{ flex: 1, minWidth: 240 }}>
      <Typography variant="subtitle2" sx={{ mb: 0.5 }}>{title}</Typography>
      <Table size="small">
        <TableBody>
          {rows
            .filter(([key]) => counts?.[key] || key === 'us' || key === 'ebay')
            .map(([key, label]) => (
              <TableRow key={key}>
                <TableCell sx={{ pl: 0 }}>{label}</TableCell>
                <TableCell align="right" sx={{ fontWeight: 600 }}>
                  <Count value={counts?.[key]} bold onClick={() => onPick(key, label)} />
                </TableCell>
                <TableCell align="right" sx={{ color: 'text.secondary', pr: 0 }}>{pct(counts?.[key] || 0, total)}</TableCell>
              </TableRow>
            ))}
        </TableBody>
      </Table>
    </Box>
  );
}

export default function ReturnActivityDialog({ open, onClose, filters, sellerLabel }) {
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [updating, setUpdating] = useState(false);
  const [updateNote, setUpdateNote] = useState('');
  // The returns behind a clicked number: { title, rows }.
  const [drill, setDrill] = useState(null);

  // Only the latest request may fill the dialog: a slow one for the seller picked before must not.
  const latestLoad = useRef(0);
  const load = useCallback(async () => {
    latestLoad.current += 1;
    const id = latestLoad.current;
    const { data } = await api.get('/ebay/return-activity-summary', { params: filters, timeout: 60000 });
    if (id === latestLoad.current) setSummary(data);
    return data;
  }, [filters]);

  useEffect(() => {
    if (!open) return undefined;
    let current = true;
    // The last summary may be for another seller or date range.
    setSummary(null);
    setLoading(true);
    setError('');
    setUpdateNote('');
    load()
      .catch((e) => current && setError(e.response?.data?.error || e.message || 'Could not load the summary'))
      .finally(() => current && setLoading(false));
    return () => { current = false; };
  }, [open, load]);

  // Reloads the full eBay record of returns with missing or out-of-date history, in batches,
  // until all are current or a round makes no progress.
  // Lookups that fail, or return no history, are skipped for a few hours by the server, so each
  // round moves on to other returns. Stops when nothing is left or a whole round fails.
  async function updateHistory() {
    setUpdating(true);
    setError('');
    let failed = 0;
    let empty = 0;
    try {
      // Same window the summary used, so the button fills exactly what the counts cover.
      const scope = {
        ...(filters?.sellerId ? { sellerId: filters.sellerId } : {}),
        startDate: summary?.range?.startDate,
        endDate: summary?.range?.endDate,
      };
      for (let round = 0; round < MAX_HISTORY_ROUNDS; round++) {
        const { data } = await api.post(
          '/ebay/enrich-return-details',
          { ...scope, stale: true, limit: HISTORY_BATCH },
          { timeout: 180000 }
        );
        failed += data.failed || 0;
        empty += data.empty || 0;
        const fresh = await load();
        const { current, total } = fresh.coverage || {};
        setUpdateNote(`History up to date for ${current} of ${total}…`);
        if (!data.checked || !data.updated || current >= total) break;
      }
      const cov = (await load()).coverage || {};
      const notes = [];
      if (failed) notes.push(`eBay did not answer for ${failed} return(s); they'll be retried in a few hours.`);
      if (empty) notes.push(`${empty} return(s) came back from eBay with no history.`);
      setUpdateNote(
        `${cov.current >= cov.total ? 'History is up to date for every return here.' : `History up to date for ${cov.current} of ${cov.total}.`}${notes.length ? ` ${notes.join(' ')}` : ''}`
      );
    } catch (e) {
      setError(e.response?.data?.error || e.message || 'Updating history failed');
    } finally {
      setUpdating(false);
    }
  }

  const openDrill = (title, keep) => setDrill({ title, rows: (summary?.rows || []).filter(keep) });
  const copyDrill = () => {
    const lines = [['Return ID', 'Order ID', 'Store', 'Status', 'Opened'].join('\t')]
      .concat((drill?.rows || []).map((r) => [r.returnId, r.orderId, r.sellerName, r.status, fmtOpened(r.creationDate)].join('\t')));
    navigator.clipboard?.writeText(lines.join('\n'));
  };

  const coverage = summary?.coverage;
  const totals = summary?.totals;
  const missing = coverage ? coverage.total - coverage.current : 0;
  const range = summary?.range;
  let rangeText = '';
  if (range) {
    rangeText = `opened ${range.startDate} to ${range.endDate}`;
    if (range.defaulted) rangeText += ' (last 90 days; set the page Date filter for another range)';
    if (range.clamped) rangeText += ' (cut to the last 366 days of the chosen range)';
  }

  return (
    <Dialog open={open} onClose={() => !updating && onClose()} maxWidth="md" fullWidth>
      <DialogTitle>
        Who did what on returns
        <Typography variant="body2" color="text.secondary">
          {sellerLabel}{rangeText ? ` · ${rangeText}` : ''}
        </Typography>
      </DialogTitle>
      <DialogContent dividers>
        {loading && !summary ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}><CircularProgress /></Box>
        ) : (
          <Stack spacing={2}>
            {error && <Alert severity="error">{error}</Alert>}
            {coverage && (
              <Alert
                severity={missing ? 'warning' : 'success'}
                action={missing ? (
                  <Button color="inherit" size="small" onClick={updateHistory} disabled={updating}>
                    {updating ? <CircularProgress size={16} color="inherit" /> : `Update history (${missing})`}
                  </Button>
                ) : null}
              >
                Counts below use the {coverage.current} of {coverage.total} returns whose eBay history is up to date.
                {missing ? ' Update history to include the rest (reads each return from eBay).' : ''}
                {updateNote ? <Box component="span" sx={{ display: 'block', mt: 0.5 }}>{updateNote}</Box> : null}
              </Alert>
            )}

            {totals && totals.returns > 0 && (
              <>
                <Stack direction="row" spacing={3} sx={{ flexWrap: 'wrap', rowGap: 2 }}>
                  {SECTIONS.map((s) => (
                    <CountTable
                      key={s.key}
                      title={s.title}
                      rows={s.rows}
                      counts={totals[s.key]}
                      total={totals.returns}
                      onPick={(key, label) => openDrill(`${s.title}: ${label}`, (r) => r[s.key] === key)}
                    />
                  ))}
                </Stack>

                <Typography variant="body2" color="text.secondary">
                  eBay auto-approvals come from return rules on the seller account: they happen within seconds of the
                  buyer opening the return, not because we missed the deadline.
                  {totals.refund.us + totals.refund.ebay > 0 && (
                    <>
                      {' '}Refunds sent while the item was still in transit:{' '}
                      <Count value={totals.refundTiming.in_transit} onClick={() => openDrill('Refunded while in transit', (r) => r.refundTiming === 'in_transit')} />
                      ; after delivery:{' '}
                      <Count value={totals.refundTiming.after_delivery} onClick={() => openDrill('Refunded after delivery', (r) => r.refundTiming === 'after_delivery')} />.
                    </>
                  )}
                  {totals.escalated > 0 && (
                    <>
                      {' '}Escalated to an eBay case:{' '}
                      <Count value={totals.escalated} onClick={() => openDrill('Escalated to an eBay case', (r) => r.escalated)} />.
                    </>
                  )}
                </Typography>

                <Box>
                  <Typography variant="subtitle2" sx={{ mb: 0.5 }}>By seller</Typography>
                  <TableContainer sx={{ maxHeight: 320 }}>
                    <Table size="small" stickyHeader>
                      <TableHead>
                        <TableRow>
                          <TableCell>Seller</TableCell>
                          <TableCell align="right">Returns</TableCell>
                          {SELLER_COLUMNS.map(([header]) => (
                            <TableCell key={header} align="right">{header}</TableCell>
                          ))}
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {summary.sellers.map((s) => (
                          <TableRow key={s.sellerId}>
                            <TableCell>{s.sellerName || '-'}</TableCell>
                            <TableCell align="right">
                              <Count value={s.returns} onClick={() => openDrill(`${s.sellerName || 'Seller'}: all returns`, (r) => r.sellerId === s.sellerId)} />
                            </TableCell>
                            {SELLER_COLUMNS.map(([header, field, key]) => (
                              <TableCell key={header} align="right">
                                <Count
                                  value={s[field][key]}
                                  onClick={() => openDrill(`${s.sellerName || 'Seller'}: ${header}`, (r) => r.sellerId === s.sellerId && r[field] === key)}
                                />
                              </TableCell>
                            ))}
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </TableContainer>
                </Box>
              </>
            )}

            {totals && totals.returns === 0 && !error && (
              <Typography color="text.secondary">
                No returns with up-to-date history for these filters yet.
              </Typography>
            )}
          </Stack>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={updating}>Close</Button>
      </DialogActions>

      <Dialog open={Boolean(drill)} onClose={() => setDrill(null)} maxWidth="md" fullWidth>
        <DialogTitle>
          {drill?.title}
          <Typography variant="body2" color="text.secondary">
            {drill?.rows.length || 0} return(s) · {sellerLabel}{rangeText ? ` · ${rangeText}` : ''}
          </Typography>
        </DialogTitle>
        <DialogContent dividers sx={{ p: 0 }}>
          <TableContainer sx={{ maxHeight: 480 }}>
            <Table size="small" stickyHeader>
              <TableHead>
                <TableRow>
                  <TableCell>Return ID</TableCell>
                  <TableCell>Order ID</TableCell>
                  <TableCell>Store</TableCell>
                  <TableCell>Status</TableCell>
                  <TableCell>Opened</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {(drill?.rows || []).map((r) => (
                  <TableRow key={r.returnId}>
                    <TableCell sx={{ fontFamily: 'monospace' }}>{r.returnId}</TableCell>
                    <TableCell sx={{ fontFamily: 'monospace' }}>{r.orderId || '-'}</TableCell>
                    <TableCell>{r.sellerName || '-'}</TableCell>
                    <TableCell>{r.status || '-'}</TableCell>
                    <TableCell sx={{ whiteSpace: 'nowrap' }}>{fmtOpened(r.creationDate)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        </DialogContent>
        <DialogActions>
          <Button onClick={copyDrill} disabled={!drill?.rows.length}>Copy list</Button>
          <Button onClick={() => setDrill(null)}>Back</Button>
        </DialogActions>
      </Dialog>
    </Dialog>
  );
}
