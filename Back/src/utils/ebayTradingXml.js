/**
 * Shared pieces of hand-written eBay Trading API requests, so a fix to the
 * escaping or to ReviseInventoryStatus lands everywhere at once. Pure.
 */

/** Text safe inside an XML element or attribute. null/undefined -> ''. */
export function escapeXml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * A ReviseInventoryStatus request for one listing: its quantity, its price,
 * or both. Nothing else on the listing changes, and unlike
 * ReviseFixedPriceItem eBay doesn't re-check the rest of the listing.
 *
 * @param {{ token: string, itemId: string, quantity?: number, startPrice?: number, warningLevel?: 'Low'|'High' }} args
 */
export function buildReviseInventoryStatusXml({ token, itemId, quantity, startPrice, warningLevel }) {
  return buildReviseInventoryStatusManyXml({ token, items: [{ itemId, quantity, startPrice }], warningLevel });
}

/** eBay takes at most this many listings in one ReviseInventoryStatus call. */
export const REVISE_INVENTORY_STATUS_MAX_ITEMS = 4;

/**
 * A ReviseInventoryStatus request for up to 4 listings at once (one
 * InventoryStatus each), so a bulk change spends a quarter of the calls.
 *
 * @param {{ token: string, items: Array<{ itemId: string, quantity?: number, startPrice?: number }>, warningLevel?: 'Low'|'High' }} args
 */
export function buildReviseInventoryStatusManyXml({ token, items, warningLevel }) {
  if (!Array.isArray(items) || !items.length || items.length > REVISE_INVENTORY_STATUS_MAX_ITEMS) {
    throw new Error(`ReviseInventoryStatus takes 1 to ${REVISE_INVENTORY_STATUS_MAX_ITEMS} listings`);
  }
  const blocks = items.map(({ itemId, quantity, startPrice }) => {
    const fields = [`<ItemID>${escapeXml(itemId)}</ItemID>`];
    if (startPrice !== undefined && startPrice !== null) fields.push(`<StartPrice>${Number(startPrice).toFixed(2)}</StartPrice>`);
    if (quantity !== undefined && quantity !== null) fields.push(`<Quantity>${Number.parseInt(quantity, 10)}</Quantity>`);
    return `  <InventoryStatus>
    ${fields.join('\n    ')}
  </InventoryStatus>`;
  });
  return `<?xml version="1.0" encoding="utf-8"?>
<ReviseInventoryStatusRequest xmlns="urn:ebay:apis:eBLBaseComponents">
  <RequesterCredentials>
    <eBayAuthToken>${escapeXml(token)}</eBayAuthToken>
  </RequesterCredentials>
${warningLevel ? `  <ErrorLanguage>en_US</ErrorLanguage>\n  <WarningLevel>${warningLevel}</WarningLevel>\n` : ''}${blocks.join('\n')}
</ReviseInventoryStatusRequest>`;
}
