import { useCallback, useEffect, useMemo, useState, lazy, Suspense } from 'react';
import AddIcon from '@mui/icons-material/Add';
import DownloadIcon from '@mui/icons-material/Download';
import RefreshIcon from '@mui/icons-material/Refresh';
import StorefrontIcon from '@mui/icons-material/Storefront';
import UploadIcon from '@mui/icons-material/Upload';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControl,
  InputLabel,
  Link,
  MenuItem,
  Paper,
  Select,
  Pagination,
  Snackbar,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TableSortLabel,
  TextField,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import { Link as RouterLink } from 'react-router-dom';
import ColumnSelector from '../../../components/ColumnSelector.jsx';
import api from '../../../lib/api.js';
import EtsyEditableCell, { EtsyRowNumberCell } from './EtsyEditableCell.jsx';
import {
  ETSY_ORDER_FULFILMENT_COLUMNS,
  ETSY_COLUMN_SELECTOR_OPTIONS,
  DEFAULT_VISIBLE_ETSY_COLUMNS,
  ETSY_REGION_OPTIONS,
  REMARK_OPTIONS,
  ETSY_ORDER_FULFILMENT_HIDDEN_COLUMNS,
  loadVisibleEtsyColumns,
  saveVisibleEtsyColumns,
  orderVisibleEtsyColumnKeys,
  buildVisibleEtsySectionHeaders,
} from './etsyOrderFulfilmentColumns.js';
import { ADDRESS_DERIVED_TRIGGER_FIELD, normalizeEtsyRegion } from '../../../utils/etsyAddressZip.js';
import {
  AMAZON_PRICING_TRIGGER_FIELDS,
  enrichOrderWithAmazonPricing,
  formatExRate,
  formatRupeeField,
  formatUsd,
  parseMoney,
  AMAZON_USD_INPUT_FIELDS,
  ETSY_RUPEE_INPUT_FIELDS,
  ETSY_ZERO_AS_EMPTY_FIELDS,
  ETSY_COMPUTED_FIELDS,
  AMAZON_PRICING_COMPUTED_FIELDS,
} from '../../../utils/etsyOrderPricing.js';

import { downloadEtsySheetCsv } from '../../../utils/etsyOrderFulfilmentCsvImport.js';

const EtsyOrderFulfilmentImportDialog = lazy(
  () => import('../../../components/EtsyOrderFulfilmentImportDialog.jsx')
);

const ROWS_PER_PAGE = 25;
const ALL_STORES_VALUE = '__all__';
const RETURN_LABELS_API_PATH = '/etsy/return-labels';
const RETURN_LABELS_PAGE_PATH = '/admin/etsy/return-labels';
const ROW_NUM_WIDTH_WITH_RETURN = 160;

function parseSortableDate(value) {
  const text = String(value || '').trim();
  if (!text) return 0;

  const isoMatch = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoMatch) {
    const timestamp = Date.UTC(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]), 12, 0, 0);
    return Number.isNaN(timestamp) ? 0 : timestamp;
  }

  const dayMonthYearMatch = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (dayMonthYearMatch) {
    const year = dayMonthYearMatch[3].length === 2
      ? 2000 + Number(dayMonthYearMatch[3])
      : Number(dayMonthYearMatch[3]);
    const month = Number(dayMonthYearMatch[2]);
    const day = Number(dayMonthYearMatch[1]);
    const timestamp = Date.UTC(year, month - 1, day, 12, 0, 0);
    return Number.isNaN(timestamp) ? 0 : timestamp;
  }

  const timestamp = Date.parse(text);
  return Number.isNaN(timestamp) ? 0 : timestamp;
}

function toDateKey(value) {
  const timestamp = parseSortableDate(value);
  if (!timestamp) return '';
  return new Date(timestamp).toISOString().slice(0, 10);
}

function formatAssignedDate(value) {
  const date = new Date(value || '');
  if (Number.isNaN(date.getTime())) return '';
  const pad = (part) => String(part).padStart(2, '0');
  return `${pad(date.getDate())}-${pad(date.getMonth() + 1)}-${date.getFullYear()}`;
}

// Local calendar day as yyyy-mm-dd, so the filter agrees with the date shown on the row.
function matchesAssignedDateFilter(assignedAt, from, to) {
  if (!from && !to) return true;
  const dateKey = formatAssignedDate(assignedAt).split('-').reverse().join('-');
  if (!dateKey) return false;
  return (!from || dateKey >= from) && (!to || dateKey <= to);
}

function matchesDateFilter(order, {
  field,
  mode,
  dateFrom,
  dateTo,
  selectedDate,
}) {
  const dateKey = toDateKey(order?.[field]);

  if (mode === 'single') {
    if (!selectedDate) return true;
    return Boolean(dateKey) && dateKey === selectedDate;
  }

  if (!dateFrom && !dateTo) return true;
  if (!dateKey) return false;

  if (dateFrom && dateKey < dateFrom) return false;
  if (dateTo && dateKey > dateTo) return false;
  return true;
}

function matchesRegionFilter(order, regionFilter) {
  if (!regionFilter) return true;
  return String(order.region || '').trim().toUpperCase() === regionFilter.toUpperCase();
}

function matchesBuyerNameFilter(order, query) {
  const needle = String(query || '').trim().toLowerCase();
  if (!needle) return true;
  // Buyer name is the first non-empty line of the shipping address.
  const buyerName = String(order?.address || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean) || '';
  return buyerName.toLowerCase().includes(needle);
}

function matchesOrderIdFilter(order, query) {
  const needle = String(query || '').trim().toLowerCase();
  if (!needle) return true;
  return String(order?.etsyOrderId || '').toLowerCase().includes(needle);
}

function matchesValueFilter(order, field, expectedValue) {
  if (!field || !expectedValue) return true;
  return String(order?.[field] || '').trim() === expectedValue;
}

function parseSortableTime(value) {
  const text = String(value || '').trim();
  if (!text) return null;
  const ampm = text.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AP]M)?$/i);
  if (ampm) {
    let hours = Number(ampm[1]);
    const minutes = Number(ampm[2]);
    const seconds = Number(ampm[3] || 0);
    const mer = (ampm[4] || '').toUpperCase();
    if (mer === 'PM' && hours < 12) hours += 12;
    if (mer === 'AM' && hours === 12) hours = 0;
    return hours * 3600 + minutes * 60 + seconds;
  }
  return null;
}

function getOrderSortValue(order, column, storeNameById) {
  if (column.key === 'rowNum') {
    return order.rowOrder ?? Date.parse(order.createdAt || 0) ?? 0;
  }
  if (column.key === 'storeName') {
    return String(order.storeName || storeNameById[String(order.store)] || '').toLowerCase();
  }

  const value = order[column.key];
  if (value == null || value === '' || value === '-') return null;

  if (column.inputType === 'date') {
    const ts = parseSortableDate(value);
    return ts || null;
  }
  if (column.inputType === 'number') {
    const num = Number(String(value).replace(/[^\d.-]/g, ''));
    return Number.isFinite(num) ? num : null;
  }
  if (column.key === 'etsyOrdersReceivedTime') {
    return parseSortableTime(value);
  }
  if (column.align === 'right' || ETSY_RUPEE_INPUT_FIELDS.has(column.key)) {
    return parseMoney(value);
  }

  return String(value).toLowerCase();
}

