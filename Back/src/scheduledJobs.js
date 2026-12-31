import cron from 'node-cron';
import Attendance from './models/Attendance.js';
import CronJobConfig from './models/CronJobConfig.js';
import { runScheduledUploads } from './lib/ebayFeedUpload.js';
import {
  scheduledSyncAllSellers,
  scheduledRunAutoCompatForDate,
  scheduledPollNewOrders,
  scheduledPollOrderFinances,
  scheduledSyncFinancesTransactions,
  scheduledSyncBuyerInbox,
  scheduledFetchCancellations,
  refreshPayoneerFeedCache,
  processPendingPolicyMessages,
  processPendingListingQtyUpdates,
  withEbayPollRun,
} from './routes/ebay.js';
import { refreshDiscountAlertsCache } from './routes/discounts.js';
import { syncAdCampaignsAllSellers } from './routes/adCampaigns.js';
import { syncEbayMessagesAllSellers } from './routes/ebayMessages.js';
import { scheduledSkuIndexSyncAllSellers } from './lib/skuIndexSync.js';
import { importTransactionsFromGmail } from './utils/gmailTransactionImporter.js';
import { runScheduledDirectListJobs } from './lib/directListJobRunner.js';
import { runAllDueSourcingRules, resetStuckSourcingRuns } from './lib/sourcingRuleRunQueue.js';
import { autoAssignRefundedOrders } from './lib/refundAutoAssign.js';

const scheduledTaskMap = new Map();

const gmailImportEnabled = String(process.env.GMAIL_IMPORT_ENABLED || '').toLowerCase() === 'true';

