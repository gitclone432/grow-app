import mongoose from 'mongoose';

const MessageSchema = new mongoose.Schema(
  {
    seller: { type: mongoose.Schema.Types.ObjectId, ref: 'Seller', required: true },
    orderId: String, 
    itemId: String,
    itemTitle: String,
    buyerUsername: { type: String, required: true },
    conversationId: { type: String, default: null },

    externalMessageId: { type: String, unique: true, sparse: true },
    sender: { type: String, enum: ['SELLER', 'BUYER'], required: true },
    subject: String,
    body: String,
    
    // NEW: Array to store image links
    mediaUrls: [{ type: String }], 

    read: { type: Boolean, default: false },
    messageType: { type: String, enum: ['ORDER', 'INQUIRY', 'DIRECT'], default: 'ORDER' },
    // How a message we sent was sent, for telling a reply from a template or
    // an automatic message (lib/automatedMessages.js): 'chat' typed in a chat,
    // 'remark' a remark template (remarkTemplate = its remark), 'welcome' /
    // 'policy' the automatic ones. '' = not known: buyer messages, and copies
    // the inbox sync brings back from eBay (those are told apart by text).
    sentVia: { type: String, enum: ['', 'chat', 'remark', 'welcome', 'policy'], default: '' },
    remarkTemplate: { type: String, default: '' },
    // The app user who sent it ('' for automatic ones and synced copies).
    sentBy: { type: String, default: '' },

    messageDate: { type: Date, default: Date.now }
  },
  { timestamps: true }
);

MessageSchema.index({ seller: 1, orderId: 1 });
MessageSchema.index({ seller: 1, buyerUsername: 1 });
MessageSchema.index({ seller: 1, conversationId: 1 });
MessageSchema.index({ messageDate: -1 });

export default mongoose.model('Message', MessageSchema);