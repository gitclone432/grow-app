import { Autocomplete, Box, Divider, MenuItem, TextField } from '@mui/material';
import PeriodField from './PeriodField.jsx';

const MANAGE = '__manage__';

/** The inputs for one change, shared by the "record" panel and the edit dialog. */
export default function StoreChangeFields({ form, onChange, errors, stores, options, onManageOptions, layoutSx }) {
  const names = options.map((o) => o.name);
  // A record can carry an option that was deleted since; keep it selectable.
  if (form.changeType && !names.includes(form.changeType)) names.push(form.changeType);

  return (
    <Box sx={{ display: 'grid', gap: 2, ...layoutSx }}>
      <PeriodField value={form} onChange={onChange} errors={errors} />

      <Autocomplete
        size="small"
        options={stores}
        value={form.store}
        onChange={(_, store) => onChange({ store })}
        getOptionLabel={(s) => s.name}
        getOptionKey={(s) => s.id}
        isOptionEqualToValue={(a, b) => a.id === b.id}
        noOptionsText="No matching store"
        renderInput={(params) => (
          <TextField {...params} label="Store name" error={Boolean(errors.store)} helperText={errors.store} />
        )}
      />

      <TextField
        select
        size="small"
        label="Change"
        value={form.changeType}
        onChange={(e) => {
          if (e.target.value === MANAGE) onManageOptions();
          else onChange({ changeType: e.target.value });
        }}
        error={Boolean(errors.changeType)}
        helperText={errors.changeType}
      >
        {names.map((name) => <MenuItem key={name} value={name}>{name}</MenuItem>)}
        <Divider />
        <MenuItem value={MANAGE} sx={{ fontWeight: 600 }}>Add or manage options</MenuItem>
      </TextField>

      <TextField
        size="small"
        label="End result or remarks"
        multiline
        maxRows={5}
        value={form.remarks}
        onChange={(e) => onChange({ remarks: e.target.value })}
        slotProps={{ htmlInput: { maxLength: 2000 } }}
      />
    </Box>
  );
}
