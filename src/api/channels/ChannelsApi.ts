import type { ApiResult } from '@/api/ApiResponse.ts';
import { ChatsApi } from '@/api/chats/ChatsApi.ts';
import { ERROR_CODES } from '@/api/error.constants.ts';
import { ROUTES } from '@/constants/Routes.ts';
import { STATUSES } from '@/constants/Statuses.ts';
import { ServerApi } from '@/api/ServerApi.ts';
import { USING_MOCK } from '@/api/api.constants.ts';
import { chatUrl } from '@/api/chats/chats.constants.ts';
import { user } from '@/store/User.ts';
import { ApiError, ApiSuccess } from '@/api/ApiResponse.ts';
import {
  CHANNEL_AVATAR_URL,
  CHANNEL_LEAVE_URL,
  CHANNEL_READ_URL,
  CREATE_CHANNEL_URL,
  GET_CHANNELS_URL,
  channelMessagesUrl,
  channelSubscriberUrl,
  channelViewsUrl,
} from '@/api/channels/channels.constants.ts';
import type {
  ChannelDetailResponse,
  ChannelSubscriber,
  CreateChannelRequest,
  RecordChannelViewsRequest,
  RecordChannelViewsResponse,
  UpdateChannelRequest,
} from '@/api/channels/channels.types.ts';
import type {
  ChatDetailResponse,
  ChatMessage,
  ChatMuteResponse,
  ChatsResponse,
  ListMembersResponse,
  ListMessagesResponse,
  MessageCursor,
} from '@/api/chats/chats.types.ts';
import {
  allMockChannels,
  createMockChannel,
  findMockChannel,
  mockChannelSubscribers,
  removeMockChannel,
  toMockChannelChat,
  toMockChannelDetail,
  updateMockChannel,
} from '@/api/channels/channels.mock.ts';

const MOCK_DELAY_MS = 250;

const delay = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, MOCK_DELAY_MS));

const channelNotFound = (): ApiError =>
  new ApiError(ERROR_CODES.UNKNOWN_ERROR, 'Канал не найден', STATUSES.INTERNAL_SERVER_ERROR);

/** Приводит ответ чата к формату деталей канала, который ждёт UI. */
type BackendChannelDetail = Omit<ChatDetailResponse, 'role'> & {
  role: ChatDetailResponse['role'] | 'guest';
  is_subscribed: boolean;
  is_public: boolean;
  link?: string;
};

export const toChannelDetail = (detail: BackendChannelDetail): ChannelDetailResponse => ({
  chat: detail.chat,
  role: detail.role === 'creator' || detail.role === 'guest' ? detail.role : 'subscriber',
  is_subscribed: detail.is_subscribed ?? detail.role !== 'guest',
  is_muted: detail.is_muted ?? false,
  is_public: detail.is_public ?? false,
  publish_policy: 'creator',
  comments_enabled: detail.comments_enabled ?? true,
  link:
    detail.link && detail.chat.id
      ? new URL(
          `${ROUTES.HOME}/channels/${encodeURIComponent(detail.chat.id)}`,
          window.location.origin,
        ).href
      : '',
});

/**
 * API каналов. Работает через общие чатовые ручки бэкенда
 * (см. internal/messenger/delivery/http/router.go в backend-repo).
 */
export class ChannelsApi extends ServerApi {
  static async getChannels(): Promise<ApiResult<ChatsResponse>> {
    if (!USING_MOCK.CHANNELS) {
      return this._request<ChatsResponse>(GET_CHANNELS_URL, { method: 'GET' });
    }

    await delay();
    const items = allMockChannels().map(toMockChannelChat);
    return new ApiSuccess({ items }, 200);
  }

  static async getChannelDetail(
    id: string,
    preview = false,
    signal?: AbortSignal,
  ): Promise<ApiResult<ChannelDetailResponse>> {
    if (!USING_MOCK.CHANNELS) {
      const result = await this._request<BackendChannelDetail>(
        preview ? `${chatUrl(id)}/preview` : chatUrl(id),
        { method: 'GET', signal },
      );
      if (result instanceof ApiError) return result;
      return new ApiSuccess(toChannelDetail(result.data), result.status);
    }

    await delay();
    const channel = findMockChannel(id);
    if (!channel) return channelNotFound();

    return new ApiSuccess(toMockChannelDetail(channel), 200);
  }

