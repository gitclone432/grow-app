import mongoose from 'mongoose';

/** eBay Finances transactions (and payouts, as WITHDRAWAL rows) stored per store. */
const schema = new mongoose.Schema(
  {
    sellerId: { type: String, required: true },
    sellerName: { type: String, default: '' },
    transactionId: { type: String, required: true },
    transactionType: { type: String, default: '' },
    bookingEntry: { type: String, default: '' },
    transactionStatus: { type: String, default: '' },
    transactionDate: { type: Date, required: true },
    amountValue: { type: Number, default: 0 },
    currency: { type: String, default: 'USD' },
    feeValue: { type: Number, default: 0 },
    feeTypes: { type: [String], default: [] },
    orderId: { type: String, default: '' },
    payoutId: { type: String, default: '' },
    buyerUsername: { type: String, default: '' },
    isPayout: { type: Boolean, default: false },
    marketplaceIds: { type: [String], default: [] },
    /** Original eBay payload, returned to the table as-is. */
    data: { type: mongoose.Schema.Types.Mixed, required: true },
    syncedAt: { type: Date, required: true },
  },
  { collection: 'finances_transactions', versionKey: false },
);

schema.index({ sellerId: 1, transactionId: 1, transactionType: 1, bookingEntry: 1 }, { unique: true });
schema.index({ sellerId: 1, transactionDate: -1 });
schema.index({ transactionDate: -1 });

export default mongoose.models.FinancesTransaction
  || mongoose.model('FinancesTransaction', schema);