export const CRON_JOB_DEFINITIONS = [
  {
    jobKey: 'dailyTimerAutoStop',
    label: 'Daily timer auto-stop',
    description: 'Auto-stop active attendance timers and mark records completed.',
    cronExpr: '0 2 * * *',
    timezone: 'Asia/Kolkata',
    enabled: true,
  },
  {
    jobKey: 'csvAutoUpload',
    label: 'Auto-upload CSV',
    description: 'Run scheduled CSV uploads.',
    cronExpr: '* * * * *',
    timezone: '',
    enabled: true,
  },
  {
    jobKey: 'directListBulkJobs',
    label: 'Scheduled bulk Direct List',
    description: 'Process queued bulk Direct List jobs (batches of ASINs to eBay).',
    cronExpr: '* * * * *',
    timezone: '',
    enabled: true,
  },
  {
    jobKey: 'pollAllSellers',
    label: 'Poll all sellers (store listings)',
    description: 'Nightly Sync All Stores from eBay GetSellerList. Disabled — use Sync status → Sync All Stores or Sync listings per store.',
    cronExpr: '0 1 * * *',
    timezone: 'Asia/Kolkata',
    enabled: false,
  },
  {
    jobKey: 'pollNewOrders',
    label: 'Poll new orders',
    description: 'Fetch and import new eBay orders for all connected sellers. Does not call Sell Finances. Ad fee and TDS are handled by "Poll order ad fee & TDS".',
    cronExpr: '*/10 * * * *',
    timezone: 'Asia/Kolkata',
    enabled: false,
  },
  {
    jobKey: 'pollOrderFinances',
    label: 'Poll order ad fee & TDS',
    description: 'Call eBay Sell Finances for recent orders that still need ad fee and TDS. Independent of Poll new orders — set cron to every 1 hour (0 * * * *) or every 2 hours (0 */2 * * *). Caps 80 orders per run.',
    cronExpr: '0 */2 * * *',
    timezone: 'Asia/Kolkata',
    enabled: true,
  },
  {
    jobKey: 'fetchCancellations',
    label: 'Fetch cancellations',
    description: 'Sync eBay Post-Order cancellation/search (last 30 days) into Cancellation Search for all connected sellers. Throttled hourly to reduce Render egress.',
    cronExpr: '0 * * * *',
    timezone: 'Asia/Kolkata',
    enabled: true,
  },
  {
    jobKey: 'orderListingQtyUpdate',
    label: 'Set listing qty to 1 on new order',
    description: 'After a new order is imported, set each line item listing quantity to 1 via eBay Trading API (ReviseInventoryStatus). Respects Exclude Order Qty Skips. When disabled, no qty updates run (including after order polls).',
    cronExpr: '*/5 * * * *',
    timezone: 'Asia/Kolkata',
    enabled: false,
  },
  {
    jobKey: 'policyMessages',
    label: 'Order policy messages',
    description: 'Send buyer policy messages for eligible eBay orders (~20 min after order). When disabled, automatic sends after order polls are also skipped. Throttled to every 15m to reduce Render egress.',
    cronExpr: '*/15 * * * *',
    timezone: 'Asia/Kolkata',
    enabled: true,
  },
  {
    jobKey: 'autoCompatRunForDate',
    label: 'Auto-compat run-for-date',
    description: 'Run auto-compat for previous IST day.',
    cronExpr: '35 1 * * *',
    timezone: 'Asia/Kolkata',
    enabled: true,
  },
  {
    jobKey: 'gmailImport',
    label: 'Gmail transactions import',
    description: 'Import transactions from Gmail into database.',
    cronExpr: String(process.env.GMAIL_IMPORT_CRON || '*/5 * * * *').trim(),
    timezone: '',
    enabled: gmailImportEnabled,
  },
  {
    jobKey: 'payoneerFeedRefresh',
    label: 'Payoneer eBay payout cache',
    description: 'Fetch SUCCEEDED payouts from eBay and save to MongoDB for Payoneer sheet.',
    cronExpr: '30 2 * * *',
    timezone: 'Asia/Kolkata',
    enabled: true,
  },
  {
    jobKey: 'skuIndexSyncAllSellers',
    label: 'SKU index sync (all sellers)',
    description: 'Rebuild SellerSkuIndex for all eBay-connected sellers via GetSellerList.',
    cronExpr: '30 12 * * *',
    timezone: 'Asia/Kolkata',
    enabled: true,
  },
  {
    jobKey: 'discountAlertsCacheRefresh',
    label: 'Discount alerts cache refresh',
    description: 'Refresh the header bell\'s cache of active coupons/sale events (ending-soon alerts) from eBay every 12 hours. User activity never triggers eBay calls — only this job, server boot, or an explicit "Refresh now" click.',
    cronExpr: '0 */12 * * *',
    timezone: '',
    enabled: true,
  },
  {
    jobKey: 'asinSourcingAutomation',
    label: 'ASIN sourcing automation',
    description: 'Run every enabled Sourcing Rule: search Amazon, precheck-enrich, apply filters, and save a ready-to-review ASIN batch per template/account.',
    cronExpr: '*/30 * * * *',
    timezone: '',
    enabled: true,
  },
  {
    jobKey: 'buyerMessagesAutoSync',
    label: 'Buyer Messages auto-sync',
    description: 'Same as Check New on Buyer Messages: pull latest eBay conversations for all connected sellers into Mongo (Commerce summary + background Trading crawl). Replaces the old per-browser Auto-sync timer. When disabled, only Sync Today+ / Check New buttons fetch from eBay. Throttled to every 30m to reduce Render egress.',
    cronExpr: '*/30 * * * *',
    timezone: 'America/Los_Angeles',
    enabled: true,
  },
  {
    jobKey: 'ebaySystemMessagesSync',
    label: 'eBay Messages sync',
    description: 'Save new messages sent by eBay itself (holds, returns, cases, payouts) for all connected sellers, for the eBay Messages page. The first run brings in the last 90 days. Titles only; nothing is changed on eBay.',
    cronExpr: '3,13,23,33,43,53 * * * *',
    timezone: 'Asia/Kolkata',
    enabled: true,
  },
  {
    jobKey: 'refundAutoAssign',
    label: 'Refunds auto-assign (Return / INR)',
    description: 'Add refunded, non-cancelled orders sold on/after 2026-11-01 to the Refunds page: eBay Return record → Return, eBay INR case → INR, otherwise by Case Category (Return / INR). Also syncs every row\'s Refund Amt (from the Refunds column) and Status (Case Opened if any eBay case or return exists, else Case Not Opened). First re-fetches refund-related orders from eBay (Fulfillment getOrder, max 400/run) so refunds and payment status are current.',
    cronExpr: '*/30 * * * *',
    timezone: 'Asia/Kolkata',
    enabled: true,
  },
  {
    jobKey: 'adCampaignsSync',
    label: 'Ad Campaigns daily data sync',
    description: 'Store eBay daily Promoted Listings campaign figures in MongoDB so the Ad Campaigns page reads them instead of waiting on eBay reports. Runs after the eBay (US Pacific) day (US Pacific) has ended; only new days and recent days that may still change are fetched.',
    cronExpr: '0 14 * * *',
    timezone: 'Asia/Kolkata',
    enabled: true,
  },
  {
    jobKey: 'financesTransactionsSync',
    label: 'Finances transactions sync',
    description: 'Save the last 35 days of eBay Finances transactions and payouts for all connected stores, used by the Finances transactions page. Uses Sell Finances quota. Off by default.',
    cronExpr: '15 */6 * * *',
    timezone: 'America/Los_Angeles',
    enabled: false,
  },
];

