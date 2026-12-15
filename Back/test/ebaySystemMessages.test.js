import assert from 'node:assert/strict';
import test from 'node:test';
import { categorizeTitle, collectInRange, mapConversation } from '../src/utils/ebaySystemMessages.js';

test('categorizeTitle sorts real eBay titles', () => {
  const expected = {
    action: [
      '    Your funds are on hold due to a request',
      'Your payouts are temporarily on hold',
      'A buyer wants to cancel an order',
      'Cancellation for order 12-34567-89012 is pending your update',
      'Your buyer opened an item not received request: Request #5392465971',
      '    You’ve got a new return request 5336231058',
      'Payment dispute filed: Dispute #5012345678',
      'Reminder, please resolve this item not received request by Jul 5, 2026: Request #5392465971',
      'Return 5336231058: Item delivered',
      'Return 5336231058: Issue refund',
      'some-buyer sent you a message: Request #5392465971',
      'We removed some of your listings: Counterfeit policy',
      'Action required: Add FCC IDs to your listings',
      'A new device is using your account',
    ],
    update: [
      'Case # 5392465971 This case has been closed.',
      'Case #5392465971: Your case is on hold',
      'Case #5392465971: We’re reviewing the buyer’s return',
      'Request #5392465971 was closed by the buyer',
      'Return 5336231058: Return approved',
      'Return 5336231058: Refund issued',
      'You successfully canceled an order',
      'Order 12-34567-89012 has been refunded',
      'We\'ve closed your buyer\'s return',
      'An order update',
    ],
    payout: ['We sent your payout', 'Your November statement summary is ready'],
    other: ['Home and garden webinar', 'Updates to our User Privacy Notice 2026', ''],
  };
  for (const [category, titles] of Object.entries(expected)) {
    for (const title of titles) assert.equal(categorizeTitle(title), category, title);
  }
});

test('mapConversation keeps the listing id and rejects unusable rows', () => {
  const row = mapConversation({
    conversationId: 1, conversationTitle: ' We sent your payout ', createdDate: '2026-12-14T11:33:51.000Z',
    unreadCount: 1, referenceType: 'LISTING', referenceId: '99',
  });
  assert.equal(row.title, 'We sent your payout');
  assert.equal(row.itemId, '99');
  assert.equal(row.ebayUnread, true);
  assert.equal(mapConversation({ conversationId: 1 }), null);
});

test('collectInRange keeps only the range and stops once past its start', async () => {
  // 10 messages, one a day, newest first
  const all = Array.from({ length: 10 }, (_, i) => ({
    conversationId: String(i), createdDate: new Date(Date.UTC(2026, 11, 10 - i)).toISOString(),
  }));
  const offsets = [];
  const fetchPage = async (offset) => {
    offsets.push(offset);
    return { total: all.length, conversations: all.slice(offset, offset + 2) };
  };
  const found = await collectInRange(fetchPage, new Date('2026-12-06'), new Date('2026-12-08'), 2);
  assert.deepEqual(found.map((m) => m.receivedAt.getUTCDate()), [8, 7, 6]);
  assert.deepEqual(offsets, [0, 2, 4, 6]);
});
