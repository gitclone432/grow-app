import mongoose from 'mongoose';

// Who changed what. Append-only; also keeps a copy of deleted expenses.
const SoftwareExpenseLogSchema = new mongoose.Schema(
    {
        action: { type: String, required: true },
        summary: { type: String, required: true },
        userId: { type: String, default: '' },
        userName: { type: String, default: '' },
        before: { type: mongoose.Schema.Types.Mixed, default: null },
        after: { type: mongoose.Schema.Types.Mixed, default: null },
    },
    { timestamps: { createdAt: true, updatedAt: false } }
);

SoftwareExpenseLogSchema.index({ createdAt: -1 });

export default mongoose.model('SoftwareExpenseLog', SoftwareExpenseLogSchema);
