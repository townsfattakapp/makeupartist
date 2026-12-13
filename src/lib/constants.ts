// Business vocabulary shared by server and client. Labels are what people read;
// keys are what the database stores.

export type Tone = 'neutral' | 'info' | 'warning' | 'success' | 'danger' | 'accent';

function entries<K extends string>(labels: Record<K, string>) {
  return (Object.keys(labels) as K[]).map((value) => ({ value, label: labels[value] }));
}

// ---- Leads ------------------------------------------------------------------
export const LEAD_STATUSES = ['NEW', 'CONTACTED', 'INTERESTED', 'CONSULTATION', 'QUOTATION_SENT', 'NEGOTIATION', 'CONVERTED', 'LOST'] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];
export const LEAD_STATUS_LABELS: Record<LeadStatus, string> = {
  NEW: 'New lead',
  CONTACTED: 'Contacted',
  INTERESTED: 'Interested',
  CONSULTATION: 'Consultation',
  QUOTATION_SENT: 'Quotation sent',
  NEGOTIATION: 'Negotiation',
  CONVERTED: 'Converted',
  LOST: 'Lost',
};
export const LEAD_STATUS_TONES: Record<LeadStatus, Tone> = {
  NEW: 'accent',
  CONTACTED: 'info',
  INTERESTED: 'info',
  CONSULTATION: 'info',
  QUOTATION_SENT: 'warning',
  NEGOTIATION: 'warning',
  CONVERTED: 'success',
  LOST: 'neutral',
};
export const OPEN_LEAD_STATUSES: LeadStatus[] = ['NEW', 'CONTACTED', 'INTERESTED', 'CONSULTATION', 'QUOTATION_SENT', 'NEGOTIATION'];

export const LEAD_SOURCES = ['INSTAGRAM', 'WHATSAPP', 'WEBSITE', 'FACEBOOK', 'REFERRAL', 'GOOGLE', 'WALK_IN', 'OTHER'] as const;
export type LeadSource = (typeof LEAD_SOURCES)[number];
export const LEAD_SOURCE_LABELS: Record<LeadSource, string> = {
  INSTAGRAM: 'Instagram',
  WHATSAPP: 'WhatsApp',
  WEBSITE: 'Website',
  FACEBOOK: 'Facebook',
  REFERRAL: 'Referral',
  GOOGLE: 'Google',
  WALK_IN: 'Walk-in',
  OTHER: 'Other',
};

export const LOST_REASONS = [
  'Budget did not match',
  'Date unavailable',
  'Chose another artist',
  'No response',
  'Event cancelled',
  'Location too far',
  'Other',
];

// ---- Bookings ---------------------------------------------------------------
export const BOOKING_STATUSES = [
  'INQUIRY', 'CONTACTED', 'CONSULTATION_SCHEDULED', 'QUOTATION_SENT', 'AWAITING_ADVANCE',
  'CONFIRMED', 'IN_PREPARATION', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'RESCHEDULED',
] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];
export const BOOKING_STATUS_LABELS: Record<BookingStatus, string> = {
  INQUIRY: 'New inquiry',
  CONTACTED: 'Contacted',
  CONSULTATION_SCHEDULED: 'Consultation scheduled',
  QUOTATION_SENT: 'Quotation sent',
  AWAITING_ADVANCE: 'Awaiting advance',
  CONFIRMED: 'Confirmed',
  IN_PREPARATION: 'In preparation',
  IN_PROGRESS: 'In progress',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
  RESCHEDULED: 'Rescheduled',
};
export const BOOKING_STATUS_TONES: Record<BookingStatus, Tone> = {
  INQUIRY: 'accent',
  CONTACTED: 'info',
  CONSULTATION_SCHEDULED: 'info',
  QUOTATION_SENT: 'warning',
  AWAITING_ADVANCE: 'warning',
  CONFIRMED: 'success',
  IN_PREPARATION: 'success',
  IN_PROGRESS: 'success',
  COMPLETED: 'neutral',
  CANCELLED: 'danger',
  RESCHEDULED: 'success',
};
/** Statuses that hold the date: they count against capacity and block overlaps. */
export const BLOCKING_BOOKING_STATUSES: BookingStatus[] = ['CONFIRMED', 'IN_PREPARATION', 'IN_PROGRESS', 'COMPLETED', 'RESCHEDULED'];
/** Shown on the calendar as tentative holds; they do not block the date. */
export const TENTATIVE_BOOKING_STATUSES: BookingStatus[] = ['AWAITING_ADVANCE'];
/** Statuses an admin can choose before confirmation. */
export const PRE_CONFIRMATION_STATUSES: BookingStatus[] = ['INQUIRY', 'CONTACTED', 'CONSULTATION_SCHEDULED', 'QUOTATION_SENT', 'AWAITING_ADVANCE'];

export const EVENT_TYPES = [
  'Bridal', 'Engagement', 'Reception', 'Haldi', 'Mehendi', 'Sangeet / Cocktail', 'Pre-wedding shoot',
  'Photoshoot', 'Party / Occasion', 'Family function', 'Personal session', 'Other',
];

