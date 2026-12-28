import { z } from 'zod';

// ── Auth ──────────────────────────────────────────────────────────────────────

export const loginSchema = z.object({
  username: z.string().min(1, 'Username is required'),
  password: z.string().min(1, 'Password is required'),
});

// ── Users ─────────────────────────────────────────────────────────────────────

const USER_ROLES = [
  'productadmin',
  'listingadmin',
  'lister',
  'advancelister',
  'compatibilityadmin',
  'compatibilityeditor',
  'seller',
  'fulfillmentadmin',
  'hradmin',
  'hr',
  'operationhead',
  'trainee',
  'hoc',
  'compliancemanager',
  'financemanager',
  'itadmin',
];

export const createUserSchema = z.object({
  username: z.string().min(1, 'Username is required'),
  password: z.string().min(1, 'Password is required'),
  newUserRole: z.enum(USER_ROLES, { error: 'Invalid role' }),
  // email is optional — if provided it must be a valid address or an empty string
  email: z.union([z.string().email('Invalid email format'), z.literal('')]).optional(),
  department: z.string().optional(),
});

// ── Leaves ────────────────────────────────────────────────────────────────────

export const createLeaveSchema = z.object({
  startDate: z.string().min(1, 'Start date is required'),
  endDate: z.string().min(1, 'End date is required'),
  reason: z.string().trim().min(1, 'Reason is required'),
});

export const updateLeaveStatusSchema = z.object({
  status: z.enum(['approved', 'rejected'], {
    error: 'Status must be "approved" or "rejected"',
  }),
  rejectionReason: z.string().optional(),
});

// ── Config masters ────────────────────────────────────────────────────────────

export const createCategorySchema = z.object({
  name: z.string().min(1, 'Name is required'),
});

export const createPlatformSchema = z.object({
  name: z.string().min(1, 'Name is required'),
  type: z.string().min(1, 'Type is required'),
});

export const createSubcategorySchema = z.object({
  name: z.string().min(1, 'Name is required'),
  categoryId: z.string().min(1, 'Category is required'),
});

export const createRangeSchema = z.object({
  name: z.string().min(1, 'Name is required'),
  categoryId: z.string().optional(),
});

export const createStoreSchema = z.object({
  name: z.string().min(1, 'Name is required'),
  platformId: z.string().min(1, 'Platform is required'),
});

// ── Financial entities ────────────────────────────────────────────────────────

export const createCreditCardSchema = z.object({
  name: z.string().trim().min(1, 'Card name is required'),
  last4digits: z.string().regex(/^\d{4}$/, 'Last 4 digits must be exactly 4 numbers'),
});

export const createBankAccountSchema = z.object({
  name: z.string().min(1, 'Name is required'),
  accountNumber: z.string().optional(),
  ifscCode: z.string().optional(),
  payoneerId: z.string().optional(),
  sellers: z.string().optional(),
});

export const createPaymentAccountSchema = z.object({
  name: z.string().min(1, 'Name is required'),
  bankAccount: z.string().min(1, 'Bank account is required'),
});

// ── Financial transactions ────────────────────────────────────────────────────

export const createSalarySchema = z.object({
  year: z.number({ error: 'Year must be a number' })
    .int()
    .min(2000, 'Year must be 2000 or later')
    .max(2099, 'Year must be 2099 or earlier'),
  name: z.string().min(1, 'Name is required'),
  designation: z.string().optional(),
});

export const createTransactionSchema = z.object({
  date: z.string().min(1, 'Date is required'),
  bankAccount: z.string().min(1, 'Bank account is required'),
  transactionType: z.enum(['Debit', 'Credit'], {
    error: 'Transaction type must be "Debit" or "Credit"',
  }),
  amount: z.coerce.number({ error: 'Amount must be a number' }),
  remark: z.string().optional(),
  creditCardName: z.string().optional(),
});

export const updateTransactionSchema = createTransactionSchema.partial();

const extraExpenseFields = {
  date: z.string().min(1, 'Date is required'),
  name: z.string().min(1, 'Name of Expenditure is required'),
  amount: z.coerce.number({ error: 'Amount must be a number' }),
  paidBy: z.string().min(1, 'paidBy is required'),
  category: z.string().optional(),
  remark: z.string().optional(),
  paymentMethod: z.string().optional(),
  bankAccount: z.string().optional().nullable(),
};

export const createExtraExpenseSchema = z.object(extraExpenseFields);

export const updateExtraExpenseSchema = z.object(extraExpenseFields).partial();

// ── Tasks ─────────────────────────────────────────────────────────────────────

export const createTaskSchema = z.object({
  marketplace: z.string().min(1, 'Marketplace is required'),
  date: z.string().optional(),
  productTitle: z.string().optional(),
  supplierLink: z.string().optional(),
  link: z.string().optional(),            // legacy alias
  sourcePrice: z.number().optional(),
  sellingPrice: z.number().optional(),
  quantity: z.number().int().optional(),
  sourcePlatformId: z.string().optional(),
  categoryId: z.string().optional(),
  subcategoryId: z.string().optional(),
  rangeId: z.string().optional(),
  listingPlatformId: z.string().optional(),
  storeId: z.string().optional(),
  assignedListerId: z.string().optional(),
});