function stopAllScheduledTasks() {
  for (const [, task] of scheduledTaskMap.entries()) {
    try {
      task.stop();
      task.destroy();
    } catch {
      // ignore
    }
  }
  scheduledTaskMap.clear();
}

export async function ensureCronConfigDefaults() {
  for (const def of CRON_JOB_DEFINITIONS) {
    await CronJobConfig.updateOne(
      { jobKey: def.jobKey },
      { $setOnInsert: def },
      { upsert: true }
    );
  }

  // Store listings sync is manual-only (Sync All / Sync listings). Keep cron off even if
  // an older DB row still has enabled: true from a previous default.
  await CronJobConfig.updateOne(
    { jobKey: 'pollAllSellers' },
    {
      $set: {
        enabled: false,
        label: 'Poll all sellers (store listings)',
        description:
          'Nightly Sync All Stores from eBay GetSellerList. Disabled — use Sync status → Sync All Stores or Sync listings per store.',
      },
    }
  );

  // Force bandwidth-throttled schedules onto existing CronJobConfig rows ($setOnInsert alone would leave old */5 and */15).
  await CronJobConfig.updateOne(
    { jobKey: 'pollNewOrders' },
    {
      $set: {
        label: 'Poll new orders',
        description:
          'Fetch and import new eBay orders for all connected sellers. Does not call Sell Finances. Ad fee and TDS are handled by "Poll order ad fee & TDS".',
      },
    }
  );

  const bandwidthThrottleSets = [
    {
      jobKey: 'buyerMessagesAutoSync',
      cronExpr: '*/30 * * * *',
      description:
        'Same as Check New on Buyer Messages: pull latest eBay conversations for all connected sellers into Mongo (Commerce summary + background Trading crawl). Replaces the old per-browser Auto-sync timer. When disabled, only Sync Today+ / Check New buttons fetch from eBay. Throttled to every 30m to reduce Render egress.',
    },
    {
      jobKey: 'fetchCancellations',
      cronExpr: '0 * * * *',
      description:
        'Sync eBay Post-Order cancellation/search (last 30 days) into Cancellation Search for all connected sellers. Throttled hourly to reduce Render egress.',
    },
    {
      jobKey: 'policyMessages',
      cronExpr: '*/15 * * * *',
      description:
        'Send buyer policy messages for eligible eBay orders (~20 min after order). When disabled, automatic sends after order polls are also skipped. Throttled to every 15m to reduce Render egress.',
    },
  ];
  for (const row of bandwidthThrottleSets) {
    await CronJobConfig.updateOne(
      { jobKey: row.jobKey },
      { $set: { cronExpr: row.cronExpr, description: row.description } }
    );
  }
}

async function runDailyTimerAutoStop() {
  console.log('[CRON] Running daily timer auto-stop...');
  const activeRecords = await Attendance.find({ status: 'active' });
  let stoppedCount = 0;
  for (const attendance of activeRecords) {
    if (attendance.sessions.length > 0) {
      const lastSession = attendance.sessions[attendance.sessions.length - 1];
      if (!lastSession.endTime) lastSession.endTime = new Date();
    }
    attendance.status = 'completed';
    attendance.calculateTotalWorkTime();
    await attendance.save();
    stoppedCount += 1;
  }
  console.log(`[CRON] Auto-stopped ${stoppedCount} active timer(s)`);
}

async function runCsvAutoUpload() {
  await runScheduledUploads();
}

async function runDirectListBulkJobs() {
  await runScheduledDirectListJobs();
}

async function runPollAllSellers() {
  console.log('[CRON] Scheduled Poll All Sellers starting...');
  await scheduledSyncAllSellers();
}

async function runPollNewOrders() {
  console.log('[CRON] Scheduled Poll New Orders starting...');
  await withEbayPollRun('poll-new-orders', 'cron', null, () => scheduledPollNewOrders({ fetchFinances: false }));
}

