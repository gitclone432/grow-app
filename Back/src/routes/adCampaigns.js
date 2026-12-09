/**
 * Ad Campaigns routes — eBay Sell Marketing API (Promoted Listings / Offsite)
 *
 * GET /api/ebay/ad-campaigns?sellerId&from&to[&refresh=true]
 *   One seller's campaigns with the same columns as Seller Hub's
 *   Advertising > Campaigns page, plus totals and the prior period
 *   (for the "% vs. prior time period" figures).
 *
 * Data sources:
 *   - getCampaigns (GET /ad_campaign) ............ name, type, status, budget, dates
 *   - getAds (GET /ad_campaign/{id}/ad?limit=1) .. listing count (its `total`)
 *   - ad reports (POST /ad_report_task) .......... impressions, clicks, qty sold,
 *     sales, ad fees. Reports are asynchronous: create task, poll, download.
 *     One CAMPAIGN_PERFORMANCE_SUMMARY_REPORT per marketplace + funding model
 *     + channel, broken down by day (a report task takes a single
 *     marketplaceId; cost-per-sale and cost-per-click use different metric
 *     keys; Offsite needs channels: ['OFF_SITE']).
 *
 * Everything is stored in MongoDB (see "Stored data" below) and the page is
 * built from it: eBay is only called in the background for days not stored
 * yet or recent days that may still change.
 *
 * Money is never added across currencies: totals come back per currency.
 *
 * Needs the sell.marketing.readonly scope on the seller's token
 * (EBAY_ENABLE_MARKETING_SCOPE in routes/ebay.js).
 *
 * Mounted at /api/ebay in src/index.js. scheduledJobs.js runs
 * syncAdCampaignsAllSellers daily at 2:00 PM IST.
 */

import express from 'express';
import axios from 'axios';
import mongoose from 'mongoose';
import zlib from 'zlib';
import { parseStringPromise } from 'xml2js';
import { requireAuth, requirePageAccess } from '../middleware/auth.js';
import Seller from '../models/Seller.js';
import UserSellerAssignment from '../models/UserSellerAssignment.js';
import AdCampaignDailyMetric from '../models/AdCampaignDailyMetric.js';
import AdCampaignReportDay from '../models/AdCampaignReportDay.js';
import AdCampaignSnapshot from '../models/AdCampaignSnapshot.js';
import ActiveListing from '../models/ActiveListing.js';
import { ensureValidToken } from './ebay.js';
import { escapeXml } from '../utils/ebayTradingXml.js';
import {
  pacificMidnight,
  priorRange,
  parseDailyReport,
  parseListingReport,
  reportDayBound,
  emptyMetrics,
  todayPacific,
} from '../utils/adCampaignReport.js';

const router = express.Router();

const MARKETING_BASE = 'https://api.ebay.com/sell/marketing/v1';
const PAGE_ID = 'AdCampaigns';
// Campaign-level figures by day (no per-listing rows), so one small report
// covers many days. Checked against live data: its daily figures add up to
// CAMPAIGN_PERFORMANCE_REPORT's range totals and match Seller Hub.
const REPORT_TYPE = 'CAMPAIGN_PERFORMANCE_SUMMARY_REPORT';
// Days per report task (eBay accepted 89 in testing)
const MAX_REPORT_SPAN_DAYS = 60;

const REPORT_POLL_MS = 3000;
const REPORT_TIMEOUT_MS = 150 * 1000;
const MAX_RANGE_DAYS = 90;

// Every eBay call has a timeout (axios' default of 0 waits forever, and one
// stuck call would hold up the sync queue).
const EBAY_TIMEOUT_MS = 30 * 1000;
const DOWNLOAD_TIMEOUT_MS = 60 * 1000;
// A report task kept for a later try (see runReport) is given up after
// this; the sweep below deletes such tasks on eBay even if nobody asks again.
const REPORT_TASK_MAX_AGE_MS = 30 * 60 * 1000;
const REPORT_TASK_SWEEP_MS = 10 * 60 * 1000;

const ebay = axios.create({ timeout: EBAY_TIMEOUT_MS });

// Our metric -> eBay metric keys, in order of preference, as listed by
// GET /ad_report_metadata/CAMPAIGN_PERFORMANCE_REPORT. Careful: eBay's
// `sales` (LONG) is the number of items sold; the money amount is
// `sale_amount`. Cost-per-click (Priority/Offsite) metrics use cpc_ keys.
const METRIC_CANDIDATES = {
  COST_PER_SALE: {
    impressions: ['impressions'],
    clicks: ['clicks'],
    qtySold: ['sales'],
    sales: ['sale_amount'],
    adFees: ['ad_fees'],
  },
  COST_PER_CLICK: {
    impressions: ['cpc_impressions'],
    clicks: ['cpc_clicks'],
    qtySold: ['cpc_attributed_sales'],
    sales: ['cpc_sale_amount_listingsite_currency', 'cpc_sale_amount_payout_currency'],
    adFees: ['cpc_ad_fees_listingsite_currency', 'cpc_ad_fees_payout_currency'],
  },
};
const FUNDING_MODELS = Object.keys(METRIC_CANDIDATES);

// Listing-site currency per marketplace (used when a campaign has no budget
// currency to go by)
const MARKETPLACE_CURRENCY = {
  EBAY_US: 'USD', EBAY_MOTORS_US: 'USD', EBAY_CA: 'CAD', EBAY_GB: 'GBP', EBAY_AU: 'AUD',
  EBAY_DE: 'EUR', EBAY_FR: 'EUR', EBAY_IT: 'EUR', EBAY_ES: 'EUR', EBAY_AT: 'EUR',
  EBAY_BE: 'EUR', EBAY_NL: 'EUR', EBAY_IE: 'EUR', EBAY_CH: 'CHF', EBAY_PL: 'PLN',
  EBAY_HK: 'HKD', EBAY_SG: 'SGD',
};

const ebayErrorMessage = (err) =>
  err.response?.data?.errors?.[0]?.longMessage
  ?? err.response?.data?.errors?.[0]?.message
  ?? err.response?.data?.error_description // OAuth token refresh errors
  ?? err.message
  ?? 'Unknown error';

// What a seller-level failure means and what to do about it
function sellerErrorMessage(err) {
  const msg = ebayErrorMessage(err);
  // ensureValidToken reports a failed refresh as "Failed to refresh eBay token: 400"
  if (err.response?.data?.error === 'invalid_grant' || /refresh token is invalid|invalid_grant|Failed to refresh eBay token: 40\d/i.test(msg)) {
    return `eBay login expired or was revoked (${msg}). Reconnect this seller's eBay account.`;
  }
  if (err.response?.status === 403 || /insufficient permission/i.test(msg)) {
    return `eBay account is connected without the Marketing permission (${msg}). Reconnect this seller's eBay account with EBAY_ENABLE_MARKETING_SCOPE=true.`;
  }
  return msg;
}

// Worth trying again later: no response (timeout, network) or an eBay-side error
const isTransient = (err) => !err.response || err.response.status === 429 || err.response.status >= 500;

