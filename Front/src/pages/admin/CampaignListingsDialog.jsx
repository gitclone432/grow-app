import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Box,
  Typography,
  Dialog,
  DialogTitle,
  DialogContent,
  IconButton,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TableSortLabel,
  TablePagination,
  CircularProgress,
  Alert,
  Stack,
  Link,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import api from '../../lib/api';
import StatusChip from '../../components/StatusChip';
import { BRAND_YELLOW_DARK } from '../../constants/brandTheme';
import { tableHeaderCellSx, tableBodyRowSx, tableBodyCellSx } from '../../theme/tableStyles';
import { errorMessage } from '../../utils/errorMessage';

const fmtInt = (n) => (n == null ? '—' : Math.round(n).toLocaleString('en-US'));
const fmtPct = (n) => (n == null ? '—' : `${n.toFixed(2)}%`);
const fmtMoney = (n, cur) => {
  if (n == null) return '—';
  try {
    return n.toLocaleString('en-US', { style: 'currency', currency: cur || 'USD', minimumFractionDigits: 2 });
  } catch {
    return `${n.toFixed(2)} ${cur || ''}`;
  }
};

const POLL_MS = 15000;

// Stat columns (Priority / Offsite). `key` is also the server's sortBy.
const STAT_COLUMNS = [
  { key: 'impressions', label: 'Impressions', fmt: fmtInt },
  { key: 'clicks', label: 'Clicks', fmt: fmtInt },
  { key: 'ctr', label: 'Click-through rate', fmt: fmtPct },
  { key: 'qtySold', label: 'Quantity sold', fmt: fmtInt },
  { key: 'sales', label: 'Sales', money: true },
  { key: 'adFees', label: 'Ad fees', money: true },
];

// "ACTIVE" / "Active" / "PAUSED" -> "Active" / "Paused"
const statusLabel = (v) => (v ? v.charAt(0).toUpperCase() + v.slice(1).toLowerCase().replace(/_/g, ' ') : '—');