function compareSortValues(a, b) {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
}

function sortOrdersByColumn(orders, column, direction, storeNameById) {
  if (!column) return orders;
  const dir = direction === 'desc' ? -1 : 1;
  return [...orders].sort((left, right) => {
    const cmp = compareSortValues(
      getOrderSortValue(left, column, storeNameById),
      getOrderSortValue(right, column, storeNameById),
    );
    if (cmp !== 0) return cmp * dir;
    return String(left._id).localeCompare(String(right._id));
  });
}

function sortOrdersNewestFirst(orders = []) {
  return [...orders].map(enrichOrderWithAmazonPricing).sort((a, b) => {
    const rowOrderDiff = (b.rowOrder ?? 0) - (a.rowOrder ?? 0);
    if (rowOrderDiff !== 0) return rowOrderDiff;

    const dateDiff = parseSortableDate(b.dateSold) - parseSortableDate(a.dateSold);
    if (dateDiff !== 0) return dateDiff;

    return new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
  });
}

const SECTION_HEADER_HEIGHT = 32;

const COMPUTED_COLUMN_BODY_BG = '#fff5f5';
const COMPUTED_COLUMN_BODY_BG_ALT = '#ffecec';

const HEADER_CELL_SX = {
  fontWeight: 'bold',
  whiteSpace: 'nowrap',
  borderBottom: 'none',
  fontSize: '0.8125rem',
};

const BODY_CELL_SX = {
  borderBottom: '1px solid',
  borderColor: 'divider',
  fontSize: '0.8125rem',
  lineHeight: 1.43,
  verticalAlign: 'middle',
  overflow: 'hidden',
};

function getRowBackground(rowIndex, isSaving, theme) {
  if (isSaving) return '#fff8e1';
  return rowIndex % 2 === 1
    ? theme.palette.action.hover
    : theme.palette.background.paper;
}

function getComputedBodyBackground(rowIndex, isSaving) {
  if (isSaving) return '#fff8e1';
  return rowIndex % 2 === 1 ? COMPUTED_COLUMN_BODY_BG_ALT : COMPUTED_COLUMN_BODY_BG;
}

function getHeaderCellSx(column, theme) {
  return {
    ...HEADER_CELL_SX,
    position: 'sticky',
    top: SECTION_HEADER_HEIGHT,
    zIndex: 2,
    backgroundColor: theme.palette.primary.main,
    color: theme.palette.common.white,
    textAlign: column.align || 'left',
    ...(column.key === 'rowNum'
      ? {
        borderRight: '2px solid rgba(255,255,255,0.35)',
        textAlign: 'center',
      }
      : {}),
  };
}

function getBodyCellSx(column, isSaving, rowIndex, theme) {
  const isComputed = Boolean(column.computed);

  return {
    ...BODY_CELL_SX,
    backgroundColor: isComputed
      ? getComputedBodyBackground(rowIndex, isSaving)
      : getRowBackground(rowIndex, isSaving, theme),
    ...(column.key === 'rowNum'
      ? { borderRight: '2px solid', borderColor: 'divider', textAlign: 'center' }
      : {}),
    ...(column.align ? { textAlign: column.align } : {}),
    whiteSpace: 'nowrap',
    textOverflow: column.inputType === 'date' ? 'clip' : 'ellipsis',
    overflow: column.inputType === 'date' ? 'visible' : 'hidden',
  };
}

const SECTION_HEADER_SX = {
  fontWeight: 700,
  whiteSpace: 'nowrap',
  borderBottom: '2px solid rgba(15, 23, 42, 0.12)',
  fontSize: '0.75rem',
  lineHeight: 1.43,
  letterSpacing: '0.04em',
  textTransform: 'uppercase',
};

const TABLE_SCROLL_SX = {
  flexGrow: 1,
  overflow: 'auto',
  maxHeight: 'calc(100% - 50px)',
  width: '100%',
  '&::-webkit-scrollbar': {
    width: '8px',
    height: '8px',
  },
  '&::-webkit-scrollbar-track': {
    backgroundColor: '#f1f1f1',
    borderRadius: '10px',
  },
  '&::-webkit-scrollbar-thumb': {
    backgroundColor: '#888',
    borderRadius: '10px',
    '&:hover': {
      backgroundColor: '#555',
    },
  },
};

