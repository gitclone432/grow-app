/**
 * eBay Messages: messages eBay itself sent to the sellers (holds, returns,
 * cases, cancellations, payouts...), from the Commerce Message API
 * (conversation_type FROM_EBAY, scope commerce.message).
 *
 *   GET   /api/ebay-messages .............. stored messages + counts per category
 *   GET   /api/ebay-messages/sync ......... progress of the latest pull
 *   POST  /api/ebay-messages/sync ......... pull new messages, or a date range
 *   GET   /api/ebay-messages/:id/body ..... full message, live from eBay
 *   PATCH /api/ebay-messages/:id .......... { read } and/or { done }
 *
 * Nothing is ever written to eBay: read and done are kept in this app only.
 * scheduledJobs.js runs syncEbayMessagesAllSellers every 10 minutes.
 */

import express from 'express';
import axios from 'axios';
import mongoose from 'mongoose';
import { requireAuth, requirePageAccess } from '../middleware/auth.js';
import Seller from '../models/Seller.js';
import UserSellerAssignment from '../models/UserSellerAssignment.js';
import EbaySystemMessage, { EbaySystemMessageSync } from '../models/EbaySystemMessage.js';
import { MESSAGE_CATEGORIES, collectInRange } from '../utils/ebaySystemMessages.js';
import { getPTDayBoundsUTC } from '../utils/pacificDayBounds.js';
import { ensureValidToken } from './ebay.js';

const router = express.Router();
const PAGE_ID = 'EbayMessages';

const CONVERSATION_URL = 'https://api.ebay.com/commerce/message/v1/conversation';
const EBAY_PAGE_SIZE = 50; // eBay's maximum
const EBAY_TIMEOUT_MS = 30 * 1000;
const SELLER_CONCURRENCY = 4;
const DAY_MS = 24 * 60 * 60 * 1000;
const FIRST_SYNC_DAYS = 90;
// Each regular sync re-reads the last day, so nothing is missed at the seam
const OVERLAP_MS = DAY_MS;
const LIST_PAGE_SIZE = 50;

const isYmd = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !Number.isNaN(Date.parse(s));
const badRequest = (message) => Object.assign(new Error(message), { status: 400 });

function ebayErrorMessage(err) {
  const status = err.response?.status;
  if (err.code === 'NEEDS_RECONNECT' || status === 401 || status === 403) {
    return 'eBay refused access. Reconnect this seller’s eBay account.';
  }
  return err.response?.data?.errors?.[0]?.message || err.message || 'eBay request failed';
}

function sendError(res, err) {
  if (!err.status) console.error('[eBay Messages]', err);
  res.status(err.status || 500).json({ error: err.status ? err.message : 'Something went wrong. Try again.' });
}

// Same visibility rules as GET /sellers/all
async function visibleSellerFilter(user) {
  if (user.role === 'superadmin') return {};
  const assignments = await UserSellerAssignment.find({ user: user.userId }).select('seller').lean();
  return assignments.length ? { _id: { $in: assignments.map((a) => a.seller) } } : {};
}

/** Sellers the user may see, narrowed to `sellerId` when given. */
async function sellersFor(user, sellerId) {
  if (sellerId && !mongoose.isValidObjectId(sellerId)) throw badRequest('Invalid seller');
  const filter = await visibleSellerFilter(user);
  const query = sellerId ? { $and: [filter, { _id: sellerId }] } : filter;
  const sellers = await Seller.find(query).populate('user', 'username');
  if (sellerId && !sellers.length) throw Object.assign(new Error('Seller not assigned to you'), { status: 403 });
  return sellers;
}

async function messageFor(user, id) {
  const notFound = Object.assign(new Error('Message not found'), { status: 404 });
  if (!mongoose.isValidObjectId(id)) throw notFound;
  const message = await EbaySystemMessage.findById(id);
  if (!message) throw notFound;
  const [seller] = await sellersFor(user, String(message.seller));
  return { message, seller };
}

