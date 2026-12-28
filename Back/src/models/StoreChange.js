import mongoose from 'mongoose';

/**
 * One manual change made on a store (coupon, ad rate, price…), the period it
 * covered and how it turned out.
 *
 * Dates are 'YYYY-MM-DD' calendar days, not instants, so a record never shifts
 * by a day between time zones. A single-day change has startDate === endDate.
 */
const StoreChangeSchema = new mongoose.Schema(
  {
    startDate: { type: String, required: true },
    endDate: { type: String, required: true },
    seller: { type: mongoose.Schema.Types.ObjectId, ref: 'Seller', required: true },
    // The option's name rather than a ref, so deleting an option keeps history readable.
    changeType: { type: String, required: true, trim: true },
    remarks: { type: String, trim: true, default: '' },
    changedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    // Names at the time of recording; shown if the store or user is later deleted.
    storeName: { type: String, default: '' },
    changedByName: { type: String, default: '' },
  },
  { timestamps: true }
);

StoreChangeSchema.index({ startDate: -1, createdAt: -1 });
StoreChangeSchema.index({ seller: 1, startDate: -1 });

export default mongoose.model('StoreChange', StoreChangeSchema);
