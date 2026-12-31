import React, { useEffect, useState, useRef } from 'react';
import {
  Box,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
  CircularProgress,
  Chip,
  Tooltip,
  IconButton,
  Stack,
  Divider,
  Button,
  Snackbar,
  Alert,
  Pagination,
  TextField,
  FormControl,
  FormControlLabel,
  InputLabel,
  Select,
  Menu,
  MenuItem,
  Popover,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Fade,
  Switch,
  Checkbox,
  TableSortLabel,
} from '@mui/material';
import LocalShippingIcon from '@mui/icons-material/LocalShipping';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import ExpandLessIcon from '@mui/icons-material/ExpandLess';
import EditIcon from '@mui/icons-material/Edit';
import AddIcon from '@mui/icons-material/Add';
import ChatIcon from '@mui/icons-material/Chat';
import InfoIcon from '@mui/icons-material/Info';
import CheckIcon from '@mui/icons-material/Check';
import CloseIcon from '@mui/icons-material/Close';
import RefreshIcon from '@mui/icons-material/Refresh';
import AttachFileIcon from '@mui/icons-material/AttachFile';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import api from '../../lib/api';
import ColumnSelector from '../../components/ColumnSelector';
import BuyerMessageSentIndicator from '../../components/BuyerMessageSentIndicator';
import ChatModal from '../../components/ChatModal';
import SectionCard from '../../components/SectionCard.jsx';
import { tableContainerSx, tableHeaderCellSx, tableBodyRowSx, yellowOutlinedButtonSx, yellowFilledButtonSx } from '../../theme/tableStyles.js';
import RemarkTemplateManagerModal from '../../components/RemarkTemplateManagerModal';
import RemarkUpdatedInfo, { remarkAuditFrom } from '../../components/RemarkUpdatedInfo';
import AwaitingReplyWarning, { useAwaitingReply } from '../../components/AwaitingReplyWarning';
import {
  findRemarkTemplateText,
  loadRemarkTemplates,
  remarkOptionsFromTemplates,
  withCurrentRemark,
  saveRemarkTemplates
} from '../../constants/remarkTemplates';
import AwaitingShipmentSkeleton from '../../components/skeletons/AwaitingShipmentSkeleton';
import { sortSellersByName } from '../../lib/sellersSort';

const ALL_COLUMNS = [
  { id: 'seller', label: 'Seller' },
  { id: 'orderId', label: 'Order ID' },
  { id: 'dateSold', label: 'Date Sold' },
  { id: 'shipBy', label: 'Ship By' },
  { id: 'deliveryDate', label: 'Delivery Date' },
  { id: 'productName', label: 'Product Name' },
  { id: 'buyerName', label: 'Buyer Name' },
  { id: 'shippingAddress', label: 'Shipping Address' },
  { id: 'marketplace', label: 'Marketplace' },
  { id: 'subtotal', label: 'Subtotal' },
  { id: 'shipping', label: 'Shipping' },
  { id: 'salesTax', label: 'Sales Tax' },
  { id: 'discount', label: 'Discount' },
  { id: 'transactionFees', label: 'Transaction Fees' },
  { id: 'adFeeGeneral', label: 'Ad Fee General' },
  { id: 'cancelStatus', label: 'Cancel Status' },
  { id: 'refunds', label: 'Refunds' },
  { id: 'refundItemAmount', label: 'Refund Item' },
  { id: 'refundTaxAmount', label: 'Refund Tax' },
  { id: 'refundTotalToBuyer', label: 'Refund Total' },
  { id: 'orderTotalAfterRefund', label: 'Order Total (After Refund)' },
  { id: 'orderEarnings', label: 'Order Earnings' },
  { id: 'trackingNumber', label: 'Tracking Number' },
  { id: 'manualTracking', label: 'Manual Tracking' },
  { id: 'trackingId', label: 'Tracking ID' },
  { id: 'zipcode', label: 'Zipcode' },
  { id: 'amazonAccount', label: 'Amazon Acc' },
  { id: 'arriving', label: 'Arriving' },
  { id: 'beforeTax', label: 'Before Tax' },
  { id: 'estimatedTax', label: 'Estimated Tax' },
  { id: 'azOrderId', label: 'Az OrderID' },
  { id: 'amazonRefund', label: 'Amazon Refund' },
  { id: 'cardName', label: 'Card Name' },
  { id: 'notes', label: 'Notes' },
  { id: 'messagingStatus', label: 'Messaging' },
  { id: 'buyerSla', label: 'Buyer SLA' },
  { id: 'remark', label: 'Remark' },
  { id: 'alreadyInUse', label: 'Already in use' }
];

/** Columns that support server/client sort (Grow: default Ship By oldest-first). */
const SORTABLE_COLUMN_IDS = new Set([
  'seller',
  'orderId',
  'dateSold',
  'shipBy',
  'deliveryDate',
  'marketplace',
  'productName',
  'arriving',
  'buyerSla',
]);

/** Today's calendar date in India (YYYY-MM-DD). */
function getTodayIstYmd() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function SortableHeaderCell({ field, label, sortBy, sortDir, onSort, sx }) {
  const active = sortBy === field;
  return (
    <TableCell
      sortDirection={active ? sortDir : false}
      sx={sx}
    >
      <TableSortLabel
        active={active}
        direction={active ? sortDir : 'asc'}
        onClick={() => onSort(field)}
        sx={{
          color: 'inherit !important',
          '& .MuiTableSortLabel-icon': { color: 'inherit !important' },
          '&.Mui-active': { color: 'inherit' },
          fontWeight: 700,
        }}
      >
        {label}
      </TableSortLabel>
    </TableCell>
  );
}

// Buyer SLA: same 24h reply-window logic as ConversationManagementPage, based on
// the last buyer/seller message timestamps the backend attaches per order.
const SLA_ONE_HOUR_MS = 60 * 60 * 1000;
const SLA_ONE_DAY_MS = 24 * SLA_ONE_HOUR_MS;

function slaParseTimeMs(value) {
  if (!value) return null;
  const ms = new Date(value).getTime();
  return Number.isNaN(ms) ? null : ms;
}

function slaFormatElapsed(ms) {
  if (ms < SLA_ONE_HOUR_MS) return '<1 hr';
  if (ms < SLA_ONE_DAY_MS) return `${Math.floor(ms / SLA_ONE_HOUR_MS)} hr(s)`;
  return `${Math.floor(ms / SLA_ONE_DAY_MS)} day(s)`;
}

function getBuyerSlaLabel(order, nowMs) {
  const buyerMs = slaParseTimeMs(order.lastBuyerMessageAt);
  const sellerMs = slaParseTimeMs(order.lastSellerMessageAt);

  if (!buyerMs) return { label: 'No buyer message', color: 'default' };

  if (sellerMs && sellerMs >= buyerMs) {
    return { label: `Replied ${slaFormatElapsed(nowMs - sellerMs)} ago`, color: 'success' };
  }

  const remainingMs = SLA_ONE_DAY_MS - (nowMs - buyerMs);
  if (remainingMs > 0) {
    return { label: `${slaFormatElapsed(remainingMs)} left`, color: 'warning' };
  }

  return { label: `Overdue ${slaFormatElapsed(Math.abs(remainingMs))}`, color: 'error' };
}

function getTrackingIdValue(order) {
  return String(order?.notes || '').trim();
}

function detectTrackingCarrier(trackingNumber) {
  if (!trackingNumber) return null;
  const cleanNumber = trackingNumber.trim().toUpperCase();
  if (/^[358]\d{11}$/.test(cleanNumber)) return 'FEDEX';
  if (cleanNumber.startsWith('9')) return 'USPS';
  if (cleanNumber.startsWith('1Z')) return 'UPS';
  if (cleanNumber.startsWith('8')) return 'FEDEX';
  if (cleanNumber.startsWith('3')) return 'AUSTRALIA_POST';
  if (cleanNumber.startsWith('1')) return 'TNT_AUSTRALIA';
  return null;
}

// Helper to get unique item IDs from order
function getUniqueItemIds(order) {
  if (!order.lineItems || order.lineItems.length === 0) return [];
  const uniqueIds = [...new Set(order.lineItems.map(item => item.legacyItemId).filter(Boolean))];
  return uniqueIds;
}

// Helper to check if order has multiple different items
function hasMultipleItems(order) {
  const uniqueIds = getUniqueItemIds(order);
  return uniqueIds.length > 1;
}

