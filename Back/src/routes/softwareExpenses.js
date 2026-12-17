import express from 'express';
import mongoose from 'mongoose';
import SoftwareExpense from '../models/SoftwareExpense.js';
import SoftwareExpenseName from '../models/SoftwareExpenseName.js';
import SoftwareExpenseRate from '../models/SoftwareExpenseRate.js';
import SoftwareExpenseLog from '../models/SoftwareExpenseLog.js';
import User from '../models/User.js';
import { requireAuth, requirePageAccess } from '../middleware/auth.js';
import {
    CURRENCIES, round2, parseDay, isYearMonth, monthRange, toInr, buildDateFilter,
} from '../utils/softwareExpenseRules.js';

function httpError(status, message) {
    return Object.assign(new Error(message), { status });
}

const handle = (fn) => async (req, res) => {
    try {
        await fn(req, res);
    } catch (err) {
        if (err.code === 11000) return res.status(409).json({ error: 'Someone else just saved the same entry. Try again.' });
        if (err.name === 'CastError') return res.status(400).json({ error: 'Invalid id' });
        res.status(err.status || 500).json({ error: err.message });
    }
};

async function record(req, action, summary, before = null, after = null) {
    try {
        const userId = req.user?.userId || '';
        const user = mongoose.isValidObjectId(userId) ? await User.findById(userId).select('username').lean() : null;
        await SoftwareExpenseLog.create({ action, summary, userId, userName: user?.username || '', before, after });
    } catch (err) {
        // The change itself already succeeded, so don't report it as failed
        console.error('[software-expenses] could not write history:', err.message);
    }
}

// Entries saved before names were linked by id stored the name as text
let legacyMigration = null;
function migrateLegacyNames() {
    legacyMigration ||= (async () => {
        const legacy = { nameId: { $exists: false }, name: { $type: 'string' } };
        for (const name of await SoftwareExpense.collection.distinct('name', legacy)) {
            const doc = await SoftwareExpenseName.findOneAndUpdate({ name }, {}, { upsert: true, new: true });
            await SoftwareExpense.collection.updateMany(
                { ...legacy, name },
                { $set: { nameId: doc._id }, $unset: { name: '' } }
            );
        }
    })().catch((err) => {
        legacyMigration = null;
        throw err;
    });
    return legacyMigration;
}

function cleanName(value) {
    const name = String(value || '').trim();
    if (!name) throw httpError(400, 'Name is required');
    return name;
}

async function assertNameFree(name, exceptId) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const clash = await SoftwareExpenseName.findOne({
        name: { $regex: `^${escaped}$`, $options: 'i' },
        ...(exceptId ? { _id: { $ne: exceptId } } : {}),
    });
    if (clash) throw httpError(409, `"${clash.name}" already exists`);
}

// Validates everything before anything is written. `newRate` is only used when the month has no rate.
async function buildPayload(body = {}) {
    const date = parseDay(body.date);
    if (!date) throw httpError(400, 'A valid date is required');

    const name = mongoose.isValidObjectId(body.nameId) ? await SoftwareExpenseName.findById(body.nameId).lean() : null;
    if (!name) throw httpError(400, 'Choose a name from the list');

    const { currency } = body;
    if (!CURRENCIES.includes(currency)) throw httpError(400, 'Currency must be INR or USD');

    const amount = round2(Number(body.amount));
    if (!Number.isFinite(amount) || amount <= 0) throw httpError(400, 'Amount must be more than 0');

    const yearMonth = body.date.slice(0, 7);
    let rate = null;
    let rateToCreate = null;
    if (currency === 'USD') {
        const saved = await SoftwareExpenseRate.findOne({ yearMonth }).lean();
        const offered = Number(body.newRate);
        const hasOffer = Number.isFinite(offered) && offered > 0;
        if (saved && hasOffer && saved.rate !== offered) {
            throw httpError(409, `A rate of ₹${saved.rate} was already set for ${yearMonth}. Check the amount and save again.`);
        }
        if (!saved && !hasOffer) throw httpError(400, `Set the USD rate for ${yearMonth} first`);
        rate = saved ? saved.rate : offered;
        if (!saved) rateToCreate = { yearMonth, rate };
    }

    return {
        nameText: name.name,
        rateToCreate,
        doc: {
            date,
            nameId: name._id,
            currency,
            amount,
            rate,
            amountInr: toInr(amount, rate),
            remark: String(body.remark || '').trim(),
        },
    };
}

