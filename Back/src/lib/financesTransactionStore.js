/** Database side of the Finances transactions page: save, query, total and sync coverage. */
import FinancesTransaction from '../models/FinancesTransaction.js';
import FinancesTransactionSync from '../models/FinancesTransactionSync.js';

const DAY_MS = 24 * 60 * 60 * 1000;

const SORT_FIELDS = {
  sellerName: 'sellerName',
  transactionDate: 'transactionDate',
  transactionType: 'transactionType',
  transactionStatus: 'transactionStatus',
  bookingEntry: 'bookingEntry',
  amount: 'amountValue',
  totalFeeAmount: 'feeValue',
  feeType: 'feeTypes',
  orderId: 'orderId',
  buyerUsername: 'buyerUsername',
  payoutId: 'payoutId',
};

const text = (value) => String(value ?? '').trim();
const upper = (value) => text(value).toUpperCase();

function collectFeeTypes(txn) {
  const types = new Set();
  if (txn.feeType) types.add(upper(txn.feeType));
  for (const line of txn.orderLineItems || []) {
    for (const fee of line?.marketplaceFees || []) {
      if (fee?.feeType) types.add(upper(fee.feeType));
    }
  }
  return [...types].sort();
}

/**
 * Turn eBay rows for one store into upsert operations. The same transaction can come back
 * under several marketplace headers, so rows are merged on id + type + entry.
 */
export function buildUpsertOps(sellerId, sellerName, rows, syncedAt) {
  const byKey = new Map();
  for (const row of rows) {
    const { marketplaceId, _isPayoutRow, ...txn } = row;
    const transactionDate = new Date(txn.transactionDate);
    const transactionId = text(txn.transactionId);
    if (!transactionId || !txn.transactionDate || Number.isNaN(transactionDate.getTime())) continue;

    const filter = {
      sellerId: String(sellerId),
      transactionId,
      transactionType: upper(txn.transactionType),
      bookingEntry: upper(txn.bookingEntry),
    };
    const key = Object.values(filter).join('|');
    const existing = byKey.get(key);
    if (existing) {
      if (marketplaceId) existing.marketplaceIds.add(marketplaceId);
      continue;
    }
    byKey.set(key, {
      filter,
      marketplaceIds: new Set(marketplaceId ? [marketplaceId] : []),
      set: {
        sellerName,
        transactionStatus: upper(txn.transactionStatus),
        transactionDate,
        amountValue: Math.abs(Number(txn.amount?.value) || 0),
        currency: upper(txn.amount?.currency) || 'USD',
        feeValue: Math.abs(Number(txn.totalFeeAmount?.value) || 0),
        feeTypes: collectFeeTypes(txn),
        orderId: text(txn.orderId),
        payoutId: text(txn.payoutId),
        buyerUsername: text(txn.buyer?.username),
        isPayout: Boolean(_isPayoutRow),
        data: txn,
        syncedAt,
      },
    });
  }

  return [...byKey.values()].map(({ filter, set, marketplaceIds }) => ({
    updateOne: {
      filter,
      update: { $set: set, $addToSet: { marketplaceIds: { $each: [...marketplaceIds] } } },
      upsert: true,
    },
  }));
}

export function mergeRanges(ranges) {
  const sorted = ranges
    .map((r) => ({ from: new Date(r.from), to: new Date(r.to) }))
    .sort((a, b) => a.from - b.from);
  const merged = [];
  for (const range of sorted) {
    const last = merged[merged.length - 1];
    if (last && range.from.getTime() <= last.to.getTime() + 1000) {
      if (range.to > last.to) last.to = range.to;
    } else {
      merged.push(range);
    }
  }
  return merged;
}

/** True when the stored ranges include the requested one. The newest day may lag. */
export function isRangeCovered(ranges, from, to, now = new Date()) {
  const end = Math.min(to.getTime(), now.getTime() - DAY_MS);
  return (ranges || []).some((r) => (
    new Date(r.from).getTime() <= from.getTime()
    && new Date(r.to).getTime() >= Math.max(end, from.getTime())
  ));
}

export async function saveStoreSync({ sellerId, sellerName, rows, from, to, syncedAt }) {
  const ops = buildUpsertOps(sellerId, sellerName, rows, syncedAt);
  for (let i = 0; i < ops.length; i += 500) {
    await FinancesTransaction.bulkWrite(ops.slice(i, i + 500), { ordered: false });
  }
  // A payout that has since failed or been cancelled is no longer returned: drop it.
  await FinancesTransaction.deleteMany({
    sellerId: String(sellerId),
    isPayout: true,
    transactionDate: { $gte: from, $lte: to },
    syncedAt: { $lt: syncedAt },
  });

  const state = await FinancesTransactionSync.findById(String(sellerId)).lean();
  const coveredTo = to < syncedAt ? to : syncedAt;
  const ranges = coveredTo > from
    ? mergeRanges([...(state?.ranges || []), { from, to: coveredTo }])
    : state?.ranges || [];
  await FinancesTransactionSync.findByIdAndUpdate(
    String(sellerId),
    { $set: { ranges, lastSyncedAt: syncedAt, lastError: '' } },
    { upsert: true },
  );
  return ops.length;
}

export async function saveStoreSyncError(sellerId, message) {
  await FinancesTransactionSync.findByIdAndUpdate(
    String(sellerId),
    { $set: { lastError: message } },
    { upsert: true },
  );
}

