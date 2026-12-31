import mongoose from 'mongoose';

const OrderSchema = new mongoose.Schema(
  {
    seller: { type: mongoose.Schema.Types.ObjectId, ref: 'Seller', required: true },
    orderId: { type: String, required: true, unique: true },
    legacyOrderId: String,
    creationDate: Date,
    lastModifiedDate: Date,
    orderFulfillmentStatus: String,
    orderPaymentStatus: String,
    sellerId: String, // eBay seller ID
    buyer: Object,
    buyerCheckoutNotes: String,
    pricingSummary: Object,
    cancelStatus: Object,
    paymentSummary: Object,
    fulfillmentStartInstructions: Array,
    lineItems: Array,
    ebayCollectAndRemitTax: Boolean,
    salesRecordReference: String,
    totalFeeBasisAmount: Object,
    totalMarketplaceFee: Object,
    fulfillmentHrefs: [String], // Array of fulfillment URLs
    // Denormalized fields for easy display
    dateSold: Date,
    shipByDate: Date,
    estimatedDelivery: Date,
    productName: String,
    itemNumber: String,
    buyerAddress: String,
    // Shipping address fields
    shippingFullName: String,
    shippingAddressLine1: String,
    shippingAddressLine2: String,
    shippingCity: String,
    shippingState: String,
    shippingPostalCode: String,
    shippingCountry: String,
    shippingPhone: String,
    quantity: Number,
    subtotal: Number,
    salesTax: Number,
    discount: Number,
    shipping: Number,
    transactionFees: Number,
    adFee: Number,
    adFeeGeneral: Number, // Manually editable ad fee
    // USD converted values
    subtotalUSD: Number,
    shippingUSD: Number,
    salesTaxUSD: Number,
    discountUSD: Number,
    transactionFeesUSD: Number,
    refundTotalUSD: Number, // Total refund amount in USD
    beforeTaxUSD: Number, // Amazon order before tax amount in USD
    estimatedTaxUSD: Number, // Amazon estimated tax in USD
    affiliatePrice: Number, // Manual affiliate page price, separate from Amazon beforeTax
    conversionRate: Number, // Stored conversion rate for reference
    cancelState: String, // NONE_REQUESTED, CANCEL_REQUESTED, CANCELED, etc.
    worksheetStatus: {
      type: String,
      enum: ['open', 'attended', 'resolved'],
      default: 'open'
    }, // Manual status for worksheet tracking
    refunds: Array, // Array of refund objects from paymentSummary.refunds (for display only)
    // Refund list types ('return' / 'inr') a user removed this order from, so auto-assign won't re-add it.
    refundAutoDismissed: { type: [String], default: undefined },
    // When the Refunds sync last tried to re-fetch this order from eBay.
    refundSyncCheckedAt: { type: Date },
    // Earnings: PAID from components (AU: totalDueSellerUSD − adFee);
    // FULLY_REFUNDED → $-0.40;
    // PARTIALLY_REFUNDED → preRefundEarnings − netRefund + adFeeCredit
    orderEarnings: Number,
    // Denormalized from paymentSummary.totalDueSeller.value (USD) for list/earnings
    totalDueSellerUSD: Number,
    // Frozen at first PARTIALLY_REFUNDED transition (before Finances ad-fee refresh)
    preRefundOrderEarnings: Number,
    preRefundAdFeeGeneral: Number,
    trackingNumber: String, // Extracted from fulfillmentHrefs
    manualTrackingNumber: String, // Manually entered tracking number (separate from trackingNumber)
    purchaseMarketplaceId: String, // e.g., EBAY_US, EBAY_AUS, EBAY_Canada
    messagingStatus: {
      type: String,
      enum: ['Not Yet Started', 'Ongoing Conversation', 'Resolved'],
      default: 'Not Yet Started'
    },
    itemStatus: {
      type: String,
      enum: ['None', 'Out of Stock', 'Delayed Delivery', 'Label Created', 'Other'],
      default: 'None'
    },
    resolvedFrom: String, // Track which page it was resolved from: 'Return', 'Replace', or 'INR'
    sellerFault: {
      type: String,
      enum: ['Yes', 'No'],
      default: 'No'
    }, // For Account Health Report - track if seller is at fault for SNAD
    notes: String, // Notes field for internal use
    fulfillmentNotes: String,
    amazonAccount: String,
    amazonAccountAssignmentSource: {
      type: String,
      enum: ['affiliate', 'fulfillment', 'store_settings'],
      default: null
    },
    arrivingDate: String,
    beforeTax: Number,
    estimatedTax: Number,
    azOrderId: String,
    amazonRefund: Number,
    cardName: String, // Reference to credit card name
    resolution: { type: String, default: null },
    remark: {
      type: String,
      default: null
    },
    // Audit: who last changed `remark` and when (stored UTC; shown in IST on the UI)
    remarkUpdatedBy: { type: String, default: null },
    remarkUpdatedAt: { type: Date, default: null },
    issueReason: { type: String, default: null },
    // Audit: who last changed `issueReason` (Reason (Issue)) and when (stored UTC; shown in IST on the UI)
    issueReasonUpdatedBy: { type: String, default: null },
    issueReasonUpdatedAt: { type: Date, default: null },
    allOrdersUsdRemark: {
      type: String,
      default: ''
    },
    orderTotal: Number, // Stored order total for sheet editing; defaults to pricingSummary.total.value + salesTax
    // Financial calculations (All Orders Sheet)
    tds: Number, // Tax Deduction at Source — Finances API TAX_DEDUCTION_AT_SOURCE, else 0.1% of subtotal
    tdsSource: {
      type: String,
      enum: ['calculated', 'finances'],
      default: 'calculated'
    },
    // True after a Finances TDS lookup ran (hit or miss). Miss keeps calculated DB TDS — never force $0.
    tdsFinancesChecked: { type: Boolean, default: false },
    // True after a Finances ad-fee lookup ran (including a real $0 / no promoted listing fee).
    adFeeFinancesChecked: { type: Boolean, default: false },
    financesFeesCheckedAt: { type: Date, default: null },
    tid: { type: Number, default: 0.24 }, // Transaction ID (fixed at $0.24)
    net: Number, // orderEarnings - tds - tid
    pBalanceINR: Number, // net * exchangeRate (for selected marketplace)
    ebayExchangeRate: Number, // Manual eBay exchange rate used for P.Balance calculation
    amazonExchangeRate: Number, // Manual Amazon exchange rate (set by user for Amazon purchases)
    // Amazon financial calculations
    amazonTotal: Number, // beforeTaxUSD + estimatedTaxUSD
    amazonTotalINR: Number, // amazonTotal * amazonExchangeRate
    marketplaceFee: Number, // 4% of amazonTotalINR
    igst: Number, // 18% of marketplaceFee
    totalCC: Number, // marketplaceFee + igst
    profit: { type: Number, default: 0 }, // P.Balance (INR) - A_total-inr - Total_CC

    // CRP classification (Category / Range / Product)
    orderCategoryId: { type: mongoose.Schema.Types.ObjectId, ref: 'AsinListCategory', default: null },
    orderRangeId: { type: mongoose.Schema.Types.ObjectId, ref: 'AsinListRange', default: null },
    orderProductId: { type: mongoose.Schema.Types.ObjectId, ref: 'AsinListProduct', default: null },

    // Manual logs field for internal notes (used in Issues & Resolutions)
    logs: { type: String, default: '' },

    // Policy message feature (20-minute follow-up message)
    policyMessageSent: { type: Boolean, default: false },
    policyMessageSentAt: Date,
    policyMessageDisabled: { type: Boolean, default: false },
    // Last time the policy message was held back because the buyer was waiting
    // for a reply (it is tried again later), and when the welcome was skipped
    // for the same reason (lib/automatedMessages.js).
    policyMessageHeldAt: { type: Date, default: null },
    welcomeMessageHeldAt: { type: Date, default: null },
    policyMessageEligibleAt: {
      type: Date,
      default: function () {
        const createdAt = this.creationDate ? new Date(this.creationDate) : new Date();
        const delayMs = 20 * 60 * 1000;
        if (Date.now() - createdAt.getTime() > delayMs) {
          return undefined;
        }
        return new Date(createdAt.getTime() + delayMs);
      }
    },

    /** Queued when Cron Jobs → Set listing qty to 1 is enabled and a new order is imported. */
    listingQtyUpdatePending: { type: Boolean, default: false },
    listingQtyUpdatedAt: { type: Date, default: null },

    // Already in use flag for Awaiting Shipment
    alreadyInUse: {
      type: String,
      enum: ['Yes', 'No'],
      default: 'No'
    },

    // Tracks whether a message was sent to the buyer when the remark was last updated
    remarkMessageSent: { type: Boolean, default: false },

    // Sourcing / Affiliate fields (used in the Affiliate Orders daily tracking page)
    affiliateLink: { type: String, default: '' },
    sourcingStatus: {
      type: String,
      enum: ['Done', 'Not Yet', 'Added to cart', 'Cancelled order'],
      default: 'Not Yet'
    },
    sourcingCompletedAt: { type: Date, default: null },
    purchaser: { type: String, default: '' },
    sourcingMessageStatus: {
      type: String,
      enum: ['Being Processed', 'Late Message', 'Cancellation Message', 'Alternative Message', 'Confirmation Message'],
      default: 'Being Processed'
    },

    // Track if listing price was updated via All Orders Sheet
    priceUpdatedViaSheet: { type: Boolean, default: false },
    lastPriceUpdateDate: { type: Date, default: null },

    // Compliance Board tracking (for Compliance & Support kanban board)
    complianceBoardStatus: {
      type: String,
      enum: [
        'todo', 'out_of_stock', 'cancellation', 'address_issue', 'late_delivery', 'not_fulfilled', 'fulfilled', 'buyer_confirmation',
        // Return/Refund statuses
        'case_opened', 'case_not_opened', 'return_follow_up', 'provide_return_label', 'buyer_drop_off', 'item_delivered', 'partial_refund', 'full_refund', 'replacement',
        // Cancellation statuses
        'cancellation_request', 'accepted', 'declined',
        // INR statuses
        'inr_case_opened', 'inr_follow_up', 'inr_tracking_id_upload', 'inr_case_open_ebay_step_in',
        'inr_fully_refunded', 'inr_partial_refund', 'inr_not_refunded_resolved', 'inr_case_closed'
      ],
      default: 'todo'
    },
    orderFulfillmentBoardStatus: {
      type: String,
      enum: ['todo', 'out_of_stock', 'cancellation', 'address_issue', 'late_delivery', 'not_fulfilled', 'fulfilled', 'buyer_confirmation'],
      default: null
    },
    complianceBoardCategories: {
      type: [String],
      enum: ['order_fulfillment', 'order_communication', 'cancellation', 'inr', 'return_refund'],
      default: []
    },
    complianceBoardSource: {
      type: String,
      enum: ['order_communication'],
      default: null
    },
    // Internal tracking ID for Return board compliance workflow (stores in Follow Up column)
    complianceBoardTracking: { type: String, default: '' },
    outOfStockAssignedAt: {
      type: Date,
      default: null
    },
    cancellationAssignedAt: {
      type: Date,
      default: null
    },
    addressIssueAssignedAt: {
      type: Date,
      default: null
    },
    returnCaseNotOpenedAssignedAt: {
      type: Date,
      default: null
    },
    returnItemDeliveredAssignedAt: {
      type: Date,
      default: null
    },
    cancellationCaseNotOpenedAssignedAt: {
      type: Date,
      default: null
    },
    inrCaseNotOpenedAssignedAt: {
      type: Date,
      default: null
    },
  },
  { timestamps: true }
);