function ListingCell({ row }) {
  return (
    <Stack direction="row" spacing={1.5} alignItems="center" sx={{ minWidth: 320, maxWidth: 460 }}>
      <Box
        sx={{
          width: 44, height: 44, flexShrink: 0, borderRadius: 1, bgcolor: 'action.hover',
          backgroundImage: row.imageUrl ? `url("${row.imageUrl}")` : 'none',
          backgroundSize: 'cover', backgroundPosition: 'center',
        }}
      />
      <Box sx={{ minWidth: 0 }}>
        <Link
          href={`https://www.ebay.com/itm/${row.listingId}`}
          target="_blank"
          rel="noopener noreferrer"
          underline="hover"
          variant="body2"
          sx={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', fontWeight: 600, color: BRAND_YELLOW_DARK }}
        >
          {row.title || `Listing ${row.listingId}`}
        </Link>
        <Typography variant="caption" color="text.secondary">{row.listingId}</Typography>
      </Box>
    </Stack>
  );
}

/**
 * Listings of one campaign. General: the listings (getAds). Priority and
 * Offsite: per-listing stats for the selected date range.
 * campaign: a row of the campaigns table (campaignId, name, typeKey, marketplaceId, currency)
 */
export default function CampaignListingsDialog({ open, onClose, sellerId, campaign, range }) {
  const [rowsPerPage, setRowsPerPage] = useState(25);
  const [page, setPage] = useState(0);
  const [sortBy, setSortBy] = useState('clicks');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const seq = useRef(0);

  const load = useCallback(async () => {
    if (!open || !campaign || !sellerId) return;
    const mine = ++seq.current;
    setLoading(true);
    setError('');
    try {
      const params = {
        sellerId,
        marketplaceId: campaign.marketplaceId,
        limit: rowsPerPage,
        offset: page * rowsPerPage,
        // Always sent: the server decides the mode and ignores these for General
        from: range.from,
        to: range.to,
        sortBy,
      };
      const res = await api.get(`/ebay/ad-campaigns/${campaign.campaignId}/listings`, { params, timeout: 200000 });
      if (mine !== seq.current) return;
      if (res.data?.pending) { setPending(true); return; }
      setPending(false);
      setData(res.data);
    } catch (err) {
      if (mine !== seq.current) return;
      setPending(false);
      setError(errorMessage(err, 'Failed to load listings'));
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  }, [open, campaign, sellerId, rowsPerPage, page, sortBy, range?.from, range?.to]);

  // New campaign, date range or sort starts from page 1
  useEffect(() => { setPage(0); setData(null); setPending(false); }, [campaign?.campaignId, range?.from, range?.to, sortBy]);
  useEffect(() => { load(); }, [load]);
  // eBay still generating the report: ask again
  useEffect(() => {
    if (!pending || !open) return undefined;
    const t = setTimeout(load, POLL_MS);
    return () => clearTimeout(t);
  }, [pending, open, load]);

  // The server decides from the live campaign; the clicked row is only a guess
  // until the first answer
  const isGeneral = data?.mode ? data.mode === 'listings' : campaign?.typeKey === 'General';
  const rows = data?.listings || [];
  const total = data?.total ?? 0;
  const cur = campaign?.currency;

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="xl">
      <DialogTitle sx={{ pr: 6 }}>
        <Typography variant="h6" component="div" sx={{ fontWeight: 800 }}>
          Listings in this campaign{total ? <Typography component="span" variant="body2" color="text.secondary" sx={{ ml: 1.5 }}>
            Showing {page * rowsPerPage + 1}-{Math.min((page + 1) * rowsPerPage, total)} out of {fmtInt(total)}
          </Typography> : null}
        </Typography>
        <Typography variant="caption" color="text.secondary">
          {campaign?.name}{!isGeneral && range ? ` · ${range.from} to ${range.to}` : ''}
        </Typography>
        <IconButton onClick={onClose} sx={{ position: 'absolute', right: 8, top: 8 }}><CloseIcon /></IconButton>
      </DialogTitle>
      <DialogContent dividers>
        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
        {pending && (
          <Alert severity="info" icon={<CircularProgress size={18} />} sx={{ mb: 2 }}>
            eBay is still building this report. This page checks again by itself.
          </Alert>
        )}
        {data?.missingMetrics?.length > 0 && (
          <Alert severity="warning" sx={{ mb: 2 }}>eBay's report did not provide: {data.missingMetrics.join(', ')}.</Alert>
        )}
        <TableContainer sx={{ maxHeight: '65vh' }}>
          <Table size="small" stickyHeader>
            <TableHead>
              <TableRow>
                <TableCell sx={tableHeaderCellSx}>Listing</TableCell>
                <TableCell sx={tableHeaderCellSx}>{isGeneral ? 'Ad status' : 'Status'}</TableCell>
                <TableCell align="right" sx={tableHeaderCellSx}>Current price</TableCell>
                <TableCell align="right" sx={{ ...tableHeaderCellSx, whiteSpace: 'nowrap' }}>Available quantity</TableCell>
                {isGeneral ? (
                  <TableCell align="right" sx={tableHeaderCellSx}>Ad rate</TableCell>
                ) : STAT_COLUMNS.map((c) => (
                  <TableCell key={c.key} align="right" sx={{ ...tableHeaderCellSx, whiteSpace: 'nowrap' }}>
                    <TableSortLabel active={sortBy === c.key} direction="desc" onClick={() => setSortBy(c.key)}>{c.label}</TableSortLabel>
                  </TableCell>
                ))}
              </TableRow>
            </TableHead>
            <TableBody>
              {loading && !rows.length ? (
                <TableRow>
                  <TableCell colSpan={10} align="center" sx={{ py: 6 }}>
                    <CircularProgress size={32} sx={{ color: BRAND_YELLOW_DARK }} />
                    {!isGeneral && (
                      <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5 }}>
                        Asking eBay for the report, this can take up to a minute…
                      </Typography>
                    )}
                  </TableCell>
                </TableRow>
              ) : rows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={10} align="center" sx={{ py: 5, color: 'text.secondary' }}>
                    {pending || error ? '' : isGeneral ? 'No listings in this campaign.' : 'No listings with activity in this date range.'}
                  </TableCell>
                </TableRow>
              ) : rows.map((r) => (
                <TableRow key={r.listingId} sx={tableBodyRowSx}>
                  <TableCell sx={tableBodyCellSx}><ListingCell row={r} /></TableCell>
                  <TableCell sx={tableBodyCellSx}>
                    {/* General: the ad's own status (a paused ad can sit on an active listing) */}
                    <StatusChip
                      label={statusLabel(isGeneral ? r.status : r.listingStatus)}
                      tone={statusLabel(isGeneral ? r.status : r.listingStatus) === 'Active' ? 'success' : 'neutral'}
                    />
                    {isGeneral && r.listingStatus && (
                      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', whiteSpace: 'nowrap' }}>
                        Listing: {statusLabel(r.listingStatus)}
                      </Typography>
                    )}
                  </TableCell>
                  <TableCell align="right" sx={tableBodyCellSx}>{fmtMoney(r.price, r.priceCurrency)}</TableCell>
                  <TableCell align="right" sx={tableBodyCellSx}>{fmtInt(r.quantity)}</TableCell>
                  {isGeneral ? (
                    <TableCell align="right" sx={tableBodyCellSx}>{r.bidPercentage != null ? `${r.bidPercentage}%` : '—'}</TableCell>
                  ) : STAT_COLUMNS.map((c) => (
                    <TableCell key={c.key} align="right" sx={tableBodyCellSx}>
                      {c.money ? fmtMoney(r[c.key], cur) : c.fmt(r[c.key])}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
        <TablePagination
          component="div"
          count={total}
          page={page}
          onPageChange={(_, n) => setPage(n)}
          rowsPerPage={rowsPerPage}
          onRowsPerPageChange={(e) => { setRowsPerPage(parseInt(e.target.value, 10)); setPage(0); }}
          rowsPerPageOptions={[25, 50, 100]}
          labelRowsPerPage="Items per page"
        />
      </DialogContent>
    </Dialog>
  );
}