async function runPollOrderFinances() {
  console.log('[CRON] Scheduled Poll Order Ad Fee & TDS starting...');
  const result = await scheduledPollOrderFinances();
  if (result?.skipped) {
    console.log('[CRON] Poll Order Finances skipped (already running)');
    return;
  }
  console.log(
    `[CRON] Poll Order Finances done: updated=${result?.totalUpdated || 0}, failed=${result?.totalFailed || 0}, lookups=${result?.totalChecked || 0}`
  );
}

async function runFetchCancellations() {
  console.log('[CRON] Scheduled Fetch Cancellations starting...');
  const result = await scheduledFetchCancellations();
  console.log(
    `[CRON] Fetch Cancellations done: new=${result?.totalNewCancellations || 0}, updated=${result?.totalUpdatedCancellations || 0}, sellers=${(result?.results || []).length}${result?.errors?.length ? `, errors=${result.errors.length}` : ''}`
  );
}

async function runOrderListingQtyUpdate() {
  console.log('[CRON] Listing qty update starting…');
  const result = await processPendingListingQtyUpdates(50);
  console.log(`[CRON] Listing qty update: processed=${result.processed}, updated=${result.updated}, failed=${result.failed}`);
}

async function runPolicyMessages() {
  console.log('[CRON] Policy messages starting...');
  const result = await processPendingPolicyMessages(50);
  console.log(`[CRON] Policy messages: processed=${result.processed}, sent=${result.sent}, failed=${result.failed}, held=${result.held || 0}`);
}

async function runAutoCompatForDate() {
  const now = new Date();
  const istNow = new Date(now.getTime() + (330 * 60 * 1000));
  const yesterdayIST = new Date(istNow.getTime() - (24 * 60 * 60 * 1000));
  const targetDate = yesterdayIST.toISOString().slice(0, 10);
  console.log(`[CRON] Scheduled Auto-Compat for ${targetDate} starting...`);
  await scheduledRunAutoCompatForDate(targetDate);
}

async function runGmailImport() {
  const report = await importTransactionsFromGmail({
    limit: Math.max(1, Math.min(100, Number(process.env.GMAIL_IMPORT_LIMIT || 25))),
  });
  console.log(`[CRON] Gmail import scanned=${report.scanned} imported=${report.imported} skipped=${report.skipped}`);
}

async function runPayoneerFeedRefresh() {
  console.log('[CRON] Payoneer eBay payout cache refresh starting…');
  const result = await refreshPayoneerFeedCache();
  console.log(`[CRON] Payoneer feed cache saved ${result?.total ?? 0} row(s)`);
}

async function runSkuIndexSyncAllSellers() {
  console.log('[CRON] SKU index sync (all sellers) starting…');
  const results = await scheduledSkuIndexSyncAllSellers();
  console.log(`[CRON] SKU index sync finished ${Array.isArray(results) ? results.length : 0} seller(s)`);
}

async function runEbaySystemMessagesSync() {
  const run = await syncEbayMessagesAllSellers();
  console.log(run
    ? `[CRON] eBay Messages sync: ${run.added} new message(s), ${run.completed} seller(s), ${run.failures.length} failed`
    : '[CRON] eBay Messages sync skipped (already running)');
}

async function runAdCampaignsSync() {
  const { sellers, days } = await syncAdCampaignsAllSellers();
  console.log(`[CRON] Ad Campaigns sync: ${days} campaign-group day(s) fetched for ${sellers} seller(s)`);
}

async function runDiscountAlertsCacheRefresh() {
  console.log('[CRON] Refreshing discount alerts cache...');
  await refreshDiscountAlertsCache();
}

async function runAsinSourcingAutomation() {
  console.log('[CRON] ASIN sourcing automation: enqueuing due rules...');
  const results = await runAllDueSourcingRules();
  const ok = results.filter((r) => r.ok).length;
  const failed = results.length - ok;
  // Enqueued, not necessarily finished — lib/sourcingRuleRunQueue.js runs
  // up to SOURCING_MAX_CONCURRENT_RUNS at a time and drains the rest itself.
  console.log(`[CRON] ASIN sourcing automation: rules=${results.length}, enqueued=${ok}, failed=${failed}`);
}

