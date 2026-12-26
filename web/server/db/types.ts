export const WISHLIST_CATEGORIES = [
  'notch-ui',
  'clipboard',
  'capture',
  'focus-media',
  'tasks',
] as const;

export type WishlistCategory = (typeof WISHLIST_CATEGORIES)[number];

export const WISHLIST_STATUSES = [
  'planned',
  'in-progress',
  'exploring',
  'shipped',
] as const;

export type WishlistStatus = (typeof WISHLIST_STATUSES)[number];

export const FEEDBACK_TOPICS = ['general', 'bug', 'praise', 'enterprise'] as const;

export type FeedbackTopic = (typeof FEEDBACK_TOPICS)[number];

export type StorageKind = 'postgres' | 'memory';

export const ANALYTICS_DEVICE_TYPES = ['desktop', 'tablet', 'mobile'] as const;
export type AnalyticsDeviceType = (typeof ANALYTICS_DEVICE_TYPES)[number];

export const ANALYTICS_RANGES = ['7d', '30d', '90d', 'all'] as const;
export type AnalyticsRange = (typeof ANALYTICS_RANGES)[number];

export interface WishlistItem {
  id: number;
  title: string;
  description: string;
  category: WishlistCategory;
  status: WishlistStatus;
  authorName: string;
  votes: number;
  voted: boolean;
  createdAt: string;
}

export interface CreateWishlistInput {
  title: string;
  description: string;
  category: WishlistCategory;
  authorName: string;
  voterHash: string;
}

export interface ToggleUpvoteResult {
  item: WishlistItem;
  toggled: 'added' | 'removed';
}

export interface WaitlistResult {
  alreadySubscribed: boolean;
}

export interface WaitlistSubscriber {
  id: number;
  email: string;
  createdAt: string;
}

export interface CreateFeedbackInput {
  name: string | null;
  email: string | null;
  topic: FeedbackTopic;
  message: string;
}

export interface FeedbackEntry extends CreateFeedbackInput {
  id: number;
  createdAt: string;
}

export interface RecordAnalyticsEventInput {
  eventName: string;
  visitorHash: string;
  path: string;
  referrerHost: string | null;
  deviceType: AnalyticsDeviceType;
  osName: string;
  browserName: string;
  countryCode: string | null;
  meta: Record<string, string | number | boolean>;
}

export interface AnalyticsDailyPoint {
  date: string;
  pageViews: number;
  uniqueVisitors: number;
  downloadClicks: number;
}

export interface AnalyticsBreakdownRow {
  label: string;
  count: number;
}

export interface AnalyticsRecentEvent {
  id: number;
  eventName: string;
  path: string;
  referrerHost: string | null;
  deviceType: AnalyticsDeviceType;
  osName: string;
  browserName: string;
  countryCode: string | null;
  meta: Record<string, string | number | boolean>;
  createdAt: string;
}

export interface AdminAnalyticsOverview {
  range: AnalyticsRange;
  generatedAt: string;
  storage: StorageKind;
  summary: {
    pageViews: number;
    uniqueVisitors: number;
    downloadClicks: number;
    conversionRate: number;
    totalEvents: number;
    waitlistCount: number;
    feedbackCount: number;
    wishlistCount: number;
    viewsLast24h: number;
  };
  dailySeries: AnalyticsDailyPoint[];
  downloadByLocation: AnalyticsBreakdownRow[];
  topEvents: AnalyticsBreakdownRow[];
  sectionFunnel: AnalyticsBreakdownRow[];
  topReferrers: AnalyticsBreakdownRow[];
  devices: AnalyticsBreakdownRow[];
  operatingSystems: AnalyticsBreakdownRow[];
  browsers: AnalyticsBreakdownRow[];
  recentEvents: AnalyticsRecentEvent[];
}

export interface Repository {
  readonly storage: StorageKind;
  init(): Promise<void>;
  close(): Promise<void>;
  ping(): Promise<boolean>;
  listWishlist(options: {
    category?: WishlistCategory | 'all';
    voterHash: string;
  }): Promise<WishlistItem[]>;
  createWishlistItem(input: CreateWishlistInput): Promise<WishlistItem>;
  updateWishlistStatus(itemId: number, status: WishlistStatus): Promise<WishlistItem | null>;
  deleteWishlistItem(itemId: number): Promise<boolean>;
  toggleUpvote(itemId: number, voterHash: string): Promise<ToggleUpvoteResult | null>;
  addWaitlistSubscriber(email: string): Promise<WaitlistResult>;
  listWaitlistSubscribers(): Promise<WaitlistSubscriber[]>;
  deleteWaitlistSubscriber(id: number): Promise<boolean>;
  createFeedback(input: CreateFeedbackInput): Promise<{ id: number }>;
  listFeedbackEntries(): Promise<FeedbackEntry[]>;
  deleteFeedbackEntry(id: number): Promise<boolean>;
  recordAnalyticsEvent(input: RecordAnalyticsEventInput): Promise<void>;
  getAnalyticsOverview(range: AnalyticsRange): Promise<AdminAnalyticsOverview>;
}
