import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    Alert, Box, Button, ButtonBase, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle,
    IconButton, InputAdornment, MenuItem, Paper, Snackbar, Stack, Table, TableBody, TableCell,
    TableContainer, TableHead, TablePagination, TableRow, TextField, ToggleButton, ToggleButtonGroup, Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import CheckIcon from '@mui/icons-material/Check';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import CloseIcon from '@mui/icons-material/Close';
import DeleteIcon from '@mui/icons-material/Delete';
import EditIcon from '@mui/icons-material/Edit';
import FileDownloadIcon from '@mui/icons-material/FileDownload';
import HistoryIcon from '@mui/icons-material/History';
import ListAltIcon from '@mui/icons-material/ListAlt';
import api from '../../lib/api';

// Navy and gold come from the app header, so the tab belongs to the product
const INK = '#1f1d36';
const GOLD = '#e8b417';
const MUTED = '#676579';
const LINE = '#e3e2ea';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const panelSx = { border: `1px solid ${LINE}`, borderRadius: 2 };
const numSx = { fontVariantNumeric: 'tabular-nums' };
const primarySx = { bgcolor: INK, color: '#fff', '&:hover': { bgcolor: '#33305a' } };

const inr = (v) => (Number(v) || 0).toLocaleString('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 });
const usd = (v) => (Number(v) || 0).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
const NO_TOTALS = { count: 0, inr: 0, usd: 0, usdInr: 0 };
const dayOf = (e) => String(e.date).slice(0, 10);
const today = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const formatDay = (day) => new Date(`${day}T00:00:00`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
const monthLabel = (ym) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
const defaultFilters = () => ({ month: today().slice(0, 7), nameId: '', currency: '', from: '', to: '' });
const countLabel = (n) => `${n} ${n === 1 ? 'expense' : 'expenses'}`;
const errorText = (err, fallback) => err.response?.data?.error || fallback;

function Stat({ label, value, note }) {
    return (
        <Box sx={{ p: 2.5, minWidth: 0 }}>
            <Typography variant="body2" sx={{ color: MUTED, fontWeight: 600 }}>{label}</Typography>
            <Typography sx={{ ...numSx, color: INK, fontSize: '1.6rem', fontWeight: 800, mt: 0.5 }}>{value}</Typography>
            <Typography variant="caption" sx={{ color: MUTED }}>{note}</Typography>
        </Box>
    );
}

const shiftMonth = (ym, step) => {
    const d = new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1 + step, 1));
    return d.toISOString().slice(0, 7);
};

const yearOptions = (ym) => {
    const now = new Date().getFullYear();
    const picked = Number(ym.slice(0, 4));
    const first = Math.min(picked, now - 5);
    const last = Math.max(picked, now + 1);
    return Array.from({ length: last - first + 1 }, (_, i) => String(first + i));
};

