import mongoose from 'mongoose';

const StoreChangeOptionSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
  },
  { timestamps: true }
);

// Case-insensitive, so "Ad Rate" and "ad rate" cannot both exist.
StoreChangeOptionSchema.index({ name: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } });

export default mongoose.model('StoreChangeOption', StoreChangeOptionSchema);
