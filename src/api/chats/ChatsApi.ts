import type { ApiResult } from '@/api/ApiResponse.ts';
import { ServerApi } from '@/api/ServerApi.ts';
import { USING_MOCK } from '@/api/api.constants.ts';
import { joinSearchParams } from '@/helpers/JoinSearchParams.ts';
import { mockGetChats } from '@/api/chats/chats.mock.ts';
import type {
  ChatDetailResponse,
  ChatMember,
  ChatMessage,
  ChatMuteResponse,
  ChatsResponse,
  CreateGroupRequest,
  GetChatsParams,
  ListMembersResponse,
  ListMessagesResponse,
  MessageCursor,
  MessageDeleteScope,
  MessageNotificationPreview,
  UpdateGroupRequest,
} from '@/api/chats/chats.types.ts';
import {
  GET_CHATS_URL,
  SEARCH_MESSAGES_URL,
  chatMembersUrl,
  chatMessagesUrl,
  chatUrl,
} from '@/api/chats/chats.constants.ts';

/**
 * API чатов.
 */
export class ChatsApi extends ServerApi {
  static async getChats(params: GetChatsParams = {}): Promise<ApiResult<ChatsResponse>> {
    const paramsWithDefaults = { limit: 50, ...params };

    if (USING_MOCK.CHATS) {
      return mockGetChats(paramsWithDefaults);
    }

    return this._request<ChatsResponse>(`${GET_CHATS_URL}?${joinSearchParams(paramsWithDefaults)}`);
  }

  static getChat(id: string, signal?: AbortSignal): Promise<ApiResult<ChatDetailResponse>> {
    return this._request<ChatDetailResponse>(chatUrl(id), { signal });
  }

  static setMuted(id: string, muted: boolean): Promise<ApiResult<ChatMuteResponse>> {
    return this._request<ChatMuteResponse>(`${chatUrl(id)}/mute`, {
      method: 'PATCH',
      body: { is_muted: muted },
    });
  }

  static getNotificationPreview(chatId: string, messageId: string, signal: AbortSignal) {
    return this._request<MessageNotificationPreview>(
      `${chatMessagesUrl(chatId)}/${encodeURIComponent(messageId)}/notification-preview`,
      { cache: 'no-store', signal },
    );
  }

  static getMessages(
    id: string,
    before?: string | MessageCursor,
    search?: string,
    limit = 50,
    signal?: AbortSignal,
  ): Promise<ApiResult<ListMessagesResponse>> {
    const cursor = typeof before === 'string' ? { before } : before;
    const query = joinSearchParams({
      limit,
      ...cursor,
      ...(cursor?.from_unread && { context: true }),
      q: search,
    });

    return this._request<ListMessagesResponse>(`${chatMessagesUrl(id)}?${query}`, { signal });
  }

  static searchMessages(
    query: string,
    limit: number,
    before?: string,
  ): Promise<ApiResult<ListMessagesResponse>> {
    const params = new URLSearchParams({ q: query, limit: String(limit) });
    if (before) params.set('before', before);
    return this._request<ListMessagesResponse>(`${SEARCH_MESSAGES_URL}?${params}`);
  }

  static sendMessage(
    id: string,
    content: string,
    replyToMessageId?: string,
  ): Promise<ApiResult<ChatMessage>> {
    return this._request<ChatMessage>(chatMessagesUrl(id), {
      method: 'POST',
      body: {
        content,
        type: 'text',
        ...(replyToMessageId ? { reply_to_message_id: replyToMessageId } : {}),
      },
    });
  }

  static sendSticker(
    id: string,
    stickerId: string,
    replyToMessageId?: string,
  ): Promise<ApiResult<ChatMessage>> {
    return this._request<ChatMessage>(chatMessagesUrl(id), {
      method: 'POST',
      body: {
        type: 'sticker',
        sticker_id: stickerId,
        ...(replyToMessageId ? { reply_to_message_id: replyToMessageId } : {}),
      },
    });
  }

  static updateMessage(
    chatId: string,
    messageId: string,
    content: string,
    attachmentCaption = false,
  ): Promise<ApiResult<ChatMessage>> {
    return this._request<ChatMessage>(
      `${chatMessagesUrl(chatId)}/${encodeURIComponent(messageId)}`,
      {
        method: 'PATCH',
        body: { content, ...(attachmentCaption ? { attachment_caption: true } : {}) },
      },
    );
  }

  static deleteMessage(
    chatId: string,
    messageId: string,
    scope: MessageDeleteScope,
  ): Promise<ApiResult<ChatMessage>> {
    const query = new URLSearchParams({ scope });
    return this._request<ChatMessage>(
      `${chatMessagesUrl(chatId)}/${encodeURIComponent(messageId)}?${query}`,
      { method: 'DELETE' },
    );
  }

  static getMembers(id: string, signal?: AbortSignal): Promise<ApiResult<ListMembersResponse>> {
    return this._request<ListMembersResponse>(chatMembersUrl(id), { signal });
  }

  static createGroup(data: CreateGroupRequest): Promise<ApiResult<ChatDetailResponse>> {
    return this._request<ChatDetailResponse>(`${GET_CHATS_URL}/groups`, {
      method: 'POST',
      body: data,
    });
  }

  static updateGroup(id: string, data: UpdateGroupRequest): Promise<ApiResult<ChatDetailResponse>> {
    return this._request<ChatDetailResponse>(chatUrl(id), {
      method: 'PATCH',
      body: data,
    });
  }

  static deleteChat(id: string): Promise<ApiResult<void>> {
    return this._request<void>(chatUrl(id), { method: 'DELETE' });
  }

  static leaveGroup(id: string): Promise<ApiResult<void>> {
    return this._request<void>(`${chatUrl(id)}/leave`, {
      method: 'DELETE',
    });
  }

  static changeGroupCreator(
    chatId: string,
    userId: string,
    leave: boolean,
  ): Promise<ApiResult<void>> {
    return this._request<void>(`${chatUrl(chatId)}/transfer-creator`, {
      method: 'POST',
      body: { user_id: userId, leave },
    });
  }

  static removeMember(chatId: string, userId: string): Promise<ApiResult<void>> {
    return this._request<void>(`${chatMembersUrl(chatId)}/${encodeURIComponent(userId)}`, {
      method: 'DELETE',
    });
  }

  static addMember(chatId: string, userId: string): Promise<ApiResult<ChatMember>> {
    return this._request<ChatMember>(chatMembersUrl(chatId), {
      method: 'POST',
      body: { user_id: userId },
    });
  }

  static updateMemberRole(
    chatId: string,
    userId: string,
    role: 'admin' | 'member',
  ): Promise<ApiResult<ChatMember>> {
    return this._request<ChatMember>(
      `${chatMembersUrl(chatId)}/${encodeURIComponent(userId)}/role`,
      {
        method: 'PATCH',
        body: { role },
      },
    );
  }

  static uploadGroupAvatar(id: string, file: File): Promise<ApiResult<ChatDetailResponse>> {
    const body = new FormData();
    body.append('file', file);
    return this._request<ChatDetailResponse>(`${chatUrl(id)}/avatar`, { method: 'PUT', body });
  }

  static createDialog(peerId: string): Promise<ApiResult<ChatDetailResponse>> {
    return this._request<ChatDetailResponse>(`${GET_CHATS_URL}/dialogs`, {
      method: 'POST',
      body: { peer_id: peerId },
    });
  }
}