// Pick the month to view; its USD rate sits alongside
function MonthBar({ month, rate, onMonth, onEditRate }) {
    const base = month || today().slice(0, 7);
    return (
        <Paper elevation={0} sx={{ ...panelSx, p: 2 }}>
            <Stack direction={{ xs: 'column', md: 'row' }} alignItems={{ md: 'center' }} justifyContent="space-between" gap={2}>
                <Stack direction="row" alignItems="center" flexWrap="wrap" gap={1}>
                    <IconButton aria-label="Previous month" onClick={() => onMonth(shiftMonth(base, -1))}><ChevronLeftIcon /></IconButton>
                    <TextField select size="small" label="Month" value={month ? month.slice(5, 7) : ''} sx={{ width: 110 }}
                        onChange={(e) => onMonth(`${base.slice(0, 4)}-${e.target.value}`)}>
                        {MONTHS.map((label, i) => <MenuItem key={label} value={String(i + 1).padStart(2, '0')}>{label}</MenuItem>)}
                    </TextField>
                    <TextField select size="small" label="Year" value={month ? month.slice(0, 4) : ''} sx={{ width: 110 }}
                        onChange={(e) => onMonth(`${e.target.value}-${base.slice(5, 7)}`)}>
                        {yearOptions(base).map((y) => <MenuItem key={y} value={y}>{y}</MenuItem>)}
                    </TextField>
                    <IconButton aria-label="Next month" onClick={() => onMonth(shiftMonth(base, 1))}><ChevronRightIcon /></IconButton>
                    <Button onClick={() => onMonth('')} disabled={!month} sx={{ color: INK }}>Show all months</Button>
                </Stack>
                {month ? (
                    <Stack direction="row" alignItems="center" justifyContent="space-between" gap={2}
                        sx={{ bgcolor: rate ? '#fdf6dc' : '#f6f5fa', borderRadius: 1.5, px: 2, py: 1 }}>
                        <Box>
                            <Typography variant="caption" sx={{ color: MUTED }}>USD rate for {monthLabel(month)}</Typography>
                            <Typography sx={{ ...numSx, fontWeight: 800, color: INK }}>{rate ? `$1 = ₹${rate}` : 'Not set'}</Typography>
                        </Box>
                        <Button size="small" variant="contained" startIcon={<EditIcon />} onClick={() => onEditRate(month)} sx={primarySx}>
                            {rate ? 'Change rate' : 'Set rate'}
                        </Button>
                    </Stack>
                ) : (
                    <Typography variant="body2" sx={{ color: MUTED }}>Choose a month to see or set its USD rate.</Typography>
                )}
            </Stack>
        </Paper>
    );
}

function ExpenseDialog({ initial, names, rates, onClose, onSaved, onManageNames, onError, onStale }) {
    const [form, setForm] = useState(initial);
    const [newRate, setNewRate] = useState('');
    const [saving, setSaving] = useState(false);
    const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

    const ym = form.date.slice(0, 7);
    const savedRate = rates[ym];
    const rate = savedRate || Number(newRate);
    const isUsd = form.currency === 'USD';
    const valid = form.date && names.some((n) => n._id === form.nameId) && Number(form.amount) > 0 && (!isUsd || rate > 0);

    const save = async (event) => {
        event.preventDefault();
        if (!valid || saving) return;
        setSaving(true);
        try {
            const body = { ...form, ...(isUsd && !savedRate ? { newRate: rate } : {}) };
            if (form._id) await api.put(`/software-expenses/${form._id}`, body);
            else await api.post('/software-expenses', body);
            onSaved(form._id ? 'Changes saved' : 'Expense added', body);
        } catch (err) {
            onError(errorText(err, 'Could not save the expense'));
            if (err.response?.status === 409) onStale();
            setSaving(false);
        }
    };

    return (
        <Dialog open onClose={onClose} fullWidth maxWidth="xs">
            <form onSubmit={save}>
                <DialogTitle sx={{ fontWeight: 800, color: INK }}>{form._id ? 'Edit software expense' : 'Add software expense'}</DialogTitle>
                <DialogContent>
                    <Stack spacing={2} sx={{ pt: 1 }}>
                        <Box>
                            <TextField select fullWidth required label="Name of expense" value={names.some((n) => n._id === form.nameId) ? form.nameId : ''} onChange={set('nameId')}
                                helperText={names.length ? ' ' : 'The list is empty. Add a name first.'}>
                                {names.map((n) => <MenuItem key={n._id} value={n._id}>{n.name}</MenuItem>)}
                            </TextField>
                            <Button size="small" startIcon={<ListAltIcon />} onClick={onManageNames} sx={{ color: INK, mt: -1 }}>Manage names</Button>
                        </Box>
                        <TextField type="date" required label="Date" value={form.date} onChange={set('date')} InputLabelProps={{ shrink: true }} />
                        <Stack direction="row" spacing={1.5}>
                            <ToggleButtonGroup exclusive value={form.currency} aria-label="Currency"
                                onChange={(_, currency) => currency && setForm((f) => ({ ...f, currency }))}>
                                <ToggleButton value="INR" sx={{ px: 2, fontWeight: 700 }}>INR</ToggleButton>
                                <ToggleButton value="USD" sx={{ px: 2, fontWeight: 700 }}>USD</ToggleButton>
                            </ToggleButtonGroup>
                            <TextField fullWidth required type="number" label="Amount" value={form.amount} onChange={set('amount')}
                                inputProps={{ min: 0, step: '0.01' }}
                                InputProps={{ startAdornment: <InputAdornment position="start">{isUsd ? '$' : '₹'}</InputAdornment> }} />
                        </Stack>
                        {isUsd && ym && !savedRate && (
                            <TextField required type="number" label={`USD rate for ${monthLabel(ym)}`} value={newRate}
                                onChange={(e) => setNewRate(e.target.value)} inputProps={{ min: 0, step: '0.01' }}
                                InputProps={{ startAdornment: <InputAdornment position="start">$1 = ₹</InputAdornment> }}
                                helperText="No rate saved for this month yet. It will be saved with this expense." />
                        )}
                        {isUsd && rate > 0 && Number(form.amount) > 0 && (
                            <Box sx={{ ...numSx, bgcolor: '#fdf6dc', borderRadius: 1.5, p: 1.5 }}>
                                <Typography sx={{ fontWeight: 800, color: INK }}>{inr(Number(form.amount) * rate)}</Typography>
                                <Typography variant="caption" sx={{ color: MUTED }}>
                                    {usd(form.amount)} at ₹{rate} per dollar ({monthLabel(ym)})
                                </Typography>
                            </Box>
                        )}
                        <TextField label="Remark" value={form.remark} onChange={set('remark')} multiline minRows={2} />
                    </Stack>
                </DialogContent>
                <DialogActions sx={{ px: 3, pb: 2 }}>
                    <Button onClick={onClose} sx={{ color: MUTED }}>Cancel</Button>
                    <Button type="submit" variant="contained" disabled={!valid || saving} sx={primarySx}>
                        {form._id ? 'Save changes' : 'Add expense'}
                    </Button>
                </DialogActions>
            </form>
        </Dialog>
    );
}