// ─── Sync ───────────────────────────────────────────────────────────────────
/** Stores one seller's messages received in [start, end]. Returns how many were new. */
async function pullSeller(seller, start, end) {
  const token = await ensureValidToken(seller);
  const fetchPage = async (offset) => {
    const { data } = await axios.get(CONVERSATION_URL, {
      headers: { Authorization: `Bearer ${token}` },
      params: { conversation_type: 'FROM_EBAY', limit: EBAY_PAGE_SIZE, offset },
      timeout: EBAY_TIMEOUT_MS,
    });
    return data;
  };
  const messages = await collectInRange(fetchPage, start, end, EBAY_PAGE_SIZE);
  if (!messages.length) return 0;
  const result = await EbaySystemMessage.bulkWrite(
    messages.map(({ conversationId, ...fields }) => ({
      updateOne: { filter: { seller: seller._id, conversationId }, update: { $set: fields }, upsert: true },
    })),
    { ordered: false }
  );
  return result.upsertedCount || 0;
}

async function pullNew(seller) {
  const startedAt = new Date();
  const state = await EbaySystemMessageSync.findOne({ seller: seller._id }).lean();
  const start = new Date(state ? state.syncedThrough.getTime() - OVERLAP_MS : startedAt.getTime() - FIRST_SYNC_DAYS * DAY_MS);
  const added = await pullSeller(seller, start, startedAt);
  // Only after success, so a failed run is retried from the same point
  await EbaySystemMessageSync.updateOne({ seller: seller._id }, { $set: { syncedThrough: startedAt } }, { upsert: true });
  return added;
}

// One pull at a time. In memory: a restart ends a pull, and the next one
// continues from each seller's syncedThrough.
let run = null;

/** `range` null = everything new since the last sync. Returns null if a pull is running. */
function startRun(sellers, range) {
  if (run && !run.finishedAt) return null;
  const connected = sellers.filter((s) => s.ebayTokens?.refresh_token);
  const current = {
    range: range && { from: range.from, to: range.to },
    startedAt: new Date(), finishedAt: null, total: connected.length, completed: 0, added: 0, failures: [],
  };
  run = current;
  const queue = [...connected];
  const worker = async () => {
    for (let seller = queue.shift(); seller; seller = queue.shift()) {
      try {
        current.added += range ? await pullSeller(seller, range.start, range.end) : await pullNew(seller);
      } catch (err) {
        const name = seller.user?.username || String(seller._id);
        current.failures.push({ sellerId: String(seller._id), seller: name, error: ebayErrorMessage(err) });
        console.warn(`[eBay Messages] ${name}:`, ebayErrorMessage(err));
      }
      current.completed += 1;
    }
  };
  const done = Promise.all(Array.from({ length: SELLER_CONCURRENCY }, worker))
    .then(() => { current.finishedAt = new Date(); return current; });
  return { state: current, done };
}

/** Scheduled job. Returns null when a pull is already running. */
export async function syncEbayMessagesAllSellers() {
  const sellers = await Seller.find({ 'ebayTokens.refresh_token': { $exists: true, $ne: null } }).populate('user', 'username');
  const started = startRun(sellers, null);
  return started ? started.done : null;
}

// Failures name sellers, so only show the ones this user may see
async function runFor(user) {
  if (!run) return null;
  const filter = await visibleSellerFilter(user);
  if (!filter._id) return run;
  const visible = new Set(filter._id.$in.map(String));
  return { ...run, failures: run.failures.filter((f) => visible.has(f.sellerId)) };
}

router.get('/sync', requireAuth, requirePageAccess(PAGE_ID), async (req, res) => {
  try {
    res.json({ run: await runFor(req.user) });
  } catch (err) {
    sendError(res, err);
  }
});

router.post('/sync', requireAuth, requirePageAccess(PAGE_ID), async (req, res) => {
  try {
    const { sellerId, from, to } = req.body || {};
    let range = null;
    if (from || to) {
      if (!isYmd(from) || !isYmd(to)) throw badRequest('Choose both a start and an end date');
      if (from > to) throw badRequest('The start date must be before the end date');
      range = { from, to, start: getPTDayBoundsUTC(from).start, end: getPTDayBoundsUTC(to).end };
    }
    const sellers = await sellersFor(req.user, sellerId);
    if (!sellers.some((s) => s.ebayTokens?.refresh_token)) throw badRequest('No connected eBay account to pull from');
    if (!startRun(sellers, range)) {
      throw Object.assign(new Error('Messages are already being pulled. Try again when that finishes.'), { status: 409 });
    }
    res.status(202).json({ run: await runFor(req.user) });
  } catch (err) {
    sendError(res, err);
  }
});