function ManualTrackingCell({ order, onSaved, onCopy, onNotify }) {
  const [anchorEl, setAnchorEl] = useState(null);
  const [value, setValue] = useState(order.manualTrackingNumber || '');
  const [carrier, setCarrier] = useState('USPS');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [uploadMode, setUploadMode] = useState('bulk'); // 'bulk' or 'individual'
  const [individualTracking, setIndividualTracking] = useState({}); // { itemId: { trackingNumber, carrier } }

  const uniqueItemIds = getUniqueItemIds(order);
  const multipleItems = uniqueItemIds.length > 1;

  // Sync state when order changes, but only if not currently editing
  useEffect(() => {
    if (!anchorEl) {
      setValue(order.manualTrackingNumber || '');
      // Initialize individual tracking for each item with carrier
      if (multipleItems) {
        const tracking = {};
        uniqueItemIds.forEach(itemId => {
          tracking[itemId] = {
            trackingNumber: order.manualTrackingNumber || '',
            carrier: 'USPS'
          };
        });
        setIndividualTracking(tracking);
      }
    }
  }, [order.manualTrackingNumber, anchorEl, multipleItems, uniqueItemIds]);

  const handleClick = (event) => {
    setAnchorEl(event.currentTarget);
    setError('');
  };

  const handleClose = () => {
    setAnchorEl(null);
    setError('');
    // Reset value on close if not saved
    setValue(order.manualTrackingNumber || '');
    setCarrier('USPS');
    setUploadMode('bulk');
    setIndividualTracking({});
  };

  const open = Boolean(anchorEl);
  const id = open ? `manual-tracking-popover-${order._id}` : undefined;

  const save = async () => {
    // Validate based on upload mode
    if (uploadMode === 'bulk') {
      if (!value.trim()) {
        setError('Tracking number is required');
        return;
      }
    } else {
      // Check if all individual tracking numbers are filled
      const allFilled = uniqueItemIds.every(itemId => {
        const tracking = individualTracking[itemId];
        return tracking?.trackingNumber?.trim();
      });
      if (!allFilled) {
        setError('Please provide tracking for all items');
        return;
      }
    }

    setSaving(true);
    setError('');

    try {
      if (uploadMode === 'bulk' || !multipleItems) {
        // Upload single tracking for all items
        const { data } = await api.post(`/ebay/orders/${order._id}/upload-tracking`, {
          trackingNumber: value.trim(),
          shippingCarrier: carrier
        });

        if (data?.success && data?.alreadyShipped) {
          onSaved(data.trackingNumber || value.trim());
          handleClose();
          onNotify?.('warning', data.message || 'Order was already shipped on eBay');
        } else if (data?.success) {
          onSaved(value.trim());
          handleClose();
          onNotify?.('success', `✅ Tracking uploaded via ${carrier}!`);
        } else {
          setError('Failed to upload');
          onNotify?.('error', 'Failed to upload tracking to eBay');
        }
      } else {
        // Upload individual tracking for each item with their own carriers
        const trackingData = uniqueItemIds.map(itemId => ({
          itemId,
          trackingNumber: individualTracking[itemId].trackingNumber,
          carrier: individualTracking[itemId].carrier
        }));

        const { data } = await api.post(`/ebay/orders/${order._id}/upload-tracking-multiple`, {
          trackingData
        });

        if (data?.success) {
          onSaved(individualTracking[uniqueItemIds[0]].trackingNumber); // Save first one for display
          handleClose();
          onNotify?.('success', `✅ ${uniqueItemIds.length} tracking numbers uploaded!`);
        } else {
          setError('Failed to upload');
          onNotify?.('error', 'Failed to upload tracking to eBay');
        }
      }
    } catch (e) {
      const errorMsg = e?.response?.data?.error || 'Upload failed';
      // Check for error types to give better feedback
      if (e?.response?.data?.errorType === 'TRACKING_NOT_APPLIED') {
        setError('Verification Failed: Tracking not found on order.');
      } else {
        setError(errorMsg);
      }
      onNotify?.('error', `Failed: ${errorMsg}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      {/* VIEW MODE */}
      <Stack direction="row" alignItems="center" spacing={1}>
        {order.manualTrackingNumber ? (
          <>
            <Typography variant="body2" sx={{ fontFamily: 'monospace' }}>
              {order.manualTrackingNumber}
            </Typography>
            <IconButton
              size="small"
              onClick={() => onCopy?.(order.manualTrackingNumber)}
              aria-label="copy tracking"
            >
              <ContentCopyIcon fontSize="small" sx={{ fontSize: 14 }} />
            </IconButton>
            <IconButton size="small" onClick={handleClick} aria-label="edit tracking">
              <EditIcon fontSize="small" sx={{ fontSize: 16 }} />
            </IconButton>
          </>
        ) : (
          <Button
            size="small"
            startIcon={<AddIcon />}
            onClick={handleClick}
            sx={{ textTransform: 'none', color: 'text.secondary', fontWeight: 400 }}
          >
            Add Tracking
          </Button>
        )}
      </Stack>

      {/* EDIT POPOVER */}
      <Popover
        id={id}
        open={open}
        anchorEl={anchorEl}
        onClose={handleClose}
        anchorOrigin={{
          vertical: 'bottom',
          horizontal: 'left',
        }}
        transformOrigin={{
          vertical: 'top',
          horizontal: 'left',
        }}
        PaperProps={{
          sx: { p: 2, width: multipleItems && uploadMode === 'individual' ? 550 : 320, mt: 1 }
        }}
      >
        <Typography variant="subtitle2" sx={{ mb: 2, fontWeight: 600 }}>
          Upload Tracking to eBay
        </Typography>

        {/* Show upload mode selector if multiple different items */}
        {multipleItems && (
          <Box sx={{ mb: 2, p: 1.5, bgcolor: 'info.lighter', borderRadius: 1, border: '1px solid', borderColor: 'info.main' }}>
            <Typography variant="caption" color="info.main" sx={{ fontWeight: 600, display: 'block', mb: 1 }}>
              This order has {uniqueItemIds.length} different items
            </Typography>
            <Stack direction="row" spacing={1}>
              <Button
                size="small"
                variant={uploadMode === 'bulk' ? 'contained' : 'outlined'}
                onClick={() => setUploadMode('bulk')}
                sx={{ flex: 1, textTransform: 'none' }}
              >
                Same for All
              </Button>
              <Button
                size="small"
                variant={uploadMode === 'individual' ? 'contained' : 'outlined'}
                onClick={() => setUploadMode('individual')}
                sx={{ flex: 1, textTransform: 'none' }}
              >
                Separate Tracking
              </Button>
            </Stack>
          </Box>
        )}

        <Stack spacing={2}>
          {uploadMode === 'bulk' || !multipleItems ? (
            // Single tracking number for all items
            <TextField
              label="Tracking Number"
              variant="outlined"
              size="small"
              fullWidth
              value={value}
              onChange={(e) => {
                const newValue = e.target.value;
                setValue(newValue);
                const detected = detectTrackingCarrier(newValue);
                if (detected) setCarrier(detected);
              }}
              autoFocus
              placeholder="e.g. 9400..."
            />
          ) : (
            // Individual tracking for each item
            <Stack spacing={1.5}>
              {uniqueItemIds.map((itemId, idx) => {
                const item = order.lineItems.find(li => li.legacyItemId === itemId);
                return (
                  <Box key={itemId}>
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 0.5, fontWeight: 600 }}>
                      Item {idx + 1}: {item?.title?.substring(0, 40)}...
                    </Typography>
                    <Stack direction="row" spacing={1}>
                      <TextField
                        label={`Tracking #${idx + 1}`}
                        variant="outlined"
                        size="small"
                        fullWidth
                        value={individualTracking[itemId]?.trackingNumber || ''}
                        onChange={(e) => {
                          const newValue = e.target.value;
                          const detected = detectTrackingCarrier(newValue);
                          setIndividualTracking(prev => ({
                            ...prev,
                            [itemId]: {
                              ...prev[itemId],
                              trackingNumber: newValue,
                              ...(detected ? { carrier: detected } : {})
                            }
                          }));
                        }}
                        placeholder="e.g. 9400..."
                      />
                      <FormControl size="small" sx={{ minWidth: 120 }}>
                        <InputLabel>Carrier</InputLabel>
                        <Select
                          value={individualTracking[itemId]?.carrier || 'USPS'}
                          label="Carrier"
                          onChange={(e) => setIndividualTracking(prev => ({
                            ...prev,
                            [itemId]: {
                              ...prev[itemId],
                              carrier: e.target.value
                            }
                          }))}
                        >
                          <MenuItem value="USPS">USPS</MenuItem>
                          <MenuItem value="UPS">UPS</MenuItem>
                          <MenuItem value="FEDEX">FedEx</MenuItem>
                          <MenuItem value="DHL">DHL</MenuItem>
                          <MenuItem value="AUSTRALIA_POST">Australia Post</MenuItem>
                          <MenuItem value="AUSTRALIA_POST_GLOBAL">Australia Post Global</MenuItem>
                          <MenuItem value="ARAMEX_AUSTRALIA">Aramex Australia</MenuItem>
                          <MenuItem value="TNT_AUSTRALIA">TNT Australia</MenuItem>
                          <MenuItem value="OTHER">Other</MenuItem>
                        </Select>
                      </FormControl>
                    </Stack>
                  </Box>
                );
              })}
            </Stack>
          )}

          {/* Only show global carrier selector in bulk mode */}
          {(uploadMode === 'bulk' || !multipleItems) && (
            <FormControl size="small" fullWidth>
              <InputLabel>Carrier</InputLabel>
              <Select
                value={carrier}
                label="Carrier"
                onChange={(e) => setCarrier(e.target.value)}
              >
                <MenuItem value="USPS">USPS</MenuItem>
                <MenuItem value="UPS">UPS</MenuItem>
                <MenuItem value="FEDEX">FedEx</MenuItem>
                <MenuItem value="DHL">DHL</MenuItem>
                <MenuItem value="AUSTRALIA_POST">Australia Post</MenuItem>
                <MenuItem value="AUSTRALIA_POST_GLOBAL">Australia Post Global</MenuItem>
                <MenuItem value="ARAMEX_AUSTRALIA">Aramex Australia</MenuItem>
                <MenuItem value="TNT_AUSTRALIA">TNT Australia</MenuItem>
                <MenuItem value="OTHER">Other</MenuItem>
              </Select>
            </FormControl>
          )}

          {error && (
            <Alert severity="error" sx={{ fontSize: '0.75rem', py: 0 }}>
              {error}
            </Alert>
          )}

          <Stack direction="row" spacing={1} justifyContent="flex-end" sx={{ pt: 1 }}>
            <Button onClick={handleClose} disabled={saving} size="small" color="inherit">
              Cancel
            </Button>
            <Button
              onClick={save}
              disabled={saving || !value.trim()}
              variant="contained"
              size="small"
              disableElevation
            >
              {saving ? 'Uploading...' : 'Upload'}
            </Button>
          </Stack>
        </Stack>
      </Popover>
    </div>
  );
}

