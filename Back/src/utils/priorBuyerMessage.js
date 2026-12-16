/**
 * Did the buyer message us BEFORE opening a return / INR case / dispute?
 * Read-only. `db` is a native MongoDB Db handle (mongoose.connection.db).
 */
import mongoose from 'mongoose';

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;

/** A message this close to the opening may have been produced by opening the case itself. */
export const GRACE_MS = 5 * MINUTE;
/** "No prior message" is only trusted when the seller's stored messages go back this far. */
export const COVERAGE_MS = 30 * DAY;

export const PRIOR_MESSAGE_STATUS = {
  YES: 'MESSAGED_FIRST',
  NO: 'NO_PRIOR_MESSAGE',
  CHECK: 'CANT_VERIFY',
};

const text = (v) => (v == null ? '' : String(v).trim());
const lower = (v) => text(v).toLowerCase();
/** Only a preview is shown, so don't pull whole message bodies. */
const snippet = (field) => ({ $substrCP: [{ $convert: { input: field, to: 'string', onError: '', onNull: '' } }, 0, 200] });
const time = (v) => {
  const t = v ? new Date(v).getTime() : NaN;
  return Number.isNaN(t) ? null : t;
};

/** @returns 'order' | 'item' | null: how a message relates to a case row. */
function matchMessage(row, msg) {
  if (text(msg.seller) !== text(row.seller)) return null;
  if (row.orderId && msg.orderId) return msg.orderId === row.orderId ? 'order' : null;
  const sameBuyer = row.buyer && lower(msg.buyer) === lower(row.buyer);
  return sameBuyer && row.itemId && msg.itemId === row.itemId ? 'item' : null;
}

/**
 * row: { seller, orderId, itemId, buyer, openedAt }
 * messages: [{ seller, orderId, itemId, buyer, fromBuyer, at, body }]
 * coverage: { from, to } = span of the messages stored for this seller
 */
export function evaluatePriorMessage(row, messages, coverage) {
  const result = (status, reason, extra = {}) => ({
    status, reason, firstMessageAt: null, leadMs: null, priorCount: 0, matchedBy: null, thread: [], ...extra,
  });
  const opened = time(row.openedAt);
  if (opened == null) return result(PRIOR_MESSAGE_STATUS.CHECK, 'Case has no opened date');
  if (!row.orderId && !(row.buyer && row.itemId)) {
    return result(PRIOR_MESSAGE_STATUS.CHECK, 'Case has no order ID and no buyer + item to match on');
  }

  const thread = messages
    .map((m) => ({ ...m, matchedBy: matchMessage(row, m), t: time(m.at) }))
    .filter((m) => m.matchedBy && m.t != null)
    .sort((a, b) => a.t - b.t);
  const before = thread.filter((m) => m.fromBuyer && m.t < opened);
  const prior = before.filter((m) => opened - m.t > GRACE_MS);

  if (prior.length) {
    const first = prior[0];
    return result(PRIOR_MESSAGE_STATUS.YES, `${prior.length} buyer message(s) before the case was opened`, {
      firstMessageAt: first.at,
      leadMs: opened - first.t,
      priorCount: prior.length,
      matchedBy: prior.some((m) => m.matchedBy === 'order') ? 'order' : 'item',
      thread,
    });
  }
  if (before.length) {
    return result(PRIOR_MESSAGE_STATUS.CHECK, 'Only message is within 5 minutes of the case opening', { thread });
  }
  const from = time(coverage?.from);
  const to = time(coverage?.to);
  if (from == null || to == null || from > opened - COVERAGE_MS || to < opened) {
    return result(PRIOR_MESSAGE_STATUS.CHECK, 'Stored messages for this seller do not cover the 30 days before the case', { thread });
  }
  return result(
    PRIOR_MESSAGE_STATUS.NO,
    thread.some((m) => m.fromBuyer) ? 'Buyer only messaged after opening the case' : 'No buyer message found',
    { thread }
  );
}

const COVERAGE_TTL_MS = 10 * MINUTE;
const coverageCache = new Map();

/** Oldest and newest stored message for a seller. Cached: it barely moves and spans the full history. */
async function getSellerCoverage(db, seller) {
  const key = text(seller);
  const cached = coverageCache.get(key);
  if (cached && Date.now() - cached.at < COVERAGE_TTL_MS) return cached.value;
  const span = async (collection, field) => (await db.collection(collection).aggregate([
    { $match: { seller, [field]: { $type: 'date' } } },
    { $group: { _id: null, from: { $min: `$${field}` }, to: { $max: `$${field}` } } },
  ]).toArray())[0];
  const spans = (await Promise.all([
    span('messages', 'messageDate'),
    span('ebaymessageconversationmessages', 'createdDate'),
  ])).filter(Boolean);
  const value = spans.length
    ? {
      from: new Date(Math.min(...spans.map((s) => time(s.from)))),
      to: new Date(Math.max(...spans.map((s) => time(s.to)))),
    }
    : null;
  coverageCache.set(key, { at: Date.now(), value });
  return value;
}

