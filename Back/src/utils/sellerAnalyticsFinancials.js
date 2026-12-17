import moment from 'moment-timezone';
import mongoose from 'mongoose';
import AdCampaignDailyMetric from '../models/AdCampaignDailyMetric.js';
import {
  getExchangeRateDefaultValue,
  getExchangeRateMarketplace,
  getExchangeRateRecordForDate,
} from './exchangeRateUtils.js';
import {
  enrichOrderLikeAllOrdersSheet,
  prefetchExchangeRatesForOrders,
  resolveRate,
} from './allOrdersSheetEnrichment.js';

const PT = 'America/Los_Angeles';

export function getSellerAnalyticsPeriodKey(dateSold, groupBy) {
  if (!dateSold) return 'unknown';
  const d = moment(dateSold).tz(PT);
  if (groupBy === 'day') return d.format('YYYY-MM-DD');
  if (groupBy === 'week') return `${d.format('GGGG')}-W${String(d.isoWeek()).padStart(2, '0')}`;
  if (groupBy === 'month') return d.format('YYYY-MM');
  return 'unknown';
}

function createEmptyAnalyticsRow() {
  return {
    totalOrders: 0,
    totalSubtotal: 0,
    totalSubtotalINR: 0,
    totalShipping: 0,
    totalSalesTax: 0,
    totalDiscount: 0,
    totalTransactionFees: 0,
    totalAdFees: 0,
    totalEarnings: 0,
    totalTds: 0,
    totalTid: 0,
    totalPBalanceINR: 0,
    totalAmazonCosts: 0,
    totalCreditCardFees: 0,
    totalProfit: 0,
  };
}

function round2(value) {
  return parseFloat((value || 0).toFixed(2));
}

/**
 * Adds eBay US Promoted Listings Priority + Promoted Offsite ad fees (both
 * cost-per-click campaigns, stored per Pacific day in AdCampaignDailyMetric)
 * to the analytics rows as `totalPromoAdFees` (USD) / `totalPromoAdFeesINR`,
 * and deducts the INR amount from `totalProfit`. Periods with ad fees but no
 * orders get their own row.
 */
export async function applyPromoAdFeesToAnalytics(analytics, { startDate, endDate, sellerId, groupBy }) {
  const match = {
    marketplaceId: 'EBAY_US',
    fundingModel: 'COST_PER_CLICK', // Priority (ON_SITE) and Offsite (OFF_SITE)
    day: { $gte: startDate, $lte: endDate },
  };
  if (sellerId) match.seller = new mongoose.Types.ObjectId(String(sellerId));

  const daily = await AdCampaignDailyMetric.aggregate([
    { $match: match },
    { $group: { _id: '$day', adFees: { $sum: '$adFees' } } },
  ]);

  const byPeriod = new Map(analytics.map((row) => [row.period, row]));
  const rateMarketplace = getExchangeRateMarketplace('EBAY', 'EBAY_US');

  for (const { _id: day, adFees } of daily) {
    if (!adFees) continue;
    // Midday Pacific, so the rate lookup lands on the right calendar day
    const dateForRate = moment.tz(`${day} 12:00`, 'YYYY-MM-DD HH:mm', PT).toDate();
    const record = await getExchangeRateRecordForDate(dateForRate, rateMarketplace);
    const rate = record?.rate ?? getExchangeRateDefaultValue(rateMarketplace);
    const period = getSellerAnalyticsPeriodKey(dateForRate, groupBy);

    let row = byPeriod.get(period);
    if (!row) {
      row = { period, ...createEmptyAnalyticsRow() };
      byPeriod.set(period, row);
      analytics.push(row);
    }
    row.totalPromoAdFees = (row.totalPromoAdFees || 0) + adFees;
    row.totalPromoAdFeesINR = (row.totalPromoAdFeesINR || 0) + adFees * rate;
  }

  for (const row of analytics) {
    row.totalPromoAdFees = round2(row.totalPromoAdFees);
    row.totalPromoAdFeesINR = round2(row.totalPromoAdFeesINR);
    row.totalProfit = round2((row.totalProfit || 0) - row.totalPromoAdFeesINR);
  }

  return analytics.sort((a, b) => a.period.localeCompare(b.period));
}

/** Aggregate orders using the same P.Balance (INR) logic as All Orders Sheet (USD). */
export async function buildSellerAnalyticsFromOrders(orders = [], groupBy = 'day') {
  const rateCache = await prefetchExchangeRatesForOrders(orders);
  const buckets = new Map();

  for (const order of orders) {
    const orderObj = order.toObject ? order.toObject() : { ...order };
    const enriched = enrichOrderLikeAllOrdersSheet(orderObj, rateCache);
    const period = getSellerAnalyticsPeriodKey(enriched.dateSold || enriched.creationDate, groupBy);

    if (!buckets.has(period)) {
      buckets.set(period, createEmptyAnalyticsRow());
    }

    const row = buckets.get(period);
    row.totalOrders += 1;
    row.totalSubtotal += parseFloat(enriched.subtotal) || 0;
    // Same eBay rate as P.Balance, so it can be compared with Profit (INR)
    row.totalSubtotalINR += (parseFloat(enriched.subtotal) || 0) * resolveRate(enriched, 'EBAY', rateCache);
    row.totalShipping += parseFloat(enriched.shipping) || 0;
    row.totalSalesTax += parseFloat(enriched.salesTax) || 0;
    row.totalDiscount += parseFloat(enriched.discount) || 0;
    row.totalTransactionFees += parseFloat(enriched.transactionFees) || 0;
    row.totalAdFees += parseFloat(enriched.adFeeGeneral) || 0;
    row.totalEarnings += parseFloat(enriched.orderEarnings) || 0;
    row.totalTds += parseFloat(enriched.tds) || 0;
    row.totalTid += parseFloat(enriched.tid) || 0;
    row.totalPBalanceINR += parseFloat(enriched.pBalanceINR) || 0;
    row.totalAmazonCosts += parseFloat(enriched.amazonTotalINR) || 0;
    row.totalCreditCardFees += parseFloat(enriched.totalCC) || 0;
    row.totalProfit += parseFloat(enriched.profit) || 0;
  }

  return [...buckets.entries()]
    .map(([period, row]) => ({
      period,
      totalOrders: row.totalOrders,
      totalSubtotal: round2(row.totalSubtotal),
      totalSubtotalINR: round2(row.totalSubtotalINR),
      totalShipping: round2(row.totalShipping),
      totalSalesTax: round2(row.totalSalesTax),
      totalDiscount: round2(row.totalDiscount),
      totalTransactionFees: round2(row.totalTransactionFees),
      totalAdFees: round2(row.totalAdFees),
      totalEarnings: round2(row.totalEarnings),
      totalTds: round2(row.totalTds),
      totalTid: round2(row.totalTid),
      totalPBalanceINR: round2(row.totalPBalanceINR),
      totalAmazonCosts: round2(row.totalAmazonCosts),
      totalCreditCardFees: round2(row.totalCreditCardFees),
      totalProfit: round2(row.totalProfit),
    }))
    .sort((a, b) => a.period.localeCompare(b.period));
}