// ── Assignments ───────────────────────────────────────────────────────────────

export const createAssignmentSchema = z.object({
  taskId: z.string().min(1, 'Task is required'),
  listerId: z.string().min(1, 'Lister is required'),
  quantity: z.number({ error: 'Quantity must be a number' }).int().min(1, 'Quantity must be at least 1'),
  listingPlatformId: z.string().min(1, 'Listing platform is required'),
  storeId: z.string().min(1, 'Store is required'),
  notes: z.string().optional(),
  scheduledDate: z.string().optional(),
});

// ── Meetings ──────────────────────────────────────────────────────────────────

const meetingActionItemSchema = z.object({
  text: z.string().trim().min(1, 'Action item text is required'),
  assigneeId: z.string().optional(),
  dueDate: z.string().optional(),
  status: z.enum(['pending', 'in-progress', 'done']).optional(),
});

export const createMeetingSchema = z.object({
  title: z.string().trim().min(1, 'Title is required'),
  scheduledFor: z.string().min(1, 'Meeting date is required'),
  organizerId: z.string().min(1, 'Organizer is required'),
  attendeeIds: z.array(z.string().min(1)).min(1, 'At least one attendee is required'),
  status: z.enum(['planned', 'in-progress', 'completed', 'cancelled']).optional(),
  location: z.string().optional(),
  agenda: z.string().optional(),
  discussionSummary: z.string().optional(),
  decisions: z.string().optional(),
  futureScope: z.string().optional(),
  actionItems: z.array(meetingActionItemSchema).optional(),
});

export const updateMeetingSchema = createMeetingSchema.partial();

// ── Internal messages ─────────────────────────────────────────────────────────

export const sendMessageSchema = z.object({
  conversationId: z.string().min(1, 'Conversation is required'),
  body: z.string().min(1, 'Message body is required'),
  mediaUrls: z.array(z.string()).optional(),
  mentions: z.array(z.string()).optional(),
  replyToMessageId: z.string().optional(),
});

export const createDmSchema = z.object({
  recipientId: z.string().min(1, 'Recipient is required'),
});

export const createGroupSchema = z.object({
  name: z.string().trim().min(1, 'Group name is required'),
  participantIds: z.array(z.string().min(1)).min(1, 'At least one member is required'),
});

export const updateConversationSchema = z.object({
  name: z.string().trim().min(1).optional(),
  avatarUrl: z.string().optional(),
});

export const addParticipantsSchema = z.object({
  userIds: z.array(z.string().min(1)).min(1, 'At least one user is required'),
});

// ── Ideas ─────────────────────────────────────────────────────────────────────

export const createIdeaSchema = z.object({
  title: z.string().min(1, 'Title is required'),
  description: z.string().min(1, 'Description is required'),
  createdBy: z.string().min(1, 'createdBy is required'),
  type: z.enum(['idea', 'bug', 'feature', 'improvement']).optional(),
  priority: z.enum(['low', 'medium', 'high']).optional(),
  completeByDate: z.string().optional(),
});

export const addIdeaCommentSchema = z.object({
  text: z.string().min(1, 'Comment text is required'),
  commentedBy: z.string().min(1, 'commentedBy is required'),
});

// ── Amazon accounts ───────────────────────────────────────────────────────────

export const createAmazonAccountSchema = z.object({
  name: z.string().min(1, 'Account name is required'),
  addressLine1: z.string().optional(),
  addressLine2: z.string().optional(),
  city: z.string().optional(),
  state: z.string().optional(),
  postalCode: z.string().optional(),
  country: z.string().optional(),
  phoneNumber: z.string().optional(),
  notes: z.string().optional(),
});

// ── Chat templates ────────────────────────────────────────────────────────────

export const createChatTemplateSchema = z.object({
  category: z.string().min(1, 'Category is required'),
  label: z.string().min(1, 'Label is required'),
  text: z.string().min(1, 'Text is required'),
});

// ── Column presets ────────────────────────────────────────────────────────────

export const createColumnPresetSchema = z.object({
  name: z.string().min(1, 'Name is required'),
  columns: z.array(z.any()).min(1, 'Columns are required'),
  page: z.string().optional(),
});

// ── Custom columns ────────────────────────────────────────────────────────────

export const createCustomColumnSchema = z.object({
  name: z.string().min(1, 'Name is required'),
  prompt: z.string().min(1, 'Prompt is required'),
  dataType: z.string().optional(),
  description: z.string().optional(),
});

// ── Store Subscription ───────────────────────────────────────────────────────

const storeSubscriptionFields = {
  month: z.string().regex(/^\d{4}-\d{2}$/, 'Month must be in YYYY-MM format'),
  sellerId: z.string().min(1, 'Seller is required'),
  billingCycle: z.enum(['monthly', 'yearly'], {
    error: 'Billing cycle must be monthly or yearly',
  }),
  amount: z.coerce.number({ error: 'Amount must be a number' }).min(0, 'Amount cannot be negative'),
  notes: z.string().optional(),
};

