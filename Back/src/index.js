import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import morgan from 'morgan';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import mongoSanitize from 'express-mongo-sanitize';
import { setServers } from 'dns';
// Set DNS to use Google's DNS servers to resolve MongoDB Atlas
setServers(['8.8.8.8', '8.8.4.4']);

// Load environment variables FIRST before any other imports
dotenv.config();
// Load Back/.env regardless of current working directory (e.g. repo root vs Back/)
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const serverRoot = path.join(__dirname, '..');
// override: true — Windows user env had an old SCRAPER_API_KEY that blocked Back/.env
dotenv.config({ path: path.join(serverRoot, '.env'), override: true });

const scraperProvider = String(process.env.SCRAPER_PROVIDER || 'scraperapi').trim().toLowerCase();
const scraperKeyRaw = String(process.env.SCRAPER_API_KEY || '').trim();
const scraperKeyLen = scraperKeyRaw.length;
const scraperKeyHint = scraperKeyLen >= 8
  ? `${scraperKeyRaw.slice(0, 4)}…${scraperKeyRaw.slice(-4)}`
  : '(missing or too short)';
const gmailUser = String(process.env.GMAIL_IMAP_USER || '').trim();
const gmailPassLen = String(process.env.GMAIL_IMAP_APP_PASSWORD || '').trim().length;
console.log(
  `[env] Loaded ${path.join(serverRoot, '.env')} | scraper=${scraperProvider} keyLen=${scraperKeyLen} key=${scraperKeyHint} | gmail=${gmailUser && gmailPassLen ? 'configured' : 'missing'}`
);

import { connectToDatabase } from './lib/db.js';
import User from './models/User.js';
import authRoutes from './routes/auth.js';
import userRoutes from './routes/users.js';
import platformRoutes from './routes/platforms.js';
import storeRoutes from './routes/stores.js';
import taskRoutes from './routes/tasks.js';
import rangeRoutes from './routes/ranges.js';
import categoryRoutes from './routes/categories.js';
import subcategoryRoutes from './routes/subcategories.js';

import assignmentsRouter from './routes/assignments.js';
import compatibilityRoutes from './routes/compatibility.js';
import listingCompletionsRoutes from './routes/listingCompletions.js';

import ebayRoutes, { resumeRunningAutoCompatibilityBatches } from './routes/ebay.js';
import precheckBlockedBrandsRoutes from './routes/precheckBlockedBrands.js';
import { seedPrecheckBlockedBrands } from './utils/precheckBlockedBrands.js';
import skuIndexRoutes from './routes/skuIndex.js';
import { initializeSkuIndexSyncState } from './lib/skuIndexSync.js';
import bestOffersRoutes from './routes/bestOffers.js';
import discountsRoutes from './routes/discounts.js';
import sellersRoutes from './routes/sellers.js';
import employeeProfilesRoutes from './routes/employeeProfiles.js';
import storeWiseTasksRoutes from './routes/storeWiseTasks.js';
import listerInfoRoutes from './routes/listerInfo.js';