  /** Публикации канала. */
  static async getChannelPosts(
    id: string,
    cursor: Pick<MessageCursor, 'before' | 'after'>,
    limit: number,
    signal?: AbortSignal,
  ): Promise<ApiResult<ListMessagesResponse>> {
    if (!USING_MOCK.CHANNELS) return ChatsApi.getMessages(id, cursor, undefined, limit, signal);

    await delay();
    const channel = findMockChannel(id);
    if (!channel) return channelNotFound();

    // Открытие канала подписчиком помечает публикации прочитанными.
    if (channel.isSubscribed) {
      channel.unreadCount = 0;
    }

    const items: ChatMessage[] = channel.posts.map((post) => ({
      id: post.id,
      user_id: channel.isCreator ? user.getId() : 'mock-author',
      chat_id: channel.id,
      content: post.content,
      type: 'text',
      is_edited: false,
      is_read: true,
      is_deleted: false,
      deleted_for_me: false,
      views_count: post.views,
      comments_count: post.comments?.length ?? 0,
      created_at: post.createdAt,
      updated_at: post.createdAt,
    }));

    const ordered = items.sort(
      (left, right) =>
        left.created_at.localeCompare(right.created_at) || left.id.localeCompare(right.id),
    );
    const boundary = cursor.after ?? cursor.before;
    const index = boundary ? ordered.findIndex((post) => post.id === boundary) : ordered.length;
    const candidates = cursor.after ? ordered.slice(index + 1) : ordered.slice(0, index).reverse();
    return new ApiSuccess(
      { items: candidates.slice(0, limit), has_more: candidates.length > limit },
      200,
    );
  }

  static async getPostComments(
    channelId: string,
    postId: string,
    before?: string,
  ): Promise<ApiResult<ListMessagesResponse>> {
    if (!USING_MOCK.CHANNELS) {
      const query = new URLSearchParams({ limit: '50' });
      if (before) query.set('before', before);
      return this._request<ListMessagesResponse>(
        `${channelMessagesUrl(channelId)}/${encodeURIComponent(postId)}/comments?${query}`,
      );
    }

    await delay();
    const channel = findMockChannel(channelId);
    const post = channel?.posts.find((item) => item.id === postId);
    if (!channel || !post) return channelNotFound();
    const comments = post.comments ?? [];
    const beforeIndex = before ? comments.findIndex((comment) => comment.id === before) : -1;
    const end = beforeIndex < 0 ? comments.length : beforeIndex;
    const start = Math.max(0, end - 50);
    const page = comments.slice(start, end).reverse();
    return new ApiSuccess({ items: page, has_more: start > 0 }, 200);
  }

  static async commentOnPost(
    channelId: string,
    postId: string,
    content: string,
    replyToMessageId?: string,
  ): Promise<ApiResult<ChatMessage>> {
    if (!USING_MOCK.CHANNELS) {
      return this._request<ChatMessage>(channelMessagesUrl(channelId), {
        method: 'POST',
        body: { content, type: 'text', reply_to_message_id: replyToMessageId ?? postId },
      });
    }

    await delay();
    const channel = findMockChannel(channelId);
    const post = channel?.posts.find((item) => item.id === postId);
    if (!channel || !post) return channelNotFound();
    const now = new Date().toISOString();
    const comment: ChatMessage = {
      id: `${postId}-comment-${(post.comments?.length ?? 0) + 1}`,
      user_id: user.getId(),
      chat_id: channel.id,
      reply_to: { id: replyToMessageId ?? postId },
      content,
      type: 'text',
      is_edited: false,
      is_read: true,
      is_deleted: false,
      deleted_for_me: false,
      author: { user_id: user.getId(), nickname: user.getName(), first_name: user.getName() },
      created_at: now,
      updated_at: now,
    };
    post.comments ??= [];
    post.comments.push(comment);
    return new ApiSuccess(comment, 201);
  }

  static async commentWithStickerOnPost(
    channelId: string,
    postId: string,
    stickerId: string,
    replyToMessageId?: string,
  ): Promise<ApiResult<ChatMessage>> {
    if (!USING_MOCK.CHANNELS) {
      return this._request<ChatMessage>(channelMessagesUrl(channelId), {
        method: 'POST',
        body: {
          type: 'sticker',
          sticker_id: stickerId,
          reply_to_message_id: replyToMessageId ?? postId,
        },
      });
    }

    await delay();
    const channel = findMockChannel(channelId);
    const post = channel?.posts.find((item) => item.id === postId);
    if (!channel || !post) return channelNotFound();
    const now = new Date().toISOString();
    const comment: ChatMessage = {
      id: postId + '-comment-' + ((post.comments?.length ?? 0) + 1),
      user_id: user.getId(),
      chat_id: channel.id,
      reply_to: { id: replyToMessageId ?? postId },
      sticker_id: stickerId,
      content: null,
      type: 'sticker',
      is_edited: false,
      is_read: true,
      is_deleted: false,
      deleted_for_me: false,
      author: { user_id: user.getId(), nickname: user.getName(), first_name: user.getName() },
      created_at: now,
      updated_at: now,
    };
    post.comments ??= [];
    post.comments.push(comment);
    return new ApiSuccess(comment, 201);
  }

