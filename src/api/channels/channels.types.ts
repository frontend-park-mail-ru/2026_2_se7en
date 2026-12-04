import type { ChannelPublishPolicy, Chat } from '@/api/chats/chats.types.ts';

/**
 * Ответ GET /api/v1/channels/:id.
 */
export interface RecordChannelViewsRequest {
  message_ids: string[];
}

export interface ChannelViewCount {
  message_id: string;
  views_count: number;
}

export interface RecordChannelViewsResponse {
  items: ChannelViewCount[];
}

export interface ChannelDetailResponse {
  chat: Chat;
  /** Роль пользователя: создатель, подписчик или гость (не подписан). */
  role: 'creator' | 'subscriber' | 'guest';
  is_subscribed: boolean;
  is_muted: boolean;
  is_public: boolean;
  publish_policy: ChannelPublishPolicy;
  comments_enabled: boolean;
  link: string;
}

/**
 * Подписчик канала.
 */
export interface ChannelSubscriber {
  user_id: string;
  name: string;
  initials: string;
  status: string;
  avatarUrl?: string | null;
}

/**
 * Тело POST /api/v1/channels.
 */
export interface CreateChannelRequest {
  name: string;
  description?: string;
  icon_url?: string | null;
  is_public: boolean;
  publish_policy: ChannelPublishPolicy;
  comments_enabled: boolean;
}

/**
 * Тело PUT /api/v1/channels/:id.
 */
export interface UpdateChannelRequest {
  name: string;
  description: string | null;
  icon_url?: string | null;
  is_public: boolean;
  publish_policy: ChannelPublishPolicy;
  comments_enabled: boolean;
}
