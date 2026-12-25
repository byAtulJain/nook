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

export interface CreateFeedbackInput {
  name: string | null;
  email: string | null;
  topic: FeedbackTopic;
  message: string;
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
  toggleUpvote(itemId: number, voterHash: string): Promise<ToggleUpvoteResult | null>;
  addWaitlistSubscriber(email: string): Promise<WaitlistResult>;
  createFeedback(input: CreateFeedbackInput): Promise<{ id: number }>;
}
