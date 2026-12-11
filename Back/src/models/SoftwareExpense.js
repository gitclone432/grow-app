import mongoose from 'mongoose';

const SoftwareExpenseSchema = new mongoose.Schema(
    {
        date: { type: Date, required: true },
        // Linked by id so renaming a name is a single update
        nameId: { type: mongoose.Schema.Types.ObjectId, ref: 'SoftwareExpenseName', required: true },
        currency: { type: String, enum: ['INR', 'USD'], required: true },
        // Amount in the currency it was recorded in
        amount: { type: Number, required: true },
        // INR per 1 USD for the expense month (null for INR entries)
        rate: { type: Number, default: null },
        amountInr: { type: Number, required: true },
        remark: { type: String, trim: true, default: '' },
    },
    { timestamps: true }
);

SoftwareExpenseSchema.index({ date: -1 });
SoftwareExpenseSchema.index({ nameId: 1 });

export default mongoose.model('SoftwareExpense', SoftwareExpenseSchema);