export const createStoreSubscriptionSchema = z.object(storeSubscriptionFields);

export const updateStoreSubscriptionSchema = z.object(storeSubscriptionFields).partial();

// ── Remark templates ──────────────────────────────────────────────────────────

const remarkTemplateItemSchema = z.object({
  id: z.string().optional(),
  name: z.string().min(1, 'Template name is required'),
  text: z.string().min(1, 'Template text is required'),
});

export const updateRemarkTemplatesSchema = z.object({
  templates: z.array(remarkTemplateItemSchema).min(1, 'templates must be a non-empty array'),
});

// ── Seller upload limits ──────────────────────────────────────────────────────

const UPLOAD_LIMIT_COUNTRIES = ['US', 'UK', 'AU', 'Canada'];

export const sellerUploadLimitSchema = z.object({
  sellerId: z.string().min(1, 'sellerId is required'),
  country: z.enum(UPLOAD_LIMIT_COUNTRIES, {
    error: 'country must be one of: US, UK, AU, Canada',
  }),
  limit: z.coerce.number().int().min(1, 'limit must be a positive integer'),
});

export const sellerUploadLimitCheckQuerySchema = z.object({
  sellerId: z.string().min(1, 'sellerId is required'),
  country: z.enum(UPLOAD_LIMIT_COUNTRIES, {
    error: 'country must be one of: US, UK, AU, Canada',
  }),
});

// ── Shared helpers ────────────────────────────────────────────────────────────

const objectIdSchema = z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid ObjectId');
const optionalObjectIdSchema = z.union([objectIdSchema, z.literal('')]).optional();
const optionalDateStringSchema = z.string().optional();

export const idParamsSchema = z.object({
  id: objectIdSchema,
});

// ── End listing logs ─────────────────────────────────────────────────────────

export const endListingStatsQuerySchema = z.object({
  sellerId: optionalObjectIdSchema,
  startDate: optionalDateStringSchema,
  endDate: optionalDateStringSchema,
  country: z.string().trim().min(1).optional(),
});

// ── Feature permissions ──────────────────────────────────────────────────────

export const featurePermissionParamsSchema = z.object({
  featureId: z.string().min(1, 'Feature ID is required'),
});

export const updateFeaturePermissionSchema = z.object({
  allowedUserIds: z.array(objectIdSchema),
});

// ── Precheck blocked brands ──────────────────────────────────────────────────

export const precheckBlockedBrandSchema = z.object({
  brands: z.union([
    z.string().trim().min(1, 'At least one brand is required'),
    z.array(z.string()).min(1, 'At least one brand is required'),
  ]),
  note: z.string().trim().max(500, 'Note is too long').optional(),
});

// ── User category targets ────────────────────────────────────────────────────

const USER_CATEGORY_TARGET_MARKETPLACES = ['US', 'UK', 'AU', 'Canada'];

export const userCategoryTargetsPerformanceQuerySchema = z.object({
  startDate: optionalDateStringSchema,
  endDate: optionalDateStringSchema,
  userId: optionalObjectIdSchema,
  sellerId: optionalObjectIdSchema,
  marketplace: z.string().trim().optional(),
  categoryId: optionalObjectIdSchema,
  rangeId: optionalObjectIdSchema,
});

export const createUserCategoryTargetSchema = z.object({
  userId: objectIdSchema,
  sellerId: objectIdSchema,
  marketplace: z.enum(USER_CATEGORY_TARGET_MARKETPLACES, {
    error: 'marketplace must be one of: US, UK, AU, Canada',
  }),
  categoryId: objectIdSchema,
  rangeId: optionalObjectIdSchema,
  dailyDesiredQuantity: z.coerce.number({
    error: 'Daily desired quantity must be a number greater than or equal to 0',
  }).min(0, 'Daily desired quantity must be a number greater than or equal to 0'),
});

// ── Store changes ────────────────────────────────────────────────────────────

const calendarDateSchema = z.iso.date('Enter a valid date');

export const storeChangeSchema = z.object({
  startDate: calendarDateSchema,
  endDate: calendarDateSchema,
  sellerId: objectIdSchema,
  changeType: z.string().trim().min(1, 'Choose a change'),
  remarks: z.string().trim().max(2000, 'Keep remarks under 2000 characters').default(''),
}).refine((v) => v.endDate >= v.startDate, {
  path: ['endDate'],
  message: 'End date must be on or after the start date',
});

export const storeChangeOptionSchema = z.object({
  name: z.string().trim().min(1, 'Enter a name').max(60, 'Keep the name under 60 characters'),
});

export const storeChangeQuerySchema = z.object({
  sellerId: objectIdSchema.optional(),
  userId: objectIdSchema.optional(),
  changeType: z.string().trim().optional(),
  from: calendarDateSchema.optional(),
  to: calendarDateSchema.optional(),
  page: z.string().optional(),
  limit: z.string().optional(),
});