export default function EtsyOrderFulfilmentPage({
  title = 'Order Fulfilment',
  columnSelectorPage = 'etsy-order-fulfilment',
  columnStorageKey = 'etsyOrderFulfilment.visibleColumns',
  hiddenColumnKeys = ETSY_ORDER_FULFILMENT_HIDDEN_COLUMNS,
  columnLabelOverrides = {},
  apiBasePath = '/etsy/order-fulfilment',
  embedded = false,
  fixedVisibleColumns = null,
  allowColumnSelection = true,
  allowImport = true,
  allowCreate = true,
  allowDelete = true,
  showRegionFilter = true,
  dateFilterField = 'dateSold',
  dateFilterMode = 'range',
  singleDateLabel = 'Date',
  dateFromLabel = 'Date from',
  dateToLabel = 'Date to',
  initialSingleDate = '',
  noFilteredResultsMessage = 'No orders match the selected filters.',
  headerSupplement = null,
  showRemarkFilter = false,
  remarkFilterField = 'remark',
  showSecondarySingleDateFilter = false,
  secondarySingleDateField = 'dateSold',
  secondarySingleDateLabel = 'Date of Sold',
  initialSecondarySingleDate = '',
  secondaryDateFilterMode = 'single',
  allowSecondaryDateModeToggle = false,
  secondaryDateFromLabel = 'Date from',
  secondaryDateToLabel = 'Date to',
  columnBehaviorOverrides = {},
  emptyStoreDescription: emptyStoreDescriptionOverride = '',
  // Only the main Order Fulfilment sheet can send rows to Return Labels.
  returnLabelsApiPath = columnSelectorPage === 'etsy-order-fulfilment' ? RETURN_LABELS_API_PATH : null,
} = {}) {
  const theme = useTheme();
  const isSmallMobile = useMediaQuery(theme.breakpoints.down('sm'));

  const [stores, setStores] = useState([]);
  const [selectedStoreId, setSelectedStoreId] = useState('');
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(false);
  const [page, setPage] = useState(1);
  const [sortBy, setSortBy] = useState('rowNum');
  const [sortDir, setSortDir] = useState('desc');
  const [storesLoading, setStoresLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [addRowStoreOpen, setAddRowStoreOpen] = useState(false);
  const [addRowStoreId, setAddRowStoreId] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [selectedDate, setSelectedDate] = useState(initialSingleDate);
  const [selectedSecondaryDate, setSelectedSecondaryDate] = useState(initialSecondarySingleDate);
  const [activeSecondaryDateFilterMode, setActiveSecondaryDateFilterMode] = useState(secondaryDateFilterMode);
  const [secondaryDateFrom, setSecondaryDateFrom] = useState('');
  const [secondaryDateTo, setSecondaryDateTo] = useState('');
  const [selectedRegion, setSelectedRegion] = useState('');
  const [selectedRemark, setSelectedRemark] = useState('');
  const [buyerNameSearch, setBuyerNameSearch] = useState('');
  const [orderIdSearch, setOrderIdSearch] = useState('');
  const [error, setError] = useState('');
  const [snackbar, setSnackbar] = useState({ open: false, message: '', severity: 'success' });
  const [savingCells, setSavingCells] = useState({});
  const [deletingIds, setDeletingIds] = useState({});
  const [supplierAccounts, setSupplierAccounts] = useState([]);
  // Fulfilment row id -> date it was assigned to return.
  const [returnedOrderIds, setReturnedOrderIds] = useState(() => new Map());
  const [returningIds, setReturningIds] = useState({});
  const [returnFilter, setReturnFilter] = useState('');
  const isReturnLabelsSheet = apiBasePath === RETURN_LABELS_API_PATH;
  const showAssignedDateFilter = Boolean(returnLabelsApiPath) || isReturnLabelsSheet;
  const [assignedFrom, setAssignedFrom] = useState('');
  const [assignedTo, setAssignedTo] = useState('');
  const hiddenKeys = useMemo(
    () => (hiddenColumnKeys instanceof Set ? hiddenColumnKeys : new Set(hiddenColumnKeys || [])),
    [hiddenColumnKeys]
  );

  const fixedColumnKeys = useMemo(() => {
    if (!Array.isArray(fixedVisibleColumns) || fixedVisibleColumns.length === 0) {
      return null;
    }

    const validKeys = new Set(ETSY_ORDER_FULFILMENT_COLUMNS.map((column) => column.key));
    return fixedVisibleColumns.filter((key) => validKeys.has(key) && !hiddenKeys.has(key));
  }, [fixedVisibleColumns, hiddenKeys]);

  const [visibleColumns, setVisibleColumns] = useState(
    () => loadVisibleEtsyColumns(columnStorageKey, hiddenKeys)
  );

  const effectiveVisibleColumns = fixedColumnKeys || visibleColumns;

  const selectorColumnOptions = useMemo(
    () => ETSY_COLUMN_SELECTOR_OPTIONS
      .filter((column) => !hiddenKeys.has(column.id))
      .map((column) => (
        columnLabelOverrides[column.id]
          ? { ...column, label: columnLabelOverrides[column.id] }
          : column
      )),
    [hiddenKeys, columnLabelOverrides]
  );

  const supplierAccountNames = useMemo(
    () => supplierAccounts
      .map((account) => account.name)
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b)),
    [supplierAccounts]
  );

  const fulfilmentColumns = useMemo(
    () => ETSY_ORDER_FULFILMENT_COLUMNS
      .filter((column) => !hiddenKeys.has(column.key))
      .map((column) => {
        const labeled = columnLabelOverrides[column.key]
          ? { ...column, label: columnLabelOverrides[column.key] }
          : column;
        const withOptions = labeled.key === 'amazonAccount'
          ? { ...labeled, options: ['', ...supplierAccountNames] }
          : labeled.key === 'rowNum' && (returnLabelsApiPath || isReturnLabelsSheet)
            ? { ...labeled, minWidth: ROW_NUM_WIDTH_WITH_RETURN }
            : labeled;
        return columnBehaviorOverrides[withOptions.key]
          ? { ...withOptions, ...columnBehaviorOverrides[withOptions.key] }
          : withOptions;
      }),
    [supplierAccountNames, hiddenKeys, columnLabelOverrides, columnBehaviorOverrides, returnLabelsApiPath, isReturnLabelsSheet]
  );

  const visibleColumnsSet = useMemo(() => new Set(effectiveVisibleColumns), [effectiveVisibleColumns]);

  const visibleFulfilmentColumns = useMemo(
    () => fulfilmentColumns.filter((column) => visibleColumnsSet.has(column.key)),
    [fulfilmentColumns, visibleColumnsSet]
  );

  const visibleSectionHeaders = useMemo(
    () => buildVisibleEtsySectionHeaders(effectiveVisibleColumns.filter((key) => !hiddenKeys.has(key))),
    [effectiveVisibleColumns, hiddenKeys]
  );

  const handleVisibleColumnsChange = useCallback((nextColumns) => {
    const ordered = orderVisibleEtsyColumnKeys(nextColumns).filter((key) => !hiddenKeys.has(key));
    setVisibleColumns(ordered);
    saveVisibleEtsyColumns(ordered, columnStorageKey);
  }, [columnStorageKey, hiddenKeys]);

  const handleResetVisibleColumns = useCallback(() => {
    const defaults = DEFAULT_VISIBLE_ETSY_COLUMNS.filter((key) => !hiddenKeys.has(key));
    setVisibleColumns(defaults);
    saveVisibleEtsyColumns(defaults, columnStorageKey);
  }, [columnStorageKey, hiddenKeys]);

  const isAllStoresSelected = selectedStoreId === ALL_STORES_VALUE;
  const isSingleStoreSelected = Boolean(selectedStoreId) && !isAllStoresSelected;

  const storeNameById = useMemo(
    () => Object.fromEntries(stores.map((store) => [String(store._id), store.name])),
    [stores]
  );

  const tableMinWidth = useMemo(
    () => visibleFulfilmentColumns.reduce((sum, column) => sum + (column.minWidth || 100), 0),
    [visibleFulfilmentColumns]
  );

  const selectedStore = useMemo(
    () => stores.find((store) => store._id === selectedStoreId) || null,
    [stores, selectedStoreId]
  );

  const loadStores = useCallback(async () => {
    setStoresLoading(true);
    try {
      const { data } = await api.get('/etsy/stores');
      const nextStores = Array.isArray(data.stores) ? data.stores : [];
      setStores(nextStores);
      setSelectedStoreId((prev) => {
        if (prev === ALL_STORES_VALUE) return prev;
        if (prev && nextStores.some((store) => store._id === prev)) return prev;
        return nextStores.length > 0 ? ALL_STORES_VALUE : '';
      });
    } catch (err) {
      setError(err.response?.data?.error || err.message || 'Failed to load Etsy stores');
    } finally {
      setStoresLoading(false);
    }
  }, []);

  const loadOrders = useCallback(async (storeId = selectedStoreId) => {
    if (!storeId || (storeId !== ALL_STORES_VALUE && !stores.length)) {
      setOrders([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError('');
    try {
      const params = storeId === ALL_STORES_VALUE ? {} : { storeId };
      const { data } = await api.get(apiBasePath, {
        params,
        timeout: 30000,
      });
      setOrders(sortOrdersNewestFirst(Array.isArray(data.orders) ? data.orders : []));
    } catch (err) {
      setError(err.response?.data?.error || err.message || 'Failed to load orders');
    } finally {
      setLoading(false);
    }
  }, [selectedStoreId, stores.length, apiBasePath]);

  useEffect(() => {
    loadStores();
  }, [loadStores]);

  useEffect(() => {
    let cancelled = false;
    api.get('/amazon-accounts')
      .then(({ data }) => {
        if (!cancelled) setSupplierAccounts(Array.isArray(data) ? data : []);
      })
      .catch(() => {
        if (!cancelled) setSupplierAccounts([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const loadReturnedOrderIds = useCallback(async () => {
    if (!returnLabelsApiPath) return;
    try {
      const { data } = await api.get(`${returnLabelsApiPath}/source-ids`);
      setReturnedOrderIds(new Map(
        (data.assignments || []).map((item) => [item.sourceOrderId, item.assignedAt])
      ));
    } catch {
      setReturnedOrderIds(new Map());
    }
  }, [returnLabelsApiPath]);

  useEffect(() => {
    loadReturnedOrderIds();
  }, [loadReturnedOrderIds]);

  useEffect(() => {
    setPage(1);
    loadOrders(selectedStoreId);
  }, [selectedStoreId, loadOrders]);

  useEffect(() => {
    setSelectedDate(initialSingleDate);
  }, [initialSingleDate]);

  useEffect(() => {
    setSelectedSecondaryDate(initialSecondarySingleDate);
  }, [initialSecondarySingleDate]);

  useEffect(() => {
    setActiveSecondaryDateFilterMode(secondaryDateFilterMode);
  }, [secondaryDateFilterMode]);

  const filteredOrders = useMemo(
    () => orders.filter((order) => (
      matchesDateFilter(order, {
        field: dateFilterField,
        mode: dateFilterMode,
        dateFrom,
        dateTo,
        selectedDate,
      })
      && (!showSecondarySingleDateFilter || matchesDateFilter(order, {
        field: secondarySingleDateField,
        mode: activeSecondaryDateFilterMode,
        dateFrom: secondaryDateFrom,
        dateTo: secondaryDateTo,
        selectedDate: selectedSecondaryDate,
      }))
      && (!showRegionFilter || matchesRegionFilter(order, selectedRegion))
      && (!showRemarkFilter || matchesValueFilter(order, remarkFilterField, selectedRemark))
      && matchesBuyerNameFilter(order, buyerNameSearch)
      && matchesOrderIdFilter(order, orderIdSearch)
      && (!returnLabelsApiPath || !returnFilter
        || (returnFilter === 'returned') === returnedOrderIds.has(String(order._id)))
      && (!showAssignedDateFilter || matchesAssignedDateFilter(
        isReturnLabelsSheet ? order.createdAt : returnedOrderIds.get(String(order._id)),
        assignedFrom,
        assignedTo,
      ))
    )),
    [
      orders,
      returnLabelsApiPath,
      returnFilter,
      returnedOrderIds,
      showAssignedDateFilter,
      isReturnLabelsSheet,
      assignedFrom,
      assignedTo,
      buyerNameSearch,
      orderIdSearch,
      dateFilterField,
      dateFilterMode,
      dateFrom,
      dateTo,
      selectedDate,
      showSecondarySingleDateFilter,
      secondarySingleDateField,
      activeSecondaryDateFilterMode,
      selectedSecondaryDate,
      secondaryDateFrom,
      secondaryDateTo,
      selectedRegion,
      showRegionFilter,
      showRemarkFilter,
      remarkFilterField,
      selectedRemark,
    ]
  );

  const sortColumn = useMemo(
    () => fulfilmentColumns.find((column) => column.key === sortBy) || null,
    [fulfilmentColumns, sortBy]
  );

  const sortedOrders = useMemo(
    () => sortOrdersByColumn(filteredOrders, sortColumn, sortDir, storeNameById),
    [filteredOrders, sortColumn, sortDir, storeNameById]
  );

  const handleDownloadCsv = useCallback(() => {
    if (sortedOrders.length === 0) {
      setSnackbar({ open: true, message: 'No rows to download', severity: 'info' });
      return;
    }
    const storeSlug = (isAllStoresSelected ? 'all-stores' : (selectedStore?.name || 'store'))
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    const sheetSlug = String(title || 'etsy-sheet')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    downloadEtsySheetCsv({
      columns: visibleFulfilmentColumns,
      orders: sortedOrders,
      storeNameById,
      filename: `${sheetSlug}-${storeSlug}`,
    });
  }, [
    isAllStoresSelected,
    selectedStore?.name,
    sortedOrders,
    storeNameById,
    title,
    visibleFulfilmentColumns,
  ]);

  const handleSort = (columnKey) => {
    setPage(1);
    if (sortBy === columnKey) {
      setSortDir((dir) => (dir === 'asc' ? 'desc' : 'asc'));
      return;
    }
    const column = fulfilmentColumns.find((item) => item.key === columnKey);
    setSortBy(columnKey);
    setSortDir(column?.inputType === 'date' || columnKey === 'rowNum' ? 'desc' : 'asc');
  };

  useEffect(() => {
    setPage(1);
  }, [
    dateFilterMode,
    dateFrom,
    dateTo,
    selectedDate,
    selectedSecondaryDate,
    secondaryDateFrom,
    secondaryDateTo,
    selectedRegion,
    selectedRemark,
    buyerNameSearch,
    orderIdSearch,
    returnFilter,
    assignedFrom,
    assignedTo,
  ]);

  const totalPages = Math.max(1, Math.ceil(sortedOrders.length / ROWS_PER_PAGE));

  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  const paginatedOrders = useMemo(() => {
    const start = (page - 1) * ROWS_PER_PAGE;
    return sortedOrders.slice(start, start + ROWS_PER_PAGE);
  }, [sortedOrders, page]);

  const setCellSaving = (orderId, field, isSaving) => {
    const key = `${orderId}:${field}`;
    setSavingCells((prev) => {
      const next = { ...prev };
      if (isSaving) next[key] = true;
      else delete next[key];
      return next;
    });
  };

  const isRowSaving = (orderId) => Object.keys(savingCells).some((key) => key.startsWith(`${orderId}:`));

  const handleRefresh = useCallback(async () => {
    await loadStores();
    await loadOrders(selectedStoreId);
    await loadReturnedOrderIds();
  }, [loadStores, loadOrders, loadReturnedOrderIds, selectedStoreId]);

  const handleCreateReturnLabel = async (orderId) => {
    if (!returnLabelsApiPath) return;
    setReturningIds((prev) => ({ ...prev, [orderId]: true }));
    try {
      const { data } = await api.post(`${returnLabelsApiPath}/from-fulfilment/${orderId}`);
      setReturnedOrderIds((prev) => new Map(prev).set(String(orderId), data.order.createdAt));
      setSnackbar({ open: true, message: 'Row added to Return Labels', severity: 'success' });
    } catch (err) {
      if (err.response?.status === 409) {
        loadReturnedOrderIds();
      }
      setSnackbar({
        open: true,
        message: err.response?.data?.error || 'Failed to create return label',
        severity: err.response?.status === 409 ? 'info' : 'error',
      });
    } finally {
      setReturningIds((prev) => {
        const next = { ...prev };
        delete next[orderId];
        return next;
      });
    }
  };

  const createOrderRow = async (storeId) => {
    if (!storeId || storeId === ALL_STORES_VALUE) {
      setSnackbar({
        open: true,
        message: 'Select an Etsy store first (add stores in Settings → Etsy Stores)',
        severity: 'warning',
      });
      return;
    }

    const store = stores.find((s) => String(s._id) === String(storeId));
    setCreating(true);
    try {
      const { data } = await api.post(apiBasePath, { storeId });
      setOrders((prev) => [{
        ...data.order,
        storeName: data.order.storeName || storeNameById[String(data.order.store)] || store?.name || '',
      }, ...prev]);
      setPage(1);
      setAddRowStoreOpen(false);
      setSnackbar({ open: true, message: 'Row added', severity: 'success' });
    } catch (err) {
      setSnackbar({
        open: true,
        message: err.response?.data?.error || 'Failed to add row',
        severity: 'error',
      });
    } finally {
      setCreating(false);
    }
  };

  const handleAddRow = () => {
    if (!allowCreate) return;
    if (stores.length === 0) {
      setSnackbar({
        open: true,
        message: 'Select an Etsy store first (add stores in Settings → Etsy Stores)',
        severity: 'warning',
      });
      return;
    }
    if (isSingleStoreSelected) {
      createOrderRow(selectedStoreId);
      return;
    }
    setAddRowStoreId(stores[0]?._id || '');
    setAddRowStoreOpen(true);
  };

  const handleDeleteRow = async (orderId) => {
    if (!allowDelete) return;
    if (!window.confirm('Remove this row? This cannot be undone.')) return;

    setDeletingIds((prev) => ({ ...prev, [orderId]: true }));
    try {
      await api.delete(`${apiBasePath}/${orderId}`);
      setOrders((prev) => prev.filter((row) => row._id !== orderId));
      setSnackbar({ open: true, message: 'Row removed', severity: 'success' });
    } catch (err) {
      setSnackbar({
        open: true,
        message: err.response?.data?.error || 'Failed to remove row',
        severity: 'error',
      });
    } finally {
      setDeletingIds((prev) => {
        const next = { ...prev };
        delete next[orderId];
        return next;
      });
    }
  };

  const handleSaveCell = useCallback(async (orderId, field, value) => {
    setCellSaving(orderId, field, true);
    try {
      const current = orders.find((row) => row._id === orderId);
      const normalizedValue = ETSY_RUPEE_INPUT_FIELDS.has(field)
        ? formatRupeeField(value, { zeroAsEmpty: ETSY_ZERO_AS_EMPTY_FIELDS.has(field) })
        : ETSY_ZERO_AS_EMPTY_FIELDS.has(field) && parseMoney(value) === 0
          ? ''
        : AMAZON_USD_INPUT_FIELDS.has(field)
          ? (String(value ?? '').trim() ? formatUsd(parseMoney(value)) : '')
        : field === 'exRate'
          ? formatExRate(value)
          : field === 'region'
            ? normalizeEtsyRegion(value)
            : value;
      const merged = enrichOrderWithAmazonPricing({ ...current, [field]: normalizedValue });
      const patch = { [field]: normalizedValue };

      if (AMAZON_PRICING_TRIGGER_FIELDS.has(field)) {
        patch.exRate = merged.exRate;
        for (const key of [...ETSY_COMPUTED_FIELDS, ...AMAZON_PRICING_COMPUTED_FIELDS]) {
          patch[key] = merged[key];
        }
      }

      if (field === ADDRESS_DERIVED_TRIGGER_FIELD) {
        patch.zipCode = merged.zipCode;
        patch.region = merged.region;
      }

      const { data } = await api.patch(`${apiBasePath}/${orderId}`, patch);
      setOrders((prev) => prev.map((row) => (
        row._id === orderId
          ? enrichOrderWithAmazonPricing({
            ...data.order,
            storeName: data.order.storeName || row.storeName || storeNameById[String(data.order.store)] || '',
          })
          : row
      )));
    } catch (err) {
      setSnackbar({
        open: true,
        message: err.response?.data?.error || 'Failed to save changes',
        severity: 'error',
      });
      throw err;
    } finally {
      setCellSaving(orderId, field, false);
    }
  }, [orders, storeNameById]);

  const handleCopyCell = useCallback(async (text, successMessage) => {
    const value = String(text ?? '').trim();
    if (!value) return;

    try {
      await navigator.clipboard.writeText(value);
      setSnackbar({
        open: true,
        message: successMessage || (value.includes('\n') || value.length > 60 ? 'Copied to clipboard' : `Copied: ${value}`),
        severity: 'success',
      });
    } catch {
      setSnackbar({
        open: true,
        message: 'Failed to copy to clipboard',
        severity: 'error',
      });
    }
  }, []);

  const handleImported = (summary) => {
    setSnackbar({
      open: true,
      message: `Imported ${summary.insertedCount} row(s)${summary.mode === 'replace' ? ' (replaced existing rows)' : ''}`,
      severity: 'success',
    });
    setPage(1);
    loadOrders(selectedStoreId);
  };

  const hasActiveDateFilter = dateFilterMode === 'single'
    ? Boolean(selectedDate)
    : Boolean(dateFrom || dateTo);

  const hasActiveSecondaryDateFilter = !showSecondarySingleDateFilter
    ? false
    : activeSecondaryDateFilterMode === 'single'
      ? Boolean(selectedSecondaryDate)
      : Boolean(secondaryDateFrom || secondaryDateTo);

  const hasActiveFilters = hasActiveDateFilter
    || hasActiveSecondaryDateFilter
    || (showRegionFilter && Boolean(selectedRegion))
    || (showRemarkFilter && Boolean(selectedRemark))
    || Boolean(buyerNameSearch.trim())
    || Boolean(orderIdSearch.trim())
    || (Boolean(returnLabelsApiPath) && Boolean(returnFilter))
    || (showAssignedDateFilter && Boolean(assignedFrom || assignedTo));

  const handleClearFilters = () => {
    setBuyerNameSearch('');
    setOrderIdSearch('');
    setDateFrom('');
    setDateTo('');
    setSelectedDate('');
    setSelectedSecondaryDate('');
    setSecondaryDateFrom('');
    setSecondaryDateTo('');
    setSelectedRegion('');
    setSelectedRemark('');
    setReturnFilter('');
    setAssignedFrom('');
    setAssignedTo('');
  };

  const selectStorePrompt = allowImport || allowCreate
    ? 'Select an Etsy store to view or import orders.'
    : 'Select an Etsy store to view orders.';

  const emptyStoreDescription = emptyStoreDescriptionOverride || (allowImport || allowCreate
    ? 'Import a CSV from your spreadsheet or add rows manually.'
    : 'Orders will appear here once matching rows exist in Order Fulfilment.');

  return (
    <Box
        sx={{
          display: 'flex',
          flexDirection: 'column',
          height: embedded
            ? '100%'
            : { xs: 'calc(100dvh - 56px)', sm: 'calc(100dvh - 64px)', md: 'calc(100vh - 100px)' },
          overflow: 'hidden',
          width: '100%',
          maxWidth: '100%',
          px: { xs: 0.5, sm: 1, md: 0 },
        }}
      >
        <Paper sx={{ p: { xs: 1.5, sm: 2 }, mb: { xs: 1, sm: 2 }, flexShrink: 0 }}>
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            alignItems={{ xs: 'flex-start', sm: 'center' }}
            justifyContent="space-between"
            spacing={{ xs: 1, sm: 2 }}
            sx={{ mb: 2 }}
          >
            <Stack direction="row" alignItems="center" spacing={1}>
              <StorefrontIcon color="primary" sx={{ fontSize: { xs: 20, sm: 24 } }} />
              <Typography
                variant="h5"
                fontWeight="bold"
                sx={{ fontSize: { xs: '1.1rem', sm: '1.25rem', md: '1.5rem' } }}
              >
                {title}
              </Typography>
            </Stack>
            <Stack direction="row" alignItems="center" spacing={1} flexWrap="wrap" useFlexGap>
              {(filteredOrders.length > 0 || orders.length > 0) && (
                <Chip
                  label={
                    hasActiveFilters && filteredOrders.length !== orders.length
                      ? `${filteredOrders.length} of ${orders.length} orders`
                      : `${filteredOrders.length} order${filteredOrders.length === 1 ? '' : 's'}`
                  }
                  color="primary"
                  variant="filled"
                  size={isSmallMobile ? 'small' : 'medium'}
                />
              )}
              <Button
                variant="outlined"
                color="primary"
                size="small"
                startIcon={loading ? <CircularProgress size={16} /> : <RefreshIcon />}
                onClick={handleRefresh}
                disabled={loading || !selectedStoreId}
                sx={{ fontSize: { xs: '0.7rem', sm: '0.8rem' } }}
              >
                {isSmallMobile ? 'Refresh' : 'Refresh'}
              </Button>
              {allowImport && (
                <Button
                  variant="outlined"
                  color="primary"
                  size="small"
                  startIcon={<UploadIcon />}
                  onClick={() => setImportOpen(true)}
                  disabled={stores.length === 0}
                  sx={{ fontSize: { xs: '0.7rem', sm: '0.8rem' } }}
                >
                  {isSmallMobile ? 'Import' : 'Import CSV'}
                </Button>
              )}
              <Button
                variant="outlined"
                color="primary"
                size="small"
                startIcon={<DownloadIcon />}
                onClick={handleDownloadCsv}
                disabled={sortedOrders.length === 0}
                sx={{ fontSize: { xs: '0.7rem', sm: '0.8rem' } }}
              >
                {isSmallMobile ? 'Download' : 'Download CSV'}
              </Button>
              {allowCreate && (
                <Button
                  variant="contained"
                  color="primary"
                  size="small"
                  startIcon={creating ? <CircularProgress size={16} color="inherit" /> : <AddIcon />}
                  onClick={handleAddRow}
                  disabled={creating || stores.length === 0}
                  sx={{ fontSize: { xs: '0.7rem', sm: '0.8rem' } }}
                >
                  {isSmallMobile ? 'Add Row' : 'Add Row'}
                </Button>
              )}
            </Stack>
          </Stack>

          <Divider sx={{ my: 2 }} />

          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={1.5}
            alignItems={{ xs: 'stretch', sm: 'center' }}
            flexWrap="wrap"
            useFlexGap
          >
            <FormControl size="small" sx={{ minWidth: { xs: '100%', sm: 200 } }}>
              <InputLabel id="etsy-store-select-label">Etsy Store</InputLabel>
              <Select
                labelId="etsy-store-select-label"
                value={selectedStoreId}
                label="Etsy Store"
                onChange={(e) => setSelectedStoreId(e.target.value)}
                disabled={storesLoading}
              >
                {stores.length === 0 ? (
                  <MenuItem value="" disabled>
                    No stores yet
                  </MenuItem>
                ) : (
                  [
                    <MenuItem key={ALL_STORES_VALUE} value={ALL_STORES_VALUE}>
                      All Stores
                    </MenuItem>,
                    ...stores.map((store) => (
                      <MenuItem key={store._id} value={store._id}>
                        {store.name}
                      </MenuItem>
                    )),
                  ]
                )}
              </Select>
            </FormControl>

            {dateFilterMode === 'single' ? (
              <TextField
                size="small"
                type="date"
                label={singleDateLabel}
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                InputLabelProps={{ shrink: true }}
                sx={{ minWidth: { xs: '100%', sm: 180 } }}
              />
            ) : (
              <>
                <TextField
                  size="small"
                  type="date"
                  label={dateFromLabel}
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  InputLabelProps={{ shrink: true }}
                  sx={{ minWidth: { xs: '100%', sm: 160 } }}
                />
                <TextField
                  size="small"
                  type="date"
                  label={dateToLabel}
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  InputLabelProps={{ shrink: true }}
                  sx={{ minWidth: { xs: '100%', sm: 160 } }}
                />
              </>
            )}

            {showSecondarySingleDateFilter && (
              <>
                {allowSecondaryDateModeToggle && (
                  <FormControl size="small" sx={{ minWidth: { xs: '100%', sm: 170 } }}>
                    <InputLabel id="etsy-secondary-date-mode-label">Date of Sold</InputLabel>
                    <Select
                      labelId="etsy-secondary-date-mode-label"
                      value={activeSecondaryDateFilterMode}
                      label="Date of Sold"
                      onChange={(e) => setActiveSecondaryDateFilterMode(e.target.value)}
                      disabled={!selectedStoreId}
                    >
                      <MenuItem value="single">Single Date</MenuItem>
                      <MenuItem value="range">Range</MenuItem>
                    </Select>
                  </FormControl>
                )}

                {activeSecondaryDateFilterMode === 'single' ? (
                  <TextField
                    size="small"
                    type="date"
                    label={secondarySingleDateLabel}
                    value={selectedSecondaryDate}
                    onChange={(e) => setSelectedSecondaryDate(e.target.value)}
                    InputLabelProps={{ shrink: true }}
                    sx={{ minWidth: { xs: '100%', sm: 180 } }}
                  />
                ) : (
                  <>
                    <TextField
                      size="small"
                      type="date"
                      label={secondaryDateFromLabel}
                      value={secondaryDateFrom}
                      onChange={(e) => setSecondaryDateFrom(e.target.value)}
                      InputLabelProps={{ shrink: true }}
                      sx={{ minWidth: { xs: '100%', sm: 160 } }}
                    />
                    <TextField
                      size="small"
                      type="date"
                      label={secondaryDateToLabel}
                      value={secondaryDateTo}
                      onChange={(e) => setSecondaryDateTo(e.target.value)}
                      InputLabelProps={{ shrink: true }}
                      sx={{ minWidth: { xs: '100%', sm: 160 } }}
                    />
                  </>
                )}
              </>
            )}

            {showRegionFilter && (
              <FormControl size="small" sx={{ minWidth: { xs: '100%', sm: 140 } }}>
                <InputLabel id="etsy-region-filter-label">Region</InputLabel>
                <Select
                  labelId="etsy-region-filter-label"
                  value={selectedRegion}
                  label="Region"
                  onChange={(e) => setSelectedRegion(e.target.value)}
                  disabled={!selectedStoreId}
                >
                  <MenuItem value="">All Regions</MenuItem>
                  {ETSY_REGION_OPTIONS.map((region) => (
                    <MenuItem key={region} value={region}>
                      {region}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            )}

            {showRemarkFilter && (
              <FormControl size="small" sx={{ minWidth: { xs: '100%', sm: 170 } }}>
                <InputLabel id="etsy-remark-filter-label">Remark</InputLabel>
                <Select
                  labelId="etsy-remark-filter-label"
                  value={selectedRemark}
                  label="Remark"
                  onChange={(e) => setSelectedRemark(e.target.value)}
                  disabled={!selectedStoreId}
                >
                  <MenuItem value="">All Remarks</MenuItem>
                  {REMARK_OPTIONS.map((remark) => (
                    <MenuItem key={remark} value={remark}>
                      {remark}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            )}

            {returnLabelsApiPath && (
              <FormControl size="small" sx={{ minWidth: { xs: '100%', sm: 160 } }}>
                <InputLabel id="etsy-return-filter-label">Return</InputLabel>
                <Select
                  labelId="etsy-return-filter-label"
                  value={returnFilter}
                  label="Return"
                  onChange={(e) => setReturnFilter(e.target.value)}
                  disabled={!selectedStoreId}
                >
                  <MenuItem value="">All Rows</MenuItem>
                  <MenuItem value="returned">Return only</MenuItem>
                  <MenuItem value="notReturned">Not returned</MenuItem>
                </Select>
              </FormControl>
            )}

            {showAssignedDateFilter && (
              <>
                <TextField
                  size="small"
                  type="date"
                  label="Return assigned from"
                  value={assignedFrom}
                  onChange={(e) => setAssignedFrom(e.target.value)}
                  InputLabelProps={{ shrink: true }}
                  disabled={!selectedStoreId}
                  sx={{ minWidth: { xs: '100%', sm: 170 } }}
                />
                <TextField
                  size="small"
                  type="date"
                  label="Return assigned to"
                  value={assignedTo}
                  onChange={(e) => setAssignedTo(e.target.value)}
                  InputLabelProps={{ shrink: true }}
                  disabled={!selectedStoreId}
                  sx={{ minWidth: { xs: '100%', sm: 170 } }}
                />
              </>
            )}

            <TextField
              size="small"
              label="Buyer name"
              placeholder="Search buyer name"
              value={buyerNameSearch}
              onChange={(e) => setBuyerNameSearch(e.target.value)}
              disabled={!selectedStoreId}
              sx={{ minWidth: { xs: '100%', sm: 190 } }}
            />

            <TextField
              size="small"
              label="Order ID"
              placeholder="Search order ID"
              value={orderIdSearch}
              onChange={(e) => setOrderIdSearch(e.target.value)}
              disabled={!selectedStoreId}
              sx={{ minWidth: { xs: '100%', sm: 190 } }}
            />

            {hasActiveFilters && (
              <Button
                size="small"
                variant="text"
                onClick={handleClearFilters}
              >
                Clear filters
              </Button>
            )}

            {allowColumnSelection && !fixedColumnKeys && (
              <ColumnSelector
                allColumns={selectorColumnOptions}
                visibleColumns={visibleColumns.filter((key) => key !== 'rowNum')}
                onColumnChange={handleVisibleColumnsChange}
                onReset={handleResetVisibleColumns}
                page={columnSelectorPage}
                disabled={!selectedStoreId}
              />
            )}

            {isAllStoresSelected && (
              <Typography variant="body2" color="text.secondary" sx={{ fontSize: { xs: '0.8rem', sm: '0.875rem' } }}>
                Viewing <strong>All Stores</strong>
              </Typography>
            )}
            {selectedStore && (
              <Typography variant="body2" color="text.secondary" sx={{ fontSize: { xs: '0.8rem', sm: '0.875rem' } }}>
                Viewing <strong>{selectedStore.name}</strong>
              </Typography>
            )}
          </Stack>

          {!storesLoading && stores.length === 0 && (
            <Alert severity="info" sx={{ mt: 2 }}>
              Add Etsy stores in{' '}
              <Link component={RouterLink} to="/admin/etsy-stores" fontWeight={600}>
                Settings → Etsy Stores
              </Link>
              , then return here to import or manage orders.
            </Alert>
          )}

          {error && (
            <Alert severity="error" sx={{ mt: 2 }}>
              {error}
            </Alert>
          )}

          {headerSupplement ? (
            <Box sx={{ mt: 2 }}>
              {headerSupplement}
            </Box>
          ) : null}
        </Paper>

        {!selectedStoreId ? (
          <Paper sx={{ p: { xs: 2, sm: 4 }, textAlign: 'center', flexShrink: 0 }}>
            <StorefrontIcon sx={{ fontSize: { xs: 36, sm: 48 }, color: 'text.secondary', mb: 2 }} />
            <Typography variant="body1" color="text.secondary">
              {stores.length === 0
                ? 'Add an Etsy store in Settings → Etsy Stores, then select it here.'
                : selectStorePrompt}
            </Typography>
            {stores.length === 0 && (
              <Button
                component={RouterLink}
                to="/admin/etsy-stores"
                variant="outlined"
                size="small"
                sx={{ mt: 2 }}
              >
                Go to Etsy Stores
              </Button>
            )}
          </Paper>
        ) : loading && orders.length === 0 ? (
          <Paper sx={{ p: 4, textAlign: 'center', flexShrink: 0 }}>
            <CircularProgress size={32} sx={{ mb: 2 }} />
            <Typography variant="body2" color="text.secondary">
              Loading orders…
            </Typography>
          </Paper>
        ) : orders.length === 0 ? (
          <Paper sx={{ p: { xs: 2, sm: 4 }, textAlign: 'center', flexShrink: 0 }}>
            <StorefrontIcon sx={{ fontSize: { xs: 36, sm: 48 }, color: 'text.secondary', mb: 2 }} />
            <Typography variant="body1" color="text.secondary" gutterBottom>
              No rows for {isAllStoresSelected ? 'any store' : (selectedStore?.name || 'this store')}.
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
              {emptyStoreDescription}
            </Typography>
            {(allowImport || allowCreate) && (
              <Stack direction="row" spacing={1} justifyContent="center" flexWrap="wrap" useFlexGap>
                {allowImport && (
                  <Button variant="outlined" size="small" startIcon={<UploadIcon />} onClick={() => setImportOpen(true)}>
                    Import CSV
                  </Button>
                )}
                {allowCreate && (
                  <Button variant="contained" size="small" startIcon={<AddIcon />} onClick={handleAddRow} disabled={creating || stores.length === 0}>
                    Add Row
                  </Button>
                )}
              </Stack>
            )}
          </Paper>
        ) : filteredOrders.length === 0 ? (
          <Paper sx={{ p: { xs: 2, sm: 4 }, textAlign: 'center', flexShrink: 0 }}>
            <Typography variant="body1" color="text.secondary" gutterBottom>
              {noFilteredResultsMessage}
            </Typography>
            <Button
              size="small"
              variant="outlined"
              sx={{ mt: 1 }}
              onClick={handleClearFilters}
            >
              Clear filters
            </Button>
          </Paper>
        ) : (
          <TableContainer component={Paper} sx={TABLE_SCROLL_SX}>
            <Table
              size="small"
              stickyHeader
              sx={{
                tableLayout: 'fixed',
                width: tableMinWidth,
                minWidth: tableMinWidth,
                '& td, & th': { whiteSpace: 'nowrap' },
              }}
            >
              <colgroup>
                {visibleFulfilmentColumns.map((column) => (
                  <col key={column.key} style={{ width: column.minWidth, minWidth: column.minWidth }} />
                ))}
              </colgroup>
              <TableHead>
                <TableRow>
                  {visibleSectionHeaders.map((section) => (
                    <TableCell
                      key={section.id}
                      colSpan={section.colspan}
                      align="center"
                      sx={{
                        ...SECTION_HEADER_SX,
                        backgroundColor: section.bgcolor,
                        color: '#334155',
                        position: 'sticky',
                        top: 0,
                        zIndex: 3,
                      }}
                    >
                      {section.label}
                    </TableCell>
                  ))}
                </TableRow>
                <TableRow>
                  {visibleFulfilmentColumns.map((column) => (
                    <TableCell
                      key={column.key}
                      align={column.align || 'left'}
                      sortDirection={sortBy === column.key ? sortDir : false}
                      sx={getHeaderCellSx(column, theme)}
                    >
                      <TableSortLabel
                        active={sortBy === column.key}
                        direction={sortBy === column.key ? sortDir : 'asc'}
                        onClick={() => handleSort(column.key)}
                        sx={{
                          color: 'inherit !important',
                          width: '100%',
                          '& .MuiTableSortLabel-icon': {
                            color: 'inherit !important',
                            opacity: sortBy === column.key ? 1 : 0.45,
                          },
                        }}
                      >
                        {column.label}
                      </TableSortLabel>
                    </TableCell>
                  ))}
                </TableRow>
              </TableHead>
              <TableBody>
                {paginatedOrders.map((row, rowIndex) => {
                  const absoluteIndex = (page - 1) * ROWS_PER_PAGE + rowIndex;
                  const serialNumber = sortedOrders.length - absoluteIndex;
                  const rowSaving = isRowSaving(row._id);
                  const rowDeleting = Boolean(deletingIds[row._id]);
                  const storeLabel = row.storeName || storeNameById[String(row.store)] || '-';
                  const returnAssignedDate = formatAssignedDate(
                    isReturnLabelsSheet ? row.createdAt : returnedOrderIds.get(String(row._id))
                  );

                  return (
                    <TableRow
                      key={row._id}
                      hover
                      sx={{
                        '&:hover td': {
                          backgroundColor: theme.palette.action.selected,
                        },
                        opacity: rowDeleting ? 0.5 : 1,
                      }}
                    >
                      {visibleFulfilmentColumns.map((column) => (
                        <TableCell
                          key={column.key}
                          align={column.align || 'left'}
                          sx={getBodyCellSx(column, rowSaving, absoluteIndex, theme)}
                        >
                          {column.key === 'rowNum' ? (
                            <>
                            <EtsyRowNumberCell
                              serialNumber={serialNumber}
                              deleting={rowDeleting}
                              inlineActions
                              onDelete={allowDelete ? () => handleDeleteRow(row._id) : undefined}
                              extraActions={returnLabelsApiPath ? (
                                returnedOrderIds.has(String(row._id)) ? (
                                  <Chip
                                    label="Return"
                                    size="small"
                                    color="warning"
                                    clickable
                                    component={RouterLink}
                                    to={RETURN_LABELS_PAGE_PATH}
                                    sx={{ height: 20, fontSize: '0.6875rem', fontWeight: 600 }}
                                  />
                                ) : (
                                  <Typography
                                    component="button"
                                    type="button"
                                    variant="caption"
                                    disabled={Boolean(returningIds[row._id]) || rowDeleting}
                                    onClick={() => handleCreateReturnLabel(row._id)}
                                    sx={{
                                      border: 'none',
                                      background: 'none',
                                      color: 'warning.dark',
                                      cursor: returningIds[row._id] ? 'default' : 'pointer',
                                      p: 0,
                                      fontSize: '0.75rem',
                                      lineHeight: 1.43,
                                      textDecoration: 'underline',
                                      textTransform: 'lowercase',
                                    }}
                                  >
                                    {returningIds[row._id] ? '...' : 'return'}
                                  </Typography>
                                )
                              ) : null}
                            />
                            {returnAssignedDate && (
                              <Typography variant="caption" display="block" color="text.secondary">
                                Assigned {returnAssignedDate}
                              </Typography>
                            )}
                            </>
                          ) : column.key === 'storeName' ? (
                            <Typography variant="body2" fontWeight="medium" noWrap>
                              {storeLabel}
                            </Typography>
                          ) : (
                            <EtsyEditableCell
                              column={column}
                              value={row[column.key]}
                              saving={Boolean(savingCells[`${row._id}:${column.key}`])}
                              disabled={rowDeleting}
                              onSave={(value) => handleSaveCell(row._id, column.key, value)}
                              onCopy={column.copyable || column.key === 'address' ? handleCopyCell : undefined}
                            />
                          )}
                        </TableCell>
                      ))}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            {totalPages > 1 && (
              <Box sx={{ display: 'flex', justifyContent: 'center', py: 1.25, borderTop: '1px solid', borderColor: 'divider' }}>
                <Pagination
                  count={totalPages}
                  page={page}
                  onChange={(_event, nextPage) => setPage(nextPage)}
                  color="primary"
                  size="small"
                />
              </Box>
            )}
          </TableContainer>
        )}

        {allowImport && importOpen && (
          <Suspense fallback={null}>
            <EtsyOrderFulfilmentImportDialog
              open={importOpen}
              onClose={() => setImportOpen(false)}
              apiBasePath={apiBasePath}
              stores={stores}
              selectedStoreId={isSingleStoreSelected ? selectedStoreId : ''}
              onStoreChange={setSelectedStoreId}
              onImported={handleImported}
            />
          </Suspense>
        )}

        {allowCreate && (
          <Dialog
            open={addRowStoreOpen}
            onClose={creating ? undefined : () => setAddRowStoreOpen(false)}
            maxWidth="xs"
            fullWidth
          >
            <DialogTitle>Add Row</DialogTitle>
            <DialogContent>
              <TextField
                select
                label="Etsy Store"
                value={addRowStoreId}
                onChange={(e) => setAddRowStoreId(e.target.value)}
                fullWidth
                size="small"
                sx={{ mt: 1 }}
                disabled={creating}
              >
                {stores.map((store) => (
                  <MenuItem key={store._id} value={store._id}>
                    {store.name}
                  </MenuItem>
                ))}
              </TextField>
            </DialogContent>
            <DialogActions>
              <Button onClick={() => setAddRowStoreOpen(false)} disabled={creating}>Cancel</Button>
              <Button
                variant="contained"
                onClick={() => createOrderRow(addRowStoreId)}
                disabled={creating || !addRowStoreId}
                startIcon={creating ? <CircularProgress size={16} color="inherit" /> : <AddIcon />}
              >
                Add Row
              </Button>
            </DialogActions>
          </Dialog>
        )}

        <Snackbar
          open={snackbar.open}
          autoHideDuration={3000}
          onClose={() => setSnackbar((prev) => ({ ...prev, open: false }))}
          anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
        >
          <Alert
            severity={snackbar.severity}
            onClose={() => setSnackbar((prev) => ({ ...prev, open: false }))}
            sx={{ width: '100%' }}
          >
            {snackbar.message}
          </Alert>
        </Snackbar>
      </Box>
  );
}
