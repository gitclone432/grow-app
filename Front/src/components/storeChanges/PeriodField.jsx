import { Box, Stack, ToggleButton, ToggleButtonGroup } from '@mui/material';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';

const DATE_FORMAT = 'dd MMM yyyy';

/** A single day or a start–end range. `value` is { mode, startDate, endDate }. */
export default function PeriodField({ value, onChange, errors = {}, clearable = false }) {
  const isRange = value.mode === 'range';

  const picker = (field, label, extra) => (
    <DatePicker
      label={label}
      format={DATE_FORMAT}
      value={value[field]}
      onChange={(date) => onChange({ [field]: date })}
      slotProps={{
        field: { clearable },
        textField: { size: 'small', fullWidth: true, error: Boolean(errors[field]), helperText: errors[field] },
      }}
      {...extra}
    />
  );

  const handleMode = (_, mode) => {
    if (!mode) return;
    // Start a new range from the chosen day rather than from a stale end date.
    onChange(mode === 'range' ? { mode, endDate: clearable ? null : value.startDate } : { mode });
  };

  return (
    <Stack spacing={1.25}>
      <ToggleButtonGroup exclusive size="small" value={value.mode} onChange={handleMode} aria-label="Period type">
        <ToggleButton value="single" sx={{ px: 1.5, py: 0.25 }}>Single date</ToggleButton>
        <ToggleButton value="range" sx={{ px: 1.5, py: 0.25 }}>Date range</ToggleButton>
      </ToggleButtonGroup>
      <Box sx={{ display: 'grid', gap: 1, gridTemplateColumns: isRange ? { xs: '1fr', sm: '1fr 1fr' } : '1fr' }}>
        {picker('startDate', isRange ? 'From' : 'Date')}
        {isRange && picker('endDate', 'To', { minDate: value.startDate || undefined })}
      </Box>
    </Stack>
  );
}