// Saves a missing month rate together with the expense, and undoes it if the expense fails
async function saveWithRate(req, rateToCreate, write) {
    let createdRate = false;
    if (rateToCreate) {
        const { yearMonth, rate } = rateToCreate;
        // $setOnInsert never overwrites a rate someone else saved in the meantime
        const result = await SoftwareExpenseRate.updateOne({ yearMonth }, { $setOnInsert: { rate } }, { upsert: true });
        createdRate = result.upsertedCount > 0;
        if (!createdRate) throw httpError(409, `A rate was just set for ${yearMonth}. Save again.`);
    }
    try {
        const saved = await write();
        if (createdRate) {
            await record(req, 'rate.set', `Set ${rateToCreate.yearMonth} rate to ₹${rateToCreate.rate}`, null, rateToCreate);
        }
        return saved;
    } catch (err) {
        if (createdRate) await SoftwareExpenseRate.deleteOne({ yearMonth: rateToCreate.yearMonth });
        throw err;
    }
}

const describe = (doc, name) => `${name}, ${doc.currency} ${doc.amount}, ${doc.date.toISOString().slice(0, 10)}`;

function buildListFilter(query) {
    const filter = {};
    const date = buildDateFilter(query);
    if (date) filter.date = date;
    if (mongoose.isValidObjectId(query.nameId)) filter.nameId = new mongoose.Types.ObjectId(String(query.nameId));
    if (CURRENCIES.includes(query.currency)) filter.currency = query.currency;
    return filter;
}

async function totalsFor(match) {
    const [row] = await SoftwareExpense.aggregate([
        { $match: match },
        {
            $group: {
                _id: null,
                count: { $sum: 1 },
                inr: { $sum: '$amountInr' },
                usd: { $sum: { $cond: [{ $eq: ['$currency', 'USD'] }, '$amount', 0] } },
                usdInr: { $sum: { $cond: [{ $eq: ['$currency', 'USD'] }, '$amountInr', 0] } },
            },
        },
    ]);
    return { count: row?.count || 0, inr: round2(row?.inr || 0), usd: round2(row?.usd || 0), usdInr: round2(row?.usdInr || 0) };
}

const withName = ({ nameId, ...row }) => ({ ...row, nameId: nameId?._id || null, name: nameId?.name || 'Unknown' });

const findRows = (filter) => SoftwareExpense.find(filter).sort({ date: -1, createdAt: -1 }).populate('nameId', 'name');

export const softwareExpenseHandlers = express.Router();
const router = softwareExpenseHandlers;

router.get('/', handle(async (req, res) => {
    await migrateLegacyNames();
    const filter = buildListFilter(req.query);
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 25, 1), 100);
    const page = Math.max(parseInt(req.query.page, 10) || 0, 0);
    const year = /^\d{4}$/.test(req.query.year) ? Number(req.query.year) : new Date().getFullYear();

    const [totals, yearTotals, allTotals, byName, names, rates] = await Promise.all([
        totalsFor(filter),
        totalsFor({ date: { $gte: new Date(Date.UTC(year, 0, 1)), $lt: new Date(Date.UTC(year + 1, 0, 1)) } }),
        totalsFor({}),
        SoftwareExpense.aggregate([
            { $match: filter },
            { $group: { _id: '$nameId', total: { $sum: '$amountInr' }, count: { $sum: 1 } } },
            { $sort: { total: -1 } },
        ]),
        SoftwareExpenseName.find().sort({ name: 1 }).lean(),
        SoftwareExpenseRate.find().sort({ yearMonth: 1 }).lean(),
    ]);
    // Deleting the last row of the last page must not leave an empty page
    const safePage = Math.min(page, Math.max(0, Math.ceil(totals.count / limit) - 1));
    const rows = await findRows(filter).skip(safePage * limit).limit(limit).lean();
    const nameById = new Map(names.map((n) => [String(n._id), n.name]));

    res.json({
        expenses: rows.map(withName),
        page: safePage,
        totals,
        yearTotals,
        allTotals,
        byName: byName.map((r) => ({
            nameId: r._id, name: nameById.get(String(r._id)) || 'Unknown', total: round2(r.total), count: r.count,
        })),
        names,
        rates,
    });
}));

// All rows matching the filters, for CSV export
router.get('/export', handle(async (req, res) => {
    await migrateLegacyNames();
    const rows = await findRows(buildListFilter(req.query)).lean();
    res.json({ expenses: rows.map(withName) });
}));