export default function AwaitingShipmentPage() {
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 60 * 1000);
    return () => clearInterval(timer);
  }, []);
  const [expandedShipping, setExpandedShipping] = useState({});
  const [snack, setSnack] = useState({ open: false, message: '', severity: 'success' });
  const [selectedOrderForMessage, setSelectedOrderForMessage] = useState(null);
  const [remarkConfirmOpen, setRemarkConfirmOpen] = useState(false);
  const [pendingRemarkUpdate, setPendingRemarkUpdate] = useState(null); // { orderId, remarkValue, order }
  const [sendingRemarkMessage, setSendingRemarkMessage] = useState(false);
  const [editableRemarkMessage, setEditableRemarkMessage] = useState('');
  const [remarkAttachments, setRemarkAttachments] = useState([]);
  const fileInputRefRemark = useRef(null);
  // Unanswered buyer message for the order in the open remark dialog, if any
  const remarkBuyerWaiting = useAwaitingReply(remarkConfirmOpen ? pendingRemarkUpdate?.order : null);
  const [remarkTemplates, setRemarkTemplates] = useState([]);
  const [manageRemarkTemplatesOpen, setManageRemarkTemplatesOpen] = useState(false);

  // Arrival Date Editing State
  const [editingArrivalDate, setEditingArrivalDate] = useState({});
  const [savingArrivalDateId, setSavingArrivalDateId] = useState(null);

  // Ship By Date Fetch State
  const [fetchingShipByDateIds, setFetchingShipByDateIds] = useState(new Set());

  // Pagination State
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalOrders, setTotalOrders] = useState(0);

  // Filter State
  const [sellers, setSellers] = useState([]);
  const [selectedSeller, setSelectedSeller] = useState('');
  const [searchOrderId, setSearchOrderId] = useState('');
  const [searchBuyerName, setSearchBuyerName] = useState('');
  const [searchMarketplace, setSearchMarketplace] = useState('');
  const [shipByDate, setShipByDate] = useState('');
  /** When 'IST', ship-by filter uses India calendar day (matches red "today" highlight). */
  const [shipByDateTz, setShipByDateTz] = useState('');
  const [dateSold, setDateSold] = useState('');
  const [arrivalDateFrom, setArrivalDateFrom] = useState('');
  const [arrivalDateTo, setArrivalDateTo] = useState('');
  const [excludeClient, setExcludeClient] = useState(true);
  const [amazonAccounts, setAmazonAccounts] = useState([]);
  const [selectedAmazonAccount, setSelectedAmazonAccount] = useState('');
  const [selectedRemark, setSelectedRemark] = useState(''); // Filter by remark
  // Grow default column: Ship By; UI default: newest first
  const [sortBy, setSortBy] = useState('shipBy');
  const [sortDir, setSortDir] = useState('desc');

  const [visibleColumns, setVisibleColumns] = useState([
    'seller', 'orderId', 'marketplace', 'dateSold', 'shipBy', 'deliveryDate', 'productName', 'buyerName', 'shippingAddress', 'trackingNumber', 'trackingId', 'arriving', 'notes'
  ]); // Default specific to Awaiting Shipment needs, or use ALL_COLUMNS.map(c => c.id)
  const [selectedOrderIds, setSelectedOrderIds] = useState([]);
  const [bulkTrackingUploading, setBulkTrackingUploading] = useState(false);
  const [trackingUploadErrors, setTrackingUploadErrors] = useState({}); // { [orderId]: message }

  // Add-to-Refunds menu (same feature permission as All Orders)
  const [refundMenu, setRefundMenu] = useState({ anchorEl: null, order: null });
  const [canAddRefund, setCanAddRefund] = useState(false);

  useEffect(() => {
    api.get('/feature-permissions/refunds.addFromFulfillment/check')
      .then(({ data }) => setCanAddRefund(Boolean(data?.allowed)))
      .catch(() => setCanAddRefund(false));
  }, []);

  const handleAddToRefund = async (type) => {
    const order = refundMenu.order;
    setRefundMenu({ anchorEl: null, order: null });
    if (!order) return;
    const label = type === 'inr' ? 'INR' : 'Return';
    try {
      const { data } = await api.post('/refunds', { orderId: order._id, type });
      showSnack(data.created ? 'success' : 'info', data.created
        ? `Order ${order.orderId} added to Refunds (${label})`
        : `Order ${order.orderId} is already in Refunds (${label})`);
    } catch (err) {
      showSnack('error', err?.response?.data?.error || 'Failed to add order to Refunds');
    }
  };

  const formatCurrency = (value) => {
    if (value === null || value === undefined || value === '') return '-';
    const num = Number(value);
    if (Number.isNaN(num)) return '-';
    return `$${num.toFixed(2)}`;
  };

  // Debounced Values
  const [debouncedOrderId, setDebouncedOrderId] = useState('');
  const [debouncedBuyerName, setDebouncedBuyerName] = useState('');

  // REF: To prevent unnecessary re-fetches
  const lastFetchedParams = useRef('');

  const visibleOrderIds = orders.map((order) => order._id).filter(Boolean);
  const selectedVisibleCount = visibleOrderIds.filter((id) => selectedOrderIds.includes(id)).length;
  const allVisibleSelected = visibleOrderIds.length > 0 && selectedVisibleCount === visibleOrderIds.length;
  const someVisibleSelected = selectedVisibleCount > 0 && !allVisibleSelected;
  const selectedOrders = orders.filter((order) => selectedOrderIds.includes(order._id));
  const selectedOrdersReadyForBulkTracking = selectedOrders.filter((order) => {
    const trackingIdValue = getTrackingIdValue(order);
    return trackingIdValue && trackingIdValue !== String(order.trackingNumber || '').trim();
  });

  // 1. Fetch Sellers on Mount
  useEffect(() => {
    const loadSellers = async () => {
      try {
        const { data } = await api.get('/sellers/all');
        setSellers(sortSellersByName(data || []));
      } catch (e) {
        console.error("Failed to load sellers", e);
      }
    };
    loadSellers();
  }, []);

  // Fetch Amazon Accounts on Mount
  useEffect(() => {
    const loadAmazonAccounts = async () => {
      try {
        const { data } = await api.get('/amazon-accounts');
        setAmazonAccounts(data || []);
      } catch (e) {
        console.error('Failed to load Amazon accounts', e);
      }
    };
    loadAmazonAccounts();
  }, []);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      const templates = await loadRemarkTemplates();
      if (mounted) setRemarkTemplates(templates);
    };
    load();
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    setSelectedOrderIds((prev) => prev.filter((id) => orders.some((order) => order._id === id)));
  }, [orders]);

  // 2. Debounce Logic
  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedOrderId(searchOrderId);
      if (searchOrderId !== debouncedOrderId) setPage(1);
    }, 500);
    return () => clearTimeout(handler);
    // eslint-disable-next-line
  }, [searchOrderId]);

  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedBuyerName(searchBuyerName);
      if (searchBuyerName !== debouncedBuyerName) setPage(1);
    }, 500);
    return () => clearTimeout(handler);
    // eslint-disable-next-line
  }, [searchBuyerName]);

  // 3. Main Fetch Effect
  useEffect(() => {
    fetchAwaitingOrders();
    // eslint-disable-next-line
  }, [page, debouncedOrderId, debouncedBuyerName, selectedSeller, searchMarketplace, shipByDate, shipByDateTz, dateSold, arrivalDateFrom, arrivalDateTo, excludeClient, selectedAmazonAccount, selectedRemark, sortBy, sortDir]);

  // Handlers
  const handleSellerChange = (e) => {
    setSelectedSeller(e.target.value);
    setPage(1);
  };

  const handleSort = (field) => {
    if (!SORTABLE_COLUMN_IDS.has(field)) return;
    if (sortBy === field) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(field);
      // Ship By defaults to newest first; other date fields keep oldest first
      setSortDir(field === 'shipBy' ? 'desc' : 'asc');
    }
    setPage(1);
  };

  const handleToggleShipBySort = () => {
    setSortBy('shipBy');
    setSortDir((prev) => (sortBy === 'shipBy' && prev === 'desc' ? 'asc' : 'desc'));
    setPage(1);
  };

  const handleShipByTodayIst = () => {
    const todayIst = getTodayIstYmd();
    // Toggle off if already filtering today IST
    if (shipByDate === todayIst && shipByDateTz === 'IST') {
      setShipByDate('');
      setShipByDateTz('');
    } else {
      setShipByDate(todayIst);
      setShipByDateTz('IST');
    }
    setPage(1);
  };

  const handleArrivingToday = () => {
    const todayIst = getTodayIstYmd();
    if (arrivalDateFrom === todayIst && arrivalDateTo === todayIst) {
      setArrivalDateFrom('');
      setArrivalDateTo('');
    } else {
      setArrivalDateFrom(todayIst);
      setArrivalDateTo(todayIst);
    }
    setPage(1);
  };

  const handleClearFilters = () => {
    setSearchOrderId('');
    setSearchBuyerName('');
    setDebouncedOrderId('');
    setDebouncedBuyerName('');
    setSelectedSeller('');
    setSearchMarketplace('');
    setShipByDate('');
    setShipByDateTz('');
    setDateSold('');
    setArrivalDateFrom('');
    setArrivalDateTo('');
    setExcludeClient(true);
    setSelectedAmazonAccount('');
    setSelectedRemark('');
    setSortBy('shipBy');
    setSortDir('desc');
    setPage(1);
  };

  const handleToggleOrderSelection = (orderId) => {
    setSelectedOrderIds((prev) => (
      prev.includes(orderId)
        ? prev.filter((id) => id !== orderId)
        : [...prev, orderId]
    ));
  };

  const handleToggleSelectAllVisible = (event) => {
    const checked = event.target.checked;
    setSelectedOrderIds((prev) => {
      if (checked) {
        return [...new Set([...prev, ...visibleOrderIds])];
      }
      return prev.filter((id) => !visibleOrderIds.includes(id));
    });
  };

  const handleBulkTrackingUpload = async () => {
    const selectedCount = selectedOrders.length;
    if (!selectedCount) return;

    const readyOrders = selectedOrders
      .map((order) => ({ order, trackingIdValue: getTrackingIdValue(order) }))
      .filter(({ order, trackingIdValue }) => trackingIdValue && trackingIdValue !== String(order.trackingNumber || '').trim());

    if (!readyOrders.length) {
      showSnack('warning', 'Selected rows do not have a usable Tracking ID to copy');
      return;
    }

    setBulkTrackingUploading(true);

    try {
      const results = await Promise.allSettled(
        readyOrders.map(({ order, trackingIdValue }) => {
          const detectedCarrier = detectTrackingCarrier(trackingIdValue) || 'USPS';
          return api.post(`/ebay/orders/${order._id}/upload-tracking`, {
            trackingNumber: trackingIdValue,
            shippingCarrier: detectedCarrier,
          });
        })
      );

      const nextUploadedTracking = new Map();
      let successCount = 0;
      let failedCount = 0;
      let duplicateCount = 0;
      let alreadyShippedCount = 0;
      const nextTrackingErrors = {};

      results.forEach((result, index) => {
        const { order, trackingIdValue } = readyOrders[index];
        if (result.status === 'fulfilled' && result.value?.data?.success) {
          const data = result.value.data;
          nextUploadedTracking.set(order._id, (data.alreadyShipped && data.trackingNumber) || trackingIdValue);
          if (data.alreadyShipped) alreadyShippedCount += 1;
          successCount += 1;
        } else {
          failedCount += 1;
          const responseData = result.reason?.response?.data;
          if (responseData?.errorType === 'DUPLICATE_TRACKING' || responseData?.errorType === 'TRACKING_NOT_APPLIED') {
            duplicateCount += 1;
            nextTrackingErrors[order._id] = `Tracking "${trackingIdValue}" is already used - rejected by eBay`;
          } else {
            nextTrackingErrors[order._id] = responseData?.error || 'Tracking upload failed';
          }
        }
      });

      if (nextUploadedTracking.size > 0) {
        setOrders((prev) => prev.map((order) => (
          nextUploadedTracking.has(order._id)
            ? {
                ...order,
                manualTrackingNumber: nextUploadedTracking.get(order._id),
                trackingNumber: nextUploadedTracking.get(order._id),
                orderFulfillmentStatus: 'FULFILLED',
              }
            : order
        )));
      }

      // Clear stale errors for rows that just succeeded, and record new failures
      setTrackingUploadErrors((prev) => {
        const next = { ...prev, ...nextTrackingErrors };
        nextUploadedTracking.forEach((_, orderId) => { delete next[orderId]; });
        return next;
      });

      const skippedCount = selectedCount - readyOrders.length;
      setSelectedOrderIds([]);

      if (successCount > 0 && failedCount === 0) {
        const skippedSuffix = skippedCount > 0 ? `, ${skippedCount} skipped` : '';
        const alreadySuffix = alreadyShippedCount > 0 ? ` (${alreadyShippedCount} already shipped on eBay, synced existing tracking)` : '';
        showSnack(alreadyShippedCount > 0 ? 'warning' : 'success', `Tracking uploaded to eBay for ${successCount} row(s)${alreadySuffix}${skippedSuffix}`);
        return;
      }

      const duplicateSuffix = duplicateCount > 0 ? ` (${duplicateCount} already used - rejected by eBay)` : '';

      if (successCount > 0) {
        const skippedSuffix = skippedCount > 0 ? `, ${skippedCount} skipped` : '';
        showSnack('warning', `Uploaded ${successCount} row(s), ${failedCount} failed${duplicateSuffix}${skippedSuffix}`);
        return;
      }

      showSnack('error', `Bulk Tracking Upload to eBay failed for all selected rows${duplicateSuffix}`);
    } catch (error) {
      showSnack('error', error?.response?.data?.error || 'Bulk Tracking Upload to eBay failed');
    } finally {
      setBulkTrackingUploading(false);
    }
  };


  async function fetchAwaitingOrders() {
    setError('');

    // Build Params Object
    const params = {
      awaitingShipment: true,
      page: page,
      limit: 50,
      sortBy,
      sortDir,
    };

    if (debouncedOrderId) params.searchOrderId = debouncedOrderId;
    if (debouncedBuyerName) params.searchBuyerName = debouncedBuyerName;
    if (selectedSeller) params.sellerId = selectedSeller;
    if (searchMarketplace) params.searchMarketplace = searchMarketplace;
    if (shipByDate) params.shipByDate = shipByDate;
    if (shipByDate && shipByDateTz) params.shipByDateTz = shipByDateTz;
    if (dateSold) params.dateSold = dateSold;
    if (arrivalDateFrom) params.arrivalDateFrom = arrivalDateFrom;
    if (arrivalDateTo) params.arrivalDateTo = arrivalDateTo;
    params.excludeClient = excludeClient;
    if (selectedAmazonAccount) params.amazonAccount = selectedAmazonAccount;
    if (selectedRemark) params.remark = selectedRemark;

    // SMART CHECK: If params haven't changed since last fetch, STOP.
    const paramsString = JSON.stringify(params);
    if (paramsString === lastFetchedParams.current) {
      return; // Skip fetch, prevent loading spinner
    }
    lastFetchedParams.current = paramsString;

    try {
      setLoading(true);

      const { data } = await api.get('/ebay/stored-orders', { params });

      let nextOrders = data?.orders || [];
      // Buyer SLA is enriched after the DB query — sort the current page locally.
      if (sortBy === 'buyerSla') {
        const dir = sortDir === 'desc' ? -1 : 1;
        const rank = (order) => {
          const buyerMs = slaParseTimeMs(order.lastBuyerMessageAt);
          const sellerMs = slaParseTimeMs(order.lastSellerMessageAt);
          if (!buyerMs) return Number.POSITIVE_INFINITY;
          if (sellerMs && sellerMs >= buyerMs) return Number.POSITIVE_INFINITY - 1;
          return Date.now() - buyerMs;
        };
        nextOrders = [...nextOrders].sort((a, b) => (rank(a) - rank(b)) * dir);
      }

      setOrders(nextOrders);

      if (data?.pagination) {
        setTotalPages(data.pagination.totalPages);
        setTotalOrders(data.pagination.totalOrders);
      }
    } catch (e) {
      setError(e?.response?.data?.error || 'Failed to load awaiting shipment orders');
    } finally {
      setLoading(false);
    }
  }

  const handleCopy = (text) => {
    if (!text || text === '-') return;
    if (navigator?.clipboard?.writeText) {
      navigator.clipboard.writeText(text);
    }
  };

  const showSnack = (severity, message) => {
    setSnack({ open: true, severity, message });
    setTimeout(() => setSnack(prev => ({ ...prev, open: false })), 2500);
  };

  const handleSaveRemarkTemplates = async (nextTemplates) => {
    try {
      const savedTemplates = await saveRemarkTemplates(nextTemplates);
      setRemarkTemplates(savedTemplates);
      showSnack('success', 'Remark templates saved');
    } catch (error) {
      showSnack('error', error?.response?.data?.error || 'Failed to save remark templates');
    }
  };

  const handleOpenMessageDialog = (order) => {
    setSelectedOrderForMessage(order);
  };

  const handleMessageSent = (messageData) => {
    const payloadOrderId = String(messageData?.orderId || '').trim();
    const payloadBuyer = String(messageData?.buyerUsername || '').trim();
    const payloadItemId = String(messageData?.itemId || '').trim();
    const sentAt = new Date().toISOString();

    const patchOrder = (order) => {
      const rowOrderIds = [order?.orderId, order?.legacyOrderId]
        .map((value) => String(value || '').trim())
        .filter(Boolean);
      const rowBuyer = String(order?.buyer?.username || order?.buyerUsername || '').trim();
      const rowItem = String(order?.itemNumber || order?.lineItems?.[0]?.legacyItemId || '').trim();
      const isMatch = payloadOrderId
        ? rowOrderIds.includes(payloadOrderId)
        : Boolean(payloadBuyer && payloadItemId && rowBuyer === payloadBuyer && rowItem === payloadItemId);

      return isMatch
        ? { ...order, hasUnreadBuyerMessage: false, messageUnreadCount: 0, lastSellerMessageAt: sentAt }
        : order;
    };

    setOrders((prev) => prev.map(patchOrder));
    setSelectedOrderForMessage((prev) => (prev ? patchOrder(prev) : prev));
  };

  const handleCloseMessageDialog = () => {
    setSelectedOrderForMessage(null);
  };

  const replaceTemplateVariables = (template, order) => {
    const buyerFullName = order?.buyer?.buyerRegistrationAddress?.fullName || order?.buyerUsername || 'Customer';
    const buyerFirstName = buyerFullName.split(' ')[0] || 'Customer';
    return template
      .replace(/\{\{buyer_first_name\}\}/g, buyerFirstName)
      .replace(/\{\{buyer_name\}\}/g, buyerFullName)
      .replace(/\{\{item_title\}\}|\{title\}/gi, order?.lineItems?.[0]?.title || order?.productName || 'item')
      .replace(/\{\{order_id\}\}/g, order?.orderId || '');
  };

  // "Shipped" only: add expected delivery date (Arriving date + 1 day) to the message
  const addShippedDeliveryDate = (text, remarkValue, order) => {
    if (!text || String(remarkValue || '').trim().toLowerCase() !== 'shipped') return text;
    const raw = String(order?.arrivingDate || '').trim();
    let y;
    let m;
    let d;
    let match = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (match) {
      [, y, m, d] = match;
    } else if ((match = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/))) {
      [, d, m, y] = match;
    } else {
      return text;
    }
    const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d) + 1));
    if (Number.isNaN(date.getTime())) return text;
    const formatted = date.toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC'
    });
    return text.replace(
      /Your order has been shipped\./i,
      `Your order has been shipped and expected to be delivered by ${formatted}.`
    );
  };

  const applyRemarkUpdateOnly = async (orderId, remarkValue) => {
    try {
      const normalizedRemark = remarkValue && String(remarkValue).trim().toLowerCase() !== 'select'
        ? String(remarkValue).trim()
        : null;
      const { data } = await api.patch(`/ebay/orders/${orderId}/manual-fields`, { remark: normalizedRemark });
      setOrders(prev => prev.map(o => (o._id === orderId ? { ...o, remark: normalizedRemark, ...remarkAuditFrom(data?.order) } : o)));
      return true;
    } catch (err) {
      showSnack('error', err?.response?.data?.error || 'Failed to update remark');
      return false;
    }
  };

  const sendAutoMessageForRemark = async (order, remarkValue) => {
    const template = findRemarkTemplateText(remarkTemplates, remarkValue);
    if (!template) return false;

    const messageBody = addShippedDeliveryDate(replaceTemplateVariables(template, order), remarkValue, order);
    await api.post('/ebay/send-message', {
      orderId: order.orderId,
      buyerUsername: order.buyer?.username || order.buyerUsername,
      itemId: order.itemNumber || order.lineItems?.[0]?.legacyItemId,
      body: messageBody,
      subject: `Regarding Order #${order.orderId}`,
      // Tagged as a remark template, so it isn't taken for a reply to the buyer.
      sentVia: 'remark',
      remarkTemplate: remarkValue
    });
    return true;
  };

  const handleConfirmRemarkMessage = async () => {
    if (!pendingRemarkUpdate) return;
    const { orderId, remarkValue, order } = pendingRemarkUpdate;
    setSendingRemarkMessage(true);
    try {
      const mediaUrls = remarkAttachments.map((a) => a.url);
      const res = await api.post('/ebay/send-message', {
        orderId: order.orderId || order.legacyOrderId || order._id,
        buyerUsername: order.buyer?.username || order.buyerUsername || 'eBay Buyer',
        itemId: order.itemId || order.itemNumber || order.lineItems?.[0]?.legacyItemId,
        sellerId: order.sellerId || order.seller?._id,
        conversationId: null,
        body: editableRemarkMessage,
        mediaUrls: mediaUrls.length > 0 ? mediaUrls : [],
        // Tagged as a remark template, so it isn't taken for a reply to the buyer.
        sentVia: 'remark',
        remarkTemplate: remarkValue
      });
      const updated = await applyRemarkUpdateOnly(orderId, remarkValue);
      // As the Fulfillment Dashboard does: the order shows its remark message went out.
      api.patch(`/ebay/orders/${orderId}/manual-fields`, { remarkMessageSent: true })
        .then(() => setOrders((prev) => prev.map((o) => (o._id === orderId ? { ...o, remarkMessageSent: true } : o))))
        .catch((err) => console.warn('Remark message sent, but not marked as sent:', err?.message));
      if (updated) {
        showSnack('success', `✅ Remark updated to "${remarkValue}" and message sent`);
      }
    } catch (err) {
      showSnack('error', err?.response?.data?.error || 'Failed to send message');
    } finally {
      setSendingRemarkMessage(false);
      setRemarkConfirmOpen(false);
      setPendingRemarkUpdate(null);
      setEditableRemarkMessage('');
      setRemarkAttachments([]);
    }
  };

  const handleSkipRemarkMessage = async () => {
    if (!pendingRemarkUpdate) return;
    const { orderId, remarkValue } = pendingRemarkUpdate;
    const updated = await applyRemarkUpdateOnly(orderId, remarkValue);
    if (updated) {
      showSnack('success', `✅ Remark updated to "${remarkValue}" (message not sent)`);
    }
    setRemarkConfirmOpen(false);
    setPendingRemarkUpdate(null);
    setEditableRemarkMessage('');
    setRemarkAttachments([]);
  };

  const handleRemarkFileSelect = async (e) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    try {
      const formData = new FormData();
      for (let i = 0; i < files.length; i++) {
        formData.append('files', files[i]);
      }

      const { data } = await api.post('/internal-messages/upload-files', formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });

      const uploaded = (data?.urls || []).map((url, index) => ({
        url,
        name: files[index]?.name || 'Image'
      }));

      setRemarkAttachments((prev) => [...prev, ...uploaded]);
    } catch (err) {
      showSnack('error', 'Failed to upload attachment');
    }

    // Reset input
    if (fileInputRefRemark.current) {
      fileInputRefRemark.current.value = '';
    }
  };

  const handleRemarkUpdate = async (orderId, remarkValue) => {
    if (remarkValue === '__manage_templates__') {
      setManageRemarkTemplatesOpen(true);
      return;
    }

    if (!remarkValue) {
      const updated = await applyRemarkUpdateOnly(orderId, '');
      if (updated) showSnack('success', '✅ Remark cleared');
      return;
    }

    const order = orders.find(o => o._id === orderId);
    const hasTemplate = findRemarkTemplateText(remarkTemplates, remarkValue);
    if (order && hasTemplate) {
      const templateText = findRemarkTemplateText(remarkTemplates, remarkValue);
      const replacedText = addShippedDeliveryDate(replaceTemplateVariables(templateText, order), remarkValue, order);
      setPendingRemarkUpdate({ orderId, remarkValue, order });
      setEditableRemarkMessage(replacedText);
      setRemarkAttachments([]);
      setRemarkConfirmOpen(true);
      return;
    }

    const updated = await applyRemarkUpdateOnly(orderId, remarkValue);
    if (updated) showSnack('success', '✅ Remark updated');
  };

  // --- Fetch Ship By Date ---
  const handleFetchShipByDate = async (order) => {
    const id = order._id;
    setFetchingShipByDateIds(prev => new Set([...prev, id]));
    try {
      const { data } = await api.post(`/ebay/orders/${id}/fetch-ship-by-date`);
      if (data?.shipByDate) {
        setOrders(prev => prev.map(o => o._id === id ? { ...o, shipByDate: data.shipByDate } : o));
        showSnack('success', 'Ship by date fetched successfully');
      }
    } catch (err) {
      showSnack('error', err?.response?.data?.error || 'Failed to fetch ship by date');
    } finally {
      setFetchingShipByDateIds(prev => { const next = new Set(prev); next.delete(id); return next; });
    }
  };

  // --- Arrival Date helpers ---
  const startEditArrivalDate = (orderId, currentDate) => {
    setEditingArrivalDate(prev => ({ ...prev, [orderId]: (currentDate || '').slice(0, 10) }));
  };

  const cancelEditArrivalDate = (orderId) => {
    setEditingArrivalDate(prev => {
      const next = { ...prev };
      delete next[orderId];
      return next;
    });
  };

  const saveArrivalDate = async (order) => {
    const nextDate = editingArrivalDate[order._id];
    const currentDate = (order.arrivingDate || '').slice(0, 10);
    if (!nextDate || nextDate === currentDate) {
      cancelEditArrivalDate(order._id);
      return;
    }
    setSavingArrivalDateId(order._id);
    try {
      await api.patch(`/ebay/orders/${order._id}/manual-fields`, { arrivingDate: nextDate });
      setOrders(prev => prev.map(o => o._id === order._id ? { ...o, arrivingDate: nextDate } : o));
      showSnack('success', 'Arrival date updated');
      cancelEditArrivalDate(order._id);
    } catch (err) {
      showSnack('error', 'Failed to update arrival date');
    } finally {
      setSavingArrivalDateId(null);
    }
  };

  const formatArrivingDate = (dateStr) => {
    if (!dateStr || !/^\d{4}-\d{2}-\d{2}/.test(dateStr)) return 'No Date';
    try {
      const date = new Date(dateStr + 'T00:00:00');
      return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    } catch { return dateStr; }
  };

  const getArrivalDateColor = (dateStr) => {
    if (!dateStr || !/^\d{4}-\d{2}-\d{2}/.test(dateStr)) return 'default';
    try {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const arrival = new Date(dateStr + 'T00:00:00');
      const diffDays = Math.ceil((arrival - today) / (1000 * 60 * 60 * 24));
      if (diffDays < 0) return 'error';
      if (diffDays <= 2) return 'warning';
      return 'success';
    } catch { return 'default'; }
  };

  const toggleShippingExpanded = (orderId) => {
    setExpandedShipping(prev => ({
      ...prev,
      [orderId]: !prev[orderId]
    }));
  };

  const formatDate = (dateStr, marketplaceId, { showIst = false } = {}) => {
    if (!dateStr) return '-';
    try {
      const date = new Date(dateStr);
      let timeZone = 'UTC';
      let timeZoneLabel = 'UTC';

      if (marketplaceId === 'EBAY_US') {
        timeZone = 'America/Los_Angeles';
        timeZoneLabel = 'PT';
      } else if (marketplaceId === 'EBAY_CA' || marketplaceId === 'EBAY_ENCA') {
        timeZone = 'America/New_York';
        timeZoneLabel = 'ET';
      } else if (marketplaceId === 'EBAY_AU') {
        timeZone = 'Australia/Sydney';
        timeZoneLabel = 'AET';
      } else if (marketplaceId === 'EBAY_GB') {
        timeZone = 'Europe/London';
        timeZoneLabel = 'GMT';
      }

      const formattedDate = date.toLocaleDateString('en-US', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        timeZone,
      });

      const formattedTime = date.toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
        timeZone,
      });

      const primaryLine = (
        <Typography variant="body2" sx={{ whiteSpace: 'nowrap', fontSize: '0.8125rem', lineHeight: 1.25 }}>
          {formattedDate}{' '}
          <Box component="span" sx={{ color: 'text.secondary', fontSize: '0.7rem' }}>
            {formattedTime} ({timeZoneLabel})
          </Box>
        </Typography>
      );

      if (!showIst) return primaryLine;

      const istDate = date.toLocaleDateString('en-US', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        timeZone: 'Asia/Kolkata',
      });
      const istTime = date.toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Asia/Kolkata',
      });

      return (
        <Stack spacing={0.15}>
          {primaryLine}
          <Typography
            variant="caption"
            sx={{ whiteSpace: 'nowrap', fontSize: '0.68rem', lineHeight: 1.2, color: 'text.secondary' }}
          >
            {istDate}{' '}
            <Box component="span" sx={{ fontSize: '0.65rem' }}>
              {istTime} (IST)
            </Box>
          </Typography>
        </Stack>
      );
    } catch {
      return '-';
    }
  };

  const renderCell = (order, columnId) => {
    switch (columnId) {
      case 'seller':
        return order.seller?.user?.username || order.seller?.user?.email || order.sellerId || '-';
      case 'orderId': {
        const orderIdValue = order.orderId || order.legacyOrderId || '';
        return orderIdValue ? (
          <Stack direction="row" alignItems="center" spacing={0.5}>
            <Typography variant="body2" fontWeight="medium" sx={{ color: 'primary.main' }}>
              {orderIdValue}
            </Typography>
            <IconButton
              size="small"
              onClick={() => {
                handleCopy(orderIdValue);
                showSnack('success', 'Order ID copied');
              }}
              sx={{ p: 0.5 }}
            >
              <ContentCopyIcon fontSize="small" sx={{ fontSize: 14 }} />
            </IconButton>
          </Stack>
        ) : (
          <Typography variant="body2" color="text.secondary">-</Typography>
        );
      }
      case 'marketplace':
        return (
          <Chip
            label={order.purchaseMarketplaceId || 'Unknown'}
            size="small"
            variant="outlined"
            color={
              order.purchaseMarketplaceId === 'EBAY_US' ? 'primary' :
                order.purchaseMarketplaceId === 'EBAY_CA' || order.purchaseMarketplaceId === 'EBAY_ENCA' ? 'secondary' :
                  order.purchaseMarketplaceId === 'EBAY_AU' ? 'success' : 'default'
            }
          />
        );
      case 'dateSold':
        return formatDate(order.dateSold, order.purchaseMarketplaceId, { showIst: true });
      case 'shipBy': {
        const shipByDateStr = order.shipByDate || order.lineItems?.[0]?.lineItemFulfillmentInstructions?.shipByDate;
        if (!shipByDateStr) {
          const isFetching = fetchingShipByDateIds.has(order._id);
          return (
            <Tooltip title="Fetch ship by date from eBay">
              <span>
                <IconButton
                  size="small"
                  color="primary"
                  disabled={isFetching}
                  onClick={() => handleFetchShipByDate(order)}
                  sx={{ p: 0.5 }}
                >
                  <RefreshIcon sx={{ fontSize: '1rem', animation: isFetching ? 'spin 1s linear infinite' : 'none', '@keyframes spin': { from: { transform: 'rotate(0deg)' }, to: { transform: 'rotate(360deg)' } } }} />
                </IconButton>
              </span>
            </Tooltip>
          );
        }

        // Red when Ship By falls on India's calendar "today" (IST)
        const toIstDateKey = (value) =>
          new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Asia/Kolkata',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
          }).format(new Date(value));
        const isIndiaToday = toIstDateKey(shipByDateStr) === toIstDateKey(new Date());

        return (
          <Box
            sx={
              isIndiaToday
                ? {
                    color: 'error.main',
                    fontWeight: 'bold',
                    '& .MuiTypography-root, & span': { color: 'inherit !important' },
                  }
                : {}
            }
          >
            {formatDate(shipByDateStr, order.purchaseMarketplaceId, { showIst: true })}
          </Box>
        );
      }
      case 'deliveryDate': {
        // Use same logic as FulfillmentDashboard's formatDeliveryDate
        const minDateStr = order.lineItems?.[0]?.lineItemFulfillmentInstructions?.minEstimatedDeliveryDate;
        const maxDateStr = order.lineItems?.[0]?.lineItemFulfillmentInstructions?.maxEstimatedDeliveryDate || order.estimatedDelivery;
        if (!maxDateStr) return '-';

        const marketplaceId = order.purchaseMarketplaceId;
        const getFormattedDatePart = (dStr) => {
          if (!dStr) return null;
          try {
            const date = new Date(dStr);
            let timeZone = 'UTC';
            if (marketplaceId === 'EBAY_US') timeZone = 'America/Los_Angeles';
            else if (['EBAY_CA', 'EBAY_ENCA'].includes(marketplaceId)) timeZone = 'America/New_York';
            else if (marketplaceId === 'EBAY_AU') timeZone = 'Australia/Sydney';
            return date.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone });
          } catch { return null; }
        };

        const minPart = getFormattedDatePart(minDateStr);
        const maxPart = getFormattedDatePart(maxDateStr);

        if (minPart && maxPart && minPart !== maxPart) {
          return (
            <Stack spacing={0}>
              <Typography variant="body2" fontWeight="medium">{minPart} -</Typography>
              <Typography variant="body2" fontWeight="medium">{maxPart}</Typography>
            </Stack>
          );
        }
        return <Typography variant="body2">{maxPart || '-'}</Typography>;
      }
      case 'arriving': {
        return editingArrivalDate[order._id] !== undefined ? (
          <Stack direction="row" spacing={0.5} alignItems="center">
            <TextField
              type="date"
              size="small"
              value={editingArrivalDate[order._id]}
              onChange={(e) =>
                setEditingArrivalDate(prev => ({ ...prev, [order._id]: e.target.value }))
              }
              InputLabelProps={{ shrink: true }}
              sx={{ minWidth: 145 }}
            />
            <IconButton
              size="small"
              color="success"
              disabled={savingArrivalDateId === order._id}
              onClick={() => saveArrivalDate(order)}
            >
              <CheckIcon sx={{ fontSize: '1rem' }} />
            </IconButton>
            <IconButton
              size="small"
              color="inherit"
              disabled={savingArrivalDateId === order._id}
              onClick={() => cancelEditArrivalDate(order._id)}
            >
              <CloseIcon sx={{ fontSize: '1rem' }} />
            </IconButton>
          </Stack>
        ) : (
          <Stack direction="row" spacing={0.5} alignItems="center">
            <Chip
              label={formatArrivingDate(order.arrivingDate)}
              size="small"
              color={getArrivalDateColor(order.arrivingDate)}
              sx={{ fontWeight: 600 }}
            />
            <Tooltip title="Edit arrival date">
              <IconButton
                size="small"
                onClick={() => startEditArrivalDate(order._id, order.arrivingDate)}
                sx={{ p: 0.5 }}
              >
                <EditIcon sx={{ fontSize: '0.95rem' }} />
              </IconButton>
            </Tooltip>
          </Stack>
        );
      }
      case 'productName':
        return (
          <Stack spacing={0.5} sx={{ minWidth: 250, maxWidth: 350 }}>
            {order.lineItems && order.lineItems.length > 0 ? (
              order.lineItems.map((item, i) => (
                <Box key={i} sx={{ display: 'flex', alignItems: 'center', gap: 1, borderBottom: i < order.lineItems.length - 1 ? '1px dashed rgba(0,0,0,0.1)' : 'none', pb: i < order.lineItems.length - 1 ? 0.5 : 0 }}>
                  <Chip label={`x${item.quantity}`} size="small" sx={{ height: 20, minWidth: 30, fontWeight: 'bold', fontSize: '0.7rem', backgroundColor: item.quantity > 1 ? '#ed6c02' : '#e0e0e0', color: item.quantity > 1 ? '#fff' : 'rgba(0,0,0,0.87)' }} />
                  <Tooltip title={item.title || '-'} arrow>
                    <Typography variant="body2" sx={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: '0.875rem' }}>{item.title || '-'}</Typography>
                  </Tooltip>
                  <IconButton size="small" onClick={() => handleCopy(item.title || '-')} sx={{ p: 0.5 }}><ContentCopyIcon fontSize="small" sx={{ fontSize: 14 }} /></IconButton>
                </Box>
              ))
            ) : <Typography variant="body2">-</Typography>}
          </Stack>
        );
      case 'buyerName':
        return (
          <Box>
            <Tooltip title={order.buyer?.buyerRegistrationAddress?.fullName || '-'} arrow>
              <Typography variant="body2" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 120 }}>
                {order.buyer?.buyerRegistrationAddress?.fullName || '-'}
              </Typography>
            </Tooltip>
            <IconButton size="small" onClick={() => handleCopy(order.buyer?.buyerRegistrationAddress?.fullName || '-')}><ContentCopyIcon fontSize="small" /></IconButton>
          </Box>
        );
      case 'zipcode':
        return (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <Typography variant="body2">{order.shippingPostalCode || order.buyer?.buyerRegistrationAddress?.postalCode || '-'}</Typography>
            <IconButton size="small" onClick={() => handleCopy(order.shippingPostalCode || order.buyer?.buyerRegistrationAddress?.postalCode || '-')}><ContentCopyIcon fontSize="small" /></IconButton>
          </Box>
        );
      case 'shippingAddress':
        return (
          <Box sx={{ maxWidth: 300 }}>
            {expandedShipping[order._id] ? (
              <Stack spacing={0.5}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                  <Typography variant="body2" fontWeight="medium" sx={{ flex: 1 }}>{order.shippingFullName || '-'}</Typography>
                  <IconButton size="small" onClick={() => handleCopy(order.shippingFullName)}><ContentCopyIcon fontSize="small" /></IconButton>
                </Box>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                  <Typography variant="caption" sx={{ flex: 1 }}>{order.shippingAddressLine1 || '-'}</Typography>
                  <IconButton size="small" onClick={() => handleCopy(order.shippingAddressLine1)}><ContentCopyIcon fontSize="small" /></IconButton>
                </Box>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                  <Typography variant="caption" sx={{ flex: 1 }}>{order.shippingCity || '-'}</Typography>
                  <IconButton size="small" onClick={() => handleCopy(order.shippingCity)}><ContentCopyIcon fontSize="small" /></IconButton>
                </Box>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                  <Typography variant="caption" sx={{ flex: 1 }}>{order.shippingState || '-'}</Typography>
                  <IconButton size="small" onClick={() => handleCopy(order.shippingState)}><ContentCopyIcon fontSize="small" /></IconButton>
                </Box>
                <IconButton size="small" onClick={() => toggleShippingExpanded(order._id)}><ExpandLessIcon /></IconButton>
              </Stack>
            ) : (
              <Stack direction="row" alignItems="center" spacing={1}>
                <Typography variant="body2" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {order.shippingCity}, {order.shippingState} {order.shippingPostalCode}
                </Typography>
                <IconButton size="small" onClick={() => toggleShippingExpanded(order._id)}><ExpandMoreIcon /></IconButton>
              </Stack>
            )}
          </Box>
        );
      case 'manualTracking':
        return (
          <ManualTrackingCell
            order={order}
            onSaved={(tracking) => {
              setOrders(prev => prev.map(o => o._id === order._id ? { ...o, manualTrackingNumber: tracking } : o));
            }}
            onCopy={handleCopy}
            onNotify={(sev, msg) => showSnack(sev, msg)}
          />
        );
      case 'trackingNumber':
        return order.trackingNumber ? (
          <Stack direction="row" alignItems="center" spacing={0.5}>
            <Typography variant="body2" fontFamily="monospace">{order.trackingNumber}</Typography>
            <IconButton size="small" onClick={() => handleCopy(order.trackingNumber)}><ContentCopyIcon fontSize="small" sx={{ fontSize: 14 }} /></IconButton>
          </Stack>
        ) : <Typography variant="body2" color="text.secondary">-</Typography>;
      case 'notes':
        return (
          <NotesCell
            order={order}
            onSaved={(newNotes) => {
              setOrders(prev => prev.map(o => (o._id === order._id ? { ...o, fulfillmentNotes: newNotes } : o)));
            }}
            onNotify={showSnack}
            fieldLabel="Notes"
            valueKey="fulfillmentNotes"
            endpoint="fulfillment-notes"
            payloadKey="fulfillmentNotes"
          />
        );
      case 'trackingId':
        return (
          <NotesCell
            order={order}
            onSaved={(newNotes) => {
              setOrders(prev => prev.map(o => (o._id === order._id ? { ...o, notes: newNotes } : o)));
              setTrackingUploadErrors((prev) => {
                if (!(order._id in prev)) return prev;
                const next = { ...prev };
                delete next[order._id];
                return next;
              });
            }}
            onNotify={showSnack}
            fieldLabel="Tracking ID"
            errorText={trackingUploadErrors[order._id] || ''}
          />
        );
      case 'messagingStatus':
        return (
          <Stack direction="row" spacing={0.5} alignItems="center" justifyContent="center">
            <Tooltip title="Message Buyer">
              <IconButton
                color="primary"
                size="small"
                onClick={() => handleOpenMessageDialog(order)}
              >
                <ChatIcon />
              </IconButton>
            </Tooltip>
            <BuyerMessageSentIndicator item={order} size={16} />
          </Stack>
        );
      case 'buyerSla': {
        const buyerSla = getBuyerSlaLabel(order, nowMs);
        return (
          <Chip
            label={buyerSla.label}
            color={buyerSla.color}
            size="small"
            variant={buyerSla.color === 'default' ? 'outlined' : 'filled'}
          />
        );
      }
      case 'remark':
        return (
          <FormControl size="small" sx={{ minWidth: 150 }}>
            <Select
              value={order.remark || ''}
              displayEmpty
              onChange={(e) => handleRemarkUpdate(order._id, e.target.value)}
            >
              <MenuItem value="">Select Remark</MenuItem>
              {withCurrentRemark(remarkOptionsFromTemplates(remarkTemplates), order.remark).map((template) => (
                <MenuItem key={template._id} value={template.name}>{template.name}</MenuItem>
              ))}
              <MenuItem value="__manage_templates__" sx={{ borderTop: '1px solid', borderColor: 'divider' }}>
                Manage Templates
              </MenuItem>
            </Select>
            <RemarkUpdatedInfo by={order.remarkUpdatedBy} at={order.remarkUpdatedAt} />
          </FormControl>
        );
      case 'subtotal': return formatCurrency(order.subtotalUSD);
      case 'shipping': return formatCurrency(order.shippingUSD);
      case 'salesTax': return formatCurrency(order.salesTaxUSD);
      case 'discount': return formatCurrency(order.discountUSD);
      case 'transactionFees': return formatCurrency(order.transactionFeesUSD);
      case 'adFeeGeneral': return formatCurrency(order.adFeeGeneral);
      case 'orderEarnings':
        return <Typography variant="body2" fontWeight="bold" color={order.orderEarnings >= 0 ? 'success.main' : 'error.main'}>{formatCurrency(order.orderEarnings)}</Typography>;
      case 'cancelStatus':
        return order.cancelState && order.cancelState !== 'NONE_REQUESTED' ? (
          <Chip label={order.cancelState} size="small" color={order.cancelState === 'CANCELED' ? 'error' : 'warning'} />
        ) : '-';
      case 'alreadyInUse':
        return (
          <FormControl size="small" sx={{ minWidth: 70 }}>
            <Select
              value={order.alreadyInUse || 'No'}
              onChange={async (e) => {
                const newValue = e.target.value;
                try {
                  await api.patch(`/ebay/orders/${order._id}/manual-fields`, { alreadyInUse: newValue });
                  setOrders(prev => prev.map(o => o._id === order._id ? { ...o, alreadyInUse: newValue } : o));
                  showSnack('success', 'Updated!');
                } catch (err) {
                  showSnack('error', 'Failed to update');
                }
              }}
              size="small"
              sx={{ fontSize: '0.75rem' }}
            >
              <MenuItem value="Yes">Yes</MenuItem>
              <MenuItem value="No">No</MenuItem>
            </Select>
          </FormControl>
        );

      // Default fallback
      default:
        return order[columnId] || '-';
    }
  };

  if (loading && orders.length === 0) return <AwaitingShipmentSkeleton />;

  const todayIst = getTodayIstYmd();
  const shipByTodayActive = shipByDateTz === 'IST' && shipByDate === todayIst;
  const arrivingTodayActive = arrivalDateFrom === todayIst && arrivalDateTo === todayIst;

  return (
    <Fade in timeout={600}>
      <Box sx={{
        display: 'flex',
        flexDirection: 'column',
        height: 'calc(100vh - 100px)',
        overflow: 'hidden',
        width: '100%',
        maxWidth: '100%',
        p: 3
      }}>
        <SectionCard sx={{ p: 2, mb: 2, flexShrink: 0 }}>
          {/* HEADER - Refresh button removed as requested */}
          <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={2} sx={{ mb: 2 }}>
            <Stack direction="row" spacing={2} alignItems="center">
              <Typography variant="h5" fontWeight="bold">Awaiting Shipment</Typography>
            </Stack>
            <Stack direction="row" spacing={1.25} alignItems="center">
              {selectedVisibleCount > 0 && (
                <Button
                  variant="contained"
                  size="small"
                  onClick={handleBulkTrackingUpload}
                  disabled={bulkTrackingUploading || selectedOrdersReadyForBulkTracking.length === 0}
                  sx={yellowFilledButtonSx}
                >
                  {bulkTrackingUploading
                    ? 'Uploading...'
                    : `Bulk Tracking Upload (${selectedOrdersReadyForBulkTracking.length}/${selectedVisibleCount})`}
                </Button>
              )}
              <Chip label={`${totalOrders} awaiting`} variant="filled" size="small" sx={{ bgcolor: '#f5c842', color: '#1a1a2e', fontWeight: 700 }} />
            </Stack>
          </Stack>

          <Divider sx={{ my: 2 }} />

          {/* --- FILTERS SECTION --- */}
          <Box sx={{ mb: 3, p: 2, bgcolor: 'action.hover', borderRadius: 1 }}>
            <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} alignItems="center" flexWrap="wrap" useFlexGap>

              {/* 1. SELLER FILTER */}
              <FormControl size="small" sx={{ minWidth: 200 }}>
                <InputLabel id="seller-select-label">Select Seller</InputLabel>
                <Select
                  labelId="seller-select-label"
                  value={selectedSeller}
                  label="Select Seller"
                  onChange={handleSellerChange}
                >
                  <MenuItem value=""><em>All Sellers</em></MenuItem>
                  {sellers.map((s) => (
                    <MenuItem key={s._id} value={s._id}>
                      {s.user?.username || s.user?.email || s._id}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>

              {/* 2. ORDER ID (Auto-debounced) */}
              <TextField
                size="small"
                label="Order ID"
                value={searchOrderId}
                onChange={(e) => setSearchOrderId(e.target.value)}
                placeholder="Search ID..."
              />

              {/* 3. BUYER NAME (Auto-debounced) */}
              <TextField
                size="small"
                label="Buyer Name"
                value={searchBuyerName}
                onChange={(e) => setSearchBuyerName(e.target.value)}
                placeholder="Search Buyer..."
              />

              {/* 4. MARKETPLACE FILTER */}
              <FormControl size="small" sx={{ minWidth: 150 }}>
                <InputLabel id="marketplace-select-label">Marketplace</InputLabel>
                <Select
                  labelId="marketplace-select-label"
                  value={searchMarketplace}
                  label="Marketplace"
                  onChange={(e) => {
                    setSearchMarketplace(e.target.value);
                    setPage(1);
                  }}
                >
                  <MenuItem value=""><em>All</em></MenuItem>
                  <MenuItem value="EBAY_US">EBAY_US</MenuItem>
                  <MenuItem value="EBAY_AU">EBAY_AU</MenuItem>
                  <MenuItem value="EBAY_ENCA">EBAY_CA</MenuItem>
                  <MenuItem value="EBAY_GB">EBAY_GB</MenuItem>
                </Select>
              </FormControl>

              {/* 5. SHIP BY DATE FILTER */}
              <TextField
                type="date"
                size="small"
                label="Ship By Date"
                value={shipByDate}
                onChange={(e) => {
                  setShipByDate(e.target.value);
                  setShipByDateTz(''); // manual pick keeps existing Pacific-day filter
                  setPage(1);
                }}
                InputLabelProps={{ shrink: true }}
                sx={{ minWidth: 160 }}
              />

              {/* 6. DATE SOLD FILTER */}
              <TextField
                type="date"
                size="small"
                label="Date Sold"
                value={dateSold}
                onChange={(e) => {
                  setDateSold(e.target.value);
                  setPage(1);
                }}
                InputLabelProps={{ shrink: true }}
                sx={{ minWidth: 160 }}
              />

              {/* 7. ARRIVAL DATE FROM FILTER */}
              <TextField
                type="date"
                size="small"
                label="Arrival From"
                value={arrivalDateFrom}
                onChange={(e) => {
                  setArrivalDateFrom(e.target.value);
                  setPage(1);
                }}
                InputLabelProps={{ shrink: true }}
                sx={{ minWidth: 160 }}
              />

              {/* 8. ARRIVAL DATE TO FILTER */}
              <TextField
                type="date"
                size="small"
                label="Arrival To"
                value={arrivalDateTo}
                onChange={(e) => {
                  setArrivalDateTo(e.target.value);
                  setPage(1);
                }}
                InputLabelProps={{ shrink: true }}
                sx={{ minWidth: 160 }}
              />

              {/* 9. AMAZON ACCOUNT FILTER */}
              <FormControl size="small" sx={{ minWidth: 180 }}>
                <InputLabel id="amazon-account-select-label">Amazon Account</InputLabel>
                <Select
                  labelId="amazon-account-select-label"
                  value={selectedAmazonAccount}
                  label="Amazon Account"
                  onChange={(e) => {
                    setSelectedAmazonAccount(e.target.value);
                    setPage(1);
                  }}
                >
                  <MenuItem value=""><em>All Accounts</em></MenuItem>
                  {amazonAccounts.map((acc) => (
                    <MenuItem key={acc._id} value={acc.name}>{acc.name}</MenuItem>
                  ))}
                </Select>
              </FormControl>

              {/* 10. REMARK FILTER */}
              <FormControl size="small" sx={{ minWidth: 180 }}>
                <InputLabel id="remark-select-label">Remark</InputLabel>
                <Select
                  labelId="remark-select-label"
                  value={selectedRemark}
                  label="Remark"
                  onChange={(e) => {
                    setSelectedRemark(e.target.value);
                    setPage(1);
                  }}
                >
                  <MenuItem value=""><em>All Remarks</em></MenuItem>
                  {remarkOptionsFromTemplates(remarkTemplates).map((option) => (
                    <MenuItem key={option._id} value={option.name}>{option.name}</MenuItem>
                  ))}
                  <MenuItem value="__NO_REMARK__">No Remark</MenuItem>
                </Select>
              </FormControl>

              <FormControlLabel
                control={
                  <Switch
                    checked={excludeClient}
                    onChange={(e) => {
                      setExcludeClient(e.target.checked);
                      setPage(1);
                    }}
                    color="primary"
                  />
                }
                label="Exclude Client"
                sx={{ m: 0, px: 1.5, minHeight: 40, border: '1px solid', borderColor: 'divider', borderRadius: 2 }}
              />

              <Button
                size="small"
                variant="outlined"
                onClick={handleToggleShipBySort}
                startIcon={(sortBy === 'shipBy' ? sortDir : 'asc') === 'asc' ? <ArrowUpwardIcon /> : <ArrowDownwardIcon />}
                sx={{ ...yellowOutlinedButtonSx, height: 40 }}
              >
                {sortBy === 'shipBy' && sortDir === 'desc' ? 'Ship By: Newest First' : 'Ship By: Oldest First'}
              </Button>

              <Button
                size="small"
                variant={shipByTodayActive ? 'contained' : 'outlined'}
                onClick={handleShipByTodayIst}
                sx={{
                  ...(shipByTodayActive ? yellowFilledButtonSx : yellowOutlinedButtonSx),
                  height: 40,
                }}
              >
                Ship By Today
              </Button>

              <Button
                size="small"
                variant={arrivingTodayActive ? 'contained' : 'outlined'}
                onClick={handleArrivingToday}
                sx={{
                  ...(arrivingTodayActive ? yellowFilledButtonSx : yellowOutlinedButtonSx),
                  height: 40,
                }}
              >
                Arriving Today
              </Button>

              <Button variant="outlined" onClick={handleClearFilters} size="small" sx={{ ...yellowOutlinedButtonSx, height: 40 }}>Clear</Button>

              <ColumnSelector
                allColumns={ALL_COLUMNS}
                visibleColumns={visibleColumns}
                onColumnChange={setVisibleColumns}
                onReset={() => setVisibleColumns(ALL_COLUMNS.map(c => c.id))}
                page="awaiting-shipment"
              />
            </Stack>
          </Box>

          {error && (
            <Typography color="error" sx={{ mb: 2 }}>{error}</Typography>
          )}
        </SectionCard>

        {orders.length === 0 ? (
          <Box sx={{ textAlign: 'center', p: 4, flexGrow: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center' }}>
            <LocalShippingIcon sx={{ fontSize: 40, color: 'text.secondary', mb: 1, opacity: 0.5 }} />
            <Typography variant="body1" color="text.secondary">
              No orders found matching criteria.
            </Typography>
          </Box>
        ) : (
          <>
            <TableContainer
              component={Paper}
              sx={{
                ...tableContainerSx,
                flexGrow: 1,
                overflow: 'auto',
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
              }}
            >
              <Table
                size="small"
                stickyHeader
                sx={{ '& td, & th': { whiteSpace: 'nowrap' } }}
              >
                <TableHead>
                  <TableRow>
                    <TableCell
                      padding="checkbox"
                      sx={{
                        ...tableHeaderCellSx,
                        position: 'sticky',
                        top: 0,
                        zIndex: 101,
                        width: 52,
                      }}
                    >
                      <Checkbox
                        checked={allVisibleSelected}
                        indeterminate={someVisibleSelected}
                        onChange={handleToggleSelectAllVisible}
                        inputProps={{ 'aria-label': 'Select all awaiting shipment rows' }}
                        sx={{ color: '#fff', '&.Mui-checked, &.MuiCheckbox-indeterminate': { color: '#fff' } }}
                      />
                    </TableCell>
                    {ALL_COLUMNS.filter(c => visibleColumns.includes(c.id)).map(col => {
                      const headerSx = {
                        ...tableHeaderCellSx,
                        position: 'sticky',
                        top: 0,
                        zIndex: 100,
                        ...(col.id === 'notes' || col.id === 'trackingId'
                          ? { whiteSpace: 'nowrap', minWidth: 180, maxWidth: 220 }
                          : null),
                      };
                      if (SORTABLE_COLUMN_IDS.has(col.id)) {
                        return (
                          <SortableHeaderCell
                            key={col.id}
                            field={col.id}
                            label={col.label}
                            sortBy={sortBy}
                            sortDir={sortDir}
                            onSort={handleSort}
                            sx={headerSx}
                          />
                        );
                      }
                      return (
                        <TableCell key={col.id} sx={headerSx}>
                          {col.label}
                        </TableCell>
                      );
                    })}
                    {canAddRefund && (
                      <TableCell sx={{ ...tableHeaderCellSx, position: 'sticky', top: 0, zIndex: 100, textAlign: 'center' }}>
                        Refund
                      </TableCell>
                    )}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {orders.map((order, idx) => (
                    <TableRow key={order._id || idx} sx={tableBodyRowSx}>
                      <TableCell padding="checkbox">
                        <Checkbox
                          checked={selectedOrderIds.includes(order._id)}
                          onChange={() => handleToggleOrderSelection(order._id)}
                          inputProps={{ 'aria-label': `Select order ${order.orderId || order._id}` }}
                        />
                      </TableCell>
                      {ALL_COLUMNS.filter(c => visibleColumns.includes(c.id)).map(col => (
                        <TableCell
                          key={col.id}
                          sx={
                            col.id === 'notes' || col.id === 'trackingId'
                              ? {
                                  whiteSpace: 'nowrap',
                                  verticalAlign: 'middle',
                                  minWidth: 180,
                                  maxWidth: 220,
                                  overflow: 'hidden',
                                }
                              : col.id === 'dateSold' || col.id === 'shipBy'
                                ? { whiteSpace: 'normal', minWidth: 150 }
                                : undefined
                          }
                        >
                          {renderCell(order, col.id)}
                        </TableCell>
                      ))}
                      {canAddRefund && (
                        <TableCell sx={{ textAlign: 'center' }}>
                          <Button
                            size="small"
                            variant="outlined"
                            endIcon={<ExpandMoreIcon />}
                            onClick={(e) => setRefundMenu({ anchorEl: e.currentTarget, order })}
                            sx={{ fontSize: '0.7rem', py: 0.25, whiteSpace: 'nowrap' }}
                          >
                            Refund
                          </Button>
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>

            <SectionCard sx={{
              py: 1,
              px: 2,
              display: 'flex',
              justifyContent: 'center',
              alignItems: 'center',
              gap: 2,
              flexShrink: 0,
              mt: 2
            }}>
              <Typography variant="body2" color="text.secondary" fontSize="0.875rem">
                Showing {orders.length} orders (Page {page} of {totalPages})
              </Typography>
              <Pagination
                count={totalPages}
                page={page}
                onChange={(e, value) => setPage(value)}
                color="primary"
                showFirstButton
                showLastButton
                size="small"
              />
            </SectionCard>
          </>
        )}

        <Menu
          anchorEl={refundMenu.anchorEl}
          open={Boolean(refundMenu.anchorEl)}
          onClose={() => setRefundMenu({ anchorEl: null, order: null })}
        >
          <MenuItem onClick={() => handleAddToRefund('return')}>Return</MenuItem>
          <MenuItem onClick={() => handleAddToRefund('inr')}>INR</MenuItem>
        </Menu>

        <Snackbar open={snack.open} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}>
          <Alert severity={snack.severity} sx={{ width: '100%' }}>
            {snack.message}
          </Alert>
        </Snackbar>

        {selectedOrderForMessage && (
          <ChatModal
            open={Boolean(selectedOrderForMessage)}
            onClose={handleCloseMessageDialog}
            orderId={selectedOrderForMessage.orderId}
            buyerUsername={selectedOrderForMessage.buyer?.username || selectedOrderForMessage.buyerUsername}
            buyerName={selectedOrderForMessage.buyer?.buyerRegistrationAddress?.fullName || selectedOrderForMessage.buyerUsername || 'Buyer'}
            itemId={selectedOrderForMessage.itemNumber || selectedOrderForMessage.lineItems?.[0]?.legacyItemId}
            title="Awaiting Shipment Chat"
            category="Awaiting Shipment"
            caseStatus={selectedOrderForMessage.messagingStatus || 'Open'}
            onMessageSent={handleMessageSent}
          />
        )}

        <RemarkTemplateManagerModal
          open={manageRemarkTemplatesOpen}
          onClose={() => setManageRemarkTemplatesOpen(false)}
          templates={remarkTemplates}
          onSaveTemplates={handleSaveRemarkTemplates}
        />

        <Dialog
          open={remarkConfirmOpen}
          onClose={() => {
            if (!sendingRemarkMessage) {
              setRemarkConfirmOpen(false);
              setPendingRemarkUpdate(null);
              setEditableRemarkMessage('');
              setRemarkAttachments([]);
            }
          }}
          maxWidth="md"
          fullWidth
        >
          <DialogTitle>
            <Stack direction="row" alignItems="center" spacing={1}>
              <ChatIcon color="primary" />
              <Typography variant="h6">Send Message to Buyer - Edit & Preview</Typography>
            </Stack>
          </DialogTitle>
          <DialogContent dividers>
            <Stack spacing={2}>
              <Alert severity="info" icon={<InfoIcon />}>
                You are updating the remark to <strong>"{pendingRemarkUpdate?.remarkValue}"</strong>.
              </Alert>
              <AwaitingReplyWarning waiting={remarkBuyerWaiting} />
              <Typography variant="body2" sx={{ fontWeight: 500 }}>
                Message Preview (Edit as needed):
              </Typography>
              <TextField
                fullWidth
                multiline
                minRows={6}
                maxRows={12}
                value={editableRemarkMessage}
                onChange={(e) => setEditableRemarkMessage(e.target.value)}
                placeholder="Enter your message to the buyer..."
              />
              {remarkAttachments.length > 0 && (
                <Box>
                  <Typography variant="caption" sx={{ fontWeight: 500, mb: 1, display: 'block' }}>
                    Attachments:
                  </Typography>
                  <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap' }}>
                    {remarkAttachments.map((attachment, index) => (
                      <Chip
                        key={`${attachment.url}-${index}`}
                        label={attachment.name}
                        onDelete={() => setRemarkAttachments(remarkAttachments.filter((_, i) => i !== index))}
                        variant="outlined"
                        size="small"
                      />
                    ))}
                  </Stack>
                </Box>
              )}
            </Stack>
          </DialogContent>
          <DialogActions sx={{ p: 2 }}>
            <input
              ref={fileInputRefRemark}
              type="file"
              multiple
              accept="image/*"
              style={{ display: 'none' }}
              onChange={handleRemarkFileSelect}
            />
            <Button onClick={() => fileInputRefRemark.current?.click()}>
              <AttachFileIcon sx={{ mr: 1 }} />
              Add Attachment
            </Button>
            <Button onClick={handleSkipRemarkMessage} disabled={sendingRemarkMessage} variant="outlined">
              Just Update Remark
            </Button>
            <Button 
              onClick={handleConfirmRemarkMessage} 
              disabled={!editableRemarkMessage.trim() || sendingRemarkMessage}
              variant="contained"
            >
              {sendingRemarkMessage ? 'Sending...' : remarkBuyerWaiting ? 'Send Anyway & Update Remark' : 'Send Message & Update Remark'}
            </Button>
          </DialogActions>
        </Dialog>
      </Box>
    </Fade>
  );
}

// ... Helper Components ...
// ManualTrackingCell has been moved up


function NotesCell({
  order,
  onSaved,
  onNotify,
  fieldLabel = 'Notes',
  valueKey = 'notes',
  endpoint = 'notes',
  payloadKey = 'notes',
  errorText = ''
}) {
  const [editing, setEditing] = React.useState(false);
  const [viewOpen, setViewOpen] = React.useState(false);
  const [value, setValue] = React.useState(order[valueKey] || '');
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState('');

  useEffect(() => {
    setValue(order[valueKey] || '');
  }, [order, valueKey]);

  const noteText = order[valueKey] || '';

  const startEdit = () => {
    setError('');
    setViewOpen(false);
    setEditing(true);
  };

  const cancel = () => {
    setValue(order[valueKey] || '');
    setEditing(false);
    setError('');
  };

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const { data } = await api.patch(`/ebay/orders/${order._id}/${endpoint}`, { [payloadKey]: value });
      if (data?.success) {
        onSaved(value);
        setEditing(false);
        onNotify?.('success', `${fieldLabel} saved`);
      } else {
        setError('Failed to save');
        onNotify?.('error', `Failed to save ${fieldLabel.toLowerCase()}`);
      }
    } catch (e) {
      const msg = e?.response?.data?.error || 'Save failed';
      setError(msg);
      onNotify?.('error', msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Box sx={{ width: '100%', maxWidth: 220 }}>
      {editing ? (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, width: '100%' }}>
          <textarea
            value={value}
            onChange={e => setValue(e.target.value)}
            style={{ padding: 6, width: '100%', minHeight: 60, resize: 'vertical', boxSizing: 'border-box' }}
            placeholder="Enter notes..."
          />
          <Box sx={{ display: 'flex', gap: 1 }}>
            <Button size="small" variant="contained" onClick={save} disabled={saving}>Save</Button>
            <Button size="small" onClick={cancel} disabled={saving}>Cancel</Button>
          </Box>
          {error && <Typography variant="caption" color="error">{error}</Typography>}
        </Box>
      ) : (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, width: '100%' }}>
          <Typography
            variant="body2"
            onClick={() => { if (noteText) setViewOpen(true); }}
            title={noteText ? 'Click to view full note' : undefined}
            sx={{
              fontSize: '0.85rem',
              maxWidth: '100%',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              cursor: noteText ? 'pointer' : 'default',
              '&:hover': noteText ? { textDecoration: 'underline', color: 'primary.main' } : undefined,
            }}
          >
            {noteText || '-'}
          </Typography>
          <Button size="small" onClick={startEdit} sx={{ alignSelf: 'flex-start' }}>
            {noteText ? `Edit ${fieldLabel}` : `Add ${fieldLabel}`}
          </Button>
          {errorText && (
            <Typography variant="caption" color="error" sx={{ fontWeight: 600, whiteSpace: 'normal' }}>
              ⚠️ {errorText}
            </Typography>
          )}
        </Box>
      )}

      <Dialog open={viewOpen} onClose={() => setViewOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle sx={{ position: 'relative', pr: 6 }}>
          {fieldLabel}
          <IconButton
            aria-label="close"
            onClick={() => setViewOpen(false)}
            sx={{ position: 'absolute', right: 8, top: 8 }}
          >
            <CloseIcon />
          </IconButton>
        </DialogTitle>
        <DialogContent dividers>
          <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
            {noteText}
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 2, py: 1.5 }}>
          <Button onClick={() => setViewOpen(false)}>Close</Button>
          <Button variant="contained" onClick={startEdit}>Edit</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
