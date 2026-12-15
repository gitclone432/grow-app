import mongoose from 'mongoose';
import { MESSAGE_CATEGORIES } from '../utils/ebaySystemMessages.js';

const { ObjectId } = mongoose.Schema.Types;

// Messages eBay itself sent to a seller (eBay's "From eBay" folder). Only the
// headers are stored: the body is fetched from eBay when a message is opened.
const EbaySystemMessageSchema = new mongoose.Schema(
  {
    seller: { type: ObjectId, ref: 'Seller', required: true },
    conversationId: { type: String, required: true },
    title: { type: String, default: '' },
    category: { type: String, enum: MESSAGE_CATEGORIES, default: 'other' },
    receivedAt: { type: Date, required: true },
    itemId: { type: String, default: '' },
    // Unread on eBay when last synced. Opening a message here never changes it there.
    ebayUnread: { type: Boolean, default: true },
    readAt: { type: Date, default: null },
    readBy: { type: ObjectId, ref: 'User', default: null },
    doneAt: { type: Date, default: null },
    doneBy: { type: ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

EbaySystemMessageSchema.index({ seller: 1, conversationId: 1 }, { unique: true });
EbaySystemMessageSchema.index({ receivedAt: -1 });
EbaySystemMessageSchema.index({ seller: 1, receivedAt: -1 });

// How far the regular sync has got, per seller. Date-range pulls do not touch it.
const EbaySystemMessageSyncSchema = new mongoose.Schema({
  seller: { type: ObjectId, ref: 'Seller', required: true, unique: true },
  syncedThrough: { type: Date, required: true },
});

export const EbaySystemMessageSync = mongoose.model('EbaySystemMessageSync', EbaySystemMessageSyncSchema);
export default mongoose.model('EbaySystemMessage', EbaySystemMessageSchema);
