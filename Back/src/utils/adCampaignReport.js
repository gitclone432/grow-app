/**
 * Pure helpers for the Ad Campaigns page (routes/adCampaigns.js): report
 * date bounds in Seller Hub's Pacific day, the prior comparison period, and
 * parsing eBay's campaign performance report file.
 *
 * Kept free of DB / eBay imports so they can be unit tested
 * (test/adCampaignReport.test.js).
 */

import { zonedMidnightUtc, nextDateStr, PRECHECK_STATS_TIMEZONE } from './precheckDates.js';

// Seller Hub reports by the Pacific day
export const REPORT_TZ = PRECHECK_STATS_TIMEZONE;

const DAY_MS = 24 * 60 * 60 * 1000;
const ymdToUtc = (s) => Date.parse(`${s}T00:00:00Z`);
const utcToYmd = (ms) => new Date(ms).toISOString().slice(0, 10);
const pad2 = (n) => String(n).padStart(2, '0');

// Today's date in Pacific Time (Seller Hub's reporting day)
export const todayPacific = () => new Intl.DateTimeFormat('en-CA', { timeZone: REPORT_TZ }).format(new Date());

// "2026-10-01" -> "2026-10-01T00:00:00.000-07:00": Pacific midnight written
// with the offset in force at that midnight. The DST handling is the shared
// zonedMidnightUtc helper; this only formats its result.
export function pacificMidnight(ymd) {
  const offsetMin = Math.round((ymdToUtc(ymd) - zonedMidnightUtc(ymd, REPORT_TZ).getTime()) / 60000);
  const abs = Math.abs(offsetMin);
  return `${ymd}T00:00:00.000${offsetMin < 0 ? '-' : '+'}${pad2(Math.floor(abs / 60))}:${pad2(abs % 60)}`;
}

// eBay's dateTo is the END of the range: midnight at the start of `to` would
// leave out the whole last day. Use the midnight after it, capped at today's
// midnight (eBay rejects future times; today is still incomplete anyway).
export function reportDateTo(to, today = todayPacific()) {
  const next = nextDateStr(to);
  return pacificMidnight(next > today ? today : next);
}

// The equal-length range ending the day before `from`
export function priorRange(from, to) {
  const days = Math.round((ymdToUtc(to) - ymdToUtc(from)) / DAY_MS) + 1;
  const priorTo = ymdToUtc(from) - DAY_MS;
  return { from: utcToYmd(priorTo - (days - 1) * DAY_MS), to: utcToYmd(priorTo) };
}

export function emptyMetrics() {
  return { impressions: 0, clicks: 0, qtySold: 0, sales: 0, adFees: 0 };
}

const normalize = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const toNumber = (s) => {
  const n = parseFloat(String(s ?? '').replace(/[^0-9.\-]/g, ''));
  return Number.isFinite(n) ? n : 0;
};
const sepOf = (line) => (line.includes('\t') ? '\t' : ',');
const splitLine = (line, sep) => line.split(sep).map((v) => v.trim().replace(/^"|"$/g, ''));

// TSV/CSV text -> { data, missingColumns }
//   data: { [campaignId]: { impressions, clicks, qtySold, sales, adFees } }
//   missingColumns: requested metrics with no column in the file
// `chosen` maps our metric names to the eBay metric keys requested.
// The header is the first line with a campaign id column (eBay may put
// title lines above it). Columns match the metric key ignoring case and
// punctuation, so "Ad Fees" matches ad_fees. A file without a campaign id
// column, or with none of the requested metric columns, throws, so a report
// that could not be read shows as an error, never as zeros. Per-listing rows
// (General campaigns are reported by campaign_id + listing_id) are summed
// into one row per campaign.
// Shared by parseReport and parseDailyReport: header, columns, data rows.
// Returns null for an empty file.
function readReport(text, chosen) {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) return null; // empty file: no activity

  const headerIdx = lines.findIndex((l) => splitLine(l, sepOf(l)).map(normalize).includes('campaignid'));
  if (headerIdx < 0) {
    throw new Error(`Could not read eBay's report: no campaign ID column (first line: "${lines[0].slice(0, 120)}")`);
  }
  const sep = sepOf(lines[headerIdx]);
  const header = splitLine(lines[headerIdx], sep).map(normalize);

  const cols = Object.fromEntries(Object.keys(chosen).map((m) => [m, header.indexOf(normalize(chosen[m]))]));
  const missingColumns = Object.keys(cols).filter((m) => cols[m] < 0);
  if (missingColumns.length) {
    console.warn(`[AdCampaigns] report has no column for ${missingColumns.join(', ')}; header: ${lines[headerIdx]}`);
  }
  if (missingColumns.length === Object.keys(cols).length) {
    throw new Error(`Could not read eBay's report: none of the requested metric columns found (header: "${lines[headerIdx].slice(0, 200)}")`);
  }
  return {
    header,
    headerLine: lines[headerIdx],
    idCol: header.indexOf('campaignid'),
    cols,
    missingColumns,
    rows: lines.slice(headerIdx + 1).map((line) => splitLine(line, sep)),
  };
}