function NamesDialog({ names, onClose, onChanged, onError }) {
    const [draft, setDraft] = useState('');
    const [editing, setEditing] = useState(null); // { _id, name }

    const run = async (request, message) => {
        try {
            await request();
            await onChanged(message);
            return true;
        } catch (err) {
            onError(errorText(err, 'Could not update the list'));
            return false;
        }
    };

    const add = async (e) => {
        e.preventDefault();
        if (draft.trim() && await run(() => api.post('/software-expenses/names', { name: draft }), 'Name added')) setDraft('');
    };

    const rename = async (e) => {
        e.preventDefault();
        if (await run(() => api.put(`/software-expenses/names/${editing._id}`, { name: editing.name }), 'Name changed')) setEditing(null);
    };

    const remove = (n) => {
        if (window.confirm(`Delete "${n.name}" from the list?`)) {
            run(() => api.delete(`/software-expenses/names/${n._id}`), 'Name deleted');
        }
    };

    return (
        <Dialog open onClose={onClose} fullWidth maxWidth="xs">
            <DialogTitle sx={{ fontWeight: 800, color: INK }}>Manage expense names</DialogTitle>
            <DialogContent>
                <Stack component="form" onSubmit={add} direction="row" spacing={1} sx={{ pt: 1, mb: 1 }}>
                    <TextField size="small" fullWidth label="New name" value={draft} onChange={(e) => setDraft(e.target.value)} />
                    <Button type="submit" variant="contained" disabled={!draft.trim()} sx={primarySx}>Add</Button>
                </Stack>
                {!names.length && <Typography variant="body2" sx={{ color: MUTED, py: 2 }}>No names yet. Add the first one above, such as a tool you pay for.</Typography>}
                {names.map((n) => (
                    <Box key={n._id} sx={{ borderBottom: `1px solid ${LINE}`, py: 0.5 }}>
                        {editing?._id === n._id ? (
                            <Stack component="form" onSubmit={rename} direction="row" spacing={0.5}>
                                <TextField size="small" fullWidth autoFocus value={editing.name} inputProps={{ 'aria-label': 'Name' }}
                                    onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
                                <IconButton type="submit" aria-label="Save name"><CheckIcon /></IconButton>
                                <IconButton aria-label="Cancel rename" onClick={() => setEditing(null)}><CloseIcon /></IconButton>
                            </Stack>
                        ) : (
                            <Stack direction="row" alignItems="center">
                                <Typography sx={{ flex: 1, wordBreak: 'break-word' }}>{n.name}</Typography>
                                <IconButton size="small" aria-label={`Rename ${n.name}`} onClick={() => setEditing(n)}><EditIcon fontSize="small" /></IconButton>
                                <IconButton size="small" aria-label={`Delete ${n.name}`} onClick={() => remove(n)}><DeleteIcon fontSize="small" /></IconButton>
                            </Stack>
                        )}
                    </Box>
                ))}
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2 }}><Button onClick={onClose} sx={{ color: INK }}>Done</Button></DialogActions>
        </Dialog>
    );
}