async function runBuyerMessagesAutoSync() {
  console.log('[CRON] Buyer Messages auto-sync starting…');
  const result = await scheduledSyncBuyerInbox({ mode: 'full', waitForTrading: false });
  if (result?.skipped) {
    console.log('[CRON] Buyer Messages auto-sync skipped (already running)');
    return;
  }
  const commerce = (result?.syncResults || []).reduce(
    (sum, r) => sum + (r.commerceConversations || 0),
    0
  );
  console.log(
    `[CRON] Buyer Messages auto-sync done: new=${result?.totalNewMessages || 0}, commerceThreads=${commerce}, sellers=${(result?.syncResults || []).length}`
  );
}

async function runRefundAutoAssign() {
  const result = await autoAssignRefundedOrders();
  if (result?.skipped) {
    console.log('[CRON] Refunds auto-assign skipped (already running)');
    return;
  }
  console.log(
    `[CRON] Refunds auto-assign: ebayRefreshed=${result.ebayRefreshed}, ebayFailed=${result.ebayFailed}, checked=${result.checked}, created=${result.created} (return=${result.return}, inr=${result.inr}), unmatched=${result.unmatched}, alreadyListed=${result.alreadyListed}, amountsFilled=${result.amountsFilled}`
  );
}

const CRON_JOB_HANDLERS = {
  financesTransactionsSync: scheduledSyncFinancesTransactions,
  refundAutoAssign: runRefundAutoAssign,
  adCampaignsSync: runAdCampaignsSync,
  ebaySystemMessagesSync: runEbaySystemMessagesSync,
  dailyTimerAutoStop: runDailyTimerAutoStop,
  csvAutoUpload: runCsvAutoUpload,
  directListBulkJobs: runDirectListBulkJobs,
  pollAllSellers: runPollAllSellers,
  pollNewOrders: runPollNewOrders,
  pollOrderFinances: runPollOrderFinances,
  fetchCancellations: runFetchCancellations,
  orderListingQtyUpdate: runOrderListingQtyUpdate,
  policyMessages: runPolicyMessages,
  autoCompatRunForDate: runAutoCompatForDate,
  gmailImport: runGmailImport,
  payoneerFeedRefresh: runPayoneerFeedRefresh,
  skuIndexSyncAllSellers: runSkuIndexSyncAllSellers,
  discountAlertsCacheRefresh: runDiscountAlertsCacheRefresh,
  buyerMessagesAutoSync: runBuyerMessagesAutoSync,
  asinSourcingAutomation: runAsinSourcingAutomation,
};

function scheduleJob(config) {
  const { jobKey, cronExpr, timezone, enabled } = config;
  if (!enabled) {
    console.log(`[CRON] Skipped disabled job: ${jobKey}`);
    return;
  }
  if (!cron.validate(cronExpr)) {
    console.error(`[CRON] Invalid expression for ${jobKey}: ${cronExpr}`);
    return;
  }
  const handler = CRON_JOB_HANDLERS[jobKey];
  if (!handler) return;
  const options = timezone ? { timezone } : undefined;
  const task = cron.schedule(cronExpr, async () => {
    try {
      await handler();
    } catch (err) {
      console.error(`[CRON] Error in ${jobKey}:`, err.message || err);
    }
  }, options);
  scheduledTaskMap.set(jobKey, task);
  console.log(`[CRON] Scheduled job initialized: ${jobKey} (${cronExpr}${timezone ? `, ${timezone}` : ''})`);
}

export async function reloadScheduledJobs() {
  stopAllScheduledTasks();
  const configs = await CronJobConfig.find().lean();
  for (const config of configs) {
    scheduleJob(config);
  }
}

export async function initializeScheduledJobs() {
  await ensureCronConfigDefaults();
  await reloadScheduledJobs();

  // Warm the discount alerts cache once at startup so the first user to open
  // the header bell doesn't wait on a cold cache (the 12-hour cron job above
  // keeps it fresh afterwards).
  refreshDiscountAlertsCache().catch((error) =>
    console.error('[CRON] Initial discount alerts cache warm failed:', error.message)
  );

  // Any SourcingRuleRun left 'processing' from before a crash/restart can
  // never finish on its own (the in-memory concurrency counter reset to 0)
  // — fail it instead of leaving it stuck forever.
  resetStuckSourcingRuns().catch((error) =>
    console.error('[CRON] Failed to reset stuck sourcing runs:', error.message)
  );
}