import amazonAccountRoutes from './routes/amazonAccounts.js';
import rangeAnalysisRoutes from './routes/rangeAnalysis.js';
import ideasRoutes from './routes/ideas.js';
import ordersRoutes from './routes/orders.js';
import uploadRoutes from './routes/upload.js';
import creditCardRoutes from './routes/creditCards.js';
import creditCardNameRoutes from './routes/creditCardNames.js';
import cardFundRequestsRoutes from './routes/cardFundRequests.js';
import cardBalanceRecordsRoutes from './routes/cardBalanceRecords.js';
import exchangeRateRoutes from './routes/exchangeRate.js';
import orderQtyExcludeLegacyRoutes from './routes/orderQtyExcludeLegacy.js';
import cronJobsRoutes from './routes/cronJobs.js';
import infraUsageRoutes from './routes/infraUsage.js';
import sourcingRulesRoutes from './routes/sourcingRules.js';
import scraperTestRoutes from './routes/scraperTest.js';
import imageOverlaySettingsRoutes from './routes/imageOverlaySettings.js';
import gmailTestRoutes from './routes/gmailTest.js';
import ebayStoreSettingsRoutes from './routes/ebayStoreSettings.js';
import descriptionTemplateGalleryRoutes from './routes/descriptionTemplateGallery.js';
import resolutionOptionsRoutes from './routes/resolutionOptions.js';
import issueReasonOptionsRoutes from './routes/issueReasonOptions.js';
import returnIssueOptionsRoutes from './routes/returnIssueOptions.js';
import refundsRoutes from './routes/refunds.js';
import exchangeRatesRoutes from './routes/exchangeRates.js';
import internalMessagesRoutes from './routes/internalMessages.js';
import payoneerRoutes from './routes/payoneer.js';
import paymentAccountRoutes from './routes/paymentAccounts.js';
import priceChangeLogsRoutes from './routes/priceChangeLogs.js';
import storeChangesRoutes from './routes/storeChanges.js';
import transactionRoutes from './routes/transactions.js';
import bankAccountRoutes from './routes/bankAccounts.js';
import columnPresetRoutes from './routes/columnPresets.js';
import amazonLookupRoutes from './routes/amazonLookup.js';
import amazonSearchRoutes from './routes/amazonSearch.js';
import productUmbrellaRoutes from './routes/productUmbrellas.js';
import customColumnsRoutes from './routes/customColumns.js';
import amazonPiSourceColumnsRoutes from './routes/amazonPiSourceColumns.js';
import listingTemplateRoutes from './routes/listingTemplates.js';
import templateListingsRoutes from './routes/templateListings.js';
import asinPrecheckRoutes from './routes/asinPrecheck.js';
import skuSellerProfitRoutes from './routes/skuSellerProfit.js';
import amazonStockChecksRoutes, { resumeRunningAmazonStockCheckRuns } from './routes/amazonStockChecks.js';
import featurePermissionsRoutes from './routes/featurePermissions.js';
import endListingLogsRoutes from './routes/endListingLogs.js';
import manualEndListingsRoutes from './routes/manualEndListings.js';
import dailyListingComparisonRoutes from './routes/dailyListingComparison.js';
import activeListingTiersRoutes from './routes/activeListingTiers.js';
import expiringListingsRoutes from './routes/expiringListings.js';
import adCampaignsRoutes from './routes/adCampaigns.js';
import ebayMessagesRoutes from './routes/ebayMessages.js';
import templateOverridesRoutes from './routes/templateOverrides.js';
import sellerPricingConfigRoutes from './routes/sellerPricingConfig.js';
import accountHealthRoutes from './routes/accountHealth.js';
import chatTemplatesRoutes from './routes/chatTemplates.js';
import remarkTemplatesRoutes from './routes/remarkTemplates.js';
import extraExpensesRoutes from './routes/extraExpenses.js';
import softwareExpensesRoutes from './routes/softwareExpenses.js';
import cashCreditRoutes from './routes/cashCredit.js';
import dailyCardExpensesRoutes from './routes/dailyCardExpenses.js';
import revenueRoutes from './routes/revenue.js';
import leavesRoutes from './routes/leaves.js';
import asinDirectoryRoutes from './routes/asinDirectory.js';
import asinListCategoriesRoutes from './routes/asinListCategories.js';
import asinListRangesRoutes from './routes/asinListRanges.js';
import asinListProductsRoutes from './routes/asinListProducts.js';
import csvStorageRoutes from './routes/csvStorage.js';
import sellerUploadLimitsRoutes from './routes/sellerUploadLimits.js';
import attendanceRoutes from './routes/attendance.js';
import meetingsRoutes from './routes/meetings.js';
import userSellersRoutes from './routes/userSellers.js';
import salaryRoutes from './routes/salary.js';
import aiRoutes from './routes/ai.js';
import affiliateOrdersRoutes from './routes/affiliateOrders.js';
import storeSubscriptionRoutes from './routes/storeSubscriptions.js';
import listingStatsRoutes from './routes/listingStats.js';
import itemCategoryMapRoutes from './routes/itemCategoryMap.js';
import microOrdersRoutes from './routes/microOrders.js';
import etsyOrderFulfilmentRoutes from './routes/etsyOrderFulfilment.js';
import etsyProfitSheetRoutes from './routes/etsyProfitSheet.js';
import etsyReturnLabelsRoutes from './routes/etsyReturnLabels.js';
import etsyTrackingRoutes from './routes/etsyTracking.js';
import etsyProductsRoutes from './routes/etsyProducts.js';
import etsyProductSheetRoutes from './routes/etsyProductSheet.js';
import etsyStoresRoutes from './routes/etsyStores.js';
import etsyDailyOrdersRoutes from './routes/etsyDailyOrders.js';
import ebayBuyRoutes from './routes/ebayBuy.js';
import invoiceRoutes from './routes/invoices.js';
import userCategoryTargetsRoutes from './routes/userCategoryTargets.js';
import { initializeScheduledJobs } from './scheduledJobs.js';
import swaggerUi from 'swagger-ui-express';
import { swaggerSpec } from './swagger.js';
import imageCache from './lib/imageCache.js';
import http from 'http';
import { initSocket } from './lib/socket.js';

