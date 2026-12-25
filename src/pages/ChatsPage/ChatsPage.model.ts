import { ChannelsApi } from '@/api/channels/ChannelsApi.ts';
import type { ChatFilter } from '@/components/chat/chat.types.ts';
import { ChatsApi } from '@/api/chats/ChatsApi.ts';
import { ERROR_CODES } from '@/api/error.constants.ts';
import { STATUSES } from '@/constants/Statuses.ts';
import type { WsServerEvent } from '@/api/ws/ws.types.ts';
import { chatSocket } from '@/api/ws/WebSocketApi.ts';
import { debugError } from '@/helpers/DebugError.ts';
import { eventBus } from '@/helpers/EventBus.ts';
import { historyWindows } from './ChatHistoryWindows.ts';
import { showMessageNotification } from '@/helpers/Notifications.ts';
import { user } from '@/store/User.ts';
import { ApiError, type ApiResult } from '@/api/ApiResponse.ts';
import type {
  ChatDetailResponse,
  ChatMember,
  ChatMessage,
  DisplayChat,
  ListMessagesResponse,
  MessageCursor,
  MessageDeleteScope,
} from '@/api/chats/chats.types.ts';
import { type PageDirection, PagedWindow, type WindowReplay } from '@/helpers/PagedWindow.ts';
import { REMOTE_TYPING_TIMEOUT_MS, TYPING_IDLE_MS, TYPING_REFRESH_MS } from './chats.constants.ts';
import { Signal, batchSignals } from '@/reactive/Signal.ts';
import {
  attachmentCaption,
  sameDisplayChat,
  sortChatsByLastMessage,
  toDisplayChat,
  updateReplyPreview,
} from '@/helpers/chat.ts';
const CHATS_PAGE_SIZE = 20;
const MESSAGES_PAGE_SIZE = 50;
const HISTORY_SNAPSHOT_TTL_MS = 60_000;
const HISTORY_SNAPSHOT_MAX_BYTES = 128 * 1024;
const GROUP_MEMBER_ROLES: readonly string[] = ['creator', 'admin', 'member'];
type ChatCursor = { after_time: string; after_id: string };
interface ChannelPostsRequest {
  chatId: string;
  selectionVersion: number;
  pendingUpdates: Map<string, ChatMessage>;
}

interface MemberChangePayload {
  chat_id?: string;
  user_id?: string;
  member?: ChatMember;
  role?: string;
}

function isGroupMemberRole(role: unknown): role is ChatMember['role'] {
  return typeof role === 'string' && GROUP_MEMBER_ROLES.includes(role);
}

function shouldForgetChatHistory(status: number): boolean {
  return (
    status === STATUSES.UNAUTHORIZED ||
    status === STATUSES.FORBIDDEN ||
    status === STATUSES.NOT_FOUND
  );
}

function updatedAttachments(
  message: ChatMessage,
  current?: ChatMessage,
): ChatMessage['attachments'] {
  if (
    message.type !== 'attachment' ||
    current?.type !== 'attachment' ||
    message.is_deleted ||
    message.deleted_for_me
  )
    return message.attachments;

  const previous = current.attachments ?? [];
  return (
    message.attachments?.map((attachment) => {
      if (attachment.kind === 'document' || attachment.kind === 'voice') return attachment;
      const existing = previous.find(
        ({ id, url }) => id === attachment.id && url === attachment.url,
      );
      if (
        !existing ||
        existing.kind === 'document' ||
        existing.kind === 'voice' ||
        existing.kind !== attachment.kind
      )
        return attachment;
      const media = {
        ...attachment,
        preview_url: attachment.preview_url ?? existing.preview_url,
        width: attachment.width ?? existing.width,
        height: attachment.height ?? existing.height,
      };
      return media.kind === 'video' && existing.kind === 'video'
        ? { ...media, duration_ms: media.duration_ms ?? existing.duration_ms }
        : media;
    }) ?? current.attachments
  );
}

