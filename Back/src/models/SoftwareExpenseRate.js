import mongoose from 'mongoose';

// Month-wise USD to INR rate used only by software expenses
// (separate from ExchangeRate, which drives order calculations)
const SoftwareExpenseRateSchema = new mongoose.Schema(
    {
        yearMonth: { type: String, required: true, unique: true }, // YYYY-MM
        rate: { type: Number, required: true },
    },
    { timestamps: true }
);

export default mongoose.model('SoftwareExpenseRate', SoftwareExpenseRateSchema);