  static async deletePostComment(
    channelId: string,
    commentId: string,
  ): Promise<ApiResult<ChatMessage>> {
    if (!USING_MOCK.CHANNELS) {
      const query = new URLSearchParams({ scope: 'everyone' });
      return this._request<ChatMessage>(
        `${channelMessagesUrl(channelId)}/${encodeURIComponent(commentId)}?${query}`,
        { method: 'DELETE' },
      );
    }

    await delay();
    const channel = findMockChannel(channelId);
    if (!channel) return channelNotFound();
    const post = channel.posts.find((item) =>
      item.comments?.some((comment) => comment.id === commentId),
    );
    const comment = post?.comments?.find((item) => item.id === commentId);
    if (!post || !comment) return channelNotFound();
    comment.is_deleted = true;
    comment.content = null;
    post.comments = post.comments?.filter((item) => item.id !== commentId);
    return new ApiSuccess(comment, 200);
  }

  /** Записать просмотры публикаций без раскрытия зрителей клиенту. */
  static async recordViews(
    id: string,
    messageIds: string[],
  ): Promise<ApiResult<RecordChannelViewsResponse>> {
    if (!USING_MOCK.CHANNELS) {
      const body: RecordChannelViewsRequest = { message_ids: messageIds };
      return this._request<RecordChannelViewsResponse>(channelViewsUrl(id), {
        method: 'POST',
        body,
      });
    }
    await delay();
    const channel = findMockChannel(id);
    if (!channel) return channelNotFound();
    const items = channel.posts
      .filter((post) => messageIds.includes(post.id))
      .map((post) => ({ message_id: post.id, views_count: ++post.views }));
    return new ApiSuccess({ items }, 200);
  }

  /** Отметить канал прочитанным до указанной публикации. */
  static async markRead(id: string, messageId: string): Promise<ApiResult<null>> {
    if (!USING_MOCK.CHANNELS) {
      return this._request<null>(CHANNEL_READ_URL(id), {
        method: 'PATCH',
        body: { message_id: messageId },
      });
    }

    await delay();
    return new ApiSuccess(null, 204);
  }

  /** Новая публикация от создателя канала. */
  static async publishPost(id: string, content: string): Promise<ApiResult<ChatMessage>> {
    if (!USING_MOCK.CHANNELS) {
      return this._request<ChatMessage>(channelMessagesUrl(id), {
        method: 'POST',
        body: { content, type: 'text' },
      });
    }

    const channel = findMockChannel(id);
    if (!channel) return channelNotFound();

    await delay();
    const now = new Date().toISOString();
    const post = {
      id: `${id}-post-${channel.posts.length + 1}`,
      content,
      views: 0,
      createdAt: now,
    };
    channel.posts.push(post);

    return new ApiSuccess(
      {
        id: post.id,
        user_id: user.getId(),
        chat_id: channel.id,
        content,
        type: 'text',
        is_edited: false,
        is_read: true,
        is_deleted: false,
        deleted_for_me: false,
        views_count: post.views,
        created_at: post.createdAt,
        updated_at: post.createdAt,
      },
      201,
    );
  }

  /** Подписка на публичный канал. */
  static async subscribe(id: string): Promise<ApiResult<ChannelDetailResponse>> {
    if (!USING_MOCK.CHANNELS) {
      const result = await this._request<BackendChannelDetail>(`${chatUrl(id)}/subscribe`, {
        method: 'POST',
      });
      if (result instanceof ApiError) return result;
      return new ApiSuccess(toChannelDetail(result.data), result.status);
    }

    await delay();
    const channel = findMockChannel(id);
    if (!channel) return channelNotFound();

    if (!channel.isSubscribed) {
      channel.isSubscribed = true;
      channel.subscribers += 1;
    }
    return new ApiSuccess(toMockChannelDetail(channel), 200);
  }

  /** Отписка/выход из канала. */
  static async leave(id: string): Promise<ApiResult<{ success: true }>> {
    if (!USING_MOCK.CHANNELS) {
      return this._request<{ success: true }>(CHANNEL_LEAVE_URL(id), { method: 'DELETE' });
    }

    await delay();
    const channel = findMockChannel(id);
    if (!channel) return channelNotFound();

    if (channel.isSubscribed && !channel.isCreator) {
      channel.isSubscribed = false;
      channel.subscribers = Math.max(0, channel.subscribers - 1);
    }
    return new ApiSuccess({ success: true }, 200);
  }