export class ChatsPageModel {
  readonly chats = new Signal<DisplayChat[]>([]);
  readonly activeChat = new Signal<DisplayChat | null>(null);
  readonly role = new Signal<'creator' | 'admin' | 'member' | null>(null);
  readonly messages = new Signal<ChatMessage[]>([]);
  readonly messageViewCounts = new Signal<Map<string, number>>(new Map());
  readonly messageMutation = new Signal<ChatMessage | null>(null);
  readonly channelCommentMutation = new Signal<ChatMessage | null>(null);
  readonly firstUnreadId = new Signal<string | undefined>(undefined);
  readonly members = new Signal<ChatMember[]>([]);
  readonly typingUsers = new Signal<string[]>([]);
  readonly isLoading = new Signal(true);
  readonly hasNetworkError = new Signal(false);
  readonly messagesLoading = new Signal(false);
  readonly messagesError = new Signal('');
  readonly membersLoading = new Signal(false);
  readonly membersError = new Signal('');
  readonly sendError = new Signal('');
  readonly sending = new Signal(false);
  readonly messagePagination = new PagedWindow<ChatMessage, MessageCursor>((cursor) =>
    this.fetchMessages(cursor),
  );
  private selectedChatId: string | null = null;
  private selectionVersion = 0;
  private dialogRequestVersion = 0;
  private chatFilter: ChatFilter = 'all';
  private chatListVersion = 0;
  private destroyed = false;
  private pendingChatsRefresh = false;
  private readonly chatEventVersions = new Map<string, number>();
  private readonly chatPreviewVersions = new Map<string, number>();
  private readonly deletedMessageIds = new Set<string>();
  private readonly pendingChatReceipts = new Set<string>();
  private refreshAfterMessageLoad = false;
  private pendingMessages: ChatMessage[] = [];
  private channelPostsRequest: ChannelPostsRequest | null = null;
  private selectionRequest?: AbortController;
  private selectionAllowed = false;
  private openingChanged = false;
  private selectedAccount = '';
  private firstPage?: {
    cursor: MessageCursor | null;
    result: Promise<ApiResult<ListMessagesResponse>>;
  };
  private readonly legacyReceipts = new Set<string>();
  private historyValidUntil = 0;
  private replayUpdates?: Map<string, ChatMessage>;
  private readonly offHistoryAuth: Array<() => void>;
  private readonly receivedChannelCommentIds = new Set<string>();
  private readonly deletedChannelCommentIds = new Set<string>();
  readonly chatPagination = new PagedWindow<DisplayChat & { id: string }, ChatCursor>((cursor) =>
    this.fetchChats(cursor, this.chatFilter, this.chatListVersion),
  );
  readonly chatListPaging = new Signal(this.chatPagination.state.value);
  private activityTimer: number | null = null;
  private presenceTimer: number | null = null;
  private localTypingChatId: string | null = null;
  private localTypingTimer: number | null = null;
  private lastTypingStart = 0;
  private readonly remoteTypingTimers = new Map<string, number>();
  private readonly offLoad: () => void;
  private readonly offSocketEvent: () => void;
  private readonly offSocketReconnect: () => void;
  constructor() {
    this.messagePagination.items.subscribe(() => {
      this.messages.value = [...this.messagePagination.items.value].reverse();
    });
    this.chatPagination.state.subscribe(() => {
      const state = this.chatPagination.state.value;
      const pending = state.pending === 'refresh' ? null : state.pending;
      const last = this.chatListPaging.value;
      if (
        state.previous !== last.previous ||
        state.next !== last.next ||
        state.error !== last.error ||
        pending !== last.pending
      )
        this.chatListPaging.value = { ...state, pending };
    });
    this.chatPagination.items.subscribe(() => {
      const previous = this.chats.value;
      const known = new Map(previous.map((chat) => [chat.id, chat]));
      const chats = sortChatsByLastMessage(this.chatPagination.items.value).map((chat) => {
        const last = known.get(chat.id);
        return last && (last === chat || sameDisplayChat(chat, last)) ? last : chat;
      });
      if (
        chats.length === previous.length &&
        chats.every((chat, index) => chat === previous[index])
      )
        return;
      this.chats.value = chats;
      const selected = chats.find((chat) => chat.id === this.selectedChatId);
      if (this.selectionAllowed && selected && selected !== known.get(selected.id)) {
        const active = this.activeChat.value;
        this.activeChat.value =
          active?.id === selected.id
            ? { ...active, ...selected, isMuted: selected.isMuted ?? active.isMuted }
            : selected;
      }
    });
    this.offLoad = eventBus.on('chats:load', () => {
      void this.loadChats(true);
    });
    this.offSocketEvent = eventBus.on('ws:event', (event) => this.handleSocketEvent(event));
    this.offSocketReconnect = eventBus.on('ws:reconnected', () => {
      void this.reconcileAfterReconnect();
    });
    const clearHistory = () => {
      this.historyValidUntil = 0;
      this.deletedMessageIds.clear();
      this.closeChat(false);
    };
    this.offHistoryAuth = [
      eventBus.on('ws:disconnected', () => {
        this.historyValidUntil = 0;
      }),
      eventBus.on('user:login', clearHistory),
      eventBus.on('user:logout', clearHistory),
      eventBus.on('auth:unauthorized', clearHistory),
    ];
  }
  start(loadInitially = true): void {
    if (loadInitially) void this.loadChats(true);
    this.presenceTimer = window.setInterval(() => {
      if (!document.hidden) {
        void this.loadChats(false);
        void this.loadChatReceipts(true);
      }
    }, 10000);
  }
  destroy(): void {
    this.rememberHistoryWindow();
    this.selectionRequest?.abort();
    this.destroyed = true;
    window.clearInterval(this.presenceTimer ?? undefined);
    this.chatListVersion += 1;
    this.chatPagination.reset();
    this.dialogRequestVersion += 1;
    this.selectionVersion += 1;
    this.resetMessages();
    window.clearTimeout(this.activityTimer ?? undefined);
    this.stopTyping();
    this.clearRemoteTyping();
    this.offLoad();
    this.offSocketEvent();
    this.offSocketReconnect();
    this.offHistoryAuth.forEach((unsubscribe) => unsubscribe());
    chatSocket.unsubscribeAll();
  }
  searchMessages(chatId: string, query: string, before?: string) {
    return ChatsApi.getMessages(chatId, before, query);
  }
  private async fetchChats(cursor: ChatCursor | null, filter: ChatFilter, version: number) {
    const previewVersions = new Map(this.chatPreviewVersions);
    const items: (DisplayChat & { id: string })[] = [];
    // Каналы приходят из общего списка чатов бэкенда (type=channel).
    const type =
      filter === 'dialog' || filter === 'group' || filter === 'channel' ? filter : undefined;
    do {
      const response = await ChatsApi.getChats({
        ...cursor,
        type,
        limit: CHATS_PAGE_SIZE - items.length,
      });
      if (response instanceof ApiError) return response;
      if (version !== this.chatListVersion) return { items: [], next: null };
      for (const chat of response.data?.items ?? []) {
        if (!chat.id || (filter === 'unread' && (chat.type === 'channel' || !chat.unread_count)))
          continue;
        if (
          chat.last_message?.id &&
          (!chat.last_message.user_id || typeof chat.last_message.is_read !== 'boolean')
        ) {
          this.legacyReceipts.add(chat.id);
        } else {
          this.legacyReceipts.delete(chat.id);
        }
        const knownChat = this.chats.value.find((item) => item.id === chat.id);
        const known = knownChat?.last_message;
        const preview =
          knownChat && previewVersions.get(chat.id) !== this.chatPreviewVersions.get(chat.id)
            ? known
            : chat.last_message;
        const lastMessage =
          preview?.id && this.deletedMessageIds.has(preview.id)
            ? undefined
            : preview?.id && known?.id === preview.id
              ? {
                  ...preview,
                  user_id: preview.user_id ?? known.user_id,
                  is_read: known.is_read || (preview.is_read ?? known.is_read),
                  sticker_id: preview.sticker_id ?? known.sticker_id,
                }
              : preview;
        items.push({ ...toDisplayChat({ ...chat, last_message: lastMessage }), id: chat.id });
      }
      cursor =
        response.data?.next_after_time && response.data?.next_after_id
          ? { after_time: response.data.next_after_time, after_id: response.data.next_after_id }
          : null;
    } while (filter === 'unread' && cursor && items.length < CHATS_PAGE_SIZE);
    // // Мок-каналы — использовались до перехода на реальный бэкенд.
    // if (USING_MOCK.CHANNELS) {
    //   const channels = await ChannelsApi.getChannels();
    //   if (version !== this.chatListVersion) return { items: [], next: null };
    //   if (!(channels instanceof ApiError)) {
    //     for (const chat of channels.data?.items ?? []) {
    //       if (!chat.id) continue;
    //       if (filter === 'dialog' || filter === 'group') continue;
    //       if (filter === 'unread' && !chat.unread_count) continue;
    //       if (filter === 'channel' && chat.type !== 'channel') continue;
    //       items.push({ ...toDisplayChat(chat), id: chat.id });
    //     }
    //   }
    // }
    return { items, next: cursor };
  }
  setChatFilter(filter: ChatFilter): void {
    if (filter === this.chatFilter) return;
    this.chatFilter = filter;
    this.chatListVersion += 1;
    this.pendingChatsRefresh = false;
    this.chatPagination.reset();
    void this.loadChats(true);
  }
  async loadChats(showLoading = false): Promise<void> {
    if (this.destroyed) return;
    if (this.chatPagination.state.value.pending) {
      this.pendingChatsRefresh = true;
      return;
    }
    const version = this.chatListVersion;
    if (showLoading) this.isLoading.value = true;
    this.hasNetworkError.value = false;
    const response = await this.chatPagination.load('refresh');
    if (version !== this.chatListVersion) return;
    if (response instanceof ApiError && response.status !== STATUSES.UNAUTHORIZED) {
      if (response.code === ERROR_CODES.NETWORK_ERROR && this.chats.value.length === 0) {
        this.hasNetworkError.value = true;
      } else {
        debugError(response.message);
      }
    }
    this.isLoading.value = false;
    if (!response) void this.loadChatReceipts();
    await this.flushChatsRefresh();
  }
  async loadMoreChats(direction: PageDirection): Promise<void> {
    const response = await this.chatPagination.load(direction);
    if (!response) void this.loadChatReceipts();
    await this.flushChatsRefresh();
  }
  private async loadChatReceipts(refreshUnread = false, chatId?: string): Promise<void> {
    const accountId = user.getId();
    const chats = this.chats.value.filter((chat) => {
      const lastMessage = chat.last_message;
      return (
        chat.id &&
        (!chatId || chat.id === chatId) &&
        chat.type !== 'channel' &&
        lastMessage?.id &&
        (!lastMessage.user_id ||
          lastMessage.is_read === undefined ||
          (refreshUnread &&
            this.legacyReceipts.has(chat.id) &&
            lastMessage.user_id === accountId &&
            !lastMessage.is_read))
      );
    });

    for (let offset = 0; offset < chats.length; offset += 4) {
      if (this.destroyed || user.getId() !== accountId) return;
      await Promise.all(
        chats.slice(offset, offset + 4).map(async (chat) => {
          const id = chat.id!;
          const messageId = chat.last_message!.id!;
          if (this.pendingChatReceipts.has(messageId)) return;
          this.pendingChatReceipts.add(messageId);
          try {
            const response = await ChatsApi.getMessages(id, undefined, undefined, 1);
            if (this.destroyed || user.getId() !== accountId || !response.success) return;
            const latest = response.data.items[0];
            if (latest?.id === messageId) {
              const known = this.chats.value.find((chat) => chat.id === id)?.last_message;
              if (!known || known.id !== messageId) return;
              const isRead = known.is_read === true || latest.is_read;
              if (known.user_id === latest.user_id && known.is_read === isRead) return;
              this.chatPagination.updateItems((current) => {
                const preview = current.last_message;
                if (current.id !== id || preview?.id !== messageId) return current;
                return {
                  ...current,
                  last_message: {
                    ...preview,
                    user_id: latest.user_id,
                    is_read: isRead,
                    sticker_id: latest.sticker_id ?? preview.sticker_id,
                  },
                };
              });
            }
          } finally {
            this.pendingChatReceipts.delete(messageId);
          }
        }),
      );
    }
  }
  private async flushChatsRefresh(): Promise<void> {
    if (!this.pendingChatsRefresh || this.chatPagination.state.value.pending) return;
    this.pendingChatsRefresh = false;
    await this.loadChats();
  }
  private discardHistorySnapshot(id: string): void {
    historyWindows.invalidate(id);
    if (id === this.selectedChatId) this.historyValidUntil = 0;
  }