function addRow(target, cols, cells) {
  for (const [metric, col] of Object.entries(cols)) {
    if (col >= 0) target[metric] += toNumber(cells[col]);
  }
}

export function parseReport(text, chosen) {
  const r = readReport(text, chosen);
  if (!r) return { data: {}, missingColumns: [] };
  const data = {};
  for (const cells of r.rows) {
    const id = cells[r.idCol];
    if (!id) continue;
    addRow(data[id] || (data[id] = emptyMetrics()), r.cols, cells);
  }
  return { data, missingColumns: r.missingColumns };
}

// Report broken down by listing (campaign_id + listing_id, optionally ad
// group) -> { data: { [listingId]: metrics }, missingColumns }. Rows of the
// same listing (e.g. one per ad group) are summed.
export function parseListingReport(text, chosen) {
  const r = readReport(text, chosen);
  if (!r) return { data: {}, missingColumns: [] };
  const listingCol = r.header.indexOf('listingid');
  if (listingCol < 0) throw new Error(`Could not read eBay's report: no listing ID column (header: "${r.headerLine.slice(0, 200)}")`);
  const data = {};
  for (const cells of r.rows) {
    const id = cells[listingCol];
    if (!id) continue;
    addRow(data[id] || (data[id] = emptyMetrics()), r.cols, cells);
  }
  return { data, missingColumns: r.missingColumns };
}

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

// eBay's `day` cell -> 'YYYY-MM-DD'. eBay writes "Oct 08, 2026"; ISO dates
// and MM/DD/YYYY are accepted too. null when it cannot be read.
export function ebayDayToYmd(s) {
  const v = String(s || '').trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})$/.exec(v);
  if (m && MONTHS[m[1].toLowerCase()]) return `${m[3]}-${pad2(MONTHS[m[1].toLowerCase()])}-${pad2(m[2])}`;
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(v);
  if (m) return `${m[3]}-${pad2(m[1])}-${pad2(m[2])}`;
  return null;
}

// eBay buckets report days at a fixed UTC-7 all year (checked against live
// reports: with Pacific-standard-time bounds in winter, a report gains an
// extra partial day). Requests aligned to these bounds get whole days.
export const reportDayBound = (ymd) => `${ymd}T00:00:00.000-07:00`;

// Report broken down by campaign and day ->
//   { data: { [campaignId]: { [YYYY-MM-DD]: metrics } }, missingColumns }
// Rows of other dimensions (e.g. ad groups) are summed per campaign + day.
// Only days in [from, to] are kept: eBay adds a row for the day after the
// range (empty when the bounds are reportDayBound).
export function parseDailyReport(text, chosen, from, to) {
  const r = readReport(text, chosen);
  if (!r) return { data: {}, missingColumns: [] };
  const dayCol = r.header.indexOf('day');
  if (dayCol < 0) throw new Error(`Could not read eBay's report: no day column (header: "${r.headerLine.slice(0, 200)}")`);
  const data = {};
  for (const cells of r.rows) {
    const id = cells[r.idCol];
    const day = ebayDayToYmd(cells[dayCol]);
    if (!id) continue;
    if (!day) throw new Error(`Could not read eBay's report: unknown day "${cells[dayCol]}"`);
    if ((from && day < from) || (to && day > to)) continue;
    const days = data[id] || (data[id] = {});
    addRow(days[day] || (days[day] = emptyMetrics()), r.cols, cells);
  }
  return { data, missingColumns: r.missingColumns };
}