// ---- Services ---------------------------------------------------------------
export const SERVICE_CATEGORIES = [
  'Bridal', 'Engagement', 'Reception', 'Party', 'HD', 'Airbrush', 'Haldi', 'Mehendi', 'Pre-Wedding',
  'Photoshoot', 'Family', 'Personal Sessions',
];
export const PRICE_TYPE_LABELS = { FIXED: 'Fixed price', STARTING_AT: 'Starting at', ON_REQUEST: 'On request' } as const;
export type PriceType = keyof typeof PRICE_TYPE_LABELS;

// ---- Projects ---------------------------------------------------------------
export const PROJECT_TYPES = { WEDDING: 'Wedding', PHOTOSHOOT: 'Photoshoot', EVENT: 'Special event', GROUP: 'Group assignment', OTHER: 'Other' } as const;
export type ProjectType = keyof typeof PROJECT_TYPES;
export const PROJECT_STATUSES = { PLANNING: 'Planning', CONFIRMED: 'Confirmed', IN_PROGRESS: 'In progress', COMPLETED: 'Completed', CANCELLED: 'Cancelled' } as const;
export type ProjectStatus = keyof typeof PROJECT_STATUSES;
export const PROJECT_STATUS_TONES: Record<ProjectStatus, Tone> = {
  PLANNING: 'warning',
  CONFIRMED: 'success',
  IN_PROGRESS: 'success',
  COMPLETED: 'neutral',
  CANCELLED: 'danger',
};

// ---- Finance ----------------------------------------------------------------
export const PAYMENT_METHODS = { UPI: 'UPI', CASH: 'Cash', BANK_TRANSFER: 'Bank transfer', CARD: 'Card', ONLINE: 'Online payment', CHEQUE: 'Cheque', OTHER: 'Other' } as const;
export type PaymentMethod = keyof typeof PAYMENT_METHODS;
export const PAYMENT_KINDS = { ADVANCE: 'Advance', PARTIAL: 'Part payment', FINAL: 'Final payment', ADDITIONAL: 'Additional charge', REFUND: 'Refund' } as const;
export type PaymentKind = keyof typeof PAYMENT_KINDS;

export const EXPENSE_CATEGORIES = {
  MAKEUP_PRODUCTS: 'Makeup products',
  COSMETICS: 'Cosmetics',
  BRUSHES_TOOLS: 'Brushes & tools',
  SKINCARE: 'Skincare products',
  TRAVEL: 'Travel',
  FUEL: 'Fuel',
  ACCOMMODATION: 'Hotel & accommodation',
  ASSISTANT_PAYMENTS: 'Assistant payments',
  STAFF_SALARIES: 'Staff salaries',
  FREELANCE_ARTISTS: 'Freelance artists',
  MARKETING: 'Marketing & advertising',
  PHOTOGRAPHY: 'Photography',
  EQUIPMENT: 'Equipment',
  PACKAGING: 'Packaging',
  RENT_UTILITIES: 'Rent & utilities',
  MISCELLANEOUS: 'Miscellaneous',
} as const;
export type ExpenseCategory = keyof typeof EXPENSE_CATEGORIES;
export const RECURRING_FREQUENCIES = { WEEKLY: 'Weekly', MONTHLY: 'Monthly', QUARTERLY: 'Quarterly', YEARLY: 'Yearly' } as const;
export type RecurringFrequency = keyof typeof RECURRING_FREQUENCIES;

// ---- Team, calendar, inventory, tasks --------------------------------------
export const TEAM_ROLE_TITLES = {
  LEAD_ARTIST: 'Lead artist',
  MAKEUP_ARTIST: 'Makeup artist',
  HAIR_STYLIST: 'Hair stylist',
  ASSISTANT: 'Assistant',
  FREELANCER: 'Freelance artist',
  MANAGER: 'Studio manager',
  OTHER: 'Other',
} as const;
export type TeamRoleTitle = keyof typeof TEAM_ROLE_TITLES;
export const PAY_TYPES = { PER_SESSION: 'Per session', SALARY: 'Monthly salary', COMMISSION: 'Commission', NONE: 'Unpaid / owner' } as const;
export type PayType = keyof typeof PAY_TYPES;

export const BLOCK_KINDS = { HOLIDAY: 'Holiday', PERSONAL: 'Personal', TRAVEL: 'Travel', TEACHING: 'Teaching (academy)', OTHER: 'Other' } as const;
export type BlockKind = keyof typeof BLOCK_KINDS;

export const TASK_TYPES = { FOLLOW_UP: 'Follow-up', CONSULTATION: 'Consultation', TRIAL: 'Trial', PAYMENT_REMINDER: 'Payment reminder', OTHER: 'Task' } as const;
export type TaskType = keyof typeof TASK_TYPES;

export const ACTIVITY_TYPES = { NOTE: 'Note', CALL: 'Call', WHATSAPP: 'WhatsApp', EMAIL: 'Email', SMS: 'SMS', MEETING: 'Meeting', STATUS_CHANGE: 'Status change', QUOTATION: 'Quotation', PAYMENT: 'Payment', SYSTEM: 'System' } as const;
export type ActivityType = keyof typeof ACTIVITY_TYPES;

