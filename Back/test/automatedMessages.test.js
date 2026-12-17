import assert from 'node:assert/strict';
import test from 'node:test';
import {
  POLICY_MESSAGE_TEMPLATE,
  STATUS_TEMPLATE_NAME,
  WELCOME_TEMPLATE,
  buyerWaitingState,
  findUnansweredBuyerMessage,
  isAutomatedMessage,
  isPlainAcknowledgement,
  isSellerReply,
  isStatusTemplate,
  orderConversationQuery,
  templatePatterns,
} from '../src/lib/automatedMessages.js';

// The welcome and policy messages are stored as SELLER messages; counted as a
// reply, one sent right after the buyer wrote hid that buyer (232 times in 30
// days, Dec 2026). They are recognised by subject or by their opening words.

const welcome = WELCOME_TEMPLATE.replace('{BUYER_NAME}', 'Jo');
const msg = (sender, at, over = {}) => ({ sender, messageDate: new Date(at), subject: '', body: 'hi', ...over });

test('the app copies, by subject: welcome and policy', () => {
  assert.equal(isAutomatedMessage({ subject: 'Thanks for your order! #12-34567-89012', body: welcome }), true);
  assert.equal(isAutomatedMessage({ subject: 'Order Policy - #12-34567-89012', body: POLICY_MESSAGE_TEMPLATE }), true);
});

test("the copies synced back from eBay, by text alone (subject 'Message', line breaks collapsed)", () => {
  assert.equal(isAutomatedMessage({ subject: 'Message', body: welcome }), true);
  assert.equal(isAutomatedMessage({ subject: 'Message', body: welcome.replace(/\s+/g, ' ') }), true);
  assert.equal(isAutomatedMessage({ subject: 'Message', body: `  ${POLICY_MESSAGE_TEMPLATE.replace(/\s+/g, ' ')}` }), true);
  // A long name still matches; the first line is only skipped up to 80 characters.
  assert.equal(isAutomatedMessage({ body: WELCOME_TEMPLATE.replace('{BUYER_NAME}', 'Mary-Jane Watson-Parker') }), true);
});

test('a person\'s reply is not automated, even when it quotes the same words', () => {
  assert.equal(isAutomatedMessage({ subject: 'Re: Thanks for your order', body: 'Hi Jo, your order shipped today.' }), false);
  assert.equal(isAutomatedMessage({ body: 'Sorry for the wait. Thank you for your recent purchase! Tracking: 1Z999' }), false);
  assert.equal(isAutomatedMessage({}), false);
  assert.equal(isSellerReply(msg('SELLER', '2026-12-01', { body: 'We will ship it today.' })), true);
  assert.equal(isSellerReply(msg('SELLER', '2026-12-01', { body: welcome })), false);
  assert.equal(isSellerReply(msg('BUYER', '2026-12-01')), false);
});

test('waiting: a welcome or policy after the buyer wrote does not answer them; a person does', () => {
  const asked = msg('BUYER', '2026-12-10T10:00:00Z', { body: 'Can you change my address?' });
  const auto = msg('SELLER', '2026-12-10T10:20:00Z', { subject: 'Message', body: POLICY_MESSAGE_TEMPLATE });
  const state = buyerWaitingState([asked, auto]);
  assert.equal(state.waiting, true);
  assert.equal(state.lastBuyerMessage, asked);
  assert.equal(state.lastReplyAt, null);

  const replied = buyerWaitingState([asked, auto, msg('SELLER', '2026-12-10T11:00:00Z', { body: 'Done, updated.' })]);
  assert.equal(replied.waiting, false);
  assert.equal(replied.lastBuyerMessage, null);
  assert.deepEqual(replied.lastReplyAt, new Date('2026-12-10T11:00:00Z'));

  // A tie counts as replied, as everywhere else; no messages, nobody waiting.
  assert.equal(buyerWaitingState([msg('BUYER', '2026-12-10'), msg('SELLER', '2026-12-10')]).waiting, false);
  assert.equal(buyerWaitingState([]).waiting, false);
});

test('a plain thanks or ok asks nothing; anything more does', () => {
  for (const text of ['Thank you!', 'Ok thanks', 'thank you so much', 'Sounds good 👍', 'Will do, thanks', 'ok', 'Thx']) {
    assert.equal(isPlainAcknowledgement(text), true, text);
  }
  for (const text of ['Thank you. Can you change my address?', 'Ok perfect thank you quicker the better appreciate it', 'When will it ship?', '', null]) {
    assert.equal(isPlainAcknowledgement(text), false, String(text));
  }
});

test('the conversation query: order ids, and seller + buyer + item for a question asked before buying', () => {
  const q = orderConversationQuery({ seller: 'S1', orderIds: ['01-111', ' 111-222 ', '', '01-111'], buyerUsername: 'bob', itemId: 999 });
  assert.deepEqual(q, {
    $or: [{ orderId: { $in: ['01-111', '111-222'] } }, { seller: 'S1', buyerUsername: 'bob', itemId: '999' }],
    sender: { $in: ['BUYER', 'SELLER'] },
  });
  assert.equal(orderConversationQuery({ orderIds: [] }), null);
});

