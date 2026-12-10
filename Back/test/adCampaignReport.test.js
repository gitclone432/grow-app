import assert from 'node:assert/strict';
import test from 'node:test';
import {
  pacificMidnight,
  reportDateTo,
  priorRange,
  parseReport,
  parseDailyReport,
  parseListingReport,
  ebayDayToYmd,
  reportDayBound,
} from '../src/utils/adCampaignReport.js';

// ─── Dates ───────────────────────────────────────────────────────────────────

test('pacificMidnight uses the offset in force at midnight across both DST changes', () => {
  // Spring forward 2026-03-08 at 2am: midnight is still PST
  assert.equal(pacificMidnight('2026-03-07'), '2026-03-07T00:00:00.000-08:00');
  assert.equal(pacificMidnight('2026-03-08'), '2026-03-08T00:00:00.000-08:00');
  assert.equal(pacificMidnight('2026-03-09'), '2026-03-09T00:00:00.000-07:00');
  // Fall back 2026-11-01 at 2am: midnight is still PDT
  assert.equal(pacificMidnight('2026-10-31'), '2026-10-31T00:00:00.000-07:00');
  assert.equal(pacificMidnight('2026-11-01'), '2026-11-01T00:00:00.000-07:00');
  assert.equal(pacificMidnight('2026-11-02'), '2026-11-02T00:00:00.000-08:00');
});

test('reportDateTo ends the range at the midnight after the last day', () => {
  assert.equal(reportDateTo('2026-10-31', '2026-11-17'), '2026-11-01T00:00:00.000-07:00');
  // Across a year end
  assert.equal(reportDateTo('2026-12-31', '2027-01-15'), '2027-01-01T00:00:00.000-08:00');
});

test('reportDateTo is capped at today\'s midnight', () => {
  assert.equal(reportDateTo('2026-11-17', '2026-11-17'), '2026-11-17T00:00:00.000-08:00');
  assert.equal(reportDateTo('2026-11-16', '2026-11-17'), '2026-11-17T00:00:00.000-08:00');
});

test('priorRange is the equal-length range ending the day before', () => {
  assert.deepEqual(priorRange('2026-10-01', '2026-10-31'), { from: '2026-08-31', to: '2026-09-30' });
  // Across a month end
  assert.deepEqual(priorRange('2026-03-01', '2026-03-07'), { from: '2026-02-22', to: '2026-02-28' });
  // Across a year end, single day
  assert.deepEqual(priorRange('2027-01-01', '2027-01-01'), { from: '2026-12-31', to: '2026-12-31' });
  // Across a DST change: still whole days
  assert.deepEqual(priorRange('2026-11-01', '2026-11-07'), { from: '2026-10-25', to: '2026-10-31' });
});

// ─── parseReport ─────────────────────────────────────────────────────────────

const CPS = { impressions: 'impressions', clicks: 'clicks', qtySold: 'sales', sales: 'sale_amount', adFees: 'ad_fees' };

test('parseReport sums per-listing rows into one row per campaign', () => {
  const text = [
    'campaign_id\tlisting_id\timpressions\tclicks\tsales\tsale_amount\tad_fees',
    '111\tA\t100\t3\t1\t25.50\t2.55',
    '111\tB\t50\t2\t0\t0\t0',
    '222\tC\t10\t0\t0\t0\t0',
  ].join('\n');
  const { data, missingColumns } = parseReport(text, CPS);
  assert.deepEqual(missingColumns, []);
  assert.deepEqual(data['111'], { impressions: 150, clicks: 5, qtySold: 1, sales: 25.5, adFees: 2.55 });
  assert.deepEqual(data['222'], { impressions: 10, clicks: 0, qtySold: 0, sales: 0, adFees: 0 });
});

test('parseReport finds the header below title lines', () => {
  const text = [
    'Campaign performance report',
    'Date range: 10/01/2026 - 10/31/2026',
    '',
    'campaign_id\timpressions\tclicks\tsales\tsale_amount\tad_fees',
    '111\t100\t3\t1\t25.50\t2.55',
  ].join('\r\n');
  const { data } = parseReport(text, CPS);
  assert.equal(data['111'].impressions, 100);
  assert.equal(data['111'].adFees, 2.55);
});

test('parseReport matches display-name headers and strips currency formatting', () => {
  // Reports are requested as TSV_GZIP, so thousands separators are safe in cells
  const text = [
    '﻿"Campaign ID"\t"Impressions"\t"Clicks"\t"Sales"\t"Sale Amount"\t"Ad Fees"',
    '"111"\t"1,234"\t"5"\t"2"\t"$1,050.00"\t"$105.00"',
  ].join('\n');
  const { data, missingColumns } = parseReport(text, CPS);
  assert.deepEqual(missingColumns, []);
  assert.deepEqual(data['111'], { impressions: 1234, clicks: 5, qtySold: 2, sales: 1050, adFees: 105 });
});