/** Loads messages for the rows from both message stores, then evaluates every row. */
export async function checkPriorMessages(db, rows) {
  if (!rows.length) return [];
  const uniq = (values) => [...new Set(values.filter(Boolean))];
  const orderIds = uniq(rows.map((r) => r.orderId));
  const buyers = uniq(rows.flatMap((r) => [text(r.buyer), lower(r.buyer)]));
  const itemIds = uniq(rows.map((r) => r.itemId));
  const sellers = [...new Map(rows.map((r) => [text(r.seller), r.seller])).values()];

  const [legacy, conversations, coverageEntries] = await Promise.all([
    db.collection('messages').find({
      seller: { $in: sellers },
      $or: [{ orderId: { $in: orderIds } }, { buyerUsername: { $in: buyers }, itemId: { $in: itemIds } }],
    }).project({ seller: 1, orderId: 1, itemId: 1, buyerUsername: 1, sender: 1, body: snippet('$body'), messageDate: 1, externalMessageId: 1 }).toArray(),
    db.collection('ebaymessageconversations').find({
      seller: { $in: sellers },
      conversationType: 'FROM_MEMBERS', // excludes eBay system notices
      $or: [{ orderId: { $in: orderIds } }, { otherPartyUsername: { $in: buyers } }],
    }).project({ seller: 1, conversationId: 1, orderId: 1, referenceType: 1, referenceId: 1, otherPartyUsername: 1 }).toArray(),
    Promise.all(sellers.map(async (seller) => [text(seller), await getSellerCoverage(db, seller)])),
  ]);

  const convKey = (seller, id) => `${seller}::${id}`;
  const convs = new Map(conversations.map((c) => [convKey(c.seller, c.conversationId), c]));
  const convMessages = conversations.length
    ? await db.collection('ebaymessageconversationmessages').find({
      seller: { $in: sellers },
      conversationId: { $in: uniq(conversations.map((c) => c.conversationId)) },
    }).project({ seller: 1, conversationId: 1, messageId: 1, senderUsername: 1, messageBody: snippet('$messageBody'), createdDate: 1 }).toArray()
    : [];

  // The sync saves the same eBay message to both stores; keep one copy.
  const seen = new Set(legacy.map((m) => m.externalMessageId).filter(Boolean));
  const messages = legacy.map((m) => ({
    seller: m.seller, orderId: text(m.orderId), itemId: text(m.itemId), buyer: text(m.buyerUsername),
    fromBuyer: m.sender === 'BUYER', at: m.messageDate, body: m.body || '',
  }));
  for (const m of convMessages) {
    const c = convs.get(convKey(m.seller, m.conversationId));
    if (!c || seen.has(`commerce-${m.messageId}`)) continue;
    messages.push({
      seller: m.seller, orderId: text(c.orderId),
      itemId: c.referenceType === 'LISTING' ? text(c.referenceId) : '',
      buyer: text(c.otherPartyUsername),
      fromBuyer: Boolean(c.otherPartyUsername) && lower(m.senderUsername) === lower(c.otherPartyUsername),
      at: m.createdDate, body: m.messageBody || '',
    });
  }

  const coverage = new Map(coverageEntries);
  const bySeller = new Map();
  for (const m of messages) {
    const k = text(m.seller);
    if (!bySeller.has(k)) bySeller.set(k, []);
    bySeller.get(k).push(m);
  }
  return rows.map((row) => ({
    ...row,
    ...evaluatePriorMessage(row, bySeller.get(text(row.seller)) || [], coverage.get(text(row.seller))),
  }));
}

const CASE_SOURCES = {
  return: { collection: 'returns', dateField: 'creationDate' },
  inquiry: { collection: 'cases', dateField: 'creationDate' },
  case: { collection: 'casemanagements', dateField: 'creationDate' },
  dispute: { collection: 'paymentdisputes', dateField: 'openDate' },
};
const INR_SOURCES = ['inquiry', 'case', 'dispute'];

/**
 * One problem can be an inquiry, then a case, then a dispute. Compare messages with the
 * earliest opening, so a message sent between the inquiry and its escalation is not "before".
 */