/** Everything except type and entry, so the cards stay filled while one of them is selected. */
export function buildBaseMatch(query, sellerIds) {
  const match = { sellerId: { $in: sellerIds.map(String) } };

  const range = {};
  if (query.fromDate) range.$gte = new Date(query.fromDate);
  if (query.toDate) range.$lte = new Date(query.toDate);
  if (Object.values(range).some((d) => Number.isNaN(d.getTime()))) {
    throw new Error('Invalid fromDate or toDate');
  }
  if (Object.keys(range).length) match.transactionDate = range;

  const marketplace = upper(query.marketplace);
  // Payouts belong to the whole account, so a marketplace filter never hides them.
  if (marketplace && marketplace !== 'ALL' && marketplace !== '__ALL__') {
    match.$or = [{ marketplaceIds: marketplace }, { isPayout: true }];
  }
  if (text(query.transactionStatus)) match.transactionStatus = upper(query.transactionStatus);
  if (text(query.orderId)) match.orderId = text(query.orderId);
  if (text(query.payoutId)) match.payoutId = text(query.payoutId);
  if (text(query.buyerUsername)) match.buyerUsername = text(query.buyerUsername);
  if (text(query.transactionId)) match.transactionId = text(query.transactionId);

  const feeType = upper(query.feeType);
  if (feeType) {
    const subscription = ['STORE_SUBSCRIPTION', 'OTHER_FEES', 'STORE_SUBSCRIPTION_FEE'].includes(feeType);
    match.feeTypes = subscription ? { $in: ['OTHER_FEES', 'STORE_SUBSCRIPTION_FEE'] } : feeType;
  }
  return match;
}

/**
 * Totals per currency. Failed transactions are left out. Payouts (money moved to the bank)
 * appear on the Withdrawal card but are not counted as a debit.
 */
export function summarizeGroups(groups) {
  const byType = {};
  const credit = { count: 0, amounts: {} };
  const debit = { count: 0, amounts: {} };
  const add = (bucket, currency, value, count) => {
    bucket.count += count;
    bucket.amounts[currency] = Math.round(((bucket.amounts[currency] || 0) + value) * 100) / 100;
  };

  for (const { _id, total, count } of groups) {
    const { type, entry, currency, isPayout } = _id;
    byType[type] ||= { count: 0, amounts: {} };
    add(byType[type], currency, entry === 'DEBIT' ? -total : total, count);
    if (isPayout) continue;
    if (entry === 'CREDIT') add(credit, currency, total, count);
    if (entry === 'DEBIT') add(debit, currency, total, count);
  }
  return { byType, credit, debit };
}

export async function queryStoredTransactions(query, sellerIds) {
  const baseMatch = buildBaseMatch(query, sellerIds);
  const match = { ...baseMatch };
  if (text(query.transactionType)) match.transactionType = upper(query.transactionType);
  if (text(query.bookingEntry)) {
    match.bookingEntry = upper(query.bookingEntry);
    // Keep the table in step with the credit / debit card totals.
    match.isPayout = false;
    match.transactionStatus = match.transactionStatus || { $ne: 'FAILED' };
  }

  const limit = Math.min(200, Math.max(1, parseInt(query.limit, 10) || 50));
  const offset = Math.max(0, parseInt(query.offset, 10) || 0);
  const sortField = SORT_FIELDS[query.sortBy] || 'transactionDate';
  const sort = { [sortField]: query.sortOrder === 'asc' ? 1 : -1, _id: 1 };

  const [docs, total, groups] = await Promise.all([
    FinancesTransaction.find(match).sort(sort).skip(offset).limit(limit).allowDiskUse(true).lean(),
    FinancesTransaction.countDocuments(match),
    FinancesTransaction.aggregate([
      {
        $match: baseMatch.transactionStatus
          ? baseMatch
          : { ...baseMatch, transactionStatus: { $ne: 'FAILED' } },
      },
      {
        $group: {
          _id: {
            type: '$transactionType',
            entry: '$bookingEntry',
            currency: '$currency',
            isPayout: '$isPayout',
          },
          total: { $sum: '$amountValue' },
          count: { $sum: 1 },
        },
      },
    ]),
  ]);

  return {
    total,
    limit,
    offset,
    summary: summarizeGroups(groups),
    transactions: docs.map((doc) => ({
      ...doc.data,
      sellerId: doc.sellerId,
      sellerName: doc.sellerName,
    })),
  };
}

export async function getSyncCoverage(sellers, fromDate, toDate) {
  const states = await FinancesTransactionSync
    .find({ _id: { $in: sellers.map((s) => s.sellerId) } })
    .lean();
  const byId = new Map(states.map((s) => [s._id, s]));
  const from = new Date(fromDate);
  const to = new Date(toDate);

  const missing = [];
  const errors = [];
  let oldestSyncedAt = null;
  for (const { sellerId, sellerName } of sellers) {
    const state = byId.get(sellerId);
    if (!isRangeCovered(state?.ranges, from, to)) missing.push(sellerName);
    if (state?.lastError) errors.push({ sellerId, sellerName, error: state.lastError });
    if (state?.lastSyncedAt && (!oldestSyncedAt || state.lastSyncedAt < oldestSyncedAt)) {
      oldestSyncedAt = state.lastSyncedAt;
    }
  }
  return { storeCount: sellers.length, missing, errors, oldestSyncedAt };
}
