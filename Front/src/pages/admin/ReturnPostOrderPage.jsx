import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
  Stack,
  Alert,
  CircularProgress,
  Chip,
  IconButton,
  Tooltip,
  Select,
  MenuItem,
  FormControl,
  InputLabel,
  Pagination,
  Button,
  Badge,
  Snackbar,
  Paper,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  TextField,
  Menu,
  ListItemIcon,
  ListItemText,
  Divider,
  Tabs,
  Tab,
  Autocomplete,
} from '@mui/material';
import RefreshIcon from '@mui/icons-material/Refresh';
import AssignmentReturnIcon from '@mui/icons-material/AssignmentReturn';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import DownloadIcon from '@mui/icons-material/Download';
import VisibilityIcon from '@mui/icons-material/Visibility';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import HighlightOffIcon from '@mui/icons-material/HighlightOff';
import LocalAtmIcon from '@mui/icons-material/LocalAtm';
import InventoryIcon from '@mui/icons-material/Inventory';
import MoreVertIcon from '@mui/icons-material/MoreVert';
import EscalatorWarningIcon from '@mui/icons-material/EscalatorWarning';
import SendIcon from '@mui/icons-material/Send';
import LocalShippingIcon from '@mui/icons-material/LocalShipping';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import ChatIcon from '@mui/icons-material/Chat';
import api from '../../lib/api';
import BuyerMessageSentIndicator from '../../components/BuyerMessageSentIndicator';
import { downloadCSV, prepareCSVData } from '../../utils/csvExport';
import { fetchAllPages } from '../../lib/fetchAllPages';
import ColumnSelector from '../../components/ColumnSelector';
import ChatModal from '../../components/ChatModal';
import { PriorMessageBadge, PriorMessageSummary, priorMessageCsvColumns } from '../../components/PriorMessageStatus';
import { findRemarkTemplateText, resolveItemTitle, loadRemarkTemplates, remarkOptionsFromTemplates, withCurrentRemark } from '../../constants/remarkTemplates';
import AttachFileIcon from '@mui/icons-material/AttachFile';
import InfoIcon from '@mui/icons-material/Info';
import ResolutionOptionsModal from '../../components/ResolutionOptionsModal';
import ReturnActivityDialog from '../../components/ReturnActivityDialog';
import InsightsIcon from '@mui/icons-material/Insights';
import RemarkUpdatedInfo, { remarkAuditFrom } from '../../components/RemarkUpdatedInfo';
import EditIcon from '@mui/icons-material/Edit';
import { yellowFilledButtonSx, yellowOutlinedButtonSx } from '../../theme/tableStyles.js';
import { sortSellersByName } from '../../lib/sellersSort.js';

const headerSx = {
  backgroundColor: '#1565c0',
  color: 'white',
  fontWeight: 'bold',
  position: 'sticky',
  top: 0,
  zIndex: 1,
};

function hasUnreadBuyerMessage(row) {
  return Boolean(row?.hasUnreadBuyerMessage || Number(row?.messageUnreadCount) > 0);
}

// --- NOTES CELL COMPONENT (Inline Editable) ---
const NotesCell = React.memo(function NotesCell({ row, onSave, onNotify }) {
  const [isEditing, setIsEditing] = React.useState(false);
  const [tempValue, setTempValue] = React.useState(row.internalNotes || '');
  const [isSaving, setIsSaving] = React.useState(false);

  React.useEffect(() => {
    if (!isEditing) {
      setTempValue(row.internalNotes || '');
    }
  }, [row.internalNotes, isEditing]);

  const handleSave = async () => {
    setIsSaving(true);
    try {
      await onSave(row.returnId, tempValue);
      setIsEditing(false);
      onNotify('success', 'Note saved successfully');
    } catch (e) {
      onNotify('error', 'Failed to save note');
    } finally {
      setIsSaving(false);
    }
  };

  const handleCancel = () => {
    setTempValue(row.internalNotes || '');
    setIsEditing(false);
  };

  if (isEditing) {
    return (
      <Box
        onClick={(e) => e.stopPropagation()}
        sx={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 200 }}
      >
        <TextField
          fullWidth
          multiline
          minRows={2}
          size="small"
          value={tempValue}
          onChange={(e) => setTempValue(e.target.value)}
          placeholder="Enter note..."
          autoFocus
        />
        <Stack direction="row" spacing={1}>
          <Button
            variant="contained"
            size="small"
            onClick={handleSave}
            disabled={isSaving}
            sx={{ fontSize: '0.7rem', py: 0.5 }}
          >
            {isSaving ? 'Saving...' : 'Save'}
          </Button>
          <Button
            variant="outlined"
            size="small"
            onClick={handleCancel}
            disabled={isSaving}
            sx={{ fontSize: '0.7rem', py: 0.5 }}
          >
            Cancel
          </Button>
        </Stack>
      </Box>
    );
  }

  return (
    <Box
      onClick={(e) => {
        e.stopPropagation();
        setIsEditing(true);
      }}
      sx={{
        cursor: 'pointer',
        minHeight: 30,
        minWidth: 150,
        display: 'flex',
        alignItems: 'center',
        '&:hover': { backgroundColor: 'rgba(0,0,0,0.04)', borderRadius: 1, px: 1 }
      }}
    >
      {row.internalNotes ? (
        <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', fontSize: '0.85rem' }}>
          {row.internalNotes}
        </Typography>
      ) : (
        <Typography variant="caption" color="text.secondary" sx={{ fontStyle: 'italic' }}>
          + Add Note
        </Typography>
      )}
    </Box>
  );
});

const RETURN_ISSUE_OPTIONS_ENDPOINT = '/return-issue-options';

const ACCOUNTABLE_CHIP_COLORS = {
  buyer: { bg: '#7b3f00', color: '#fff' },
  lister: { bg: '#5e35b1', color: '#fff' },
  compliance: { bg: '#1b7a4b', color: '#fff' },
  affiliate: { bg: '#1565c0', color: '#fff' },
  amazon: { bg: '#c62828', color: '#fff' },
  bot: { bg: '#ffcdd2', color: '#b71c1c' },
};
const DEFAULT_CHIP_COLORS = { bg: '#e0e0e0', color: 'rgba(0,0,0,0.87)' };

function getIssueOptionChipColors(field, value) {
  if (field !== 'accountable') return DEFAULT_CHIP_COLORS;
  return ACCOUNTABLE_CHIP_COLORS[String(value || '').trim().toLowerCase()] || DEFAULT_CHIP_COLORS;
}

function IssueOptionChip({ field, value }) {
  const { bg, color } = getIssueOptionChipColors(field, value);
  return (
    <Chip
      label={value}
      size="small"
      sx={{ bgcolor: bg, color, fontWeight: 500, maxWidth: 170, height: 22, fontSize: '0.75rem' }}
    />
  );
}

