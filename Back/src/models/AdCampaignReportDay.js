import mongoose from 'mongoose';

// Which days' eBay reports are stored in AdCampaignDailyMetric, per report
// group (seller + marketplace + funding model + channel). A day counts as
// stored for a campaign only if the campaign is in `campaignIds`, so a
// campaign added later is fetched for the days it ran.
const AdCampaignReportDaySchema = new mongoose.Schema(
  {
    seller: { type: mongoose.Schema.Types.ObjectId, ref: 'Seller', required: true },
    marketplaceId: { type: String, required: true },
    fundingModel: { type: String, required: true },
    channel: { type: String, required: true },
    day: { type: String, required: true }, // 'YYYY-MM-DD', Pacific
    campaignIds: [{ type: String }],
    // Metrics eBay gave no data for in this report (shown as n/a, not 0)
    missing: [{ type: String }],
    fetchedAt: { type: Date, required: true },
  },
  { timestamps: true }
);

AdCampaignReportDaySchema.index(
  { seller: 1, marketplaceId: 1, fundingModel: 1, channel: 1, day: 1 },
  { unique: true }
);
AdCampaignReportDaySchema.index({ seller: 1, day: 1 });

export default mongoose.model('AdCampaignReportDay', AdCampaignReportDaySchema);