const authHeaders = (token) => ({ Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' });

// ─── Dates ──────────────────────────────────────────────────────────────────
const DAY_MS = 24 * 60 * 60 * 1000;
const isYmd = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const ymdToUtc = (s) => Date.parse(`${s}T00:00:00Z`);
const utcToYmd = (ms) => new Date(ms).toISOString().slice(0, 10);
// pacificMidnight, reportDayBound and priorRange live in utils/adCampaignReport.js

// ─── Campaigns ──────────────────────────────────────────────────────────────
// Returns the seller's campaigns on every marketplace (each row carries its
// own marketplaceId); the header only picks the default.
async function fetchCampaigns(token, marketplaceId) {
  const campaigns = [];
  let offset = 0;
  let total = 0;
  do {
    const { data } = await ebay.get(`${MARKETING_BASE}/ad_campaign`, {
      headers: { ...authHeaders(token), 'X-EBAY-C-MARKETPLACE-ID': marketplaceId },
      params: { limit: 500, offset },
    });
    total = data.total ?? 0;
    campaigns.push(...(data.campaigns ?? []));
    offset += 500;
    if (!(data.campaigns ?? []).length) break;
  } while (campaigns.length < total && offset < 5000);
  return campaigns;
}

const isOffsite = (c) => (c.channels || []).includes('OFF_SITE');

// The three campaign categories, as Seller Hub groups them
const TYPE_KEYS = ['General', 'Priority', 'Offsite'];

// Seller Hub's "Campaign type" column: main label + sub label, plus the
// category key used for grouping (General / Priority / Offsite)
function campaignType(c) {
  if (isOffsite(c)) return { key: 'Offsite', label: 'Promoted Offsite', sub: '' };
  if (c.fundingStrategy?.fundingModel === 'COST_PER_CLICK') return { key: 'Priority', label: 'Promoted Listings', sub: 'Priority' };
  return { key: 'General', label: 'Promoted Listings', sub: 'General' };
}

function mapCampaign(c, defaultMarketplace) {
  const type = campaignType(c);
  const daily = c.budget?.daily?.amount;
  const fs = c.fundingStrategy || {};
  const marketplaceId = c.marketplaceId || defaultMarketplace;
  // Sales and ad fees are reported in the listing site's currency
  const currency = daily?.currency || MARKETPLACE_CURRENCY[marketplaceId] || 'USD';
  return {
    campaignId: c.campaignId,
    name: c.campaignName || c.campaignId,
    // Offsite campaigns are always cost-per-click
    fundingModel: fs.fundingModel || (isOffsite(c) ? 'COST_PER_CLICK' : 'COST_PER_SALE'),
    // Reports are per channel: eBay's report task defaults to ON_SITE, so
    // Offsite campaigns need their own report with channels: ['OFF_SITE']
    channel: isOffsite(c) ? 'OFF_SITE' : 'ON_SITE',
    typeKey: type.key,
    typeLabel: type.label,
    typeSub: type.sub,
    status: c.campaignStatus || '',
    dailyBudget: daily?.value ? { value: Number(daily.value), currency } : null,
    adRate: fs.bidPercentage ? Number(fs.bidPercentage) : null,
    adRateStrategy: fs.adRateStrategy || null,
    targetingType: c.campaignTargetingType || null,
    // "Campaign automation" in Seller Hub: dynamic ad rate / smart targeting
    automation: fs.adRateStrategy === 'DYNAMIC' || c.campaignTargetingType === 'SMART',
    channels: c.channels || [],
    marketplaceId,
    currency,
    startDate: c.startDate || null,
    endDate: c.endDate || null,
    listings: null, // stays null when the count could not be loaded (unknown, not 0)
    listingsLabel: isOffsite(c) ? 'All eligible listings' : null,
  };
}

// Listing count per campaign from getAds' `total` (5 campaigns at a time),
// asked on each campaign's own marketplace.
async function fillListingCounts(token, campaigns) {
  const queue = campaigns.filter((c) => !c.listingsLabel);
  let cursor = 0;
  async function worker() {
    while (cursor < queue.length) {
      const c = queue[cursor++];
      try {
        const { data } = await ebay.get(`${MARKETING_BASE}/ad_campaign/${c.campaignId}/ad`, {
          headers: { ...authHeaders(token), 'X-EBAY-C-MARKETPLACE-ID': c.marketplaceId },
          params: { limit: 1, offset: 0 },
        });
        c.listings = data.total ?? (data.ads ?? []).length;
      } catch (err) {
        console.warn(`[AdCampaigns] listing count failed for ${c.campaignId}:`, ebayErrorMessage(err));
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(5, queue.length) }, worker));
}

// ─── Report metadata ────────────────────────────────────────────────────────
// { at, all: Bucket, byModel: { [fundingModel]: Bucket } }
// Bucket = { metrics: string[], dims: string[], requiredDims: string[] }
let metadataCache = null;

const newBucket = () => ({ metrics: new Set(), dims: new Set(), requiredDims: new Set() });
const bucketToArrays = (b) => ({ metrics: [...b.metrics], dims: [...b.dims], requiredDims: [...b.requiredDims] });
const REQUIRED_RE = /required|mandatory/i;

// Metric keys and dimensions eBay lists for CAMPAIGN_PERFORMANCE_REPORT,
// overall and per funding model, so a report can ask for valid keys up front.
// The response is walked rather than read at fixed paths: keys appear as
// { metricKey } / { dimensionKey } objects or as string arrays, and anything
// under an object naming a funding model (fundingModel / fundingModels) is
// recorded for that model too.
// Concurrent callers share one lookup
let metadataInFlight = null;
function fetchReportMetadata(token) {
  // A successful lookup is kept a day; an empty one (call failed) only 5 min,
  // so a temporary failure is not remembered.
  if (metadataCache) {
    const ttl = metadataCache.all.metrics.length ? 24 * 60 * 60 * 1000 : 5 * 60 * 1000;
    if (Date.now() - metadataCache.at < ttl) return Promise.resolve(metadataCache);
  }
  if (!metadataInFlight) {
    metadataInFlight = loadReportMetadata(token).finally(() => { metadataInFlight = null; });
  }
  return metadataInFlight;
}

async function loadReportMetadata(token) {
  const all = newBucket();
  const byModel = {};
  const bucketFor = (fm) => byModel[fm] || (byModel[fm] = newBucket());
  try {
    const { data } = await ebay.get(`${MARKETING_BASE}/ad_report_metadata/${REPORT_TYPE}`, { headers: authHeaders(token) });
    const add = (targets, kind, value) => targets.forEach((b) => b[kind].add(value));
    const walk = (node, parentKey, targets) => {
      if (Array.isArray(node)) {
        node.forEach((v) => {
          if (typeof v !== 'string') return walk(v, parentKey, targets);
          if (/metric/i.test(parentKey)) add(targets, 'metrics', v);
          else if (/dimension/i.test(parentKey)) {
            add(targets, 'dims', v);
            if (REQUIRED_RE.test(parentKey)) add(targets, 'requiredDims', v);
          }
        });
        return;
      }
      if (!node || typeof node !== 'object') return;
      const models = [node.fundingModel, ...(Array.isArray(node.fundingModels) ? node.fundingModels : [])]
        .filter((m) => FUNDING_MODELS.includes(m));
      const scoped = models.length ? [...targets, ...models.map(bucketFor)] : targets;
      if (typeof node.metricKey === 'string') add(scoped, 'metrics', node.metricKey);
      if (typeof node.dimensionKey === 'string') {
        add(scoped, 'dims', node.dimensionKey);
        const flagged = Object.entries(node).some(([k, v]) => REQUIRED_RE.test(k) && v === true);
        if (flagged || REQUIRED_RE.test(parentKey)) add(scoped, 'requiredDims', node.dimensionKey);
      }
      Object.entries(node).forEach(([k, v]) => walk(v, k, scoped));
    };
    walk(data, '', [all]);
    const summary = Object.entries(byModel)
      .map(([fm, b]) => `${fm}: ${b.metrics.size} metrics, required dims [${[...b.requiredDims].join(',')}]`)
      .join('; ');
    console.log(`[AdCampaigns] ${REPORT_TYPE} metadata: ${all.metrics.size} metric keys${summary ? ` (${summary})` : ' (no per-funding-model sections)'}`);
  } catch (err) {
    console.warn('[AdCampaigns] report metadata failed:', err.response?.status, ebayErrorMessage(err));
  }
  metadataCache = {
    at: Date.now(),
    all: bucketToArrays(all),
    byModel: Object.fromEntries(Object.entries(byModel).map(([fm, b]) => [fm, bucketToArrays(b)])),
  };
  return metadataCache;
}

// Report breakdowns per funding model + channel, as eBay requires them
// (errorId 35119 "Minimum required dimensionKeys are: ..."): Priority needs
// ad_group_id as well. Ad group rows are summed per campaign + day by
// parseDailyReport.
const REPORT_DIMENSIONS = {
  'COST_PER_SALE|ON_SITE': ['campaign_id', 'day'],
  'COST_PER_CLICK|ON_SITE': ['campaign_id', 'ad_group_id', 'day'],
  'COST_PER_CLICK|OFF_SITE': ['campaign_id', 'day'],
};
// Dimensions eBay asked for at run time (see createReportTaskFor), so later
// reports of the same kind ask for them up front
const learnedDimensions = new Map();

// Metric keys and dimensions to request, chosen from the metadata.
// Returns { options, missing, dims }: `options` holds the keys to try per
// metric (best first); `missing` the metrics eBay lists no key for.
// Without usable metadata it falls back to every candidate and the default
// dimensions, and createReportTaskFor's retry sorts it out.
function planReport(fundingModel, channel, meta) {
  const scoped = meta.byModel[fundingModel];
  const known = scoped?.metrics.length ? scoped.metrics : meta.all.metrics;
  const options = {};
  const missing = [];
  for (const [metric, list] of Object.entries(METRIC_CANDIDATES[fundingModel])) {
    if (!known.length) { options[metric] = [...list]; continue; }
    const ok = list.filter((k) => known.includes(k));
    if (ok.length) options[metric] = ok;
    else missing.push(metric);
  }
  const kind = `${fundingModel}|${channel}`;
  let dims = [...(learnedDimensions.get(kind) || REPORT_DIMENSIONS[kind] || ['campaign_id', 'day'])];
  if (scoped?.dims.length) dims = dims.filter((d) => d === 'campaign_id' || d === 'day' || scoped.dims.includes(d));
  // campaign_id and day are always needed: figures are stored per campaign per day
  dims = [...new Set(['campaign_id', ...dims, ...(scoped?.requiredDims || []), 'day'])];
  if (missing.length) console.warn(`[AdCampaigns] ${fundingModel}: eBay metadata lists no key for ${missing.join(', ')}`);
  return { options, missing, dims };
}

// ─── Reports ────────────────────────────────────────────────────────────────
// The metric key eBay rejected, from an errorId 35115 style error
function rejectedMetricKey(err) {
  const e = err.response?.data?.errors?.[0];
  const fromParams = (e?.parameters || []).map((p) => p?.value).find((v) => typeof v === 'string' && /^[a-z_]+$/.test(v));
  const fromMsg = /'metricKey'\s+([a-z0-9_]+)/i.exec(e?.message || '')?.[1];
  return fromMsg || fromParams || null;
}

// "...Minimum required dimensionKeys are: listing_id,campaign_id." -> keys
function requiredDimensionsFrom(err) {
  const m = /minimum required dimensionKeys are:\s*([a-z_,\s]+)/i.exec(ebayErrorMessage(err));
  if (!m) return null;
  const keys = m[1].split(',').map((k) => k.trim()).filter(Boolean);
  return [...new Set(['campaign_id', ...keys, 'day'])];
}

async function postReportTask(token, body) {
  const res = await ebay.post(`${MARKETING_BASE}/ad_report_task`, body, { headers: authHeaders(token) });
  const location = res.headers?.location || '';
  const id = location.split('/').filter(Boolean).pop();
  if (!id) throw new Error('eBay did not return a report task id');
  return id;
}

const deleteReportTask = (token, taskId) =>
  ebay.delete(`${MARKETING_BASE}/ad_report_task/${taskId}`, { headers: authHeaders(token) }).catch(() => {});

// Creates the report task. Returns { taskId, chosen, missing }: `chosen` is
// the metric -> key actually requested, `missing` the metrics left out.
async function createReportTaskFor(token, marketplaceId, fundingModel, channel, campaignIds, range, meta) {
  const { options, missing, dims: plannedDims } = planReport(fundingModel, channel, meta);
  const chosen = Object.fromEntries(Object.entries(options).map(([m, list]) => [m, list[0]]));
  if (!Object.keys(chosen).length) throw new Error('eBay lists none of the needed metrics for this campaign type');
  let dims = plannedDims;
  const body = () => ({
    reportType: REPORT_TYPE,
    reportFormat: 'TSV_GZIP',
    marketplaceId,
    fundingModels: [fundingModel],
    // Without this eBay reports ON_SITE only, and Offsite campaigns come
    // back with no rows (shown as zeros). See eBay's Promoted Offsite guide.
    ...(channel === 'OFF_SITE' ? { channels: ['OFF_SITE'] } : {}),
    campaignIds,
    // Aligned to eBay's report days (see reportDayBound); never in the future
    // because the range ends yesterday at the latest
    dateFrom: reportDayBound(range.from),
    dateTo: reportDayBound(utcToYmd(ymdToUtc(range.to) + DAY_MS)),
    dimensions: dims.map((dimensionKey) => ({ dimensionKey })),
    metricKeys: Object.values(chosen),
  });
  // Fallback only: the keys and dimensions above come from eBay's metadata.
  // If eBay still rejects one, fix what its error names and try again.
  for (let attempt = 0; ; attempt++) {
    try {
      return { taskId: await postReportTask(token, body()), chosen, missing };
    } catch (err) {
      if (attempt >= 12) throw err;
      const required = requiredDimensionsFrom(err);
      if (required && required.join() !== dims.join()) {
        console.warn(`[AdCampaigns] ${fundingModel} ${channel} report: retrying with dimensions ${required.join(',')}`);
        dims = required;
        learnedDimensions.set(`${fundingModel}|${channel}`, required);
        continue;
      }
      const bad = rejectedMetricKey(err);
      const metric = bad && Object.keys(chosen).find((m) => chosen[m] === bad);
      if (!metric) throw err;
      options[metric] = options[metric].filter((k) => k !== bad);
      if (options[metric].length) {
        chosen[metric] = options[metric][0];
        console.warn(`[AdCampaigns] ${fundingModel} report: '${bad}' rejected, trying '${chosen[metric]}' for ${metric}`);
      } else {
        delete chosen[metric];
        missing.push(metric);
        console.warn(`[AdCampaigns] ${fundingModel} report: no accepted key for ${metric}, leaving it out`);
      }
      if (!Object.keys(chosen).length) throw err;
    }
  }
}

// The task is fine but not ready yet: keep it for the next Refresh
class ReportPendingError extends Error {}
// eBay no longer knows the task (errorId 35140 "No ReportTask found"): it
// expired or was removed on eBay's side. A new task has to be created.
class ReportTaskGoneError extends Error {}

const isReportTaskNotFound = (err) =>
  (err.response?.data?.errors || []).some((e) => e?.errorId === 35140) || err.response?.status === 404;
// A task just created may not be visible to GET for a few seconds: within
// this long of creating it, "not found" is polled again instead of failing.
const REPORT_TASK_VISIBLE_GRACE_MS = 30 * 1000;

async function waitForReport(token, taskId, createdAt = Date.now()) {
  const started = Date.now();
  while (Date.now() - started < REPORT_TIMEOUT_MS) {
    let data;
    try {
      ({ data } = await ebay.get(`${MARKETING_BASE}/ad_report_task/${taskId}`, { headers: authHeaders(token) }));
    } catch (err) {
      if (!isReportTaskNotFound(err)) throw err;
      if (Date.now() - createdAt >= REPORT_TASK_VISIBLE_GRACE_MS) {
        throw new ReportTaskGoneError(`eBay report task ${taskId} no longer exists`);
      }
      await new Promise((r) => setTimeout(r, REPORT_POLL_MS));
      continue;
    }
    const status = data.reportTaskStatus;
    if (status === 'SUCCESS' && data.reportHref) return data.reportHref;
    if (status === 'FAILED') throw new Error(data.reportTaskStatusMessage || 'eBay report task failed');
    await new Promise((r) => setTimeout(r, REPORT_POLL_MS));
  }
  throw new ReportPendingError('eBay report is still being generated, try Refresh in a minute');
}

async function downloadReport(token, href) {
  const { data } = await ebay.get(href, {
    headers: { Authorization: `Bearer ${token}` },
    responseType: 'arraybuffer',
    timeout: DOWNLOAD_TIMEOUT_MS,
  });
  const buf = Buffer.from(data);
  const isGzip = buf[0] === 0x1f && buf[1] === 0x8b;
  return (isGzip ? zlib.gunzipSync(buf) : buf).toString('utf8');
}

// parseDailyReport lives in utils/adCampaignReport.js

// Report tasks that timed out while eBay was still generating them, so the
// next Refresh polls the same task instead of starting a new (equally slow)
// one. key -> { taskId, sellerId, chosen, missing, at }
// In memory only: a restart forgets these tasks, and they stay on eBay.
const reportTasks = new Map();
// key -> promise, so two builds needing the same report share one poll
const reportsInFlight = new Map();

// Deletes kept tasks nobody came back for within REPORT_TASK_MAX_AGE_MS, so
// they do not pile up on the seller's eBay account. Tasks being polled right
// now are left alone. unref(): the timer never keeps the process alive.
async function sweepReportTasks() {
  const stale = [...reportTasks].filter(
    ([key, task]) => Date.now() - task.at > REPORT_TASK_MAX_AGE_MS && !reportsInFlight.has(key)
  );
  for (const [key, task] of stale) {
    reportTasks.delete(key);
    try {
      await deleteReportTask(await tokenFor(task.sellerId), task.taskId);
    } catch (err) {
      console.warn(`[AdCampaigns] could not delete stale report task ${task.taskId}:`, ebayErrorMessage(err));
    }
  }
}
setInterval(() => { sweepReportTasks().catch(() => {}); }, REPORT_TASK_SWEEP_MS).unref();

// One report for one marketplace + funding model + date range.
// Returns { data, missing }: `missing` lists metrics eBay gave no data for
// (left out so the rest of the report still works).
function runReport(token, job) {
  const { sellerId, marketplaceId, fundingModel, channel, campaignIds, range } = job;
  const key = [sellerId, marketplaceId, fundingModel, channel, range.from, range.to, [...campaignIds].sort().join(',')].join('|');
  if (reportsInFlight.has(key)) return reportsInFlight.get(key);
  const promise = runReportOnce(token, key, job).finally(() => reportsInFlight.delete(key));
  reportsInFlight.set(key, promise);
  return promise;
}

async function runReportOnce(token, key, { sellerId, marketplaceId, fundingModel, channel, campaignIds, range, meta }) {
  let task = reportTasks.get(key);
  if (task && Date.now() - task.at > REPORT_TASK_MAX_AGE_MS) {
    deleteReportTask(token, task.taskId);
    reportTasks.delete(key);
    task = null;
  }
  const createTask = async () => {
    task = {
      ...(await createReportTaskFor(token, marketplaceId, fundingModel, channel, campaignIds, range, meta)),
      sellerId,
      at: Date.now(),
    };
    reportTasks.set(key, task);
  };
  if (!task) {
    await createTask();
  } else {
    console.log(`[AdCampaigns] ${fundingModel} ${channel} ${marketplaceId} report: polling earlier task ${task.taskId}`);
  }
  // Delete the task only once it is downloaded or has failed for good; a task
  // still generating, or a timeout/eBay outage, keeps it for the next try.
  const forget = () => {
    if (reportTasks.get(key) === task) reportTasks.delete(key);
    deleteReportTask(token, task.taskId);
  };
  let text;
  // A task eBay no longer knows is replaced by a new one, once
  for (let attempt = 0; ; attempt++) {
    try {
      const href = await waitForReport(token, task.taskId, task.at);
      text = await downloadReport(token, href);
      break;
    } catch (err) {
      if (err instanceof ReportTaskGoneError) {
        // Nothing to delete on eBay
        if (reportTasks.get(key) === task) reportTasks.delete(key);
        if (attempt === 0) {
          console.warn(`[AdCampaigns] ${fundingModel} ${channel} ${marketplaceId} report: task ${task.taskId} gone on eBay, creating a new one`);
          await createTask();
          continue;
        }
        throw err;
      }
      if (!(err instanceof ReportPendingError) && !isTransient(err)) forget();
      throw err;
    }
  }
  forget();
  const { data, missingColumns } = parseDailyReport(text, task.chosen, range.from, range.to);
  return { data, missing: [...new Set([...task.missing, ...missingColumns])] };
}

// ─── Assembly ───────────────────────────────────────────────────────────────
const EMPTY = emptyMetrics;

function withDerived(m) {
  return {
    ...m,
    ctr: m.impressions > 0 ? (m.clicks / m.impressions) * 100 : null,
    roas: m.adFees > 0 ? m.sales / m.adFees : null,
    // ACOS (advertising cost of sale) = ad fees ÷ sales, as a percentage
    acos: m.sales > 0 ? (m.adFees / m.sales) * 100 : null,
  };
}

function sumMetrics(list) {
  return list.reduce((acc, m) => {
    for (const k of Object.keys(acc)) acc[k] += m?.[k] || 0;
    return acc;
  }, EMPTY());
}

// Local testing only: AD_CAMPAIGNS_TEST_TOKEN="<sellerId>:<eBay user token>"
// uses a hand-made token (e.g. from the eBay Developer Portal's User Tokens
// page, with sell.marketing.readonly) for that one seller, so the page can be
// tried without reconnecting sellers. Needs AD_CAMPAIGNS_ALLOW_TEST_TOKEN=true
// as well, and is always ignored when NODE_ENV=production, so a stray
// variable on a server cannot switch it on by itself.
function testTokenFor(sellerId) {
  const raw = process.env.AD_CAMPAIGNS_TEST_TOKEN;
  if (!raw || process.env.AD_CAMPAIGNS_ALLOW_TEST_TOKEN !== 'true' || process.env.NODE_ENV === 'production') return null;
  const idx = raw.indexOf(':');
  if (idx < 0) return null;
  return raw.slice(0, idx).trim() === String(sellerId) ? raw.slice(idx + 1).trim() : null;
}

// eBay access token for a seller. Concurrent day reports share one lookup
// (and so one token refresh); kept a minute only, ensureValidToken does the rest.
const tokenCache = new Map(); // sellerId -> { at, promise }
function tokenFor(sellerId) {
  const test = testTokenFor(sellerId);
  if (test) return Promise.resolve(test);
  const key = String(sellerId);
  const hit = tokenCache.get(key);
  if (hit && Date.now() - hit.at < 60 * 1000) return hit.promise;
  const promise = (async () => {
    const seller = await Seller.findById(sellerId);
    if (!seller) throw new Error('Seller not found');
    return ensureValidToken(seller);
  })();
  promise.catch(() => { if (tokenCache.get(key)?.promise === promise) tokenCache.delete(key); });
  tokenCache.set(key, { at: Date.now(), promise });
  return promise;
}

const reportLabel = (fm, channel) => {
  if (channel === 'OFF_SITE') return 'Offsite';
  return fm === 'COST_PER_CLICK' ? 'Priority' : 'General';
};

// Totals for a set of rows in one currency (used overall and per type)
function totalsFor(list) {
  const known = list.filter((r) => !r.metricsUnavailable && !r.metricsPending);
  const incomplete = known.length < list.length;
  const priorIncomplete = list.some((r) => r.priorUnavailable);
  return {
    campaignCount: list.length,
    // Some campaigns' figures are not in the totals: still loading or failed
    incomplete,
    // Still loading from eBay (as opposed to failed)
    pending: list.some((r) => r.metricsPending),
    // Some prior-period figures are missing
    priorIncomplete,
    totals: withDerived(sumMetrics(known.map((r) => r.metrics))),
    // Only when both periods are complete: a missing day on either side
    // would compare against part of a period.
    priorTotals: incomplete || priorIncomplete ? null : withDerived(sumMetrics(list.map((r) => r.prior))),
    missingMetrics: [...new Set(known.flatMap((r) => r.missingMetrics))],
  };
}

// The same totals split by category (General / Priority / Offsite); only the
// categories that have campaigns in `list`
function typeTotalsFor(list) {
  return Object.fromEntries(
    TYPE_KEYS
      .map((k) => [k, list.filter((r) => r.typeKey === k)])
      .filter(([, l]) => l.length)
      .map(([k, l]) => [k, totalsFor(l)])
  );
}

// ─── Stored data (MongoDB) ──────────────────────────────────────────────────
// The page is built from MongoDB only:
//   AdCampaignSnapshot ..... the campaign list (refreshed every few hours)
//   AdCampaignDailyMetric .. each campaign's figures per Pacific day
//   AdCampaignReportDay .... which days are stored, per report group
// Any date range is a sum of stored days. eBay is called only for days not
// stored yet, and for recent days whose figures may still change, in the
// background (one CAMPAIGN_PERFORMANCE_SUMMARY_REPORT per report group per
// run of up to MAX_REPORT_SPAN_DAYS days, broken down by day). The page shows what is stored and polls
// until the missing days are in. A daily job at 2:00 PM IST
// (syncAdCampaignsAllSellers) keeps the sellers people look at up to date.

const SNAPSHOT_TTL_MS = 6 * 60 * 60 * 1000;
// eBay's figures for a day can still change for a few days (late clicks, fee
// adjustments). A day fetched at least this many days after it ended is final
// and never fetched again.
const SETTLE_DAYS = 3;
// A day not final yet is fetched again once its stored copy is this old
const RECENT_DAY_REFETCH_MS = 4 * 60 * 60 * 1000;
// Refresh re-fetches recent days, but not ones fetched in the last few minutes
const REFRESH_MIN_GAP_MS = 10 * 60 * 1000;
// After a failure a day is not tried again for this long (Refresh overrides)
const FAILED_RETRY_MS = 10 * 60 * 1000;
// eBay report tasks running at once per seller, and across all sellers
const SYNC_CONCURRENCY = Math.max(1, Number(process.env.AD_CAMPAIGNS_SYNC_CONCURRENCY) || 4);
const SYNC_GLOBAL_CONCURRENCY = Math.max(1, Number(process.env.AD_CAMPAIGNS_SYNC_GLOBAL_CONCURRENCY) || 8);
let globalActive = 0;
// The daily job waits at most this long for one seller before the next
const SELLER_SYNC_MAX_WAIT_MS = 30 * 60 * 1000;
// Days the daily job keeps stored (default: a 31-day range and its prior period)
const BACKFILL_DAYS = Math.max(1, Number(process.env.AD_CAMPAIGNS_BACKFILL_DAYS) || 62);

const addDaysYmd = (s, n) => utcToYmd(ymdToUtc(s) + n * DAY_MS);
function daysBetween(from, to) {
  const out = [];
  for (let d = from; d <= to; d = addDaysYmd(d, 1)) out.push(d);
  return out;
}
const yesterdayPacific = () => addDaysYmd(todayPacific(), -1);
const groupKeyOf = (c) => `${c.marketplaceId}|${c.fundingModel}|${c.channel}`;

// Pacific midnight of a day in ms. Cached: pacificMidnight goes through Intl
// (~0.25 ms a call) and views ask for it per campaign per day, which cost
// seconds per overview build without the cache. One entry per calendar day.
const midnightMsCache = new Map();
function pacificMidnightMs(day) {
  let ms = midnightMsCache.get(day);
  if (ms === undefined) {
    ms = Date.parse(pacificMidnight(day));
    midnightMsCache.set(day, ms);
  }
  return ms;
}

const isSettled = (day, fetchedAt) =>
  new Date(fetchedAt).getTime() >= pacificMidnightMs(addDaysYmd(day, SETTLE_DAYS + 1));

// IDs of the campaigns in `list` that were running at some point on `day`
function idsForDay(list, day) {
  const start = pacificMidnightMs(day);
  const end = pacificMidnightMs(addDaysYmd(day, 1));
  return list
    .filter((c) => {
      const s = c.startDate ? Date.parse(c.startDate) : NaN;
      const e = c.endDate ? Date.parse(c.endDate) : NaN;
      return !(Number.isFinite(s) && s >= end) && !(Number.isFinite(e) && e < start);
    })
    .map((c) => c.campaignId);
}

// ─── Campaign list ──────────────────────────────────────────────────────────
const snapshotRefreshing = new Map(); // sellerId -> promise
// Last failed campaign-list fetch per seller, so the overview keeps showing
// why a seller could not be loaded. In memory (cleared on restart/success).
const snapshotFailures = new Map(); // sellerId -> { at, message }

function refreshSnapshot(seller) {
  const key = String(seller._id);
  if (snapshotRefreshing.has(key)) return snapshotRefreshing.get(key);
  const promise = (async () => {
    const token = await tokenFor(seller._id);
    const defaultMarketplace = seller.ebayMarketplaces?.[0] ?? 'EBAY_US';
    const campaigns = (await fetchCampaigns(token, defaultMarketplace)).map((c) => mapCampaign(c, defaultMarketplace));
    await fillListingCounts(token, campaigns);
    const fetchedAt = new Date();
    await AdCampaignSnapshot.updateOne({ seller: seller._id }, { $set: { campaigns, fetchedAt } }, { upsert: true });
    snapshotFailures.delete(key);
    return { campaigns, fetchedAt };
  })()
    .catch((err) => {
      snapshotFailures.set(key, { at: Date.now(), message: sellerErrorMessage(err) });
      throw err;
    })
    .finally(() => snapshotRefreshing.delete(key));
  snapshotRefreshing.set(key, promise);
  return promise;
}

// Stored campaign list. Fetched from eBay and waited for when there is no
// stored list yet, or with `refresh` (single-seller Refresh, daily sync). If
// that live fetch fails, the stored list is used instead, with `refreshError`
// set, so one flaky seller does not fail the whole request.
// Otherwise a list older than SNAPSHOT_TTL_MS is still used and refreshed in
// the background.
async function getSnapshot(seller, refresh = false) {
  const stored = await AdCampaignSnapshot.findOne({ seller: seller._id }).lean();
  if (!stored) return refreshSnapshot(seller);
  if (refresh) {
    try {
      return await refreshSnapshot(seller);
    } catch (err) {
      console.warn(`[AdCampaigns] campaign list refresh failed for ${seller._id}, using stored list:`, ebayErrorMessage(err));
      return { ...stored, refreshError: sellerErrorMessage(err) };
    }
  }
  if (Date.now() - new Date(stored.fetchedAt).getTime() > SNAPSHOT_TTL_MS) {
    refreshSnapshot(seller).catch((err) => console.warn(`[AdCampaigns] campaign list refresh failed for ${seller._id}:`, ebayErrorMessage(err)));
  }
  return stored;
}

// ─── Background sync queue ──────────────────────────────────────────────────
// One queue per seller. A job is one report group (marketplace + funding
// model + channel) over a run of days. In memory: a restart drops the queue, and the
// next page load or daily run queues what is still missing.
const syncStates = new Map(); // sellerId -> state

function syncStateFor(sellerId) {
  const key = String(sellerId);
  if (!syncStates.has(key)) {
    syncStates.set(key, { queue: [], keys: new Map(), active: 0, failures: new Map(), waiters: [] });
  }
  return syncStates.get(key);
}

// A job is one report group over a run of days. Progress and failures are
// tracked per day key ("group|day"), which is what the page asks about.
function enqueueJobs(sellerId, jobs, { force = false } = {}) {
  const st = syncStateFor(sellerId);
  for (const job of jobs) {
    // Days already queued, or failed recently, are left out of this job
    const days = job.days.filter(({ key }) => {
      if (st.keys.has(key)) return false;
      const failed = st.failures.get(key);
      return !(failed && !force && Date.now() - failed.at < FAILED_RETRY_MS);
    });
    for (const span of toSpans(days)) {
      const queued = { ...job, days: span, from: span[0].day, to: span[span.length - 1].day };
      queued.ids = [...new Set(span.flatMap((d) => d.ids))];
      span.forEach(({ key }) => st.keys.set(key, queued));
      st.queue.push(queued);
    }
  }
  // Newest days first: the current period is what people look at
  st.queue.sort((a, b) => b.to.localeCompare(a.to));
  pump(sellerId);
}

// Consecutive days -> runs of at most MAX_REPORT_SPAN_DAYS
function toSpans(days) {
  const sorted = [...days].sort((a, b) => a.day.localeCompare(b.day));
  const spans = [];
  for (const d of sorted) {
    const cur = spans[spans.length - 1];
    const prev = cur?.[cur.length - 1];
    if (cur && cur.length < MAX_REPORT_SPAN_DAYS && addDaysYmd(prev.day, 1) === d.day) cur.push(d);
    else spans.push([d]);
  }
  return spans;
}

function pump(sellerId) {
  const st = syncStateFor(sellerId);
  while (st.active < SYNC_CONCURRENCY && globalActive < SYNC_GLOBAL_CONCURRENCY && st.queue.length) {
    const job = st.queue.shift();
    st.active++;
    globalActive++;
    runSpanJob(sellerId, job)
      .then(
        () => job.days.forEach(({ key }) => st.failures.delete(key)),
        (err) => {
          // Report still generating on eBay: poll the same task again later
          if (err instanceof ReportPendingError && (job.attempts = (job.attempts || 0) + 1) < 4) {
            st.queue.push(job);
            return;
          }
          let message = ebayErrorMessage(err);
          if (err.response?.status === 403 || /insufficient permission/i.test(message)) {
            message += ' Performance reports need the full sell.marketing scope: set EBAY_ENABLE_MARKETING_SCOPE=true, restart, and reconnect this seller.';
          }
          console.error(`[AdCampaigns] ${job.group} ${job.from}..${job.to} report failed for ${sellerId}:`, err.response?.data ?? message);
          job.days.forEach(({ key }) => st.failures.set(key, { at: Date.now(), message }));
        }
      )
      .finally(() => {
        st.active--;
        globalActive--;
        if (!st.queue.includes(job)) {
          job.days.forEach(({ key }) => { if (st.keys.get(key) === job) st.keys.delete(key); });
        }
        pump(sellerId);
        // A slot freed up: let other sellers' queues use it too
        for (const id of syncStates.keys()) if (id !== String(sellerId)) pump(id);
      });
  }
  if (!st.active && !st.queue.length) st.waiters.splice(0).forEach((resolve) => resolve());
}

// Exported (with buildCampaignsView) for scripts and tests
export function waitForSync(sellerId) {
  const st = syncStateFor(sellerId);
  if (!st.active && !st.queue.length) return Promise.resolve();
  return new Promise((resolve) => st.waiters.push(resolve));
}

// Fetches one group's report over a run of days and stores every day
async function runSpanJob(sellerId, job) {
  const token = await tokenFor(sellerId);
  const meta = await fetchReportMetadata(token);
  const { data, missing } = await runReport(token, {
    sellerId: String(sellerId),
    marketplaceId: job.marketplaceId,
    fundingModel: job.fundingModel,
    channel: job.channel,
    campaignIds: job.ids,
    range: { from: job.from, to: job.to },
    meta,
  });
  const base = { marketplaceId: job.marketplaceId, fundingModel: job.fundingModel, channel: job.channel };
  const ops = [];
  for (const { day, ids } of job.days) {
    for (const campaignId of ids) {
      const m = data[campaignId]?.[day];
      ops.push(m
        ? {
          updateOne: {
            filter: { seller: sellerId, campaignId, day },
            update: { $set: { ...base, impressions: m.impressions, clicks: m.clicks, qtySold: m.qtySold, sales: m.sales, adFees: m.adFees } },
            upsert: true,
          },
        }
        // No row in the report: no activity that day
        : { deleteOne: { filter: { seller: sellerId, campaignId, day } } });
    }
  }
  if (ops.length) await AdCampaignDailyMetric.bulkWrite(ops, { ordered: false });
  // Written last: a day only counts as stored once its figures are in
  const fetchedAt = new Date();
  await AdCampaignReportDay.bulkWrite(job.days.map(({ day, ids }) => ({
    updateOne: {
      filter: { seller: sellerId, ...base, day },
      update: { $set: { campaignIds: ids, missing, fetchedAt } },
      upsert: true,
    },
  })), { ordered: false });
  console.log(`[AdCampaigns] stored ${job.group} ${job.from}..${job.to} for ${sellerId}`);
}

// What is stored for these days, and which days to fetch.
// Returns { covMap: Map(groupKey|day -> AdCampaignReportDay), jobs (one per
// group, with the days to fetch; enqueueJobs splits them into report spans),
// neededKeys }
async function planDays(sellerId, campaigns, from, to, { force = false } = {}) {
  const groups = new Map();
  for (const c of campaigns) {
    if (!FUNDING_MODELS.includes(c.fundingModel)) continue;
    const g = groupKeyOf(c);
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(c);
  }
  const covs = await AdCampaignReportDay.find({ seller: sellerId, day: { $gte: from, $lte: to } })
    .select('marketplaceId fundingModel channel day campaignIds missing fetchedAt -_id')
    .lean();
  const covMap = new Map(covs.map((c) => [`${c.marketplaceId}|${c.fundingModel}|${c.channel}|${c.day}`, c]));
  const lastDay = yesterdayPacific();
  const jobs = [];
  const neededKeys = new Set();
  for (const [g, list] of groups) {
    const [marketplaceId, fundingModel, channel] = g.split('|');
    const job = { group: g, marketplaceId, fundingModel, channel, days: [] };
    jobs.push(job);
    for (const day of daysBetween(from, to > lastDay ? lastDay : to)) {
      const ids = idsForDay(list, day);
      if (!ids.length) continue;
      const key = `${g}|${day}`;
      const cov = covMap.get(key);
      const stored = cov && ids.every((id) => cov.campaignIds.includes(id));
      let fetch = !stored;
      if (stored && !isSettled(day, cov.fetchedAt)) {
        const age = Date.now() - new Date(cov.fetchedAt).getTime();
        fetch = age > RECENT_DAY_REFETCH_MS || (force && age > REFRESH_MIN_GAP_MS);
      }
      if (fetch) {
        job.days.push({ key, day, ids });
        neededKeys.add(key);
      } else if (!stored) {
        neededKeys.add(key);
      }
    }
  }
  return { covMap, jobs: jobs.filter((j) => j.days.length), neededKeys };
}

// ─── Assembly ───────────────────────────────────────────────────────────────
// refresh: re-fetch recent (not yet settled) days and retry failed ones now.
// refreshList (defaults to refresh): also wait for a live campaign list from
// eBay. The overview turns it off so its Refresh does not make one eBay
// campaign-list call per seller inside the request.
export async function buildCampaignsView(seller, from, to, refresh = false, { refreshList = refresh } = {}) {
  const sellerId = seller._id;
  const snapshot = await getSnapshot(seller, refreshList);
  const campaigns = (snapshot.campaigns || []).map((c) => ({ ...c }));
  const prior = priorRange(from, to);
  const lastDay = yesterdayPacific();

  const { covMap, jobs, neededKeys } = await planDays(sellerId, campaigns, prior.from, to, { force: refresh });
  enqueueJobs(sellerId, jobs, { force: refresh });
  const st = syncStateFor(sellerId);

  // Stored figures summed per campaign, per period
  // Summed in MongoDB: ~10x faster than loading every daily row (measured)
  const grouped = await AdCampaignDailyMetric.aggregate([
    { $match: { seller: new mongoose.Types.ObjectId(String(sellerId)), day: { $gte: prior.from, $lte: to } } },
    {
      $group: {
        _id: { campaignId: '$campaignId', current: { $gte: ['$day', from] } },
        impressions: { $sum: '$impressions' },
        clicks: { $sum: '$clicks' },
        qtySold: { $sum: '$qtySold' },
        sales: { $sum: '$sales' },
        adFees: { $sum: '$adFees' },
      },
    },
  ]);
  const sums = { current: new Map(), prior: new Map() };
  for (const { _id, ...m } of grouped) {
    (_id.current ? sums.current : sums.prior).set(_id.campaignId, sumMetrics([m]));
  }

  // Is every day of a period stored for this campaign? 'ok' | 'pending' | 'failed'
  const periodStatus = (c, pFrom, pTo) => {
    const missing = new Set();
    let status = 'ok';
    let failure = null;
    if (!FUNDING_MODELS.includes(c.fundingModel)) return { status, missing: [], failure };
    const g = groupKeyOf(c);
    for (const day of daysBetween(pFrom, pTo > lastDay ? lastDay : pTo)) {
      if (!idsForDay([c], day).length) continue;
      const key = `${g}|${day}`;
      const cov = covMap.get(key);
      if (cov && cov.campaignIds.includes(c.campaignId)) {
        (cov.missing || []).forEach((m) => missing.add(m));
        continue;
      }
      const failed = st.failures.get(key);
      if (failed && !st.keys.has(key)) {
        status = 'failed';
        failure = failed;
      } else if (status !== 'failed') {
        status = 'pending';
      }
    }
    return { status, missing: [...missing], failure };
  };

  const multiMarketplace = new Set(campaigns.map((c) => c.marketplaceId)).size > 1;
  const reportErrors = new Set();
  const rows = campaigns.map((c) => {
    const cur = periodStatus(c, from, to);
    const pri = periodStatus(c, prior.from, prior.to);
    for (const [s, period] of [[cur, 'current'], [pri, 'prior']]) {
      if (s.failure) {
        const where = multiMarketplace ? ` · ${c.marketplaceId}` : '';
        reportErrors.add(`${reportLabel(c.fundingModel, c.channel)}${where} (${period} period): ${s.failure.message}`);
      }
    }
    const m = sums.current.get(c.campaignId);
    return {
      ...c,
      hasMetrics: Boolean(m),
      // Some days could not be fetched: the numbers are unknown, not 0
      metricsUnavailable: cur.status === 'failed',
      // Some days are still being fetched from eBay
      metricsPending: cur.status === 'pending',
      // No "% vs prior" unless the whole prior period is stored
      priorUnavailable: pri.status !== 'ok',
      // Metrics eBay gave no data for in this campaign's reports
      missingMetrics: cur.missing,
      metrics: withDerived(m || EMPTY()),
      prior: pri.status === 'ok' ? withDerived(sums.prior.get(c.campaignId) || EMPTY()) : null,
    };
  });

  // Totals per currency: never add AUD to USD
  const byCurrency = new Map();
  for (const r of rows) {
    if (!byCurrency.has(r.currency)) byCurrency.set(r.currency, []);
    byCurrency.get(r.currency).push(r);
  }
  const totalsByCurrency = [...byCurrency]
    .map(([currency, list]) => ({
      currency,
      marketplaces: [...new Set(list.map((r) => r.marketplaceId))].sort(),
      ...totalsFor(list),
      byType: typeTotalsFor(list),
    }))
    .sort((a, b) => b.campaignCount - a.campaignCount);

  const storedTimes = [...covMap.values()].map((c) => new Date(c.fetchedAt).getTime());
  return {
    sellerId,
    sellerName: seller.user?.username || String(sellerId),
    marketplaceId: seller.ebayMarketplaces?.[0] ?? 'EBAY_US',
    range: { from, to },
    priorRange: prior,
    campaigns: rows,
    totalsByCurrency,
    reportErrors: [...reportErrors],
    // Metrics eBay gave no data for in any report: shown as "not available", not as 0
    missingMetrics: [...new Set(rows.flatMap((r) => r.missingMetrics))],
    // Background fetching for this view: `pending` day reports still to come
    // from eBay (the page polls while > 0), out of `total` needed
    sync: {
      pending: [...neededKeys].filter((k) => st.keys.has(k)).length,
      total: neededKeys.size,
    },
    campaignsFetchedAt: snapshot.fetchedAt,
    // Refresh could not fetch the campaign list from eBay: the stored list was used
    campaignListError: snapshot.refreshError || null,
    // Most recent eBay fetch among the stored days used here
    dataFetchedAt: storedTimes.length ? new Date(Math.max(...storedTimes)).toISOString() : null,
    fetchedAt: new Date().toISOString(),
  };
}

/**
 * Daily job at 2:00 PM IST (scheduledJobs.js): keeps the last BACKFILL_DAYS stored for every
 * seller whose campaigns have been loaded on the page at least once (sellers
 * do not record their token scopes, so this is how sellers with Marketing
 * access are known). Sellers run one after another.
 */
export async function syncAdCampaignsAllSellers() {
  const snapshots = await AdCampaignSnapshot.find({}).select('seller').lean();
  const to = yesterdayPacific();
  const from = addDaysYmd(to, -(BACKFILL_DAYS - 1));
  let queued = 0; // days queued
  for (const { seller: sellerId } of snapshots) {
    try {
      const seller = await Seller.findById(sellerId);
      if (!seller) continue;
      // Plan from a fresh campaign list, so campaigns created since the last
      // page load get their days too (falls back to the stored list on failure)
      const snapshot = await getSnapshot(seller, true);
      const { jobs } = await planDays(sellerId, snapshot.campaigns || [], from, to);
      enqueueJobs(sellerId, jobs);
      queued += jobs.reduce((n, j) => n + j.days.length, 0);
      // Bounded: a stuck call must not hold the job forever (runPollingJob
      // would then skip every later daily run). Its work carries on anyway.
      let timer;
      const timedOut = await Promise.race([
        waitForSync(sellerId).then(() => false),
        new Promise((resolve) => { timer = setTimeout(() => resolve(true), SELLER_SYNC_MAX_WAIT_MS); }),
      ]);
      clearTimeout(timer);
      if (timedOut) console.warn(`[AdCampaigns] daily sync: seller ${sellerId} still busy after ${SELLER_SYNC_MAX_WAIT_MS / 60000} min, moving on`);
    } catch (err) {
      console.warn(`[AdCampaigns] sync failed for seller ${sellerId}:`, ebayErrorMessage(err));
    }
  }
  return { sellers: snapshots.length, days: queued };
}

async function canSeeSeller(user, sellerId) {
  if (user.role === 'superadmin') return true;
  const assignments = await UserSellerAssignment.find({ user: user.userId }).select('seller').lean();
  if (!assignments.length) return true; // same fallback as GET /sellers/all
  return assignments.some((a) => String(a.seller) === String(sellerId));
}

/**
 * @swagger
 * /ebay/ad-campaigns:
 *   get:
 *     tags: [Ad Campaigns]
 *     summary: One seller's Promoted Listings / Offsite campaigns with performance for a date range (from stored daily data)
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - { in: query, name: sellerId, required: true, schema: { type: string } }
 *       - { in: query, name: from, required: true, schema: { type: string, example: '2026-10-01' } }
 *       - { in: query, name: to, required: true, schema: { type: string, example: '2026-10-31' } }
 *       - { in: query, name: refresh, schema: { type: string, enum: ['true'] } }
 *     responses:
 *       200: { description: Campaign rows, totals per currency and prior-period totals; sync.pending > 0 while days are still being fetched }
 *       400: { description: Bad parameters or eBay error }
 *       403: { description: Seller not assigned to this user }
 *       404: { description: Seller not found }
 */
// from/to query -> { from, to } or { error }.
// Only complete days: the range ends yesterday at the latest (Pacific time).
// Today is partial, and counting it would also make the current period
// shorter than the prior one it is compared with.
function readRange(query) {
  const { from } = query;
  let { to } = query;
  const realDate = (s) => isYmd(s) && utcToYmd(ymdToUtc(s)) === s; // rejects 2026-13-45
  if (!realDate(from) || !realDate(to)) return { error: 'from and to must be real dates (YYYY-MM-DD)' };
  const yesterday = yesterdayPacific();
  if (to > yesterday) to = yesterday;
  if (from > to) return { error: `Choose dates up to ${yesterday}: eBay has no complete data for today yet` };
  const days = Math.round((ymdToUtc(to) - ymdToUtc(from)) / DAY_MS) + 1;
  if (days > MAX_RANGE_DAYS) return { error: `Date range can be at most ${MAX_RANGE_DAYS} days` };
  return { from, to };
}

function sendError(res, err) {
  const status = err.response?.status;
  const msg = ebayErrorMessage(err);
  console.error('[AdCampaigns] error:', err.response?.data ?? msg);
  const scopeHint = status === 403 || status === 401 || /scope|insufficient|access/i.test(msg)
    ? ' — the seller may need to reconnect eBay with the Marketing scope enabled.'
    : '';
  return res.status(status && status < 500 ? 400 : 500).json({ error: 'Failed to load ad campaigns', details: msg + scopeHint });
}

router.get('/ad-campaigns', requireAuth, requirePageAccess(PAGE_ID), async (req, res) => {
  const { sellerId, refresh } = req.query;
  if (!sellerId) return res.status(400).json({ error: 'Missing sellerId' });
  const range = readRange(req.query);
  if (range.error) return res.status(400).json({ error: range.error });

  try {
    if (!(await canSeeSeller(req.user, sellerId))) return res.status(403).json({ error: 'Seller not assigned to you' });
    const seller = await Seller.findById(sellerId).populate('user', 'username email');
    if (!seller) return res.status(404).json({ error: 'Seller not found' });
    const view = await buildCampaignsView(seller, range.from, range.to, refresh === 'true');
    return res.json({ success: true, ...view });
  } catch (err) {
    return sendError(res, err);
  }
});

// ─── All sellers overview ───────────────────────────────────────────────────
// Sellers this user may see: same rules as GET /sellers/all
async function visibleSellers(user) {
  if (user.role !== 'superadmin') {
    const assignments = await UserSellerAssignment.find({ user: user.userId }).select('seller').lean();
    if (assignments.length) {
      return Seller.find({ _id: { $in: assignments.map((a) => a.seller) } }).populate('user', 'username');
    }
  }
  return Seller.find().populate('user', 'username');
}

// Runs fn over items, `limit` at a time
async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

// Every seller's campaigns for a range, added up per marketplace and per
// campaign type, with the prior period for comparison. Built from stored
// data like the single-seller view (missing days are queued per seller).
// Sellers never loaded on the page (no stored campaign list) are listed as
// not loaded unless `loadAll`, which fetches their campaign lists from eBay.
export async function buildOverview(sellers, from, to, { loadAll = false, refresh = false } = {}) {
  const loaded = new Set(
    (await AdCampaignSnapshot.find({ seller: { $in: sellers.map((s) => s._id) } }).select('seller').lean())
      .map((s) => String(s.seller))
  );
  const results = await mapLimit(sellers, 5, async (seller) => {
    const base = { sellerId: String(seller._id), name: seller.user?.username || String(seller._id) };
    if (!loaded.has(base.sellerId) && !loadAll) {
      // Tried before and failed: say why instead of "not loaded"
      const failed = snapshotFailures.get(base.sellerId);
      return failed ? { ...base, status: 'error', error: failed.message } : { ...base, status: 'not_loaded' };
    }
    try {
      // Refresh here re-fetches recent days only. The campaign lists come from
      // storage (refreshed in the background once older than SNAPSHOT_TTL_MS):
      // a live list fetch per seller could take this request past the 300 s
      // proxy limit. The single-seller page's Refresh fetches the list live.
      const view = await buildCampaignsView(seller, from, to, refresh, { refreshList: false });
      return { ...base, status: 'ok', view };
    } catch (err) {
      return { ...base, status: 'error', error: sellerErrorMessage(err) };
    }
  });

  // marketplace + currency -> { rows, bySeller: Map(sellerId -> rows) }
  const groups = new Map();
  for (const r of results.filter((x) => x.status === 'ok')) {
    for (const row of r.view.campaigns) {
      const key = `${row.marketplaceId}|${row.currency}`;
      if (!groups.has(key)) groups.set(key, { marketplaceId: row.marketplaceId, currency: row.currency, rows: [], bySeller: new Map() });
      const g = groups.get(key);
      g.rows.push(row);
      if (!g.bySeller.has(r.sellerId)) g.bySeller.set(r.sellerId, { name: r.name, rows: [] });
      g.bySeller.get(r.sellerId).rows.push(row);
    }
  }
  const marketplaces = [...groups.values()]
    .map((g) => ({
      marketplaceId: g.marketplaceId,
      currency: g.currency,
      sellerCount: g.bySeller.size,
      ...totalsFor(g.rows),
      byType: typeTotalsFor(g.rows),
      sellers: [...g.bySeller]
        .map(([sellerId, s]) => ({ sellerId, name: s.name, ...totalsFor(s.rows), byType: typeTotalsFor(s.rows) }))
        .sort((a, b) => b.totals.sales - a.totals.sales || a.name.localeCompare(b.name)),
    }))
    .sort((a, b) => b.campaignCount - a.campaignCount);

  const ok = results.filter((r) => r.status === 'ok');
  return {
    overview: true,
    range: { from, to },
    priorRange: priorRange(from, to),
    marketplaces,
    sellers: results.map(({ view, ...r }) => ({
      ...r,
      campaignCount: view?.campaigns.length ?? null,
      pending: view?.sync.pending ?? 0,
    })),
    reportErrors: ok.flatMap((r) => r.view.reportErrors.map((e) => `${r.name}: ${e}`)),
    missingMetrics: [...new Set(ok.flatMap((r) => r.view.missingMetrics))],
    sync: {
      pending: ok.reduce((n, r) => n + r.view.sync.pending, 0),
      total: ok.reduce((n, r) => n + r.view.sync.total, 0),
    },
    dataFetchedAt: ok.map((r) => r.view.dataFetchedAt).filter(Boolean).sort().pop() || null,
    fetchedAt: new Date().toISOString(),
  };
}

/**
 * @swagger
 * /ebay/ad-campaigns/overview:
 *   get:
 *     tags: [Ad Campaigns]
 *     summary: All visible sellers' campaigns for a date range, totalled per marketplace and campaign type (from stored daily data)
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - { in: query, name: from, required: true, schema: { type: string, example: '2026-10-01' } }
 *       - { in: query, name: to, required: true, schema: { type: string, example: '2026-10-31' } }
 *       - { in: query, name: loadAll, schema: { type: string, enum: ['true'] }, description: Also fetch campaign lists of sellers never loaded }
 *       - { in: query, name: refresh, schema: { type: string, enum: ['true'] } }
 *     responses:
 *       200: { description: Per-marketplace totals with per-type and per-seller breakdowns; sync.pending > 0 while days are still being fetched }
 *       400: { description: Bad parameters }
 */
router.get('/ad-campaigns/overview', requireAuth, requirePageAccess(PAGE_ID), async (req, res) => {
  const range = readRange(req.query);
  if (range.error) return res.status(400).json({ error: range.error });
  try {
    const sellers = await visibleSellers(req.user);
    const view = await buildOverview(sellers, range.from, range.to, {
      loadAll: req.query.loadAll === 'true',
      refresh: req.query.refresh === 'true',
    });
    return res.json({ success: true, ...view });
  } catch (err) {
    return sendError(res, err);
  }
});

// ─── Listings inside one campaign ───────────────────────────────────────────
// General (cost-per-sale, on-site): the listings themselves, from getAds.
// Priority and Offsite: per-listing stats only (impressions, clicks, qty sold,
// sales, ad fees) from a CAMPAIGN_PERFORMANCE_REPORT broken down by
// listing_id, since the listing list is not wanted there (Offsite covers all
// eligible listings automatically).
const LISTING_REPORT_TYPE = 'CAMPAIGN_PERFORMANCE_REPORT';
const LISTING_STATS_TTL_MS = 10 * 60 * 1000;
const LISTING_SORTS = ['impressions', 'clicks', 'qtySold', 'sales', 'adFees', 'ctr'];
// key -> { at, rows, chosen, missing }; pagination and sorting reuse one report
const listingStatsCache = new Map();

// Title, photo, price, quantity and status. The Marketing API has none of
// these, so: our stored active listings first, then eBay's GetItem for the
// rest (kept in memory an hour per item).
const itemCache = new Map(); // itemId -> { at, d }
const ITEM_TTL_MS = 60 * 60 * 1000;

async function getItemLive(token, itemId) {
  const xml = `<?xml version="1.0" encoding="utf-8"?>
<GetItemRequest xmlns="urn:ebay:apis:eBLBaseComponents">
  <RequesterCredentials><eBayAuthToken>${escapeXml(token)}</eBayAuthToken></RequesterCredentials>
  <ItemID>${itemId}</ItemID>
  <OutputSelector>Item.ItemID</OutputSelector>
  <OutputSelector>Item.Title</OutputSelector>
  <OutputSelector>Item.Quantity</OutputSelector>
  <OutputSelector>Item.SellingStatus</OutputSelector>
  <OutputSelector>Item.PictureDetails</OutputSelector>
</GetItemRequest>`;
  const res = await ebay.post('https://api.ebay.com/ws/api.dll', xml, {
    headers: { 'X-EBAY-API-SITEID': '0', 'X-EBAY-API-COMPATIBILITY-LEVEL': '1423', 'X-EBAY-API-CALL-NAME': 'GetItem', 'Content-Type': 'text/xml' },
  });
  const body = (await parseStringPromise(res.data, { explicitArray: false }))?.GetItemResponse;
  if (body?.Ack === 'Failure') throw new Error([].concat(body.Errors)[0]?.LongMessage || 'GetItem failed');
  const item = body?.Item || {};
  const price = item.SellingStatus?.CurrentPrice;
  const qty = Number(item.Quantity);
  const sold = Number(item.SellingStatus?.QuantitySold || 0);
  return {
    title: item.Title || null,
    mainImageUrl: [].concat(item.PictureDetails?.PictureURL || [])[0] || item.PictureDetails?.GalleryURL || null,
    currentPrice: price ? Number(price._ ?? price) : null,
    currency: price?.$?.currencyID || null,
    listingStatus: item.SellingStatus?.ListingStatus || null,
    quantity: Number.isFinite(qty) ? Math.max(qty - sold, 0) : null,
  };
}

async function listingDetails(sellerId, token, ids) {
  const out = new Map();
  if (!ids.length) return out;
  const docs = await ActiveListing.find({ seller: sellerId, itemId: { $in: ids } })
    .select('itemId title mainImageUrl currentPrice currency listingStatus').lean();
  docs.forEach((d) => out.set(d.itemId, d));
  const live = [];
  for (const id of ids) {
    const hit = itemCache.get(id);
    if (hit && Date.now() - hit.at < ITEM_TTL_MS) out.set(id, { ...out.get(id), ...hit.d });
    else live.push(id);
  }
  // Always asked live (even for stored items): quantity is not stored
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(5, live.length) }, async () => {
    while (i < live.length) {
      const id = live[i++];
      try {
        const d = await getItemLive(token, id);
        itemCache.set(id, { at: Date.now(), d });
        out.set(id, { ...out.get(id), ...d });
      } catch (err) {
        console.warn(`[AdCampaigns] GetItem ${id} failed:`, err.message);
      }
    }
  }));
  if (itemCache.size > 5000) itemCache.clear();
  return out;
}
const withDetails = (row, d) => ({
  ...row,
  title: d?.title ?? null,
  imageUrl: d?.mainImageUrl ?? null,
  price: d?.currentPrice ?? null,
  priceCurrency: d?.currency ?? null,
  listingStatus: d?.listingStatus ?? null,
  quantity: d?.quantity ?? null,
});