  private handleHistoryError(id: string, status: number): void {
    this.discardHistorySnapshot(id);
    if (!shouldForgetChatHistory(status)) return;
    historyWindows.delete(id);
    if (this.selectedChatId === id) this.removeCurrentChat();
    eventBus.emit('chats:access-lost', { id });
  }

  private rememberHistoryWindow(): void {
    const id = this.selectedChatId;
    const account = user.getId();
    if (
      !id ||
      !account ||
      account !== this.selectedAccount ||
      !this.selectionAllowed ||
      this.activeChat.value?.id !== id ||
      this.activeChat.value.type === 'channel'
    )
      return;
    const position = this.messagePagination.windowPosition();
    if (!position) return;
    const messages = this.messages.value;
    const storeMessages =
      this.historyValidUntil > Date.now() &&
      chatSocket.isConnected() &&
      !this.messagesLoading.value &&
      !this.messagePagination.state.value.pending &&
      messages.length > 0 &&
      messages.every((message) => message.chat_id === id) &&
      new Blob([JSON.stringify(messages)]).size <= HISTORY_SNAPSHOT_MAX_BYTES;
    historyWindows.set(id, {
      ...position,
      ...(storeMessages && {
        snapshot: { messages: [...messages], until: this.historyValidUntil },
      }),
    });
  }

  async selectChat(
    id: string,
    messageId?: string,
    channelSource?: 'link' | 'search',
    cursor?: MessageCursor,
    returning = false,
  ): Promise<boolean> {
    this.rememberHistoryWindow();
    const previousWindow = historyWindows.get(id);
    const remembered = returning ? previousWindow : undefined;
    const start = remembered?.atLatest
      ? undefined
      : remembered?.cursor?.from_unread
        ? cursor
        : (remembered?.cursor ?? cursor);
    const replay = remembered && {
      cursor: start ?? null,
      pageCount: remembered.pageCount,
      anchor: messageId,
      fallback: start === cursor ? undefined : cursor,
    };
    this.selectionRequest?.abort();
    const controller = new AbortController();
    this.selectionRequest = controller;
    const account = user.getId();
    this.selectedAccount = account;
    const version = ++this.selectionVersion;
    const current = () =>
      !controller.signal.aborted &&
      !this.destroyed &&
      version === this.selectionVersion &&
      Boolean(account) &&
      user.getIsAuth() &&
      account === user.getId();
    const fail = (status: number, message: string): false => {
      if (!current()) return false;
      batchSignals(() => {
        this.handleHistoryError(id, status);
        controller.abort();
        this.firstPage = undefined;
        this.selectionAllowed = false;
        this.activeChat.value = null;
        this.members.value = [];
        this.resetMessages();
        this.messagesError.value = message;
        this.messagesLoading.value = false;
      });
      return false;
    };
    const listed = this.chats.value.find((chat) => chat.id === id);
    batchSignals(() => {
      if (this.selectedChatId !== id) {
        this.stopTyping();
        this.clearRemoteTyping();
        this.receivedChannelCommentIds.clear();
        this.deletedChannelCommentIds.clear();
      }
      this.selectedChatId = id;
      this.selectionAllowed = false;
      this.openingChanged = false;
      this.firstPage = undefined;
      this.historyValidUntil = 0;
      this.resetMessages(!messageId && !returning, cursor);
      this.replayUpdates = new Map();
      this.messagesError.value = '';
      this.sendError.value = '';
      this.messagesLoading.value = true;
      if (this.members.value.length) this.members.value = [];
      this.membersLoading.value = false;
      this.membersError.value = '';
      this.activeChat.value = null;
      this.role.value = null;
    });
    if (!current()) return false;
    const firstCursor = replay
      ? replay.cursor
      : (cursor ?? (!messageId && !returning ? { from_unread: true } : null));
    const beginHistory = (channel = false) => {
      const cursor = channel ? null : firstCursor;
      const result = channel
        ? ChannelsApi.getChannelPosts(id, {}, MESSAGES_PAGE_SIZE, controller.signal)
        : ChatsApi.getMessages(
            id,
            cursor ?? undefined,
            undefined,
            MESSAGES_PAGE_SIZE,
            controller.signal,
          );
      this.firstPage = { cursor, result };
      void result.then((response) => {
        if (response instanceof ApiError && shouldForgetChatHistory(response.status))
          fail(response.status, response.message);
      });
    };
    let chatDetail;
    if (!channelSource && listed?.type !== 'channel') {
      const detailRequest = ChatsApi.getChat(id, controller.signal);
      if (listed) beginHistory();
      chatDetail = await detailRequest;
      if (!current()) return false;
      if (chatDetail instanceof ApiError) return fail(chatDetail.status, chatDetail.message);
      if (this.openingChanged)
        return this.selectChat(id, messageId, channelSource, cursor, returning);
    }
    if (channelSource || listed?.type === 'channel' || chatDetail?.data.chat.type === 'channel') {
      if (!channelSource && listed?.type === 'channel' && listed.isSubscribed === true)
        beginHistory(true);
      let detail = await ChannelsApi.getChannelDetail(
        id,
        channelSource === 'link',
        controller.signal,
      );
      if (!current()) return false;
      if (
        channelSource === 'search' &&
        detail instanceof ApiError &&
        detail.status === STATUSES.NOT_FOUND
      ) {
        detail = await ChannelsApi.getChannelDetail(id, true, controller.signal);
        if (!current()) return false;
      }
      if (detail instanceof ApiError) return fail(detail.status, detail.message);
      if (this.openingChanged)
        return this.selectChat(id, messageId, channelSource, cursor, returning);
      if (detail.data.chat.id !== id) return fail(STATUSES.FORBIDDEN, 'Чат недоступен');
      this.selectionAllowed = true;
      const loading = batchSignals(() => {
        const existing = this.chats.value.find((chat) => chat.id === id);
        this.activeChat.value = {
          ...toDisplayChat({ ...existing, ...detail.data.chat }),
          isSubscribed: detail.data.is_subscribed,
          isMuted: detail.data.is_muted,
          isPublic: detail.data.is_public,
          publishPolicy: detail.data.publish_policy,
          commentsEnabled: detail.data.comments_enabled,
          isCreator: detail.data.role === 'creator',
          link: detail.data.link,
        };
        this.role.value =
          detail.data.role === 'creator'
            ? 'creator'
            : detail.data.role === 'subscriber'
              ? 'member'
              : null;
        if (detail.data.is_subscribed) return this.loadMessages(id, version);
        this.firstPage = undefined;
        this.messagesLoading.value = false;
      });
      await loading;
      return current() && (!messageId || this.loadUntilMessage(messageId, current));
    }
    const detail = chatDetail;
    if (!detail || detail.data.chat.id !== id || !isGroupMemberRole(detail.data.role))
      return fail(STATUSES.FORBIDDEN, 'Чат недоступен');
    if (!this.firstPage) beginHistory();
    this.selectionAllowed = true;
    const loads = batchSignals(() => {
      const existing = this.chats.value.find((chat) => chat.id === id);
      this.activeChat.value = {
        ...toDisplayChat({ ...existing, ...detail.data.chat }),
        isMuted: detail.data.is_muted ?? false,
      };
      this.role.value = detail.data.role;
      const reusable =
        remembered ??
        (!messageId && previousWindow?.atLatest && !detail.data.chat.unread_count
          ? previousWindow
          : undefined);
      const snapshot = reusable?.snapshot;
      if (
        snapshot &&
        snapshot.until > Date.now() &&
        chatSocket.isConnected() &&
        historyWindows.get(id) === reusable &&
        (!messageId || snapshot.messages.some((message) => message.id === messageId))
      ) {
        this.messages.value = remembered
          ? [...snapshot.messages]
          : snapshot.messages.slice(-MESSAGES_PAGE_SIZE);
      }
      chatSocket.subscribe(id);
      return Promise.all([this.loadMessages(id, version, replay), this.loadMembers(id, version)]);
    });
    await loads;
    if (!current()) return false;
    if (!messageId) return true;
    if (returning) return this.messages.value.some((message) => message.id === messageId);
    return this.loadUntilMessage(messageId, current);
  }

