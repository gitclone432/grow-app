// Who did each step of an eBay return, read from the return's eBay history
// (rawDetail.detail.responseHistory, saved by enrichReturnFromEbayApisV2).
//
// History entries look like { activity, author, fromState, toState, creationDate }.
// Activities seen on our returns: BUYER_CREATE_RETURN, SELLER_APPROVE_REQUEST,
// EBAY_RULE_AUTO_APPROVE, SELLER_DECLINE_REQUEST, BUYER_CLOSE_RETURN, SELLER_PROVIDE_LABEL,
// SELLER_PROVIDE_RMA, NOTIFIED_SHIPPED, NOTIFIED_DELIVERED, SELLER_ISSUE_REFUND,
// SYSTEM_INITIATED_REFUND, NOTIFY_UPDATE_REFUND_STATUS, TIME_OUT_FOR_SHIPPING_SYSTEM_CLOSE.

const PAST_LABEL_STATES = new Set([
  'ITEM_READY_TO_SHIP', 'ITEM_SHIPPED', 'ITEM_DELIVERED', 'REFUND_INITIATED', 'REFUND_FAILED',
]);

function historyOf(doc) {
  const list = doc?.rawDetail?.detail?.responseHistory;
  if (!Array.isArray(list)) return [];
  return [...list].sort((a, b) => {
    const ta = new Date(a?.creationDate?.value || a?.creationDate || 0).getTime();
    const tb = new Date(b?.creationDate?.value || b?.creationDate || 0).getTime();
    return ta - tb;
  });
}

export function hasReturnHistory(doc) {
  return historyOf(doc).length > 0;
}

// History is current when it was saved at the state the return is in now.
export function isReturnHistoryCurrent(doc) {
  return hasReturnHistory(doc) && doc?.rawDetail?.summary?.state === doc?.returnStatus;
}

export function isEscalatedReturnDoc(doc) {
  return String(doc?.ebayReturnStatus || doc?.rawData?.status || '').toUpperCase() === 'ESCALATED';
}

// decision: us | ebay | declined | buyer_closed | waiting | other
// label:    us | ebay | buyer | unknown | waiting | not_reached
// refund:   us | ebay | none
// refundTiming (only when refund is us/ebay): in_transit | after_delivery | other
export function classifyReturnActivity(doc) {
  const history = historyOf(doc);
  const state = String(doc?.returnStatus || '').toUpperCase();
  const has = (activity) => history.some((h) => h?.activity === activity);

  let decision = 'other';
  for (const h of history) {
    if (h?.activity === 'SELLER_APPROVE_REQUEST') { decision = 'us'; break; }
    if (h?.activity === 'EBAY_RULE_AUTO_APPROVE') { decision = 'ebay'; break; }
    if (h?.activity === 'SELLER_DECLINE_REQUEST') { decision = 'declined'; break; }
    if (h?.activity === 'BUYER_CLOSE_RETURN') { decision = 'buyer_closed'; break; }
  }
  if (decision === 'other' && state === 'RETURN_REQUESTED') decision = 'waiting';

  // eBay's label shows up as an auto-approve straight to ITEM_READY_TO_SHIP, or as eBay
  // emailing / the buyer printing an eBay label. payee BUYER means the buyer paid the return
  // postage, i.e. shipped on their own label (seen on RMA returns).
  const payee = String(doc?.rawDetail?.detail?.returnShipmentInfo?.payee || '').toUpperCase();
  const ebayLabel = history.some((h) => h?.activity === 'EBAY_RULE_AUTO_APPROVE' && h?.toState === 'ITEM_READY_TO_SHIP')
    || has('EMAIL_SHIPPING_LABEL')
    || has('BUYER_PRINT_SHIPPING_LABEL');
  const pastLabelStep = history.some((h) => PAST_LABEL_STATES.has(h?.toState)) || PAST_LABEL_STATES.has(state);

  let label = 'not_reached';
  if (has('SELLER_PROVIDE_LABEL')) {
    label = 'us';
  } else if (payee === 'BUYER' && pastLabelStep) {
    label = 'buyer';
  } else if (ebayLabel) {
    label = 'ebay';
  } else if (has('BUYER_PROVIDE_TRACKING_INFO')) {
    label = 'buyer';
  } else if (pastLabelStep) {
    label = 'unknown';
  } else if (state === 'RETURN_LABEL_PENDING') {
    label = 'waiting';
  }

  let refund = 'none';
  let refundEvent = null;
  for (const h of history) {
    if (h?.activity === 'SELLER_ISSUE_REFUND') { refund = 'us'; refundEvent = h; break; }
    if (h?.activity === 'SYSTEM_INITIATED_REFUND') { refund = 'ebay'; refundEvent = h; break; }
  }
  let refundTiming = null;
  if (refundEvent) {
    if (refundEvent.fromState === 'ITEM_SHIPPED') refundTiming = 'in_transit';
    else if (refundEvent.fromState === 'ITEM_DELIVERED') refundTiming = 'after_delivery';
    else refundTiming = 'other';
  }

  return { decision, label, refund, refundTiming, escalated: isEscalatedReturnDoc(doc) };
}

function emptyCounts() {
  return {
    returns: 0,
    decision: { us: 0, ebay: 0, declined: 0, buyer_closed: 0, waiting: 0, other: 0 },
    label: { us: 0, ebay: 0, buyer: 0, unknown: 0, waiting: 0, not_reached: 0 },
    refund: { us: 0, ebay: 0, none: 0 },
    refundTiming: { in_transit: 0, after_delivery: 0, other: 0 },
    escalated: 0,
  };
}

function addTo(counts, c) {
  counts.returns += 1;
  counts.decision[c.decision] += 1;
  counts.label[c.label] += 1;
  counts.refund[c.refund] += 1;
  if (c.refundTiming) counts.refundTiming[c.refundTiming] += 1;
  if (c.escalated) counts.escalated += 1;
}

// docs need: returnId, orderId, legacyOrderId, creationDate, seller (id), sellerName, returnStatus, ebayReturnStatus, rawData.status,
// rawDetail.summary.state, rawDetail.detail.responseHistory, rawDetail.detail.returnShipmentInfo.payee.
// Only returns with current history are counted; coverage says how many that is.
export function summarizeReturnActivity(docs) {
  const totals = emptyCounts();
  const bySeller = new Map();
  // One short row per counted return, so the dialog can list the returns behind any number.
  const rows = [];
  let withHistory = 0;
  let current = 0;

  for (const doc of docs) {
    if (hasReturnHistory(doc)) withHistory += 1;
    if (!isReturnHistoryCurrent(doc)) continue;
    current += 1;
    const c = classifyReturnActivity(doc);
    addTo(totals, c);
    const key = String(doc.seller || '');
    if (!bySeller.has(key)) bySeller.set(key, { sellerId: key, sellerName: doc.sellerName || '', ...emptyCounts() });
    addTo(bySeller.get(key), c);
    rows.push({
      returnId: doc.returnId || '',
      orderId: doc.orderId || doc.legacyOrderId || '',
      sellerId: key,
      sellerName: doc.sellerName || '',
      status: c.escalated ? 'ESCALATED' : (doc.returnStatus || ''),
      creationDate: doc.creationDate || null,
      ...c,
    });
  }
  rows.sort((a, b) => new Date(b.creationDate || 0) - new Date(a.creationDate || 0));

  return {
    coverage: { total: docs.length, withHistory, current },
    totals,
    sellers: [...bySeller.values()].sort((a, b) => b.returns - a.returns),
    rows,
  };
}
