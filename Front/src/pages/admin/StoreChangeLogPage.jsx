import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert, Autocomplete, Box, Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle,
  IconButton, LinearProgress, MenuItem, Paper, Snackbar, Stack, Table, TableBody, TableCell, TableContainer,
  TableHead, TablePagination, TableRow, TextField, Tooltip, Typography,
} from '@mui/material';
import { alpha } from '@mui/material/styles';
import EditIcon from '@mui/icons-material/EditOutlined';
import DeleteIcon from '@mui/icons-material/DeleteOutline';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import { AdapterDateFns } from '@mui/x-date-pickers/AdapterDateFns';
import AdminPageShell from '../../components/AdminPageShell.jsx';
import PageHeader from '../../components/PageHeader.jsx';
import ManageOptionsDialog from '../../components/storeChanges/ManageOptionsDialog.jsx';
import PeriodField from '../../components/storeChanges/PeriodField.jsx';
import StoreChangeFields from '../../components/storeChanges/StoreChangeFields.jsx';
import {
  emptyForm, formatPeriod, formFromRecord, payloadFromForm, periodProgress, toDay, validateForm,
} from '../../components/storeChanges/storeChangeForm.js';
import { BRAND_DARK, BRAND_YELLOW, BRAND_YELLOW_DARK } from '../../constants/brandTheme.js';
import api from '../../lib/api.js';
import { sellerDisplayName, sortSellersByName } from '../../lib/sellersSort.js';
import { tableBodyCellSx, tableHeaderCellSx, yellowFilledButtonSx } from '../../theme/tableStyles.js';
import { errorMessage } from '../../utils/errorMessage.js';

const EMPTY_FILTERS = { mode: 'single', startDate: null, endDate: null, store: null, changeType: '', userId: '' };

const headSx = {
  ...tableHeaderCellSx, textTransform: 'none', letterSpacing: 0, fontSize: '0.85rem', fontWeight: 600, py: 1.25, px: 1.5,
};
const cellSx = { ...tableBodyCellSx, verticalAlign: 'top' };
const saveButtonSx = { ...yellowFilledButtonSx, boxShadow: 'none', minHeight: 40, px: 2.5, fontWeight: 600 };
// Below the date toggle (28px + 10px gap), so every input shares the date input's line.
const besideDateSx = { '& > :not(:first-child)': { mt: { lg: '38px' } } };

function filterParams(filters) {
  const from = toDay(filters.startDate);
  const to = filters.mode === 'single' ? from : toDay(filters.endDate);
  const params = {
    from, to, sellerId: filters.store?.id, changeType: filters.changeType, userId: filters.userId,
  };
  return Object.fromEntries(Object.entries(params).filter(([, value]) => value));
}

/** The dates, plus how far along the change is while its period is still running. */
function PeriodCell({ record }) {
  const { days, day, running } = periodProgress(record.startDate, record.endDate);
  return (
    <>
      <Typography variant="body2" sx={{ fontWeight: 600, color: BRAND_DARK }}>
        {formatPeriod(record.startDate, record.endDate)}
      </Typography>
      {days > 1 && (
        <Typography variant="caption" color="text.secondary">
          {running ? `Running, day ${day} of ${days}` : `${days} days`}
        </Typography>
      )}
      {running && (
        <Box aria-hidden sx={{ mt: 0.5, width: 140, height: 4, borderRadius: 2, bgcolor: alpha(BRAND_DARK, 0.1) }}>
          <Box sx={{ width: `${(day / days) * 100}%`, height: 1, borderRadius: 2, bgcolor: BRAND_YELLOW_DARK }} />
        </Box>
      )}
    </>
  );
}