const app = express();

app.use(helmet({
  contentSecurityPolicy: {
    useDefaults: true,
    directives: {
      // Allow item images from eBay/Amazon/etc. (and any https host) — the default
      // 'self' data: img-src blocks all external product/order images in the UI.
      imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
    },
  },
}));
app.use(compression({
  filter: (req, res) => {
    // Gzip buffers the whole response, which blocks EventSource item-by-item updates
    // and leaves Review Generated Listings stuck on "loading".
    const accept = String(req.headers.accept || '');
    const contentType = String(res.getHeader('Content-Type') || '');
    if (accept.includes('text/event-stream') || contentType.includes('text/event-stream')) {
      return false;
    }
    return compression.filter(req, res);
  },
}));
// CORS: allowed origins are driven by CLIENT_ORIGIN env var (comma-separated) + localhost defaults
const ALLOWED_ORIGINS = [
  'http://localhost:5173',
  'http://localhost:3000',
  'http://127.0.0.1:5173',
  'http://127.0.0.1:3000',
  ...((process.env.CLIENT_ORIGIN || '')
    .split(',')
    .map(o => o.trim())
    .filter(Boolean)),
];
app.use(cors({
  origin: (origin, callback) => {
    // Allow requests with no origin (mobile apps, curl, server-to-server)
    if (!origin || ALLOWED_ORIGINS.includes(origin)) return callback(null, true);
    return callback(new Error(`CORS: origin '${origin}' not allowed`));
  },
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  exposedHeaders: ['Content-Disposition']
}));
app.use(express.json({ limit: '10mb' })); // Increased limit for bulk operations
app.use(mongoSanitize()); // Sanitize user input to prevent NoSQL injection (strips $ and . from req.body/query/params)
app.use(morgan('dev'));

// Serve static uploads — browser-cacheable for 1 day (ETag enables conditional revalidation)
app.use('/uploads', express.static(path.join(process.cwd(), 'public/uploads'), {
  maxAge: '1d',
  etag: true,
  lastModified: true,
}));

// Disable caching globally for all API routes
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.set('Pragma', 'no-cache');
  res.set('Expires', '0');
  next();
});

app.get('/health', (req, res) => {
  res.json({ ok: true });
});

// API Documentation
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec, {
  customSiteTitle: 'Grow – Buyer Chat API Docs',
  swaggerOptions: { persistAuthorization: true }
}));
app.get('/api-docs.json', (req, res) => res.json(swaggerSpec));;



app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/platforms', platformRoutes);
app.use('/api/stores', storeRoutes);
app.use('/api/tasks', taskRoutes);
app.use('/api/ranges', rangeRoutes);
app.use('/api/categories', categoryRoutes);
app.use('/api/subcategories', subcategoryRoutes);
app.use('/api/assignments', assignmentsRouter);
app.use('/api/compatibility', compatibilityRoutes);
app.use('/api/listing-completions', listingCompletionsRoutes);

