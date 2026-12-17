/**
 * The messages the app sends to buyers on its own, and how to tell them
 * apart from a reply.
 *
 * The welcome (sent when an order comes in) and the policy follow-up (20
 * minutes later) are stored as SELLER messages, like a person's reply. Counted
 * as one, a welcome or policy sent right after the buyer wrote made the
 * conversation look answered, and the buyer's message was never picked up: 232
 * times in 30 days (Dec 2026), among them cancellations and address changes.
 * So "is the buyer waiting?" leaves them out everywhere it is worked out.
 *
 * Each is stored twice: the app's own copy, under its subject, and the copy
 * the inbox sync brings back from eBay, whose subject is just "Message". So
 * they are recognised by subject or by their opening words.
 *
 * The same goes for remark templates that only report status (Processing,
 * Shipped, Delivered...): ~8,600 of the ~11,800 "replies" in 30 days (Dec
 * 2026), most sent from outside this app and stored without any tag. A
 * "Shipped" sent after a buyer asked to change the address answered nothing,
 * but made it look answered. Templates that do answer the buyer (refund
 * processed, cancellation accepted, return label sent...) still count. They
 * are recognised by their text (templatePatterns), loaded from the
 * RemarkTemplate collection (lib/remarkTemplatePatterns.js).
 */

export const WELCOME_TEMPLATE = `Hello {BUYER_NAME},

Thank you for your recent purchase!

Orders are typically shipped within 12–24 hours. We will keep you updated, and once your order is shipped, the tracking details will be available on your eBay order page.

If you need any assistance, please feel free to message us at any time. Wishing you a wonderful day!`;

export const POLICY_MESSAGE_TEMPLATE = `If you have any questions or concerns, please contact us directly through eBay messages. We’re always happy to help and resolve issues quickly.

Please note that once an order is processed, cancellation may not be possible. Also, before opening any cases such as INR, returns, or payment disputes, we kindly request you to message us first. We genuinely want to assist you and make things right.

As a small business, your support means a lot to us. Thank you for your understanding!`;

export const WELCOME_SUBJECT_PREFIX = 'Thanks for your order! #';
export const POLICY_SUBJECT_PREFIX = 'Order Policy - #';

// Mongo regexes (strings, for $regexMatch) and their JS twins. The welcome's
// first line carries the buyer's name, so it is matched on the line after it;
// whitespace is loose because a synced copy has its line breaks collapsed.
const SUBJECT_PATTERN = '^\\s*(Thanks for your order! #|Order Policy - #)';
const BODY_PATTERN = '^\\s*(Hello\\b[^\\n]{0,80}?,\\s*Thank you for your recent purchase!|If you have any questions or concerns, please contact us directly through eBay messages\\.)';
const SUBJECT_RE = new RegExp(SUBJECT_PATTERN);
const BODY_RE = new RegExp(BODY_PATTERN);

// Remark templates that only report where the order is, by name. Every other
// template (refunds, cancellation accepted, return labels, apologies for a
// problem the buyer raised) answers the buyer.
export const STATUS_TEMPLATE_NAME = /^\s*(processing|shipped|shipping|in[- ]?transit|out for delivery|delivered|not yet shipped|delayed|estimated to arrive late|late (message|messsage|delivery message before order)|alternative|street address confirmation|vehicle compatibility confirmation|for vehicles|for phone case)\b/i;

const MARK_LENGTH = 45;
const MIN_MARK = 20;
const NO_PATTERNS = Object.freeze({ status: null, any: null });