// --- ACCOUNTABLE / PRODUCT CELL (searchable dropdown backed by managed options) ---
const IssueOptionSelectCell = React.memo(function IssueOptionSelectCell({
  row, field, label, options, onSave, onNotify,
}) {
  const [isSaving, setIsSaving] = React.useState(false);
  const [open, setOpen] = React.useState(false);
  const currentValue = row[field] || '';
  const showChip = Boolean(currentValue) && !open;

  // A row can hold a value that was later renamed or deleted; keep it selectable so it still displays.
  const optionNames = React.useMemo(() => {
    const names = (options || []).map((o) => o.name).filter(Boolean);
    return currentValue && !names.includes(currentValue) ? [...names, currentValue] : names;
  }, [options, currentValue]);

  const handleChange = async (_event, newValue) => {
    const next = newValue || '';
    if (next === currentValue) return;
    setIsSaving(true);
    try {
      await onSave(row.returnId, { [field]: next });
      onNotify('success', `${label} saved`);
    } catch (e) {
      onNotify('error', `Failed to save ${label.toLowerCase()}`);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Box onClick={(e) => e.stopPropagation()} sx={{ minWidth: 190 }}>
      <Autocomplete
        size="small"
        options={optionNames}
        value={currentValue || null}
        onChange={handleChange}
        open={open}
        onOpen={() => setOpen(true)}
        onClose={() => setOpen(false)}
        disabled={isSaving}
        autoHighlight
        renderOption={(props, option) => (
          <li {...props} key={option}>
            <IssueOptionChip field={field} value={option} />
          </li>
        )}
        renderInput={(params) => (
          <TextField
            {...params}
            variant="standard"
            placeholder={showChip ? '' : `Select ${label.toLowerCase()}`}
            inputProps={{
              ...params.inputProps,
              // While closed, the chip represents the value; the raw text only shows while searching.
              style: showChip ? { width: 0, minWidth: 0, padding: 0, opacity: 0 } : undefined,
            }}
            InputProps={{
              ...params.InputProps,
              disableUnderline: true,
              startAdornment: showChip ? <IssueOptionChip field={field} value={currentValue} /> : null,
              sx: { fontSize: '0.8rem' },
            }}
          />
        )}
      />
    </Box>
  );
});

function formatEbayInstant(value) {
  if (!value) return '';
  const raw = typeof value === 'object' ? (value.value || value.formattedValue || '') : value;
  if (!raw) return '';
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return String(raw);
  return date.toLocaleString('en-US', {
    timeZone: 'America/Los_Angeles',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatEbayMoney(amount) {
  if (amount == null || amount === '') return '';
  if (typeof amount !== 'object') return String(amount);
  const value = amount.value ?? amount.convertedFromValue;
  const currency = amount.currency || amount.convertedFromCurrency || '';
  if (value == null || value === '') return '';
  return currency ? `${currency} ${value}` : String(value);
}

function formatReturnDisplayDate(dateStr) {
  if (!dateStr) return '-';
  try {
    return new Date(dateStr).toLocaleString('en-US', {
      timeZone: 'America/Los_Angeles',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '-';
  }
}

// The buyer took the return to an eBay case: eBay closes the return (state CLOSED) and sets
// status ESCALATED. Older rows have eBay's status only in rawData.
const isEscalatedReturn = (row) =>
  String(row?.ebayReturnStatus || row?.rawData?.status || '').toUpperCase() === 'ESCALATED';

const displayReturnStatus = (row) => (isEscalatedReturn(row) ? 'ESCALATED' : (row?.returnStatus || ''));

const RETURN_EXPORT_COLUMNS = {
  returnId: { header: 'returnId', value: (row) => row.returnId || '' },
  orderId: { header: 'orderId', value: (row) => row.orderId || row.legacyOrderId || '' },
  sku: { header: 'SKU', value: (row) => row.sku || '' },
  seller: { header: 'Seller', value: (row) => row.seller?.user?.username || '' },
  buyerLoginName: { header: 'buyerLoginName', value: (row) => row.buyerUsername || '' },
  itemId: { header: 'itemId', value: (row) => row.itemId || '' },
  itemLocation: { header: 'Item location', value: (row) => row.itemLocation || '' },
  status: { header: 'status', value: (row) => displayReturnStatus(row) },
  state: { header: 'state', value: (row) => row.returnState || row.returnStatus || '' },
  reason: { header: 'reason', value: (row) => (row.returnReason || '').toString().replace(/_/g, ' ') },
  reasonType: { header: 'reasonType', value: (row) => row.reasonType || '' },
  returnCloseReason: { header: 'returnCloseReason', value: (row) => (row.returnCloseReason || '').toString().replace(/_/g, ' ') },
  notes: { header: 'notes', value: (row) => row.internalNotes || '' },
  accountable: { header: 'Accountable', value: (row) => row.accountable || '' },  product: { header: 'Product', value: (row) => row.product || '' },
  explanation: { header: 'Explanation', value: (row) => row.explanation || '' },
  refund: { header: 'refund', value: (row) => row.refundAmount?.value ? `${row.refundAmount.currency || 'USD'} ${row.refundAmount.value}` : '' },
  trackingNumber: { header: 'trackingNumber', value: (row) => row.trackingNumber || '' },
  carrierUsed: { header: 'carrierUsed', value: (row) => row.carrierUsed || '' },
  trackingStatus: { header: 'trackingStatus', value: (row) => row.trackingStatus || '' },
  filesCount: { header: 'files', value: (row) => row.filesCount ?? row.files?.length ?? 0 },
  marketplaceId: { header: 'marketplaceId', value: (row) => row.marketplaceId || '' },
  transactionDate: { header: 'transactionDate', value: (row) => formatReturnDisplayDate(row.transactionDate || row.dateSold) },
  created: { header: 'creationDate', value: (row) => formatReturnDisplayDate(row.creationDate) },
  responseDue: { header: 'Response Due (PST)', value: (row) => formatReturnDisplayDate(row.responseDate) },
  remark: { header: 'Remark', value: (row) => row.remark || '' },
  worksheetStatus: { header: 'Worksheet Status', value: (row) => row.worksheetStatus || '' },
};

function buildReturnCsvData(items, columns) {
  const fieldMapping = {};
  columns
    .filter((column) => column.id !== 'action')
    .forEach((column) => {
      if (column.id === 'priorMessage') {
        Object.assign(fieldMapping, priorMessageCsvColumns((row) => row.priorMessageResult));
        return;
      }
      const config = RETURN_EXPORT_COLUMNS[column.id];
      if (!config) return;
      fieldMapping[config.header] = config.value;
    });
  return prepareCSVData(items, fieldMapping);
}

  function buildStoredReturnParams({
    sellerFilter,
    statusFilter,
    orderIdFilter,
    dueFilter,
    responseDueDateFilter,
    priorMessageFilter,
    dateFilter,
    page,
    limit,
  } = {}) {
    const params = {};
    if (page != null) params.page = page;
    if (limit != null) params.limit = limit;
    if (sellerFilter) params.sellerId = sellerFilter;
    if (statusFilter) params.status = statusFilter;
    // Escalated returns have their own ESCALATED option here, so CLOSED leaves them out.
    if (statusFilter === 'CLOSED') params.excludeEscalated = 'true';
    if (orderIdFilter) params.orderId = orderIdFilter;
    if (dueFilter === 'due') params.urgentOnly = 'true';
    if (responseDueDateFilter) params.responseDueDate = responseDueDateFilter;
    if (priorMessageFilter) params.priorMessage = priorMessageFilter;

    if (dateFilter?.mode === 'single' && dateFilter.single) {
      params.startDate = dateFilter.single;
      params.endDate = dateFilter.single;
    } else if (dateFilter?.mode === 'range') {
      if (dateFilter.from) params.startDate = dateFilter.from;
      if (dateFilter.to) params.endDate = dateFilter.to;
    }

    return params;
  }

function humanizeEnum(value) {
  return String(value || '').replace(/_/g, ' ');
}

function ReadField({ label, value }) {
  if (value == null || value === '') return null;
  return (
    <Box>
      <Typography variant="caption" color="text.secondary">{label}</Typography>
      <Typography variant="body2" sx={{ fontSize: '0.85rem', wordBreak: 'break-word' }}>
        {value}
      </Typography>
    </Box>
  );
}

function ReadGrid({ children }) {
  return (
    <Box
      sx={{
        display: 'grid',
        gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' },
        gap: 1.25,
      }}
    >
      {children}
    </Box>
  );
}

function ReturnDetailReadable({ payload }) {
  if (!payload || typeof payload !== 'object') {
    return <Alert severity="info">No detail payload available for this return.</Alert>;
  }

  const summary = payload.summary || {};
  const detail = payload.detail || {};
  const creation = summary.creationInfo || {};
  const item = creation.item || detail.itemDetail || {};
  const refund = summary.sellerTotalRefund?.actualRefundAmount
    || summary.sellerTotalRefund?.estimatedRefundAmount
    || detail.refundInfo?.sellerTotalRefund?.actualRefundAmount
    || detail.refundInfo?.sellerTotalRefund?.estimatedRefundAmount;
  const shipment = detail.returnShipmentInfo?.shipmentTracking
    || detail.returnShipmentInfo?.allShipmentTrackings?.[0]
    || null;
  const comments = creation.comments?.content
    || detail.buyerComments?.content
    || (typeof detail.buyerComments === 'string' ? detail.buyerComments : '');
  const sellerComments = detail.sellerComments?.content
    || (typeof detail.sellerComments === 'string' ? detail.sellerComments : '');

  return (
    <Stack spacing={1.75}>
      <ReadGrid>
        <ReadField label="Return ID" value={summary.returnId} />
        <ReadField label="Order ID" value={summary.orderId} />
        <ReadField label="Buyer" value={summary.buyerLoginName} />
        <ReadField label="Seller" value={summary.sellerLoginName} />
        <ReadField label="Status" value={humanizeEnum(summary.status)} />
        <ReadField label="State" value={humanizeEnum(summary.state)} />
        <ReadField label="Type" value={humanizeEnum(summary.currentType || creation.type)} />
        <ReadField label="Reason" value={humanizeEnum(creation.reason)} />
        <ReadField label="Reason type" value={humanizeEnum(creation.reasonType)} />
        <ReadField label="Close reason" value={humanizeEnum(summary.closeInfo?.returnCloseReason)} />
        <ReadField label="Created" value={formatEbayInstant(creation.creationDate)} />
        <ReadField
          label="Seller respond by"
          value={formatEbayInstant(summary.sellerResponseDue?.respondByDate)}
        />
        <ReadField label="Refund" value={formatEbayMoney(refund)} />
        <ReadField label="Marketplace" value={detail.marketplaceId} />
        <ReadField label="Item ID" value={item.itemId} />
        <ReadField label="Item" value={item.title || item.itemTitle} />
        <ReadField label="Qty" value={item.returnQuantity != null ? String(item.returnQuantity) : ''} />
        <ReadField label="Transaction ID" value={item.transactionId} />
      </ReadGrid>

      {comments ? (
        <>
          <Divider />
          <ReadField label="Buyer comments" value={comments} />
        </>
      ) : null}
      {sellerComments ? <ReadField label="Seller comments" value={sellerComments} /> : null}

      {shipment ? (
        <>
          <Divider />
          <Box>
            <Typography variant="subtitle2" sx={{ mb: 0.75 }}>Return shipment</Typography>
            <ReadGrid>
              <ReadField label="Tracking" value={shipment.trackingNumber} />
              <ReadField
                label="Carrier"
                value={shipment.carrierUsed || shipment.carrierName || shipment.carrierEnum}
              />
              <ReadField label="Method" value={humanizeEnum(shipment.shippingMethod)} />
              <ReadField label="Delivery" value={humanizeEnum(shipment.deliveryStatus)} />
            </ReadGrid>
          </Box>
        </>
      ) : null}
    </Stack>
  );
}

const fmtMoney = (value, prefix = '$') => (
  value == null || value === '' || Number.isNaN(Number(value)) ? null : `${prefix}${Number(value).toFixed(2)}`
);

// The Amazon side of the return's order: what we bought on Amazon for it, from the Order.
function ReturnAmazonReadable({ payload, error }) {
  if (error) return <Alert severity="warning">{error}</Alert>;
  if (payload?.restricted) {
    return <Alert severity="info">Amazon details need access to the All Orders (Fulfilment) page.</Alert>;
  }
  const order = payload?.order;
  if (!order) return <Alert severity="info">No order with Amazon details found for this return.</Alert>;
  const links = order.amazonLinks || [];
  const review = order.linkReview?.status;
  return (
    <Stack spacing={1.5}>
      <ReadGrid>
        <ReadField label="Amazon order ID" value={order.azOrderId} />
        <ReadField label="Amazon account" value={order.amazonAccount} />
        <ReadField label="Sourcing status" value={order.sourcingStatus} />
        <ReadField label="Arriving date" value={order.arrivingDate} />
        <ReadField label="Before tax" value={fmtMoney(order.beforeTax)} />
        <ReadField label="Estimated tax" value={fmtMoney(order.estimatedTax)} />
        <ReadField label="Amazon total (USD)" value={fmtMoney(order.amazonTotal)} />
        <ReadField
          label="Amazon total (INR)"
          value={order.amazonTotalINR != null
            ? `${fmtMoney(order.amazonTotalINR, '₹')}${order.amazonExchangeRate ? ` (rate ${order.amazonExchangeRate})` : ''}`
            : null}
        />
        <ReadField label="Amazon refund" value={fmtMoney(order.amazonRefund)} />
        <ReadField label="Profit (INR)" value={fmtMoney(order.profit, '₹')} />
        <ReadField label="Card" value={order.cardName} />
        <ReadField label="Purchaser" value={order.purchaser} />
        <ReadField
          label="Amazon link review"
          value={review ? `${review}${order.linkReview?.reviewedBy ? ` · ${order.linkReview.reviewedBy}` : ''}` : null}
        />
      </ReadGrid>
      <Box>
        <Typography variant="caption" color="text.secondary">Amazon link</Typography>
        {links.length ? links.map((l) => (
          <Typography key={l.url} variant="body2" sx={{ fontSize: '0.85rem' }}>
            <a href={l.url} target="_blank" rel="noopener noreferrer">{l.asin || l.url}</a>
            {l.sku ? <Box component="span" sx={{ color: 'text.secondary' }}>{`  ·  SKU ${l.sku}`}</Box> : null}
          </Typography>
        )) : (
          <Typography variant="body2" sx={{ fontSize: '0.85rem' }}>No Amazon link found for this SKU.</Typography>
        )}
        {order.linkReview?.alternativeLink ? (
          <Typography variant="body2" sx={{ fontSize: '0.85rem' }}>
            Corrected link: <a href={order.linkReview.alternativeLink} target="_blank" rel="noopener noreferrer">{order.linkReview.alternativeLink}</a>
          </Typography>
        ) : null}
      </Box>
    </Stack>
  );
}

function ReturnTrackingReadable({ payload }) {
  if (!payload || typeof payload !== 'object' || !Object.keys(payload).length) {
    return (
      <Alert severity="info">
        No tracking data yet. eBay needs carrier and tracking number on the return.
      </Alert>
    );
  }
  const history = Array.isArray(payload.scanHistory) ? payload.scanHistory : [];
  return (
    <Stack spacing={1.5}>
      <ReadGrid>
        <ReadField label="Tracking" value={payload.trackingNumber} />
        <ReadField label="Carrier" value={payload.carrierUsed || payload.carrierName} />
        <ReadField label="Status" value={humanizeEnum(payload.trackingStatus)} />
      </ReadGrid>
      {history.length ? (
        <Box>
          <Typography variant="subtitle2" sx={{ mb: 0.75 }}>Scan history</Typography>
          <Stack spacing={0.85}>
            {history.map((event, index) => (
              <Box key={`${event.eventCode || 'scan'}-${index}`}>
                <Typography variant="caption" color="text.secondary">
                  {formatEbayInstant(event.eventTime) || '—'}
                  {event.eventStatus ? ` · ${humanizeEnum(event.eventStatus)}` : ''}
                </Typography>
                <Typography variant="body2" sx={{ fontSize: '0.82rem' }}>
                  {event.eventDesc || humanizeEnum(event.eventCode) || 'Update'}
                </Typography>
              </Box>
            ))}
          </Stack>
        </Box>
      ) : null}
    </Stack>
  );
}

const fileSizeText = (bytes) => {
  const n = Number(bytes) || 0;
  if (!n) return '—';
  return n >= 1024 * 1024 ? `${(n / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
};

// eBay sends file contents base64-encoded; JPEG data starts with /9j/, PNG with iVBOR, GIF R0lG.
const dataUrlFor = (data, fileFormat) => {
  if (!data) return null;
  const format = String(fileFormat || '').toUpperCase();
  let mime = 'image/jpeg';
  if (format === 'PDF' || data.startsWith('JVBER')) mime = 'application/pdf';
  else if (data.startsWith('iVBOR')) mime = 'image/png';
  else if (data.startsWith('R0lG')) mime = 'image/gif';
  return `data:${mime};base64,${data}`;
};

// Buyer's return reason and comment, then each file large (full image from eBay, loaded when
// the tab opens; eBay's own file link only works inside eBay). Click an image to see it full size.
function ReturnFilesReadable({ files, returnId, reason, reasonType, comment }) {
  const list = Array.isArray(files) ? files : [];
  const [full, setFull] = useState({ loading: false, byId: {}, error: '' });
  const [zoom, setZoom] = useState(null);

  useEffect(() => {
    if (!returnId || !list.length) return undefined;
    let cancelled = false;
    setFull({ loading: true, byId: {}, error: '' });
    api.get(`/ebay/returns/${returnId}/files`, { params: { withData: 'true' }, timeout: 60000 })
      .then(({ data }) => {
        if (cancelled) return;
        const byId = {};
        (data.files || []).forEach((f) => { if (f.data) byId[f.fileId] = dataUrlFor(f.data, f.fileFormat); });
        setFull({ loading: false, byId, error: '' });
      })
      .catch((e) => {
        if (!cancelled) setFull({ loading: false, byId: {}, error: e.response?.data?.error || 'Could not load the full images' });
      });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [returnId, list.length]);

  return (
    <Stack spacing={1.5}>
      {(reason || comment) && (
        <Box sx={{ p: 1.5, borderRadius: 1, bgcolor: 'action.hover' }}>
          {reason ? (
            <>
              <Typography variant="caption" color="text.secondary">Return reason</Typography>
              <Typography variant="body2" sx={{ mb: comment ? 1 : 0 }}>
                {humanizeEnum(reason)}{reasonType ? ` (${reasonType})` : ''}
              </Typography>
            </>
          ) : null}
          {comment ? (
            <>
              <Typography variant="caption" color="text.secondary">Buyer comment</Typography>
              <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{comment}</Typography>
            </>
          ) : null}
        </Box>
      )}

      {!list.length && <Alert severity="info">No files uploaded for this return.</Alert>}
      {full.error && <Alert severity="warning">{full.error}</Alert>}

      {list.map((file, index) => {
        const fullUrl = full.byId[file.fileId];
        const isPdf = String(file.fileFormat || '').toUpperCase() === 'PDF';
        const shown = isPdf ? null : (fullUrl || dataUrlFor(file.preview, 'JPEG'));
        return (
          <Box key={file.fileId || index} sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 1, p: 1.5 }}>
            {shown ? (
              <Box
                component="img"
                src={shown}
                alt={file.fileName || 'Return file'}
                onClick={() => fullUrl && setZoom({ src: fullUrl, name: file.fileName })}
                sx={{
                  display: 'block',
                  maxWidth: '100%',
                  maxHeight: 420,
                  mx: 'auto',
                  objectFit: 'contain',
                  borderRadius: 1,
                  cursor: fullUrl ? 'zoom-in' : 'default',
                  filter: fullUrl ? 'none' : 'blur(1px)',
                }}
              />
            ) : null}
            {!fullUrl && full.loading && !isPdf ? (
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', textAlign: 'center', mt: 0.5 }}>
                Loading full image…
              </Typography>
            ) : null}
            <Stack direction="row" spacing={2} sx={{ mt: 1, flexWrap: 'wrap', rowGap: 0.5, alignItems: 'center' }}>
              <Typography variant="body2" sx={{ fontWeight: 600 }}>{file.fileName || file.fileId}</Typography>
              <Typography variant="body2" color="text.secondary">Uploaded by {humanizeEnum(file.submitter) || '—'}</Typography>
              <Typography variant="body2" color="text.secondary">{formatEbayInstant(file.creationDate) || '—'} PT</Typography>
              <Typography variant="body2" color="text.secondary">{humanizeEnum(file.filePurpose)}</Typography>
              <Typography variant="body2" color="text.secondary">{fileSizeText(file.fileSize)}</Typography>
              {fullUrl ? (
                <a href={fullUrl} download={file.fileName || `return-${returnId}-file`}>{isPdf ? 'Download PDF' : 'Download'}</a>
              ) : null}
            </Stack>
          </Box>
        );
      })}

      <Dialog open={Boolean(zoom)} onClose={() => setZoom(null)} maxWidth="lg">
        <DialogTitle>{zoom?.name}</DialogTitle>
        <DialogContent dividers sx={{ p: 1 }}>
          {zoom ? <Box component="img" src={zoom.src} alt={zoom.name || ''} sx={{ display: 'block', maxWidth: '100%', maxHeight: '80vh', mx: 'auto' }} /> : null}
        </DialogContent>
        <DialogActions><Button onClick={() => setZoom(null)}>Close</Button></DialogActions>
      </Dialog>
    </Stack>
  );
}

export default function ReturnPostOrderPage({
  dateFilter: dateFilterProp,
  hideDateFilter = false,
  embedded = false,
}) {
  const [canAddRefund, setCanAddRefund] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('user') || '{}').role === 'superadmin';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (canAddRefund) return;
    api.get('/feature-permissions/refunds.addFromFulfillment/check')
      .then(({ data }) => setCanAddRefund(Boolean(data?.allowed)))
      .catch(() => setCanAddRefund(false));
  }, [canAddRefund]);

  const handleAddToRefunds = async (row) => {
    const ebayOrderId = row.orderId || row.legacyOrderId;
    if (!ebayOrderId) return;
    try {
      const { data } = await api.post('/refunds', { ebayOrderId, type: 'return' });
      setSnackbar({
        open: true,
        message: data.created
          ? `Order ${ebayOrderId} added to Refunds (Return)`
          : `Order ${ebayOrderId} is already in Refunds (Return)`,
        severity: data.created ? 'success' : 'info',
      });
    } catch (e) {
      setSnackbar({ open: true, message: e?.response?.data?.error || 'Failed to add to Refunds', severity: 'error' });
    }
  };
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [fetchPhase, setFetchPhase] = useState(''); // 'search' | 'details' | ''
  const [error, setError] = useState('');
  const [sellers, setSellers] = useState([]);
  const [sellerFilter, setSellerFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [orderIdFilter, setOrderIdFilter] = useState('');
  const [dueFilter, setDueFilter] = useState(''); // '' = all, 'due' = urgent (within 24h), 'not_due' = not urgent
  const [responseDueDateFilter, setResponseDueDateFilter] = useState(''); // Single day filter for response due date
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [snackbar, setSnackbar] = useState({ open: false, message: '', severity: 'success' });
  const [detailDialog, setDetailDialog] = useState({
    open: false,
    row: null,
    loading: false,
    detail: null,
    tracking: null,
    files: null,
    error: '',
  });
  const [detailTab, setDetailTab] = useState(0);
  const [detailShowJson, setDetailShowJson] = useState(false);
  const [actionBusyId, setActionBusyId] = useState('');
  const [actionMenu, setActionMenu] = useState({ anchorEl: null, row: null });
  const [declineDialog, setDeclineDialog] = useState({ open: false, row: null });
  const [declineComments, setDeclineComments] = useState('');
  const [messageDialog, setMessageDialog] = useState({ open: false, row: null, text: '' });
  const [escalateDialog, setEscalateDialog] = useState({ open: false, row: null, comments: '', reason: '' });
  const [labelDialog, setLabelDialog] = useState({
    open: false,
    row: null,
    trackingNumber: '',
    carrierEnum: 'USPS',
    comments: '',
    file: null,
    fileName: '',
  });
  const [uploadDialog, setUploadDialog] = useState({
    open: false, row: null, filePurpose: 'ITEM_RELATED', file: null, fileName: '',
  });
  const [partialDialog, setPartialDialog] = useState({
    open: false, row: null, amount: '', currency: 'USD', comments: '',
  });
  const [exportDialogOpen, setExportDialogOpen] = useState(false);
  const [activityOpen, setActivityOpen] = useState(false);
  const [exportLoading, setExportLoading] = useState(false);
  const [exportSource, setExportSource] = useState('page');
  const limit = 25;

  const ALL_COLUMNS = [
    { id: 'returnId', label: 'returnId' },
    { id: 'orderId', label: 'orderId' },
    { id: 'sku', label: 'SKU' },
    { id: 'seller', label: 'Seller' },
    { id: 'buyerLoginName', label: 'buyerLoginName' },
    { id: 'itemId', label: 'itemId' },
    { id: 'itemLocation', label: 'Item location' },
    { id: 'status', label: 'status' },
    { id: 'state', label: 'state' },
    { id: 'reason', label: 'reason' },
    { id: 'reasonType', label: 'reasonType' },
    { id: 'returnCloseReason', label: 'returnCloseReason' },
    { id: 'notes', label: 'notes' },
    { id: 'accountable', label: 'Accountable' },
    { id: 'product', label: 'Product' },
    { id: 'explanation', label: 'Explanation' },
    { id: 'refund', label: 'refund' },
    { id: 'trackingNumber', label: 'trackingNumber' },
    { id: 'carrierUsed', label: 'carrierUsed' },
    { id: 'trackingStatus', label: 'trackingStatus' },
    { id: 'filesCount', label: 'files' },
    { id: 'marketplaceId', label: 'marketplaceId' },
    { id: 'transactionDate', label: 'transactionDate' },
    { id: 'created', label: 'creationDate' },
    { id: 'priorMessage', label: 'Messaged Before Opening' },
    { id: 'responseDue', label: 'Response Due (PST)' },
    { id: 'remark', label: 'Remark' },
    { id: 'worksheetStatus', label: 'Worksheet Status' },
    { id: 'action', label: 'Action' },
  ];
  const [visibleColumns, setVisibleColumns] = useState(ALL_COLUMNS.map((c) => c.id));
  const [priorMessageFilter, setPriorMessageFilter] = useState('');
  const [priorMessages, setPriorMessages] = useState({ results: {}, loading: false, error: '' });
  const priorMessageRequest = useRef(0);
  const [remarkTemplates, setRemarkTemplates] = useState([]);
  const [pendingRemarkUpdate, setPendingRemarkUpdate] = useState(null);
  const [editableRemarkMessage, setEditableRemarkMessage] = useState('');
  const [remarkAttachments, setRemarkAttachments] = useState([]);
  const [sendingRemarkMessage, setSendingRemarkMessage] = useState(false);
  const fileInputRefRemark = useRef(null);
  useEffect(() => {
    loadRemarkTemplates()
      .then((templates) => setRemarkTemplates(templates))
      .catch((err) => console.warn('Failed to load remark templates:', err));
  }, []);
  const [selectedReturn, setSelectedReturn] = useState(null);
  const [issueOptions, setIssueOptions] = useState({ accountable: [], product: [], explanation: [] });
  const [manageIssueOptionType, setManageIssueOptionType] = useState(null);

  async function loadIssueOptions(type) {
    try {
      const { data } = await api.get(`${RETURN_ISSUE_OPTIONS_ENDPOINT}/${type}`);
      setIssueOptions((prev) => ({ ...prev, [type]: Array.isArray(data) ? data : [] }));
    } catch (e) {
      console.error(`Failed to load ${type} options`, e);
    }
  }

  useEffect(() => {
    loadIssueOptions('accountable');
    loadIssueOptions('product');
    loadIssueOptions('explanation');
  }, []);

  const internalDateFilter = useMemo(
    () => ({ mode: 'all', single: '', from: '', to: '' }),
    []
  );
  const dateFilter = dateFilterProp ?? internalDateFilter;

  // The "Who did what" dialog follows the page's seller and date filters only.
  const activityFilters = useMemo(
    () => buildStoredReturnParams({ sellerFilter, dateFilter }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sellerFilter, dateFilter.mode, dateFilter.single, dateFilter.from, dateFilter.to]
  );
  const activitySellerLabel = useMemo(() => {
    const seller = sellers.find((x) => x._id === sellerFilter);
    return sellerFilter ? (seller?.user?.username || 'One seller') : 'All sellers';
  }, [sellers, sellerFilter]);

  useEffect(() => {
    api.get('/sellers/all')
      .then((res) => setSellers(sortSellersByName(res.data || [])))
      .catch(() => setSellers([]));
  }, []);

  useEffect(() => {
    loadStored();
  }, [dateFilter, sellerFilter, statusFilter, orderIdFilter, dueFilter, responseDueDateFilter, priorMessageFilter, page]);

  // Separate from the table load, so a slow or failed check never blocks the rows
  async function loadPriorMessages() {
    priorMessageRequest.current += 1;
    const request = priorMessageRequest.current;
    setPriorMessages((prev) => ({ ...prev, loading: true, error: '' }));
    try {
      const params = buildStoredReturnParams({
        sellerFilter, statusFilter, orderIdFilter, dueFilter, responseDueDateFilter, dateFilter,
      });
      const { data } = await api.get('/ebay/stored-returns/prior-messages', { params, timeout: 60000 });
      if (request !== priorMessageRequest.current) return;
      setPriorMessages({ results: data.results || {}, loading: false, error: '' });
    } catch (e) {
      if (request !== priorMessageRequest.current) return;
      console.error('Prior message check failed:', e);
      setPriorMessages({ results: {}, loading: false, error: 'Message check failed. Click Refresh to retry.' });
    }
  }

  useEffect(() => {
    setPriorMessages((prev) => ({ ...prev, loading: true, error: '' }));
    const timer = setTimeout(loadPriorMessages, 400); // the order ID filter changes on every keystroke
    return () => clearTimeout(timer);
  }, [dateFilter, sellerFilter, statusFilter, orderIdFilter, dueFilter, responseDueDateFilter]);

  useEffect(() => {
    setPage(1);
  }, [dateFilter.mode, dateFilter.single, dateFilter.from, dateFilter.to, sellerFilter, statusFilter, orderIdFilter, dueFilter, responseDueDateFilter, priorMessageFilter]);

  async function loadStored() {
    setLoading(true);
    setError('');
    try {
      const params = buildStoredReturnParams({
        sellerFilter,
        statusFilter,
        orderIdFilter,
        dueFilter,
        responseDueDateFilter,
        priorMessageFilter,
        dateFilter,
        page,
        limit,
      });
      const res = await api.get('/ebay/stored-returns', { params, timeout: 60000 });
      let returns = res.data.returns || [];
      
      setRows(returns);
      setTotalPages(res.data.pagination?.totalPages || 1);
      setTotalCount(res.data.pagination?.totalReturns || res.data.totalReturns || 0);
    } catch (e) {
      if (e.code === 'ECONNABORTED') {
        setError('Loading returns timed out. Try again or narrow filters.');
      } else {
        setError(e.response?.data?.error || e.message);
      }
      setRows([]);
    } finally {
      setLoading(false);
    }
  }

  async function handleExportCsv() {
    setExportLoading(true);
    setError('');
    try {
      let exportRows = rows;

      if (exportSource === 'all') {
        const params = buildStoredReturnParams({
          sellerFilter,
          statusFilter,
          orderIdFilter,
          dueFilter,
          responseDueDateFilter,
          priorMessageFilter,
          dateFilter,
        });
        exportRows = await fetchAllPages('/ebay/stored-returns', params, {
          itemsKey: 'returns',
          pagesKey: 'totalPages',
          limit: 200,
          timeout: 120000,
        });
      }

      if (!Array.isArray(exportRows) || exportRows.length === 0) {
        setSnackbar({ open: true, severity: 'info', message: 'No rows to export.' });
        return;
      }

      const csvData = buildReturnCsvData(
        exportRows.map((row) => ({ ...row, priorMessageResult: priorMessages.results[row._id] })),
        ALL_COLUMNS
      );
      downloadCSV(csvData, exportSource === 'all' ? 'Return_PostOrder_API_All' : 'Return_PostOrder_API');
      setExportDialogOpen(false);
      setSnackbar({
        open: true,
        severity: 'success',
        message: `Exported ${exportRows.length} return rows${exportSource === 'all' ? ' from all matching pages' : ''}`,
      });
    } catch (e) {
      setError(`Failed to export CSV: ${e.response?.data?.error || e.message}`);
    } finally {
      setExportLoading(false);
    }
  }

  function clearBuyerMessageIndicator(payload = {}) {
    const payloadOrderId = String(payload.orderId || '').trim();
    const payloadBuyer = String(payload.buyerUsername || '').trim();
    const payloadItemId = String(payload.itemId || '').trim();

    setRows((prev) => prev.map((row) => {
      const rowOrderIds = [row.orderId, row.legacyOrderId]
        .map((value) => String(value || '').trim())
        .filter(Boolean);
      const rowBuyer = String(row.buyerUsername || row.buyerLoginName || '').trim();
      const rowItemId = String(row.itemId || '').trim();
      const isMatch = payloadOrderId
        ? rowOrderIds.includes(payloadOrderId)
        : Boolean(payloadBuyer && payloadItemId && rowBuyer === payloadBuyer && rowItemId === payloadItemId);

      return isMatch
        ? { ...row, hasUnreadBuyerMessage: false, messageUnreadCount: 0, lastSellerMessageAt: new Date().toISOString() }
        : row;
    }));
  }

  async function fetchFromEbayAndEnrich() {
    setFetching(true);
    setFetchPhase('search');
    setError('');
    try {
      // 1) Sync return/search (same as Return Search "Fetch from eBay")
      const res = await api.post('/ebay/fetch-returns', {}, { timeout: 180000 });
      const newCount = res.data.totalNewReturns || 0;
      const updatedCount = res.data.totalUpdatedReturns || 0;
      const errCount = res.data.errors?.length || 0;
      setSellerFilter('');
      setPage(1);
      await loadStored();

      // Full eBay detail (history) for new and changed returns is loaded by the server in the
      // background after the fetch, so the button doesn't wait on one eBay call per return.
      const searchFailed = errCount && !newCount && !updatedCount;
      setSnackbar({
        open: true,
        severity: searchFailed ? 'error' : errCount ? 'warning' : 'success',
        message: `Synced ${newCount} new, ${updatedCount} updated${errCount ? ` (${errCount} seller error(s))` : ''}; return history refreshes in the background.`,
      });
      await loadStored();
      loadPriorMessages();
    } catch (e) {
      const msg = e.code === 'ECONNABORTED'
        ? 'Fetch timed out. Try again or use Refresh to reload stored rows.'
        : (e.response?.data?.error || e.message);
      setError(msg);
    } finally {
      setFetching(false);
      setFetchPhase('');
    }
  }

  async function openApiDetails(row) {
    setDetailTab(0);
    setDetailShowJson(false);
    setDetailDialog({
      open: true,
      row,
      loading: true,
      detail: null,
      tracking: null,
      files: null,
      error: '',
    });
    try {
      const [detailRes, filesRes, trackingRes, amazonRes] = await Promise.allSettled([
        api.get(`/ebay/returns/${row.returnId}/detail`),
        api.get(`/ebay/returns/${row.returnId}/files`),
        api.get(`/ebay/returns/${row.returnId}/tracking`),
        api.get(`/ebay/returns/${row.returnId}/amazon`),
      ]);
      const errParts = [];
      if (detailRes.status === 'rejected') {
        errParts.push(detailRes.reason?.response?.data?.error || 'detail failed');
      }
      if (filesRes.status === 'rejected') {
        errParts.push(filesRes.reason?.response?.data?.error || 'files failed');
      }
      if (trackingRes.status === 'rejected') {
        errParts.push(trackingRes.reason?.response?.data?.error || 'tracking failed');
      }
      setDetailDialog({
        open: true,
        row,
        loading: false,
        detail: detailRes.status === 'fulfilled' ? detailRes.value.data : null,
        files: filesRes.status === 'fulfilled' ? filesRes.value.data : null,
        tracking: trackingRes.status === 'fulfilled' ? trackingRes.value.data : null,
        amazon: amazonRes.status === 'fulfilled' ? amazonRes.value.data : null,
        amazonError: amazonRes.status === 'rejected'
          ? (amazonRes.reason?.response?.data?.error || 'Amazon details failed to load')
          : '',
        error: errParts.join(' | '),
      });
    } catch (e) {
      setDetailDialog({
        open: true,
        row,
        loading: false,
        detail: null,
        tracking: null,
        files: null,
        error: e.response?.data?.error || e.message,
      });
    }
  }

  async function handleNotesSave(returnId, notesText) {
    await api.patch(`/ebay/returns/${returnId}/notes`, { notes: notesText });
    setRows(prev => prev.map(r => r.returnId === returnId ? { ...r, internalNotes: notesText } : r));
  }

  async function handleIssueFieldsSave(returnId, fields) {
    await api.patch(`/ebay/returns/${returnId}/issue-fields`, fields);
    setRows(prev => prev.map(r => r.returnId === returnId ? { ...r, ...fields } : r));
  }

  const renderManageableHeader = (label, type) => (
    <Stack direction="row" alignItems="center" spacing={0.5}>
      <span>{label}</span>
      <Tooltip title={`Manage ${label} options`}>
        <IconButton size="small" onClick={() => setManageIssueOptionType(type)} sx={{ color: 'inherit', p: 0.25 }}>
          <EditIcon sx={{ fontSize: 16 }} />
        </IconButton>
      </Tooltip>
    </Stack>
  );

  const handleNotify = (severity, message) => {
    setSnackbar({ open: true, message, severity });
  };

  const handleCopy = (text) => {
    if (!text || text === '-') return;
    navigator?.clipboard?.writeText?.(String(text));
  };

  const formatDate = formatReturnDisplayDate;

  const getStatusColor = (status) => {
    const s = String(status || '').toUpperCase();
    if (s.includes('CLOSED')) return 'default';
    if (s.includes('REQUEST')) return 'warning';
    if (s.includes('SHIP') || s.includes('LABEL')) return 'info';
    return 'primary';
  };

  // Check if response due date is within next 24 hours (for DUE badge)
  const isResponseDue = (responseDate) => {
    if (!responseDate) return false;
    const dueDate = new Date(responseDate);
    const now = new Date();
    const diff = dueDate.getTime() - now.getTime();
    return diff > 0 && diff < 24 * 60 * 60 * 1000;
  };

  // Check if response due date is within next 24 hours
  const isResponseUrgent24hrs = (responseDate) => {
    if (!responseDate) return false;
    const dueDate = new Date(responseDate);
    const now = new Date();
    const diff = dueDate.getTime() - now.getTime();
    return diff > 0 && diff < 24 * 60 * 60 * 1000;
  };

  // Check if response due date is within next 2 days
  const isResponseUrgent = (responseDate) => {
    if (!responseDate) return false;
    const dueDate = new Date(responseDate);
    const now = new Date();
    return dueDate.getTime() - now.getTime() > 0 && dueDate.getTime() - now.getTime() < 2 * 24 * 60 * 60 * 1000;
  };

  // Check if response due date has already passed
  const isResponseOverdue = (responseDate) => {
    if (!responseDate) return false;
    return new Date(responseDate) < new Date();
  };

  // Handle worksheet status change
  const handleWorksheetStatusChange = async (returnId, newStatus) => {
    try {
      await api.patch(`/ebay/returns/${returnId}/worksheet-status`, { worksheetStatus: newStatus });
      // Update local state
      setRows(prevRows =>
        prevRows.map(row =>
          row.returnId === returnId ? { ...row, worksheetStatus: newStatus } : row
        )
      );
      setSnackbar({ open: true, message: 'Worksheet status updated', severity: 'success' });
    } catch (err) {
      console.error('Failed to update worksheet status:', err);
      setSnackbar({ open: true, message: 'Failed to update worksheet status', severity: 'error' });
    }
  };

  const saveRemarkValue = async (row, remark) => {
    if (!row.orderId) {
      setSnackbar({ open: true, message: 'Order ID not found', severity: 'error' });
      return false;
    }
    try {
      const { data } = await api.patch(`/ebay/orders/${row.orderId}/manual-fields`, { remark });
      setRows(prevRows =>
        prevRows.map(r => (r.orderId === row.orderId ? { ...r, remark, ...remarkAuditFrom(data?.order) } : r))
      );
      setSnackbar({ open: true, message: 'Remark saved successfully', severity: 'success' });
      return true;
    } catch (err) {
      console.error('Failed to save remark:', err);
      setSnackbar({ open: true, message: err.response?.data?.error || 'Failed to save remark', severity: 'error' });
      return false;
    }
  };

  const closeRemarkDialog = () => {
    setPendingRemarkUpdate(null);
    setEditableRemarkMessage('');
    setRemarkAttachments([]);
  };

  const handleRemarkSave = async (row, remark) => {
    const templateText = findRemarkTemplateText(remarkTemplates, remark);
    if (!templateText) {
      saveRemarkValue(row, remark);
      return;
    }
    const buyerFullName = row.buyerName || row.shippingFullName || row.buyerUsername || 'Customer';
    const buyerFirstName = String(buyerFullName).trim().split(/\s+/)[0] || 'Customer';
    const itemTitle = await resolveItemTitle(templateText, row);
    setPendingRemarkUpdate({ row, remarkValue: remark });
    setEditableRemarkMessage(
      String(templateText)
        .replace(/\{\{buyer_first_name\}\}/g, buyerFirstName)
        .replace(/\{\{buyer_name\}\}/g, buyerFullName)
        .replace(/\{\{order_id\}\}/g, row.orderId || '')
        .replace(/\{\{item_title\}\}|\{title\}/gi, itemTitle)
    );
    setRemarkAttachments([]);
  };

  const handleRemarkFileSelect = async (event) => {
    const files = Array.from(event.target.files || []);
    if (!files.length) return;
    const formData = new FormData();
    files.forEach((file) => formData.append('files', file));
    try {
      const { data } = await api.post('/upload', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      const uploaded = (data.urls || []).map((url, index) => ({ url, name: files[index]?.name || 'Attachment' }));
      setRemarkAttachments((prev) => [...prev, ...uploaded]);
    } catch (e) {
      setSnackbar({ open: true, severity: 'error', message: e.response?.data?.error || e.message || 'Failed to upload attachment' });
    } finally {
      if (fileInputRefRemark.current) fileInputRefRemark.current.value = '';
    }
  };

  const handleSkipRemarkMessage = async () => {
    if (!pendingRemarkUpdate) return;
    if (await saveRemarkValue(pendingRemarkUpdate.row, pendingRemarkUpdate.remarkValue)) closeRemarkDialog();
  };

  const handleConfirmRemarkMessage = async () => {
    if (!pendingRemarkUpdate) return;
    setSendingRemarkMessage(true);
    try {
      const { row, remarkValue } = pendingRemarkUpdate;
      await api.post('/ebay/send-message', {
        orderId: row.orderId,
        buyerUsername: row.buyerUsername,
        itemId: row.itemId,
        sellerId: row.seller?._id || row.seller || undefined,
        body: editableRemarkMessage,
        subject: `Regarding Order #${row.orderId}`,
        mediaUrls: remarkAttachments.map((a) => a.url),
      });
      clearBuyerMessageIndicator({
        orderId: row.orderId,
        buyerUsername: row.buyerUsername,
        itemId: row.itemId,
      });
      if (!(await saveRemarkValue(row, remarkValue))) return;
      closeRemarkDialog();
      setSnackbar({ open: true, severity: 'success', message: `Message sent and remark updated to "${remarkValue}"` });
    } catch (e) {
      setSnackbar({ open: true, severity: 'error', message: e.response?.data?.error || e.message || 'Failed to send message' });
    } finally {
      setSendingRemarkMessage(false);
    }
  };

  const getSellerActionTypes = (row) => {
    const fromDoc = row?.sellerAvailableOptions;
    const fromRaw = row?.rawData?.sellerAvailableOptions
      || row?.rawDetail?.summary?.sellerAvailableOptions
      || row?.rawDetail?.sellerAvailableOptions;
    const list = Array.isArray(fromDoc) && fromDoc.length
      ? fromDoc
      : (Array.isArray(fromRaw) ? fromRaw : []);
    return new Set(
      list.map((o) => String(o?.actionType || '').toUpperCase()).filter(Boolean)
    );
  };

  const canSellerRespond = (row) => {
    const status = String(row?.returnStatus || '').toUpperCase();
    const state = String(row?.returnState || '').toUpperCase();
    if (status.includes('CLOSED') || state.includes('CLOSED')) return false;

    const actions = getSellerActionTypes(row);
    if (actions.size > 0) {
      return (
        actions.has('SELLER_APPROVE_REQUEST')
        || actions.has('SELLER_DECLINE_REQUEST')
        || actions.has('SELLER_ISSUE_REFUND')
        || actions.has('SELLER_MARK_AS_RECEIVED')
        || actions.has('MARK_AS_RECEIVED')
      );
    }

    // Fallback when options not enriched yet
    return (
      status.includes('REQUEST')
      || status.includes('WAITING')
      || status.includes('ITEM')
      || status.includes('LABEL')
      || status.includes('DELIVER')
      || !status
    );
  };

  const canApprove = (row) => {
    const actions = getSellerActionTypes(row);
    if (actions.size === 0) return canSellerRespond(row);
    return actions.has('SELLER_APPROVE_REQUEST');
  };

  const canDecline = (row) => {
    const actions = getSellerActionTypes(row);
    if (actions.size === 0) return false;
    return actions.has('SELLER_DECLINE_REQUEST');
  };

  const canIssueRefund = (row) => {
    const actions = getSellerActionTypes(row);
    if (actions.size === 0) return canSellerRespond(row);
    return actions.has('SELLER_ISSUE_REFUND');
  };

  const canMarkReceived = (row) => {
    const actions = getSellerActionTypes(row);
    if (actions.size === 0) return false;
    return actions.has('SELLER_MARK_AS_RECEIVED') || actions.has('MARK_AS_RECEIVED');
  };

  const canEscalate = (row) => {
    const actions = getSellerActionTypes(row);
    if (actions.size === 0) return canSellerRespond(row);
    return actions.has('SELLER_ESCALATE') || actions.has('ESCALATE');
  };

  const canSendMessage = (row) => {
    const actions = getSellerActionTypes(row);
    if (actions.size === 0) return true;
    return actions.has('SELLER_SEND_MESSAGE') || actions.has('SEND_MESSAGE');
  };

  const canOfferPartial = (row) => {
    const actions = getSellerActionTypes(row);
    if (actions.size === 0) return canSellerRespond(row);
    return actions.has('SELLER_OFFER_PARTIAL_REFUND');
  };

  const canAddLabel = (row) => {
    const actions = getSellerActionTypes(row);
    // eBay requires Accept/Approve first; label upload comes on the next step.
    if (actions.has('SELLER_APPROVE_REQUEST')) return false;
    if (actions.size === 0) return canSellerRespond(row);
    return (
      actions.has('SELLER_PROVIDE_LABEL')
      || actions.has('SELLER_UPLOAD_LABEL')
      || actions.has('ADD_SHIPPING_LABEL')
      || actions.has('SELLER_PRINT_SHIPPING_LABEL')
    );
  };

  const canUploadFile = (row) => {
    const status = String(row?.returnStatus || '').toUpperCase();
    const state = String(row?.returnState || '').toUpperCase();
    // File upload is allowed on open returns; eBay often does not list SUBMIT_FILE in sellerAvailableOptions.
    return !(status.includes('CLOSED') || state.includes('CLOSED'));
  };

  const mergeUpdatedRow = (updated) => {
    if (!updated?.returnId) return;
    setRows((prev) => prev.map((r) => (r.returnId === updated.returnId ? { ...r, ...updated } : r)));
  };

  const closeActionMenu = () => setActionMenu({ anchorEl: null, row: null });

  async function runRowAction(row, fn) {
    if (!row?.returnId) return;
    setActionBusyId(row.returnId);
    setError('');
    closeActionMenu();
    try {
      await fn();
    } catch (e) {
      const msg = e.response?.data?.error || e.message;
      setError(msg);
      setSnackbar({ open: true, severity: 'error', message: msg });
    } finally {
      setActionBusyId('');
    }
  }

  async function handleApprove(row) {
    if (!row?.returnId) return;
    if (!window.confirm(
      `Accept return ${row.returnId}?\n\nSame as eBay “Accept the return”. After this you can upload a return shipping label.`
    )) return;
    await runRowAction(row, async () => {
      const { data } = await api.post(`/ebay/returns/${row.returnId}/decide`, { decision: 'APPROVE' });
      const updated = data.return || { ...row, returnStatus: 'APPROVED' };
      mergeUpdatedRow(updated);
      setSnackbar({
        open: true,
        severity: 'success',
        message: data.message || `Accepted return ${row.returnId}. Next: upload a return label.`,
      });
      // Mirror eBay: after Accept, go to Provide / Upload return shipping label
      setLabelDialog({
        open: true,
        row: updated,
        trackingNumber: updated.trackingNumber || '',
        carrierEnum: updated.carrierUsed || 'USPS',
        comments: '',
        file: null,
        fileName: '',
      });
    });
  }

  function openDeclineDialog(row) {
    closeActionMenu();
    setDeclineComments('');
    setDeclineDialog({ open: true, row });
  }

  async function handleDecline() {
    const row = declineDialog.row;
    if (!row?.returnId) return;
    setActionBusyId(row.returnId);
    setError('');
    try {
      const body = { decision: 'DECLINE' };
      if (declineComments.trim()) body.comments = declineComments.trim();
      const { data } = await api.post(`/ebay/returns/${row.returnId}/decide`, body);
      mergeUpdatedRow(data.return);
      setDeclineDialog({ open: false, row: null });
      setDeclineComments('');
      setSnackbar({ open: true, severity: 'success', message: data.message || `Declined ${row.returnId}` });
    } catch (e) {
      const msg = e.response?.data?.error || e.message;
      setError(msg);
      setSnackbar({ open: true, severity: 'error', message: msg });
    } finally {
      setActionBusyId('');
    }
  }

  async function handleIssueRefund(row) {
    if (!row?.returnId) return;
    if (!window.confirm(`Issue refund for return ${row.returnId}?`)) return;
    await runRowAction(row, async () => {
      const { data } = await api.post(`/ebay/returns/${row.returnId}/issue-refund`);
      mergeUpdatedRow(data.return);
      setSnackbar({ open: true, severity: 'success', message: data.message || `Refunded ${row.returnId}` });
    });
  }

  async function handleMarkReceived(row) {
    if (!row?.returnId) return;
    if (!window.confirm(`Mark return ${row.returnId} as received?`)) return;
    await runRowAction(row, async () => {
      const { data } = await api.post(`/ebay/returns/${row.returnId}/mark-as-received`);
      mergeUpdatedRow(data.return);
      setSnackbar({ open: true, severity: 'success', message: data.message || `Marked received ${row.returnId}` });
    });
  }

  async function handleEscalateSubmit() {
    const row = escalateDialog.row;
    if (!row?.returnId) return;
    setActionBusyId(row.returnId);
    try {
      const { data } = await api.post(`/ebay/returns/${row.returnId}/escalate`, {
        comments: escalateDialog.comments || undefined,
        reason: escalateDialog.reason || undefined,
      });
      mergeUpdatedRow(data.return);
      setEscalateDialog({ open: false, row: null, comments: '', reason: '' });
      setSnackbar({ open: true, severity: 'success', message: data.message || `Escalated ${row.returnId}` });
    } catch (e) {
      const msg = e.response?.data?.error || e.message;
      setError(msg);
      setSnackbar({ open: true, severity: 'error', message: msg });
    } finally {
      setActionBusyId('');
    }
  }

  async function handleSendMessageSubmit() {
    const row = messageDialog.row;
    if (!row?.returnId || !messageDialog.text.trim()) return;
    setActionBusyId(row.returnId);
    try {
      const { data } = await api.post(`/ebay/returns/${row.returnId}/send-message`, {
        message: messageDialog.text.trim(),
      });
      clearBuyerMessageIndicator({
        orderId: row.orderId,
        buyerUsername: row.buyerUsername,
        itemId: row.itemId,
      });
      setMessageDialog({ open: false, row: null, text: '' });
      setSnackbar({ open: true, severity: 'success', message: data.message || 'Message sent' });
    } catch (e) {
      const msg = e.response?.data?.error || e.message;
      setError(msg);
      setSnackbar({ open: true, severity: 'error', message: msg });
    } finally {
      setActionBusyId('');
    }
  }

  async function handleLabelSubmit() {
    const row = labelDialog.row;
    if (!row?.returnId) return;
    if (!labelDialog.trackingNumber.trim()) return;
    if (!labelDialog.carrierEnum.trim()) return;
    if (!labelDialog.file) {
      setSnackbar({
        open: true,
        severity: 'error',
        message: 'Choose a return label file (PDF or image), same as eBay Seller Hub.',
      });
      return;
    }
    setActionBusyId(row.returnId);
    try {
      const file = labelDialog.file;
      const dataB64 = await fileToBase64(file);
      const fileFormat = guessFileFormat(file);
      const { data } = await api.post(`/ebay/returns/${row.returnId}/upload-shipping-label`, {
        trackingNumber: labelDialog.trackingNumber.trim(),
        carrierEnum: labelDialog.carrierEnum.trim(),
        comments: labelDialog.comments.trim() || undefined,
        fileName: labelDialog.fileName || file.name || `return-label-${row.returnId}`,
        data: dataB64,
        ...(fileFormat ? { fileFormat } : {}),
      });
      mergeUpdatedRow(data.return);
      if (labelDialog.comments.trim()) {
        clearBuyerMessageIndicator({
          orderId: row.orderId,
          buyerUsername: row.buyerUsername,
          itemId: row.itemId,
        });
      }
      setLabelDialog({
        open: false, row: null, trackingNumber: '', carrierEnum: 'USPS', comments: '', file: null, fileName: '',
      });
      setSnackbar({ open: true, severity: 'success', message: data.message || 'Return label uploaded' });
    } catch (e) {
      const msg = e.response?.data?.error || e.message;
      setError(msg);
      setSnackbar({ open: true, severity: 'error', message: msg });
    } finally {
      setActionBusyId('');
    }
  }

  async function fileToBase64(file) {
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(reader.error || new Error('Failed to read file'));
      reader.readAsDataURL(file);
    });
    const commaIdx = dataUrl.indexOf(',');
    return commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  }

  function guessFileFormat(file) {
    const mime = String(file?.type || '').toLowerCase();
    if (mime.includes('jpeg') || mime.includes('jpg')) return 'JPEG';
    if (mime.includes('png')) return 'PNG';
    if (mime.includes('gif')) return 'GIF';
    if (mime.includes('bmp')) return 'BMP';
    if (mime.includes('tif')) return 'TIFF';
    if (mime.includes('pdf')) return 'PDF';
    const name = String(file?.name || '').toLowerCase();
    if (name.endsWith('.jpg') || name.endsWith('.jpeg')) return 'JPEG';
    if (name.endsWith('.png')) return 'PNG';
    if (name.endsWith('.gif')) return 'GIF';
    if (name.endsWith('.bmp')) return 'BMP';
    if (name.endsWith('.tif') || name.endsWith('.tiff')) return 'TIFF';
    if (name.endsWith('.pdf')) return 'PDF';
    return '';
  }

  async function handleUploadSubmit() {
    const row = uploadDialog.row;
    if (!row?.returnId || !uploadDialog.file) return;
    setActionBusyId(row.returnId);
    try {
      const file = uploadDialog.file;
      const dataB64 = await fileToBase64(file);
      const fileFormat = guessFileFormat(file);
      const { data } = await api.post(`/ebay/returns/${row.returnId}/file-upload`, {
        filePurpose: uploadDialog.filePurpose || 'ITEM_RELATED',
        fileName: uploadDialog.fileName || file.name || `return-${row.returnId}`,
        data: dataB64,
        ...(fileFormat ? { fileFormat } : {}),
      });
      mergeUpdatedRow(data.return);
      setUploadDialog({ open: false, row: null, filePurpose: 'ITEM_RELATED', file: null, fileName: '' });
      setSnackbar({ open: true, severity: 'success', message: data.message || 'File uploaded' });
    } catch (e) {
      const msg = e.response?.data?.error || e.message;
      setError(msg);
      setSnackbar({ open: true, severity: 'error', message: msg });
    } finally {
      setActionBusyId('');
    }
  }

  async function handlePartialSubmit() {
    const row = partialDialog.row;
    if (!row?.returnId || !partialDialog.amount) return;
    setActionBusyId(row.returnId);
    try {
      const body = {
        decision: 'OFFER_PARTIAL_REFUND',
        partialRefundAmount: {
          value: String(partialDialog.amount),
          currency: partialDialog.currency || 'USD',
        },
      };
      if (partialDialog.comments.trim()) body.comments = partialDialog.comments.trim();
      const { data } = await api.post(`/ebay/returns/${row.returnId}/decide`, body);
      mergeUpdatedRow(data.return);
      setPartialDialog({ open: false, row: null, amount: '', currency: 'USD', comments: '' });
      setSnackbar({ open: true, severity: 'success', message: data.message || 'Partial refund offered' });
    } catch (e) {
      const msg = e.response?.data?.error || e.message;
      setError(msg);
      setSnackbar({ open: true, severity: 'error', message: msg });
    } finally {
      setActionBusyId('');
    }
  }

  const jsonBlock = (value, { maxHeight = 420 } = {}) => (
    <Box
      component="pre"
      sx={{
        m: 0,
        p: 1.5,
        bgcolor: '#0f172a',
        color: '#e2e8f0',
        borderRadius: 1.5,
        fontSize: '0.72rem',
        lineHeight: 1.45,
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
        overflow: 'auto',
        maxHeight,
        border: '1px solid',
        borderColor: 'grey.800',
      }}
    >
      {JSON.stringify(value ?? {}, null, 2)}
    </Box>
  );

  const closeDetailDialog = () => {
    setDetailDialog({
      open: false, row: null, loading: false, detail: null, tracking: null, files: null, error: '',
    });
    setDetailTab(0);
    setDetailShowJson(false);
  };

  const detailPayload = detailDialog.detail?.data || detailDialog.row?.rawDetail || null;
  const trackingPayload = detailDialog.tracking?.data || detailDialog.row?.rawTracking || null;
  const filesPayload = detailDialog.files?.files || detailDialog.row?.files || [];
  const detailSummary = detailPayload?.summary || {};
  const filesCount = Array.isArray(filesPayload) ? filesPayload.length : 0;
  const hasTrackingData = trackingPayload && Object.keys(trackingPayload).length > 0;
  const trackingMissing = String(detailDialog.error || '').toLowerCase().includes('tracking requires');

  const copyJson = (value, label) => {
    const text = JSON.stringify(value ?? {}, null, 2);
    navigator?.clipboard?.writeText?.(text);
    setSnackbar({ open: true, severity: 'success', message: `Copied ${label}` });
  };

  return (
    <Box>
      {!embedded && (
        <Stack direction="row" alignItems="center" spacing={1} mb={1.5}>
          <AssignmentReturnIcon color="primary" />
          <Typography variant="h5" fontWeight="bold">
            Return API
          </Typography>
        </Stack>
      )}

      <Alert severity="info" sx={{ mb: 1.5 }}>
        Full Return Call Index: search, get, files, tracking, decide, issue_refund, mark_as_received,
        escalate, send_message, add_shipping_label, and file/upload.
      </Alert>

      <Stack
        direction="row"
        spacing={1}
        mb={1.5}
        alignItems="center"
        justifyContent="space-between"
        flexWrap="wrap"
        useFlexGap
      >
        <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
          <Tooltip title="Search returns, then fill missing detail in one FULL call per new row">
            <span>
              <Button
                size="small"
                variant="contained"
                sx={yellowFilledButtonSx}
                startIcon={fetching ? <CircularProgress size={16} color="inherit" /> : <RefreshIcon />}
                onClick={fetchFromEbayAndEnrich}
                disabled={fetching}
              >
                {fetchPhase === 'details'
                  ? 'Loading details...'
                  : fetching
                    ? 'Fetching search...'
                    : 'Fetch from eBay'}
              </Button>
            </span>
          </Tooltip>

          <FormControl size="small" sx={{ minWidth: 140 }}>
            <InputLabel shrink>Seller</InputLabel>
            <Select
              value={sellerFilter}
              label="Seller"
              onChange={(e) => setSellerFilter(e.target.value)}
              displayEmpty
              notched
            >
              <MenuItem value="">All Sellers</MenuItem>
              {sellers.map((s) => (
                <MenuItem key={s._id} value={s._id}>
                  {s.user?.username || s._id}
                </MenuItem>
              ))}
            </Select>
          </FormControl>

          <FormControl size="small" sx={{ minWidth: 160 }}>
            <InputLabel>Status</InputLabel>
            <Select
              value={statusFilter}
              label="Status"
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <MenuItem value="">All Statuses</MenuItem>
              <MenuItem value="RETURN_REQUESTED">RETURN_REQUESTED</MenuItem>
              <MenuItem value="ITEM_READY_TO_SHIP">ITEM_READY_TO_SHIP</MenuItem>
              <MenuItem value="RETURN_LABEL_PENDING">RETURN_LABEL_PENDING</MenuItem>
              <MenuItem value="ITEM_SHIPPED">ITEM_SHIPPED</MenuItem>
              <MenuItem value="ITEM_DELIVERED">ITEM_DELIVERED</MenuItem>
              <MenuItem value="CLOSED">CLOSED</MenuItem>
              <MenuItem value="ESCALATED">ESCALATED</MenuItem>
            </Select>
          </FormControl>

          <FormControl size="small" sx={{ minWidth: 140 }}>
            <InputLabel>Urgent</InputLabel>
            <Select
              value={dueFilter}
              label="Urgent"
              onChange={(e) => setDueFilter(e.target.value)}
            >
              <MenuItem value="">All</MenuItem>
              <MenuItem value="due">Urgent (within 24h)</MenuItem>
              <MenuItem value="not_due">Not Urgent</MenuItem>
            </Select>
          </FormControl>

          <TextField
            size="small"
            type="date"
            label="Response Due Date"
            value={responseDueDateFilter}
            onChange={(e) => setResponseDueDateFilter(e.target.value)}
            InputLabelProps={{ shrink: true }}
            sx={{ minWidth: 140 }}
          />

          <TextField
            size="small"
            placeholder="Order ID"
            value={orderIdFilter}
            onChange={(e) => setOrderIdFilter(e.target.value)}
            sx={{ minWidth: 140 }}
          />

          <Button
            size="small"
            variant="outlined"
            sx={yellowOutlinedButtonSx}
            startIcon={<RefreshIcon />}
            onClick={() => { loadStored(); loadPriorMessages(); }}
            disabled={loading}
          >
            Refresh
          </Button>
        </Stack>

        <Stack direction="row" spacing={1} alignItems="center">
          <Button
            size="small"
            variant="outlined"
            sx={yellowOutlinedButtonSx}
            startIcon={<InsightsIcon />}
            onClick={() => setActivityOpen(true)}
          >
            Who did what
          </Button>
          <Button
            size="small"
            variant="outlined"
            sx={yellowOutlinedButtonSx}
            startIcon={<DownloadIcon />}
            disabled={rows.length === 0}
            onClick={() => setExportDialogOpen(true)}
          >
            CSV ({rows.length})
          </Button>
          <ColumnSelector
            allColumns={ALL_COLUMNS}
            visibleColumns={visibleColumns}
            onColumnChange={setVisibleColumns}
            onReset={() => setVisibleColumns(ALL_COLUMNS.map((c) => c.id))}
            page="return-post-order-api-v4"
          />
        </Stack>
      </Stack>

      <PriorMessageSummary
        results={Object.values(priorMessages.results)}
        loading={priorMessages.loading}
        error={priorMessages.error}
        value={priorMessageFilter}
        onChange={setPriorMessageFilter}
      />

      {!hideDateFilter && (
        <Alert severity="info" sx={{ mb: 1.5 }}>
          Uses the shared Issues & Resolutions date filter when embedded.
        </Alert>
      )}

      {error && (
        <Alert severity="error" sx={{ mb: 1.5 }} onClose={() => setError('')}>
          {error}
        </Alert>
      )}

      {loading ? (
        <Box display="flex" justifyContent="center" py={4}>
          <CircularProgress />
        </Box>
      ) : (
        <TableContainer component={Paper} sx={{ maxHeight: '70vh', overflowX: 'auto' }}>
          <Table size="small" stickyHeader sx={{ '& td, & th': { whiteSpace: 'nowrap' } }}>
            <TableHead>
              <TableRow>
                {visibleColumns.includes('returnId') && <TableCell sx={headerSx}>returnId</TableCell>}
                {visibleColumns.includes('orderId') && <TableCell sx={headerSx}>orderId</TableCell>}
                {visibleColumns.includes('sku') && <TableCell sx={headerSx}>SKU</TableCell>}
                {visibleColumns.includes('seller') && <TableCell sx={headerSx}>Seller</TableCell>}
                {visibleColumns.includes('buyerLoginName') && <TableCell sx={headerSx}>buyerLoginName</TableCell>}
                {visibleColumns.includes('itemId') && <TableCell sx={headerSx}>itemId</TableCell>}
                {visibleColumns.includes('itemLocation') && <TableCell sx={headerSx}>Item location</TableCell>}
                {visibleColumns.includes('status') && <TableCell sx={headerSx}>status</TableCell>}
                {visibleColumns.includes('state') && <TableCell sx={headerSx}>state</TableCell>}
                {visibleColumns.includes('reason') && <TableCell sx={headerSx}>reason</TableCell>}
                {visibleColumns.includes('reasonType') && <TableCell sx={headerSx}>reasonType</TableCell>}
                {visibleColumns.includes('returnCloseReason') && <TableCell sx={headerSx}>returnCloseReason</TableCell>}
                {visibleColumns.includes('notes') && <TableCell sx={headerSx}>notes</TableCell>}
                {visibleColumns.includes('accountable') && <TableCell sx={headerSx}>{renderManageableHeader('Accountable', 'accountable')}</TableCell>}
                {visibleColumns.includes('product') && <TableCell sx={headerSx}>{renderManageableHeader('Product', 'product')}</TableCell>}
                {visibleColumns.includes('explanation') && <TableCell sx={headerSx}>{renderManageableHeader('Explanation', 'explanation')}</TableCell>}
                {visibleColumns.includes('refund') && <TableCell sx={headerSx}>refund</TableCell>}
                {visibleColumns.includes('trackingNumber') && <TableCell sx={headerSx}>trackingNumber</TableCell>}
                {visibleColumns.includes('carrierUsed') && <TableCell sx={headerSx}>carrierUsed</TableCell>}
                {visibleColumns.includes('trackingStatus') && <TableCell sx={headerSx}>trackingStatus</TableCell>}
                {visibleColumns.includes('filesCount') && <TableCell sx={headerSx}>files</TableCell>}
                {visibleColumns.includes('marketplaceId') && <TableCell sx={headerSx}>marketplaceId</TableCell>}
                {visibleColumns.includes('transactionDate') && <TableCell sx={headerSx}>transactionDate</TableCell>}
                {visibleColumns.includes('created') && <TableCell sx={headerSx}>creationDate</TableCell>}
                {visibleColumns.includes('priorMessage') && <TableCell sx={headerSx}>Messaged Before Opening</TableCell>}
                {visibleColumns.includes('responseDue') && <TableCell sx={headerSx}>Response Due (PST)</TableCell>}
                {visibleColumns.includes('remark') && <TableCell sx={headerSx}>Remark</TableCell>}
                {visibleColumns.includes('worksheetStatus') && <TableCell sx={headerSx}>Worksheet Status</TableCell>}
                {visibleColumns.includes('action') && <TableCell sx={headerSx} align="center">Action</TableCell>}
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={visibleColumns.length || 1} align="center">
                    <Typography variant="body2" color="text.secondary" py={2}>
                      No returns yet. Click &quot;Fetch return/search&quot;, then &quot;Load detail / tracking / files&quot;.
                    </Typography>
                  </TableCell>
                </TableRow>
              ) : (
                rows.map((row) => (
                  <TableRow key={row._id || row.returnId} hover>
                    {visibleColumns.includes('returnId') && (
                      <TableCell>
                        <Stack direction="row" alignItems="center" spacing={0.5}>
                          <Typography variant="body2" sx={{ fontFamily: 'monospace', fontSize: '0.75rem' }}>
                            {row.returnId || '-'}
                          </Typography>
                          <IconButton size="small" onClick={() => handleCopy(row.returnId)}>
                            <ContentCopyIcon sx={{ fontSize: 14 }} />
                          </IconButton>
                        </Stack>
                      </TableCell>
                    )}
                    {visibleColumns.includes('orderId') && (
                      <TableCell>
                        <Typography variant="body2" sx={{ fontFamily: 'monospace', fontSize: '0.75rem' }}>
                          {row.orderId || row.legacyOrderId || '-'}
                        </Typography>
                      </TableCell>
                    )}
                    {visibleColumns.includes('sku') && (
                      <TableCell>
                        <Typography variant="body2" sx={{ fontFamily: 'monospace', fontSize: '0.72rem' }}>
                          {row.sku || '-'}
                        </Typography>
                      </TableCell>
                    )}
                    {visibleColumns.includes('seller') && (
                      <TableCell>{row.seller?.user?.username || '-'}</TableCell>
                    )}
                    {visibleColumns.includes('buyerLoginName') && (
                      <TableCell>{row.buyerUsername || '-'}</TableCell>
                    )}
                    {visibleColumns.includes('itemId') && (
                      <TableCell>
                        {row.itemId ? (
                          <Typography
                            component="a"
                            href={`https://www.ebay.com/itm/${encodeURIComponent(row.itemId)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            variant="body2"
                            sx={{ fontFamily: 'monospace', fontSize: '0.72rem', color: 'primary.main', textDecoration: 'underline' }}
                          >
                            {row.itemId}
                          </Typography>
                        ) : (
                          <Typography variant="body2" sx={{ fontFamily: 'monospace', fontSize: '0.72rem' }}>-</Typography>
                        )}
                      </TableCell>
                    )}
                    {visibleColumns.includes('itemLocation') && (
                      <TableCell>
                        <Typography
                          variant="body2"
                          fontSize="0.75rem"
                          sx={{
                            whiteSpace: 'nowrap',
                            ...(row.itemLocationCountry === 'IN' ? { color: 'error.main', fontWeight: 700 } : {}),
                          }}
                        >
                          {row.itemLocation || '-'}
                        </Typography>
                      </TableCell>
                    )}
                    {visibleColumns.includes('status') && (
                      <TableCell>
                        {isEscalatedReturn(row) ? (
                          <Tooltip title="The buyer escalated this return to an eBay case. eBay closed the return, so follow it up as a case.">
                            <Chip
                              size="small"
                              label="ESCALATED"
                              color="error"
                              sx={{ fontSize: '0.65rem' }}
                            />
                          </Tooltip>
                        ) : (
                          <Chip
                            size="small"
                            label={row.returnStatus || '-'}
                            color={getStatusColor(row.returnStatus)}
                            sx={{ fontSize: '0.65rem' }}
                          />
                        )}
                      </TableCell>
                    )}
                    {visibleColumns.includes('state') && (
                      <TableCell>
                        <Chip
                          size="small"
                          variant="outlined"
                          label={row.returnState || row.returnStatus || '-'}
                          sx={{ fontSize: '0.65rem' }}
                        />
                      </TableCell>
                    )}
                    {visibleColumns.includes('reason') && (
                      <TableCell>
                        <Typography variant="body2" fontSize="0.75rem">
                          {(row.returnReason || '-').toString().replace(/_/g, ' ')}
                        </Typography>
                      </TableCell>
                    )}
                    {visibleColumns.includes('reasonType') && (
                      <TableCell>
                        <Typography variant="body2" fontSize="0.75rem">
                          {row.reasonType || '-'}
                        </Typography>
                      </TableCell>
                    )}
                    {visibleColumns.includes('returnCloseReason') && (
                      <TableCell>
                        <Typography variant="body2" fontSize="0.75rem">
                          {(row.returnCloseReason || '-').toString().replace(/_/g, ' ')}
                        </Typography>
                      </TableCell>
                    )}
                    {visibleColumns.includes('notes') && (
                      <TableCell sx={{ maxWidth: 280 }}>
                        <NotesCell row={row} onSave={handleNotesSave} onNotify={handleNotify} />
                      </TableCell>
                    )}
                    {visibleColumns.includes('accountable') && (
                      <TableCell>
                        <IssueOptionSelectCell
                          row={row}
                          field="accountable"
                          label="Accountable"
                          options={issueOptions.accountable}
                          onSave={handleIssueFieldsSave}
                          onNotify={handleNotify}
                        />
                      </TableCell>
                    )}
                    {visibleColumns.includes('product') && (
                      <TableCell>
                        <IssueOptionSelectCell
                          row={row}
                          field="product"
                          label="Product"
                          options={issueOptions.product}
                          onSave={handleIssueFieldsSave}
                          onNotify={handleNotify}
                        />
                      </TableCell>
                    )}
                    {visibleColumns.includes('explanation') && (
                      <TableCell>
                        <IssueOptionSelectCell
                          row={row}
                          field="explanation"
                          label="Explanation"
                          options={issueOptions.explanation}
                          onSave={handleIssueFieldsSave}
                          onNotify={handleNotify}
                        />
                      </TableCell>
                    )}
                    {visibleColumns.includes('refund') && (
                      <TableCell>
                        {row.refundAmount?.value
                          ? `${row.refundAmount.currency || 'USD'} ${row.refundAmount.value}`
                          : '-'}
                      </TableCell>
                    )}
                    {visibleColumns.includes('trackingNumber') && (
                      <TableCell>
                        <Typography variant="body2" sx={{ fontFamily: 'monospace', fontSize: '0.72rem' }}>
                          {row.trackingNumber || '-'}
                        </Typography>
                      </TableCell>
                    )}
                    {visibleColumns.includes('carrierUsed') && (
                      <TableCell>{row.carrierUsed || '-'}</TableCell>
                    )}
                    {visibleColumns.includes('trackingStatus') && (
                      <TableCell>
                        {row.trackingStatus ? (
                          <Chip size="small" label={row.trackingStatus} sx={{ fontSize: '0.65rem' }} />
                        ) : '-'}
                      </TableCell>
                    )}
                    {visibleColumns.includes('filesCount') && (
                      <TableCell>{row.filesCount ?? row.files?.length ?? 0}</TableCell>
                    )}
                    {visibleColumns.includes('marketplaceId') && (
                      <TableCell>{row.marketplaceId || '-'}</TableCell>
                    )}
                    {visibleColumns.includes('transactionDate') && (
                      <TableCell>{formatDate(row.transactionDate || row.dateSold)}</TableCell>
                    )}
                    {visibleColumns.includes('created') && (
                      <TableCell>{formatDate(row.creationDate)}</TableCell>
                    )}
                    {visibleColumns.includes('priorMessage') && (
                      <TableCell>
                        <PriorMessageBadge
                          result={priorMessages.results[row._id]}
                          loading={priorMessages.loading}
                          source="return"
                          id={row._id}
                          onVerified={(result) => {
                            setPriorMessages((prev) => ({ ...prev, results: { ...prev.results, [row._id]: result } }));
                            if (priorMessageFilter) loadStored(); // the row may no longer match the filter
                          }}
                        />
                      </TableCell>
                    )}
                    {visibleColumns.includes('responseDue') && (
                      <TableCell>
                        <Stack direction="row" alignItems="center" spacing={0.5}>
                          <Typography
                            variant="body2"
                            fontSize="0.75rem"
                            color={row.returnStatus !== 'CLOSED' && isResponseOverdue(row.responseDate) ? 'error' : 'inherit'}
                            fontWeight={row.returnStatus !== 'CLOSED' && (isResponseOverdue(row.responseDate) || isResponseUrgent(row.responseDate) || isResponseDue(row.responseDate)) ? 'bold' : 'normal'}
                          >
                            {formatDate(row.responseDate)}
                          </Typography>
                          {row.returnStatus !== 'CLOSED' && isResponseOverdue(row.responseDate) && (
                            <Chip
                              label="OVERDUE"
                              size="small"
                              color="error"
                              sx={{ fontSize: '0.6rem', height: 16 }}
                            />
                          )}
                          {row.returnStatus !== 'CLOSED' && !isResponseOverdue(row.responseDate) && isResponseDue(row.responseDate) && (
                            <Chip
                              label="DUE"
                              size="small"
                              color="error"
                              sx={{ fontSize: '0.6rem', height: 16 }}
                            />
                          )}
                          {row.returnStatus !== 'CLOSED' && !isResponseOverdue(row.responseDate) && !isResponseDue(row.responseDate) && isResponseUrgent(row.responseDate) && (
                            <Chip
                              label="URGENT"
                              size="small"
                              color="warning"
                              sx={{ fontSize: '0.6rem', height: 16 }}
                            />
                          )}
                        </Stack>
                      </TableCell>
                    )}
                    {visibleColumns.includes('remark') && (
                      <TableCell sx={{ minWidth: 150 }}>
                        <Select
                          value={row.remark || ''}
                          onChange={(e) => handleRemarkSave(row, e.target.value)}
                          displayEmpty
                          size="small"
                          sx={{ backgroundColor: '#fff', minWidth: 130, height: 32, fontSize: '0.85rem', '& .MuiSelect-select': { py: 0.5, px: 1 } }}
                        >
                          <MenuItem value="">
                            <em style={{ color: '#aaa' }}>- Select -</em>
                          </MenuItem>
                          {withCurrentRemark(remarkOptionsFromTemplates(remarkTemplates), row.remark).map((opt) => (
                            <MenuItem key={opt._id || opt.name} value={opt.name}>{opt.name}</MenuItem>
                          ))}
                        </Select>
                        <RemarkUpdatedInfo by={row.remarkUpdatedBy} at={row.remarkUpdatedAt} />
                      </TableCell>
                    )}
                    {visibleColumns.includes('worksheetStatus') && (
                      <TableCell>
                        <FormControl size="small" fullWidth>
                          <Select
                            value={row.worksheetStatus || 'open'}
                            onChange={(e) => handleWorksheetStatusChange(row.returnId, e.target.value)}
                            sx={{ fontSize: '0.75rem' }}
                          >
                            <MenuItem value="open">Open</MenuItem>
                            <MenuItem value="attended">Attended</MenuItem>
                            <MenuItem value="resolved">Resolved</MenuItem>
                          </Select>
                        </FormControl>
                      </TableCell>
                    )}
                    {visibleColumns.includes('action') && (
                      <TableCell align="center">
                        <Stack direction="row" spacing={0.5} justifyContent="center" alignItems="center">
                          {canApprove(row) && (
                            <Button
                              size="small"
                              color="success"
                              variant="contained"
                              disabled={actionBusyId === row.returnId}
                              onClick={() => handleApprove(row)}
                              sx={{ textTransform: 'none', fontSize: '0.7rem', py: 0.25, minWidth: 0 }}
                            >
                              Accept return
                            </Button>
                          )}
                          {canIssueRefund(row) && (
                            <Button
                              size="small"
                              color="warning"
                              variant="outlined"
                              disabled={actionBusyId === row.returnId}
                              onClick={() => handleIssueRefund(row)}
                              sx={{ textTransform: 'none', fontSize: '0.7rem', py: 0.25, minWidth: 0 }}
                            >
                              Refund
                            </Button>
                          )}
                          {canAddRefund && (
                            <Button
                              size="small"
                              variant="outlined"
                              onClick={() => handleAddToRefunds(row)}
                              sx={{ textTransform: 'none', fontSize: '0.7rem', py: 0.25, minWidth: 0, whiteSpace: 'nowrap' }}
                            >
                              Add to Refunds
                            </Button>
                          )}
                          <Tooltip title="All Return Post-Order APIs">
                            <span>
                              <IconButton
                                size="small"
                                disabled={actionBusyId === row.returnId}
                                onClick={(e) => setActionMenu({ anchorEl: e.currentTarget, row })}
                              >
                                {actionBusyId === row.returnId
                                  ? <CircularProgress size={16} />
                                  : <MoreVertIcon fontSize="small" />}
                              </IconButton>
                            </span>
                          </Tooltip>
                          <Stack direction="row" spacing={0.5} alignItems="center">
                            <Tooltip title="Open chat / manage">
                              <IconButton size="small" onClick={() => setSelectedReturn(row)} sx={{ p: 0.4 }}>
                                <Badge
                                  color="error"
                                  variant="dot"
                                  overlap="circular"
                                  invisible={!hasUnreadBuyerMessage(row)}
                                  sx={{ '& .MuiBadge-badge': { boxShadow: '0 0 0 2px #fff' } }}
                                >
                                  <ChatIcon sx={{ fontSize: 18 }} />
                                </Badge>
                              </IconButton>
                            </Tooltip>
                            <BuyerMessageSentIndicator item={row} size={16} />
                          </Stack>
                        </Stack>
                      </TableCell>
                    )}
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </TableContainer>
      )}

      {!loading && totalCount > 0 && (
        <Stack direction="row" justifyContent="space-between" alignItems="center" mt={1.5}>
          <Typography variant="body2" color="text.secondary">
            Showing {((page - 1) * limit) + 1}-{Math.min(page * limit, totalCount)} of {totalCount}
          </Typography>
          <Pagination
            count={totalPages}
            page={page}
            onChange={(_e, value) => setPage(value)}
            color="primary"
            size="small"
          />
        </Stack>
      )}

      <ReturnActivityDialog
        open={activityOpen}
        onClose={() => setActivityOpen(false)}
        filters={activityFilters}
        sellerLabel={activitySellerLabel}
      />

      <Dialog open={exportDialogOpen} onClose={() => !exportLoading && setExportDialogOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle>Export Return API CSV</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 1 }}>
            <FormControl fullWidth size="small">
              <InputLabel>Export Data</InputLabel>
              <Select
                value={exportSource}
                onChange={(e) => setExportSource(e.target.value)}
                label="Export Data"
              >
                <MenuItem value="page">Current page ({rows.length} rows)</MenuItem>
                <MenuItem value="all">All matching pages</MenuItem>
              </Select>
            </FormControl>
            <Typography variant="body2" color="text.secondary">
              {exportSource === 'page'
                ? 'Exports only the rows currently loaded in this page.'
                : 'Exports all rows matching the current seller, status, order ID, urgent, response due date, and shared date filters.'}
            </Typography>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setExportDialogOpen(false)} disabled={exportLoading}>Cancel</Button>
          <Button
            variant="contained"
            onClick={handleExportCsv}
            disabled={exportLoading || priorMessages.loading}
            startIcon={exportLoading ? <CircularProgress size={16} color="inherit" /> : <DownloadIcon />}
          >
            {exportLoading ? 'Exporting...' : priorMessages.loading ? 'Checking messages...' : 'Export CSV'}
          </Button>
        </DialogActions>
      </Dialog>

      <Menu
        anchorEl={actionMenu.anchorEl}
        open={Boolean(actionMenu.anchorEl)}
        onClose={closeActionMenu}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
      >
        {(() => {
          const row = actionMenu.row;
          if (!row) return null;
          return (
            <>
              <MenuItem dense onClick={() => { closeActionMenu(); openApiDetails(row); }}>
                <ListItemIcon><VisibilityIcon fontSize="small" /></ListItemIcon>
                <ListItemText primary="Get Return / Files / Tracking" />
              </MenuItem>
              <Divider />
              <MenuItem dense disabled={!canApprove(row)} onClick={() => handleApprove(row)}>
                <ListItemIcon><CheckCircleOutlineIcon fontSize="small" color="success" /></ListItemIcon>
                <ListItemText primary="Accept the return" />
              </MenuItem>
              <MenuItem dense disabled={!canDecline(row)} onClick={() => openDeclineDialog(row)}>
                <ListItemIcon><HighlightOffIcon fontSize="small" color="error" /></ListItemIcon>
                <ListItemText primary="Process — Decline" />
              </MenuItem>
              <MenuItem
                dense
                disabled={!canOfferPartial(row)}
                onClick={() => {
                  closeActionMenu();
                  setPartialDialog({
                    open: true,
                    row,
                    amount: row.refundAmount?.value || '',
                    currency: row.refundAmount?.currency || 'USD',
                    comments: '',
                  });
                }}
              >
                <ListItemIcon><LocalAtmIcon fontSize="small" /></ListItemIcon>
                <ListItemText primary="Process — Offer partial refund" />
              </MenuItem>
              <MenuItem dense disabled={!canIssueRefund(row)} onClick={() => handleIssueRefund(row)}>
                <ListItemIcon><LocalAtmIcon fontSize="small" color="warning" /></ListItemIcon>
                <ListItemText primary="Issue Return Refund" />
              </MenuItem>
              <MenuItem dense disabled={!canMarkReceived(row)} onClick={() => handleMarkReceived(row)}>
                <ListItemIcon><InventoryIcon fontSize="small" /></ListItemIcon>
                <ListItemText primary="Mark Return Received" />
              </MenuItem>
              <Divider />
              <MenuItem
                dense
                disabled={!canEscalate(row)}
                onClick={() => {
                  closeActionMenu();
                  setEscalateDialog({ open: true, row, comments: '', reason: '' });
                }}
              >
                <ListItemIcon><EscalatorWarningIcon fontSize="small" /></ListItemIcon>
                <ListItemText primary="Escalate Return" />
              </MenuItem>
              <MenuItem
                dense
                disabled={!canSendMessage(row)}
                onClick={() => {
                  closeActionMenu();
                  setMessageDialog({ open: true, row, text: '' });
                }}
              >
                <ListItemIcon><SendIcon fontSize="small" /></ListItemIcon>
                <ListItemText primary="Send Return Message" />
              </MenuItem>
              <MenuItem
                dense
                disabled={!canAddLabel(row) && getSellerActionTypes(row).size > 0}
                onClick={() => {
                  closeActionMenu();
                  setLabelDialog({
                    open: true,
                    row,
                    trackingNumber: row.trackingNumber || '',
                    carrierEnum: row.carrierUsed || 'USPS',
                    comments: '',
                    file: null,
                    fileName: '',
                  });
                }}
              >
                <ListItemIcon><LocalShippingIcon fontSize="small" /></ListItemIcon>
                <ListItemText primary="Upload Return Label" />
              </MenuItem>
              <MenuItem
                dense
                disabled={!canUploadFile(row)}
                onClick={() => {
                  closeActionMenu();
                  setUploadDialog({
                    open: true, row, filePurpose: 'ITEM_RELATED', file: null, fileName: '',
                  });
                }}
              >
                <ListItemIcon><UploadFileIcon fontSize="small" /></ListItemIcon>
                <ListItemText primary="Upload Return File" />
              </MenuItem>
            </>
          );
        })()}
      </Menu>

      <Dialog
        open={detailDialog.open}
        onClose={closeDetailDialog}
        maxWidth="md"
        fullWidth
        PaperProps={{ sx: { minHeight: '70vh' } }}
      >
        <DialogTitle sx={{ pb: 1 }}>
          <Stack spacing={0.75}>
            <Typography variant="h6" fontWeight={700}>
              Return {detailDialog.row?.returnId || ''}
            </Typography>
            <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap>
              {(detailSummary.status || detailDialog.row?.returnStatus) && (
                <Chip
                  size="small"
                  color={getStatusColor(detailSummary.status || detailDialog.row?.returnStatus)}
                  label={detailSummary.status || detailDialog.row?.returnStatus}
                />
              )}
              {(detailSummary.state || detailDialog.row?.returnState) && (
                <Chip
                  size="small"
                  variant="outlined"
                  label={detailSummary.state || detailDialog.row?.returnState}
                />
              )}
              {(detailSummary.buyerLoginName || detailDialog.row?.buyerUsername) && (
                <Chip
                  size="small"
                  variant="outlined"
                  label={`Buyer: ${detailSummary.buyerLoginName || detailDialog.row?.buyerUsername}`}
                />
              )}
              {(detailSummary.orderId || detailDialog.row?.orderId) && (
                <Chip
                  size="small"
                  variant="outlined"
                  label={`Order: ${detailSummary.orderId || detailDialog.row?.orderId}`}
                />
              )}
            </Stack>
          </Stack>
        </DialogTitle>
        <DialogContent dividers sx={{ p: 0, display: 'flex', flexDirection: 'column' }}>
          {detailDialog.loading ? (
            <Box display="flex" justifyContent="center" alignItems="center" py={8}>
              <CircularProgress />
            </Box>
          ) : (
            <>
              {detailDialog.error ? (
                <Alert
                  severity={trackingMissing && !detailDialog.error.includes('|') ? 'info' : 'warning'}
                  sx={{ m: 1.5, mb: 0 }}
                >
                  {detailDialog.error}
                </Alert>
              ) : null}

              <Tabs
                value={detailTab}
                onChange={(_e, v) => setDetailTab(v)}
                sx={{
                  px: 1.5,
                  borderBottom: 1,
                  borderColor: 'divider',
                  minHeight: 42,
                  '& .MuiTab-root': { minHeight: 42, textTransform: 'none', fontWeight: 600 },
                }}
              >
                <Tab label="Detail" />
                <Tab label={`Tracking${hasTrackingData ? '' : ' (empty)'}`} />
                <Tab label={`Files (${filesCount})`} />
                <Tab label="Amazon" />
              </Tabs>

              <Box sx={{ p: 1.5, flex: 1, minHeight: 0, overflow: 'auto' }}>
                {detailTab === 0 && (
                  <Stack spacing={1}>
                    <Stack direction="row" justifyContent="flex-end" alignItems="center">
                      <Stack direction="row" spacing={0.5}>
                        <Button
                          size="small"
                          onClick={() => setDetailShowJson((v) => !v)}
                          sx={{ textTransform: 'none' }}
                        >
                          {detailShowJson ? 'Readable view' : 'View JSON'}
                        </Button>
                        <Button
                          size="small"
                          startIcon={<ContentCopyIcon sx={{ fontSize: 14 }} />}
                          onClick={() => copyJson(detailPayload, 'detail JSON')}
                          sx={{ textTransform: 'none' }}
                        >
                          Copy
                        </Button>
                      </Stack>
                    </Stack>
                    {detailShowJson
                      ? (detailPayload ? jsonBlock(detailPayload) : (
                        <Alert severity="info">No detail payload available for this return.</Alert>
                      ))
                      : <ReturnDetailReadable payload={detailPayload} />}
                  </Stack>
                )}

                {detailTab === 1 && (
                  <Stack spacing={1}>
                    <Stack direction="row" justifyContent="flex-end" alignItems="center">
                      <Stack direction="row" spacing={0.5}>
                        <Button
                          size="small"
                          onClick={() => setDetailShowJson((v) => !v)}
                          sx={{ textTransform: 'none' }}
                        >
                          {detailShowJson ? 'Readable view' : 'View JSON'}
                        </Button>
                        <Button
                          size="small"
                          startIcon={<ContentCopyIcon sx={{ fontSize: 14 }} />}
                          disabled={!hasTrackingData}
                          onClick={() => copyJson(trackingPayload, 'tracking JSON')}
                          sx={{ textTransform: 'none' }}
                        >
                          Copy
                        </Button>
                      </Stack>
                    </Stack>
                    {detailShowJson
                      ? (hasTrackingData ? jsonBlock(trackingPayload) : (
                        <Alert severity="info">
                          No tracking data yet. eBay needs <code>carrier_used</code> and <code>tracking_number</code> on the return.
                        </Alert>
                      ))
                      : <ReturnTrackingReadable payload={hasTrackingData ? trackingPayload : null} />}
                  </Stack>
                )}

                {detailTab === 2 && (
                  <Stack spacing={1}>
                    <Stack direction="row" justifyContent="flex-end" alignItems="center">
                      <Stack direction="row" spacing={0.5}>
                        <Button
                          size="small"
                          onClick={() => setDetailShowJson((v) => !v)}
                          sx={{ textTransform: 'none' }}
                        >
                          {detailShowJson ? 'Readable view' : 'View JSON'}
                        </Button>
                        <Button
                          size="small"
                          startIcon={<ContentCopyIcon sx={{ fontSize: 14 }} />}
                          disabled={filesCount === 0}
                          onClick={() => copyJson(filesPayload, 'files JSON')}
                          sx={{ textTransform: 'none' }}
                        >
                          Copy
                        </Button>
                      </Stack>
                    </Stack>
                    {detailShowJson
                      ? (filesCount > 0 ? jsonBlock(filesPayload) : (
                        <Alert severity="info">No files uploaded for this return.</Alert>
                      ))
                      : (
                        <ReturnFilesReadable
                          files={filesPayload}
                          returnId={detailDialog.row?.returnId}
                          reason={detailSummary.creationInfo?.reason || detailDialog.row?.returnReason}
                          reasonType={detailSummary.creationInfo?.reasonType || detailDialog.row?.reasonType}
                          comment={detailSummary.creationInfo?.comments?.content || detailDialog.row?.buyerComments}
                        />
                      )}
                  </Stack>
                )}

                {detailTab === 3 && (
                  <ReturnAmazonReadable payload={detailDialog.amazon} error={detailDialog.amazonError} />
                )}
              </Box>
            </>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={closeDetailDialog}>Close</Button>
        </DialogActions>
      </Dialog>

      <Dialog
        open={declineDialog.open}
        onClose={() => {
          if (actionBusyId) return;
          setDeclineDialog({ open: false, row: null });
          setDeclineComments('');
        }}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle>Decline return</DialogTitle>
        <DialogContent dividers>
          <Typography variant="body2" mb={1.5}>
            Decline return ID <strong>{declineDialog.row?.returnId}</strong> via
            {' '}<code>POST /post-order/v2/return/{'{returnId}'}/decide</code> with
            {' '}<code>DECLINE</code>?
          </Typography>
          <TextField
            label="Comments (optional)"
            fullWidth
            multiline
            minRows={2}
            value={declineComments}
            onChange={(e) => setDeclineComments(e.target.value)}
          />
        </DialogContent>
        <DialogActions>
          <Button
            onClick={() => {
              setDeclineDialog({ open: false, row: null });
              setDeclineComments('');
            }}
            disabled={Boolean(actionBusyId)}
          >
            Cancel
          </Button>
          <Button
            color="error"
            variant="contained"
            onClick={handleDecline}
            disabled={Boolean(actionBusyId)}
            startIcon={
              actionBusyId
                ? <CircularProgress size={14} color="inherit" />
                : <HighlightOffIcon />
            }
          >
            Decline
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog
        open={messageDialog.open}
        onClose={() => !actionBusyId && setMessageDialog({ open: false, row: null, text: '' })}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle>Send Return Message</DialogTitle>
        <DialogContent dividers>
          <Typography variant="body2" mb={1.5}>
            <code>POST /post-order/v2/return/{messageDialog.row?.returnId || '{returnId}'}/send_message</code>
          </Typography>
          <TextField
            label="Message"
            fullWidth
            multiline
            minRows={3}
            value={messageDialog.text}
            onChange={(e) => setMessageDialog((d) => ({ ...d, text: e.target.value }))}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setMessageDialog({ open: false, row: null, text: '' })} disabled={Boolean(actionBusyId)}>Cancel</Button>
          <Button
            variant="contained"
            onClick={handleSendMessageSubmit}
            disabled={Boolean(actionBusyId) || !messageDialog.text.trim()}
            startIcon={<SendIcon />}
          >
            Send
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog
        open={escalateDialog.open}
        onClose={() => !actionBusyId && setEscalateDialog({ open: false, row: null, comments: '', reason: '' })}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle>Escalate Return</DialogTitle>
        <DialogContent dividers>
          <Typography variant="body2" mb={1.5}>
            <code>POST /post-order/v2/return/{escalateDialog.row?.returnId || '{returnId}'}/escalate</code>
          </Typography>
          <Stack spacing={1.5}>
            <TextField
              label="Reason (optional)"
              fullWidth
              value={escalateDialog.reason}
              onChange={(e) => setEscalateDialog((d) => ({ ...d, reason: e.target.value }))}
            />
            <TextField
              label="Comments (optional)"
              fullWidth
              multiline
              minRows={2}
              value={escalateDialog.comments}
              onChange={(e) => setEscalateDialog((d) => ({ ...d, comments: e.target.value }))}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setEscalateDialog({ open: false, row: null, comments: '', reason: '' })} disabled={Boolean(actionBusyId)}>Cancel</Button>
          <Button color="warning" variant="contained" onClick={handleEscalateSubmit} disabled={Boolean(actionBusyId)}>
            Escalate
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog
        open={labelDialog.open}
        onClose={() => !actionBusyId && setLabelDialog({
          open: false, row: null, trackingNumber: '', carrierEnum: 'USPS', comments: '', file: null, fileName: '',
        })}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle>Upload Return Label</DialogTitle>
        <DialogContent dividers>
          <Typography variant="body2" color="text.secondary" mb={1.5}>
            Same as eBay Seller Hub: upload a label PDF/image, then share carrier + tracking with the buyer.
          </Typography>
          <Stack spacing={1.5}>
            <Button variant="outlined" component="label">
              Choose label file
              <input
                hidden
                type="file"
                accept=".jpg,.jpeg,.png,.gif,.bmp,.tif,.tiff,.pdf,image/*,application/pdf"
                onChange={(e) => {
                  const file = e.target.files?.[0] || null;
                  setLabelDialog((d) => ({
                    ...d,
                    file,
                    fileName: file?.name || '',
                  }));
                }}
              />
            </Button>
            <Typography variant="caption" color="text.secondary">
              {labelDialog.fileName || 'No file selected'} · PDF or image
            </Typography>
            <FormControl fullWidth size="small">
              <InputLabel>Carrier</InputLabel>
              <Select
                label="Carrier"
                value={labelDialog.carrierEnum}
                onChange={(e) => setLabelDialog((d) => ({ ...d, carrierEnum: e.target.value }))}
              >
                {['USPS', 'UPS', 'FEDEX', 'DHL', 'OTHER'].map((c) => (
                  <MenuItem key={c} value={c}>{c}</MenuItem>
                ))}
              </Select>
            </FormControl>
            <TextField
              label="Tracking number"
              fullWidth
              value={labelDialog.trackingNumber}
              onChange={(e) => setLabelDialog((d) => ({ ...d, trackingNumber: e.target.value }))}
            />
            <TextField
              label="Comments (optional)"
              fullWidth
              multiline
              minRows={2}
              value={labelDialog.comments}
              onChange={(e) => setLabelDialog((d) => ({ ...d, comments: e.target.value }))}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button
            onClick={() => setLabelDialog({
              open: false, row: null, trackingNumber: '', carrierEnum: 'USPS', comments: '', file: null, fileName: '',
            })}
            disabled={Boolean(actionBusyId)}
          >
            Cancel
          </Button>
          <Button
            variant="contained"
            onClick={handleLabelSubmit}
            disabled={
              Boolean(actionBusyId)
              || !labelDialog.trackingNumber.trim()
              || !labelDialog.carrierEnum.trim()
              || !labelDialog.file
            }
            startIcon={actionBusyId ? <CircularProgress size={14} color="inherit" /> : <UploadFileIcon />}
          >
            Upload label
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog
        open={uploadDialog.open}
        onClose={() => !actionBusyId && setUploadDialog({
          open: false, row: null, filePurpose: 'ITEM_RELATED', file: null, fileName: '',
        })}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle>Upload Return File</DialogTitle>
        <DialogContent dividers>
          <Typography variant="body2" mb={1.5}>
            <code>POST /post-order/v2/return/{uploadDialog.row?.returnId || '{returnId}'}/file/upload</code>
          </Typography>
          <Stack spacing={1.5}>
            <FormControl fullWidth size="small">
              <InputLabel>filePurpose</InputLabel>
              <Select
                label="filePurpose"
                value={uploadDialog.filePurpose}
                onChange={(e) => setUploadDialog((d) => ({ ...d, filePurpose: e.target.value }))}
              >
                <MenuItem value="ITEM_RELATED">ITEM_RELATED</MenuItem>
                <MenuItem value="LABEL_RELATED">LABEL_RELATED</MenuItem>
                <MenuItem value="RETURN_RELATED">RETURN_RELATED</MenuItem>
              </Select>
            </FormControl>
            <Button variant="outlined" component="label">
              Choose file
              <input
                hidden
                type="file"
                accept=".jpg,.jpeg,.png,.gif,.bmp,.tif,.tiff,.pdf,image/*,application/pdf"
                onChange={(e) => {
                  const file = e.target.files?.[0] || null;
                  setUploadDialog((d) => ({
                    ...d,
                    file,
                    fileName: file?.name || '',
                  }));
                }}
              />
            </Button>
            <Typography variant="caption" color="text.secondary">
              {uploadDialog.fileName || 'No file selected'} · JPEG/PNG/GIF/BMP/TIFF/PDF
            </Typography>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button
            onClick={() => setUploadDialog({
              open: false, row: null, filePurpose: 'ITEM_RELATED', file: null, fileName: '',
            })}
            disabled={Boolean(actionBusyId)}
          >
            Cancel
          </Button>
          <Button
            variant="contained"
            onClick={handleUploadSubmit}
            disabled={Boolean(actionBusyId) || !uploadDialog.file}
            startIcon={<UploadFileIcon />}
          >
            Upload
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog
        open={partialDialog.open}
        onClose={() => !actionBusyId && setPartialDialog({
          open: false, row: null, amount: '', currency: 'USD', comments: '',
        })}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle>Offer Partial Refund</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={1.5} mt={0.5}>
            <TextField
              label="Amount"
              fullWidth
              value={partialDialog.amount}
              onChange={(e) => setPartialDialog((d) => ({ ...d, amount: e.target.value }))}
            />
            <TextField
              label="Currency"
              fullWidth
              value={partialDialog.currency}
              onChange={(e) => setPartialDialog((d) => ({ ...d, currency: e.target.value }))}
            />
            <TextField
              label="Comments (optional)"
              fullWidth
              multiline
              minRows={2}
              value={partialDialog.comments}
              onChange={(e) => setPartialDialog((d) => ({ ...d, comments: e.target.value }))}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button
            onClick={() => setPartialDialog({
              open: false, row: null, amount: '', currency: 'USD', comments: '',
            })}
            disabled={Boolean(actionBusyId)}
          >
            Cancel
          </Button>
          <Button
            variant="contained"
            onClick={handlePartialSubmit}
            disabled={Boolean(actionBusyId) || !partialDialog.amount}
          >
            Offer partial
          </Button>
        </DialogActions>
      </Dialog>

      {selectedReturn && (
        <ChatModal
          open={Boolean(selectedReturn)}
          onClose={() => setSelectedReturn(null)}
          orderId={selectedReturn.orderId}
          buyerUsername={selectedReturn.buyerUsername}
          itemId={selectedReturn.itemId}
          itemTitle={selectedReturn.itemTitle || ''}
          sellerId={selectedReturn.seller?._id || selectedReturn.seller || null}
          sellerName={selectedReturn.seller?.user?.username || ''}
          title="Manage Return"
          category="Return"
          caseStatus={selectedReturn.returnStatus || 'Open'}
          entityId={selectedReturn.returnId || selectedReturn._id}
          entityType="return"
          onMessageSent={clearBuyerMessageIndicator}
        />
      )}

      <ResolutionOptionsModal
        open={Boolean(manageIssueOptionType)}
        onClose={() => setManageIssueOptionType(null)}
        options={manageIssueOptionType ? issueOptions[manageIssueOptionType] : []}
        onReload={() => manageIssueOptionType && loadIssueOptions(manageIssueOptionType)}
        endpoint={`${RETURN_ISSUE_OPTIONS_ENDPOINT}/${manageIssueOptionType || 'accountable'}`}
        title={`Manage ${{ product: 'Product', explanation: 'Explanation' }[manageIssueOptionType] || 'Accountable'} Options`}
      />

      <Dialog
        open={Boolean(pendingRemarkUpdate)}
        onClose={() => { if (!sendingRemarkMessage) closeRemarkDialog(); }}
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
              You're updating the remark to <strong>"{pendingRemarkUpdate?.remarkValue}"</strong>
            </Alert>
            <Box>
              <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600 }}>
                Message Preview (Edit as needed):
              </Typography>
              <TextField
                fullWidth
                multiline
                minRows={6}
                maxRows={12}
                value={editableRemarkMessage}
                onChange={(e) => setEditableRemarkMessage(e.target.value)}
                placeholder="Message text..."
                variant="outlined"
                size="small"
              />
            </Box>
            {remarkAttachments.length > 0 && (
              <Box>
                <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600 }}>
                  Attachments ({remarkAttachments.length}):
                </Typography>
                <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                  {remarkAttachments.map((attachment, index) => (
                    <Chip
                      key={`${attachment.url}-${index}`}
                      label={attachment.name}
                      onDelete={() => setRemarkAttachments((prev) => prev.filter((_, i) => i !== index))}
                      size="small"
                      variant="outlined"
                      sx={{ maxWidth: 200 }}
                    />
                  ))}
                </Box>
              </Box>
            )}
          </Stack>
        </DialogContent>
        <DialogActions sx={{ p: 2, gap: 1 }}>
          <input ref={fileInputRefRemark} type="file" multiple accept="image/*" hidden onChange={handleRemarkFileSelect} />
          <Tooltip title="Attach images">
            <span>
              <Button
                size="small"
                startIcon={<AttachFileIcon />}
                onClick={() => fileInputRefRemark.current?.click()}
                disabled={sendingRemarkMessage}
                variant="outlined"
              >
                Add Attachment
              </Button>
            </span>
          </Tooltip>
          <Box sx={{ flex: 1 }} />
          <Button onClick={handleSkipRemarkMessage} disabled={sendingRemarkMessage} variant="outlined">
            Just Update Remark
          </Button>
          <Button
            onClick={handleConfirmRemarkMessage}
            disabled={sendingRemarkMessage || !editableRemarkMessage.trim()}
            variant="contained"
            startIcon={sendingRemarkMessage ? <CircularProgress size={18} color="inherit" /> : <SendIcon />}
          >
            {sendingRemarkMessage ? 'Sending...' : 'Send Message & Update Remark'}
          </Button>
        </DialogActions>
      </Dialog>

      <Snackbar
        open={snackbar.open}
        autoHideDuration={5000}
        onClose={() => setSnackbar((s) => ({ ...s, open: false }))}
        message={snackbar.message}
      />
    </Box>
  );
}