function RateDialog({ yearMonth, current, onClose, onSaved, onError }) {
    const [rate, setRate] = useState(current || '');

    const save = async (e) => {
        e.preventDefault();
        try {
            const { data } = await api.put(`/software-expenses/rates/${yearMonth}`, { rate });
            onSaved(data.updated ? `Rate saved and ${countLabel(data.updated)} re-converted` : 'Rate saved');
        } catch (err) {
            onError(errorText(err, 'Could not save the rate'));
        }
    };

    return (
        <Dialog open onClose={onClose} fullWidth maxWidth="xs">
            <form onSubmit={save}>
                <DialogTitle sx={{ fontWeight: 800, color: INK }}>USD rate for {monthLabel(yearMonth)}</DialogTitle>
                <DialogContent>
                    <TextField autoFocus fullWidth type="number" value={rate} onChange={(e) => setRate(e.target.value)}
                        inputProps={{ min: 0, step: '0.01', 'aria-label': 'Rupees per dollar' }} sx={{ mt: 1 }}
                        InputProps={{ startAdornment: <InputAdornment position="start">$1 = ₹</InputAdornment> }}
                        helperText="All USD expenses dated in this month use this rate." />
                </DialogContent>
                <DialogActions sx={{ px: 3, pb: 2 }}>
                    <Button onClick={onClose} sx={{ color: MUTED }}>Cancel</Button>
                    <Button type="submit" variant="contained" disabled={!(Number(rate) > 0)} sx={primarySx}>Save rate</Button>
                </DialogActions>
            </form>
        </Dialog>
    );
}

function HistoryDialog({ onClose }) {
    const [rows, setRows] = useState(null);
    const [error, setError] = useState('');

    useEffect(() => {
        api.get('/software-expenses/history')
            .then((res) => setRows(res.data.history))
            .catch((err) => setError(errorText(err, 'Could not load the history')));
    }, []);

    return (
        <Dialog open onClose={onClose} fullWidth maxWidth="sm">
            <DialogTitle sx={{ fontWeight: 800, color: INK }}>Change history</DialogTitle>
            <DialogContent>
                {error && <Alert severity="error">{error}</Alert>}
                {!rows && !error && <CircularProgress />}
                {rows && !rows.length && <Typography variant="body2" sx={{ color: MUTED }}>No changes recorded yet.</Typography>}
                {rows?.map((row) => (
                    <Box key={row._id} sx={{ borderBottom: `1px solid ${LINE}`, py: 1 }}>
                        <Typography variant="body2" sx={{ wordBreak: 'break-word' }}>{row.summary}</Typography>
                        <Typography variant="caption" sx={{ color: MUTED }}>
                            {row.userName || 'Unknown user'}, {new Date(row.createdAt).toLocaleString('en-IN')}
                        </Typography>
                    </Box>
                ))}
                {rows?.length === 100 && <Typography variant="caption" sx={{ color: MUTED }}>Showing the latest 100 changes.</Typography>}
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2 }}><Button onClick={onClose} sx={{ color: INK }}>Close</Button></DialogActions>
        </Dialog>
    );
}

