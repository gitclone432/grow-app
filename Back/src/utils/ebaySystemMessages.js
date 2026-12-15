/** Pure helpers for messages sent by eBay itself (no database or network). */

export const MESSAGE_CATEGORIES = ['action', 'update', 'payout', 'other'];

// Checked in order against real eBay titles; the first match wins. Titles that
// match nothing are 'other', so a message with new wording is still listed.
const RULES = [
  // Must come first: these contain words the action rules look for
  ['update', /\bcase\b.*(is|has been) (now )?closed|final decision|decision on your appeal|new outcome/],
  ['update', /request .*(is|was|has been) closed|cancellation has been closed/],
  ['action', /on hold due to|payouts? (are|is) (temporarily )?on hold/],
  ['action', /wants to cancel|cancellation .*pending your update/],
  ['action', /opened an item not received|new return request|payment dispute filed/],
  ['action', /^reminder, please (resolve|respond)|^action required/],
  ['action', /^return .*: (item delivered|issue refund)/],
  ['action', /sent you a message: request/],
  ['action', /we (hid|removed) some of your listings/],
  ['action', /new device is using your account|canceled a sale for your security/],
  ['action', /high item not (as described|received) rates|store will be closed/],
  ['action', /buyer sent a new offer/],
  ['payout', /sent your payout|statement summary is ready/],
  ['update', /^return |return is complete|accepted a return|closed your buyer's return|has been shipped/],
  ['update', /successfully cancell?ed|has been refunded|processing your refund|order update|update on your recent sale/],
  ['update', /^outcome for payment|\bcase\b.*#|^re: .*sr#/],
  ['update', /offer you received has been retracted|counteroffer submitted/],
];

export function categorizeTitle(title) {
  const text = String(title || '').trim().replace(/[‘’]/g, "'").replace(/\s+/g, ' ').toLowerCase();
  return RULES.find(([, pattern]) => pattern.test(text))?.[0] ?? 'other';
}

/** eBay conversation summary -> stored header fields; null when unusable. */
export function mapConversation(conversation) {
  const receivedAt = new Date(conversation?.createdDate ?? NaN);
  if (!conversation?.conversationId || Number.isNaN(receivedAt.getTime())) return null;
  const title = String(conversation.conversationTitle || '').trim();
  return {
    conversationId: String(conversation.conversationId),
    title,
    category: categorizeTitle(title),
    receivedAt,
    itemId: conversation.referenceType === 'LISTING' && conversation.referenceId
      ? String(conversation.referenceId)
      : '',
    ebayUnread: Number(conversation.unreadCount) > 0,
  };
}

/**
 * Messages received from `start` to `end`. eBay ignores start_time/end_time
 * for FROM_EBAY conversations but lists them newest first, so this pages back
 * until it passes `start`. fetchPage(offset) returns eBay's response body.
 */
export async function collectInRange(fetchPage, start, end, pageSize) {
  const found = [];
  for (let offset = 0; ; offset += pageSize) {
    const page = await fetchPage(offset);
    const raw = page?.conversations ?? [];
    const messages = raw.map(mapConversation).filter(Boolean);
    found.push(...messages.filter((m) => m.receivedAt >= start && m.receivedAt <= end));
    const passedStart = messages.length > 0 && messages.every((m) => m.receivedAt < start);
    if (!raw.length || passedStart || offset + pageSize >= (page.total ?? 0)) return found;
  }
}