async function fetchCampaignById(token, campaignId, marketplaceId) {
  const { data } = await ebay.get(`${MARKETING_BASE}/ad_campaign/${encodeURIComponent(campaignId)}`, {
    headers: { ...authHeaders(token), 'X-EBAY-C-MARKETPLACE-ID': marketplaceId },
  });
  return mapCampaign(data, marketplaceId);
}

async function createListingReportTask(token, campaign, range) {
  const channel = campaign.channel;
  const fundingModel = campaign.fundingModel;
  const chosen = Object.fromEntries(Object.entries(METRIC_CANDIDATES[fundingModel]).map(([m, l]) => [m, l[0]]));
  const options = Object.fromEntries(Object.entries(METRIC_CANDIDATES[fundingModel]).map(([m, l]) => [m, [...l]]));
  const missing = [];
  let dims = ['campaign_id', 'listing_id'];
  const body = () => ({
    reportType: LISTING_REPORT_TYPE,
    reportFormat: 'TSV_GZIP',
    marketplaceId: campaign.marketplaceId,
    fundingModels: [fundingModel],
    ...(channel === 'OFF_SITE' ? { channels: ['OFF_SITE'] } : {}),
    campaignIds: [campaign.campaignId],
    dateFrom: reportDayBound(range.from),
    dateTo: reportDayBound(utcToYmd(ymdToUtc(range.to) + DAY_MS)),
    dimensions: dims.map((dimensionKey) => ({ dimensionKey })),
    metricKeys: Object.values(chosen),
  });
  for (let attempt = 0; ; attempt++) {
    try {
      return { taskId: await postReportTask(token, body()), chosen, missing, dims };
    } catch (err) {
      if (attempt >= 12) throw err;
      // "Minimum required dimensionKeys are: ..." (no `day` here: figures are per listing)
      const m = /minimum required dimensionKeys are:\s*([a-z_,\s]+)/i.exec(ebayErrorMessage(err));
      if (m) {
        const required = [...new Set(['campaign_id', 'listing_id', ...m[1].split(',').map((k) => k.trim()).filter(Boolean)])];
        if (required.join() !== dims.join()) { dims = required; continue; }
      }
      const bad = rejectedMetricKey(err);
      const metric = bad && Object.keys(chosen).find((k) => chosen[k] === bad);
      if (!metric) throw err;
      options[metric] = options[metric].filter((k) => k !== bad);
      if (options[metric].length) chosen[metric] = options[metric][0];
      else { delete chosen[metric]; missing.push(metric); }
      if (!Object.keys(chosen).length) throw err;
    }
  }
}