// ─── List ───────────────────────────────────────────────────────────────────
// Read here, or already read on eBay
const UNREAD = { readAt: null, ebayUnread: true };
const STATUS_FILTERS = { unread: UNREAD, open: { doneAt: null }, done: { doneAt: { $ne: null } } };
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const toRow = (m) => ({
  id: String(m._id),
  sellerId: String(m.seller?._id ?? m.seller),
  seller: m.seller?.user?.username || '',
  title: m.title,
  category: m.category,
  receivedAt: m.receivedAt,
  itemId: m.itemId,
  unread: !m.readAt && m.ebayUnread,
  doneAt: m.doneAt,
  doneBy: m.doneBy?.username || '',
});
const ROW_POPULATE = [
  { path: 'seller', select: 'user', populate: { path: 'user', select: 'username' } },
  { path: 'doneBy', select: 'username' },
];

router.get('/', requireAuth, requirePageAccess(PAGE_ID), async (req, res) => {
  try {
    const { sellerId, category, status, from, to } = req.query;
    const search = String(req.query.search || '').trim();
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);

    const match = {};
    if (sellerId) {
      const [seller] = await sellersFor(req.user, sellerId);
      match.seller = seller._id;
    } else {
      const visible = await visibleSellerFilter(req.user);
      if (visible._id) match.seller = visible._id;
    }
    if (isYmd(from)) match.receivedAt = { $gte: getPTDayBoundsUTC(from).start };
    if (isYmd(to)) match.receivedAt = { ...match.receivedAt, $lte: getPTDayBoundsUTC(to).end };
    if (search) match.$or = [{ title: { $regex: escapeRegex(search), $options: 'i' } }, { itemId: search }];
    if (Object.hasOwn(STATUS_FILTERS, String(status))) Object.assign(match, STATUS_FILTERS[status]);

    const listMatch = MESSAGE_CATEGORIES.includes(category) ? { ...match, category } : match;
    const [rows, grouped] = await Promise.all([
      EbaySystemMessage.find(listMatch)
        .sort({ receivedAt: -1, _id: -1 })
        .skip((page - 1) * LIST_PAGE_SIZE)
        .limit(LIST_PAGE_SIZE)
        .populate(ROW_POPULATE)
        .lean(),
      EbaySystemMessage.aggregate([{ $match: match }, { $group: { _id: '$category', count: { $sum: 1 } } }]),
    ]);
    const counts = Object.fromEntries(MESSAGE_CATEGORIES.map((c) => [c, 0]));
    grouped.forEach((g) => { counts[g._id] = g.count; });
    const all = grouped.reduce((sum, g) => sum + g.count, 0);
    const total = listMatch === match ? all : counts[category];
    res.json({ messages: rows.map(toRow), total, page, hasMore: page * LIST_PAGE_SIZE < total, counts: { all, ...counts } });
  } catch (err) {
    sendError(res, err);
  }
});

// ─── One message ────────────────────────────────────────────────────────────
// Reading a conversation through the API leaves it unread on eBay
router.get('/:id/body', requireAuth, requirePageAccess(PAGE_ID), async (req, res) => {
  try {
    const { message, seller } = await messageFor(req.user, req.params.id);
    try {
      const token = await ensureValidToken(seller);
      const { data } = await axios.get(`${CONVERSATION_URL}/${encodeURIComponent(message.conversationId)}`, {
        headers: { Authorization: `Bearer ${token}` },
        params: { conversation_type: 'FROM_EBAY', limit: EBAY_PAGE_SIZE },
        timeout: EBAY_TIMEOUT_MS,
      });
      res.json({
        messages: (data.messages ?? []).map((m) => ({ id: m.messageId, body: m.messageBody || '', createdAt: m.createdDate })),
      });
    } catch (err) {
      const error = err.response?.status === 404
        ? 'This message is no longer on eBay. eBay removes messages after one year.'
        : ebayErrorMessage(err);
      res.status(502).json({ error });
    }
  } catch (err) {
    sendError(res, err);
  }
});

router.patch('/:id', requireAuth, requirePageAccess(PAGE_ID), async (req, res) => {
  try {
    const { read, done } = req.body || {};
    const { message } = await messageFor(req.user, req.params.id);
    if (read === true && !message.readAt) Object.assign(message, { readAt: new Date(), readBy: req.user.userId });
    if (done === true && !message.doneAt) Object.assign(message, { doneAt: new Date(), doneBy: req.user.userId });
    if (done === false) Object.assign(message, { doneAt: null, doneBy: null });
    await message.save();
    await message.populate(ROW_POPULATE);
    res.json({ message: toRow(message) });
  } catch (err) {
    sendError(res, err);
  }
});

export default router;