export default function SoftwareExpensesTab() {
    const [data, setData] = useState(null);
    const [loadError, setLoadError] = useState('');
    const [filters, setFilters] = useState(defaultFilters);
    const [form, setForm] = useState(null);
    const [namesOpen, setNamesOpen] = useState(false);
    const [historyOpen, setHistoryOpen] = useState(false);
    const [rateMonth, setRateMonth] = useState('');
    const [page, setPage] = useState(0);
    const [perPage, setPerPage] = useState(25);
    const [exporting, setExporting] = useState(false);
    const [toast, setToast] = useState({ open: false, message: '', severity: 'success' });
    const latestRequest = useRef(0);

    const notify = (message, severity = 'success') => setToast({ open: true, message, severity });
    const onError = (message) => notify(message, 'error');

    // A From/To range overrides the month; clearing it returns to that month
    const hasRange = Boolean(filters.from || filters.to);
    const month = hasRange ? '' : filters.month;
    const rangeInvalid = Boolean(filters.from && filters.to && filters.from > filters.to);
    const viewYear = (month || filters.from || filters.to || today()).slice(0, 4);
    const query = useMemo(() => ({
        month, from: filters.from, to: filters.to, nameId: filters.nameId, currency: filters.currency,
    }), [month, filters.from, filters.to, filters.nameId, filters.currency]);

    const load = useCallback(async () => {
        const id = ++latestRequest.current;
        try {
            const res = await api.get('/software-expenses', { params: { ...query, year: viewYear, page, limit: perPage } });
            if (id !== latestRequest.current) return; // an older, slower response
            setData(res.data);
            setLoadError('');
        } catch (err) {
            if (id === latestRequest.current) setLoadError(errorText(err, 'Could not load software expenses'));
        }
    }, [query, viewYear, page, perPage]);

    useEffect(() => { load(); }, [load]);

    // load() changes identity with the filters; refresh must use the newest one
    const loadRef = useRef(load);
    loadRef.current = load;
    const refresh = async (message) => { await loadRef.current(); notify(message); };

    const names = data?.names || [];
    const expenses = data?.expenses || [];
    const byName = data?.byName || [];
    const totals = data?.totals || NO_TOTALS;
    const yearTotals = data?.yearTotals || NO_TOTALS;
    const allTotals = data?.allTotals || NO_TOTALS;
    const rates = useMemo(() => Object.fromEntries((data?.rates || []).map((r) => [r.yearMonth, r.rate])), [data]);

    const setFilter = (patch) => { setFilters((f) => ({ ...f, ...patch })); setPage(0); };
    const isFiltered = Object.entries(defaultFilters()).some(([key, value]) => filters[key] !== value);

    // A name deleted while selected must not leave the table filtered by it
    useEffect(() => {
        if (data && filters.nameId && !data.names.some((n) => n._id === filters.nameId)) setFilter({ nameId: '' });
    }, [data, filters.nameId]);

    const hasOtherFilters = Boolean(filters.nameId || filters.currency || hasRange);
    let totalLabel = month ? `${monthLabel(month)} total` : 'Total';
    if (hasOtherFilters) totalLabel = month ? `${monthLabel(month)} filtered total` : 'Filtered total';

    // If the saved entry would be hidden, move the view to it so it isn't added twice
    const afterSave = (message, saved) => {
        setForm(null);
        const hidden = (month && !saved.date.startsWith(month))
            || (filters.from && saved.date < filters.from) || (filters.to && saved.date > filters.to)
            || (filters.nameId && saved.nameId !== filters.nameId)
            || (filters.currency && saved.currency !== filters.currency);
        if (!hidden) { refresh(message); return; }
        const savedMonth = saved.date.slice(0, 7);
        setFilter({ ...defaultFilters(), month: savedMonth });
        notify(`${message}. Now showing ${monthLabel(savedMonth)}.`);
    };

    // A new entry lands in the month being viewed
    const openNew = () => setForm({ nameId: filters.nameId, date: !month || today().startsWith(month) ? today() : `${month}-01`, currency: 'INR', amount: '', remark: '' });
    const openEdit = (e) => setForm({ _id: e._id, nameId: e.nameId || '', date: dayOf(e), currency: e.currency, amount: e.amount, remark: e.remark || '' });

    const remove = async (e) => {
        if (!window.confirm(`Delete the ${e.name} expense of ${inr(e.amountInr)}?`)) return;
        try {
            await api.delete(`/software-expenses/${e._id}`);
            await refresh('Expense deleted');
        } catch (err) {
            onError(errorText(err, 'Could not delete the expense'));
        }
    };

    const exportCsv = async () => {
        const cell = (v) => {
            let s = String(v ?? '');
            if (/^[=+\-@]/.test(s)) s = `'${s}`; // stop spreadsheet formula injection
            return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
        };
        let all;
        setExporting(true);
        try {
            all = (await api.get('/software-expenses/export', { params: query })).data.expenses;
        } catch (err) {
            onError(errorText(err, 'Could not export'));
            return;
        } finally {
            setExporting(false);
        }
        const rows = [
            ['Date', 'Name', 'Currency', 'Amount', 'USD rate', 'Amount (INR)', 'Remark'],
            ...all.map((e) => [dayOf(e), e.name, e.currency, e.amount, e.rate ?? '', e.amountInr, e.remark]),
        ];
        const blob = new Blob([`﻿${rows.map((r) => r.map(cell).join(',')).join('\n')}`], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `software-expenses-${today()}.csv`;
        a.click();
        URL.revokeObjectURL(url);
    };

    if (!data) {
        if (!loadError) return <Box sx={{ display: 'flex', justifyContent: 'center', mt: 6 }}><CircularProgress /></Box>;
        return <Alert severity="error" action={<Button color="inherit" onClick={load}>Try again</Button>}>{loadError}</Alert>;
    }

    return (
        <Stack spacing={2.5}>
            {loadError && (
                <Alert severity="error" action={<Button color="inherit" onClick={load}>Try again</Button>}>
                    {loadError}. The figures below may be out of date.
                </Alert>
            )}
            <Stack direction={{ xs: 'column', md: 'row' }} justifyContent="space-between" alignItems={{ md: 'center' }} gap={1.5}>
                <Typography variant="h4" component="h1" sx={{ fontWeight: 800, color: INK }}>Software expenses</Typography>
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
                    <Button startIcon={<ListAltIcon />} onClick={() => setNamesOpen(true)} sx={{ color: INK }}>Manage names</Button>
                    <Button startIcon={<HistoryIcon />} onClick={() => setHistoryOpen(true)} sx={{ color: INK }}>History</Button>
                    <Button variant="outlined" startIcon={<FileDownloadIcon />} onClick={exportCsv} disabled={!totals.count || exporting} sx={{ color: INK, borderColor: LINE }}>Export CSV</Button>
                    <Button variant="contained" startIcon={<AddIcon />} onClick={openNew} sx={primarySx}>Add expense</Button>
                </Stack>
            </Stack>

            <MonthBar month={month} rate={rates[month]} onEditRate={setRateMonth}
                onMonth={(month) => setFilter({ month, from: '', to: '' })} />

            <Paper elevation={0} sx={{ ...panelSx, display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr', lg: 'repeat(4, 1fr)' } }}>
                <Stat label={totalLabel} value={inr(totals.inr)} note={countLabel(totals.count)} />
                <Stat label="Paid in USD" value={usd(totals.usd)} note={`${inr(totals.usdInr)} after conversion`} />
                <Stat label={`Year ${viewYear}`} value={inr(yearTotals.inr)} note={countLabel(yearTotals.count)} />
                <Stat label="All-time total" value={inr(allTotals.inr)} note={countLabel(allTotals.count)} />
            </Paper>

            <Paper elevation={0} sx={{ ...panelSx, p: 2 }}>
                <Box sx={{ display: 'grid', gap: 1.5, alignItems: 'center', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr', lg: '2fr 1fr 1fr 1fr auto' } }}>
                    <TextField select size="small" label="Expense name" value={names.some((n) => n._id === filters.nameId) ? filters.nameId : ''} onChange={(e) => setFilter({ nameId: e.target.value })}>
                        <MenuItem value="">All names</MenuItem>
                        {names.map((n) => <MenuItem key={n._id} value={n._id}>{n.name}</MenuItem>)}
                    </TextField>
                    <TextField select size="small" label="Recorded in" value={filters.currency} onChange={(e) => setFilter({ currency: e.target.value })}>
                        <MenuItem value="">INR and USD</MenuItem>
                        <MenuItem value="INR">INR</MenuItem>
                        <MenuItem value="USD">USD</MenuItem>
                    </TextField>
                    <TextField size="small" type="date" label="From" value={filters.from} InputLabelProps={{ shrink: true }}
                        onChange={(e) => setFilter({ from: e.target.value })} />
                    <TextField size="small" type="date" label="To" value={filters.to} InputLabelProps={{ shrink: true }}
                        error={rangeInvalid} helperText={rangeInvalid ? '"To" is before "From"' : undefined}
                        onChange={(e) => setFilter({ to: e.target.value })} />
                    <Button onClick={() => setFilter(defaultFilters())} disabled={!isFiltered} sx={{ color: INK }}>Clear filters</Button>
                </Box>
            </Paper>

            <Box sx={{ display: 'grid', gap: 2.5, alignItems: 'start', gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: '300px minmax(0, 1fr)' } }}>
                <Paper elevation={0} sx={{ ...panelSx, p: 2 }}>
                    <Typography sx={{ fontWeight: 800, color: INK, mb: 1 }}>Total by name</Typography>
                    {!byName.length && <Typography variant="body2" sx={{ color: MUTED }}>Nothing to total yet.</Typography>}
                    <Box sx={{ maxHeight: 420, overflowY: 'auto' }}>
                        {byName.map((row) => (
                            <ButtonBase key={row.nameId || row.name} aria-pressed={filters.nameId === row.nameId}
                                onClick={() => setFilter({ nameId: filters.nameId === row.nameId ? '' : row.nameId })}
                                sx={{ display: 'block', width: '100%', textAlign: 'left', py: 1, px: 0.5, '&.Mui-focusVisible, &:hover': { bgcolor: '#f6f5fa' } }}>
                                <Stack direction="row" justifyContent="space-between" gap={1}>
                                    <Typography variant="body2" noWrap title={row.name} sx={{ fontWeight: 600 }}>{row.name}</Typography>
                                    <Typography variant="body2" sx={{ ...numSx, fontWeight: 800, color: INK }}>{inr(row.total)}</Typography>
                                </Stack>
                                <Box sx={{ height: 6, bgcolor: '#eeedf3', borderRadius: 3, my: 0.5 }}>
                                    <Box sx={{ height: '100%', borderRadius: 3, bgcolor: GOLD, width: `${(row.total / byName[0].total) * 100}%` }} />
                                </Box>
                                <Typography variant="caption" sx={{ color: MUTED }}>{countLabel(row.count)}</Typography>
                            </ButtonBase>
                        ))}
                    </Box>
                </Paper>

                <Paper elevation={0} sx={panelSx}>
                    <TableContainer>
                        <Table size="small">
                            <TableHead>
                                <TableRow sx={{ '& th': { fontWeight: 700, color: MUTED, py: 1.5 } }}>
                                    <TableCell>Date</TableCell>
                                    <TableCell>Name</TableCell>
                                    <TableCell align="right">Recorded</TableCell>
                                    <TableCell align="right">Amount in INR</TableCell>
                                    <TableCell>Remark</TableCell>
                                    <TableCell align="right">Actions</TableCell>
                                </TableRow>
                            </TableHead>
                            <TableBody>
                                {!expenses.length && (
                                    <TableRow>
                                        <TableCell colSpan={6} align="center" sx={{ py: 5, color: MUTED }}>
                                            {allTotals.count ? (month && !hasOtherFilters ? `No expenses in ${monthLabel(month)}.` : 'No expenses match these filters.') : 'No software expenses yet. Select "Add expense" to record the first one.'}
                                        </TableCell>
                                    </TableRow>
                                )}
                                {expenses.map((e) => (
                                    <TableRow key={e._id} hover sx={numSx}>
                                        <TableCell sx={{ whiteSpace: 'nowrap' }}>{formatDay(dayOf(e))}</TableCell>
                                        <TableCell sx={{ fontWeight: 700, color: INK }}>{e.name}</TableCell>
                                        <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                                            {e.currency === 'USD' ? usd(e.amount) : inr(e.amount)}
                                            {e.currency === 'USD' && <Typography variant="caption" display="block" sx={{ color: MUTED }}>at ₹{e.rate}</Typography>}
                                        </TableCell>
                                        <TableCell align="right" sx={{ fontWeight: 800, whiteSpace: 'nowrap' }}>{inr(e.amountInr)}</TableCell>
                                        <TableCell sx={{ maxWidth: 240, wordBreak: 'break-word', color: MUTED }}>{e.remark}</TableCell>
                                        <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                                            <IconButton size="small" aria-label="Edit expense" onClick={() => openEdit(e)}><EditIcon fontSize="small" /></IconButton>
                                            <IconButton size="small" aria-label="Delete expense" onClick={() => remove(e)}><DeleteIcon fontSize="small" /></IconButton>
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    </TableContainer>
                    <TablePagination component="div" count={totals.count} page={data.page} rowsPerPage={perPage}
                        rowsPerPageOptions={[25, 50, 100]} onPageChange={(_, p) => setPage(p)}
                        onRowsPerPageChange={(e) => { setPerPage(Number(e.target.value)); setPage(0); }} />
                </Paper>
            </Box>

            {form && (
                <ExpenseDialog initial={form} names={names} rates={rates} onClose={() => setForm(null)} onError={onError}
                    onManageNames={() => setNamesOpen(true)} onStale={() => loadRef.current()}
                    onSaved={afterSave} />
            )}
            {namesOpen && <NamesDialog names={names} onClose={() => setNamesOpen(false)} onChanged={refresh} onError={onError} />}
            {historyOpen && <HistoryDialog onClose={() => setHistoryOpen(false)} />}
            {rateMonth && (
                <RateDialog yearMonth={rateMonth} current={rates[rateMonth]} onClose={() => setRateMonth('')} onError={onError}
                    onSaved={(message) => { setRateMonth(''); refresh(message); }} />
            )}

            <Snackbar open={toast.open} autoHideDuration={4000} onClose={() => setToast((t) => ({ ...t, open: false }))}>
                <Alert severity={toast.severity} variant="filled">{toast.message}</Alert>
            </Snackbar>
        </Stack>
    );
}