app.use('/api/ebay', ebayRoutes);
app.use('/api/ebay', skuIndexRoutes);
app.use('/api/ebay', bestOffersRoutes);
app.use('/api/ebay', discountsRoutes);
app.use('/api/ebay', manualEndListingsRoutes);
app.use('/api/ebay', dailyListingComparisonRoutes);
app.use('/api/ebay', activeListingTiersRoutes);
app.use('/api/ebay', expiringListingsRoutes);
app.use('/api/ebay', adCampaignsRoutes);
app.use('/api/ebay-messages', ebayMessagesRoutes);
app.use('/api/sellers', sellersRoutes);
app.use('/api/employee-profiles', employeeProfilesRoutes);
app.use('/api/store-wise-tasks', storeWiseTasksRoutes);
app.use('/api/lister-info', listerInfoRoutes);
app.use('/api/amazon-accounts', amazonAccountRoutes);
app.use('/api/range-analysis', rangeAnalysisRoutes);
app.use('/api/ideas', ideasRoutes);
app.use('/api/orders', ordersRoutes);
app.use('/api/upload', uploadRoutes);
app.use('/api/credit-cards', creditCardRoutes);
app.use('/api/credit-card-names', creditCardNameRoutes);
app.use('/api/card-fund-requests', cardFundRequestsRoutes);
app.use('/api/card-balance-records', cardBalanceRecordsRoutes);
app.use('/api/exchange-rate', exchangeRateRoutes);
app.use('/api/order-qty-exclude-legacy', orderQtyExcludeLegacyRoutes);
app.use('/api/cron-jobs', cronJobsRoutes);
app.use('/api/infra', infraUsageRoutes);
app.use('/api/sourcing-rules', sourcingRulesRoutes);
// Intentionally not named *scraper* — some browser extensions block those URLs as false positives.
app.use('/api/amazon-debug-scrape', scraperTestRoutes);
app.use('/api/debug-scrape', scraperTestRoutes);
app.use('/api/image-overlay-settings', imageOverlaySettingsRoutes);
app.use('/api/gmail-test', gmailTestRoutes);
app.use('/api/description-template-gallery', descriptionTemplateGalleryRoutes);
app.use('/api/ebay-store-settings', ebayStoreSettingsRoutes);
app.use('/api/resolution-options', resolutionOptionsRoutes);
app.use('/api/issue-reason-options', issueReasonOptionsRoutes);
app.use('/api/return-issue-options', returnIssueOptionsRoutes);
app.use('/api/refunds', refundsRoutes);
app.use('/api/exchange-rates', exchangeRatesRoutes);
app.use('/api/internal-messages', internalMessagesRoutes);
app.use('/api/payoneer', payoneerRoutes);
app.use('/api/payment-accounts', paymentAccountRoutes);
app.use('/api/price-change-logs', priceChangeLogsRoutes);
app.use('/api/store-changes', storeChangesRoutes);
app.use('/api/transactions', transactionRoutes);
app.use('/api/bank-accounts', bankAccountRoutes);
app.use('/api/column-presets', columnPresetRoutes);
app.use('/api/amazon-lookup', amazonLookupRoutes);
app.use('/api/amazon-search', amazonSearchRoutes);
// Alias without "amazon" in the path — some browser extensions block /amazon-* URLs.
app.use('/api/product-search', amazonSearchRoutes);
app.use('/api/product-umbrellas', productUmbrellaRoutes);
app.use('/api/custom-columns', customColumnsRoutes);
app.use('/api/amazon-pi-source-columns', amazonPiSourceColumnsRoutes);
// Alias without "amazon" in the path — some browser extensions block /amazon-* URLs.
app.use('/api/pi-source-columns', amazonPiSourceColumnsRoutes);
app.use('/api/listing-templates', listingTemplateRoutes);
app.use('/api/template-listings', asinPrecheckRoutes);
app.use('/api/template-listings', skuSellerProfitRoutes);
app.use('/api/template-listings', templateListingsRoutes);
// Top-level alias: GET /api/precheck-usage-summary
app.use('/api', asinPrecheckRoutes);
app.use('/api/precheck-blocked-brands', precheckBlockedBrandsRoutes);
app.use('/api/amazon-stock-checks', amazonStockChecksRoutes);
app.use('/api/feature-permissions', featurePermissionsRoutes);
app.use('/api/end-listing-logs', endListingLogsRoutes);
app.use('/api/template-overrides', templateOverridesRoutes);
app.use('/api/seller-pricing-config', sellerPricingConfigRoutes);
app.use('/api/account-health', accountHealthRoutes);
app.use('/api/chat-templates', chatTemplatesRoutes);
app.use('/api/remark-templates', remarkTemplatesRoutes);
app.use('/api/extra-expenses', extraExpensesRoutes);
app.use('/api/software-expenses', softwareExpensesRoutes);
app.use('/api/cash-credit', cashCreditRoutes);
app.use('/api/daily-card-expenses', dailyCardExpensesRoutes);
app.use('/api/revenue', revenueRoutes);
app.use('/api/leaves', leavesRoutes);
app.use('/api/asin-directory', asinDirectoryRoutes);
app.use('/api/asin-list-categories', asinListCategoriesRoutes);
app.use('/api/asin-list-ranges', asinListRangesRoutes);
app.use('/api/asin-list-products', asinListProductsRoutes);
app.use('/api/csv-storage', csvStorageRoutes);
app.use('/api/seller-upload-limits', sellerUploadLimitsRoutes);
// Nomenclature note:
// `/api/attendance` is a legacy endpoint name kept for compatibility;
// it serves working-hours tracking behavior (timer sessions), not traditional attendance management.
app.use('/api/attendance', attendanceRoutes);
app.use('/api/meetings', meetingsRoutes);
app.use('/api/user-sellers', userSellersRoutes);
app.use('/api/salary', salaryRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/affiliate-orders', affiliateOrdersRoutes);
app.use('/api/store-subscriptions', storeSubscriptionRoutes);
app.use('/api/affiliate-balance', storeSubscriptionRoutes);
app.use('/api/listing-stats', listingStatsRoutes);
app.use('/api/item-category-map', itemCategoryMapRoutes);
app.use('/api/micro-orders', microOrdersRoutes);
app.use('/api/etsy/order-fulfilment', etsyOrderFulfilmentRoutes);
app.use('/api/etsy/profit-sheet', etsyProfitSheetRoutes);
app.use('/api/etsy/return-labels', etsyReturnLabelsRoutes);
app.use('/api/etsy/tracking', etsyTrackingRoutes);
app.use('/api/etsy/products', etsyProductsRoutes);
app.use('/api/etsy/product-sheet', etsyProductSheetRoutes);
app.use('/api/etsy/stores', etsyStoresRoutes);
app.use('/api/etsy', etsyDailyOrdersRoutes);
app.use('/api/ebay-buy', ebayBuyRoutes);
app.use('/api/invoices', invoiceRoutes);
app.use('/api/user-category-targets', userCategoryTargetsRoutes);

// Optional: same-origin production — serve Vite build (see Dockerfile / deployment-plan.md)
if (process.env.SERVE_FRONTEND === 'true') {
  const frontDist = path.resolve(process.cwd(), (process.env.FRONTEND_DIST_PATH || 'public/app').trim());
  if (fs.existsSync(path.join(frontDist, 'index.html'))) {
    console.log(`[static] Serving SPA from ${frontDist}`);
    app.use(express.static(frontDist, { index: false }));
    app.get('*', (req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return next();
      if (req.path.startsWith('/api')) return next();
      if (req.path.startsWith('/uploads')) return next();
      if (req.path === '/health' || req.path.startsWith('/api-docs')) return next();
      res.sendFile(path.join(frontDist, 'index.html'), (err) => (err ? next(err) : undefined));
    });
  } else {
    console.warn(`[static] SERVE_FRONTEND=true but no index.html at ${frontDist} — skipping SPA mount`);
  }
}

// ── Global error handler ─────────────────────────────────────────────────────
// Must be registered AFTER all routes. Catches any error passed via next(err)
// or thrown inside an asyncHandler-wrapped route.
app.use((err, req, res, _next) => {
  // CORS errors surfaced from the cors() middleware
  if (err.message?.startsWith('CORS:')) {
    return res.status(403).json({ error: err.message });
  }
  const status = err.status || err.statusCode || 500;
  const message = err.message || 'Internal server error';
  if (status >= 500) {
    console.error(`[${req.method}] ${req.path}`, err);
  }
  return res.status(status).json({ error: message });
});

const port = process.env.PORT || 5000;

connectToDatabase()
  .then(async () => {
    // Ensure email index is sparse unique to allow multiple nulls
    try {
      // Drop existing non-sparse unique index if present
      await User.collection.dropIndex('email_1');
    } catch (e) {
      // Ignore if index does not exist
    }
    try {
      await User.collection.createIndex({ email: 1 }, { unique: true, sparse: true });
    } catch (e) {
      console.error('Failed to create sparse unique index on email:', e?.message || e);
    }

    // Initialize scheduled jobs (e.g., daily timer auto-stop)
    initializeScheduledJobs().catch((e) => {
      console.error('Failed to initialize scheduled jobs:', e?.message || e);
    });

    // Import the former hard-coded ASIN precheck excluded-brands list the
    // first time this boots against an empty collection.
    seedPrecheckBlockedBrands().catch((e) => {
      console.error('Failed to seed precheck blocked brands:', e?.message || e);
    });

    // Start image cache auto-cleanup (removes expired entries every 10 minutes)
    imageCache.startAutoCleanup();

    const server = http.createServer(app);
    initSocket(server, ALLOWED_ORIGINS);

    server.listen(port, () => {
      console.log(`API listening on :${port} (Socket.IO attached)`);

      // Resume any auto-compat batches that were left 'running' due to a previous server crash/restart
      resumeRunningAutoCompatibilityBatches()
        .then((resumedBatchCount) => {
          if (resumedBatchCount > 0) {
            console.log(`[AutoCompat] Resumed ${resumedBatchCount} running batch(es) after server restart`);
          }
        })
        .catch((e) => {
          console.error('[AutoCompat] Failed to resume running batches:', e.message);
        });

      initializeSkuIndexSyncState().catch((e) => {
        console.error('[SKU Index Sync] Failed to initialize startup state:', e.message);
      });

      resumeRunningAmazonStockCheckRuns()
        .then((resumed) => {
          if (resumed > 0) {
            console.log(`[Amazon Stock Check] Resumed ${resumed} run(s) after server restart`);
          }
        })
        .catch((e) => {
          console.error('[Amazon Stock Check] Failed to resume runs:', e.message);
        });
    });
  })
  .catch((err) => {
    console.error('Failed to start server', err);
    process.exit(1);
  });
