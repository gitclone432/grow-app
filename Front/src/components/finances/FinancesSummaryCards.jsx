import { Box, Card, CardActionArea, Typography } from '@mui/material';
import { TRANSACTION_TYPE_OPTIONS } from '../../utils/ebayTransactionTypes.js';

function formatTotal(value, currency) {
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(value);
  } catch {
    return `${value.toFixed(2)} ${currency}`;
  }
}

function SummaryCard({ label, bucket, color, selected, onClick }) {
  const amounts = Object.entries(bucket?.amounts || {});
  return (
    <Card variant="outlined" sx={{ borderColor: selected ? 'primary.main' : 'divider', borderWidth: selected ? 2 : 1 }}>
      <CardActionArea onClick={onClick} aria-pressed={selected} sx={{ p: 1.5, height: '100%' }}>
        <Typography variant="body2" color="text.secondary">{label}</Typography>
        {(amounts.length ? amounts : [['USD', 0]]).map(([currency, value]) => (
          <Typography key={currency} variant="h6" sx={{ fontWeight: 700, color, fontVariantNumeric: 'tabular-nums' }}>
            {formatTotal(value, currency)}
          </Typography>
        ))}
        <Typography variant="caption" color="text.secondary">
          {(bucket?.count || 0).toLocaleString()} transactions
        </Typography>
      </CardActionArea>
    </Card>
  );
}

const gridSx = (min) => ({
  display: 'grid',
  gap: 1.5,
  mb: 1.5,
  gridTemplateColumns: `repeat(auto-fill, minmax(${min}px, 1fr))`,
});

/** Clicking a card filters the table; clicking it again clears the filter. */
export default function FinancesSummaryCards({
  summary,
  transactionType,
  bookingEntry,
  onSelectType,
  onSelectEntry,
}) {
  return (
    <Box sx={{ mb: 2 }}>
      <Box sx={gridSx(260)}>
        {[['CREDIT', 'Total credit', summary?.credit, 'success.main'], ['DEBIT', 'Total debit', summary?.debit, 'error.main']]
          .map(([entry, label, bucket, color]) => (
            <SummaryCard
              key={entry}
              label={label}
              bucket={bucket}
              color={color}
              selected={bookingEntry === entry}
              onClick={() => onSelectEntry(bookingEntry === entry ? '' : entry)}
            />
          ))}
      </Box>
      <Box sx={gridSx(170)}>
        {TRANSACTION_TYPE_OPTIONS.filter((opt) => opt.value).map((opt) => (
          <SummaryCard
            key={opt.value}
            label={opt.label}
            bucket={summary?.byType?.[opt.value]}
            selected={transactionType === opt.value}
            onClick={() => onSelectType(transactionType === opt.value ? '' : opt.value)}
          />
        ))}
      </Box>
      <Typography variant="caption" color="text.secondary">
        Credit and debit totals leave out failed transactions and payouts to your bank (see Withdrawal).
        Type cards show the net amount, negative for debits.
      </Typography>
    </Box>
  );
}
