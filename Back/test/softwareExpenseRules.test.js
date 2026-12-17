import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDay, isYearMonth, monthRange, toInr, buildDateFilter } from '../src/utils/softwareExpenseRules.js';

test('parseDay rejects dates that do not exist', () => {
    assert.equal(parseDay('2026-02-31'), null);
    assert.equal(parseDay('2026-04-31'), null);
    assert.equal(parseDay('2026-2-1'), null);
    assert.equal(parseDay(undefined), null);
    assert.equal(parseDay('2028-02-29').toISOString(), '2028-02-29T00:00:00.000Z');
});

test('month range crosses the year boundary', () => {
    assert.equal(monthRange('2026-12').$lt.toISOString(), '2027-01-01T00:00:00.000Z');
    assert.equal(isYearMonth('2026-13'), false);
});

test('USD converts at the rate and rounds to paise; INR is unchanged', () => {
    assert.equal(toInr(19.99, 92.58), 1850.67);
    assert.equal(toInr(500, null), 500);
});

test('a date range takes priority over the month and includes the end day', () => {
    const range = buildDateFilter({ month: '2026-12', from: '2026-01-05', to: '2026-01-05' });
    assert.equal(range.$gte.toISOString(), '2026-01-05T00:00:00.000Z');
    assert.equal(range.$lt.toISOString(), '2026-01-06T00:00:00.000Z');
    assert.equal(buildDateFilter({}), null);
});
