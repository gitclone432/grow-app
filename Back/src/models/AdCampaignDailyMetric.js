import mongoose from 'mongoose';

// One campaign's Promoted Listings / Offsite performance for one Pacific day
// (Seller Hub's reporting day), summed over its listings. Written by the Ad
// Campaigns sync (routes/adCampaigns.js); the page adds days up for any range.
// A campaign with no activity on a day has no document: whether that day was
// fetched at all is recorded in AdCampaignReportDay.
const AdCampaignDailyMetricSchema = new mongoose.Schema(
  {
    seller: { type: mongoose.Schema.Types.ObjectId, ref: 'Seller', required: true },
    campaignId: { type: String, required: true },
    day: { type: String, required: true }, // 'YYYY-MM-DD', Pacific
    marketplaceId: { type: String, required: true },
    fundingModel: { type: String, required: true }, // COST_PER_SALE | COST_PER_CLICK
    channel: { type: String, required: true }, // ON_SITE | OFF_SITE
    impressions: { type: Number, default: 0 },
    clicks: { type: Number, default: 0 },
    qtySold: { type: Number, default: 0 },
    sales: { type: Number, default: 0 }, // listing-site currency
    adFees: { type: Number, default: 0 }, // listing-site currency
  },
  { timestamps: true }
);

AdCampaignDailyMetricSchema.index({ seller: 1, campaignId: 1, day: 1 }, { unique: true });
AdCampaignDailyMetricSchema.index({ seller: 1, day: 1 });

export default mongoose.model('AdCampaignDailyMetric', AdCampaignDailyMetricSchema);