  private async loadUntilMessage(messageId: string, current: () => boolean): Promise<boolean> {
    const hasMessage = () => this.messages.value.some((message) => message.id === messageId);
    while (
      current() &&
      !hasMessage() &&
      this.messagePagination.state.value.next &&
      !this.messagesError.value
    ) {
      const oldestId = this.messages.value[0]?.id;
      await this.loadMoreMessages('next');
      if (this.messages.value[0]?.id === oldestId) break;
    }
    return current() && hasMessage();
  }

  private consumeFirstPage(cursor: MessageCursor | null) {
    const first = this.firstPage;
    this.firstPage = undefined;
    if (
      first &&
      first.cursor?.before === cursor?.before &&
      first.cursor?.after === cursor?.after &&
      first.cursor?.from_unread === cursor?.from_unread
    )
      return first.result;
  }
  private async fetchMessages(cursor: MessageCursor | null) {
    const id = this.selectedChatId!;
    const version = this.selectionVersion;
    if (this.activeChat.value?.type === 'channel')
      return this.fetchChannelPostPage(id, version, cursor);
    const signal = this.selectionRequest?.signal;
    let result = await (this.consumeFirstPage(cursor) ??
      ChatsApi.getMessages(id, cursor ?? undefined, undefined, MESSAGES_PAGE_SIZE, signal));
    if (
      result instanceof ApiError &&
      !signal?.aborted &&
      cursor?.from_unread &&
      result.code === ERROR_CODES.NETWORK_ERROR
    ) {
      result = await ChatsApi.getMessages(id, undefined, undefined, MESSAGES_PAGE_SIZE, signal);
    }
    if (result instanceof ApiError) return result;
    const reconcile = (item: ChatMessage) => {
      const current = this.replayUpdates?.get(item.id) ?? item;
      const reply = current.reply_to?.id && this.replayUpdates?.get(current.reply_to.id);
      return reply ? updateReplyPreview(current, reply) : current;
    };
    const items = (result.data?.items ?? []).map(reconcile);
    const firstUnreadId = result.data?.first_unread_id;
    if (result.data.context_included) {
      if (version === this.selectionVersion) this.firstUnreadId.value = firstUnreadId;
      return {
        items,
        next:
          result.data.has_more_older && items.length
            ? { before: items[items.length - 1].id }
            : null,
        previous: result.data.has_more_newer && items.length ? { after: items[0].id } : null,
      };
    }
    if (firstUnreadId && version === this.selectionVersion) {
      this.firstUnreadId.value = firstUnreadId;
      const remaining = MESSAGES_PAGE_SIZE - items.length;
      if (cursor?.from_unread && items.length && remaining > 0) {
        const older = await ChatsApi.getMessages(
          id,
          { before: firstUnreadId },
          undefined,
          remaining,
          signal,
        );
        if (!(older instanceof ApiError)) {
          const earlier = older.data.items.map(reconcile);
          return {
            items: [...items].reverse().concat(earlier),
            next: earlier.length === remaining ? { before: earlier[earlier.length - 1].id } : null,
            previous: result.data.has_more ? { after: items[items.length - 1].id } : null,
          };
        }
        if (shouldForgetChatHistory(older.status)) return older;
      }
    }
    if (firstUnreadId || cursor?.after) {
      return {
        items: [...items].reverse(),
        next: items.length ? { before: items[0].id } : null,
        previous:
          result.data?.has_more && items.length ? { after: items[items.length - 1].id } : null,
      };
    }
    return {
      items,
      next: items.length === MESSAGES_PAGE_SIZE ? { before: items[items.length - 1].id } : null,
      previous: cursor?.before && items.length ? { after: items[0].id } : null,
    };
  }
  private resetMessages(fromUnread = false, cursor?: MessageCursor): void {
    if (this.messageViewCounts.value.size) this.messageViewCounts.value = new Map();
    this.channelPostsRequest = null;
    this.replayUpdates = undefined;
    this.pendingMessages = [];
    this.refreshAfterMessageLoad = false;
    this.firstUnreadId.value = undefined;
    this.messagePagination.reset(cursor ?? (fromUnread ? { from_unread: true } : null));
    if (this.messages.value.length) this.messages.value = [];
  }
  async loadLatestMessages(): Promise<boolean> {
    if (
      !this.selectedChatId ||
      (this.activeChat.value?.type === 'channel' && !this.activeChat.value.isSubscribed)
    )
      return false;
    const pagination = this.messagePagination.state.value;
    if (!pagination.previous && !pagination.pending) return true;
    if (pagination.pending === 'latest') return false;

    const version = this.selectionVersion;
    const result = await this.messagePagination.loadLatest();
    if (version !== this.selectionVersion) return false;
    if (result instanceof ApiError) {
      this.finishMessageLoad();
      eventBus.emit('snackbar:show', { text: result.message, type: 'error' });
      return false;
    }

    this.firstUnreadId.value = undefined;
    this.finishMessageLoad();
    return true;
  }
  async loadMessages(
    id = this.selectedChatId,
    version = this.selectionVersion,
    replay?: WindowReplay<ChatMessage, MessageCursor>,
  ): Promise<void> {
    if (this.activeChat.value?.id === id && this.activeChat.value?.type === 'channel') {
      if (!this.activeChat.value.isSubscribed) return;
      chatSocket.subscribe(id);
    }
    if (!id || !this.selectionAllowed || this.messagePagination.state.value.pending) return;
    this.messagesLoading.value = true;
    this.messagesError.value = '';
    const updates = this.replayUpdates ?? (replay ? new Map<string, ChatMessage>() : undefined);
    if (updates) this.replayUpdates = updates;
    const result = await this.messagePagination.load(
      'refresh',
      replay && {
        ...replay,
        reconcile: (item) => {
          const update = updates?.get(item.id);
          return update
            ? {
                ...update,
                attachments: updatedAttachments(update, item),
                reply_to: update.reply_to ?? item.reply_to,
              }
            : item;
        },
      },
    );
    if (this.replayUpdates === updates) this.replayUpdates = undefined;
    if (version !== this.selectionVersion) return;
    if (result instanceof ApiError) {
      this.handleHistoryError(id, result.status);
      if (version !== this.selectionVersion) return;
      this.messages.value = [];
      this.messagesError.value = result.message;
    } else {
      this.historyValidUntil = Date.now() + HISTORY_SNAPSHOT_TTL_MS;
    }
    this.messagesLoading.value = false;
    this.finishMessageLoad();
  }
  async loadMoreMessages(direction: PageDirection): Promise<void> {
    if (
      !this.selectedChatId ||
      this.messagesLoading.value ||
      (this.activeChat.value?.type === 'channel' && !this.activeChat.value.isSubscribed)
    )
      return;
    const version = this.selectionVersion;
    await this.messagePagination.load(direction);
    if (version === this.selectionVersion) this.finishMessageLoad();
  }
  private async fetchChannelPostPage(id: string, version: number, cursor: MessageCursor | null) {
    const { before, after } = cursor ?? {};
    const request: ChannelPostsRequest = {
      chatId: id,
      selectionVersion: version,
      pendingUpdates: new Map(),
    };
    this.channelPostsRequest = request;
    const result = await (this.consumeFirstPage(cursor) ??
      ChannelsApi.getChannelPosts(
        id,
        { before, after },
        MESSAGES_PAGE_SIZE,
        this.selectionRequest?.signal,
      ));
    if (this.channelPostsRequest !== request || this.selectionVersion !== version || this.destroyed)
      return { items: [], next: null, previous: null };
    this.channelPostsRequest = null;
    if (result instanceof ApiError) {
      if (shouldForgetChatHistory(result.status)) this.handleHistoryError(id, result.status);
      return result;
    }

    const items = result.data.items.map((post) => {
      const newer = request.pendingUpdates.get(post.id);
      if (!newer) return post;
      const updated =
        Date.parse(newer.updated_at) >= Date.parse(post.updated_at)
          ? { ...post, ...newer, attachments: updatedAttachments(newer, post) }
          : post;
      return { ...updated, comments_count: newer.comments_count ?? post.comments_count };
    });
    this.applyMessageViewCounts(
      items.flatMap((post) =>
        !post.is_deleted && !post.deleted_for_me && post.views_count !== undefined
          ? [{ message_id: post.id, views_count: post.views_count }]
          : [],
      ),
    );
    if (!before && !after && items.length) {
      this.chatPagination.updateItems((chat) =>
        chat.id === id && chat.unreadCount ? { ...chat, unreadCount: 0 } : chat,
      );
    }
    if (after) {
      return {
        items: [...items].reverse(),
        previous:
          result.data.has_more && items.length ? { after: items[items.length - 1].id } : null,
        next: items.length ? { before: items[0].id } : null,
      };
    }
    return {
      items,
      previous: before && items.length ? { after: items[0].id } : null,
      next: items.length === MESSAGES_PAGE_SIZE ? { before: items[items.length - 1].id } : null,
    };
  }
  private applyMessageViewCounts(updates: { message_id: string; views_count: number }[]): void {
    if (this.destroyed || this.activeChat.value?.type !== 'channel') return;
    const counts = new Map(this.messageViewCounts.value);
    const posts = new Map(this.messages.value.map((post) => [post.id, post]));
    let changed = false;
    for (const { message_id: id, views_count: value } of updates) {
      const post = posts.get(id);
      if (this.deletedMessageIds.has(id) || post?.is_deleted || post?.deleted_for_me) continue;
      const previous = counts.get(id);
      const next = Math.max(previous ?? 0, post?.views_count ?? 0, value);
      if (next === previous) continue;
      counts.set(id, next);
      changed = true;
    }
    if (changed) this.messageViewCounts.value = counts;
  }
  async markChannelMessagesViewed(messageIds: string[]): Promise<boolean> {
    const chatId = this.selectedChatId;
    if (this.activeChat.value?.type !== 'channel' || !chatId || !messageIds.length) return false;
    const version = this.selectionVersion;
    const result = await ChannelsApi.recordViews(chatId, messageIds.slice(0, 50));
    if (result instanceof ApiError || version !== this.selectionVersion) return false;
    this.applyMessageViewCounts(result.data.items);
    return true;
  }
  private queueRecentMessage(message: ChatMessage): void {
    const pagination = this.messagePagination.state.value;
    if (
      !pagination.previous ||
      pagination.pending === 'previous' ||
      pagination.pending === 'latest'
    ) {
      const pendingIndex = this.pendingMessages.findIndex((item) => item.id === message.id);
      if (pendingIndex >= 0) {
        this.pendingMessages[pendingIndex] = {
          ...this.pendingMessages[pendingIndex],
          ...message,
        };
      } else {
        this.pendingMessages.unshift(message);
      }
      if (this.pendingMessages.length > MESSAGES_PAGE_SIZE) this.pendingMessages.pop();
      if (!this.messagesLoading.value) this.flushMessages();
    }
  }
  addChannelPost(message: ChatMessage): void {
    if (this.activeChat.value?.type !== 'channel' || this.selectedChatId !== message.chat_id)
      return;
    if (message.reply_to?.id) return;
    this.queueRecentMessage(message);
  }
  private changeChannelCommentCount(postId: string, delta: number): void {
    this.messagePagination.updateItems((post) => {
      if (post.id !== postId) return post;
      const updated = { ...post, comments_count: Math.max(0, (post.comments_count ?? 0) + delta) };
      this.channelPostsRequest?.pendingUpdates.set(postId, updated);
      return updated;
    });
  }
  recordChannelComment(message: ChatMessage): void {
    const postId = message.reply_to?.id;
    if (
      !postId ||
      this.activeChat.value?.type !== 'channel' ||
      this.selectedChatId !== message.chat_id
    )
      return;
    if (!this.receivedChannelCommentIds.has(message.id)) {
      this.receivedChannelCommentIds.add(message.id);
      this.changeChannelCommentCount(postId, 1);
    }
    this.channelCommentMutation.value = message;
  }
  recordChannelCommentDeletion(message: ChatMessage): void {
    const postId = message.reply_to?.id;
    if (
      !postId ||
      this.activeChat.value?.type !== 'channel' ||
      this.selectedChatId !== message.chat_id
    )
      return;
    if (message.is_deleted && !this.deletedChannelCommentIds.has(message.id)) {
      this.deletedChannelCommentIds.add(message.id);
      this.changeChannelCommentCount(postId, -1);
    }
    this.channelCommentMutation.value = message;
  }
  private finishMessageLoad(): void {
    this.flushMessages();
    this.clearUnreadDivider();
    if (!this.refreshAfterMessageLoad || this.messagePagination.state.value.pending) return;
    this.refreshAfterMessageLoad = false;
    void this.refreshMessages();
  }
  private flushMessages(): void {
    if (this.messagePagination.state.value.pending) return;
    this.messagePagination.prependRecent(
      this.pendingMessages,
      MESSAGES_PAGE_SIZE,
      (message) => ({ before: message.id }),
      (message) => ({ after: message.id }),
    );
    this.pendingMessages = [];
  }
  async loadMembers(id = this.selectedChatId, version = this.selectionVersion): Promise<void> {
    if (!id || !this.selectionAllowed) return;
    this.membersLoading.value = true;
    this.membersError.value = '';
    const result = await ChatsApi.getMembers(id, this.selectionRequest?.signal);
    if (version !== this.selectionVersion) {
      return;
    }
    batchSignals(() => {
      if (result instanceof ApiError) {
        if (shouldForgetChatHistory(result.status)) this.handleHistoryError(id, result.status);
        this.membersError.value = result.message;
      } else {
        this.members.value = result.data?.items ?? [];
      }
      this.membersLoading.value = false;
    });
  }
  private async reconcileAfterReconnect(): Promise<void> {
    this.historyValidUntil = 0;
    await this.loadChats(false);
    void this.loadChatReceipts(true);
    const active = this.activeChat.value;
    if (active?.id && active.isSubscribed !== false) {
      void this.refreshChatFromEvent(active.id);
    }
    if (this.activeChat.value?.type === 'channel') {
      await this.loadMessages();
    } else {
      await this.refreshMessages();
    }
  }
  private async refreshMessages(): Promise<void> {
    if (this.destroyed || !this.selectedChatId || this.messagePagination.state.value.previous)
      return;
    if (this.activeChat.value?.type === 'channel') return;
    if (this.messagesLoading.value || this.messagePagination.state.value.pending) {
      this.refreshAfterMessageLoad = true;
      return;
    }
    if (this.messagesError.value) {
      await this.loadMessages();
      return;
    }
    const version = this.selectionVersion;
    const result = await this.messagePagination.load('refresh');
    if (version !== this.selectionVersion) return;
    if (result instanceof ApiError) debugError(result.message);
    this.finishMessageLoad();
  }
  async sendMessage(
    content: string,
    replyToMessageId?: string,
  ): Promise<ApiResult<ChatMessage> | null> {
    const id = this.selectedChatId;
    if (!id || !content.trim() || this.sending.value) {
      return null;
    }
    this.stopTyping();
    this.sending.value = true;
    this.sendError.value = '';
    const result = await ChatsApi.sendMessage(id, content, replyToMessageId);
    this.sending.value = false;
    if (result.success && result.data) this.acceptMessage(result.data);
    return result;
  }

