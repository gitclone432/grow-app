import mongoose from 'mongoose';

/** Which date ranges have been pulled from eBay for each store. */
const schema = new mongoose.Schema(
  {
    _id: { type: String, required: true }, // sellerId
    ranges: {
      type: [{ _id: false, from: Date, to: Date }],
      default: [],
    },
    lastSyncedAt: { type: Date, default: null },
    lastError: { type: String, default: '' },
  },
  { collection: 'finances_transaction_sync', versionKey: false },
);

export default mongoose.models.FinancesTransactionSync
  || mongoose.model('FinancesTransactionSync', schema);
