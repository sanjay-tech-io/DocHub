/**
 * SAMPLE DATA for the creator dashboard prototype at #/sample/dashboard. None of it is real: no real
 * creator, buyer, product, order, session or payment. Nothing is sent to or read from the backend.
 */

export type Cover = 'teal' | 'orange' | 'sand';
export const COVERS: readonly { id: Cover; label: string }[] = [
  { id: 'teal', label: 'Teal' },
  { id: 'orange', label: 'Orange' },
  { id: 'sand', label: 'Sand' },
];
/** Cream on teal, teal on orange and sand. */
export const COVER_FILL: Record<Cover, string> = {
  teal: 'bg-teal text-cream',
  orange: 'bg-orange text-teal',
  sand: 'bg-sand text-teal',
};

export const STORE = {
  name: 'Sample Creator Studio',
  tagline:
    'Templates and practical guides for freelancers, plus one-hour sessions to talk through your work.',
  slug: 'sample-studio',
  domain: 'docstore.example',
  contactEmail: 'hello@example.com',
} as const;

export type Status =
  | 'Paid'
  | 'Completed'
  | 'Refund due'
  | 'Upcoming'
  | 'Refunded'
  | 'Unpublished'
  | 'Inactive'
  | 'Cancelled'
  | 'Published'
  | 'Active'
  | 'Draft';

/** The one order waiting for a refund. It appears on Home, Bookings and Payments. */
export const REFUND_ORDER = 'portfolio-cancelled';

export interface Order {
  id: string;
  date: string;
  item: string;
  buyer: string;
  amount: string;
  status: 'Paid' | 'Refund due' | 'Refunded';
}

export const ORDERS: readonly Order[] = [
  {
    id: 'o1',
    date: 'Today',
    item: 'Freelance Contract Kit',
    buyer: 'a***@example.com',
    amount: '₹799',
    status: 'Paid',
  },
  {
    id: 'o2',
    date: 'Today',
    item: 'Strategy call',
    buyer: 'b***@example.com',
    amount: '₹1,500',
    status: 'Paid',
  },
  {
    id: 'o3',
    date: 'Yesterday',
    item: 'Content Planner',
    buyer: 'c***@example.com',
    amount: '₹499',
    status: 'Paid',
  },
  {
    id: REFUND_ORDER,
    date: 'Yesterday',
    item: 'Portfolio review',
    buyer: 'd***@example.com',
    amount: '₹1,500',
    status: 'Refund due',
  },
  {
    id: 'o5',
    date: '2 days ago',
    item: 'Brand Identity Workbook',
    buyer: 'e***@example.com',
    amount: '₹1,199',
    status: 'Paid',
  },
  {
    id: 'o6',
    date: '2 days ago',
    item: 'Pitch Deck Template',
    buyer: 'f***@example.com',
    amount: '₹999',
    status: 'Paid',
  },
  {
    id: 'o7',
    date: '3 days ago',
    item: 'Strategy call',
    buyer: 'g***@example.com',
    amount: '₹1,500',
    status: 'Paid',
  },
  {
    id: 'o8',
    date: '4 days ago',
    item: 'Content Planner',
    buyer: 'h***@example.com',
    amount: '₹499',
    status: 'Refunded',
  },
];

export const CHECKLIST = [
  {
    title: 'Add your first product',
    text: 'Upload a file and we make the page-one preview.',
    action: 'Add product',
    href: '#/sample/dashboard/products/new',
  },
  {
    title: 'Open session slots',
    text: 'Set your weekly hours and your session price.',
    action: 'Set hours',
    href: '#/sample/dashboard/bookings?tab=availability',
  },
  {
    title: 'Complete KYC',
    text: 'Required to receive payouts.',
    action: 'Start KYC',
    href: '#/sample/dashboard/payments',
  },
  {
    title: 'Share your link',
    text: 'Send your storefront to your first customers.',
    action: 'Store settings',
    href: '#/sample/dashboard/store',
  },
] as const;
export const CHECKLIST_DONE = [true, true, false, false] as const;

export type ProductStatus = 'Published' | 'Unpublished' | 'Draft';
export interface Product {
  id: string;
  title: string;
  type: string;
  price: string;
  cover: Cover;
  status: ProductStatus;
  sold: number;
  preview: string;
}

