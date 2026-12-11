// Pure rules for software expenses (no database access), so they can be unit tested

export const CURRENCIES = ['INR', 'USD'];
export const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

// 'YYYY-MM-DD' -> UTC midnight, or null. Rejects dates like 2026-02-31 that JS would roll over.
export function parseDay(value) {
    const day = String(value || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
    const date = new Date(`${day}T00:00:00.000Z`);
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== day) return null;
    return date;
}

export const isYearMonth = (value) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(value || ''));

// Half-open range: date >= $gte and date < $lt
export function monthRange(yearMonth) {
    const [year, month] = yearMonth.split('-').map(Number);
    return { $gte: new Date(Date.UTC(year, month - 1, 1)), $lt: new Date(Date.UTC(year, month, 1)) };
}

export const toInr = (amount, rate) => round2(amount * (rate ?? 1));

// A from/to range takes priority over the month
export function buildDateFilter({ month, from, to } = {}) {
    const start = parseDay(from);
    const end = parseDay(to);
    if (start || end) {
        const range = {};
        if (start) range.$gte = start;
        if (end) range.$lt = new Date(end.getTime() + 86400000);
        return range;
    }
    return isYearMonth(month) ? monthRange(month) : null;
}