  async sendSticker(stickerId: string, replyToMessageId?: string): Promise<ChatMessage | null> {
    const id = this.selectedChatId;
    if (!id || !stickerId || this.sending.value) return null;
    this.stopTyping();
    this.sending.value = true;
    this.sendError.value = '';
    const result = await ChatsApi.sendSticker(id, stickerId, replyToMessageId);
    this.sending.value = false;
    if (result instanceof ApiError) {
      this.sendError.value = result.message;
      return null;
    }
    if (result.data) this.acceptMessage(result.data);
    return result.data ?? null;
  }
  async updateMessage(messageId: string, content: string): Promise<ApiResult<ChatMessage> | null> {
    const chatId = this.selectedChatId;
    if (!chatId) return null;
    const current = this.messages.value.find((message) => message.id === messageId);
    if (current?.content === content) return null;
    const result = await ChatsApi.updateMessage(
      chatId,
      messageId,
      content,
      current?.type === 'attachment',
    );
    if (!(result instanceof ApiError) && result.data) {
      batchSignals(() => this.applyMessageUpdate(result.data));
      this.scheduleActivityRefresh();
    }
    return result;
  }
  async deleteMessage(
    messageId: string,
    scope: MessageDeleteScope,
  ): Promise<ApiResult<ChatMessage> | null> {
    const chatId = this.selectedChatId;
    if (!chatId) return null;
    const result = await ChatsApi.deleteMessage(chatId, messageId, scope);
    if (!(result instanceof ApiError) && result.data) {
      batchSignals(() => this.applyMessageUpdate(result.data));
      this.scheduleActivityRefresh();
    }
    return result;
  }
  updateTyping(value: string): void {
    const chatId = this.selectedChatId;
    const active = this.activeChat.value;
    if (
      !chatId ||
      active?.id !== chatId ||
      active.type === 'channel' ||
      !this.role.value ||
      !value.trim()
    ) {
      this.stopTyping();
      return;
    }
    if (this.localTypingChatId !== chatId) this.stopTyping();
    const now = performance.now();
    if (!this.localTypingChatId || now - this.lastTypingStart >= TYPING_REFRESH_MS) {
      if (chatSocket.send({ type: 'typing.start', chat_id: chatId })) {
        this.localTypingChatId = chatId;
        this.lastTypingStart = now;
      }
    }
    window.clearTimeout(this.localTypingTimer ?? undefined);
    this.localTypingTimer = window.setTimeout(() => this.stopTyping(), TYPING_IDLE_MS);
  }
  stopTyping(): void {
    window.clearTimeout(this.localTypingTimer ?? undefined);
    this.localTypingTimer = null;
    const chatId = this.localTypingChatId;
    this.localTypingChatId = null;
    if (chatId) {
      chatSocket.send({ type: 'typing.stop', chat_id: chatId });
    }
  }
  private removeRemoteTypingUser(userId: string): void {
    const timer = this.remoteTypingTimers.get(userId);
    if (timer === undefined) {
      return;
    }
    window.clearTimeout(timer);
    this.remoteTypingTimers.delete(userId);
    this.typingUsers.value = this.typingUsers.value.filter((id) => id !== userId);
  }
  private clearRemoteTyping(): void {
    for (const timer of this.remoteTypingTimers.values()) window.clearTimeout(timer);
    this.remoteTypingTimers.clear();
    if (this.typingUsers.value.length > 0) {
      this.typingUsers.value = [];
    }
  }
  async createDialog(peerId: string): Promise<ApiResult<ChatDetailResponse>> {
    const requestVersion = ++this.dialogRequestVersion;
    const result = await ChatsApi.createDialog(peerId);
    if (result.success && result.data?.chat?.id && requestVersion === this.dialogRequestVersion) {
      await this.loadChats(false);
      if (requestVersion === this.dialogRequestVersion) {
        await this.selectChat(result.data.chat.id);
      }
    }
    return result;
  }
  async addMembers(ids: string[]): Promise<{ errors: string[]; addedIds: string[] }> {
    const id = this.selectedChatId;
    if (!id) return { errors: ['Чат не выбран'], addedIds: [] };
    const errors: string[] = [];
    const addedIds: string[] = [];
    for (const userId of ids) {
      const result = await ChatsApi.addMember(id, userId);
      if (result instanceof ApiError) errors.push(result.message);
      else addedIds.push(userId);
    }
    await Promise.all([
      this.selectedChatId === id ? this.loadMembers(id) : undefined,
      this.loadChats(false),
    ]);
    return { errors, addedIds };
  }
  async updateMemberRole(
    userId: string,
    role: 'admin' | 'member',
  ): Promise<ApiResult<ChatMember> | null> {
    const chatId = this.selectedChatId;
    if (!chatId) return null;
    const result = await ChatsApi.updateMemberRole(chatId, userId, role);
    if (result.success) {
      this.members.value = this.members.value.map((member) =>
        member.user_id === userId ? result.data : member,
      );
      if (userId === user.getId()) this.role.value = role;
    }
    return result;
  }
  async uploadGroupAvatar(file: File): Promise<ApiResult<ChatDetailResponse> | null> {
    const id = this.selectedChatId;
    if (!id) return null;
    const result = await ChatsApi.uploadGroupAvatar(id, file);
    if (result.success) await this.loadChats(false);
    return result;
  }
  async createGroup(
    name: string,
    description: string,
    members: string[],
  ): Promise<ApiResult<ChatDetailResponse>> {
    const result = await ChatsApi.createGroup({
      name,
      description: description || undefined,
      members,
    });
    if (result.success && result.data?.chat?.id) {
      await this.loadChats(false);
      await this.selectChat(result.data.chat.id);
    }
    return result;
  }
  async updateGroup(
    name: string,
    description: string,
  ): Promise<ApiResult<ChatDetailResponse> | null> {
    const id = this.selectedChatId;
    const version = this.selectionVersion;
    if (!id) {
      return null;
    }
    const result = await ChatsApi.updateGroup(id, {
      name,
      description: description || null,
      set_description: true,
    });
    if (result.success) {
      await this.loadChats(false);
      if (version === this.selectionVersion) await this.selectChat(id);
    }
    return result;
  }
  async deleteChat(): Promise<ApiResult<void> | null> {
    const id = this.selectedChatId;
    if (!id) {
      return null;
    }
    const result = await ChatsApi.deleteChat(id);
    if (result.success) {
      this.removeCurrentChat();
    }
    return result;
  }
  private applyMemberRole(userId: string, role: ChatMember['role']): void {
    this.members.value = this.members.value.map((member) =>
      member.user_id === userId ? { ...member, role } : member,
    );
    if (userId === user.getId()) this.role.value = role;
  }
  async changeGroupCreator(userId: string, leave: boolean): Promise<ApiResult<void> | null> {
    const id = this.selectedChatId;
    if (!id || this.activeChat.value?.type !== 'group' || this.role.value !== 'creator')
      return null;
    const result = await ChatsApi.changeGroupCreator(id, userId, leave);
    if (result.success && this.selectedChatId === id) {
      if (leave) {
        this.removeCurrentChat();
      } else {
        this.applyMemberRole(user.getId(), 'member');
        this.applyMemberRole(userId, 'creator');
      }
    }
    return result;
  }
  async leaveGroup(): Promise<ApiResult<void | { success: true }> | null> {
    const id = this.selectedChatId;
    if (!id) {
      return null;
    }
    const result =
      this.activeChat.value?.type === 'channel'
        ? await ChannelsApi.leave(id)
        : await ChatsApi.leaveGroup(id);
    if (result.success && this.selectedChatId === id) {
      this.removeCurrentChat();
    }
    return result;
  }
  async removeMember(userId: string): Promise<ApiResult<void> | null> {
    const id = this.selectedChatId;
    if (!id) {
      return null;
    }
    const result = await ChatsApi.removeMember(id, userId);
    if (result.success) {
      await Promise.all([this.loadMembers(id), this.loadChats(false)]);
    }
    return result;
  }
  closeChat(keepHistory = true): boolean {
    const id = this.selectedChatId;
    if (!id) {
      if (!this.messagesError.value) return false;
      this.messagesError.value = '';
      return true;
    }
    if (keepHistory) this.rememberHistoryWindow();
    else historyWindows.delete(id);

    this.selectionRequest?.abort();
    this.firstPage = undefined;
    this.selectionAllowed = false;
    this.stopTyping();
    this.clearRemoteTyping();
    chatSocket.unsubscribe(id);
    this.selectedChatId = null;
    this.selectionVersion += 1;
    batchSignals(() => {
      this.activeChat.value = null;
      this.role.value = null;
      this.resetMessages();
      this.messagesError.value = '';
      this.messagesLoading.value = false;
      this.membersLoading.value = false;
      this.members.value = [];
    });
    return true;
  }
  private removeCurrentChat(): void {
    const id = this.selectedChatId;
    if (this.closeChat(false)) {
      this.chatPagination.updateItems((chat) => (chat.id === id ? null : chat));
    }
  }
  markVisibleMessageRead(messageId: string): void {
    if (this.activeChat.value?.type === 'channel') return;
    const chatId = this.selectedChatId;
    const userId = user.getId();
    const boundary = this.messages.value.find((message) => message.id === messageId);
    if (!chatId || !userId || !boundary || boundary.is_read || boundary.user_id === userId) return;
    if (chatSocket.send({ type: 'message.mark_read', chat_id: chatId, message_id: messageId })) {
      batchSignals(() => this.applyReadBoundary(messageId, false));
    }
  }
  private applyReadBoundary(messageId: string, outgoing: boolean): void {
    const messages = this.messages.value;
    const end = messages.findIndex((message) => message.id === messageId);
    if (end === -1) return;
    const account = user.getId();
    const ids = new Set<string>();
    for (let index = 0; index <= end; index += 1) {
      const row = messages[index];
      if (!row.is_read && (row.user_id === account) === outgoing) ids.add(row.id);
    }
    if (ids.size) {
      const markRead = (message: ChatMessage): ChatMessage =>
        ids.has(message.id) ? { ...message, is_read: true } : message;
      this.messagePagination.updateItems(markRead);
    }
    if (!outgoing) this.clearUnreadDivider();
  }
  private clearUnreadDivider(): void {
    const pagination = this.messagePagination.state.value;
    if (!this.firstUnreadId.value || pagination.previous || pagination.pending) return;
    const userId = user.getId();
    if (!this.messages.value.some((message) => !message.is_read && message.user_id !== userId)) {
      this.firstUnreadId.value = undefined;
    }
  }
  private scheduleActivityRefresh(): void {
    if (this.activityTimer !== null) return;
    this.activityTimer = window.setTimeout(() => {
      this.activityTimer = null;
      void this.loadChats(false);
    }, 150);
  }
  applyChatMute(chatId: string, muted: boolean): void {
    this.chatEventVersions.set(chatId, (this.chatEventVersions.get(chatId) ?? 0) + 1);
    const active = this.activeChat.value;
    if (active?.id === chatId && active.isMuted !== muted) {
      this.activeChat.value = { ...active, is_muted: muted, isMuted: muted };
    }
    this.chatPagination.updateItems((chat) =>
      chat.id === chatId ? { ...chat, is_muted: muted, isMuted: muted } : chat,
    );
  }
  private async refreshChatFromEvent(chatId: string): Promise<void> {
    const version = (this.chatEventVersions.get(chatId) ?? 0) + 1;
    this.chatEventVersions.set(chatId, version);
    const result = await ChatsApi.getChat(chatId);
    if (this.destroyed || this.chatEventVersions.get(chatId) !== version) return;
    if (result instanceof ApiError) {
      if (
        this.selectedChatId === chatId &&
        (result.status === STATUSES.FORBIDDEN || result.status === STATUSES.NOT_FOUND)
      ) {
        this.removeCurrentChat();
      }
      void this.loadChats(false);
      return;
    }
    const current = this.chats.value.find((chat) => chat.id === chatId);
    const active = this.activeChat.value;
    const updated = toDisplayChat({
      ...current,
      ...(active?.id === chatId && active.type === 'channel' ? active : undefined),
      ...result.data.chat,
      is_muted: result.data.is_muted ?? false,
    });
    if (current && updated.id) {
      const item = { ...updated, id: updated.id };
      this.chatPagination.updateItems((chat) => (chat.id === chatId ? item : chat));
    } else {
      void this.loadChats(false);
    }
    if (this.selectionAllowed && this.selectedChatId === chatId) {
      this.activeChat.value = updated;
      this.role.value = result.data.role;
    }
  }
  acceptMessage(message: ChatMessage): void {
    batchSignals(() => this.applyCreatedMessage(message));
  }
  private applyCreatedMessage(message: ChatMessage): void {
    if (this.deletedMessageIds.has(message.id)) return;
    if (message.type === 'attachment') this.messageMutation.value = message;
    const id = message.chat_id;
    const chat =
      this.activeChat.value?.id === id
        ? this.activeChat.value
        : this.chats.value.find((item) => item.id === id);
    const isChannelComment = chat?.type === 'channel' && Boolean(message.reply_to?.id);
    if (this.selectedChatId === id) {
      this.removeRemoteTypingUser(message.user_id);
      if (this.activeChat.value?.type === 'channel') {
        if (isChannelComment) this.recordChannelComment(message);
        else this.addChannelPost(message);
      } else {
        this.queueRecentMessage(message);
      }
    }
    if (isChannelComment) return;
    if (document.hidden && message.user_id !== user.getId() && chat && !chat.isMuted) {
      showMessageNotification(chat, message);
    }
    this.chatPreviewVersions.set(id, (this.chatPreviewVersions.get(id) ?? 0) + 1);
    this.chatPagination.updateItems((chat) => {
      if (chat.id !== id) {
        return chat;
      }
      const unreadCount =
        chat.unreadCount +
        (message.user_id !== user.getId() && chat.last_message?.id !== message.id ? 1 : 0);
      const next = {
        ...toDisplayChat({
          ...chat,
          is_online: chat.isOnline,
          unread_count: unreadCount,
          last_message: {
            id: message.id,
            content: attachmentCaption(message),
            type: message.type,
            created_at: message.created_at,
            user_id: message.user_id,
            sticker_id: message.sticker_id,
            is_read:
              message.is_read ||
              (chat.last_message?.id === message.id && chat.last_message.is_read === true),
          },
        }),
        id: chat.id,
      };
      return sameDisplayChat(chat, next) ? chat : next;
    });
  }
  private applyMessageUpdate(message: ChatMessage): void {
    const deleted = message.is_deleted || message.deleted_for_me;
    if (!deleted && this.deletedMessageIds.has(message.id)) return;
    if (deleted) this.deletedMessageIds.add(message.id);
    this.chatPreviewVersions.set(
      message.chat_id,
      (this.chatPreviewVersions.get(message.chat_id) ?? 0) + 1,
    );
    const currentMessage =
      this.selectedChatId === message.chat_id
        ? this.messages.value.find((current) => current.id === message.id)
        : undefined;
    const updatedMessage = {
      ...message,
      attachments: updatedAttachments(message, currentMessage),
      reply_to: message.reply_to ?? currentMessage?.reply_to,
    };
    if (this.selectedChatId === message.chat_id)
      this.replayUpdates?.set(message.id, updatedMessage);
    this.messageMutation.value = updatedMessage;
    if (updatedMessage.reply_to?.id && this.activeChat.value?.type === 'channel') {
      if (updatedMessage.is_deleted || updatedMessage.deleted_for_me)
        this.recordChannelCommentDeletion(updatedMessage);
      else this.channelCommentMutation.value = updatedMessage;
    }
    if (updatedMessage.is_deleted && this.firstUnreadId.value === updatedMessage.id) {
      this.firstUnreadId.value = undefined;
    }
    if (this.selectedChatId === message.chat_id) {
      if (this.activeChat.value?.type === 'channel') {
        const request = this.channelPostsRequest;
        if (
          !updatedMessage.reply_to?.id &&
          request?.chatId === message.chat_id &&
          request.selectionVersion === this.selectionVersion
        ) {
          request.pendingUpdates.set(message.id, updatedMessage);
        }
      }
      this.messagePagination.updateItems((current) =>
        current.id === message.id ? updatedMessage : updateReplyPreview(current, updatedMessage),
      );
      this.pendingMessages = this.pendingMessages.map((current) =>
        current.id === message.id ? updatedMessage : updateReplyPreview(current, updatedMessage),
      );
    }

    this.chatPagination.updateItems((chat) => {
      if (chat.id !== message.chat_id || chat.last_message?.id !== message.id) return chat;
      return {
        ...toDisplayChat({
          ...chat,
          is_online: chat.isOnline,
          unread_count: chat.unreadCount,
          last_message: deleted
            ? undefined
            : {
                ...chat.last_message,
                content: attachmentCaption(updatedMessage),
                type: message.type,
                created_at: message.created_at,
                user_id: message.user_id,
                sticker_id: message.sticker_id,
                is_read: message.is_read || chat.last_message.is_read,
              },
        }),
        id: chat.id,
      };
    });
  }
  private handleSocketEvent(event: WsServerEvent): void {
    const changed = event.payload;
    if (
      changed &&
      typeof changed === 'object' &&
      'chat_id' in changed &&
      typeof changed.chat_id === 'string' &&
      [
        'message.created',
        'message.updated',
        'message.deleted',
        'chat.updated',
        'chat.deleted',
        'member.added',
        'member.updated',
        'member.deleted',
      ].includes(event.type)
    ) {
      this.discardHistorySnapshot(changed.chat_id);
    }
    if (
      event.type === 'chat.activity' &&
      changed &&
      typeof changed === 'object' &&
      'chat_id' in changed &&
      typeof changed.chat_id === 'string' &&
      changed.chat_id !== this.selectedChatId
    ) {
      this.discardHistorySnapshot(changed.chat_id);
    }

    if (
      !this.selectionAllowed &&
      changed &&
      typeof changed === 'object' &&
      'chat_id' in changed &&
      changed.chat_id === this.selectedChatId &&
      (event.type === 'chat.activity' ||
        event.type === 'member.updated' ||
        event.type === 'chat.updated')
    )
      this.openingChanged = true;

    if (event.type === 'typing.started' || event.type === 'typing.stopped') {
      const payload = event.payload;
      if (
        !payload ||
        typeof payload !== 'object' ||
        !('chat_id' in payload) ||
        !('user_id' in payload) ||
        typeof payload.chat_id !== 'string' ||
        typeof payload.user_id !== 'string' ||
        payload.chat_id !== this.selectedChatId ||
        this.activeChat.value?.type === 'channel' ||
        !this.role.value ||
        payload.user_id === user.getId()
      )
        return;
      const typingUserId = payload.user_id;
      if (event.type === 'typing.stopped') {
        this.removeRemoteTypingUser(typingUserId);
        return;
      }
      const previousTimer = this.remoteTypingTimers.get(typingUserId);
      if (previousTimer !== undefined) {
        window.clearTimeout(previousTimer);
      }
      const timer = window.setTimeout(
        () => this.removeRemoteTypingUser(typingUserId),
        REMOTE_TYPING_TIMEOUT_MS,
      );
      this.remoteTypingTimers.set(typingUserId, timer);
      if (!this.typingUsers.value.includes(typingUserId)) {
        this.typingUsers.value = [...this.typingUsers.value, typingUserId];
      }
      return;
    }
    if (event.type === 'message.views_updated') {
      const payload = event.payload;
      if (
        payload &&
        typeof payload === 'object' &&
        'chat_id' in payload &&
        'message_id' in payload &&
        'views_count' in payload &&
        typeof payload.chat_id === 'string' &&
        typeof payload.message_id === 'string' &&
        typeof payload.views_count === 'number' &&
        payload.chat_id === this.selectedChatId
      ) {
        this.applyMessageViewCounts([
          { message_id: payload.message_id, views_count: payload.views_count },
        ]);
      }
      return;
    }
    if (event.type === 'message.created') {
      const payload = event.payload;
      if (
        payload &&
        typeof payload === 'object' &&
        'id' in payload &&
        'chat_id' in payload &&
        typeof payload.id === 'string' &&
        typeof payload.chat_id === 'string'
      ) {
        const message = payload as ChatMessage;
        this.acceptMessage(message);
        if (
          this.selectedChatId === message.chat_id &&
          this.activeChat.value?.type !== 'channel' &&
          message.reply_to?.id &&
          !message.reply_to.nickname
        ) {
          if (this.messagePagination.state.value.pending) {
            this.refreshAfterMessageLoad = true;
          } else {
            void this.loadMessages();
          }
        }
      }
      return;
    }
    if (event.type === 'message.updated' || event.type === 'message.deleted') {
      const payload = event.payload;
      if (
        payload &&
        typeof payload === 'object' &&
        'id' in payload &&
        'chat_id' in payload &&
        'is_deleted' in payload &&
        typeof payload.id === 'string' &&
        typeof payload.chat_id === 'string' &&
        typeof payload.is_deleted === 'boolean'
      ) {
        this.applyMessageUpdate(payload as ChatMessage);
        this.scheduleActivityRefresh();
      }
      return;
    }
    if (event.type === 'message.read') {
      const payload = event.payload;
      if (
        payload &&
        typeof payload === 'object' &&
        'chat_id' in payload &&
        'message_id' in payload &&
        'user_id' in payload &&
        typeof payload.chat_id === 'string' &&
        typeof payload.message_id === 'string' &&
        typeof payload.user_id === 'string'
      ) {
        if (payload.chat_id === this.selectedChatId) {
          this.applyReadBoundary(payload.message_id, payload.user_id !== user.getId());
        }
        if (payload.user_id !== user.getId()) {
          const { chat_id: chatId, message_id: messageId } = payload;
          this.chatPagination.updateItems((chat) => {
            const preview = chat.last_message;
            if (chat.id !== chatId || preview?.id !== messageId || preview.is_read) return chat;
            return { ...chat, last_message: { ...preview, is_read: true } };
          });
          void this.loadChatReceipts(true, chatId);
        }
        if (payload.user_id === user.getId()) this.scheduleActivityRefresh();
      }
      return;
    }
    if (event.type === 'chat.deleted') {
      const payload = event.payload as { chat_id?: string } | undefined;
      if (payload?.chat_id) {
        historyWindows.delete(payload.chat_id);
        this.chatEventVersions.set(
          payload.chat_id,
          (this.chatEventVersions.get(payload.chat_id) ?? 0) + 1,
        );
      }
      if (payload?.chat_id === this.selectedChatId) this.removeCurrentChat();
      else if (payload?.chat_id)
        this.chatPagination.updateItems((chat) => (chat.id === payload.chat_id ? null : chat));
      void this.loadChats(false);
      return;
    }
    if (event.type === 'chat.created' || event.type === 'chat.updated') {
      const payload = event.payload as { chat_id?: string; is_muted?: boolean } | undefined;
      const chatId = payload?.chat_id;
      if (!chatId) return;
      if (event.type === 'chat.updated' && typeof payload.is_muted === 'boolean') {
        this.applyChatMute(chatId, payload.is_muted);
      } else {
        void this.refreshChatFromEvent(chatId);
      }
      return;
    }
    if (event.type === 'chat.activity') {
      const payload = event.payload as { chat_id?: string } | undefined;
      if (payload?.chat_id !== this.selectedChatId) this.scheduleActivityRefresh();
      return;
    }
    if (event.type === 'member.updated') {
      const payload = event.payload as MemberChangePayload | undefined;
      if (
        payload?.chat_id === this.selectedChatId &&
        payload.user_id &&
        isGroupMemberRole(payload.role)
      ) {
        if (!this.selectionAllowed && payload.user_id === user.getId() && payload.chat_id) {
          void this.selectChat(payload.chat_id);
        } else this.applyMemberRole(payload.user_id, payload.role);
      }
      return;
    }
    if (event.type === 'member.added' || event.type === 'member.deleted') {
      const payload = event.payload as MemberChangePayload | undefined;
      const chatId = payload?.chat_id;
      const memberId = payload?.member?.user_id ?? payload?.user_id;
      if (!payload || !chatId) return;
      if (event.type === 'member.deleted' && memberId === user.getId()) {
        historyWindows.delete(chatId);
        this.chatEventVersions.set(chatId, (this.chatEventVersions.get(chatId) ?? 0) + 1);
        if (chatId === this.selectedChatId) this.removeCurrentChat();
        else this.chatPagination.updateItems((chat) => (chat.id === chatId ? null : chat));
        return;
      }
      if (chatId === this.selectedChatId) {
        if (event.type === 'member.added' && payload?.member) {
          this.members.value = [
            ...this.members.value.filter((member) => member.user_id !== payload.member?.user_id),
            payload.member,
          ];
        } else if (event.type === 'member.deleted' && memberId) {
          this.members.value = this.members.value.filter((member) => member.user_id !== memberId);
        } else {
          void this.loadMembers(chatId);
        }
      }
      void this.refreshChatFromEvent(chatId);
    }
  }
}