const READY = 'Page 1 preview ready';
export const PRODUCTS: readonly Product[] = [
  {
    id: 'contract',
    title: 'Freelance Contract Kit',
    type: 'PDF · 24 pages',
    price: '₹799',
    cover: 'teal',
    status: 'Published',
    sold: 6,
    preview: READY,
  },
  {
    id: 'planner',
    title: 'Content Planner',
    type: 'Spreadsheet · 6 tabs',
    price: '₹499',
    cover: 'orange',
    status: 'Published',
    sold: 5,
    preview: READY,
  },
  {
    id: 'brand',
    title: 'Brand Identity Workbook',
    type: 'PDF · 36 pages',
    price: '₹1,199',
    cover: 'sand',
    status: 'Published',
    sold: 3,
    preview: READY,
  },
  {
    id: 'pitch',
    title: 'Pitch Deck Template',
    type: 'Presentation · 18 slides',
    price: '₹999',
    cover: 'teal',
    status: 'Published',
    sold: 3,
    preview: READY,
  },
  {
    id: 'invoice',
    title: 'Invoice and Proposal Pack',
    type: 'Word · 12 pages',
    price: '₹599',
    cover: 'orange',
    status: 'Unpublished',
    sold: 0,
    preview: READY,
  },
  {
    id: 'email',
    title: 'Email Templates Pack',
    type: 'Word · 10 templates',
    price: '₹699',
    cover: 'sand',
    status: 'Draft',
    sold: 0,
    preview: 'Preview generating',
  },
];

export const FILE_TYPES = ['PDF', 'Spreadsheet', 'Presentation', 'Word', 'Other'] as const;
export const NEW_PRODUCT = {
  title: 'Freelance Contract Kit',
  description: 'Contracts, scope templates and payment terms you can reuse with every client.',
  price: 799,
  minPrice: 49,
  priceStep: 50,
  slug: 'freelance-contract-kit',
  fileName: 'Freelance-Contract-Kit.pdf',
  fileDetails: '24 pages · 3.1 MB',
  fileType: 'PDF · 24 pages',
} as const;

const ROOM = 'Room opens 10 minutes before the start.';
export interface Booking {
  id: string;
  title: string;
  when: string;
  amount: string;
  state: 'Upcoming' | 'Completed' | 'Cancelled';
  note: string;
}
export const BOOKINGS: readonly Booking[] = [
  {
    id: 'b1',
    title: 'Strategy call',
    when: 'Tomorrow, 10:00 IST · a***@example.com',
    amount: '₹1,500',
    state: 'Upcoming',
    note: ROOM,
  },
  {
    id: 'b2',
    title: 'Portfolio review',
    when: 'In 3 days, 14:00 IST · b***@example.com',
    amount: '₹1,500',
    state: 'Upcoming',
    note: ROOM,
  },
  {
    id: 'b3',
    title: 'Strategy call',
    when: '5 days ago, 17:00 IST · c***@example.com',
    amount: '₹1,500',
    state: 'Completed',
    note: 'Session finished.',
  },
  {
    id: REFUND_ORDER,
    title: 'Portfolio review',
    when: 'Yesterday, 11:30 IST · d***@example.com',
    amount: '₹1,500',
    state: 'Cancelled',
    note: 'Cancelled. A refund is due to the buyer.',
  },
];

export const SESSION_TYPES = [
  { id: 'strategy', title: 'Strategy call', details: '45 min · ₹1,500', active: true },
  { id: 'portfolio', title: 'Portfolio review', details: '45 min · ₹1,500', active: true },
  { id: 'quick', title: 'Quick question', details: '15 min · ₹499', active: false },
] as const;

export const WEEK = [
  { day: 'Monday', hours: '10:00 to 17:00', open: true },
  { day: 'Tuesday', hours: '10:00 to 17:00', open: true },
  { day: 'Wednesday', hours: '10:00 to 17:00', open: true },
  { day: 'Thursday', hours: '10:00 to 17:00', open: true },
  { day: 'Friday', hours: '10:00 to 17:00', open: true },
  { day: 'Saturday', hours: '10:00 to 13:00', open: true },
  { day: 'Sunday', hours: '10:00 to 17:00', open: false },
] as const;