test('the unanswered message on an order: found, answered, or only a thanks', async () => {
  const order = { orderId: '01-111', buyer: { username: 'bob' }, lineItems: [{ legacyItemId: '999' }] };
  const asked = msg('BUYER', '2026-12-10T10:00:00Z', { body: 'If I order now, can it reach New York by Monday?' });
  let seen = null;
  const find = (messages) => async (query) => { seen = query; return messages; };

  assert.equal(await findUnansweredBuyerMessage(order, 'S1', { find: find([asked, msg('SELLER', '2026-12-10T10:05:00Z', { body: welcome })]) }), asked);
  assert.deepEqual(seen.$or[1], { seller: 'S1', buyerUsername: 'bob', itemId: '999' });
  assert.equal(await findUnansweredBuyerMessage(order, 'S1', { find: find([asked, msg('SELLER', '2026-12-10T11:00:00Z', { body: 'Yes, it will.' })]) }), null);
  assert.equal(await findUnansweredBuyerMessage(order, 'S1', { find: find([msg('BUYER', '2026-12-10', { body: 'Thank you!' })]) }), null);
  assert.equal(await findUnansweredBuyerMessage({}, null, { find: find([asked]) }), null);
});

// Remark templates: those that only report status are not a reply; those
// that answer the buyer still are. Recognised by text, also in eBay's copy.
const TEMPLATES = [
  { name: 'Shipped', text: 'Hi {{buyer_first_name}},\nYour order has been shipped.\nWe are still waiting for the tracking number from the warehouse and it will be updated shortly.' },
  { name: 'Delivered', text: 'Hello {{buyer_first_name}},\nWe hope your package was delivered successfully and that you\'re happy with your purchase.' },
  { name: 'Out For Delivery', text: 'Hello {{buyer_first_name}},\nWe hope you\'re doing well. Your package is out for delivery and should arrive today.' },
  { name: 'Cancelation Accepted', text: 'Hello {{buyer_first_name}},\nWe hope you\'re doing well. No worries at all. We have now accepted your cancellation request and a full refund has been processed.' },
  { name: 'Refund Message', text: 'Hello {{buyer_first_name}},\nThanks so much for your patience. A full refund has already been processed from our end.' },
];
const patterns = templatePatterns(TEMPLATES);

test('status templates are not a reply, as sent and as eBay sends them back', () => {
  for (const body of [
    'Hi Shawn, Your order has been shipped and expected to be delivered by 19 November 2026.',
    'Hello Jo,\n\nWe hope your package was delivered successfully and that you&apos;re happy with your purchase.',
    'Hello Bo, We hope you’re doing well. Your package is out for delivery and should arrive today.',
  ]) {
    assert.equal(isStatusTemplate(body, patterns), true, body);
    assert.equal(isSellerReply({ sender: 'SELLER', subject: 'Message', body }, patterns), false, body);
  }
});

test('templates that answer the buyer still count, even when they open like a status one', () => {
  for (const body of [
    'Hello Bo, We hope you’re doing well. No worries at all. We have now accepted your cancellation request and a full refund has been processed.',
    'Hello Migue, Thanks so much for your patience. A full refund has already been processed from our end.',
    'Hi Jo, sorry about that, I have updated the address for you.',
  ]) {
    assert.equal(isSellerReply({ sender: 'SELLER', subject: 'Regarding Order #1', body }, patterns), true, body);
  }
  // Without the templates loaded, nothing is taken for one.
  assert.equal(isSellerReply({ sender: 'SELLER', body: 'Hi Shawn, Your order has been shipped.' }), true);
});

test('the status names', () => {
  for (const name of ['Processing', 'Shipped', 'Shipping/ USPS or UPS', 'In-transit', 'Out For Delivery', 'Delivered & Feedback', 'Not Yet Shipped', 'Delayed', 'Late message', 'Alternative Cancelation Message', 'Street Address Confirmation']) {
    assert.equal(STATUS_TEMPLATE_NAME.test(name), true, name);
  }
  for (const name of ['Refund Message', 'Cancelation Accepted', 'Return Label Provided Via eBay', 'Partially Refunded', 'Late Delivery & Fake Tracking (INR)']) {
    assert.equal(STATUS_TEMPLATE_NAME.test(name), false, name);
  }
});

test('waiting: a Shipped template after the buyer asked does not answer them; a template filed under the buyer is ours', () => {
  const asked = msg('BUYER', '2026-12-10T10:00:00Z', { body: 'Please change my address to 12 Main St' });
  const shipped = msg('SELLER', '2026-12-10T12:00:00Z', { subject: 'Message', body: 'Hi Jo, Your order has been shipped and expected by Friday.' });
  assert.equal(buyerWaitingState([asked, shipped], patterns).waiting, true);
  const misfiled = msg('BUYER', '2026-12-10T13:00:00Z', { body: 'Hello Jo, We hope your package was delivered successfully and that you’re happy.' });
  const answered = msg('SELLER', '2026-12-10T11:00:00Z', { body: 'Done, the address is updated.' });
  assert.equal(buyerWaitingState([asked, answered, misfiled], patterns).waiting, false);
});