router.get('/history', handle(async (req, res) => {
    const history = await SoftwareExpenseLog.find().sort({ createdAt: -1 }).limit(100).lean();
    res.json({ history });
}));

router.post('/', handle(async (req, res) => {
    const { doc, nameText, rateToCreate } = await buildPayload(req.body);
    const expense = await saveWithRate(req, rateToCreate, () => SoftwareExpense.create(doc));
    await record(req, 'expense.add', `Added ${describe(doc, nameText)}`, null, expense.toObject());
    res.status(201).json(expense);
}));

// ── Names dropdown ───────────────────────────────────────────────────────────

router.post('/names', handle(async (req, res) => {
    const name = cleanName(req.body.name);
    await assertNameFree(name);
    const doc = await SoftwareExpenseName.create({ name });
    await record(req, 'name.add', `Added name "${name}"`, null, { name });
    res.status(201).json(doc);
}));

router.put('/names/:id', handle(async (req, res) => {
    const name = cleanName(req.body.name);
    const doc = await SoftwareExpenseName.findById(req.params.id);
    if (!doc) throw httpError(404, 'Name not found');
    await assertNameFree(name, doc._id);
    const previous = doc.name;
    doc.name = name;
    await doc.save();
    await record(req, 'name.rename', `Renamed "${previous}" to "${name}"`, { name: previous }, { name });
    res.json(doc);
}));

router.delete('/names/:id', handle(async (req, res) => {
    await migrateLegacyNames();
    const doc = await SoftwareExpenseName.findById(req.params.id);
    if (!doc) throw httpError(404, 'Name not found');
    const used = await SoftwareExpense.countDocuments({ nameId: doc._id });
    if (used) throw httpError(409, `"${doc.name}" is used by ${used} expense(s). Rename it instead.`);
    await doc.deleteOne();
    await record(req, 'name.delete', `Deleted name "${doc.name}"`, { name: doc.name });
    res.json({ message: 'Name deleted' });
}));

// ── Monthly USD rate ─────────────────────────────────────────────────────────

router.put('/rates/:yearMonth', handle(async (req, res) => {
    const { yearMonth } = req.params;
    if (!isYearMonth(yearMonth)) throw httpError(400, 'Month must be YYYY-MM');
    const rate = Number(req.body.rate);
    if (!Number.isFinite(rate) || rate <= 0) throw httpError(400, 'Rate must be more than 0');

    const previous = await SoftwareExpenseRate.findOneAndUpdate({ yearMonth }, { rate }, { upsert: true }).lean();

    // Re-convert that month's USD entries so totals match the new rate
    const result = await SoftwareExpense.collection.updateMany(
        { currency: 'USD', date: monthRange(yearMonth) },
        [{ $set: { rate, amountInr: { $round: [{ $multiply: ['$amount', rate] }, 2] } } }]
    );
    await record(
        req,
        'rate.set',
        previous
            ? `Changed ${yearMonth} rate from ₹${previous.rate} to ₹${rate} (${result.modifiedCount} re-converted)`
            : `Set ${yearMonth} rate to ₹${rate}`,
        previous ? { yearMonth, rate: previous.rate } : null,
        { yearMonth, rate }
    );
    res.json({ yearMonth, rate, updated: result.modifiedCount });
}));

// ── Single expense ───────────────────────────────────────────────────────────

router.put('/:id', handle(async (req, res) => {
    await migrateLegacyNames();
    const before = await SoftwareExpense.findById(req.params.id).lean();
    if (!before) throw httpError(404, 'Expense not found');
    const { doc, nameText, rateToCreate } = await buildPayload(req.body);
    const expense = await saveWithRate(req, rateToCreate, async () => {
        const updated = await SoftwareExpense.findByIdAndUpdate(before._id, doc, { new: true });
        if (!updated) throw httpError(404, 'Expense not found');
        return updated;
    });
    await record(req, 'expense.edit', `Edited ${describe(doc, nameText)}`, before, expense.toObject());
    res.json(expense);
}));

router.delete('/:id', handle(async (req, res) => {
    const expense = await SoftwareExpense.findByIdAndDelete(req.params.id).populate('nameId', 'name').lean();
    if (!expense) throw httpError(404, 'Expense not found');
    const row = withName(expense);
    await record(req, 'expense.delete', `Deleted ${describe(row, row.name)}`, row);
    res.json({ message: 'Expense deleted' });
}));

const secured = express.Router();
secured.use(requireAuth, requirePageAccess('ExtraExpenses'), softwareExpenseHandlers);

export default secured;
