import React, { useCallback, useEffect, useMemo, useState, useRef } from 'react';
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
  TableSortLabel,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  TextField,
  Link,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import RefreshIcon from '@mui/icons-material/Refresh';
import CancelIcon from '@mui/icons-material/Cancel';
import CloseIcon from '@mui/icons-material/Close';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import ChatIcon from '@mui/icons-material/Chat';
import DownloadIcon from '@mui/icons-material/Download';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import HighlightOffIcon from '@mui/icons-material/HighlightOff';
import AttachFileIcon from '@mui/icons-material/AttachFile';
import SendIcon from '@mui/icons-material/Send';
import VisibilityIcon from '@mui/icons-material/Visibility';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import KeyboardArrowDownIcon from '@mui/icons-material/KeyboardArrowDown';
import KeyboardArrowUpIcon from '@mui/icons-material/KeyboardArrowUp';
import NavigateBeforeIcon from '@mui/icons-material/NavigateBefore';
import NavigateNextIcon from '@mui/icons-material/NavigateNext';
import api from '../../lib/api';
import BuyerMessageSentIndicator from '../../components/BuyerMessageSentIndicator';
import { downloadCSV, prepareCSVData } from '../../utils/csvExport';
import ChatModal from '../../components/ChatModal';
import ColumnSelector from '../../components/ColumnSelector';
import { sellerDisplayName, sortSellersByName } from '../../lib/sellersSort.js';
import RemarkTemplateManagerModal from '../../components/RemarkTemplateManagerModal';
import RemarkUpdatedInfo, { remarkAuditFrom, issueReasonAuditFrom } from '../../components/RemarkUpdatedInfo';
import {
  findRemarkTemplateText, resolveItemTitle, 
  loadRemarkTemplates,
  remarkOptionsFromTemplates,
  withCurrentRemark,
  saveRemarkTemplates
} from '../../constants/remarkTemplates';
import { yellowFilledButtonSx, yellowOutlinedButtonSx } from '../../theme/tableStyles.js';
import ResolutionOptionsModal from '../../components/ResolutionOptionsModal';
import {
  ISSUE_REASON_OPTIONS_ENDPOINT,
  loadIssueReasonOptions,
  withCurrentIssueReason
} from '../../constants/issueReasons';

/**
 * AutoSaveSelect component for remark dropdown
 */
const AutoSaveSelect = React.memo(function AutoSaveSelect({ value, options, onSave, onManage, manageLabel = 'Manage Options' }) {
  const [localValue, setLocalValue] = useState(value || '');

  useEffect(() => {
    setLocalValue(value || '');
  }, [value]);

  const handleChange = (e) => {
    const newVal = e.target.value;
    if (newVal === '__manage_templates__') {
      if (onManage) onManage();
      return;
    }
    setLocalValue(newVal);
    onSave(newVal); // Auto-save immediately on selection
  };

  return (
    <Select
      value={localValue}
      onChange={handleChange}
      displayEmpty
      size="small"
      sx={{
        backgroundColor: '#fff',
        borderRadius: 1,
        minWidth: 130,
        height: 32,
        fontSize: '0.85rem',
        '& .MuiSelect-select': { py: 0.5, px: 1 }
      }}
    >
      <MenuItem value="">
        <em style={{ color: '#aaa' }}>- Select -</em>
      </MenuItem>
      {options.map((opt) => (
        <MenuItem key={opt._id} value={opt.name}>
          {opt.name}
        </MenuItem>
      ))}
      {onManage ? (
        <MenuItem value="__manage_templates__" sx={{ borderTop: '1px solid', borderColor: 'divider', mt: 0.5 }}>
          {manageLabel}
        </MenuItem>
      ) : null}
    </Select>
  );
});

/**
 * NotesCell component for editable notes
 */
const NotesCell = React.memo(function NotesCell({ row, onSave, onNotify }) {
  const [isEditing, setIsEditing] = React.useState(false);
  const [tempValue, setTempValue] = React.useState(row.notes || '');
  const [isSaving, setIsSaving] = React.useState(false);

  React.useEffect(() => {
    if (!isEditing) {
      setTempValue(row.notes || '');
    }
  }, [row.notes, isEditing]);

  const handleSave = async () => {
    setIsSaving(true);
    try {
      await onSave(row.cancelId, tempValue);
      setIsEditing(false);
      onNotify('success', 'Note saved successfully');
    } catch (e) {
      onNotify('error', 'Failed to save note');
    } finally {
      setIsSaving(false);
    }
  };

  const handleCancel = () => {
    setTempValue(row.notes || '');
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
        '&:hover': { backgroundColor: 'rgba(0,0,0,0.04)', borderRadius: 1 }
      }}
    >
      {row.notes ? (
        <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', fontSize: '0.85rem' }}>
          {row.notes}
        </Typography>
      ) : (
        <Typography variant="caption" color="text.secondary" sx={{ fontStyle: 'italic' }}>
          + Add Note
        </Typography>
      )}
    </Box>
  );
});

const headerSx = {
  backgroundColor: 'error.dark',
  color: 'white',
  fontWeight: 'bold',
  position: 'sticky',
  top: 0,
  zIndex: 1,
  '& .MuiTableSortLabel-root': { color: 'inherit' },
  '& .MuiTableSortLabel-root:hover': { color: 'rgba(255,255,255,0.85)' },
  '& .MuiTableSortLabel-root.Mui-active': { color: 'inherit' },
  '& .MuiTableSortLabel-icon': { color: 'rgba(255,255,255,0.7) !important' },
};

const EMPTY_DATE_SOLD_FILTER = { mode: 'all', single: '', from: '', to: '' };

function ImageDialog({ open, onClose, images }) {
  const theme = useTheme();
  const isMobileDialog = useMediaQuery(theme.breakpoints.down('sm'));
  const [currentIndex, setCurrentIndex] = useState(0);

  useEffect(() => {
    if (open) {
      setCurrentIndex(0);
    }
  }, [open]);

  const handleNext = () => {
    setCurrentIndex((prev) => (prev + 1) % images.length);
  };

  const handlePrev = () => {
    setCurrentIndex((prev) => (prev - 1 + images.length) % images.length);
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth fullScreen={isMobileDialog}>
      <DialogTitle sx={{ p: { xs: 1.5, sm: 2 } }}>
        <Stack direction="row" justifyContent="space-between" alignItems="center">
          <Typography variant="h6" sx={{ fontSize: { xs: '1rem', sm: '1.25rem' } }}>
            Images ({images.length ? currentIndex + 1 : 0}/{images.length})
          </Typography>
          <IconButton onClick={onClose} size="small">
            <CloseIcon />
          </IconButton>
        </Stack>
      </DialogTitle>
      <DialogContent sx={{ p: { xs: 1, sm: 2 } }}>
        {images.length > 0 ? (
          <Box>
            <Box
              sx={{
                width: '100%',
                height: { xs: 'calc(100vh - 200px)', sm: 500 },
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                bgcolor: 'grey.100',
                borderRadius: 1,
                mb: 2,
                position: 'relative',
              }}
            >
              <img
                src={images[currentIndex]}
                alt={`Item ${currentIndex + 1}`}
                style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }}
              />

              {images.length > 1 && isMobileDialog && (
                <>
                  <IconButton
                    onClick={handlePrev}
                    sx={{
                      position: 'absolute',
                      left: 4,
                      top: '50%',
                      transform: 'translateY(-50%)',
                      bgcolor: 'rgba(255,255,255,0.8)',
                      '&:hover': { bgcolor: 'rgba(255,255,255,0.9)' },
                    }}
                  >
                    <NavigateBeforeIcon />
                  </IconButton>
                  <IconButton
                    onClick={handleNext}
                    sx={{
                      position: 'absolute',
                      right: 4,
                      top: '50%',
                      transform: 'translateY(-50%)',
                      bgcolor: 'rgba(255,255,255,0.8)',
                      '&:hover': { bgcolor: 'rgba(255,255,255,0.9)' },
                    }}
                  >
                    <NavigateNextIcon />
                  </IconButton>
                </>
              )}
            </Box>

            {images.length > 1 && !isMobileDialog && (
              <Stack direction="row" justifyContent="space-between" sx={{ mb: 2 }}>
                <Button onClick={handlePrev} startIcon={<NavigateBeforeIcon />} variant="outlined">
                  Previous
                </Button>
                <Button onClick={handleNext} endIcon={<NavigateNextIcon />} variant="outlined">
                  Next
                </Button>
              </Stack>
            )}

            {images.length > 1 && (
              <Stack
                direction="row"
                spacing={0.5}
                sx={{
                  overflowX: 'auto',
                  pb: 1,
                  justifyContent: { xs: 'flex-start', sm: 'center' },
                  flexWrap: { xs: 'nowrap', sm: 'wrap' },
                }}
              >
                {images.map((img, idx) => (
                  <Box
                    key={idx}
                    onClick={() => setCurrentIndex(idx)}
                    sx={{
                      width: { xs: 60, sm: 80 },
                      height: { xs: 60, sm: 80 },
                      cursor: 'pointer',
                      border: idx === currentIndex ? '3px solid' : '1px solid',
                      borderColor: idx === currentIndex ? 'primary.main' : 'grey.300',
                      borderRadius: 1,
                      overflow: 'hidden',
                      flexShrink: 0,
                      '&:hover': { borderColor: 'primary.main', opacity: 0.8 },
                    }}
                  >
                    <img
                      src={img}
                      alt={`Thumbnail ${idx + 1}`}
                      style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                    />
                  </Box>
                ))}
              </Stack>
            )}
          </Box>
        ) : (
          <Alert severity="info">No images available for this item</Alert>
        )}
      </DialogContent>
    </Dialog>
  );
}

function hasUnreadBuyerMessage(row) {
  return Boolean(row?.hasUnreadBuyerMessage || Number(row?.messageUnreadCount) > 0);
}

function getLineItemSku(item) {
  return String(item?.sku || item?.SKU || item?.sellerSku || item?.customLabel || '').trim();
}

