import { useState } from 'react';
import {
  Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, List, ListItem, ListItemText,
  Stack, TextField, Tooltip, Typography,
} from '@mui/material';
import EditIcon from '@mui/icons-material/EditOutlined';
import DeleteIcon from '@mui/icons-material/DeleteOutline';
import api from '../../lib/api.js';
import { errorMessage } from '../../utils/errorMessage.js';
import { yellowFilledButtonSx } from '../../theme/tableStyles.js';

/** Add, rename and delete the entries of the Change dropdown. */
export default function ManageOptionsDialog({ open, options, onClose, onAdded, onRenamed, onDeleted }) {
  const [newName, setNewName] = useState('');
  const [active, setActive] = useState(null); // { id, action: 'rename' | 'delete', name }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const run = async (request, onSuccess, fallback) => {
    setBusy(true);
    setError('');
    try {
      const { data } = await request();
      onSuccess(data);
    } catch (err) {
      setError(errorMessage(err, fallback));
    } finally {
      setBusy(false);
    }
  };

  const add = (e) => {
    e.preventDefault();
    if (!newName.trim()) return;
    run(() => api.post('/store-changes/options', { name: newName }), (option) => {
      setNewName('');
      onAdded(option);
    }, 'Could not add the option');
  };

  const rename = (e, option) => {
    e.preventDefault();
    if (!active.name.trim()) return;
    run(() => api.patch(`/store-changes/options/${option._id}`, { name: active.name }), (updated) => {
      setActive(null);
      onRenamed(option, updated);
    }, 'Could not rename the option');
  };

  const remove = (option) =>
    run(() => api.delete(`/store-changes/options/${option._id}`), () => {
      setActive(null);
      onDeleted(option);
    }, 'Could not delete the option');

  const close = () => {
    setActive(null);
    setError('');
    onClose();
  };

  const renderOption = (option) => {
    const action = active?.id === option._id ? active.action : null;

    if (action === 'rename') {
      return (
        <Stack component="form" direction="row" spacing={1} sx={{ width: 1 }} onSubmit={(e) => rename(e, option)}>
          <TextField
            autoFocus
            fullWidth
            size="small"
            label="Option name"
            value={active.name}
            onChange={(e) => setActive({ ...active, name: e.target.value })}
            slotProps={{ htmlInput: { maxLength: 60 } }}
          />
          <Button type="submit" disabled={busy || !active.name.trim()}>Rename</Button>
          <Button color="inherit" onClick={() => setActive(null)}>Cancel</Button>
        </Stack>
      );
    }

    if (action === 'delete') {
      return (
        <Stack direction="row" spacing={1} alignItems="center" sx={{ width: 1 }}>
          <Typography variant="body2" sx={{ flex: 1 }}>
            Delete “{option.name}”? Existing records keep it.
          </Typography>
          <Button color="error" disabled={busy} onClick={() => remove(option)}>Delete</Button>
          <Button color="inherit" onClick={() => setActive(null)}>Cancel</Button>
        </Stack>
      );
    }

    return (
      <>
        <ListItemText primary={option.name} sx={{ overflowWrap: 'anywhere' }} />
        <Tooltip title="Rename">
          <IconButton
            size="small"
            aria-label={`Rename ${option.name}`}
            onClick={() => setActive({ id: option._id, action: 'rename', name: option.name })}
          >
            <EditIcon fontSize="small" />
          </IconButton>
        </Tooltip>
        <Tooltip title="Delete">
          <IconButton
            size="small"
            aria-label={`Delete ${option.name}`}
            onClick={() => setActive({ id: option._id, action: 'delete' })}
          >
            <DeleteIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      </>
    );
  };

  return (
    <Dialog open={open} onClose={close} fullWidth maxWidth="xs">
      <DialogTitle sx={{ fontWeight: 700 }}>Change options</DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          Everyone who uses this page sees the same list. Renaming an option also updates past records.
        </Typography>
        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
        <Stack component="form" direction="row" spacing={1} onSubmit={add} sx={{ pt: 0.75 }}>
          <TextField
            fullWidth
            size="small"
            label="New option"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            slotProps={{ htmlInput: { maxLength: 60 } }}
          />
          <Button
            type="submit"
            variant="contained"
            disabled={busy || !newName.trim()}
            sx={{ ...yellowFilledButtonSx, boxShadow: 'none', flexShrink: 0 }}
          >
            Add option
          </Button>
        </Stack>
        <List sx={{ mt: 1 }}>
          {options.map((option) => (
            <ListItem key={option._id} disableGutters divider sx={{ minHeight: 56, gap: 0.5 }}>
              {renderOption(option)}
            </ListItem>
          ))}
        </List>
      </DialogContent>
      <DialogActions>
        <Button color="inherit" onClick={close}>Close</Button>
      </DialogActions>
    </Dialog>
  );
}