// Index for faster queries
OrderSchema.index({ seller: 1, orderId: 1 });
OrderSchema.index({ seller: 1, creationDate: -1 });
OrderSchema.index({ seller: 1, dateSold: -1 });
OrderSchema.index({ seller: 1, lastModifiedDate: -1 });
OrderSchema.index({ seller: 1, creationDate: -1, lastModifiedDate: -1 }); // Compound index for polling queries
OrderSchema.index({ dateSold: 1 }); // Index for date range searches
OrderSchema.index({ subtotal: 1, dateSold: -1 }); // micro-orders range filter + sort
OrderSchema.index({ sourcingStatus: 1, dateSold: 1 }); // Affiliate daily queue + carry-over
OrderSchema.index({ dateSold: 1, sourcingStatus: 1 });
OrderSchema.index({ seller: 1, dateSold: 1 });
OrderSchema.index({ cancelState: 1, creationDate: -1 }); // Index for cancelled orders queries
OrderSchema.index({ policyMessageSent: 1, policyMessageDisabled: 1, policyMessageEligibleAt: 1 }); // Index for policy message processing
OrderSchema.index({ itemNumber: 1, dateSold: -1 });
OrderSchema.index({ 'lineItems.legacyItemId': 1 });
OrderSchema.index({ 'lineItems.sku': 1, dateSold: -1 });
OrderSchema.index({ 'lineItems.SKU': 1, dateSold: -1 });
OrderSchema.index({ 'lineItems.sellerSku': 1, dateSold: -1 });

export default mongoose.model('Order', OrderSchema);