function getCancellationSkus(row) {
  if (Array.isArray(row?.lineItems) && row.lineItems.length > 0) {
    return row.lineItems.map((item) => getLineItemSku(item)).filter(Boolean);
  }
  return row?.sku ? [String(row.sku).trim()] : [];
}

function getCancellationImageUrl(row) {
  if (row?.itemImageUrl) return row.itemImageUrl;
  const firstLineItem = Array.isArray(row?.lineItems) ? row.lineItems[0] : null;
  return firstLineItem?.imageUrl || firstLineItem?.image?.imageUrl || firstLineItem?.thumbnailImages?.[0]?.imageUrl || '';
}

function getCancellationAddressLines(row) {
  const cityState = [row?.shippingCity, row?.shippingState].filter(Boolean).join(', ');
  return [
    row?.shippingFullName || row?.buyerLoginName || row?.buyerUsername || '',
    row?.shippingAddressLine1 || '',
    row?.shippingAddressLine2 || '',
    [cityState, row?.shippingPostalCode].filter(Boolean).join(' '),
    row?.shippingCountry || '',
  ].filter((value) => Boolean(String(value || '').trim()));
}

const ProductNameCell = React.memo(function ProductNameCell({ row, onCopy, onViewImages, thumbnailUrl, imageCount = 0, loadingImages = false }) {
  const lineItems = Array.isArray(row.lineItems) && row.lineItems.length > 0
    ? row.lineItems
    : [{
      title: row.itemTitle || row.productName || '-',
      legacyItemId: row.itemId || row.itemNumber || '',
      sku: row.sku || '',
      quantity: 1,
    }];
  const previewUrl = thumbnailUrl || getCancellationImageUrl(row);

  return (
    <TableCell sx={{ minWidth: 320, maxWidth: 420, pr: 1 }}>
      <Stack spacing={0.5} sx={{ py: 0.35 }}>
        {lineItems.map((item, index) => {
          const title = item.title || row.itemTitle || row.productName || '-';
          const itemId = String(item.legacyItemId || item.itemId || row.itemId || row.itemNumber || '').trim();
          const sku = getLineItemSku(item) || row.sku || '';
          const quantity = Number(item.quantity) > 0 ? Number(item.quantity) : 1;

          return (
            <Box
              key={`${row.cancelId || row._id || row.orderId || 'row'}-${itemId || index}`}
              sx={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: 0.75,
                borderBottom: index < lineItems.length - 1 ? '1px dashed rgba(0,0,0,0.1)' : 'none',
                pb: index < lineItems.length - 1 ? 0.5 : 0,
              }}
            >
              <Chip
                label={`x${quantity}`}
                size="small"
                color={quantity > 1 ? 'warning' : 'default'}
                sx={{
                  height: 20,
                  minWidth: 30,
                  fontWeight: 'bold',
                  fontSize: '0.7rem',
                  borderRadius: 1,
                }}
              />

              {index === 0 && (previewUrl || loadingImages) ? (
                <Box
                  onClick={() => onViewImages(row)}
                  sx={{
                    width: 34,
                    height: 34,
                    cursor: 'pointer',
                    border: '1px solid',
                    borderColor: 'grey.300',
                    borderRadius: 1,
                    overflow: 'hidden',
                    flexShrink: 0,
                    '&:hover': {
                      borderColor: 'primary.main',
                      boxShadow: 1,
                    },
                    position: 'relative',
                  }}
                >
                  {previewUrl ? (
                    <img
                      src={previewUrl}
                      alt={title}
                      loading="lazy"
                      style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                    />
                  ) : null}
                  {imageCount > 1 && (
                    <Chip
                      label={`+${imageCount - 1}`}
                      size="small"
                      sx={{
                        position: 'absolute',
                        bottom: 1,
                        right: 1,
                        height: 14,
                        fontSize: '0.55rem',
                        bgcolor: 'rgba(0,0,0,0.7)',
                        color: 'white',
                        '& .MuiChip-label': { px: 0.35 },
                      }}
                    />
                  )}
                  {loadingImages && (
                    <Box
                      sx={{
                        position: 'absolute',
                        inset: 0,
                        bgcolor: 'rgba(255,255,255,0.8)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <CircularProgress size={16} />
                    </Box>
                  )}
                </Box>
              ) : null}

              <Box sx={{ flex: 1, overflow: 'hidden' }}>
                <Tooltip title={title} arrow placement="top">
                  <Typography
                    variant="body2"
                    sx={{
                      lineHeight: 1.2,
                      fontSize: '0.8125rem',
                      display: '-webkit-box',
                      WebkitLineClamp: 2,
                      WebkitBoxOrient: 'vertical',
                      overflow: 'hidden',
                    }}
                  >
                    {title}
                  </Typography>
                </Tooltip>
                <Stack direction="row" spacing={0.5} alignItems="center" sx={{ mt: 0.25 }} flexWrap="wrap" useFlexGap>
                  {itemId ? (
                    <Link
                      href={`https://www.ebay.com/itm/${itemId}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      underline="hover"
                      sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.3 }}
                    >
                      <Typography variant="caption" color="primary.main" sx={{ fontSize: '0.65rem', fontWeight: 500 }}>
                        ID: {itemId}
                      </Typography>
                      <OpenInNewIcon sx={{ fontSize: 11, color: 'primary.main' }} />
                    </Link>
                  ) : null}
                  {sku ? (
                    <Stack direction="row" spacing={0.15} alignItems="center">
                      <Typography variant="caption" sx={{ fontSize: '0.65rem', fontWeight: 500, color: 'text.secondary' }}>
                        SKU: {sku}
                      </Typography>
                      <IconButton
                        size="small"
                        onClick={() => onCopy(sku)}
                        aria-label="copy sku"
                        sx={{ p: 0.15 }}
                      >
                        <ContentCopyIcon sx={{ fontSize: 11 }} />
                      </IconButton>
                    </Stack>
                  ) : null}
                </Stack>
              </Box>

              <IconButton
                size="small"
                onClick={() => onCopy(title)}
                aria-label="copy product title"
                sx={{ mt: -0.5, p: 0.35 }}
              >
                <ContentCopyIcon sx={{ fontSize: '0.9rem' }} />
              </IconButton>
            </Box>
          );
        })}
      </Stack>
    </TableCell>
  );
});

const ShippingAddressCell = React.memo(function ShippingAddressCell({ row, expanded, onToggle, onCopy }) {
  const lines = getCancellationAddressLines(row);
  const buyerName = lines[0] || '-';

  return (
    <TableCell sx={{ minWidth: 260, maxWidth: 320 }}>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
        <Button
          variant="text"
          size="small"
          onClick={onToggle}
          sx={{
            justifyContent: 'space-between',
            textTransform: 'none',
            px: 0,
            minWidth: 0,
            color: 'primary.main',
            alignSelf: 'flex-start',
            '&:hover': { backgroundColor: 'transparent' },
          }}
          endIcon={expanded ? <KeyboardArrowUpIcon fontSize="small" /> : <KeyboardArrowDownIcon fontSize="small" />}
        >
          {buyerName}
        </Button>
        {expanded ? (
          <Stack spacing={0.35} sx={{ mt: 0.25 }}>
            {lines.map((line, index) => (
              <Box key={`${row.cancelId || row._id || row.orderId || 'row'}-address-${index}`} sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                <Tooltip title={line || '-'} arrow>
                  <Typography
                    variant={index === 0 ? 'body2' : 'caption'}
                    sx={{
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                      flex: 1,
                      fontWeight: index === 0 ? 500 : 400,
                    }}
                  >
                    {line || '-'}
                  </Typography>
                </Tooltip>
                <IconButton
                  size="small"
                  onClick={() => onCopy(line)}
                  aria-label={index === 0 ? 'copy buyer name' : 'copy shipping address'}
                  sx={{ p: 0.25, flexShrink: 0 }}
                >
                  <ContentCopyIcon sx={{ fontSize: 14 }} />
                </IconButton>
              </Box>
            ))}
          </Stack>
        ) : null}
      </Box>
    </TableCell>
  );
});

const BLANK_FILTER = '__none__';
const BASE_STATUSES = ['CANCEL_REQUESTED', 'CANCEL_PENDING', 'CANCEL_REJECTED', 'CANCEL_CLOSED'];

// Joins name lists, keeping one entry when the same name differs only in capitals.
function mergeFilterNames(...lists) {
  const byKey = new Map();
  lists.flat().forEach((name) => {
    const clean = String(name || '').trim();
    const key = clean.toLowerCase();
    if (key && !byKey.has(key)) byKey.set(key, clean);
  });
  return [...byKey.values()];
}

export default function CancellationSearchPage({
  dateFilter: dateFilterProp,
  hideDateFilter = false,
  embedded = false,
}) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [enriching, setEnriching] = useState(false);
  const [error, setError] = useState('');
  const [selectedRow, setSelectedRow] = useState(null);
  const [sellers, setSellers] = useState([]);
  const [sellerFilter, setSellerFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [stateFilter, setStateFilter] = useState('');
  const [remarkFilter, setRemarkFilter] = useState('');
  const [issueReasonFilter, setIssueReasonFilter] = useState('');
  const [filterOptions, setFilterOptions] = useState({ statuses: [], remarks: [], issueReasons: [] });
  const [orderIdFilter, setOrderIdFilter] = useState('');
  const [dateSoldInput, setDateSoldInput] = useState(EMPTY_DATE_SOLD_FILTER);
  const [dateSoldFilter, setDateSoldFilter] = useState(EMPTY_DATE_SOLD_FILTER);
  // Ship By filter is intentionally decoupled from the auto-search effect below —
  // shipByDateInput is just the date picker's draft value; shipByDateFilter is
  // what actually gets sent to the API, and only changes on Search click.
  const [shipByDateInput, setShipByDateInput] = useState('');
  const [shipByDateFilter, setShipByDateFilter] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [sortBy, setSortBy] = useState('cancelRequestDate');
  const [sortDir, setSortDir] = useState('desc');
  const [snackbar, setSnackbar] = useState({ open: false, message: '', severity: 'success' });
  const [actionBusyId, setActionBusyId] = useState('');
  const [approveDialog, setApproveDialog] = useState({ open: false, row: null });
  const [rejectDialog, setRejectDialog] = useState({ open: false, row: null });
  const [savingRemarks, setSavingRemarks] = useState({}); // { cancelId: boolean }
  const [remarkTemplates, setRemarkTemplates] = useState([]);
  const [issueReasonOptions, setIssueReasonOptions] = useState([]);
  const [manageIssueReasonsOpen, setManageIssueReasonsOpen] = useState(false);

  const reloadIssueReasonOptions = useCallback(async () => {
    setIssueReasonOptions(await loadIssueReasonOptions());
  }, []);

  useEffect(() => {
    reloadIssueReasonOptions();
  }, [reloadIssueReasonOptions]);

  const loadFilterOptions = useCallback(async () => {
    try {
      const { data } = await api.get('/ebay/stored-cancellations/filter-options');
      setFilterOptions({
        statuses: data?.statuses || [],
        remarks: data?.remarks || [],
        issueReasons: data?.issueReasons || [],
      });
    } catch (err) {
      console.error('Failed to load cancellation filter options:', err);
    }
  }, []);

  useEffect(() => {
    loadFilterOptions();
  }, [loadFilterOptions]);

  const statusNames = useMemo(
    () => mergeFilterNames(BASE_STATUSES, filterOptions.statuses),
    [filterOptions.statuses]
  );
  const remarkNames = useMemo(
    () => mergeFilterNames(remarkTemplates.map((t) => t.name), filterOptions.remarks),
    [remarkTemplates, filterOptions.remarks]
  );
  const issueReasonNames = useMemo(
    () => mergeFilterNames(issueReasonOptions.map((o) => o.name), filterOptions.issueReasons),
    [issueReasonOptions, filterOptions.issueReasons]
  );

  const updateIssueReason = async (row, value) => {
    if (!row.orderDbId) {
      setSnackbar({ open: true, severity: 'error', message: 'Order not found for this cancellation' });
      return;
    }
    try {
      const { data } = await api.patch(`/ebay/orders/${row.orderDbId}/manual-fields`, { issueReason: value || null });
      setRows((prev) => prev.map((r) => (
        r.cancelId === row.cancelId ? { ...r, issueReason: value || '', ...issueReasonAuditFrom(data?.order) } : r
      )));
    } catch (err) {
      setSnackbar({
        open: true,
        severity: 'error',
        message: 'Failed to save reason: ' + (err.response?.data?.error || err.message)
      });
    }
  };
  const [manageRemarkTemplatesOpen, setManageRemarkTemplatesOpen] = useState(false);
  const [remarkConfirmOpen, setRemarkConfirmOpen] = useState(false);
  const [pendingRemarkUpdate, setPendingRemarkUpdate] = useState(null);
  const [sendingRemarkMessage, setSendingRemarkMessage] = useState(false);
  const [editableRemarkMessage, setEditableRemarkMessage] = useState('');
  const [remarkAttachments, setRemarkAttachments] = useState([]);
  const [detailsModalOpen, setDetailsModalOpen] = useState(false);
  const [selectedDetailsRow, setSelectedDetailsRow] = useState(null);
  const [expandedShippingId, setExpandedShippingId] = useState(null);
  const [loadingImages, setLoadingImages] = useState({});
  const [itemImages, setItemImages] = useState({});
  const [imageDialogOpen, setImageDialogOpen] = useState(false);
  const [selectedImages, setSelectedImages] = useState([]);
  const [csvDialog, setCsvDialog] = useState({ open: false, from: '', to: '', busy: false, error: '' });
  const fileInputRefRemark = useRef(null);
  const thumbnailFetchStarted = useRef(new Set());
  const itemImagesRef = useRef(itemImages);
  itemImagesRef.current = itemImages;
  const limit = 25;

  function clearBuyerMessageIndicator(payload = {}) {
    const payloadOrderId = String(payload.orderId || '').trim();
    const payloadBuyer = String(payload.buyerUsername || '').trim();
    const payloadItemId = String(payload.itemId || '').trim();

    setRows((prev) => prev.map((row) => {
      const rowOrderIds = [row.orderId, row.legacyOrderId]
        .map((value) => String(value || '').trim())
        .filter(Boolean);
      const rowBuyer = String(row.buyerLoginName || row.buyerUsername || '').trim();
      const rowItemId = String(row.itemId || '').trim();
      const isMatch = payloadOrderId
        ? rowOrderIds.includes(payloadOrderId)
        : Boolean(payloadBuyer && payloadItemId && rowBuyer === payloadBuyer && rowItemId === payloadItemId);

      return isMatch
        ? { ...row, hasUnreadBuyerMessage: false, messageUnreadCount: 0, lastSellerMessageAt: new Date().toISOString() }
        : row;
    }));
  }

  const ALL_COLUMNS = [
    { id: 'cancelId', label: 'Cancel ID' },
    { id: 'orderId', label: 'Order ID' },
    { id: 'dateSold', label: 'Date Sold' },
    { id: 'shipBy', label: 'Ship By' },
    { id: 'productName', label: 'Product Name' },
    { id: 'shippingAddress', label: 'Shipping Address' },
    { id: 'seller', label: 'Seller' },
    { id: 'buyerLoginName', label: 'buyerLoginName' },
    { id: 'itemId', label: 'itemId' },
    { id: 'respondType', label: 'respondType' },
    { id: 'status', label: 'Status' },
    { id: 'state', label: 'State' },
    { id: 'reason', label: 'Reason' },
    { id: 'requestor', label: 'Requestor' },
    { id: 'amount', label: 'Amount' },
    { id: 'marketplace', label: 'Marketplace' },
    { id: 'requestDate', label: 'Request Date' },
    { id: 'sellerDue', label: 'Seller Response Due' },
    { id: 'remark', label: 'Remark' },
    { id: 'issueReason', label: 'Reason(Issue)' },
    { id: 'notes', label: 'Notes' },
    { id: 'worksheetStatus', label: 'Worksheet Status' },
    { id: 'action', label: 'Action' },
  ];
  const [visibleColumns, setVisibleColumns] = useState(ALL_COLUMNS.map((c) => c.id));

  const internalDateFilter = useMemo(
    () => ({ mode: 'all', single: '', from: '', to: '' }),
    []
  );
  const dateFilter = dateFilterProp ?? internalDateFilter;
  const sortedSellers = useMemo(() => sortSellersByName(sellers), [sellers]);

  const buildStoredCancellationParams = useCallback((options = {}) => {
    const {
      includePage = true,
      includeLimit = true,
      pageOverride = page,
      limitOverride = limit,
      sellerIdOverride = sellerFilter,
      dateFilterOverride = dateFilter,
    } = options;
    const params = { sortBy, sortDir };

    if (includePage) params.page = pageOverride;
    if (includeLimit) params.limit = limitOverride;
    if (sellerIdOverride) params.sellerId = sellerIdOverride;
    if (statusFilter) params.status = statusFilter;
    if (stateFilter) params.state = stateFilter;
    if (remarkFilter) params.remark = remarkFilter;
    if (issueReasonFilter) params.issueReason = issueReasonFilter;
    if (orderIdFilter) params.orderId = orderIdFilter;
    if (shipByDateFilter) params.shipByDate = shipByDateFilter;

    if (dateSoldFilter.mode === 'single' && dateSoldFilter.single) {
      params.soldDateFrom = dateSoldFilter.single;
      params.soldDateTo = dateSoldFilter.single;
    } else if (dateSoldFilter.mode === 'range') {
      if (dateSoldFilter.from) params.soldDateFrom = dateSoldFilter.from;
      if (dateSoldFilter.to) params.soldDateTo = dateSoldFilter.to;
    }

    if (dateFilterOverride.mode === 'single' && dateFilterOverride.single) {
      params.startDate = dateFilterOverride.single;
      params.endDate = dateFilterOverride.single;
    } else if (dateFilterOverride.mode === 'range') {
      if (dateFilterOverride.from) params.startDate = dateFilterOverride.from;
      if (dateFilterOverride.to) params.endDate = dateFilterOverride.to;
    }

    return params;
  }, [
    dateFilter,
    dateSoldFilter.from,
    dateSoldFilter.mode,
    dateSoldFilter.single,
    dateSoldFilter.to,
    issueReasonFilter,
    limit,
    orderIdFilter,
    page,
    remarkFilter,
    sellerFilter,
    shipByDateFilter,
    sortBy,
    sortDir,
    stateFilter,
    statusFilter,
  ]);

  useEffect(() => {
    api.get('/sellers/all')
      .then((res) => setSellers(res.data || []))
      .catch(() => setSellers([]));
  }, []);

  useEffect(() => {
    loadRemarkTemplates()
      .then((templates) => setRemarkTemplates(templates))
      .catch((err) => console.error('Failed to load remark templates:', err));
  }, []);

  useEffect(() => {
    loadStored();
    // shipByDateFilter and dateSoldFilter are intentionally decoupled from
    // their draft controls — they only change when Search is clicked.
  }, [dateFilter, sellerFilter, statusFilter, stateFilter, remarkFilter, issueReasonFilter, orderIdFilter, dateSoldFilter, shipByDateFilter, page, sortBy, sortDir]);

  useEffect(() => {
    setPage(1);
  }, [dateFilter, sellerFilter, statusFilter, stateFilter, remarkFilter, issueReasonFilter, orderIdFilter, dateSoldFilter, shipByDateFilter, sortBy, sortDir]);

  function handleSearchFilters() {
    setShipByDateFilter(shipByDateInput);
    setDateSoldFilter(dateSoldInput);
  }

  async function loadStored() {
    setLoading(true);
    setError('');
    try {
      const params = buildStoredCancellationParams();
      const res = await api.get('/ebay/stored-cancellations', { params });
      setRows(res.data.cancellations || []);
      setTotalPages(res.data.pagination?.totalPages || 1);
      setTotalCount(res.data.pagination?.totalOrders || res.data.totalCancellations || 0);
    } catch (e) {
      console.error('Failed to load cancellations:', e);
      setError(e.response?.data?.error || e.message);
    } finally {
      setLoading(false);
    }
  }

  function buildCancellationCsv(list) {
    return prepareCSVData(list, {
      'Cancel ID': 'cancelId',
      'Order ID': (r) => r.orderId || r.legacyOrderId || '',
      'Date Sold': (r) => formatDate(r.dateSold, r.purchaseMarketplaceId),
      'Ship By': (r) => formatDate(r.shipByDate, r.purchaseMarketplaceId),
      'Product Name': (r) => r.itemTitle || r.productName || '',
      'Shipping Address': (r) => getCancellationAddressLines(r).join(', '),
      Seller: (r) => r.seller?.user?.username || '',
      buyerLoginName: (r) => r.buyerLoginName || r.buyerUsername || '',
      itemId: 'itemId',
      respondType: 'respondType',
      Status: 'cancelStatus',
      State: 'cancelState',
      Reason: 'cancelReason',
      Requestor: 'requestorType',
      Amount: (r) => (r.requestRefundAmount?.value
        ? `${r.requestRefundAmount.currency || 'USD'} ${r.requestRefundAmount.value}`
        : ''),
      Marketplace: 'marketplaceId',
      'Request Date': (r) => formatDate(r.cancelRequestDate, r.purchaseMarketplaceId),
      'Seller Response Due': (r) => formatDate(r.sellerResponseDueDate, r.purchaseMarketplaceId),
      Remark: 'remark',
      'Reason(Issue)': (r) => r.issueReason || '',
    });
  }

  function openCsvDialog() {
    const single = dateFilter.mode === 'single' ? dateFilter.single : '';
    setCsvDialog({
      open: true,
      from: single || (dateFilter.mode === 'range' ? dateFilter.from : '') || '',
      to: single || (dateFilter.mode === 'range' ? dateFilter.to : '') || '',
      busy: false,
      error: '',
    });
  }

  // Downloads every cancellation (all pages) requested within the chosen dates, honouring the other filters.
  async function downloadCsvByDate() {
    const { from, to } = csvDialog;
    if (!from && !to) {
      setCsvDialog((prev) => ({ ...prev, error: 'Choose a from and/or to date' }));
      return;
    }
    setCsvDialog((prev) => ({ ...prev, busy: true, error: '' }));
    try {
      const params = buildStoredCancellationParams({ includePage: false, limitOverride: 200 });
      if (from) params.startDate = from;
      if (to) params.endDate = to;

      const all = [];
      let pageNum = 1;
      let pages = 1;
      do {
        const res = await api.get('/ebay/stored-cancellations', { params: { ...params, page: pageNum } });
        all.push(...(res.data.cancellations || []));
        pages = res.data.pagination?.totalPages || 1;
        pageNum += 1;
      } while (pageNum <= pages);

      if (all.length === 0) {
        setCsvDialog((prev) => ({ ...prev, busy: false, error: 'No cancellations found for the chosen dates' }));
        return;
      }
      downloadCSV(buildCancellationCsv(all), `Cancellation_Search_${from || 'start'}_to_${to || 'end'}`);
      setCsvDialog((prev) => ({ ...prev, open: false, busy: false }));
    } catch (e) {
      setCsvDialog((prev) => ({ ...prev, busy: false, error: e.response?.data?.error || e.message }));
    }
  }

  async function enrichDetails() {
    setEnriching(true);
    setError('');
    try {
      const res = await api.post('/ebay/enrich-cancellation-details', {
        sellerId: sellerFilter || undefined,
        limit: 500,
      });
      const updated = res.data.updated || 0;
      const failed = res.data.failed || 0;
      const checked = res.data.checked || 0;
      setSnackbar({
        open: true,
        severity: failed && !updated ? 'error' : failed ? 'warning' : 'success',
        message: `Loaded buyerLoginName/respondType — checked ${checked}, updated ${updated}${failed ? `, failed ${failed}` : ''}`,
      });
      await loadStored();
    } catch (e) {
      console.error('Failed to enrich cancellation details:', e);
      setError(e.response?.data?.error || e.message);
    } finally {
      setEnriching(false);
    }
  }

  async function fetchFromEbay() {
    setFetching(true);
    setError('');
    try {
      const res = await api.post('/ebay/fetch-cancellations');
      const newCount = res.data.totalNewCancellations || 0;
      const updatedCount = res.data.totalUpdatedCancellations || 0;
      const errCount = res.data.errors?.length || 0;
      const errPreview = errCount
        ? ` — ${res.data.errors.slice(0, 2).join('; ')}${errCount > 2 ? ` (+${errCount - 2} more)` : ''}`
        : '';
      setSnackbar({
        open: true,
        severity: errCount && newCount + updatedCount === 0 ? 'error' : errCount ? 'warning' : 'success',
        message: `Cancellations synced — ${newCount} new, ${updatedCount} updated${errPreview}`,
      });
      loadFilterOptions();
      // Clear seller filter so newly synced rows are visible across all sellers
      setSellerFilter('');
      setPage(1);
      // Explicit reload without seller filter (state update is async)
      setLoading(true);
      try {
        const listRes = await api.get('/ebay/stored-cancellations', {
          params: buildStoredCancellationParams({ pageOverride: 1, sellerIdOverride: '' }),
        });
        setRows(listRes.data.cancellations || []);
        setTotalPages(listRes.data.pagination?.totalPages || 1);
        setTotalCount(listRes.data.pagination?.totalOrders || listRes.data.totalCancellations || 0);
      } finally {
        setLoading(false);
      }
    } catch (e) {
      console.error('Failed to fetch cancellations:', e);
      setError(e.response?.data?.error || e.message);
    } finally {
      setFetching(false);
    }
  }

  const handleCopy = (text) => {
    const val = text || '';
    if (!val || val === '-') return;
    navigator?.clipboard?.writeText?.(val);
  };

  const handleSort = (field) => {
    if (sortBy === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(field);
      setSortDir('asc');
    }
  };

  const fetchThumbnail = useCallback(async (row) => {
    const rowId = row._id || row.cancelId;
    const itemId = row.itemId || row.itemNumber || row.lineItems?.[0]?.legacyItemId;
    const sellerId = row.seller?._id || row.seller;

    if (getCancellationImageUrl(row)) {
      setItemImages((prev) => prev[rowId]
        ? prev
        : { ...prev, [rowId]: { thumbnail: getCancellationImageUrl(row), images: null, count: 0 } });
      return;
    }
    if (!itemId || !sellerId || thumbnailFetchStarted.current.has(rowId)) {
      return;
    }
    thumbnailFetchStarted.current.add(rowId);

    try {
      const { data } = await api.get(`/ebay/item-images/${itemId}?sellerId=${sellerId}&thumbnail=true`);
      const url = data?.images?.[0] || data?.thumbnail || '';
      if (url) {
        setItemImages((prev) => ({
          ...prev,
          [rowId]: {
            ...(prev[rowId] || {}),
            thumbnail: url,
            count: Number(data?.total || (data?.images?.length || 0)),
          },
        }));
      }
    } catch (thumbError) {
      console.error('Error fetching cancellation thumbnail:', thumbError);
    }
  }, []);

  const fetchAllImages = useCallback(async (row) => {
    const rowId = row._id || row.cancelId;
    const itemId = row.itemId || row.itemNumber || row.lineItems?.[0]?.legacyItemId;
    const sellerId = row.seller?._id || row.seller;

    if (itemImagesRef.current[rowId]?.images) {
      return itemImagesRef.current[rowId].images;
    }
    if (!itemId || !sellerId) {
      const fallbackImage = getCancellationImageUrl(row);
      return fallbackImage ? [fallbackImage] : [];
    }

    setLoadingImages((prev) => ({ ...prev, [rowId]: true }));
    try {
      const { data } = await api.get(`/ebay/item-images/${itemId}?sellerId=${sellerId}`);
      const allImages = Array.isArray(data?.images) ? data.images : [];
      setItemImages((prev) => ({
        ...prev,
        [rowId]: {
          ...(prev[rowId] || {}),
          thumbnail: prev[rowId]?.thumbnail || allImages[0] || getCancellationImageUrl(row) || '',
          images: allImages,
          count: allImages.length,
        },
      }));
      return allImages;
    } catch (imageError) {
      console.error('Error fetching cancellation images:', imageError);
      const fallbackImage = getCancellationImageUrl(row);
      return fallbackImage ? [fallbackImage] : [];
    } finally {
      setLoadingImages((prev) => ({ ...prev, [rowId]: false }));
    }
  }, []);

  useEffect(() => {
    if (!rows.length) return;

    let cancelled = false;
    let idleId;
    let timeoutId;

    const run = () => {
      const queue = rows.filter((row) => {
        const rowId = row._id || row.cancelId;
        const itemId = row.itemId || row.itemNumber || row.lineItems?.[0]?.legacyItemId;
        const sellerId = row.seller?._id || row.seller;
        return itemId && sellerId && !thumbnailFetchStarted.current.has(rowId);
      });

      const concurrency = 3;
      (async () => {
        while (!cancelled && queue.length) {
          const batch = queue.splice(0, concurrency);
          await Promise.all(batch.map((row) => fetchThumbnail(row)));
        }
      })();
    };

    if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
      idleId = window.requestIdleCallback(run, { timeout: 400 });
    } else {
      timeoutId = window.setTimeout(run, 120);
    }

    return () => {
      cancelled = true;
      if (idleId != null && typeof window.cancelIdleCallback === 'function') {
        window.cancelIdleCallback(idleId);
      }
      if (timeoutId != null) window.clearTimeout(timeoutId);
    };
  }, [rows, fetchThumbnail]);

  const handleViewImages = useCallback(async (row) => {
    const images = await fetchAllImages(row);
    if (images.length > 0) {
      setSelectedImages(images);
      setImageDialogOpen(true);
    }
  }, [fetchAllImages]);

  const formatDate = (dateStr, marketplaceId) => {
    if (!dateStr) return '-';
    try {
      const date = new Date(dateStr);
      
      // Determine timezone based on marketplace
      let timezone = 'America/Los_Angeles'; // Default PT
      if (marketplaceId === 'EBAY_AU') timezone = 'Australia/Sydney';
      else if (marketplaceId === 'EBAY_CA') timezone = 'America/Toronto';
      else if (marketplaceId === 'EBAY_GB') timezone = 'Europe/London';
      
      return date.toLocaleString('en-US', {
        timeZone: timezone,
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return '-';
    }
  };

  const getStatusColor = (status) => {
    const s = String(status || '').toUpperCase();
    if (s.includes('CLOSED') || s.includes('COMPLETE') || s === 'CANCEL_CLOSED') return 'default';
    if (s.includes('REJECT') || s.includes('DENIED')) return 'error';
    if (s.includes('APPROV') || s.includes('CONFIRM')) return 'success';
    if (s.includes('PENDING') || s.includes('WAIT') || s.includes('OPEN') || s.includes('REQUESTED')) return 'warning';
    return 'primary';
  };

  const handleWorksheetStatusChange = async (orderId, newStatus) => {
    try {
      await api.patch(`/ebay/orders/${orderId}/worksheet-status`, { worksheetStatus: newStatus });
      // Update local state
      setRows(prevRows =>
        prevRows.map(row =>
          row.orderId === orderId ? { ...row, worksheetStatus: newStatus } : row
        )
      );
      setSnackbar({
        open: true,
        severity: 'success',
        message: `Worksheet status updated to ${newStatus}`
      });
    } catch (err) {
      console.error('Failed to update worksheet status:', err);
      setSnackbar({
        open: true,
        severity: 'error',
        message: 'Failed to update worksheet status: ' + (err.response?.data?.error || err.message)
      });
    }
  };

  const canSellerRespond = (row) => {
    const state = String(row?.cancelState || '').toUpperCase();
    const status = String(row?.cancelStatus || '').toUpperCase();
    const respondType = String(row?.respondType || '').toUpperCase();
    if (respondType && respondType !== 'SELLER') return false;
    if (state === 'CLOSED' || status.includes('CLOSED') || status.includes('REJECT')) return false;
    return (
      state === 'APPROVAL_PENDING'
      || status === 'CANCEL_REQUESTED'
      || status === 'CANCEL_PENDING'
      || status.includes('REQUESTED')
      || status.includes('PENDING')
    );
  };

  const mergeUpdatedRow = (updated) => {
    if (!updated?.cancelId) return;
    setRows((prev) => prev.map((r) => (r.cancelId === updated.cancelId ? { ...r, ...updated } : r)));
  };

  function openApproveDialog(row) {
    setApproveDialog({ open: true, row });
  }

  async function confirmApprove() {
    const row = approveDialog.row;
    if (!row?.cancelId) return;
    setActionBusyId(row.cancelId);
    setError('');
    try {
      const { data } = await api.post(`/ebay/cancellations/${row.cancelId}/approve`);
      mergeUpdatedRow(data.cancellation);
      setApproveDialog({ open: false, row: null });
      setSnackbar({
        open: true,
        severity: 'success',
        message: data.message || `Approved ${row.cancelId}`,
      });
    } catch (e) {
      const msg = e.response?.data?.error || e.message;
      setError(msg);
      setSnackbar({ open: true, severity: 'error', message: msg });
    } finally {
      setActionBusyId('');
    }
  }

  function openRejectDialog(row) {
    setRejectDialog({ open: true, row });
  }

  async function confirmReject() {
    const row = rejectDialog.row;
    if (!row?.cancelId) return;
    setActionBusyId(row.cancelId);
    setError('');
    try {
      const { data } = await api.post(`/ebay/cancellations/${row.cancelId}/reject`, {});
      mergeUpdatedRow(data.cancellation);
      setRejectDialog({ open: false, row: null });
      setSnackbar({
        open: true,
        severity: 'success',
        message: data.message || `Rejected ${row.cancelId}`,
      });
    } catch (e) {
      const msg = e.response?.data?.error || e.message;
      setError(msg);
      setSnackbar({ open: true, severity: 'error', message: msg });
    } finally {
      setActionBusyId('');
    }
  }

  const replaceTemplateVariables = (template, row, itemTitle) => {
    if (!template || !row) return template;
    const buyerFirstName = (row.buyerLoginName || 'Buyer').split(' ')[0];

    return template
      .replace(/\{\{buyer_first_name\}\}/g, buyerFirstName)
      .replace(/\{\{buyer_name\}\}/gi, buyerFirstName)
      .replace(/\{BUYER_NAME\}/g, buyerFirstName)
      .replace(/\{\{item_title\}\}|\{title\}/gi, itemTitle);
  };

  const handleRemarkUpdate = async (cancelId, remarkValue) => {
    if (remarkValue === '__manage_templates__') {
      setManageRemarkTemplatesOpen(true);
      return;
    }
    // Find the cancellation
    const cancellation = rows.find(r => r.cancelId === cancelId);
    if (!cancellation) return;

    // Check if there's a template for this remark
    const hasTemplate = findRemarkTemplateText(remarkTemplates, remarkValue);

    if (hasTemplate) {
      // Get the template text and pre-fill the editable message
      const templateText = findRemarkTemplateText(remarkTemplates, remarkValue);
      const itemTitle = await resolveItemTitle(templateText, cancellation);
      const replacedText = replaceTemplateVariables(templateText, cancellation, itemTitle);
      setPendingRemarkUpdate({ cancelId, remarkValue, cancellation });
      setEditableRemarkMessage(replacedText);
      setRemarkAttachments([]);
      setRemarkConfirmOpen(true);
    } else {
      // No template, update remark directly
      updateCancellationRemark(cancelId, remarkValue, false);
    }
  };

  const updateCancellationRemark = async (cancelId, remarkValue, sendMessage = false, messageBody = '') => {
    if (!cancelId) return;
    setSavingRemarks(prev => ({ ...prev, [cancelId]: true }));
    try {
      // Find the cancellation to get orderDbId
      const cancellation = rows.find(r => r.cancelId === cancelId);
      if (!cancellation) {
        throw new Error('Cancellation not found');
      }

      const orderDbId = cancellation.orderDbId;
      if (!orderDbId) {
        throw new Error('Order ID not found');
      }

      // Use the SAME endpoint as FulfillmentDashboard for consistency
      // This ensures remarks are updated in the exact same way on both pages
      const payload = { remark: remarkValue };
      
      const { data } = await api.patch(`/ebay/orders/${orderDbId}/manual-fields`, payload);
      
      // Update local state with the returned remark value
      setRows(prevRows =>
        prevRows.map(row =>
          row.cancelId === cancelId ? { ...row, remark: data.order.remark, ...remarkAuditFrom(data?.order) } : row
        )
      );

      // Send message separately if requested - using the same endpoint as FulfillmentDashboard
      if (sendMessage && messageBody && cancellation.orderId) {
        try {
          const mediaUrls = remarkAttachments.map((a) => a.url);
          await api.post('/ebay/send-message', {
            orderId: cancellation.orderId || cancellation.legacyOrderId,
            buyerUsername: cancellation.buyerUsername || cancellation.buyerLoginName,
            itemId: cancellation.itemId,
            sellerId: cancellation.seller?._id,
            body: messageBody,
            mediaUrls: mediaUrls.length > 0 ? mediaUrls : []
          });
          clearBuyerMessageIndicator({
            orderId: cancellation.orderId || cancellation.legacyOrderId,
            buyerUsername: cancellation.buyerUsername || cancellation.buyerLoginName,
            itemId: cancellation.itemId,
          });
        } catch (msgErr) {
          console.error('Message send failed (remark still saved):', msgErr);
          setSnackbar({
            open: true,
            severity: 'warning',
            message: 'Remark saved but message failed to send'
          });
          return;
        }
      }

      setSnackbar({
        open: true,
        severity: 'success',
        message: sendMessage ? 'Remark updated and message sent' : 'Remark saved'
      });
    } catch (err) {
      console.error('Failed to save cancellation remark:', err);
      setSnackbar({
        open: true,
        severity: 'error',
        message: 'Failed to save remark: ' + (err.response?.data?.error || err.message)
      });
    } finally {
      setSavingRemarks(prev => ({ ...prev, [cancelId]: false }));
    }
  };

  const updateCancellationNotes = async (cancelId, notesValue) => {
    if (!cancelId) return;
    try {
      // Find the cancellation to get orderDbId
      const cancellation = rows.find(r => r.cancelId === cancelId);
      if (!cancellation) {
        throw new Error('Cancellation not found');
      }

      const orderDbId = cancellation.orderDbId;
      if (!orderDbId) {
        throw new Error('Order ID not found');
      }

      // Use the SAME endpoint as FulfillmentDashboard for consistency
      const payload = { fulfillmentNotes: notesValue };
      
      const { data } = await api.patch(`/ebay/orders/${orderDbId}/fulfillment-notes`, payload);
      
      // Update local state with the returned notes value
      setRows(prevRows =>
        prevRows.map(row =>
          row.cancelId === cancelId ? { ...row, notes: data.order.fulfillmentNotes } : row
        )
      );
    } catch (err) {
      console.error('Failed to save cancellation notes:', err);
      throw err; // Re-throw for NotesCell to handle
    }
  };

  const handleSkipRemarkMessage = async () => {
    if (!pendingRemarkUpdate) return;
    const { cancelId, remarkValue } = pendingRemarkUpdate;
    setRemarkConfirmOpen(false);
    setPendingRemarkUpdate(null);
    setEditableRemarkMessage('');
    await updateCancellationRemark(cancelId, remarkValue, false);
  };

  const handleConfirmRemarkMessage = async () => {
    if (!pendingRemarkUpdate || !editableRemarkMessage.trim()) return;
    setSendingRemarkMessage(true);
    try {
      const { cancelId, remarkValue } = pendingRemarkUpdate;
      await updateCancellationRemark(cancelId, remarkValue, true, editableRemarkMessage);
      setRemarkConfirmOpen(false);
      setPendingRemarkUpdate(null);
      setEditableRemarkMessage('');
      setRemarkAttachments([]);
    } catch (err) {
      console.error('Failed to send remark message:', err);
    } finally {
      setSendingRemarkMessage(false);
    }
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
      setSnackbar({
        open: true,
        severity: 'error',
        message: 'Failed to upload attachment'
      });
    }

    // Reset input
    if (fileInputRefRemark.current) {
      fileInputRefRemark.current.value = '';
    }
  };

  const handleSaveRemarkTemplates = async (nextTemplates) => {
    try {
      const savedTemplates = await saveRemarkTemplates(nextTemplates);
      setRemarkTemplates(savedTemplates);
      setSnackbar({
        open: true,
        severity: 'success',
        message: 'Remark templates saved'
      });
    } catch (error) {
      setSnackbar({
        open: true,
        severity: 'error',
        message: error?.response?.data?.error || 'Failed to save remark templates'
      });
    }
  }

  return (
    <Box>
      {!embedded && (
        <Stack direction="row" alignItems="center" spacing={1} mb={1.5}>
          <CancelIcon color="error" />
          <Typography variant="h5" fontWeight="bold">
            Cancellation Search
          </Typography>
        </Stack>
      )}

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
          <Tooltip title="Search last 30 days, then enrich each row via GET /post-order/v2/cancellation/{cancelId} (buyerLoginName, itemId, respondType)">
            <span>
              <Button
                size="small"
                variant="contained"
                sx={yellowFilledButtonSx}
                startIcon={fetching ? <CircularProgress size={16} color="inherit" /> : <RefreshIcon />}
                onClick={fetchFromEbay}
                disabled={fetching || enriching}
              >
                {fetching ? 'Fetching...' : 'Fetch from eBay'}
              </Button>
            </span>
          </Tooltip>

          <Tooltip title="GET /post-order/v2/cancellation/{cancelId} for buyerLoginName + respondType on stored rows">
            <span>
              <Button
                size="small"
                variant="outlined"
                sx={yellowOutlinedButtonSx}
                startIcon={enriching ? <CircularProgress size={16} color="inherit" /> : <RefreshIcon />}
                onClick={enrichDetails}
                disabled={fetching || enriching}
              >
                {enriching ? 'Loading details...' : 'Load buyerLoginName / respondType'}
              </Button>
            </span>
          </Tooltip>

          <FormControl size="small" sx={{ minWidth: 170 }}>
            <InputLabel shrink>Seller</InputLabel>
            <Select
              value={sellerFilter}
              onChange={(e) => setSellerFilter(e.target.value)}
              label="Seller"
              displayEmpty
              renderValue={(value) => {
                if (!value) return 'All Sellers';
                return sellerDisplayName(sortedSellers.find((seller) => seller._id === value));
              }}
            >
              <MenuItem value="">All Sellers</MenuItem>
              {sortedSellers.map((s) => (
                <MenuItem key={s._id} value={s._id}>
                  {sellerDisplayName(s)}
                </MenuItem>
              ))}
            </Select>
          </FormControl>

          <FormControl size="small" sx={{ minWidth: 150 }}>
            <InputLabel>Status</InputLabel>
            <Select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              label="Status"
            >
              <MenuItem value="">All Statuses</MenuItem>
              {statusNames.map((name) => (
                <MenuItem key={name} value={name}>{name}</MenuItem>
              ))}
            </Select>
          </FormControl>

          <FormControl size="small" sx={{ minWidth: 150 }}>
            <InputLabel>State</InputLabel>
            <Select
              value={stateFilter}
              onChange={(e) => setStateFilter(e.target.value)}
              label="State"
            >
              <MenuItem value="">All States</MenuItem>
              <MenuItem value="INITIAL">INITIAL</MenuItem>
              <MenuItem value="CLOSED">CLOSED</MenuItem>
              <MenuItem value="APPROVAL_PENDING">APPROVAL_PENDING</MenuItem>
            </Select>
          </FormControl>

          <FormControl size="small" sx={{ minWidth: 170, maxWidth: 260 }}>
            <InputLabel>Remark</InputLabel>
            <Select
              value={remarkFilter}
              onChange={(e) => setRemarkFilter(e.target.value)}
              label="Remark"
            >
              <MenuItem value="">All</MenuItem>
              <MenuItem value={BLANK_FILTER}>No remark</MenuItem>
              {remarkNames.map((name) => (
                <MenuItem key={name} value={name}>{name}</MenuItem>
              ))}
            </Select>
          </FormControl>

          <FormControl size="small" sx={{ minWidth: 170, maxWidth: 260 }}>
            <InputLabel>Reason (Issue)</InputLabel>
            <Select
              value={issueReasonFilter}
              onChange={(e) => setIssueReasonFilter(e.target.value)}
              label="Reason (Issue)"
            >
              <MenuItem value="">All</MenuItem>
              <MenuItem value={BLANK_FILTER}>No reason</MenuItem>
              {issueReasonNames.map((name) => (
                <MenuItem key={name} value={name}>{name}</MenuItem>
              ))}
            </Select>
          </FormControl>

          <TextField
            size="small"
            placeholder="Order ID"
            value={orderIdFilter}
            onChange={(e) => setOrderIdFilter(e.target.value)}
            sx={{ minWidth: 140 }}
          />

          <FormControl size="small" sx={{ minWidth: 150 }}>
            <InputLabel>Date Sold</InputLabel>
            <Select
              value={dateSoldInput.mode}
              onChange={(e) => setDateSoldInput((prev) => ({ ...prev, mode: e.target.value }))}
              label="Date Sold"
            >
              <MenuItem value="all">All</MenuItem>
              <MenuItem value="single">Single Date</MenuItem>
              <MenuItem value="range">Date Range</MenuItem>
            </Select>
          </FormControl>

          {dateSoldInput.mode === 'single' && (
            <TextField
              size="small"
              type="date"
              label="Date Sold"
              value={dateSoldInput.single}
              onChange={(e) => setDateSoldInput((prev) => ({ ...prev, single: e.target.value }))}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleSearchFilters();
              }}
              InputLabelProps={{ shrink: true }}
              sx={{ minWidth: 165 }}
            />
          )}

          {dateSoldInput.mode === 'range' && (
            <>
              <TextField
                size="small"
                type="date"
                label="Sold From"
                value={dateSoldInput.from}
                onChange={(e) => setDateSoldInput((prev) => ({ ...prev, from: e.target.value }))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSearchFilters();
                }}
                InputLabelProps={{ shrink: true }}
                sx={{ minWidth: 165 }}
              />
              <TextField
                size="small"
                type="date"
                label="Sold To"
                value={dateSoldInput.to}
                onChange={(e) => setDateSoldInput((prev) => ({ ...prev, to: e.target.value }))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSearchFilters();
                }}
                InputLabelProps={{ shrink: true }}
                sx={{ minWidth: 165 }}
              />
            </>
          )}

          <TextField
            size="small"
            type="date"
            label="Ship By"
            value={shipByDateInput}
            onChange={(e) => setShipByDateInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleSearchFilters();
            }}
            InputLabelProps={{ shrink: true }}
            sx={{ minWidth: 160 }}
          />
          <Button
            size="small"
            variant="contained"
            sx={yellowFilledButtonSx}
            onClick={handleSearchFilters}
            disabled={loading}
          >
            Search
          </Button>

          <Button
            size="small"
            variant="outlined"
            sx={yellowOutlinedButtonSx}
            startIcon={<RefreshIcon />}
            onClick={loadStored}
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
            startIcon={<DownloadIcon />}
            disabled={rows.length === 0}
            onClick={() => downloadCSV(buildCancellationCsv(rows), 'Cancellation_Search')}
          >
            CSV ({rows.length})
          </Button>
          <Button
            size="small"
            variant="outlined"
            sx={yellowOutlinedButtonSx}
            startIcon={<DownloadIcon />}
            onClick={openCsvDialog}
          >
            CSV by Date
          </Button>
          <Dialog open={csvDialog.open} onClose={() => !csvDialog.busy && setCsvDialog((p) => ({ ...p, open: false }))} maxWidth="xs" fullWidth>
            <DialogTitle>Download CSV by Date</DialogTitle>
            <DialogContent>
              <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                Downloads all cancellations requested in the chosen dates, using the current seller, status, state, remark, reason and order filters.
              </Typography>
              <Stack direction="row" spacing={2}>
                <TextField
                  label="From"
                  type="date"
                  size="small"
                  fullWidth
                  value={csvDialog.from}
                  onChange={(e) => setCsvDialog((p) => ({ ...p, from: e.target.value }))}
                  InputLabelProps={{ shrink: true }}
                />
                <TextField
                  label="To"
                  type="date"
                  size="small"
                  fullWidth
                  value={csvDialog.to}
                  onChange={(e) => setCsvDialog((p) => ({ ...p, to: e.target.value }))}
                  InputLabelProps={{ shrink: true }}
                />
              </Stack>
              {csvDialog.error ? <Alert severity="error" sx={{ mt: 2 }}>{csvDialog.error}</Alert> : null}
            </DialogContent>
            <DialogActions>
              <Button onClick={() => setCsvDialog((p) => ({ ...p, open: false }))} disabled={csvDialog.busy}>Cancel</Button>
              <Button
                variant="contained"
                sx={yellowFilledButtonSx}
                onClick={downloadCsvByDate}
                disabled={csvDialog.busy}
                startIcon={csvDialog.busy ? <CircularProgress size={16} /> : <DownloadIcon />}
              >
                Download
              </Button>
            </DialogActions>
          </Dialog>
          <ColumnSelector
            allColumns={ALL_COLUMNS}
            visibleColumns={visibleColumns}
            onColumnChange={setVisibleColumns}
            onReset={() => setVisibleColumns(ALL_COLUMNS.map((c) => c.id))}
            page="cancellation-search-v2"
          />
        </Stack>
      </Stack>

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
        <TableContainer
          component={Paper}
          sx={{
            maxHeight: '70vh',
            overflowX: 'auto',
          }}
        >
          <Table size="small" stickyHeader sx={{ '& td, & th': { whiteSpace: 'nowrap' } }}>
            <TableHead>
              <TableRow>
                {visibleColumns.includes('cancelId') && <TableCell sx={headerSx}>Cancel ID</TableCell>}
                {visibleColumns.includes('orderId') && <TableCell sx={headerSx}>Order ID</TableCell>}
                {visibleColumns.includes('dateSold') && <TableCell sx={headerSx}>Date Sold</TableCell>}
                {visibleColumns.includes('shipBy') && <TableCell sx={headerSx}>Ship By</TableCell>}
                {visibleColumns.includes('productName') && <TableCell sx={headerSx}>Product Name</TableCell>}
                {visibleColumns.includes('shippingAddress') && <TableCell sx={headerSx}>Shipping Address</TableCell>}
                {visibleColumns.includes('seller') && <TableCell sx={headerSx}>Seller</TableCell>}
                {visibleColumns.includes('buyerLoginName') && <TableCell sx={headerSx}>buyerLoginName</TableCell>}
                {visibleColumns.includes('itemId') && <TableCell sx={headerSx}>itemId</TableCell>}
                {visibleColumns.includes('respondType') && <TableCell sx={headerSx}>respondType</TableCell>}
                {visibleColumns.includes('status') && (
                  <TableCell sx={headerSx} sortDirection={sortBy === 'cancelStatus' ? sortDir : false}>
                    <TableSortLabel
                      active={sortBy === 'cancelStatus'}
                      direction={sortBy === 'cancelStatus' ? sortDir : 'asc'}
                      onClick={() => handleSort('cancelStatus')}
                    >
                      Status
                    </TableSortLabel>
                  </TableCell>
                )}
                {visibleColumns.includes('state') && (
                  <TableCell sx={headerSx} sortDirection={sortBy === 'cancelState' ? sortDir : false}>
                    <TableSortLabel
                      active={sortBy === 'cancelState'}
                      direction={sortBy === 'cancelState' ? sortDir : 'asc'}
                      onClick={() => handleSort('cancelState')}
                    >
                      State
                    </TableSortLabel>
                  </TableCell>
                )}
                {visibleColumns.includes('reason') && <TableCell sx={headerSx}>Reason</TableCell>}
                {visibleColumns.includes('requestor') && <TableCell sx={headerSx}>Requestor</TableCell>}
                {visibleColumns.includes('amount') && <TableCell sx={headerSx}>Amount</TableCell>}
                {visibleColumns.includes('marketplace') && <TableCell sx={headerSx}>Marketplace</TableCell>}
                {visibleColumns.includes('requestDate') && (
                  <TableCell sx={headerSx} sortDirection={sortBy === 'cancelRequestDate' ? sortDir : false}>
                    <TableSortLabel
                      active={sortBy === 'cancelRequestDate'}
                      direction={sortBy === 'cancelRequestDate' ? sortDir : 'asc'}
                      onClick={() => handleSort('cancelRequestDate')}
                    >
                      Request Date
                    </TableSortLabel>
                  </TableCell>
                )}
                {visibleColumns.includes('sellerDue') && <TableCell sx={headerSx}>Seller Response Due</TableCell>}
                {visibleColumns.includes('remark') && <TableCell sx={headerSx}>Remark</TableCell>}
                {visibleColumns.includes('issueReason') && <TableCell sx={headerSx}>Reason(Issue)</TableCell>}
                {visibleColumns.includes('notes') && <TableCell sx={headerSx}>Notes</TableCell>}
                {visibleColumns.includes('worksheetStatus') && <TableCell sx={headerSx}>Worksheet Status</TableCell>}
                {visibleColumns.includes('action') && <TableCell sx={headerSx} align="center">Action</TableCell>}
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={visibleColumns.length || 1} align="center">
                    <Typography variant="body2" color="text.secondary" py={2}>
                      No cancellations stored yet. Click &quot;Fetch from eBay&quot; to load from Post-Order cancellation/search.
                    </Typography>
                  </TableCell>
                </TableRow>
              ) : (
                rows.map((row) => (
                  <TableRow key={row._id || row.cancelId} hover>
                    {visibleColumns.includes('cancelId') && (
                      <TableCell>
                        <Stack direction="row" alignItems="center" spacing={0.5}>
                          <Typography variant="body2" sx={{ fontFamily: 'monospace', fontSize: '0.75rem' }}>
                            {row.cancelId || '-'}
                          </Typography>
                          <IconButton size="small" onClick={() => handleCopy(row.cancelId)}>
                            <ContentCopyIcon sx={{ fontSize: 14 }} />
                          </IconButton>
                        </Stack>
                      </TableCell>
                    )}
                    {visibleColumns.includes('orderId') && (
                      <TableCell>
                        <Stack direction="row" alignItems="center" spacing={0.5}>
                          <Typography variant="body2" sx={{ fontFamily: 'monospace', fontSize: '0.75rem' }}>
                            {row.orderId || row.legacyOrderId || '-'}
                          </Typography>
                          <IconButton size="small" onClick={() => handleCopy(row.orderId || row.legacyOrderId)}>
                            <ContentCopyIcon sx={{ fontSize: 14 }} />
                          </IconButton>
                        </Stack>
                      </TableCell>
                    )}
                    {visibleColumns.includes('dateSold') && (
                      <TableCell>{formatDate(row.dateSold, row.purchaseMarketplaceId)}</TableCell>
                    )}
                    {visibleColumns.includes('shipBy') && (
                      <TableCell>{formatDate(row.shipByDate, row.purchaseMarketplaceId)}</TableCell>
                    )}
                    {visibleColumns.includes('productName') && (
                      <ProductNameCell
                        row={row}
                        onCopy={handleCopy}
                        onViewImages={handleViewImages}
                        thumbnailUrl={itemImages[row._id || row.cancelId]?.thumbnail}
                        imageCount={itemImages[row._id || row.cancelId]?.count || 0}
                        loadingImages={Boolean(loadingImages[row._id || row.cancelId])}
                      />
                    )}
                    {visibleColumns.includes('shippingAddress') && (
                      <ShippingAddressCell
                        row={row}
                        expanded={expandedShippingId === (row.cancelId || row._id)}
                        onToggle={() => setExpandedShippingId((prev) => prev === (row.cancelId || row._id) ? null : (row.cancelId || row._id))}
                        onCopy={handleCopy}
                      />
                    )}
                    {visibleColumns.includes('seller') && (
                      <TableCell>{row.seller?.user?.username || '-'}</TableCell>
                    )}
                    {visibleColumns.includes('buyerLoginName') && (
                      <TableCell>{row.buyerLoginName || row.buyerUsername || '-'}</TableCell>
                    )}
                    {visibleColumns.includes('itemId') && (
                      <TableCell>
                        <Stack direction="row" alignItems="center" spacing={0.5}>
                          <Typography variant="body2" sx={{ fontFamily: 'monospace', fontSize: '0.75rem' }}>
                            {row.itemId || '-'}
                          </Typography>
                          {row.itemId ? (
                            <IconButton size="small" onClick={() => handleCopy(row.itemId)}>
                              <ContentCopyIcon sx={{ fontSize: 14 }} />
                            </IconButton>
                          ) : null}
                        </Stack>
                      </TableCell>
                    )}
                    {visibleColumns.includes('respondType') && (
                      <TableCell>{row.respondType || '-'}</TableCell>
                    )}
                    {visibleColumns.includes('status') && (
                      <TableCell>
                        <Chip
                          size="small"
                          label={row.cancelStatus || 'Unknown'}
                          color={getStatusColor(row.cancelStatus)}
                          sx={{ fontSize: '0.65rem' }}
                        />
                      </TableCell>
                    )}
                    {visibleColumns.includes('state') && (
                      <TableCell>
                        <Chip
                          size="small"
                          label={row.cancelState || '-'}
                          variant="outlined"
                          sx={{ fontSize: '0.65rem' }}
                        />
                      </TableCell>
                    )}
                    {visibleColumns.includes('reason') && (
                      <TableCell>
                        <Typography variant="body2" fontSize="0.75rem">
                          {(row.cancelReason || '-').replace(/_/g, ' ')}
                        </Typography>
                      </TableCell>
                    )}
                    {visibleColumns.includes('requestor') && (
                      <TableCell>{row.requestorType || '-'}</TableCell>
                    )}
                    {visibleColumns.includes('amount') && (
                      <TableCell>
                        {row.requestRefundAmount?.value
                          ? `${row.requestRefundAmount.currency || 'USD'} ${row.requestRefundAmount.value}`
                          : '-'}
                      </TableCell>
                    )}
                    {visibleColumns.includes('marketplace') && (
                      <TableCell>{row.marketplaceId || '-'}</TableCell>
                    )}
                    {visibleColumns.includes('requestDate') && (
                      <TableCell>{formatDate(row.cancelRequestDate)}</TableCell>
                    )}
                    {visibleColumns.includes('sellerDue') && (
                      <TableCell>{formatDate(row.sellerResponseDueDate)}</TableCell>
                    )}
                    {visibleColumns.includes('remark') && (
                      <TableCell>
                        <AutoSaveSelect
                          value={row.remark || ''}
                          options={withCurrentRemark(remarkOptionsFromTemplates(remarkTemplates), row.remark)}
                          onSave={(val) => handleRemarkUpdate(row.cancelId, val)}
                          onManage={() => setManageRemarkTemplatesOpen(true)}
                          manageLabel="Manage Templates"
                        />
                        <RemarkUpdatedInfo by={row.remarkUpdatedBy} at={row.remarkUpdatedAt} />
                      </TableCell>
                    )}
                    {visibleColumns.includes('issueReason') && (
                      <TableCell>
                        <AutoSaveSelect
                          value={row.issueReason || ''}
                          options={withCurrentIssueReason(issueReasonOptions, row.issueReason)}
                          onSave={(val) => updateIssueReason(row, val)}
                          onManage={() => setManageIssueReasonsOpen(true)}
                          manageLabel="Manage Reasons"
                        />
                        <RemarkUpdatedInfo label="Reason" by={row.issueReasonUpdatedBy} at={row.issueReasonUpdatedAt} />
                      </TableCell>
                    )}
                    {visibleColumns.includes('notes') && (
                      <TableCell>
                        <NotesCell
                          row={row}
                          onSave={updateCancellationNotes}
                          onNotify={(severity, message) => setSnackbar({ open: true, severity, message })}
                        />
                      </TableCell>
                    )}
                    {visibleColumns.includes('worksheetStatus') && (
                      <TableCell>
                        <FormControl size="small" fullWidth>
                          <Select
                            value={row.worksheetStatus || 'open'}
                            onChange={(e) => handleWorksheetStatusChange(row.orderId, e.target.value)}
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
                          <Tooltip title="View details">
                            <IconButton 
                              size="small" 
                              onClick={() => {
                                setSelectedDetailsRow(row);
                                setDetailsModalOpen(true);
                              }}
                            >
                              <VisibilityIcon fontSize="small" />
                            </IconButton>
                          </Tooltip>
                          {canSellerRespond(row) && (
                            <>
                              <Tooltip title="POST /cancellation/{cancelId}/approve">
                                <span>
                                  <Button
                                    size="small"
                                    color="success"
                                    variant="contained"
                                    disabled={actionBusyId === row.cancelId}
                                    startIcon={
                                      actionBusyId === row.cancelId
                                        ? <CircularProgress size={12} color="inherit" />
                                        : <CheckCircleOutlineIcon sx={{ fontSize: 16 }} />
                                    }
                                    onClick={() => openApproveDialog(row)}
                                    sx={{ textTransform: 'none', fontSize: '0.7rem', py: 0.25, minWidth: 0 }}
                                  >
                                    Approve
                                  </Button>
                                </span>
                              </Tooltip>
                              <Tooltip title="POST /cancellation/{cancelId}/reject">
                                <span>
                                  <Button
                                    size="small"
                                    color="error"
                                    variant="outlined"
                                    disabled={actionBusyId === row.cancelId}
                                    startIcon={<HighlightOffIcon sx={{ fontSize: 16 }} />}
                                    onClick={() => openRejectDialog(row)}
                                    sx={{ textTransform: 'none', fontSize: '0.7rem', py: 0.25, minWidth: 0 }}
                                  >
                                    Reject
                                  </Button>
                                </span>
                              </Tooltip>
                            </>
                          )}
                          <Stack direction="row" spacing={0.5} alignItems="center">
                            <Tooltip title="Open chat / manage">
                              <IconButton size="small" onClick={() => setSelectedRow(row)}>
                                <Badge
                                  color="error"
                                  variant="dot"
                                  overlap="circular"
                                  invisible={!hasUnreadBuyerMessage(row)}
                                  sx={{ '& .MuiBadge-badge': { boxShadow: '0 0 0 2px #fff' } }}
                                >
                                  <ChatIcon fontSize="small" />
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

      {selectedRow && (
        <ChatModal
          open={Boolean(selectedRow)}
          onClose={() => setSelectedRow(null)}
          orderId={selectedRow.orderId || selectedRow.legacyOrderId}
          buyerUsername={selectedRow.buyerLoginName || selectedRow.buyerUsername}
          itemId={selectedRow.itemId}
          itemTitle={selectedRow.itemTitle || selectedRow.productName || ''}
          sellerId={selectedRow.seller?._id || selectedRow.seller || null}
          sellerName={selectedRow.seller?.user?.username || ''}
          title="Manage Cancellation"
          category="Cancellation"
          caseStatus={selectedRow.cancelStatus || selectedRow.cancelState || 'Open'}
          entityId={selectedRow.cancelId || selectedRow._id}
          entityType="cancellation"
          onMessageSent={clearBuyerMessageIndicator}
        />
      )}

      <ImageDialog
        open={imageDialogOpen}
        onClose={() => setImageDialogOpen(false)}
        images={selectedImages}
      />

      {/* Remark message confirmation dialog */}
      <Dialog
        open={remarkConfirmOpen}
        onClose={() => !sendingRemarkMessage && setRemarkConfirmOpen(false)}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle>Send Message to Buyer - Edit & Preview</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 1 }}>
            {pendingRemarkUpdate && (
              <Alert severity="info">
                You're updating the remark to "<strong>{pendingRemarkUpdate.remarkValue}</strong>"
              </Alert>
            )}
            <Box>
              <Typography variant="body2" sx={{ fontWeight: 500, mb: 1 }}>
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
            </Box>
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
        <DialogActions sx={{ px: 3, pb: 2 }}>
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
          <Button
            onClick={handleSkipRemarkMessage}
            disabled={sendingRemarkMessage}
            color="inherit"
          >
            Just Update Remark
          </Button>
          <Button
            onClick={handleConfirmRemarkMessage}
            variant="contained"
            disabled={!editableRemarkMessage.trim() || sendingRemarkMessage}
            startIcon={sendingRemarkMessage ? <CircularProgress size={20} /> : undefined}
          >
            {sendingRemarkMessage ? 'Sending...' : 'Send Message & Update Remark'}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Manage remark templates modal */}
      <ResolutionOptionsModal
        open={manageIssueReasonsOpen}
        onClose={() => setManageIssueReasonsOpen(false)}
        options={issueReasonOptions}
        onReload={reloadIssueReasonOptions}
        endpoint={ISSUE_REASON_OPTIONS_ENDPOINT}
        title="Manage Reasons"
      />
      <RemarkTemplateManagerModal
        open={manageRemarkTemplatesOpen}
        onClose={() => setManageRemarkTemplatesOpen(false)}
        templates={remarkTemplates}
        onSaveTemplates={handleSaveRemarkTemplates}
      />

      <Dialog
        open={approveDialog.open}
        onClose={() => !actionBusyId && setApproveDialog({ open: false, row: null })}
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle>Approve cancellation</DialogTitle>
        <DialogContent>
          <Alert severity="warning">
            You are about to approve cancellation <strong>{approveDialog.row?.cancelId}</strong>.
            This action is sent to eBay and cannot be undone.
          </Alert>
        </DialogContent>
        <DialogActions>
          <Button
            onClick={() => setApproveDialog({ open: false, row: null })}
            disabled={Boolean(actionBusyId)}
          >
            Cancel
          </Button>
          <Button
            color="success"
            variant="contained"
            onClick={confirmApprove}
            disabled={Boolean(actionBusyId)}
          >
            {actionBusyId ? 'Approving...' : 'Approve'}
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog
        open={rejectDialog.open}
        onClose={() => !actionBusyId && setRejectDialog({ open: false, row: null })}
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle>Reject cancellation</DialogTitle>
        <DialogContent>
          <Alert severity="warning">
            You are about to reject cancellation <strong>{rejectDialog.row?.cancelId}</strong>.
            This action is sent to eBay and cannot be undone.
          </Alert>
        </DialogContent>
        <DialogActions>
          <Button
            onClick={() => setRejectDialog({ open: false, row: null })}
            disabled={Boolean(actionBusyId)}
          >
            Cancel
          </Button>
          <Button
            color="error"
            variant="contained"
            onClick={confirmReject}
            disabled={Boolean(actionBusyId)}
          >
            {actionBusyId ? 'Rejecting...' : 'Reject'}
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog
        open={detailsModalOpen}
        onClose={() => setDetailsModalOpen(false)}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle>
          Order Details - {selectedDetailsRow?.cancelId}
        </DialogTitle>
        <DialogContent sx={{ py: 2 }}>
          {selectedDetailsRow && (
            <Stack spacing={2}>
              <Box>
                <Typography variant="body2" color="text.secondary" sx={{ fontSize: '0.75rem', mb: 0.5 }}>
                  Order ID
                </Typography>
                <Stack direction="row" spacing={1} alignItems="center">
                  <Typography variant="body1" sx={{ fontWeight: 500 }}>
                    {selectedDetailsRow.orderId || selectedDetailsRow.legacyOrderId || '-'}
                  </Typography>
                  <IconButton
                    size="small"
                    onClick={() => {
                      navigator.clipboard.writeText(selectedDetailsRow.orderId || selectedDetailsRow.legacyOrderId || '');
                      setSnackbar({ open: true, severity: 'success', message: 'Copied to clipboard' });
                    }}
                  >
                    <ContentCopyIcon sx={{ fontSize: 16 }} />
                  </IconButton>
                </Stack>
              </Box>

              <Box>
                <Typography variant="body2" color="text.secondary" sx={{ fontSize: '0.75rem', mb: 0.5 }}>
                  Amazon Account
                </Typography>
                <Typography variant="body1" sx={{ fontWeight: 500 }}>
                  {selectedDetailsRow.amazonAccount || '-'}
                </Typography>
              </Box>

              <Box>
                <Typography variant="body2" color="text.secondary" sx={{ fontSize: '0.75rem', mb: 0.5 }}>
                  Amazon Order ID
                </Typography>
                <Stack direction="row" spacing={1} alignItems="center">
                  <Typography variant="body1" sx={{ fontWeight: 500 }}>
                    {selectedDetailsRow.amazonOrderId || '-'}
                  </Typography>
                  {selectedDetailsRow.amazonOrderId && (
                    <IconButton
                      size="small"
                      onClick={() => {
                        navigator.clipboard.writeText(selectedDetailsRow.amazonOrderId || '');
                        setSnackbar({ open: true, severity: 'success', message: 'Copied to clipboard' });
                      }}
                    >
                      <ContentCopyIcon sx={{ fontSize: 16 }} />
                    </IconButton>
                  )}
                </Stack>
              </Box>
            </Stack>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDetailsModalOpen(false)} color="primary">
            Close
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
