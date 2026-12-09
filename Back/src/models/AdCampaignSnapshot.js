import mongoose from 'mongoose';

// A seller's campaign list (name, type, status, budget, listing count...) as
// last fetched from eBay, so the Ad Campaigns page loads without eBay calls.
// `campaigns` holds the rows built by mapCampaign in routes/adCampaigns.js.
const AdCampaignSnapshotSchema = new mongoose.Schema(
  {
    seller: { type: mongoose.Schema.Types.ObjectId, ref: 'Seller', required: true, unique: true },
    campaigns: { type: [mongoose.Schema.Types.Mixed], default: [] },
    fetchedAt: { type: Date, required: true },
  },
  { timestamps: true }
);

export default mongoose.model('AdCampaignSnapshot', AdCampaignSnapshotSchema);
