import express from 'express';
import StoreChange from '../models/StoreChange.js';
import StoreChangeOption from '../models/StoreChangeOption.js';
import User from '../models/User.js';
import { requireAuth, requirePageAccess } from '../middleware/auth.js';
import { requireObjectId } from '../middleware/objectId.js';
import {
  storeChangeOptionSchema,
  storeChangeQuerySchema,
  storeChangeSchema,
} from '../schemas/index.js';
import { buildPaginationMeta, parsePagination } from '../utils/pagination.js';
import { getSellersMatchingAllRoute, resolveStoreDisplayName } from '../utils/sellersAllScope.js';
import { validate } from '../utils/validate.js';

const router = express.Router();

router.use(requireAuth, requirePageAccess('StoreChangeLog'));

const DEFAULT_OPTIONS = ['Add Coupon', 'Ad Rate', 'Price Change'];
const ORG_WIDE_ROLES = ['superadmin', 'listingadmin'];

const POPULATE = [
  { path: 'seller', select: 'user', populate: { path: 'user', select: 'username' } },
  { path: 'changedBy', select: 'username' },
];

function fail(res, error, message) {
  console.error(`[Store Changes] ${message}:`, error);
  res.status(500).json({ error: message });
}

function canModify(user, record) {
  return user.role === 'superadmin' || String(record.changedBy?._id || record.changedBy) === String(user.userId);
}

function toResponse(record, user) {
  return {
    _id: record._id,
    startDate: record.startDate,
    endDate: record.endDate,
    sellerId: record.seller?._id || null,
    storeName: record.seller?.user?.username || record.storeName,
    changeType: record.changeType,
    remarks: record.remarks,
    changedBy: record.changedBy?.username || record.changedByName,
    createdAt: record.createdAt,
    canModify: canModify(user, record),
  };
}

/** Mongo filter limiting a user to the stores they can pick; {} for org-wide roles. */
async function sellerScope(req) {
  if (ORG_WIDE_ROLES.includes(req.user.role)) return {};
  const sellers = await getSellersMatchingAllRoute(req);
  return { seller: { $in: sellers.map((s) => s._id) } };
}

async function findPickableSeller(req, sellerId) {
  const sellers = await getSellersMatchingAllRoute(req);
  return sellers.find((s) => String(s._id) === String(sellerId));
}

// Seed only an empty collection, so a default the team deleted stays deleted.
async function seedDefaultOptions() {
  if (await StoreChangeOption.exists({})) return;
  try {
    await StoreChangeOption.insertMany(DEFAULT_OPTIONS.map((name) => ({ name })), { ordered: false });
  } catch (error) {
    // Two first-time requests can seed at once; the unique index keeps one copy.
    if (error.code !== 11000) throw error;
  }
}

// ── Change options (dropdown) ────────────────────────────────────────────────

router.get('/options', async (req, res) => {
  try {
    await seedDefaultOptions();
    res.json(await StoreChangeOption.find().select('name').sort({ createdAt: 1, _id: 1 }).lean());
  } catch (error) {
    fail(res, error, 'Failed to load change options');
  }
});

router.post('/options', validate(storeChangeOptionSchema), async (req, res) => {
  try {
    const option = await StoreChangeOption.create({ name: req.body.name });
    res.status(201).json(option);
  } catch (error) {
    if (error.code === 11000) return res.status(400).json({ error: 'This option already exists' });
    fail(res, error, 'Failed to add the option');
  }
});

// Renaming also relabels existing records, so the log and its filter stay in step.
router.patch('/options/:id', requireObjectId(), validate(storeChangeOptionSchema), async (req, res) => {
  try {
    const { name } = req.body;
    const previous = await StoreChangeOption.findByIdAndUpdate(req.params.id, { name }, { runValidators: true });
    if (!previous) return res.status(404).json({ error: 'Option not found' });
    if (previous.name !== name) {
      await StoreChange.updateMany({ changeType: previous.name }, { changeType: name }, { timestamps: false });
    }
    res.json({ _id: previous._id, name });
  } catch (error) {
    if (error.code === 11000) return res.status(400).json({ error: 'This option already exists' });
    fail(res, error, 'Failed to rename the option');
  }
});

router.delete('/options/:id', requireObjectId(), async (req, res) => {
  try {
    const option = await StoreChangeOption.findByIdAndDelete(req.params.id);
    if (!option) return res.status(404).json({ error: 'Option not found' });
    res.json({ success: true });
  } catch (error) {
    fail(res, error, 'Failed to delete the option');
  }
});

