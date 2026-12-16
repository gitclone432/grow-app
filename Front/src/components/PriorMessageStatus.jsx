import React, { useState } from 'react';
import { Chip, Divider, Menu, MenuItem, Stack, Tooltip, Typography } from '@mui/material';
import ArrowDropDownIcon from '@mui/icons-material/ArrowDropDown';
import api from '../lib/api';

/** Did the buyer message us before opening the case? Statuses come from the backend check. */
export const PRIOR_MESSAGE_OPTIONS = [
  { id: 'MESSAGED_FIRST', label: 'Messaged first', color: 'success' },
  { id: 'NO_PRIOR_MESSAGE', label: 'No prior message', color: 'default' },
  { id: 'CANT_VERIFY', label: "Can't verify", color: 'warning' },
];

const optionFor = (status) => PRIOR_MESSAGE_OPTIONS.find((o) => o.id === status);

export const priorMessageLabel = (result) => optionFor(result?.status)?.label || '';

function formatLead(ms) {
  const hours = ms / 3600000;
  if (hours >= 48) return `${Math.round(hours / 24)} days before`;
  if (hours >= 1) return `${Math.round(hours)}h before`;
  return `${Math.round(ms / 60000)} min before`;
}

const formatPT = (value) => new Date(value).toLocaleString('en-US', {
  timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit',
});

/** CSV columns for the check. `getResult` returns the result for an exported row. */
export const priorMessageCsvColumns = (getResult) => {
  const column = (value) => (row) => {
    const result = getResult(row);
    return result ? value(result) : '';
  };
  return {
    'Messaged Before Opening': column(priorMessageLabel),
    'First Buyer Message (PT)': column((r) => (r.firstMessageAt ? formatPT(r.firstMessageAt) : '')),
    'Time Before Opening': column((r) => (r.leadMs != null ? formatLead(r.leadMs) : '')),
    // Unknown, not zero, when the system couldn't verify the case itself
    'Buyer Messages Before Opening': column((r) => (r.manual || r.status === 'CANT_VERIFY' ? '' : r.priorCount)),
    'Check Details': column((r) => (r.manual ? `System: ${r.reason}` : r.reason)),
    'Verified By': column((r) => (r.manual ? `Manual${r.manual.by ? ` - ${r.manual.by}` : ''}` : r.status === 'CANT_VERIFY' ? '' : 'System')),
  };
};

/**
 * `source` + `id` identify the record for setting the answer by hand. `onVerified` receives
 * the updated result.
 */
export function PriorMessageBadge({ result, loading, source, id, onVerified }) {
  const [anchorEl, setAnchorEl] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const option = optionFor(result?.status);
  if (!option) {
    return <Typography variant="caption" color="text.secondary">{loading ? 'Checking…' : '—'}</Typography>;
  }
  const canVerify = Boolean(onVerified);
  const systemStatus = result.manual?.systemStatus || result.status;

  async function save(status) {
    setAnchorEl(null);
    setSaving(true);
    setError('');
    try {
      const { data } = await api.put('/ebay/prior-buyer-messages/manual', { source, id, status });
      onVerified(data.result);
    } catch (e) {
      setError(e.response?.data?.error || 'Could not save. Try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
    <Tooltip
      title={(
        <>
          <div>{result.manual ? `System: ${result.reason}` : result.reason}</div>
          {result.manual && <div>Verified by {result.manual.by || 'unknown user'}, {formatPT(result.manual.at)} PT</div>}
          {canVerify && !result.manual && <div>{result.status === 'CANT_VERIFY' ? 'Check the chat, then click to set the answer.' : 'Wrong? Click to change it.'}</div>}
          {result.firstMessageAt && <div>First message: {formatPT(result.firstMessageAt)} PT</div>}
          {result.firstMessage && <div>“{result.firstMessage}”</div>}
        </>
      )}
    >
      <Stack spacing={0.15} sx={{ width: 'fit-content' }}>
        <Chip
          size="small"
          label={saving ? 'Saving…' : option.label}
          color={option.color}
          sx={{ height: 20, fontSize: '0.68rem' }}
          {...(canVerify && {
            disabled: saving,
            onClick: (e) => setAnchorEl(e.currentTarget),
            onDelete: (e) => setAnchorEl(e.currentTarget.parentElement),
            deleteIcon: <ArrowDropDownIcon />,
            'aria-haspopup': 'menu',
          })}
        />
        {result.manual && (
          <Typography variant="caption" color="text.secondary" sx={{ fontSize: '0.65rem' }}>
            Manual{result.manual.by ? ` · ${result.manual.by}` : ''}
          </Typography>
        )}
        {error && <Typography variant="caption" color="error" sx={{ fontSize: '0.65rem' }}>{error}</Typography>}
        {result.leadMs != null && (
          <Typography variant="caption" color="text.secondary" sx={{ fontSize: '0.65rem' }}>
            {formatLead(result.leadMs)}
          </Typography>
        )}
      </Stack>
    </Tooltip>
    {canVerify && (
      <Menu anchorEl={anchorEl} open={Boolean(anchorEl)} onClose={() => setAnchorEl(null)}>
        {PRIOR_MESSAGE_OPTIONS.filter((o) => o.id !== 'CANT_VERIFY' && o.id !== systemStatus).map((o) => (
          <MenuItem key={o.id} dense selected={result.status === o.id} onClick={() => save(o.id)}>{o.label}</MenuItem>
        ))}
        {result.manual && <Divider />}
        {result.manual && <MenuItem dense onClick={() => save(null)}>Undo, use system answer</MenuItem>}
      </Menu>
    )}
    </>
  );
}

/** Totals over `results`; clicking one filters the table, clicking it again clears the filter. */
export function PriorMessageSummary({ results, loading, error, value, onChange }) {
  const total = results.length;
  return (
    <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap sx={{ mb: 1.5 }}>
      <Typography variant="body2" color="text.secondary">Buyer messaged before opening:</Typography>
      {error && <Typography variant="body2" color="error">{error}</Typography>}
      {loading && !total && <Typography variant="body2" color="text.secondary">Checking…</Typography>}
      {total > 0 && PRIOR_MESSAGE_OPTIONS.map((o) => {
        const count = results.filter((r) => r.status === o.id).length;
        return (
          <Chip
            key={o.id}
            size="small"
            color={o.color}
            variant={value === o.id ? 'filled' : 'outlined'}
            label={`${o.label}: ${count} of ${total} (${Math.round((count / total) * 100)}%)`}
            onClick={() => onChange(value === o.id ? '' : o.id)}
            onDelete={value === o.id ? () => onChange('') : undefined}
          />
        );
      })}
    </Stack>
  );
}
