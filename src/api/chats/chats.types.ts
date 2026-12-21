import type { Attachment } from '@/api/chats/attachments/AttachmentsApi.ts';

export type ChatType = 'dialog' | 'group' | 'channel';
export type MessageType = 'text' | 'sticker' | 'attachment';
export type MessageDeleteScope = 'me' | 'everyone';

/** Кто может публиковать записи в канале. */
export type ChannelPublishPolicy = 'creator' | 'subscribers';

/**
 * Предварительный просмотр последнего сообщения.
 */
export interface MessagePreview {
  id?: string;
  content?: string | null;
  type?: MessageType;
  created_at?: string;
  user_id?: string;
  is_read?: boolean;
  sticker_id?: string | null;
}

/**
 * Чат в формате ответа backend.
 */
export interface Chat {
  id?: string;
  type?: ChatType;
  name?: string | null;
  description?: string | null;
  icon_url?: string | null;
  is_online?: boolean;
  is_muted?: boolean;
  unread_count?: number;
  members_count?: number;
  last_message?: MessagePreview | null;
  created_at?: string;
  updated_at?: string;
}

/**
 * Ответ GET /api/v1/chats.
 */
export interface ChatsResponse {
  items: Chat[];
  next_after_time?: string;
  next_after_id?: string;
}

/**
 * Параметры GET /api/v1/chats.
 */
export interface GetChatsParams {
  limit?: number;
  after_time?: string;
  after_id?: string;
  q?: string;
  type?: ChatType;
}

export interface ChatDetailResponse {
  chat: Chat;
  role: 'creator' | 'admin' | 'member';
  is_public?: boolean;
  is_subscribed?: boolean;
  is_muted?: boolean;
  comments_enabled?: boolean;
}

export interface MessageNotificationPreview {
  title: string;
  body: string;
  avatar_url?: string;
}

export interface ChatMuteResponse {
  chat_id: string;
  is_muted: boolean;
}

export interface ChatMember {
  user_id: string;
  role: 'creator' | 'admin' | 'member';
  is_online?: boolean;
  profile: {
    id: string;
    user_id: string;
    nickname: string;
    first_name: string;
    last_name?: string | null;
    bio?: string | null;
    icon_id?: string | null;
    icon_url?: string | null;
  };
}

export interface ListMembersResponse {
  items: ChatMember[];
}

export interface ChatMessage {
  attachments?: Attachment[];
  id: string;
  user_id: string;
  chat_id: string;
  chat_name?: string;
  reply_to?: ChatMessageReply | null;
  sticker_id?: string | null;
  content?: string | null;
  type: MessageType;
  is_edited: boolean;
  is_read: boolean;
  is_deleted: boolean;
  deleted_for_me: boolean;
  views_count?: number;
  comments_count?: number;
  author?: {
    user_id: string;
    nickname: string;
    first_name: string;
    last_name?: string | null;
    icon_url?: string | null;
  };
  created_at: string;
  updated_at: string;
}

export interface ChatMessageReply {
  id: string;
  user_id?: string;
  nickname?: string;
  content?: string | null;
  sticker_id?: string | null;
  is_deleted?: boolean;
}

export interface ListMessagesResponse {
  items: ChatMessage[];
  first_unread_id?: string;
  context_included?: boolean;
  has_more_older?: boolean;
  has_more_newer?: boolean;
  has_more?: boolean;
}

export interface MessageCursor {
  before?: string;
  after?: string;
  from_unread?: boolean;
}

export interface CreateGroupRequest {
  name: string;
  description?: string;
  members: string[];
}

export interface UpdateGroupRequest {
  name: string;
  description: string | null;
  set_description: true;
  comments_enabled?: boolean;
}

/**
 * Чат, подготовленный для отображения в интерфейсе.
 */
export interface DisplayChat extends Chat {
  initials: string;
  isOnline: boolean;
  time: string;
  lastMessage: string;
  unreadCount: number;
  isSubscribed?: boolean;
  isMuted?: boolean;
  isPublic?: boolean;
  publishPolicy?: ChannelPublishPolicy;
  commentsEnabled?: boolean;
  isCreator?: boolean;
  link?: string;
}

/**
 * Параметры одного сообщения.
 */
export interface Message {
  attachments?: Attachment[];
  id: string | number;
  text: string;
  stickerId?: string;
  isOutgoing: boolean;
  isRead?: boolean;
  time: string;
  author?: {
    id?: string;
    name: string;
    avatarUrl?: string;
    initials?: string;
  };
  replyTo?: {
    thumbnail?: string;
    id: string;
    authorName: string;
    text: string;
    stickerId?: string;
  };
  dateLabel?: string;
  canEdit?: boolean;
  canDelete?: boolean;
  canCopy?: boolean;
  isDeleted?: boolean;
  deletedScope?: MessageDeleteScope;
  isEdited?: boolean;
  viewsLabel?: string;
  isChannel?: boolean;
  commentsCount?: number;
  commentsEnabled?: boolean;
  trackView?: boolean;
}