// ---- Extra charges, cancellations, consent ----------------------------------
/** Kinds of line added to a booking on top of the quoted amount (booking_items.kind). */
export const CHARGE_KINDS = {
  OVERTIME: 'Overtime',
  EARLY_START: 'Early-morning start',
  TRAVEL: 'Travel & stay',
  EXTRA_PERSON: 'Extra person',
  ADDON: 'Add-on',
  RESCHEDULE_FEE: 'Date-change fee',
  OTHER: 'Other charge',
} as const;
export type ChargeKind = keyof typeof CHARGE_KINDS;

export const CANCELLED_BY = { CLIENT: 'Client cancelled', STUDIO: 'Studio cancelled', NO_SHOW: 'Client did not show up' } as const;
export type CancelledBy = keyof typeof CANCELLED_BY;

export const WHATSAPP_CONSENT = { OPTED_IN: 'Agreed to WhatsApp updates', OPTED_OUT: 'Opted out of WhatsApp messages' } as const;
export type WhatsappConsent = keyof typeof WHATSAPP_CONSENT;
export const WHATSAPP_CONSENT_SOURCES = { WEBSITE_FORM: 'Website booking form', STAFF: 'Recorded by the team', WHATSAPP_REPLY: 'Replied on WhatsApp' } as const;
export type WhatsappConsentSource = keyof typeof WHATSAPP_CONSENT_SOURCES;

// ---- Client messages ---------------------------------------------------------
/**
 * Moments that send the client a message (message_automations / message_outbox.event).
 * Timed events run from the scheduler; offset_hours is relative to `anchor`.
 */
export const CLIENT_EVENTS = {
  LEAD_RECEIVED: { label: 'Request received', when: 'When a booking request arrives from the website', timed: false, anchor: null },
  BOOKING_CONFIRMED: { label: 'Booking confirmed', when: 'When a booking is confirmed', timed: false, anchor: null },
  PAYMENT_RECEIVED: { label: 'Payment received', when: 'When a payment is recorded', timed: false, anchor: null },
  CHARGE_ADDED: { label: 'Extra charge added', when: 'When overtime or another extra charge is added', timed: false, anchor: null },
  BOOKING_RESCHEDULED: { label: 'Date changed', when: 'When a booking is moved to a new date or time', timed: false, anchor: null },
  BOOKING_CANCELLED: { label: 'Booking cancelled', when: 'When a booking is cancelled', timed: false, anchor: null },
  ADVANCE_REMINDER: { label: 'Advance reminder', when: 'While a date is held waiting for the advance', timed: true, anchor: 'hours after the booking was put on hold' },
  BALANCE_REMINDER: { label: 'Balance reminder', when: 'Before the balance is due (Settings → Policies)', timed: true, anchor: null },
  EVENT_REMINDER: { label: 'Appointment reminder', when: 'Before the appointment', timed: true, anchor: 'hours relative to the start time' },
  THANK_YOU: { label: 'Thank you & review', when: 'After the appointment', timed: true, anchor: 'hours after the appointment' },
  ACADEMY_APPLICATION_RECEIVED: { label: 'Academy application received', when: 'When someone applies to the academy on the website', timed: false, anchor: null },
} as const;
export type ClientEvent = keyof typeof CLIENT_EVENTS;

export const MESSAGE_STATUS_LABELS = {
  PREPARED: 'Opened in WhatsApp',
  QUEUED: 'Sending',
  SENT: 'Sent',
  DELIVERED: 'Delivered',
  READ: 'Read',
  FAILED: 'Failed',
  RECEIVED: 'Received',
} as const;
export type MessageStatus = keyof typeof MESSAGE_STATUS_LABELS;

export const PRODUCT_CATEGORIES = {
  FOUNDATION: 'Foundation',
  CONCEALER: 'Concealer',
  LIPSTICK: 'Lipsticks',
  EYESHADOW: 'Eyeshadow',
  SKINCARE: 'Skincare',
  BRUSHES: 'Brushes',
  TOOLS: 'Tools',
  HAIR: 'Hair styling',
  OTHER: 'Other cosmetics',
} as const;
export type ProductCategory = keyof typeof PRODUCT_CATEGORIES;

export const options = {
  leadStatus: entries(LEAD_STATUS_LABELS),
  leadSource: entries(LEAD_SOURCE_LABELS),
  bookingStatus: entries(BOOKING_STATUS_LABELS),
  projectType: entries(PROJECT_TYPES),
  projectStatus: entries(PROJECT_STATUSES),
  paymentMethod: entries(PAYMENT_METHODS),
  paymentKind: entries(PAYMENT_KINDS),
  expenseCategory: entries(EXPENSE_CATEGORIES),
  recurringFrequency: entries(RECURRING_FREQUENCIES),
  teamRole: entries(TEAM_ROLE_TITLES),
  payType: entries(PAY_TYPES),
  blockKind: entries(BLOCK_KINDS),
  taskType: entries(TASK_TYPES),
  productCategory: entries(PRODUCT_CATEGORIES),
  chargeKind: entries(CHARGE_KINDS),
  cancelledBy: entries(CANCELLED_BY),
};
