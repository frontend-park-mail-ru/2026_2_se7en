import type { ApiResult } from '@/api/ApiResponse.ts';
import { ERROR_CODES } from '@/api/error.constants.ts';
import { STATUSES } from '@/constants/Statuses.ts';
import { USING_MOCK } from '@/api/api.constants.ts';
import { user } from '@/store/User.ts';
import { ApiError, ApiSuccess } from '@/api/ApiResponse.ts';
import type {
  ChannelDetailResponse,
  ChannelSubscriber,
  CreateChannelRequest,
  UpdateChannelRequest,
} from '@/api/channels/channels.types.ts';
import type { ChatMessage, ChatsResponse, ListMessagesResponse } from '@/api/chats/chats.types.ts';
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

const notImplemented = (): ApiError =>
  new ApiError(
    ERROR_CODES.UNKNOWN_ERROR,
    'API каналов ещё не подключено',
    STATUSES.INTERNAL_SERVER_ERROR,
  );

const channelNotFound = (): ApiError =>
  new ApiError(ERROR_CODES.UNKNOWN_ERROR, 'Канал не найден', STATUSES.INTERNAL_SERVER_ERROR);

/**
 * API каналов.
 */
export class ChannelsApi {
  static async getChannels(): Promise<ApiResult<ChatsResponse>> {
    if (!USING_MOCK.CHANNELS) return notImplemented();

    await delay();
    const items = allMockChannels().map(toMockChannelChat);
    return new ApiSuccess({ items }, 200);
  }

  static async getChannelDetail(id: string): Promise<ApiResult<ChannelDetailResponse>> {
    if (!USING_MOCK.CHANNELS) return notImplemented();

    await delay();
    const channel = findMockChannel(id);
    if (!channel) return channelNotFound();

    return new ApiSuccess(toMockChannelDetail(channel), 200);
  }

  /** Публикации канала. */
  static async getChannelPosts(id: string): Promise<ApiResult<ListMessagesResponse>> {
    if (!USING_MOCK.CHANNELS) return notImplemented();

    await delay();
    const channel = findMockChannel(id);
    if (!channel) return channelNotFound();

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
      created_at: post.createdAt,
      updated_at: post.createdAt,
    }));

    return new ApiSuccess({ items }, 200);
  }

  /** Новая публикация от создателя канала. */
  static async publishPost(id: string, content: string): Promise<ApiResult<ChatMessage>> {
    if (!USING_MOCK.CHANNELS) return notImplemented();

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

  /** Подписка на канал. */
  static async subscribe(id: string): Promise<ApiResult<ChannelDetailResponse>> {
    if (!USING_MOCK.CHANNELS) return notImplemented();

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
    if (!USING_MOCK.CHANNELS) return notImplemented();

    await delay();
    const channel = findMockChannel(id);
    if (!channel) return channelNotFound();

    if (channel.isSubscribed && !channel.isCreator) {
      channel.isSubscribed = false;
      channel.subscribers = Math.max(0, channel.subscribers - 1);
    }
    return new ApiSuccess({ success: true }, 200);
  }

  /** Выключение/включение звука канала. */
  static async setMuted(id: string, muted: boolean): Promise<ApiResult<ChannelDetailResponse>> {
    if (!USING_MOCK.CHANNELS) return notImplemented();

    await delay();
    const channel = findMockChannel(id);
    if (!channel) return channelNotFound();

    channel.isMuted = muted;
    return new ApiSuccess(toMockChannelDetail(channel), 200);
  }

  /** Создание канала. */
  static async createChannel(
    payload: CreateChannelRequest,
  ): Promise<ApiResult<ChannelDetailResponse>> {
    if (!USING_MOCK.CHANNELS) return notImplemented();

    await delay();
    const channel = createMockChannel(payload);
    return new ApiSuccess(toMockChannelDetail(channel), 201);
  }

  /** Редактирование канала. */
  static async updateChannel(
    id: string,
    payload: UpdateChannelRequest,
  ): Promise<ApiResult<ChannelDetailResponse>> {
    if (!USING_MOCK.CHANNELS) return notImplemented();

    await delay();
    const channel = findMockChannel(id);
    if (!channel) return channelNotFound();

    updateMockChannel(channel, payload);
    return new ApiSuccess(toMockChannelDetail(channel), 200);
  }

  /** Удаление канала вместе с публикациями. */
  static async deleteChannel(id: string): Promise<ApiResult<{ success: true }>> {
    if (!USING_MOCK.CHANNELS) return notImplemented();

    await delay();
    removeMockChannel(id);
    return new ApiSuccess({ success: true }, 200);
  }

  /** Подписчики канала. */
  static async getSubscribers(id: string): Promise<ApiResult<{ items: ChannelSubscriber[] }>> {
    if (!USING_MOCK.CHANNELS) return notImplemented();

    await delay();
    const channel = findMockChannel(id);
    if (!channel) return channelNotFound();

    const subscribers = channel.isCreator ? mockChannelSubscribers() : [];
    return new ApiSuccess({ items: subscribers }, 200);
  }

  /** Удаление подписчика (создатель канала). */
  static async removeSubscriber(
    _id: string,
    _userId: string,
  ): Promise<ApiResult<{ success: true }>> {
    if (!USING_MOCK.CHANNELS) return notImplemented();

    await delay();
    return new ApiSuccess({ success: true }, 200);
  }
}
