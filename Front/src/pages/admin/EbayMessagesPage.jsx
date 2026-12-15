import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert, Box, Button, CircularProgress, IconButton, Link, MenuItem, Paper, Stack, Tab, Tabs, TextField, Typography,
} from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import api from '../../lib/api';
import { getTodayPtDateString } from '../../lib/pacificDate.js';

const CATEGORIES = [
  { key: 'all', label: 'All' },
  { key: 'action', label: 'Needs action' },
  { key: 'update', label: 'Updates' },
  { key: 'payout', label: 'Payouts' },
  { key: 'other', label: 'Other' },
];
const STATUSES = [
  { key: '', label: 'Any status' },
  { key: 'unread', label: 'Unread' },
  { key: 'open', label: 'Not done' },
  { key: 'done', label: 'Done' },
];
const POLL_MS = 2500;

const shiftDay = (day, by) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + by);
  return d.toISOString().slice(0, 10);
};
const initialFilters = () => {
  const today = getTodayPtDateString();
  return { sellerId: '', category: 'all', status: '', from: shiftDay(today, -29), to: today, search: '' };
};
// Days match the date filter, which uses Pacific (eBay US) days
const formatTime = (value, options) =>
  new Date(value).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', ...options });
const shortTime = (value) => formatTime(value, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const fullTime = (value) => `${formatTime(value, { dateStyle: 'medium', timeStyle: 'short' })} PT`;
const errorText = (e, fallback) => e?.response?.data?.error || fallback;

function MessageRow({ message, selected, onOpen }) {
  return (
    <Box
      component="button"
      type="button"
      onClick={() => onOpen(message)}
      aria-current={selected ? 'true' : undefined}
      sx={{
        display: 'grid', gridTemplateColumns: '10px minmax(0, 1fr) auto', columnGap: 1.25, width: '100%',
        px: 2, py: 1.25, border: 0, borderBottom: 1, borderColor: 'divider', textAlign: 'left', font: 'inherit',
        color: 'text.primary', cursor: 'pointer', bgcolor: selected ? 'action.selected' : 'transparent',
        '&:hover': { bgcolor: selected ? 'action.selected' : 'action.hover' },
        '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: -2 },
      }}
    >
      <Box
        role={message.unread ? 'img' : undefined}
        aria-label={message.unread ? 'Unread' : undefined}
        sx={{ width: 8, height: 8, mt: 0.75, borderRadius: '50%', bgcolor: message.unread ? 'primary.main' : 'transparent' }}
      />
      <Box sx={{ minWidth: 0 }}>
        <Typography sx={{ fontSize: 14, fontWeight: message.unread ? 700 : 400, overflowWrap: 'anywhere' }}>
          {message.title || 'No subject'}
        </Typography>
        <Typography sx={{ fontSize: 12.5, color: 'text.secondary' }}>{message.seller}</Typography>
      </Box>
      <Stack alignItems="flex-end" spacing={0.5}>
        <Typography sx={{ fontSize: 12, color: 'text.secondary', whiteSpace: 'nowrap' }}>{shortTime(message.receivedAt)}</Typography>
        {message.doneAt && (
          <Stack direction="row" spacing={0.5} alignItems="center" sx={{ color: 'success.dark', fontSize: 12 }}>
            <CheckCircleIcon sx={{ fontSize: 14 }} /><span>Done</span>
          </Stack>
        )}
      </Stack>
    </Box>
  );
}

// No scripts and no access to this app; links open in a new tab
const frameHtml = (body) =>
  `<base target="_blank"><meta name="referrer" content="no-referrer"><style>body{margin:16px;font-family:Arial,sans-serif;overflow-wrap:anywhere}img{max-width:100%}</style>${body}`;

function MessageDetail({ message, onChange, onBack }) {
  const [body, setBody] = useState({ loading: true, error: '', parts: [] });
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    setBody({ loading: true, error: '', parts: [] });
    api.get(`/ebay-messages/${message.id}/body`, { signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted) setBody({ loading: false, error: '', parts: data.messages });
      })
      .catch((e) => {
        if (controller.signal.aborted) return;
        setBody({ loading: false, error: errorText(e, 'Could not load this message from eBay.'), parts: [] });
      });
    return () => controller.abort();
  }, [message.id, attempt]);

  const toggleDone = async () => {
    setSaving(true);
    setSaveError('');
    try {
      const { data } = await api.patch(`/ebay-messages/${message.id}`, { done: !message.doneAt });
      onChange(data.message);
    } catch (e) {
      setSaveError(errorText(e, 'Could not save. Try again.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Stack sx={{ height: '100%', minHeight: 0 }}>
      <Box sx={{ p: 2, borderBottom: 1, borderColor: 'divider' }}>
        <Stack direction="row" spacing={1} alignItems="flex-start">
          <IconButton onClick={onBack} aria-label="Back to messages" size="small" sx={{ display: { md: 'none' } }}><ArrowBackIcon /></IconButton>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography component="h2" sx={{ fontSize: 18, fontWeight: 700, overflowWrap: 'anywhere' }}>{message.title || 'No subject'}</Typography>
            <Typography sx={{ fontSize: 13, color: 'text.secondary' }}>
              To {message.seller}, {fullTime(message.receivedAt)}
            </Typography>
            {message.itemId && (
              <Link href={`https://www.ebay.com/itm/${message.itemId}`} target="_blank" rel="noopener noreferrer" sx={{ fontSize: 13 }}>
                Listing {message.itemId}
              </Link>
            )}
          </Box>
          <Button variant={message.doneAt ? 'outlined' : 'contained'} size="small" onClick={toggleDone} disabled={saving} sx={{ flexShrink: 0 }}>
            {message.doneAt ? 'Mark not done' : 'Mark done'}
          </Button>
        </Stack>
        {message.doneAt && (
          <Typography sx={{ mt: 1, fontSize: 13, color: 'success.dark' }}>
            Done by {message.doneBy || 'a removed user'}, {fullTime(message.doneAt)}
          </Typography>
        )}
        {saveError && <Alert severity="error" sx={{ mt: 1 }}>{saveError}</Alert>}
      </Box>
      <Box sx={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        {body.loading && <Stack alignItems="center" sx={{ py: 8 }}><CircularProgress size={28} /></Stack>}
        {body.error && (
          <Alert severity="error" sx={{ m: 2 }} action={<Button color="inherit" size="small" onClick={() => setAttempt((n) => n + 1)}>Try again</Button>}>
            {body.error}
          </Alert>
        )}
        {!body.loading && !body.error && !body.parts.length && <Alert severity="info" sx={{ m: 2 }}>eBay sent this message without any text.</Alert>}
        {body.parts.map((part) => (
          <Box
            key={part.id}
            component="iframe"
            title={message.title || 'eBay message'}
            sandbox="allow-popups allow-popups-to-escape-sandbox"
            referrerPolicy="no-referrer"
            srcDoc={frameHtml(part.body)}
            sx={{ flex: 1, width: '100%', minHeight: 400, border: 0, bgcolor: '#fff' }}
          />
        ))}
      </Box>
    </Stack>
  );
}

function SyncStatus({ run, error }) {
  if (error) return <Alert severity="error">{error}</Alert>;
  if (!run) return null;
  const what = run.range ? `messages from ${run.range.from} to ${run.range.to}` : 'new messages';
  if (!run.finishedAt) {
    return <Alert severity="info" icon={<CircularProgress size={18} />}>Pulling {what}: {run.completed} of {run.total} sellers checked.</Alert>;
  }
  const failed = run.failures.length;
  return (
    <Alert severity={failed ? 'warning' : 'success'}>
      Added {run.added} {run.added === 1 ? 'message' : 'messages'} at {shortTime(run.finishedAt)} PT.
      {failed > 0 && ` ${failed} ${failed === 1 ? 'seller' : 'sellers'} could not be checked:`}
      {run.failures.map((f) => <Box key={f.sellerId} sx={{ fontSize: 13 }}>{f.seller}: {f.error}</Box>)}
    </Alert>
  );
}

export default function EbayMessagesPage() {
  const [filters, setFilters] = useState(initialFilters);
  const [searchText, setSearchText] = useState('');
  const [sellers, setSellers] = useState([]);
  const [list, setList] = useState({ messages: [], counts: null, total: 0, hasMore: false, page: 1 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(null);
  const [run, setRun] = useState(null);
  const [syncError, setSyncError] = useState('');
  const request = useRef(0);

  const set = (patch) => setFilters((f) => ({ ...f, ...patch }));
  const reversed = Boolean(filters.from && filters.to && filters.from > filters.to);
  const running = Boolean(run && !run.finishedAt);

  useEffect(() => {
    api.get('/sellers/all').then(({ data }) => setSellers(data || [])).catch(() => setSellers([]));
    api.get('/ebay-messages/sync')
      // An old finished run is not news; a running one is worth following
      .then(({ data }) => { if (data.run && !data.run.finishedAt) setRun(data.run); })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => setFilters((f) => (f.search === searchText ? f : { ...f, search: searchText })), 350);
    return () => clearTimeout(timer);
  }, [searchText]);

  const load = useCallback(async (page = 1) => {
    const id = ++request.current;
    setLoading(true);
    setError('');
    try {
      const params = Object.fromEntries(Object.entries({ ...filters, page }).filter(([, v]) => v !== ''));
      const { data } = await api.get('/ebay-messages', { params });
      if (id !== request.current) return;
      setList((prev) => {
        if (page === 1) return data;
        // New arrivals can shift pages, so skip rows already shown
        const shown = new Set(prev.messages.map((m) => m.id));
        return { ...data, messages: [...prev.messages, ...data.messages.filter((m) => !shown.has(m.id))] };
      });
    } catch (e) {
      if (id === request.current) setError(errorText(e, 'Could not load messages. Reload the page to try again.'));
    } finally {
      if (id === request.current) setLoading(false);
    }
  }, [filters]);

  useEffect(() => { if (!reversed) load(1); }, [load, reversed]);

  // Follow a running pull, then show what it brought in
  useEffect(() => {
    if (!running) return undefined;
    const timer = setTimeout(async () => {
      try {
        const { data } = await api.get('/ebay-messages/sync');
        setRun(data.run);
        if (!data.run || data.run.finishedAt) load(1);
      } catch {
        setRun((r) => r && { ...r }); // try again on the next tick
      }
    }, POLL_MS);
    return () => clearTimeout(timer);
  }, [run, running, load]);

  const pull = async (range) => {
    setSyncError('');
    try {
      const { data } = await api.post('/ebay-messages/sync', { sellerId: filters.sellerId || undefined, ...range });
      setRun(data.run);
    } catch (e) {
      setSyncError(errorText(e, 'Could not start the pull. Try again.'));
    }
  };

  const updateRow = useCallback((row) => {
    setList((l) => ({ ...l, messages: l.messages.map((m) => (m.id === row.id ? row : m)) }));
    setSelected((s) => (s?.id === row.id ? row : s));
  }, []);

  const open = (message) => {
    setSelected(message);
    if (message.unread) {
      api.patch(`/ebay-messages/${message.id}`, { read: true }).then(({ data }) => updateRow(data.message)).catch(() => {});
    }
  };

  const dateField = (label, key, extra) => (
    <TextField
      type="date" size="small" label={label} value={filters[key]} onChange={(e) => set({ [key]: e.target.value })}
      InputLabelProps={{ shrink: true }} inputProps={{ max: getTodayPtDateString() }} sx={{ width: 155 }} {...extra}
    />
  );

  return (
    <Box sx={{ p: { xs: 1.5, md: 3 } }}>
      <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" alignItems={{ sm: 'center' }} spacing={1.5} sx={{ mb: 2 }}>
        <Box>
          <Typography component="h1" sx={{ fontSize: 26, fontWeight: 700 }}>eBay Messages</Typography>
          <Typography sx={{ fontSize: 14, color: 'text.secondary' }}>
            Messages eBay sent to your stores. New ones arrive every 10 minutes.
          </Typography>
        </Box>
        <Button variant="contained" onClick={() => pull()} disabled={running}>Check new</Button>
      </Stack>

      <Paper variant="outlined" sx={{ p: 2, mb: 2 }}>
        <Stack direction="row" useFlexGap flexWrap="wrap" spacing={1.5} alignItems="flex-start">
          <TextField select size="small" label="Seller" value={filters.sellerId} onChange={(e) => set({ sellerId: e.target.value })} sx={{ width: 190 }} InputLabelProps={{ shrink: true }} SelectProps={{ displayEmpty: true }}>
            <MenuItem value="">All sellers</MenuItem>
            {sellers.map((s) => <MenuItem key={s._id} value={s._id}>{s.user?.username || s._id}</MenuItem>)}
          </TextField>
          <TextField select size="small" label="Status" value={filters.status} onChange={(e) => set({ status: e.target.value })} sx={{ width: 140 }} InputLabelProps={{ shrink: true }} SelectProps={{ displayEmpty: true }}>
            {STATUSES.map((s) => <MenuItem key={s.key} value={s.key}>{s.label}</MenuItem>)}
          </TextField>
          <TextField size="small" label="Search title or listing ID" value={searchText} onChange={(e) => setSearchText(e.target.value)} sx={{ width: 230 }} />
          {dateField('From', 'from')}
          {dateField('To', 'to', { error: reversed, helperText: reversed ? 'Must be after From' : undefined })}
          <Button
            variant="outlined"
            onClick={() => pull({ from: filters.from, to: filters.to })}
            disabled={running || reversed || !filters.from || !filters.to}
            sx={{ height: 40 }}
          >
            Pull these dates from eBay
          </Button>
        </Stack>
      </Paper>

      <Box sx={{ mb: 2, '&:empty': { display: 'none' } }}><SyncStatus run={run} error={syncError} /></Box>

      <Paper
        variant="outlined"
        sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(340px, 2fr) minmax(0, 3fr)' }, height: { xs: 'auto', md: 'calc(100vh - 290px)' }, minHeight: { md: 520 }, overflow: 'hidden' }}
      >
        <Box sx={{ display: { xs: selected ? 'none' : 'flex', md: 'flex' }, flexDirection: 'column', minHeight: 0, borderRight: { md: 1 }, borderColor: { md: 'divider' } }}>
          <Tabs value={filters.category} onChange={(_, category) => set({ category })} variant="scrollable" scrollButtons="auto" sx={{ borderBottom: 1, borderColor: 'divider', minHeight: 44, flexShrink: 0 }}>
            {CATEGORIES.map((c) => (
              <Tab key={c.key} value={c.key} label={list.counts ? `${c.label} (${list.counts[c.key]})` : c.label} sx={{ textTransform: 'none', minHeight: 44, minWidth: 0, px: 1.5 }} />
            ))}
          </Tabs>
          <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
            {error && <Alert severity="error" sx={{ m: 2 }}>{error}</Alert>}
            {!loading && !error && !list.messages.length && (
              <Typography sx={{ p: 3, color: 'text.secondary', fontSize: 14 }}>
                No stored messages match these filters. To get older ones, choose the dates and select “Pull these dates from eBay”.
              </Typography>
            )}
            {list.messages.map((m) => <MessageRow key={m.id} message={m} selected={selected?.id === m.id} onOpen={open} />)}
            {loading && <Stack alignItems="center" sx={{ py: 3 }}><CircularProgress size={24} /></Stack>}
            {!loading && list.hasMore && (
              <Button fullWidth onClick={() => load(list.page + 1)} sx={{ py: 1.5 }}>
                Show more ({list.messages.length} of {list.total})
              </Button>
            )}
          </Box>
        </Box>
        <Box sx={{ display: { xs: selected ? 'block' : 'none', md: 'block' }, minHeight: 0, minWidth: 0 }}>
          {selected ? (
            <MessageDetail key={selected.id} message={selected} onChange={updateRow} onBack={() => setSelected(null)} />
          ) : (
            <Stack alignItems="center" justifyContent="center" sx={{ height: '100%', color: 'text.secondary' }}>Select a message to read it.</Stack>
          )}
        </Box>
      </Paper>
    </Box>
  );
}