// ── Records ──────────────────────────────────────────────────────────────────

// Everyone who has recorded a change, for the "Changed by" filter.
router.get('/people', async (req, res) => {
  try {
    const ids = await StoreChange.distinct('changedBy', await sellerScope(req));
    res.json(await User.find({ _id: { $in: ids } }).select('username').sort({ username: 1 }).lean());
  } catch (error) {
    fail(res, error, 'Failed to load people');
  }
});

router.get('/', validate(storeChangeQuerySchema, 'query'), async (req, res) => {
  try {
    const { sellerId, changeType, userId, from, to } = req.query;
    const { page, limit, skip } = parsePagination(req.query);

    const filters = [await sellerScope(req)];
    if (sellerId) filters.push({ seller: sellerId });
    if (changeType) filters.push({ changeType });
    if (userId) filters.push({ changedBy: userId });
    // Overlap: a change running 1–10 Dec is found when looking at 5 Dec.
    if (from) filters.push({ endDate: { $gte: from } });
    if (to) filters.push({ startDate: { $lte: to } });
    const query = { $and: filters };

    const [records, total] = await Promise.all([
      StoreChange.find(query)
        .populate(POPULATE)
        .sort({ startDate: -1, createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      StoreChange.countDocuments(query),
    ]);

    res.json({
      records: records.map((r) => toResponse(r, req.user)),
      pagination: buildPaginationMeta(total, page, limit),
    });
  } catch (error) {
    fail(res, error, 'Failed to load store changes');
  }
});

router.post('/', validate(storeChangeSchema), async (req, res) => {
  try {
    const { startDate, endDate, sellerId, changeType, remarks } = req.body;

    const [seller, user, optionExists] = await Promise.all([
      findPickableSeller(req, sellerId),
      User.findById(req.user.userId).select('username').lean(),
      StoreChangeOption.exists({ name: changeType }),
    ]);
    if (!seller) return res.status(400).json({ error: 'Choose a store you have access to' });
    if (!optionExists) return res.status(400).json({ error: 'That change option no longer exists. Choose another.' });

    // changedBy always comes from the session, never from the request body.
    const record = await StoreChange.create({
      startDate,
      endDate,
      seller: seller._id,
      changeType,
      remarks,
      changedBy: req.user.userId,
      storeName: resolveStoreDisplayName(seller),
      changedByName: user?.username || '',
    });
    await record.populate(POPULATE);
    res.status(201).json(toResponse(record, req.user));
  } catch (error) {
    fail(res, error, 'Failed to save the change');
  }
});

router.put('/:id', requireObjectId(), validate(storeChangeSchema), async (req, res) => {
  try {
    const record = await StoreChange.findOne({ $and: [{ _id: req.params.id }, await sellerScope(req)] });
    if (!record) return res.status(404).json({ error: 'Record not found' });
    if (!canModify(req.user, record)) {
      return res.status(403).json({ error: 'Only the person who recorded this change or a superadmin can edit it' });
    }

    const { startDate, endDate, sellerId, changeType, remarks } = req.body;

    // Only check what moved, so records on a closed store or deleted option stay editable.
    if (String(record.seller) !== sellerId) {
      const seller = await findPickableSeller(req, sellerId);
      if (!seller) return res.status(400).json({ error: 'Choose a store you have access to' });
      record.seller = seller._id;
      record.storeName = resolveStoreDisplayName(seller);
    }
    if (record.changeType !== changeType) {
      if (!(await StoreChangeOption.exists({ name: changeType }))) {
        return res.status(400).json({ error: 'That change option no longer exists. Choose another.' });
      }
      record.changeType = changeType;
    }
    Object.assign(record, { startDate, endDate, remarks });

    await record.save();
    await record.populate(POPULATE);
    res.json(toResponse(record, req.user));
  } catch (error) {
    fail(res, error, 'Failed to update the change');
  }
});

router.delete('/:id', requireObjectId(), async (req, res) => {
  try {
    const record = await StoreChange.findOne({ $and: [{ _id: req.params.id }, await sellerScope(req)] });
    if (!record) return res.status(404).json({ error: 'Record not found' });
    if (!canModify(req.user, record)) {
      return res.status(403).json({ error: 'Only the person who recorded this change or a superadmin can delete it' });
    }
    await record.deleteOne();
    res.json({ success: true });
  } catch (error) {
    fail(res, error, 'Failed to delete the change');
  }
});

export default router;