// Per-listing rows for a campaign and range (cached; throws ReportPendingError
// if eBay is still generating the report, which a later call picks up again)
async function loadListingStats(sellerId, token, campaign, range) {
  const key = ['listing', sellerId, campaign.campaignId, range.from, range.to].join('|');
  const hit = listingStatsCache.get(key);
  if (hit && Date.now() - hit.at < LISTING_STATS_TTL_MS) return hit;

  let task = reportTasks.get(key);
  if (task && Date.now() - task.at > REPORT_TASK_MAX_AGE_MS) { deleteReportTask(token, task.taskId); reportTasks.delete(key); task = null; }
  if (!task) {
    task = { ...(await createListingReportTask(token, campaign, range)), sellerId, at: Date.now() };
    reportTasks.set(key, task);
  }
  let text;
  try {
    const href = await waitForReport(token, task.taskId, task.at);
    text = await downloadReport(token, href);
  } catch (err) {
    if (err instanceof ReportPendingError) throw err; // keep the task for the next try
    reportTasks.delete(key);
    if (!(err instanceof ReportTaskGoneError)) deleteReportTask(token, task.taskId);
    throw err;
  }
  reportTasks.delete(key);
  deleteReportTask(token, task.taskId);

  const { data, missingColumns } = parseListingReport(text, task.chosen);
  const rows = Object.entries(data).map(([listingId, m]) => ({
    listingId,
    ...m,
    ctr: m.impressions ? (m.clicks / m.impressions) * 100 : 0,
  }));
  const entry = { at: Date.now(), rows, missing: [...new Set([...task.missing, ...missingColumns])] };
  listingStatsCache.set(key, entry);
  if (listingStatsCache.size > 50) listingStatsCache.delete(listingStatsCache.keys().next().value);
  return entry;
}