const plainText = (text) => String(text || '').toLowerCase()
  .replace(/[’‘`]/g, "'").replace(/&apos;|&#39;/g, "'").replace(/\s+/g, ' ').trim();

// A mark as a regex that also matches eBay's copy: any whitespace, the curly
// apostrophe and the HTML entity for it. Used as is by Mongo ($regexMatch,
// options 'i') and JS, so both read a message the same way.
function markPattern(mark) {
  return mark.split(' ').map((word) => word
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    .replace(/'/g, "(?:'|’|&apos;|&#39;)")).join('\\s+');
}

/**
 * The marks of a remark template: the start of its text after the greeting
 * line, up to the first placeholder, as 45 characters, and as its first
 * sentence (the Shipped template's first sentence goes on with a date once
 * sent). Pure.
 */
function templateMarks(text) {
  const start = plainText(String(text || '').replace(/^[^\n]*\n/, '').split('{{')[0]);
  const marks = [];
  if (start.length >= MIN_MARK) marks.push(start.slice(0, MARK_LENGTH).trim());
  const sentence = start.split(/(?<=[.!?]) /)[0].replace(/[.!?]+$/, '');
  if (sentence.length >= 25 && sentence.length < MARK_LENGTH) marks.push(sentence);
  return marks;
}

/**
 * Regexes for recognising remark templates in stored messages: `status`, the
 * templates that only report status (not a reply), and `any`, all of them
 * (what the sync sometimes files under the buyer). A first sentence that a
 * status and an answering template share ("We hope you're doing well") is
 * left out. Null when there is nothing to match. Pure.
 *
 * @param {{name: string, text: string}[]} templates - RemarkTemplate rows
 * @returns {{ status: string|null, any: string|null }}
 */
export function templatePatterns(templates = []) {
  const classes = new Map(); // mark -> Set of 'status' | 'answer'
  for (const template of templates) {
    const kind = STATUS_TEMPLATE_NAME.test(String(template?.name || '')) ? 'status' : 'answer';
    for (const mark of templateMarks(template?.text)) {
      if (!classes.has(mark)) classes.set(mark, new Set());
      classes.get(mark).add(kind);
    }
  }
  const status = [];
  const any = [];
  for (const [mark, kinds] of classes) {
    any.push(markPattern(mark));
    if (kinds.size === 1 && kinds.has('status')) status.push(markPattern(mark));
  }
  const join = (list) => (list.length ? `(${list.join('|')})` : null);
  return { status: join(status), any: join(any) };
}

const compiled = new Map();
const testPattern = (pattern, text) => {
  if (!pattern) return false;
  if (!compiled.has(pattern)) {
    if (compiled.size > 20) compiled.clear();
    compiled.set(pattern, new RegExp(pattern, 'i'));
  }
  return compiled.get(pattern).test(String(text || ''));
};

/** Whether a message's text is a remark template that only reports status. Pure. */
export function isStatusTemplate(body, patterns = NO_PATTERNS) {
  return testPattern(patterns?.status, body);
}

/** Whether a message's text is any of our remark templates. Pure. */
export function isOurTemplate(body, patterns = NO_PATTERNS) {
  return testPattern(patterns?.any, body);
}

/** Whether a message is one of the app's automatic ones (by its subject or text). Pure. */
export function isAutomatedMessage({ subject, body } = {}) {
  return SUBJECT_RE.test(String(subject || '')) || BODY_RE.test(String(body || ''));
}

/**
 * Whether a stored message answers the buyer: ours, not an automatic one, and
 * not a remark template that only reports status. Pure.
 *
 * @param {object} message - sender, subject, body
 * @param {{status: string|null}} [patterns] - templatePatterns()
 */
export function isSellerReply(message, patterns = NO_PATTERNS) {
  return message?.sender === 'SELLER' && !isAutomatedMessage(message) && !isStatusTemplate(message.body, patterns);
}

/**
 * The aggregation twin of isSellerReply, for $cond in a $group. The field
 * names default to the Message collection's.
 */
export function sellerReplyExpr({ sender = '$sender', subject = '$subject', body = '$body', patterns = NO_PATTERNS } = {}) {
  return {
    $and: [
      { $eq: [sender, 'SELLER'] },
      { $not: [{ $regexMatch: { input: { $ifNull: [subject, ''] }, regex: SUBJECT_PATTERN } }] },
      { $not: [{ $regexMatch: { input: { $ifNull: [body, ''] }, regex: BODY_PATTERN } }] },
      ...(patterns?.status
        ? [{ $not: [{ $regexMatch: { input: { $ifNull: [body, ''] }, regex: patterns.status, options: 'i' } }] }]
        : []),
    ],
  };
}

/**
 * Whether the buyer is waiting for a reply, from one conversation's messages:
 * their latest message is newer than our latest reply (a tie counts as
 * replied, as everywhere else). Pure.
 *
 * A "buyer" message that is one of our remark templates (the sync files some
 * under the buyer) is ours, so it is no buyer message either.
 *
 * @param {{sender: string, messageDate: Date|string, subject?: string, body?: string}[]} messages
 * @param {{status: string|null, any: string|null}} [patterns] - templatePatterns()
 * @returns {{ waiting: boolean, lastBuyerMessage: object|null, lastReplyAt: Date|null }}
 */
export function buyerWaitingState(messages = [], patterns = NO_PATTERNS) {
  let lastBuyer = null;
  let lastBuyerAt = 0;
  let lastReplyAt = 0;
  for (const message of messages) {
    const at = new Date(message?.messageDate).getTime();
    if (!Number.isFinite(at)) continue;
    if (message.sender === 'BUYER') {
      if (at > lastBuyerAt && !isOurTemplate(message.body, patterns)) {
        lastBuyer = message;
        lastBuyerAt = at;
      }
    } else if (isSellerReply(message, patterns) && at > lastReplyAt) {
      lastReplyAt = at;
    }
  }
  return {
    waiting: lastBuyerAt > lastReplyAt,
    lastBuyerMessage: lastBuyerAt > lastReplyAt ? lastBuyer : null,
    lastReplyAt: lastReplyAt ? new Date(lastReplyAt) : null,
  };
}

// Words a buyer's "thank you" or "ok" is made of. A message of only these
// asks nothing, so nothing waits on it.
const ACK_WORDS = new Set(('thank thanks thankyou thx ty you so much very a lot ok okay k kk great perfect awesome '
  + 'cool nice good sounds sound appreciate appreciated it will do sure alright noted got received have wonderful '
  + 'day lovely fine yes yep all right and too').split(' '));

/**
 * Whether a buyer's message is only a thank-you or an ok ("Thank you!",
 * "Ok thanks", "Sounds good"): up to 8 such words, nothing else. Pure.
 */
export function isPlainAcknowledgement(text) {
  const words = String(text || '').toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean);
  return words.length > 0 && words.length <= 8 && words.every((word) => ACK_WORDS.has(word));
}

/**
 * The Message query for one order's conversation: by order id (and legacy
 * order id), and by seller + buyer + item, which also finds a question asked
 * before buying (stored without an order id). Null when there is nothing to
 * match on.
 */
export function orderConversationQuery({ seller, orderIds = [], buyerUsername, itemId }) {
  const or = [];
  const ids = [...new Set(orderIds.map((id) => String(id || '').trim()).filter(Boolean))];
  if (ids.length) or.push({ orderId: { $in: ids } });
  if (seller && buyerUsername && itemId) or.push({ seller, buyerUsername, itemId: String(itemId) });
  return or.length ? { $or: or, sender: { $in: ['BUYER', 'SELLER'] } } : null;
}

/**
 * The buyer's unanswered message in an order's conversation, or null: their
 * latest message when nobody has replied since, unless it is only a "thanks"
 * or an "ok". Read from the synced messages, so a message eBay has but the
 * 10-minute inbox sync hasn't brought in yet isn't seen.
 *
 * @param {object} order - orderId, legacyOrderId, buyer.username, lineItems / itemNumber
 * @param {*} sellerId
 * @param {{ find: (query: object) => Promise<object[]>, patterns?: object }} deps -
 *   the messages matching a query, with sender, messageDate, subject and body;
 *   templatePatterns() of the remark templates
 */
export async function findUnansweredBuyerMessage(order, sellerId, { find, patterns = NO_PATTERNS }) {
  const query = orderConversationQuery({
    seller: sellerId,
    orderIds: [order?.orderId, order?.legacyOrderId],
    buyerUsername: order?.buyer?.username,
    itemId: order?.lineItems?.[0]?.legacyItemId || order?.itemNumber,
  });
  if (!query) return null;
  const waiting = buyerWaitingState(await find(query), patterns).lastBuyerMessage;
  return waiting && !isPlainAcknowledgement(waiting.body) ? waiting : null;
}