  static async setMuted(id: string, muted: boolean): Promise<ApiResult<ChatMuteResponse>> {
    if (!USING_MOCK.CHANNELS) return ChatsApi.setMuted(id, muted);

    await delay();
    const channel = findMockChannel(id);
    if (!channel) return channelNotFound();

    channel.isMuted = muted;
    return new ApiSuccess({ chat_id: id, is_muted: muted }, 200);
  }

  /** Создание канала. */
  static async createChannel(
    payload: CreateChannelRequest,
  ): Promise<ApiResult<ChannelDetailResponse>> {
    if (!USING_MOCK.CHANNELS) {
      const result = await this._request<BackendChannelDetail>(CREATE_CHANNEL_URL, {
        method: 'POST',
        body: {
          name: payload.name,
          description: payload.description,
          is_public: payload.is_public,
          comments_enabled: payload.comments_enabled,
        },
      });
      if (result instanceof ApiError) return result;
      return new ApiSuccess(toChannelDetail(result.data), result.status);
    }

    await delay();
    const channel = createMockChannel(payload);
    return new ApiSuccess(toMockChannelDetail(channel), 201);
  }

  /** Аватар канала. */
  static async uploadChannelAvatar(
    id: string,
    file: File,
  ): Promise<ApiResult<ChannelDetailResponse>> {
    if (!USING_MOCK.CHANNELS) {
      const body = new FormData();
      body.append('file', file);
      const result = await this._request<BackendChannelDetail>(CHANNEL_AVATAR_URL(id), {
        method: 'PUT',
        body,
      });
      if (result instanceof ApiError) return result;
      return new ApiSuccess(toChannelDetail(result.data), result.status);
    }

    await delay();
    const channel = findMockChannel(id);
    if (!channel) return channelNotFound();
    channel.iconUrl = file.name;
    return new ApiSuccess(toMockChannelDetail(channel), 200);
  }

  /** Редактирование канала. */
  static async updateChannel(
    id: string,
    payload: UpdateChannelRequest,
  ): Promise<ApiResult<ChannelDetailResponse>> {
    if (!USING_MOCK.CHANNELS) {
      const result = await this._request<BackendChannelDetail>(chatUrl(id), {
        method: 'PATCH',
        body: {
          name: payload.name,
          description: payload.description,
          set_description: true,
          is_public: payload.is_public,
          comments_enabled: payload.comments_enabled,
        },
      });
      if (result instanceof ApiError) return result;
      return new ApiSuccess(toChannelDetail(result.data), result.status);
    }

    await delay();
    const channel = findMockChannel(id);
    if (!channel) return channelNotFound();

    updateMockChannel(channel, payload);
    return new ApiSuccess(toMockChannelDetail(channel), 200);
  }

  /** Удаление канала вместе с публикациями. */
  static async deleteChannel(id: string): Promise<ApiResult<{ success: true }>> {
    if (!USING_MOCK.CHANNELS) {
      return this._request<{ success: true }>(chatUrl(id), { method: 'DELETE' });
    }

    await delay();
    removeMockChannel(id);
    return new ApiSuccess({ success: true }, 200);
  }

  /** Подписчики канала (участники чата). */
  static async getSubscribers(id: string): Promise<ApiResult<{ items: ChannelSubscriber[] }>> {
    if (!USING_MOCK.CHANNELS) {
      const result = await this._request<ListMembersResponse>(`${chatUrl(id)}/members`, {
        method: 'GET',
      });
      if (result instanceof ApiError) return result;
      const items: ChannelSubscriber[] = result.data.items.map((member) => ({
        user_id: member.user_id,
        name:
          [member.profile.first_name, member.profile.last_name].filter(Boolean).join(' ').trim() ||
          member.profile.nickname,
        initials: member.profile.nickname.slice(0, 2).toUpperCase(),
        status: member.is_online ? 'в сети' : 'не в сети',
        avatarUrl: member.profile.icon_url ?? null,
      }));
      return new ApiSuccess({ items }, result.status);
    }

    await delay();
    const channel = findMockChannel(id);
    if (!channel) return channelNotFound();

    const subscribers = channel.isCreator ? mockChannelSubscribers() : [];
    return new ApiSuccess({ items: subscribers }, 200);
  }

  /** Удаление подписчика (создатель канала). */
  static async removeSubscriber(id: string, userId: string): Promise<ApiResult<{ success: true }>> {
    if (!USING_MOCK.CHANNELS) {
      return this._request<{ success: true }>(channelSubscriberUrl(id, userId), {
        method: 'DELETE',
      });
    }

    await delay();
    return new ApiSuccess({ success: true }, 200);
  }
}