test('parseReport reports a missing metric column instead of a 0', () => {
  const text = [
    'campaign_id\timpressions\tclicks\tsales\tsale_amount',
    '111\t100\t3\t1\t25.50',
  ].join('\n');
  const { data, missingColumns } = parseReport(text, CPS);
  assert.deepEqual(missingColumns, ['adFees']);
  assert.equal(data['111'].impressions, 100);
});

test('parseReport throws when there is no campaign ID column', () => {
  const text = ['listing_id\timpressions', 'A\t100'].join('\n');
  assert.throws(() => parseReport(text, CPS), /no campaign ID column/);
});

test('parseReport throws when none of the requested metric columns exist', () => {
  const text = ['campaign_id\tsomething_else', '111\t5'].join('\n');
  assert.throws(() => parseReport(text, CPS), /none of the requested metric columns/);
});

test('parseReport treats an empty file as no activity', () => {
  assert.deepEqual(parseReport('', CPS), { data: {}, missingColumns: [] });
});

// ─── Daily reports ───────────────────────────────────────────────────────────

test('ebayDayToYmd reads eBay\'s day formats', () => {
  assert.equal(ebayDayToYmd('Oct 08, 2026'), '2026-10-08');
  assert.equal(ebayDayToYmd('Nov 1, 2026'), '2026-11-01');
  assert.equal(ebayDayToYmd('2026-12-31'), '2026-12-31');
  assert.equal(ebayDayToYmd('01/05/2027'), '2027-01-05');
  assert.equal(ebayDayToYmd('soon'), null);
});

test('reportDayBound is UTC-7 midnight all year', () => {
  assert.equal(reportDayBound('2026-07-01'), '2026-07-01T00:00:00.000-07:00');
  assert.equal(reportDayBound('2026-12-01'), '2026-12-01T00:00:00.000-07:00');
});

const CPC = {
  impressions: 'cpc_impressions', clicks: 'cpc_clicks', qtySold: 'cpc_attributed_sales',
  sales: 'cpc_sale_amount_listingsite_currency', adFees: 'cpc_ad_fees_listingsite_currency',
};

test('parseDailyReport keeps days apart, sums ad groups, and drops the day after the range', () => {
  // Real layout of CAMPAIGN_PERFORMANCE_SUMMARY_REPORT (Priority: by ad group too)
  const text = [
    'campaign_id\tad_group_id\tday\tcpc_impressions\tcpc_clicks\tcpc_attributed_sales\tcpc_sale_amount_listingsite_currency\tcpc_ad_fees_listingsite_currency\tchannels',
    '111\t1\tNov 02, 2026\t100\t2\t1\tUSD 20.00\tUSD 1.50\t',
    '111\t2\tNov 02, 2026\t50\t1\t0\tUSD 0.00\tUSD 0.50\t',
    '111\t1\tNov 03, 2026\t70\t0\t0\tUSD 0.00\tUSD 0.00\t',
    '111\t1\tNov 04, 2026\t\t0\t0\tUSD 0.00\tUSD 0.00\t',
  ].join('\n');
  const { data, missingColumns } = parseDailyReport(text, CPC, '2026-11-02', '2026-11-03');
  assert.deepEqual(missingColumns, []);
  assert.deepEqual(Object.keys(data['111']).sort(), ['2026-11-02', '2026-11-03']);
  assert.deepEqual(data['111']['2026-11-02'], { impressions: 150, clicks: 3, qtySold: 1, sales: 20, adFees: 2 });
  assert.equal(data['111']['2026-11-03'].impressions, 70);
});

test('parseDailyReport throws without a day column or on an unreadable day', () => {
  assert.throws(() => parseDailyReport('campaign_id\tcpc_clicks\n111\t1', CPC), /no day column/);
  assert.throws(() => parseDailyReport('campaign_id\tday\tcpc_clicks\n111\tsoon\t1', CPC), /unknown day/);
});

// ─── Per-listing reports ─────────────────────────────────────────────────────

test('parseListingReport sums rows of the same listing (e.g. two ad groups)', () => {
  const text = [
    'campaign_id\tad_group_id\tlisting_id\tcpc_impressions\tcpc_clicks',
    '1\t10\t111\t100\t4',
    '1\t20\t111\t50\t1',
    '1\t10\t222\t7\t0',
  ].join('\n');
  const { data, missingColumns } = parseListingReport(text, { impressions: 'cpc_impressions', clicks: 'cpc_clicks' });
  assert.deepEqual(Object.keys(data).sort(), ['111', '222']);
  assert.equal(data['111'].impressions, 150);
  assert.equal(data['111'].clicks, 5);
  assert.equal(data['222'].impressions, 7);
  assert.deepEqual(missingColumns, []);
});

test('parseListingReport throws when there is no listing_id column', () => {
  const text = 'campaign_id\tcpc_clicks\n1\t4';
  assert.throws(() => parseListingReport(text, { clicks: 'cpc_clicks' }), /no listing ID column/);
});