export default function StoreChangeLogPage() {
  const [stores, setStores] = useState([]);
  const [options, setOptions] = useState([]);
  const [people, setPeople] = useState([]);

  const [records, setRecords] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(50);
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [form, setForm] = useState(emptyForm);
  const [formErrors, setFormErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const [editing, setEditing] = useState(null); // { id, form, errors, error }
  const [deleting, setDeleting] = useState(null); // { record, error }
  const [managing, setManaging] = useState(false);
  const [toast, setToast] = useState('');

  const params = useMemo(() => filterParams(filters), [filters]);
  const isFiltered = Object.keys(params).length > 0;

  // Only the newest request may update the table; filters can change mid-flight.
  const requestId = useRef(0);
  const loadRecords = useCallback(async () => {
    const id = ++requestId.current;
    setLoading(true);
    try {
      const { data } = await api.get('/store-changes', { params: { ...params, page: page + 1, limit: rowsPerPage } });
      if (id !== requestId.current) return;
      setLoadError('');
      setRecords(data.records);
      setTotal(data.pagination.total);
      // Deleting the last row of the last page would otherwise leave an empty page.
      if (page > 0 && data.records.length === 0) setPage(data.pagination.totalPages - 1);
    } catch (err) {
      if (id === requestId.current) setLoadError(errorMessage(err, 'Could not load the change log'));
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [params, page, rowsPerPage]);

  useEffect(() => { loadRecords(); }, [loadRecords]);

  const loadPeople = useCallback(async () => {
    try {
      setPeople((await api.get('/store-changes/people')).data);
    } catch (err) {
      console.error('Could not load people:', err);
    }
  }, []);

  useEffect(() => {
    loadPeople();
    Promise.all([api.get('/sellers/all'), api.get('/store-changes/options')])
      .then(([sellersRes, optionsRes]) => {
        setStores(sortSellersByName(sellersRes.data).map((s) => ({ id: s._id, name: sellerDisplayName(s) })));
        setOptions(optionsRes.data);
      })
      .catch((err) => setFormError(errorMessage(err, 'Could not load stores and change options. Reload the page.')));
  }, [loadPeople]);

  const changeFilters = (patch) => {
    setFilters((prev) => ({ ...prev, ...patch }));
    setPage(0);
  };

  const changeForm = (patch) => {
    setForm((prev) => ({ ...prev, ...patch }));
    setFormErrors({});
  };

  const changeEditing = (patch) =>
    setEditing((prev) => ({ ...prev, errors: {}, form: { ...prev.form, ...patch } }));

  const saveNew = async (e) => {
    e.preventDefault();
    const errors = validateForm(form);
    setFormErrors(errors);
    if (Object.keys(errors).length) return;

    setSaving(true);
    setFormError('');
    try {
      await api.post('/store-changes', payloadFromForm(form));
      // Keep the period: people usually log several stores for the same dates.
      setForm((prev) => ({ ...prev, store: null, changeType: '', remarks: '' }));
      setToast('Change saved');
      loadPeople();
      if (page === 0) loadRecords();
      else setPage(0);
    } catch (err) {
      setFormError(errorMessage(err, 'Could not save the change'));
    } finally {
      setSaving(false);
    }
  };

  const saveEdit = async (e) => {
    e.preventDefault();
    const errors = validateForm(editing.form);
    if (Object.keys(errors).length) {
      setEditing((prev) => ({ ...prev, errors }));
      return;
    }
    setSaving(true);
    try {
      await api.put(`/store-changes/${editing.id}`, payloadFromForm(editing.form));
      setEditing(null);
      setToast('Change saved');
      loadRecords();
    } catch (err) {
      setEditing((prev) => prev && { ...prev, error: errorMessage(err, 'Could not save the change') });
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    setSaving(true);
    try {
      await api.delete(`/store-changes/${deleting.record._id}`);
      setDeleting(null);
      setToast('Change deleted');
      loadRecords();
      loadPeople();
    } catch (err) {
      setDeleting((prev) => prev && { ...prev, error: errorMessage(err, 'Could not delete the change') });
    } finally {
      setSaving(false);
    }
  };

  // Option edits must follow through to wherever the name is currently selected.
  const swapOption = (from, to) => (state) => (state.changeType === from ? { ...state, changeType: to } : state);

  const handleOptionAdded = (option) => {
    setOptions((prev) => [...prev, option]);
    if (editing) changeEditing({ changeType: option.name });
    else changeForm({ changeType: option.name });
  };

  const handleOptionRenamed = (previous, updated) => {
    const swap = swapOption(previous.name, updated.name);
    setOptions((prev) => prev.map((o) => (o._id === updated._id ? updated : o)));
    setForm(swap);
    setFilters(swap);
    setEditing((prev) => prev && { ...prev, form: swap(prev.form) });
    loadRecords();
  };

  const handleOptionDeleted = (option) => {
    const swap = swapOption(option.name, '');
    setOptions((prev) => prev.filter((o) => o._id !== option._id));
    setForm(swap);
    setFilters(swap);
  };

  const fieldProps = { stores, options, onManageOptions: () => setManaging(true) };

  return (
    <LocalizationProvider dateAdapter={AdapterDateFns}>
      <AdminPageShell>
        <PageHeader
          title="Store Change Log"
          subtitle="What was changed on each store, when, by whom, and how it turned out."
          actions={(
            <Button variant="outlined" color="inherit" onClick={() => setManaging(true)}>Manage change options</Button>
          )}
        />

        <Box
          component="form"
          noValidate
          onSubmit={saveNew}
          aria-label="Record a change"
          sx={{ p: { xs: 2, md: 2.5 }, mb: 4, borderRadius: 2, bgcolor: alpha(BRAND_YELLOW, 0.14) }}
        >
          <Typography component="h2" sx={{ fontWeight: 700, color: BRAND_DARK, mb: 1.5 }}>Record a change</Typography>
          {formError && <Alert severity="error" sx={{ mb: 2 }}>{formError}</Alert>}
          <StoreChangeFields
            {...fieldProps}
            form={form}
            onChange={changeForm}
            errors={formErrors}
            layoutSx={{
              alignItems: 'start',
              gridTemplateColumns: { xs: '1fr', lg: 'minmax(384px, 1.4fr) 1fr 1fr 1.6fr' },
              ...besideDateSx,
              '& .MuiOutlinedInput-root, & .MuiPickersOutlinedInput-root': { bgcolor: 'background.paper' },
            }}
          />
          <Stack direction="row" justifyContent="flex-end" sx={{ mt: 2 }}>
            <Button type="submit" variant="contained" disabled={saving} sx={saveButtonSx}>Save change</Button>
          </Stack>
        </Box>

        <Box
          role="search"
          aria-label="Filter changes"
          sx={{
            display: 'grid',
            gap: 2,
            alignItems: 'start',
            mb: 2,
            gridTemplateColumns: { xs: '1fr', lg: 'minmax(384px, 1.4fr) 1fr 1fr 1fr auto' },
            ...besideDateSx,
          }}
        >
          <PeriodField clearable value={filters} onChange={changeFilters} />
          <Autocomplete
            size="small"
            options={stores}
            value={filters.store}
            onChange={(_, store) => changeFilters({ store })}
            getOptionLabel={(s) => s.name}
            getOptionKey={(s) => s.id}
            isOptionEqualToValue={(a, b) => a.id === b.id}
            renderInput={(p) => <TextField {...p} label="Filter by store" />}
          />
          <TextField
            select
            size="small"
            label="Filter by change"
            value={filters.changeType}
            onChange={(e) => changeFilters({ changeType: e.target.value })}
          >
            <MenuItem value="">All changes</MenuItem>
            {options.map((o) => <MenuItem key={o._id} value={o.name}>{o.name}</MenuItem>)}
          </TextField>
          <TextField
            select
            size="small"
            label="Filter by user"
            value={people.some((p) => p._id === filters.userId) ? filters.userId : ''}
            onChange={(e) => changeFilters({ userId: e.target.value })}
          >
            <MenuItem value="">Everyone</MenuItem>
            {people.map((p) => <MenuItem key={p._id} value={p._id}>{p.username}</MenuItem>)}
          </TextField>
          <Button
            color="inherit"
            disabled={!isFiltered}
            onClick={() => changeFilters(EMPTY_FILTERS)}
            sx={{ minHeight: 40, whiteSpace: 'nowrap' }}
          >
            Clear filters
          </Button>
        </Box>

        {loadError && (
          <Alert severity="error" sx={{ mb: 2 }} action={<Button color="inherit" onClick={loadRecords}>Retry</Button>}>
            {loadError}
          </Alert>
        )}

        <Paper variant="outlined" sx={{ borderRadius: 2, overflow: 'hidden', position: 'relative' }}>
          {loading && <LinearProgress sx={{ position: 'absolute', top: 0, left: 0, right: 0, zIndex: 1 }} />}
          <TableContainer>
            <Table sx={{ minWidth: 960 }}>
              <TableHead>
                <TableRow>
                  <TableCell sx={headSx}>Date</TableCell>
                  <TableCell sx={headSx}>Store name</TableCell>
                  <TableCell sx={headSx}>Change</TableCell>
                  <TableCell sx={{ ...headSx, width: '38%' }}>End result or remarks</TableCell>
                  <TableCell sx={headSx}>Changed by</TableCell>
                  <TableCell sx={headSx} align="right">Actions</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {records.map((record) => {
                  const label = `${record.changeType} on ${record.storeName}`;
                  const edit = () =>
                    setEditing({ id: record._id, form: formFromRecord(record), errors: {}, error: '' });
                  return (
                    <TableRow key={record._id} hover>
                      <TableCell sx={cellSx}><PeriodCell record={record} /></TableCell>
                      <TableCell sx={cellSx}>{record.storeName}</TableCell>
                      <TableCell sx={cellSx}>{record.changeType}</TableCell>
                      <TableCell sx={{ ...cellSx, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                        {record.remarks || (record.canModify ? (
                          <Button
                            size="small"
                            onClick={edit}
                            aria-label={`Add result for ${label}`}
                            sx={{ p: 0, minWidth: 0, color: BRAND_DARK, textDecoration: 'underline' }}
                          >
                            Add result
                          </Button>
                        ) : (
                          <Typography variant="body2" color="text.secondary">No result yet</Typography>
                        ))}
                      </TableCell>
                      <TableCell sx={cellSx}>{record.changedBy}</TableCell>
                      <TableCell sx={{ ...cellSx, py: 0.75 }} align="right">
                        {record.canModify && (
                          <>
                            <Tooltip title="Edit">
                              <IconButton size="small" onClick={edit} aria-label={`Edit ${label}`}>
                                <EditIcon fontSize="small" />
                              </IconButton>
                            </Tooltip>
                            <Tooltip title="Delete">
                              <IconButton
                                size="small"
                                onClick={() => setDeleting({ record, error: '' })}
                                aria-label={`Delete ${label}`}
                              >
                                <DeleteIcon fontSize="small" />
                              </IconButton>
                            </Tooltip>
                          </>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
                {!loading && !loadError && records.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={6} align="center" sx={{ py: 6, borderBottom: 0, color: 'text.secondary' }}>
                      {isFiltered
                        ? 'No changes match these filters. Clear them to see the full log.'
                        : 'No changes recorded yet. Use the form above to save the first one.'}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </TableContainer>
          <TablePagination
            component="div"
            count={total}
            page={Math.min(page, Math.max(Math.ceil(total / rowsPerPage) - 1, 0))}
            rowsPerPage={rowsPerPage}
            rowsPerPageOptions={[25, 50, 100]}
            onPageChange={(_, next) => setPage(next)}
            onRowsPerPageChange={(e) => { setRowsPerPage(Number(e.target.value)); setPage(0); }}
          />
        </Paper>

        <Dialog open={Boolean(editing)} onClose={() => setEditing(null)} fullWidth maxWidth="sm">
          {editing && (
            <form noValidate onSubmit={saveEdit}>
              <DialogTitle sx={{ fontWeight: 700 }}>Edit change</DialogTitle>
              <DialogContent>
                {editing.error && <Alert severity="error" sx={{ mb: 2 }}>{editing.error}</Alert>}
                <StoreChangeFields
                  {...fieldProps}
                  form={editing.form}
                  onChange={changeEditing}
                  errors={editing.errors}
                  layoutSx={{ pt: 0.5 }}
                />
              </DialogContent>
              <DialogActions sx={{ px: 3, pb: 2 }}>
                <Button color="inherit" onClick={() => setEditing(null)}>Cancel</Button>
                <Button type="submit" variant="contained" disabled={saving} sx={saveButtonSx}>Save change</Button>
              </DialogActions>
            </form>
          )}
        </Dialog>

        <Dialog open={Boolean(deleting)} onClose={() => setDeleting(null)} maxWidth="xs">
          {deleting && (
            <>
              <DialogTitle sx={{ fontWeight: 700 }}>Delete this change?</DialogTitle>
              <DialogContent>
                {deleting.error && <Alert severity="error" sx={{ mb: 2 }}>{deleting.error}</Alert>}
                <DialogContentText>
                  {deleting.record.changeType} on {deleting.record.storeName} (
                  {formatPeriod(deleting.record.startDate, deleting.record.endDate)}) will be removed from the log for
                  everyone.
                </DialogContentText>
              </DialogContent>
              <DialogActions>
                <Button color="inherit" onClick={() => setDeleting(null)}>Cancel</Button>
                <Button color="error" variant="contained" disabled={saving} onClick={confirmDelete}>
                  Delete change
                </Button>
              </DialogActions>
            </>
          )}
        </Dialog>

        <ManageOptionsDialog
          open={managing}
          options={options}
          onClose={() => setManaging(false)}
          onAdded={handleOptionAdded}
          onRenamed={handleOptionRenamed}
          onDeleted={handleOptionDeleted}
        />

        <Snackbar open={Boolean(toast)} autoHideDuration={3000} onClose={() => setToast('')} message={toast} />
      </AdminPageShell>
    </LocalizationProvider>
  );
}