/**
 * @swagger
 * /ebay/ad-campaigns/{campaignId}/listings:
 *   get:
 *     tags: [Ad Campaigns]
 *     summary: Listings of a General campaign (getAds), or per-listing stats for a Priority / Offsite campaign (report)
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - { in: path, name: campaignId, required: true, schema: { type: string } }
 *       - { in: query, name: sellerId, required: true, schema: { type: string } }
 *       - { in: query, name: marketplaceId, schema: { type: string, example: EBAY_US } }
 *       - { in: query, name: from, schema: { type: string }, description: Required for Priority / Offsite }
 *       - { in: query, name: to, schema: { type: string }, description: Required for Priority / Offsite }
 *       - { in: query, name: sortBy, schema: { type: string, enum: [impressions, clicks, qtySold, sales, adFees, ctr] } }
 *       - { in: query, name: limit, schema: { type: integer, default: 25, maximum: 100 } }
 *       - { in: query, name: offset, schema: { type: integer, default: 0 } }
 *     responses:
 *       200: { description: "mode 'listings' (General) or 'stats' (Priority / Offsite) with rows and total" }
 *       202: { description: eBay is still generating the report; call again in a minute }
 *       400: { description: Bad parameters }
 */
router.get('/ad-campaigns/:campaignId/listings', requireAuth, requirePageAccess(PAGE_ID), async (req, res) => {
  const { campaignId } = req.params;
  const { sellerId } = req.query;
  if (!sellerId) return res.status(400).json({ error: 'Missing sellerId' });
  if (!mongoose.isObjectIdOrHexString(sellerId)) return res.status(400).json({ error: 'Invalid sellerId' });
  const marketplaceId = String(req.query.marketplaceId || 'EBAY_US');
  // Capped at 100: each row can cost a live GetItem call from the app's daily pool
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 25, 1), 100);
  const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);

  try {
    if (!(await canSeeSeller(req.user, sellerId))) return res.status(403).json({ error: 'Seller not assigned to you' });
    const token = await tokenFor(sellerId);
    const campaign = await fetchCampaignById(token, campaignId, marketplaceId);

    if (campaign.typeKey === 'General') {
      const { data } = await ebay.get(`${MARKETING_BASE}/ad_campaign/${encodeURIComponent(campaignId)}/ad`, {
        headers: { ...authHeaders(token), 'X-EBAY-C-MARKETPLACE-ID': campaign.marketplaceId },
        params: { limit, offset },
      });
      const details = await listingDetails(sellerId, token, (data.ads ?? []).map((a) => String(a.listingId)));
      return res.json({
        success: true,
        mode: 'listings',
        campaign: { campaignId, name: campaign.name, typeKey: campaign.typeKey },
        total: data.total ?? (data.ads ?? []).length,
        limit,
        offset,
        listings: (data.ads ?? []).map((a) => withDetails({
          listingId: a.listingId,
          adId: a.adId,
          status: a.adStatus ?? null,
          bidPercentage: a.bidPercentage != null ? Number(a.bidPercentage) : null,
        }, details.get(String(a.listingId)))),
      });
    }

    // Priority / Offsite: per-listing stats for a date range
    const range = readRange(req.query);
    if (range.error) return res.status(400).json({ error: range.error });
    let stats;
    try {
      stats = await loadListingStats(sellerId, token, campaign, range);
    } catch (err) {
      if (err instanceof ReportPendingError) {
        return res.status(202).json({ success: true, pending: true, message: err.message });
      }
      throw err;
    }
    const sortBy = LISTING_SORTS.includes(req.query.sortBy) ? req.query.sortBy : 'clicks';
    const rows = [...stats.rows].sort((a, b) => b[sortBy] - a[sortBy] || b.impressions - a.impressions);
    const pageRows = rows.slice(offset, offset + limit);
    const details = await listingDetails(sellerId, token, pageRows.map((r) => String(r.listingId)));
    return res.json({
      success: true,
      mode: 'stats',
      campaign: { campaignId, name: campaign.name, typeKey: campaign.typeKey, currency: campaign.currency },
      range,
      sortBy,
      total: rows.length,
      limit,
      offset,
      missingMetrics: stats.missing,
      listings: pageRows.map((r) => withDetails(r, details.get(String(r.listingId)))),
    });
  } catch (err) {
    return sendError(res, err);
  }
});

export default router;