async function applyEarliestOpening(db, rows) {
  const inr = rows.filter((r) => INR_SOURCES.includes(r.source));
  const orderIds = [...new Set(inr.map((r) => r.orderId).filter(Boolean))];
  const inquiryIds = [...new Set(inr.map((r) => r.inquiryId).filter(Boolean))];
  if (!orderIds.length && !inquiryIds.length) return;

  const found = (await Promise.all(INR_SOURCES.map((source) => {
    const { collection, dateField } = CASE_SOURCES[source];
    const or = [{ orderId: { $in: orderIds } }];
    if (source === 'inquiry') or.push({ caseId: { $in: inquiryIds } });
    return db.collection(collection).find({ $or: or })
      .project({ seller: 1, orderId: 1, caseId: 1, openedAt: `$${dateField}` }).toArray();
  }))).flat();

  const earliest = new Map();
  const note = (key, at) => {
    const t = time(at);
    if (t != null && (!earliest.has(key) || t < earliest.get(key))) earliest.set(key, t);
  };
  for (const f of found) {
    if (f.orderId) note(`${f.seller}::order::${text(f.orderId)}`, f.openedAt);
    if (f.caseId) note(`${f.seller}::id::${text(f.caseId)}`, f.openedAt);
  }
  for (const r of inr) {
    const times = [
      time(r.openedAt),
      r.orderId ? earliest.get(`${r.seller}::order::${r.orderId}`) : null,
      r.inquiryId ? earliest.get(`${r.seller}::id::${r.inquiryId}`) : null,
    ].filter((t) => t != null);
    if (times.length) r.openedAt = new Date(Math.min(...times));
  }
}

/** One document per manually verified case: { _id: `${source}:${id}`, status, systemStatus, verifiedBy, verifiedByName, verifiedAt } */
const MANUAL_COLLECTION = 'priormessageverifications';

/**
 * A correction of a definite system answer always wins. An answer given while the system couldn't
 * verify only fills that gap: if the system later finds an answer, that one is used.
 */
function withManualAnswer(result, manual) {
  if (!manual) return result;
  const answeredGap = (manual.systemStatus || PRIOR_MESSAGE_STATUS.CHECK) === PRIOR_MESSAGE_STATUS.CHECK;
  if (answeredGap && result.status !== PRIOR_MESSAGE_STATUS.CHECK) return result;
  return {
    ...result,
    status: manual.status,
    // The system's evidence doesn't apply to an answer that disagrees with it
    ...(manual.status !== result.status && { firstMessageAt: null, leadMs: null, firstMessage: '' }),
    manual: { by: manual.verifiedByName || '', at: manual.verifiedAt, systemStatus: result.status },
  };
}

/**
 * records: [{ source: 'return' | 'inquiry' | 'case' | 'dispute', id: <document _id> }]
 * @returns {Promise<Object>} results keyed by `${source}:${id}`
 */
export async function getPriorMessageResults(db, records) {
  const rows = (await Promise.all(Object.entries(CASE_SOURCES).map(async ([source, { collection, dateField }]) => {
    const ids = records
      .filter((r) => r?.source === source && mongoose.isValidObjectId(r.id))
      .map((r) => new mongoose.Types.ObjectId(String(r.id)));
    if (!ids.length) return [];
    const docs = await db.collection(collection).find({ _id: { $in: ids } }).project({
      seller: 1, orderId: 1, itemId: 1, buyerUsername: 1, openedAt: `$${dateField}`,
      inquiryId: 1, rawInquiryId: '$rawData.inquiryId',
    }).toArray();
    return docs.map((d) => ({
      key: `${source}:${d._id}`, source, seller: d.seller, orderId: text(d.orderId), itemId: text(d.itemId),
      buyer: text(d.buyerUsername), openedAt: d.openedAt,
      inquiryId: source === 'case' ? text(d.inquiryId || d.rawInquiryId) : '',
    }));
  }))).flat();

  await applyEarliestOpening(db, rows);
  const [checked, manual] = await Promise.all([
    checkPriorMessages(db, rows),
    db.collection(MANUAL_COLLECTION).find({ _id: { $in: rows.map((r) => r.key) } }).toArray(),
  ]);
  const manualByKey = new Map(manual.map((m) => [m._id, m]));
  return Object.fromEntries(checked.map((r) => [r.key, withManualAnswer({
    status: r.status,
    reason: r.reason,
    openedAt: r.openedAt,
    firstMessageAt: r.firstMessageAt,
    leadMs: r.leadMs,
    priorCount: r.priorCount,
    firstMessage: r.firstMessageAt ? r.thread.find((m) => m.fromBuyer)?.body || '' : '',
  }, manualByKey.get(r.key))]));
}

/**
 * Saves (or with status null, removes) a person's answer for a case.
 * @returns the updated result, or null when the case doesn't exist
 */
export async function setManualPriorMessage(db, { source, id, status, userId, username }) {
  const key = `${source}:${id}`;
  const load = async () => (await getPriorMessageResults(db, [{ source, id }]))[key] || null;
  const current = await load();
  if (!current) return null;
  const collection = db.collection(MANUAL_COLLECTION);
  if (status) {
    await collection.updateOne(
      { _id: key },
      { $set: { status, systemStatus: current.manual?.systemStatus || current.status, verifiedBy: userId, verifiedByName: username, verifiedAt: new Date() } },
      { upsert: true }
    );
  } else {
    await collection.deleteOne({ _id: key });
  }
  return load();
}
