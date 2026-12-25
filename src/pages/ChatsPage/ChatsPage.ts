import './ChatsPage.scss';
import { ApiError } from '@/api/ApiResponse.ts';
import { AttachmentComposer } from '@/components/chat/attachments/AttachmentComposer.ts';
import { AttachmentsApi } from '@/api/chats/attachments/AttachmentsApi.ts';
import { AvatarCropModal } from '@/components/profile/AvatarCropModal.ts';
import { Button } from '@/components/core/Button.ts';
import type { ChannelCommentView } from '@/components/chat/ChannelCommentsModal.ts';
import { ChannelCommentsModal } from '@/components/chat/ChannelCommentsModal.ts';
import type { ChannelDetailResponse } from '@/api/channels/channels.types.ts';
import { ChannelsApi } from '@/api/channels/ChannelsApi.ts';
import { ChatArea } from '@/components/chat/ChatArea.ts';
import { ChatMessageActions } from '@/components/chat/ChatMessageActions.ts';
import { ChatsApi } from '@/api/chats/ChatsApi.ts';
import { ChatsPageModel } from './ChatsPage.model.ts';
import { ComposerDrafts } from './ComposerDrafts.ts';
import { Contact } from '@/api/contacts/contacts.types.ts';
import { ContactsApi } from '@/api/contacts/ContactsApi.ts';
import { DefaultLayout } from '@/layouts/DefaultLayout.ts';
import { EnterAnimation } from '@/helpers/EnterAnimation.ts';
import { Page } from '@/pages/Page.ts';
import { PagedScroll } from '@/helpers/PagedScroll.ts';
import { ProfileApi } from '@/api/profile/ProfileApi.ts';
import type { PublicProfileData } from '@/api/profile/profile.types.ts';
import { PublicProfileModal } from '@/components/profile/PublicProfileModal.ts';
import { PublicProfileView } from '@/components/profile/PublicProfileModal.ts';
import { ROUTES } from '@/constants/Routes.ts';
import { STATUSES } from '@/constants/Statuses.ts';
import { SidebarSearchModel } from './SidebarSearch.model.ts';
import { VoiceRecorder } from '@/components/chat/VoiceRecorder.ts';
import { afterSignalBatch } from '@/reactive/Signal.ts';
import { bindAvatarCrop } from '@/components/profile/AvatarCropModal.ts';
import { bindCopyValue } from '@/helpers/CopyValue.ts';
import { captureProfileGalleryAnchor } from '@/components/profile/PublicProfileModal.ts';
import { escapeHtml } from '@/helpers/EscapeHtml.ts';
import { eventBus } from '@/helpers/EventBus.ts';
import { handleMessageSendKeydown } from '@/components/chat/MessageSendForm.ts';
import { insertTextAtSelection } from '@/helpers/InsertText.ts';
import { renderContactPicker } from '@/components/chat/ContactPicker.ts';
import { restoreProfileGalleryAnchor } from '@/components/profile/PublicProfileModal.ts';
import { router } from '@/helpers/Router.ts';
import { toDisplayChat } from '@/helpers/chat.ts';
import { user } from '@/store/User.ts';
import type {
  Attachment,
  AttachmentsPage,
  GalleryAttachment,
} from '@/api/chats/attachments/AttachmentsApi.ts';
import type {
  AvatarCropState,
  AvatarCropTarget,
  ChatPosition,
  ChatsView,
  GalleryCacheEntry,
  GalleryKind,
  GalleryRequest,
  GalleryState,
  GallerySurface,
  GroupGalleryTab,
  MemberPickerReturnView,
  MessagePickerOwner,
  MessageSearchState,
  PublicProfileOrigin,
  ReturningChatPosition,
} from './ChatsPage.types.ts';
import { CHAT_HISTORY_LIMIT, GALLERY_LOADER_DELAY_MS } from './chats.constants.ts';
import type {
  ChannelFormView,
  ContactPreview,
  GroupAction,
  GroupFormView,
  GroupMemberView,
  MessagePickerTab,
  MessageReplyView,
} from '@/components/chat/chat.types.ts';
import { type ChatFilter, ChatList } from '@/components/chat/ChatList.ts';
import type { ChatMember, ChatMessage, Message } from '@/api/chats/chats.types.ts';
import {
  MessageAttachments,
  closeAttachmentViewer,
  handleAttachmentAction,
  handleAttachmentMediaEvent,
  hydrateAttachmentMedia,
  releaseAttachmentBranch,
} from '@/components/chat/attachments/MessageAttachments.ts';
import { SEARCH_SECTIONS, type SearchSection } from '@/components/chat/SidebarSearch.ts';
import {
  attachmentCacheGeneration,
  forgetChatAttachmentCache,
} from '@/components/chat/attachments/AttachmentMediaCache.ts';
import {
  attachmentCaption,
  formatMessageDate,
  formatMessageTime,
  formatViewsCount,
  getChatInitials,
  sortChatsByLastMessage,
  updateReplyPreview,
} from '@/helpers/chat.ts';
import {
  filterGroupMembers,
  groupSelectionCountText,
  renderGroupCreateDetails,
  renderGroupCreateMembers,
  renderGroupEdit,
  renderGroupInfo,
  updateMemberRowState,
} from '@/components/chat/GroupViews.ts';
import { forgetVoiceMessage, pauseVoiceDraft, voiceTime } from '@/components/chat/VoicePlayer.ts';
import {
  preserveAttachmentBranches,
  updateChatList,
} from '@/components/chat/attachments/AttachmentRenderStability.ts';
import {
  renderChannelCreate,
  renderChannelEdit,
  renderChannelInfo,
} from '@/components/chat/ChannelViews.ts';
import { validateAvatar, validateGroupForm } from '@/components/chat/GroupValidation.ts';

function isMediaAttachment(
  item: Attachment,
): item is Extract<Attachment, { kind: 'image' | 'video' }> {
  return item.kind === 'image' || item.kind === 'video';
}

/** Преобразует участника из ответа API для отображения. */
function toGroupMemberView(member: ChatMember): GroupMemberView {
  const fullName = [member.profile.first_name, member.profile.last_name].filter(Boolean).join(' ');
  const name = fullName || member.profile.nickname;
  const initials = getChatInitials(name);

  return {
    id: member.user_id,
    name,
    nickname: member.profile.nickname,
    initials,
    status: member.is_online ? 'в сети' : 'не в сети',
    avatarUrl: member.profile.icon_url ?? undefined,
    role: member.role,
  };
}

const galleryCacheDuration = 60_000;
const maxGalleryCacheEntries = 12;
const maxGalleryCachePages = 4;

/**
 * Страница чатов и связанных с ней экранов группы.
 */
export class ChatsPage extends Page {
  static route = ROUTES.HOME;

  private readonly model = new ChatsPageModel();
  private readonly layout = new DefaultLayout();
  private attachmentViewGeneration = attachmentCacheGeneration();
  private offSelect?: () => void;
  private readonly chatList = new ChatList();
  private readonly chatScroll = new PagedScroll('[data-chat-list]', (direction) => {
    void this.model.loadMoreChats(direction);
  });
  private readonly attachmentComposer = new AttachmentComposer();
  private readonly voiceRecorder = new VoiceRecorder(
    () => this.update(),
    (duration) => {
      const timer = this.container?.querySelector<HTMLElement>('[data-voice-timer]');
      if (timer) timer.textContent = voiceTime(duration);
    },
  );
  private gallery: GalleryState | null = null;
  private groupInfoTab: GroupGalleryTab = 'members';
  private groupMemberQuery = '';
  private groupMarkerAnimationEndsAt = 0;
  private backgroundGallery: GalleryState | null = null;
  private galleryLoadingTimer?: number;
  private profileGalleryMinBlockSize = 0;
  private readonly galleryCache = new Map<string, GalleryCacheEntry>();
  private galleryEventUnsubscribers: Array<() => void> = [];
  private readonly chatArea = new ChatArea();
  private readonly chatListEnter = new EnterAnimation();
  private readonly messageActions = new ChatMessageActions(
    this.model,
    () => [
      ...(this.messageSearch?.query.trim() ? this.messageSearch.items : this.model.messages.value),
      ...this.channelComments,
    ],
    () => this.update(),
  );
  private readonly messageScroll = new PagedScroll(
    '[data-message-history]',
    (direction) => {
      if (!this.openingMessage) void this.model.loadMoreMessages(direction);
    },
    true,
  );

  private view: ChatsView = 'chat';
  private createMenuOpen = false;
  private dialogMenuOpen = false;
  private deleteConfirmOpen = false;
  private deleteError = '';
  private groupAction: GroupAction | null = null;
  private openMemberMenuId: string | null = null;
  private removeMemberId: string | null = null;
  private chatFilter: ChatFilter = 'all';
  private searchQuery = '';
  private sidebarSearch: SidebarSearchModel | null = null;
  private searchTimer?: number;
  private chatNavigationVersion = 0;
  private openingMessage = false;
  private openingSearchMessage = false;
  private replyHighlightTimer?: number;
  private highlightedMessage: HTMLElement | null = null;
  private messageSearchTimer?: number;
  private messageSearchVersion = 0;
  private messageSearch: MessageSearchState | null = null;
  private readonly messageDrafts = new ComposerDrafts();
  private readonly chatPositions = new Map<string, ChatPosition>();
  private returningPosition?: ReturningChatPosition;

  private get messageDraft(): string {
    const id = this.model.activeChat.value?.id;
    return this.messageDrafts.get(id);
  }

  private set messageDraft(value: string) {
    const id = this.model.activeChat.value?.id;
    this.messageDrafts.set(id, value);
  }
  private actionPending = false;
  private createForm: GroupFormView = {};
  private editForm: GroupFormView = {};
  private createAvatarFile: File | null = null;
  private editAvatarFile: File | null = null;
  private createAvatarObjectUrl: string | null = null;
  private editAvatarObjectUrl: string | null = null;
  private contacts: ContactPreview[] = [];
  private contactsLoaded = false;
  private contactsLoadPromise: Promise<void> | null = null;
  private groupContacts: GroupMemberView[] = [];
  private contactsLoading = false;
  private contactsError = '';
  private contactRequestVersion = 0;
  private publicProfile: PublicProfileView | null = null;
  private publicProfileOrigin: PublicProfileOrigin | null = null;
  private readonly selectedMemberIds = new Set<string>();
  private readonly selectedAdditionalMemberIds = new Set<string>();
  private memberPickerReturnView: MemberPickerReturnView = 'group-info';
  private channelForm: ChannelFormView = {
    isPublic: true,
    publishPolicy: 'creator',
    commentsEnabled: true,
  };
  private channelAvatarObjectUrl: string | null = null;
  private channelAvatarFile: File | null = null;
  /** Модалка кадрирования аватара: цель — в какую форму попал файл. */
  private avatarCrop: AvatarCropState | null = null;
  private channelSubscribers: ChatMember[] = [];
  private channelSubscriberQuery = '';
  private channelCommentsPostId: string | null = null;
  private channelComments: ChatMessage[] = [];
  private channelCommentsLoading = false;
  private channelCommentsHasMore = false;
  private channelCommentsError = '';
  private readonly commentStickerSends = new Set<string>();

  private get commentDraftKey(): string | undefined {
    const chat = this.model.activeChat.value?.id;
    return chat && this.channelCommentsPostId ? `${chat}:${this.channelCommentsPostId}` : undefined;
  }

  private get channelCommentDraft(): string {
    return this.messageDrafts.get(this.commentDraftKey);
  }

  private get channelCommentSending(): boolean {
    const key = this.commentDraftKey;
    return Boolean(key && (this.messageDrafts.pending(key) || this.commentStickerSends.has(key)));
  }

  private channelCommentsRequestVersion = 0;
  private channelCommentReply: MessageReplyView | null = null;
  private channelCommentsExtra: ChatMessage[] = [];
  private previousBodyOverflow = '';
  private messagePickerOpen = false;
  private messagePickerTab: MessagePickerTab = 'emoji';
  private messagePickerOwner: MessagePickerOwner | null = null;

  private readonly renderFromSignals = (): void => this.update();

  constructor() {
    super();

    this.setSubscribers(
      [
        this.model.chats,
        this.model.activeChat,
        this.model.role,
        this.model.messages,
        this.model.firstUnreadId,
        this.model.members,
        this.model.isLoading,
        this.model.hasNetworkError,
        this.model.messagesLoading,
        this.model.messagesError,
        this.model.membersLoading,
        this.model.membersError,
        this.model.sendError,
        this.model.sending,
        this.model.messagePagination.state,
        this.model.chatListPaging,
      ],
      () => afterSignalBatch(this.renderFromSignals),
    );
    this.model.typingUsers.subscribe(this.handleTypingChange);
    this.model.messageMutation.subscribe(this.handleMessageMutation);
    this.model.channelCommentMutation.subscribe(this.handleChannelCommentMutation);
    this.model.messageViewCounts.subscribe(() => {
      this.chatArea.updateViewCounts(this.container, this.model.messageViewCounts.value);
    });
  }

  private typingLabel(): string {
    const ids = this.model.typingUsers.value;
    if (!ids.length) return '';
    if (ids.length > 1) return 'Несколько участников печатают…';
    if (this.model.activeChat.value?.type !== 'group') return 'печатает…';
    const member = this.model.members.value.find((item) => item.user_id === ids[0]);
    return member ? `${toGroupMemberView(member).name} печатает…` : 'Участник печатает…';
  }

  private readonly handleTypingVisibility = (): void => {
    if (document.hidden) this.model.stopTyping();
  };

  private readonly handleTypingChange = (): void => {
    this.chatArea.updateTypingStatus(this.container, this.typingLabel());
  };

  private readonly handleMessageMutation = (): void => {
    const message = this.model.messageMutation.value;
    if (!message) return;
    const deleted = message.is_deleted || message.deleted_for_me;
    if (deleted) {
      forgetVoiceMessage(message.id);
      forgetChatAttachmentCache(message.chat_id);
      this.invalidateGallery(message.chat_id);
    } else if (message.type === 'attachment') {
      this.invalidateGallery(message.chat_id, false);
    }
    if (this.messageSearch?.chatId !== message.chat_id) return;
    this.updateSearchMessage(message);
    afterSignalBatch(this.renderFromSignals);
  };

  private readonly handleChannelCommentMutation = (): void => {
    const comment = this.model.channelCommentMutation.value;
    if (!comment || !this.channelCommentsPostId) return;
    const replyToId = comment.reply_to?.id;
    const isDirectComment = replyToId === this.channelCommentsPostId;
    const isReplyToComment = this.channelComments.some((item) => item.id === replyToId);
    if (!isDirectComment && !isReplyToComment) return;
    // Ответ на комментарий может не вернуться из списка сервера — держим его локально.
    if (
      isReplyToComment &&
      !this.channelComments.some((item) => item.id === comment.id) &&
      !this.channelCommentsExtra.some((item) => item.id === comment.id)
    ) {
      this.channelCommentsExtra.push(comment);
    }
    void this.loadChannelPostComments();
  };

  render(existingRows?: ReadonlyMap<string, Element>): string {
    const chat = this.model.activeChat.value;
    if (this.messageSearch && this.messageSearch.chatId !== chat?.id) this.messageSearch = null;
    const chats = this.model.chats.value;
    const loading = this.model.isLoading.value;
    const networkError = this.model.hasNetworkError.value;
    const groupMembers = this.model.members.value.map(toGroupMemberView);
    const currentUserId = user.getId();
    const peerUserId =
      chat?.type === 'dialog'
        ? this.model.members.value.find((member) => member.user_id !== currentUserId)?.user_id
        : undefined;
    const memberById = new Map(groupMembers.map((member) => [member.id, member]));
    const role = this.model.role.value;
    const searchingMessages = Boolean(this.messageSearch?.query.trim());
    const messageItems = searchingMessages
      ? (this.messageSearch?.items ?? [])
      : this.model.messages.value;
    const messageById = new Map(messageItems.map((message) => [message.id, message]));
    const messages: Message[] = messageItems.map((message) => {
      const isOutgoing = message.user_id === currentUserId;
      const author = !isOutgoing ? memberById.get(message.user_id) : undefined;
      const senderName =
        author?.nickname || message.author?.nickname || author?.name || message.author?.first_name;
      const messageAuthor =
        chat?.type === 'group' && !isOutgoing
          ? {
              id: author ? message.user_id : undefined,
              name: senderName || (this.model.membersLoading.value ? '' : 'Участник'),
              avatarUrl: author?.avatarUrl ?? message.author?.icon_url ?? undefined,
              initials: senderName ? getChatInitials(senderName) : '?',
            }
          : chat?.type === 'channel' && author
            ? { name: author.name }
            : undefined;
      const replySource = message.reply_to?.id ? messageById.get(message.reply_to.id) : undefined;
      const quote = message.reply_to;
      const replyAuthorId = quote?.user_id ?? replySource?.user_id;
      const replyDeleted = Boolean(quote?.is_deleted || replySource?.is_deleted);
      const replyAttachment = replySource?.attachments?.find(isMediaAttachment);
      return {
        id: message.id,
        text: message.content ?? '',
        attachments: message.attachments,
        stickerId: message.sticker_id ?? undefined,
        isOutgoing,
        isRead: message.is_read,
        isChannel: chat?.type === 'channel',
        commentsCount: message.comments_count,
        commentsEnabled: chat?.commentsEnabled ?? false,
        trackView: chat?.type === 'channel',
        time: formatMessageTime(new Date(message.created_at)),
        author: messageAuthor,
        replyTo: quote
          ? {
              id: quote.id,
              authorName:
                (replyAuthorId === currentUserId ? user.getName() : undefined) ||
                (replyAuthorId && memberById.get(replyAuthorId)?.name) ||
                quote.nickname ||
                'Пользователь',
              text: replyDeleted
                ? 'Сообщение удалено'
                : replySource
                  ? attachmentCaption(replySource)
                  : (quote.content ?? 'Исходное сообщение'),
              stickerId: replyDeleted
                ? undefined
                : (replySource?.sticker_id ?? quote.sticker_id ?? undefined),
              thumbnail: replyDeleted ? undefined : replyAttachment?.preview_url,
            }
          : undefined,
        dateLabel: formatMessageDate(new Date(message.created_at)),
        canEdit:
          isOutgoing &&
          (message.type === 'text' || message.type === 'attachment') &&
          !message.attachments?.some((attachment) => attachment.kind === 'voice') &&
          !message.is_deleted,
        canDelete: !message.is_deleted,
        canCopy: !message.is_deleted && message.type === 'text' && Boolean(message.content),
        isDeleted: message.is_deleted,
        deletedScope: message.deleted_for_me ? 'me' : 'everyone',
        isEdited: message.is_edited,
        viewsLabel:
          chat?.type === 'channel' && message.views_count !== undefined
            ? formatViewsCount(
                Math.max(
                  this.model.messageViewCounts.value.get(message.id) ?? 0,
                  message.views_count,
                ),
              )
            : undefined,
      };
    });
    const replyTargetId = this.messageActions.getReplyTargetId();
    const replyTarget = replyTargetId
      ? [...messageItems, ...this.model.messages.value].find(
          (message) => message.id === replyTargetId,
        )
      : undefined;
    const replyingTo = replyTarget
      ? {
          id: replyTarget.id,
          authorName:
            replyTarget.user_id === currentUserId
              ? user.getName()
              : (groupMembers.find((member) => member.id === replyTarget.user_id)?.nickname ??
                'Пользователь'),
          text: replyTarget.is_deleted ? 'Сообщение удалено' : attachmentCaption(replyTarget),
          thumbnail: replyTarget.is_deleted
            ? undefined
            : replyTarget.attachments?.find(isMediaAttachment)?.preview_url,
          stickerId: replyTarget.is_deleted ? undefined : (replyTarget.sticker_id ?? undefined),
        }
      : undefined;
    const chatContent = this.chatArea.render(
      chat,
      chats,
      loading,
      networkError,
      {
        messages,
        firstUnreadId: this.model.firstUnreadId.value,
        openingSearchMessage: this.openingSearchMessage,
        searchQuery: this.messageSearch?.query,
        searchMessageId: this.messageSearch?.currentId,
        messagesLoading: searchingMessages
          ? this.messageSearch?.loading && !messages.length
          : this.model.messagesLoading.value,
        messagesError: searchingMessages
          ? this.messageSearch?.error
            ? 'Не удалось найти сообщения'
            : ''
          : this.model.messagesError.value,
        sendError:
          this.voiceRecorder.error ||
          this.messageDrafts.error(chat?.id) ||
          this.model.sendError.value,
        voice: this.voiceRecorder.view,
        sending: this.model.sending.value || this.messageDrafts.pending(chat?.id),
        messagePagination: searchingMessages ? undefined : this.model.messagePagination.state.value,
        moreSearchResults: Boolean(
          searchingMessages && this.messageSearch?.before && !this.messageSearch.loading,
        ),
        draft: this.messageDraft,
        replyingTo,
        typingLabel: this.typingLabel(),
        messagePickerOpen: this.messagePickerOpen && this.messagePickerOwner === 'composer',
        messagePickerTab: this.messagePickerTab,
        messageEditPickerOpen:
          this.messagePickerOpen &&
          this.messagePickerOwner === 'edit' &&
          !this.channelCommentsPostId,
        peerUserId,
        canEditGroup: role === 'creator' || role === 'admin',
        canDeleteGroup: role === 'creator',
        menuOpen: this.dialogMenuOpen,
        deleteConfirmOpen: this.deleteConfirmOpen,
        deleteError: this.deleteError,
        channelRole:
          chat?.type === 'channel'
            ? role === 'creator'
              ? 'creator'
              : role
                ? 'subscriber'
                : 'guest'
            : undefined,
        ...(this.channelCommentsPostId ? {} : this.messageActions.getOptions(currentUserId)),
      },
      existingRows,
    );

    const adding = this.view === 'group-add-members';
    const detailView = adding ? this.memberPickerReturnView : this.view;
    const membersLoading = this.model.membersLoading.value && !groupMembers.length;
    const membersError = this.model.membersError.value;
    const memberIds = new Set(this.model.members.value.map((member) => member.user_id));
    const memberPicker = adding
      ? renderGroupCreateMembers(
          this.selectedAdditionalMemberIds,
          this.groupContacts.filter((contact) => !memberIds.has(contact.id)),
          {
            channel: chat?.type === 'channel',
            mode: 'add',
            loading: this.contactsLoading || membersLoading,
            error: this.contactsError || membersError,
            emptyText: this.groupContacts.length ? 'Все контакты уже добавлены' : undefined,
            membersError: this.createForm.membersError,
            submitting: this.actionPending,
          },
        )
      : '';
    if (this.view === 'group-members' || this.view === 'group-details') {
      const creationPanel =
        this.view === 'group-details'
          ? renderGroupCreateDetails(this.selectedMemberIds, this.groupContacts, this.createForm)
          : renderGroupCreateMembers(this.selectedMemberIds, this.groupContacts, {
              loading: this.contactsLoading,
              error: this.contactsError,
              membersError: this.createForm.membersError,
            });

      return this.renderLayout(
        `${creationPanel}${chatContent}`,
        'layout_messenger layout_group-create',
      );
    }

    if (this.view === 'contact-picker') {
      return this.renderLayout(
        `${renderContactPicker(this.contacts, { loading: this.contactsLoading, error: this.contactsError })}${chatContent}`,
        'layout_messenger layout_contact-picker',
      );
    }

    const leftPanel = adding
      ? memberPicker
      : this.chatList.render(chats, chat, loading, this.createMenuOpen, {
          filter: this.chatFilter,
          pagination: this.model.chatListPaging.value,
          query: this.searchQuery,
          results: this.sidebarSearch?.results,
          networkError: networkError && !chat,
        });

    if (chat && (detailView === 'group-info' || detailView === 'group-edit')) {
      const rightPanel =
        detailView === 'group-info'
          ? renderGroupInfo(chat, groupMembers, {
              inert: adding,
              searchQuery: this.groupMemberQuery,
              canManage: role === 'creator' || role === 'admin',
              canManageRoles: role === 'creator',
              openMemberMenuId: this.openMemberMenuId,
              removeMemberId: this.removeMemberId,
              action: this.groupAction,
              pending: this.actionPending,
              loading: membersLoading,
              error: membersError,
              tab: this.groupInfoTab,
              attachmentBranchKey: role && chat.id ? `group-gallery:${chat.id}` : undefined,
              attachmentPanes: role && chat.id ? this.renderGroupAttachmentGallery(chat.id) : '',
            })
          : renderGroupEdit(chat, groupMembers, this.editForm, {
              inert: adding,
              searchQuery: this.groupMemberQuery,
              canManage: role === 'creator' || role === 'admin',
              openMemberMenuId: this.openMemberMenuId,
              removeMemberId: this.removeMemberId,
              canManageRoles: role === 'creator',
              canDeleteGroup: role === 'creator',
              action: this.groupAction,
              pending: this.actionPending,
              loading: membersLoading,
              error: membersError,
            });

      const confirmation =
        this.view === 'group-edit' && this.deleteConfirmOpen
          ? this.chatArea.renderDeleteConfirm(chat.name ?? '', 'group', this.deleteError)
          : '';
      return this.renderLayout(
        `${leftPanel}${rightPanel}${confirmation}`,
        `layout_messenger layout_group-screen${adding ? ' layout_group-create' : ''}`,
      );
    }

    if (this.view === 'channel-create') {
      return this.renderLayout(
        `${leftPanel}${renderChannelCreate(this.channelForm)}`,
        'layout_messenger layout_channel-screen',
      );
    }

    if (chat && (detailView === 'channel-info' || detailView === 'channel-edit')) {
      const channelRole = role === 'creator' ? 'creator' : role ? 'subscriber' : 'guest';
      const subscriberOptions = {
        subscribers: this.channelSubscribers.map(toGroupMemberView),
        searchQuery: this.channelSubscriberQuery,
        currentUserId,
        openMemberMenuId: this.openMemberMenuId,
        removeMemberId: this.removeMemberId,
      };
      const rightPanel =
        detailView === 'channel-info'
          ? renderChannelInfo(chat, { ...subscriberOptions, role: channelRole, inert: adding })
          : renderChannelEdit(chat, this.channelForm, subscriberOptions);
      return this.renderLayout(
        `${leftPanel}${rightPanel}`,
        `layout_messenger layout_channel-screen${adding ? ' layout_group-create' : ''}`,
      );
    }

    const modifier = this.view === 'list' || !chat ? 'layout_chat-list' : 'layout_dialog-open';

    return this.renderLayout(`${leftPanel}${chatContent}`, `layout_messenger ${modifier}`.trim());
  }

  private renderLayout(content: string, modifier = ''): string {
    const avatarCropHtml = this.avatarCrop ? AvatarCropModal({ src: this.avatarCrop.src }) : '';
    const gallery = this.renderAttachmentGallery();
    const galleryKey = gallery ? this.profileGalleryBranchKey() : '';
    return this.layout.render(
      `${content}${this.renderChannelCommentsModal()}${PublicProfileModal(this.publicProfile, gallery, galleryKey)}${avatarCropHtml}`,
      modifier,
    );
  }

  private renderChannelCommentsModal(): string {
    const postId = this.channelCommentsPostId;
    const chat = this.model.activeChat.value;
    if (!postId || chat?.type !== 'channel') return '';
    const post = this.model.messages.value.find((message) => message.id === postId);
    if (!post) return '';
    const knownComments = [...this.channelComments, ...this.channelCommentsExtra];
    const comments = knownComments
      .filter(
        (comment, index) =>
          knownComments.findIndex((candidate) => candidate.id === comment.id) === index,
      )
      .map((comment) => this.toChannelCommentView(comment, postId));
    return ChannelCommentsModal({
      inert: Boolean(this.publicProfile),
      postId,
      channelName: chat.name ?? 'Канал',
      postText: post.content ?? '',
      postStickerId: post.sticker_id ?? undefined,
      postAttachments: post.attachments,
      postTime: formatMessageTime(new Date(post.created_at)),
      comments,
      commentsCount: post.comments_count ?? comments.length,
      commentsEnabled: chat.commentsEnabled ?? true,
      canComment: Boolean(this.model.role.value && chat.isSubscribed),
      loading: this.channelCommentsLoading,
      hasMore: this.channelCommentsHasMore,
      error: this.messageDrafts.error(this.commentDraftKey) || this.channelCommentsError,
      draft: this.channelCommentDraft,
      sending: this.channelCommentSending,
      messagePickerOpen: this.messagePickerOpen && this.messagePickerOwner === 'comments',
      messagePickerTab: this.messagePickerTab,
      messageEditPickerOpen: this.messagePickerOpen && this.messagePickerOwner === 'edit',
      replyingTo: this.channelCommentReply ?? undefined,
      ...this.messageActions.getOptions(user.getId()),
    });
  }

  /** Собирает вид одного комментария с цитатой ответа. */
  private toChannelCommentView(comment: ChatMessage, postId: string | null): ChannelCommentView {
    const currentUserId = user.getId();
    const authorId = comment.user_id || comment.author?.user_id;
    const authorName = this.channelCommentAuthorName(comment);
    const replyTarget = comment.reply_to;
    let replyTo: MessageReplyView | undefined;
    if (replyTarget && replyTarget.id !== postId) {
      const source = [...this.channelComments, ...this.channelCommentsExtra].find(
        (candidate) => candidate.id === replyTarget.id,
      );
      replyTo = {
        id: replyTarget.id,
        authorName: source
          ? this.channelCommentAuthorName(source)
          : (replyTarget.nickname ?? 'Участник канала'),
        text: replyTarget.is_deleted
          ? 'Комментарий удалён'
          : (replyTarget.content ?? source?.content ?? ''),
        stickerId: replyTarget.is_deleted
          ? undefined
          : (replyTarget.sticker_id ?? source?.sticker_id ?? undefined),
      };
    }
    return {
      id: comment.id,
      authorId,
      authorName,
      initials: getChatInitials(authorName),
      avatarUrl: comment.author?.icon_url ?? undefined,
      text: comment.content ?? '',
      time: formatMessageTime(new Date(comment.created_at)),
      isOwn: Boolean(currentUserId && authorId === currentUserId),
      isEdited: comment.is_edited,
      isDeleted: comment.is_deleted,
      stickerId: comment.sticker_id ?? undefined,
      replyTo,
    };
  }

  private channelCommentAuthorName(comment: ChatMessage): string {
    const author = comment.author;
    const fullName = [author?.first_name, author?.last_name].filter(Boolean).join(' ').trim();
    const member = this.model.members.value.find((item) => item.user_id === comment.user_id);
    return (
      author?.nickname ||
      member?.profile.nickname ||
      fullName ||
      (comment.user_id === user.getId() ? user.getName() : 'Участник канала')
    );
  }

  private setChannelCommentReply(commentId: string): void {
    const comment = [...this.channelComments, ...this.channelCommentsExtra].find(
      (candidate) => candidate.id === commentId,
    );
    if (!comment || comment.is_deleted) return;
    this.channelCommentReply = {
      id: comment.id,
      authorName: this.channelCommentAuthorName(comment),
      text: comment.content ?? '',
      stickerId: comment.sticker_id ?? undefined,
    };
    this.update();
    this.container?.querySelector<HTMLTextAreaElement>('[data-channel-comment-input]')?.focus();
  }

  private openChannelComments(postId: string): void {
    const chat = this.model.activeChat.value;
    if (chat?.type !== 'channel' || !this.model.messages.value.some((post) => post.id === postId))
      return;
    this.channelCommentsRequestVersion += 1;
    this.messageActions.reset();
    this.channelCommentsPostId = postId;
    this.channelComments = [];
    this.channelCommentsExtra = [];
    this.channelCommentsLoading = true;
    this.channelCommentsHasMore = false;
    this.channelCommentsError = '';
    this.channelCommentReply = null;
    this.messagePickerOpen = false;
    this.messagePickerOwner = null;
    this.previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    this.update();
    this.container?.querySelector<HTMLButtonElement>('[data-channel-comments-close]')?.focus();
    void this.loadChannelPostComments();
  }

  private closeChannelComments(): void {
    if (!this.channelCommentsPostId) return;
    this.channelCommentsRequestVersion += 1;
    this.messageActions.reset();
    this.channelCommentsPostId = null;
    this.channelComments = [];
    this.channelCommentsExtra = [];
    this.channelCommentsLoading = false;
    this.channelCommentsHasMore = false;
    this.channelCommentsError = '';
    this.channelCommentReply = null;
    this.messagePickerOpen = false;
    this.messagePickerOwner = null;
    document.body.style.overflow = this.previousBodyOverflow;
    this.update();
  }

  private async loadChannelPostComments(before?: string): Promise<void> {
    const channelId = this.model.activeChat.value?.id;
    const postId = this.channelCommentsPostId;
    if (!channelId || !postId) return;
    const requestVersion = ++this.channelCommentsRequestVersion;
    this.channelCommentsLoading = true;
    this.channelCommentsError = '';
    this.update();
    const result = await ChannelsApi.getPostComments(channelId, postId, before);
    if (
      requestVersion !== this.channelCommentsRequestVersion ||
      this.channelCommentsPostId !== postId
    )
      return;
    this.channelCommentsLoading = false;
    if (result instanceof ApiError) {
      this.channelCommentsError = result.message;
      this.update();
      return;
    }
    const page = [...result.data.items].filter((comment) => !comment.deleted_for_me).reverse();
    if (before) {
      const existingIds = new Set(this.channelComments.map((comment) => comment.id));
      this.channelComments = [
        ...page.filter((comment) => !existingIds.has(comment.id)),
        ...this.channelComments,
      ];
    } else {
      this.channelComments = page;
    }
    this.channelCommentsHasMore = Boolean(result.data.has_more);
    this.update();
    if (!before) {
      const list = this.container?.querySelector<HTMLElement>('[data-channel-comments-list]');
      if (list) list.scrollTop = list.scrollHeight;
    }
  }

  private sendChannelCommentSticker(stickerId: string): void {
    const chat = this.model.activeChat.value;
    const postId = this.channelCommentsPostId;
    if (
      chat?.type !== 'channel' ||
      !chat.id ||
      !postId ||
      !chat.commentsEnabled ||
      this.channelCommentSending
    )
      return;
    const key = this.commentDraftKey!;
    const reply = this.channelCommentReply?.id;
    this.commentStickerSends.add(key);
    this.channelCommentsError = '';
    this.update();
    void ChannelsApi.commentWithStickerOnPost(chat.id, postId, stickerId, reply).then((result) => {
      if (!this.commentStickerSends.delete(key) || this.commentDraftKey !== key) return;
      if (result instanceof ApiError) this.channelCommentsError = result.message;
      else {
        if (this.channelCommentReply?.id === reply) this.channelCommentReply = null;
        this.model.recordChannelComment(result.data);
      }
      this.update();
    });
  }

  private async submitChannelComment(): Promise<void> {
    const chat = this.model.activeChat.value;
    const post = this.channelCommentsPostId;
    const key = this.commentDraftKey;
    if (!chat?.id || !chat.commentsEnabled || !post || !key || this.channelCommentSending) return;
    const submitted = this.messageDrafts.begin(key);
    if (!submitted) return;
    const reply = this.channelCommentReply?.id;
    this.channelCommentsError = '';
    this.update();
    const result = await ChannelsApi.commentOnPost(chat.id, post, submitted.text.trim(), reply);
    if (
      !this.messageDrafts.finish(
        key,
        submitted,
        result instanceof ApiError ? result.message : undefined,
      )
    )
      return;
    if (this.commentDraftKey !== key) return;
    if (!(result instanceof ApiError)) {
      if (this.channelCommentReply?.id === reply) this.channelCommentReply = null;
      this.model.recordChannelComment(result.data);
    }
    this.update();
  }

  private async submitMessage(): Promise<void> {
    const chat = this.model.activeChat.value;
    const id = chat?.id;
    if (!id || this.model.sending.value || this.voiceRecorder.view) return;
    const submitted = this.messageDrafts.begin(id);
    if (!submitted) return;
    const reply = this.messageActions.getReplyTargetId();
    this.update();
    const result =
      chat.type === 'channel'
        ? await ChannelsApi.publishPost(id, submitted.text)
        : await this.model.sendMessage(submitted.text, reply ?? undefined);
    const error =
      result instanceof ApiError
        ? result.message
        : !result
          ? 'Не удалось отправить сообщение'
          : undefined;
    if (!this.messageDrafts.finish(id, submitted, error)) return;
    if (this.model.activeChat.value?.id !== id) return;
    if (result && !(result instanceof ApiError)) {
      if (chat.type === 'channel') this.model.addChannelPost(result.data);
      else if (this.messageActions.getReplyTargetId() === reply)
        this.messageActions.clearReplyTarget();
    }
    this.update();
    if (
      result?.success &&
      (await this.model.loadLatestMessages()) &&
      this.model.activeChat.value?.id === id &&
      this.container
    ) {
      this.chatArea.scrollToLatest(this.container, id);
    }
  }

  /** Обновляет канал в стейте после ответа ChannelsApi (подписка, звук и т.д.). */
  private mergeChannelDetail(detail: ChannelDetailResponse): void {
    const existing = this.model.chats.value.find((chat) => chat.id === detail.chat.id);
    const merged = {
      ...toDisplayChat({ ...existing, ...detail.chat }),
      isSubscribed: detail.is_subscribed,
      isMuted: detail.is_muted,
      isPublic: detail.is_public,
      publishPolicy: detail.publish_policy,
      commentsEnabled: detail.comments_enabled,
      isCreator: detail.role === 'creator',
      link: detail.link,
    };

    if (this.model.activeChat.value?.id === detail.chat.id) {
      this.model.activeChat.value = merged;
      this.model.role.value =
        detail.role === 'creator' ? 'creator' : detail.role === 'subscriber' ? 'member' : null;
    }
    this.model.chats.value = sortChatsByLastMessage(
      this.model.chats.value.map((chat) => (chat.id === detail.chat.id ? merged : chat)),
    );
    this.update();
  }

  private async loadChannelSubscribers(id: string): Promise<void> {
    const result = await ChannelsApi.getSubscribers(id);
    if (result instanceof ApiError || this.model.activeChat.value?.id !== id) return;
    this.channelSubscribers = result.data.items;
    this.update();
  }

  private async openPublicProfile(
    userId: string,
    contact?: Contact,
    commentId?: string,
  ): Promise<void> {
    const active = this.model.activeChat.value;
    const dialog = contact ? null : active;
    const member = this.model.members.value.find((candidate) => candidate.user_id === userId);
    const subscriber =
      active?.type === 'channel' && (this.view === 'channel-info' || this.view === 'channel-edit')
        ? this.channelSubscribers.find((candidate) => candidate.user_id === userId)
        : undefined;
    let profile: Omit<PublicProfileData, 'id'> | undefined =
      contact ?? member?.profile ?? subscriber?.profile;
    const postId = this.channelCommentsPostId;
    if (!profile && !(commentId && postId)) return;
    const origin: PublicProfileOrigin = {
      chatId: active?.id ?? null,
      generation: attachmentCacheGeneration(),
      comment: commentId && postId ? { id: commentId, postId } : undefined,
    };
    this.publicProfileOrigin = origin;
    if (!profile) {
      const result = await ProfileApi.getUserProfile(userId);
      if (!this.container || !this.ownsPublicProfile(origin)) return;
      if (result instanceof ApiError) {
        this.resetPublicProfile();
        eventBus.emit('snackbar:show', {
          text: result.message || 'Не удалось открыть профиль',
          type: 'error',
        });
        return;
      }
      profile = result.data;
    }

    if (userId !== user.getId() && !contact && !this.contactsLoaded) {
      await this.loadContacts();
      if (!this.container || !this.ownsPublicProfile(origin)) return;
      if (!this.contactsLoaded) {
        eventBus.emit('snackbar:show', {
          text: this.contactsError || 'Не удалось проверить список контактов. Попробуйте ещё раз.',
          type: 'error',
        });
        return;
      }
    }

    const fullName = [profile.first_name, profile.last_name].filter(Boolean).join(' ');
    this.publicProfile = {
      userId,
      firstName: profile.first_name,
      lastName: profile.last_name,
      nickname: profile.nickname,
      bio: profile.bio ?? member?.profile?.bio,
      avatarUrl: profile.icon_url,
      initials: getChatInitials(fullName || profile.nickname),
      isContact: Boolean(contact) || this.contacts.some((item) => item.id === userId),
    };
    if (this.gallery?.surface !== 'group') this.resetGallery();
    if (dialog?.type === 'dialog' && dialog.id && dialog.id === this.model.activeChat.value?.id) {
      void this.loadAttachmentGallery(dialog.id, 'media');
    }
    this.dialogMenuOpen = false;
    this.update();
    this.container
      ?.querySelector<HTMLButtonElement>('[data-public-profile-close]')
      ?.focus({ preventScroll: true });
  }

  private async removePublicContact(): Promise<void> {
    const profile = this.publicProfile;
    if (!profile?.isContact || profile.isRemovingContact) return;
    profile.isRemovingContact = true;
    this.update();
    const result = await ContactsApi.deleteContact({ contact_user_id: profile.userId });
    profile.isRemovingContact = false;
    if (result.success) {
      profile.isContact = false;
      if (this.publicProfile?.userId === profile.userId) this.publicProfile.isContact = false;
      this.contacts = this.contacts.filter((item) => item.id !== profile.userId);
      const found = this.sidebarSearch?.results.users.items.find(
        (item) => item.id === profile.userId,
      );
      if (found?.profile) found.profile.isContact = false;
    }
    this.update();
    if (this.publicProfile === profile) {
      this.container
        ?.querySelector<HTMLButtonElement>(
          '[data-public-profile-remove-contact], [data-public-profile-add-contact]',
        )
        ?.focus({ preventScroll: true });
    }
    eventBus.emit(
      'snackbar:show',
      result.success
        ? { text: 'Контакт удалён', type: 'success' }
        : {
            text: result instanceof ApiError ? result.message : 'Не удалось удалить контакт',
            type: 'error',
          },
    );
  }

  private resetGallery(): void {
    window.clearTimeout(this.galleryLoadingTimer);
    this.gallery = null;
    this.backgroundGallery = null;
    this.profileGalleryMinBlockSize = 0;
  }

  private galleryCacheKey(chat: string, kind: GalleryKind): string {
    return JSON.stringify([chat, kind]);
  }

  private forgetGalleryCache(chat?: string): void {
    for (const [key, entry] of this.galleryCache) {
      if (!chat || entry.chat === chat) this.galleryCache.delete(key);
    }
  }

  private cachedGallery(chat: string, kind: GalleryKind): AttachmentsPage[] | undefined {
    const key = this.galleryCacheKey(chat, kind);
    const cached = this.galleryCache.get(key);
    if (!cached) return;
    this.galleryCache.delete(key);
    if (cached.generation !== attachmentCacheGeneration() || cached.expires <= Date.now()) return;
    this.galleryCache.set(key, cached);
    return cached.pages;
  }

  private rememberGallery(gallery: GalleryState): void {
    const key = this.galleryCacheKey(gallery.chat, gallery.kind);
    const now = Date.now();
    for (const [previousKey, previous] of this.galleryCache) {
      if (previous.expires <= now || previous.generation !== gallery.generation) {
        this.galleryCache.delete(previousKey);
      }
    }
    this.galleryCache.delete(key);
    this.galleryCache.set(key, {
      chat: gallery.chat,
      generation: gallery.generation,
      expires: now + galleryCacheDuration,
      pages: gallery.pages.slice(0, maxGalleryCachePages),
    });
    while (this.galleryCache.size > maxGalleryCacheEntries) {
      this.galleryCache.delete(this.galleryCache.keys().next().value!);
    }
  }

  private invalidateGallery(chat: string, discard = true, refresh = true): void {
    this.forgetGalleryCache(chat);
    if (discard && this.backgroundGallery?.chat === chat) this.backgroundGallery = null;
    const gallery = this.gallery;
    if (!gallery || gallery.chat !== chat) return;
    if (discard) {
      gallery.pages = [];
      gallery.ready = false;
    }
    if (refresh)
      void this.loadAttachmentGallery(chat, gallery.kind, 'refresh', true, gallery.surface);
    else if (gallery.surface === 'profile') this.closePublicProfile();
    else {
      this.resetGallery();
      this.groupInfoTab = 'members';
      this.update();
    }
  }

  private canReadGallery(chat: string, surface: GallerySurface): boolean {
    const active = this.model.activeChat.value;
    if (active?.id !== chat) return false;
    return surface === 'profile'
      ? Boolean(this.publicProfile)
      : active.type === 'group' &&
          Boolean(this.model.role.value) &&
          (this.view === 'group-info' ||
            (this.view === 'group-add-members' && this.memberPickerReturnView === 'group-info'));
  }

  private profileGalleryBranchKey(): string {
    return this.gallery?.surface === 'profile' && this.publicProfile
      ? `gallery:${this.gallery.chat}:${this.publicProfile.userId}`
      : '';
  }

  private renderAttachmentGallery(): string {
    const gallery = this.gallery;
    if (
      gallery?.surface !== 'profile' ||
      gallery.generation !== attachmentCacheGeneration() ||
      !this.canReadGallery(gallery.chat, 'profile')
    )
      return '';
    return `<section data-profile-gallery style="--profile-gallery-min-block-size:${this.profileGalleryMinBlockSize}px" aria-label="Общие вложения"><div class="attachment-gallery-tabs">
      ${Button({
        text: 'Медиа',
        mode: 'unstyled',
        attrs: { 'data-gallery-kind': 'media', 'aria-pressed': String(gallery.kind === 'media') },
      })}
      ${Button({
        text: 'Файлы',
        mode: 'unstyled',
        attrs: { 'data-gallery-kind': 'file', 'aria-pressed': String(gallery.kind === 'file') },
      })}
      ${Button({
        text: 'Голосовые',
        mode: 'unstyled',
        attrs: { 'data-gallery-kind': 'voice', 'aria-pressed': String(gallery.kind === 'voice') },
      })}
      </div>
      ${this.renderGalleryPanes(gallery)}
    </section>`;
  }

  private renderGroupAttachmentGallery(chat: string): string {
    const gallery = this.gallery;
    if (
      gallery?.surface !== 'group' ||
      gallery.chat !== chat ||
      gallery.generation !== attachmentCacheGeneration() ||
      !this.canReadGallery(chat, 'group')
    )
      return '';
    return this.renderGalleryPanes(gallery);
  }

  private renderGalleryPanes(gallery: GalleryState): string {
    const background = this.backgroundGallery;
    return (['media', 'file', 'voice'] as const)
      .map((kind) => {
        const state =
          gallery.kind === kind
            ? gallery
            : background?.kind === kind &&
                background.surface === gallery.surface &&
                background.generation === gallery.generation &&
                background.chat === gallery.chat
              ? background
              : undefined;
        return state
          ? `<div id="${gallery.surface}-attachment-${kind}"${state === gallery ? '' : ' hidden'}>${this.renderGalleryPane(state)}</div>`
          : '';
      })
      .join('');
  }

  private pauseGalleryPane(gallery: GalleryState): void {
    for (const video of this.container?.querySelectorAll<HTMLVideoElement>(
      `#${gallery.surface}-attachment-${gallery.kind} video`,
    ) ?? []) {
      video.pause();
    }
  }

  private renderGalleryPane(gallery: GalleryState): string {
    const items: GalleryAttachment[] = [];
    const seen = new Set<string>();
    for (const { items: page } of gallery.pages) {
      for (const item of page) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        items.push(item);
      }
    }
    const cursor = gallery.pages[gallery.pages.length - 1]?.next_cursor;
    const emptyText =
      gallery.kind === 'voice'
        ? 'Пока нет голосовых сообщений'
        : gallery.surface === 'group'
          ? gallery.kind === 'media'
            ? 'В группе пока нет медиа'
            : 'В группе пока нет документов'
          : 'Здесь пока нет вложений';
    return `
      ${items.length ? (gallery.kind === 'voice' ? this.renderGalleryVoices(items, gallery.surface) : MessageAttachments(items, true)) : ''}
      ${gallery.loadingVisible ? '<p role="status">Загрузка…</p>' : ''}
      ${gallery.error ? `<p role="alert">${escapeHtml(gallery.error)}</p><button type="button" data-gallery-retry>Повторить</button>` : ''}
      ${gallery.ready && !gallery.error && !items.length ? `<p>${emptyText}</p>` : ''}
      ${!gallery.error && cursor ? `<button type="button" data-gallery-more${gallery.request ? ' disabled' : ''}>Показать ещё</button>` : ''}
    `;
  }

  private renderGalleryVoices(items: GalleryAttachment[], surface: GallerySurface): string {
    return `<div class="voice-gallery">${items
      .filter((item) => item.kind === 'voice')
      .map((item) => {
        const date = item.created_at ? new Date(item.created_at) : null;
        return `<div class="voice-gallery__item" id="voice-${surface}-${escapeHtml(item.id)}" data-voice-message-id="${escapeHtml(item.message_id ?? '')}">
          <div class="voice-gallery__meta">
            <span>${escapeHtml(formatMessageDate(date))}</span>
            ${item.message_id ? Button({ text: 'К сообщению', mode: 'unstyled', attrs: { 'data-voice-gallery-jump': item.message_id } }) : ''}
          </div>
          ${MessageAttachments([item], true)}
        </div>`;
      })
      .join('')}</div>`;
  }

  private async loadAttachmentGallery(
    chat: string,
    kind: GalleryKind,
    request: GalleryRequest = 'refresh',
    restart = false,
    surface: GallerySurface = 'profile',
    activatedTab?: GalleryKind,
  ): Promise<void> {
    if (!this.canReadGallery(chat, surface)) return;
    const generation = attachmentCacheGeneration();
    let gallery = this.gallery;
    if (
      !gallery ||
      gallery.chat !== chat ||
      gallery.surface !== surface ||
      gallery.kind !== kind ||
      gallery.generation !== generation
    ) {
      if (request === 'append') return;
      if (
        gallery?.chat === chat &&
        gallery.surface === surface &&
        gallery.generation === generation
      ) {
        const previous = gallery;
        this.pauseGalleryPane(previous);
        previous.requestId += 1;
        previous.request = undefined;
        previous.loadingVisible = false;
        window.clearTimeout(this.galleryLoadingTimer);
        gallery = this.backgroundGallery ?? null;
        this.backgroundGallery = previous.ready ? previous : null;
      } else {
        this.resetGallery();
        gallery = null;
      }
      if (
        !gallery ||
        gallery.chat !== chat ||
        gallery.surface !== surface ||
        gallery.kind !== kind ||
        gallery.generation !== generation
      ) {
        const cached = this.cachedGallery(chat, kind);
        gallery = {
          chat,
          kind,
          surface,
          generation,
          pages: cached ?? [],
          ready: Boolean(cached),
          requestId: 0,
          loadingVisible: false,
        };
      }
      this.gallery = gallery;
    } else if (gallery.request && !restart) return;

    const cursor = gallery.pages[gallery.pages.length - 1]?.next_cursor;
    if (request === 'append' && !cursor) return;

    const currentGallery = gallery;
    const requestId = ++gallery.requestId;
    const isCurrent = () =>
      this.gallery === currentGallery &&
      currentGallery.requestId === requestId &&
      attachmentCacheGeneration() === generation &&
      this.canReadGallery(chat, surface);
    gallery.request = request;
    gallery.error = undefined;
    gallery.retry = undefined;
    gallery.loadingVisible = false;
    window.clearTimeout(this.galleryLoadingTimer);
    if (!gallery.ready) {
      this.galleryLoadingTimer = window.setTimeout(() => {
        if (!isCurrent()) return;
        currentGallery.loadingVisible = true;
        this.update();
      }, GALLERY_LOADER_DELAY_MS);
    }
    this.update(surface === 'profile' ? activatedTab : undefined);

    const nextPages: AttachmentsPage[] = [];
    let nextCursor = request === 'append' ? cursor : undefined;
    const refreshCount = request === 'append' ? 1 : Math.max(1, gallery.pages.length);
    let error = '';
    for (let index = 0; index < refreshCount; index += 1) {
      const result = await AttachmentsApi.list(chat, kind, nextCursor);
      if (!isCurrent()) return;
      if (result.success === false) {
        error = result.message || 'Не удалось загрузить вложения';
        if (
          result.status === STATUSES.UNAUTHORIZED ||
          result.status === STATUSES.FORBIDDEN ||
          result.status === STATUSES.NOT_FOUND
        ) {
          this.forgetGalleryCache(chat);
          forgetChatAttachmentCache(chat, true);
          this.backgroundGallery = null;
          currentGallery.pages = [];
          currentGallery.ready = false;
        }
        break;
      }
      const returnedCursor = result.data.next_cursor;
      if (returnedCursor && returnedCursor === nextCursor) {
        nextPages.push({ ...result.data, next_cursor: null });
        break;
      }
      nextPages.push(result.data);
      if (!returnedCursor) break;
      nextCursor = returnedCursor;
    }
    window.clearTimeout(this.galleryLoadingTimer);
    currentGallery.request = undefined;
    currentGallery.loadingVisible = false;
    if (error) {
      currentGallery.error = error;
      currentGallery.retry = request === 'append' && currentGallery.ready ? request : 'refresh';
    } else {
      currentGallery.pages =
        request === 'append' ? [...currentGallery.pages, ...nextPages] : nextPages;
      currentGallery.ready = true;
      this.rememberGallery(currentGallery);
    }
    this.update();
  }

  private async addPublicProfileToContacts(profile = this.publicProfile): Promise<void> {
    if (!profile || profile.isContact || profile.isAddingContact) return;

    profile.isAddingContact = true;
    this.update();
    const result = await ContactsApi.createContact({ nickname: profile.nickname });
    profile.isAddingContact = false;
    if (result.success || result.status === 409) {
      profile.isContact = true;
      const visibleProfile = this.sidebarSearch?.results.users.items.find(
        (item) => item.id === profile.userId,
      )?.profile;
      if (visibleProfile) visibleProfile.isContact = true;
      if (this.publicProfile?.userId === profile.userId) this.publicProfile.isContact = true;
    }
    this.update();

    if (result.success) {
      if (!this.contacts.some((contact) => contact.id === profile.userId)) {
        this.contacts.push({
          id: profile.userId,
          name: [profile.firstName, profile.lastName].filter(Boolean).join(' ') || profile.nickname,
          nickname: profile.nickname,
          initials: profile.initials,
          avatarUrl: profile.avatarUrl ?? undefined,
          online: false,
        });
      }
      eventBus.emit('snackbar:show', { text: 'Контакт добавлен', type: 'success' });
    } else if (result.status === 409) {
      eventBus.emit('snackbar:show', { text: 'Пользователь уже в контактах', type: 'info' });
    } else if (result instanceof ApiError) {
      eventBus.emit('snackbar:show', { text: result.message, type: 'error' });
    }
  }

  private ownsPublicProfile(origin = this.publicProfileOrigin): boolean {
    return (
      origin !== null &&
      origin === this.publicProfileOrigin &&
      origin.chatId === (this.model.activeChat.value?.id ?? null) &&
      (!origin.comment || this.channelCommentsPostId === origin.comment.postId) &&
      origin.generation === attachmentCacheGeneration()
    );
  }

  private resetPublicProfile(): void {
    this.publicProfileOrigin = null;
    this.publicProfile = null;
    if (this.gallery?.surface === 'profile') this.resetGallery();
  }

  private closePublicProfile(): void {
    const wasOpen = this.publicProfile !== null;
    const comment = this.publicProfileOrigin?.comment;
    this.resetPublicProfile();
    if (!wasOpen) return;
    this.update();
    if (comment && this.channelCommentsPostId === comment.postId) {
      const source =
        this.container?.querySelector<HTMLButtonElement>(
          `[data-channel-comment-id="${CSS.escape(comment.id)}"] [data-open-user-profile]`,
        ) ?? this.container?.querySelector<HTMLButtonElement>('[data-channel-comments-close]');
      source?.focus({ preventScroll: true });
    }
  }

  private update(activatedProfileTab?: GalleryKind): void {
    const active = this.model.activeChat.value;
    if (this.publicProfileOrigin && !this.ownsPublicProfile()) this.resetPublicProfile();
    if (this.gallery?.surface === 'group') {
      if (
        active?.id !== this.gallery.chat ||
        this.gallery.generation !== attachmentCacheGeneration()
      ) {
        this.resetGallery();
        this.groupInfoTab = 'members';
      } else if (!this.model.role.value) {
        this.forgetGalleryCache(this.gallery.chat);
        forgetChatAttachmentCache(this.gallery.chat, true);
        this.resetGallery();
        this.groupInfoTab = 'members';
      }
    }
    if (this.attachmentComposer.chat && this.attachmentComposer.chat !== active?.id)
      this.attachmentComposer.close();
    const canRecordVoice =
      this.view === 'chat' &&
      !this.channelCommentsPostId &&
      (active?.type !== 'channel' || this.model.role.value === 'creator') &&
      !this.messageActions.getOptions(user.getId()).editingMessageId;
    this.voiceRecorder.setChat(canRecordVoice ? active?.id : undefined);
    if (!this.container) {
      return;
    }

    const previousGroupMarker = this.container.querySelector<HTMLElement>(
      '.group-view__info-marker',
    );
    const previousGroupTab =
      previousGroupMarker?.closest<HTMLButtonElement>('[data-group-info-tab]')?.dataset
        .groupInfoTab;
    const previousGroupMarkerRect = previousGroupMarker?.getBoundingClientRect();
    const activeElement = document.activeElement;
    const focusedInput =
      (activeElement instanceof HTMLInputElement || activeElement instanceof HTMLTextAreaElement) &&
      activeElement.name &&
      activeElement.type !== 'file' &&
      this.container.contains(activeElement)
        ? activeElement
        : null;
    const inputSelector = focusedInput
      ? focusedInput.id
        ? `#${CSS.escape(focusedInput.id)}`
        : `${focusedInput.localName}[name="${CSS.escape(focusedInput.name)}"]`
      : null;
    const selectionStart = focusedInput?.selectionStart;
    const selectionEnd = focusedInput?.selectionEnd;
    const selectionDirection = focusedInput?.selectionDirection;
    const inputScrollTop = focusedInput?.scrollTop;
    const messageSelections = [
      ...this.container.querySelectorAll<HTMLTextAreaElement>(
        '[data-message-input], [data-channel-comment-input], [data-message-edit-input]',
      ),
    ].map((input) => ({
      node: input,
      name: input.name,
      value: input.value,
      start: input.selectionStart,
      end: input.selectionEnd,
      direction: input.selectionDirection,
      scrollTop: input.scrollTop,
    }));
    const previousPicker = this.container.querySelector<HTMLElement>('[data-message-picker]');
    const previousGrid = previousPicker?.querySelector<HTMLElement>('[data-picker-grid]');
    const pickerScroll = previousGrid?.scrollTop;
    const previousComments = this.container.querySelector<HTMLElement>(
      '[data-channel-comments-list]',
    );
    const commentsScroll = previousComments?.scrollTop;
    const previousForm = this.container.querySelector('.channel-view__form, .group-view__content');
    const formScroll = previousForm?.scrollTop;
    const formClass = previousForm?.closest('section')?.className;
    const searchButton = document.activeElement?.closest<HTMLButtonElement>('[data-search-step]');
    const focusedMessageId = focusedInput
      ? undefined
      : document.activeElement?.closest<HTMLElement>('[data-message-id]')?.dataset.messageId;
    const previousHistory = this.container.querySelector<HTMLElement>('[data-message-history]');
    const historyScroll = previousHistory?.scrollTop;
    const historyKey = previousHistory?.dataset.scrollKey;
    const filters = this.container.querySelector('.chat-panel__filters');
    const filterScroll = filters?.scrollLeft;
    const focusedFilter = filters?.contains(activeElement)
      ? activeElement?.closest<HTMLButtonElement>('[data-chat-filter]')?.dataset.chatFilter
      : undefined;
    this.chatScroll.capture(this.container);
    this.messageScroll.capture(this.container);
    const generation = attachmentCacheGeneration();
    const profileAnchor =
      generation === this.attachmentViewGeneration
        ? captureProfileGalleryAnchor(this.container, this.profileGalleryBranchKey())
        : undefined;
    if (profileAnchor?.minBlockSize !== undefined)
      this.profileGalleryMinBlockSize = profileAnchor.minBlockSize;
    const sameGeneration = generation === this.attachmentViewGeneration;
    const reusableRows =
      sameGeneration && previousHistory && active?.id && active.id === historyKey
        ? new Map(
            [
              ...previousHistory.querySelectorAll<HTMLElement>(
                '.chat-area__messages > [data-message-id]',
              ),
            ].map((row) => [row.dataset.messageId!, row] as const),
          )
        : undefined;
    DefaultLayout.update(this.container, this.render(reusableRows), {
      updateChatList: sameGeneration ? updateChatList : undefined,
      preserve:
        generation === this.attachmentViewGeneration
          ? (current, next) => preserveAttachmentBranches(current, next, releaseAttachmentBranch)
          : undefined,
      dispose: releaseAttachmentBranch,
    });
    const groupSection = this.container.querySelector('.group-view_info, .group-view_edit');
    if (groupSection) filterGroupMembers(groupSection, this.groupMemberQuery);
    const nextGroupMarker = this.container.querySelector<HTMLElement>('.group-view__info-marker');
    const nextGroupTab =
      nextGroupMarker?.closest<HTMLButtonElement>('[data-group-info-tab]')?.dataset.groupInfoTab;
    const groupTabChanged = Boolean(nextGroupTab && nextGroupTab !== previousGroupTab);
    const groupMarkerWasReplaced = previousGroupMarker !== nextGroupMarker;
    if (
      previousGroupMarkerRect?.width &&
      nextGroupMarker &&
      (groupTabChanged ||
        (groupMarkerWasReplaced && Date.now() < this.groupMarkerAnimationEndsAt)) &&
      !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      const nextRect = nextGroupMarker.getBoundingClientRect();
      if (nextRect.width) {
        const duration = groupTabChanged
          ? 200
          : Math.max(1, this.groupMarkerAnimationEndsAt - Date.now());
        if (groupTabChanged) this.groupMarkerAnimationEndsAt = Date.now() + duration;
        nextGroupMarker.animate(
          [
            {
              transform: `translate(${previousGroupMarkerRect.x - nextRect.x}px, ${previousGroupMarkerRect.y - nextRect.y}px) scaleX(${previousGroupMarkerRect.width / nextRect.width})`,
            },
            { transform: 'none' },
          ],
          { duration, easing: 'cubic-bezier(0.4, 0, 0.2, 1)' },
        );
      }
    }
    this.attachmentViewGeneration = generation;
    this.chatArea.rememberRows(this.container);
    hydrateAttachmentMedia(this.container);
    const nextGrid = this.container.querySelector<HTMLElement>('[data-picker-grid]');
    if (nextGrid && nextGrid.dataset.pickerGrid === previousGrid?.dataset.pickerGrid) {
      nextGrid.scrollTop = pickerScroll ?? 0;
    }
    const nextComments = this.container.querySelector<HTMLElement>('[data-channel-comments-list]');
    if (nextComments && commentsScroll !== undefined) nextComments.scrollTop = commentsScroll;
    for (const selection of messageSelections) {
      const input = this.container.querySelector<HTMLTextAreaElement>(
        `textarea[name="${CSS.escape(selection.name)}"]`,
      );
      if (input === selection.node || input?.value !== selection.value) continue;
      input.setSelectionRange(selection.start, selection.end, selection.direction);
      input.scrollTop = selection.scrollTop;
    }
    this.bindEvents();
    this.chatListEnter.apply(this.container.querySelector('.chat-panel__list'));
    if (profileAnchor)
      restoreProfileGalleryAnchor(this.container, profileAnchor, activatedProfileTab);

    const nextForm = this.container.querySelector('.channel-view__form, .group-view__content');
    if (
      nextForm &&
      formScroll !== undefined &&
      nextForm.closest('section')?.className === formClass
    ) {
      nextForm.scrollTop = formScroll;
    }

    const nextFilters = this.container.querySelector('.chat-panel__filters');
    if (nextFilters && nextFilters !== filters && filterScroll !== undefined) {
      nextFilters.scrollLeft = filterScroll;
      if (focusedFilter) {
        nextFilters
          .querySelector<HTMLButtonElement>(`[data-chat-filter="${focusedFilter}"]`)
          ?.focus({ preventScroll: true });
      }
    }

    if (inputSelector) {
      const nextInput = this.container.querySelector<HTMLInputElement | HTMLTextAreaElement>(
        inputSelector,
      );
      if (nextInput && document.activeElement !== nextInput)
        nextInput.focus({ preventScroll: true });

      if (
        nextInput &&
        nextInput !== focusedInput &&
        selectionStart != null &&
        selectionEnd != null
      ) {
        nextInput.setSelectionRange(selectionStart, selectionEnd, selectionDirection ?? undefined);
        nextInput.scrollTop = inputScrollTop ?? 0;
      }
    } else if (searchButton) {
      this.container
        .querySelector<HTMLButtonElement>(`[data-search-step="${searchButton.dataset.searchStep}"]`)
        ?.focus({ preventScroll: true });
    }
    this.chatScroll.connect(this.container);
    this.messageScroll.connect(this.container);
    this.chatArea.bindHistory(
      this.container,
      (id) => {
        if (!this.openingMessage) this.model.markVisibleMessageRead(id);
      },
      () => this.model.loadLatestMessages(),
      this.openingSearchMessage ? undefined : (ids) => this.model.markChannelMessagesViewed(ids),
    );

    const history = this.container.querySelector<HTMLElement>('[data-message-history]');
    this.restoreChatPosition(history);
    if (history && historyKey === history.dataset.scrollKey) {
      if (this.messageSearch?.query.trim() && historyScroll !== undefined) {
        history.scrollTop = historyScroll;
      }
      if (focusedMessageId && (!activeElement || !history.contains(activeElement))) {
        history
          .querySelector<HTMLElement>(`[data-message-id="${CSS.escape(focusedMessageId)}"]`)
          ?.focus({ preventScroll: true });
      }
    }

    if (this.messageSearch) {
      const current = history?.querySelector<HTMLElement>('[aria-current="true"]');

      if (current) {
        this.messageSearch.currentId = current.dataset.messageId;
      }
    }
  }

  private async loadMessageSearch(): Promise<void> {
    const search = this.messageSearch;
    if (!search?.query.trim()) {
      return;
    }

    const version = ++this.messageSearchVersion;
    search.loading = true;
    search.error = false;
    this.update();
    const result = await this.model.searchMessages(
      search.chatId,
      search.query.trim(),
      search.before,
    );

    if (this.messageSearch !== search || version !== this.messageSearchVersion) {
      return;
    }

    search.loading = false;
    if (result instanceof ApiError) {
      search.error = true;
    } else {
      const page = result.data?.items ?? [];
      search.before = page.length === 50 ? page[page.length - 1]?.id : undefined;
      search.items = [...page.reverse(), ...search.items];
    }
    this.update();
  }

  private closeMessageSearch(): void {
    window.clearTimeout(this.messageSearchTimer);
    const scrollTop = this.messageSearch?.scrollTop ?? 0;
    this.messageSearch = null;
    this.update();
    const history = this.container?.querySelector<HTMLElement>('[data-message-history]');

    if (history) {
      history.scrollTop = scrollTop;
    }

    this.container?.querySelector<HTMLButtonElement>('[data-chat-search]')?.focus();
  }

  private moveSearchResult(step: number): void {
    if (!this.messageSearch || !this.container) {
      return;
    }

    const rows = Array.from(
      this.container.querySelectorAll<HTMLElement>('[data-message-history] [data-message-id]'),
    );

    if (!rows.length) {
      return;
    }

    const index = rows.findIndex((row) => row.dataset.messageId === this.messageSearch?.currentId);
    this.messageSearch.currentId =
      rows[(index + step + rows.length) % rows.length].dataset.messageId;
    this.update();
    this.container
      .querySelector('[data-message-id][aria-current="true"]')
      ?.scrollIntoView({ block: 'nearest' });
  }

  private async loadSidebarSearch(
    search: SidebarSearchModel,
    section: SearchSection,
  ): Promise<void> {
    const request = search.load(section);
    this.update();
    await request;
    if (this.sidebarSearch === search) {
      this.update();
    }
  }

  private async startDialog(userId: string): Promise<void> {
    if (this.actionPending) return;
    this.actionPending = true;
    const fromContactPicker = this.view === 'contact-picker';
    this.closePublicProfile();
    this.saveChatPosition();
    const result = await this.model.createDialog(userId);
    this.actionPending = false;
    if (!this.container) return;

    if (result instanceof ApiError) {
      if (fromContactPicker) this.contactsError = result.message;
      else eventBus.emit('snackbar:show', { text: result.message, type: 'error' });
    } else {
      this.view = 'chat';
      this.contactsError = '';
      this.dialogMenuOpen = false;
      this.deleteConfirmOpen = false;
      this.messageActions.reset();
    }

    this.update();
    if (result.success)
      this.container.querySelector<HTMLInputElement>('[data-message-input]')?.focus();
  }

  private readonly openChannelFromLocation = (): void => {
    this.closePublicProfile();
    const match = ROUTES.CHANNEL_PATTERN.exec(window.location.pathname);
    if (!match) return;

    const version = ++this.chatNavigationVersion;
    this.openingMessage = false;
    this.openingSearchMessage = false;
    this.view = 'chat';
    this.messageActions.reset();
    void this.model.selectChat(match[1], undefined, 'link').then((found) => {
      if (!found && version === this.chatNavigationVersion) {
        eventBus.emit('snackbar:show', {
          text: 'Не удалось открыть канал по ссылке',
          type: 'error',
        });
      }
    });
  };

  private saveChatPosition(): void {
    const history = this.container?.querySelector<HTMLElement>('[data-message-history]');
    const chatId = history?.dataset.scrollKey;
    if (
      !history ||
      !chatId ||
      !history.clientHeight ||
      this.messageSearch?.query.trim() ||
      this.returningPosition?.chatId === chatId
    )
      return;
    const bounds = history.getBoundingClientRect();
    const rows = [...history.querySelectorAll<HTMLElement>('[data-message-id]')];
    const index = rows.findIndex((row) => row.getBoundingClientRect().bottom > bounds.top);
    const row = rows[index];
    if (!row?.dataset.messageId) return;
    this.chatPositions.delete(chatId);
    this.chatPositions.set(chatId, {
      messageId: row.dataset.messageId,
      top: row.getBoundingClientRect().top - bounds.top,
      before: rows.find((item) => item.getBoundingClientRect().top > bounds.bottom)?.dataset
        .messageId,
      after: rows[index - 1]?.dataset.messageId,
      pinned:
        history.dataset.hasNewer !== 'true' &&
        history.scrollHeight - history.clientHeight - history.scrollTop < 32,
    });
    while (this.chatPositions.size > CHAT_HISTORY_LIMIT) {
      const oldest = this.chatPositions.keys().next().value;
      if (oldest === undefined) break;
      this.chatPositions.delete(oldest);
    }
  }

  private restoreChatPosition(history: HTMLElement | null): void {
    const pending = this.returningPosition;
    if (
      !history ||
      !pending ||
      history.dataset.scrollKey !== pending.chatId ||
      history.getAttribute('aria-busy') === 'true'
    )
      return;
    const { position } = pending;
    if (position.pinned) {
      if (history.dataset.hasNewer === 'true' || !history.querySelector('[data-message-id]'))
        return;
      history.scrollTop = history.scrollHeight;
    } else {
      const row = history.querySelector<HTMLElement>(
        `[data-message-id="${CSS.escape(position.messageId)}"]`,
      );
      if (!row) return;
      history.scrollTop +=
        row.getBoundingClientRect().top - history.getBoundingClientRect().top - position.top;
    }
    this.returningPosition = undefined;
  }

  private openChat(chatId: string, messageId?: string, channelResult = false): void {
    this.closePublicProfile();
    const active = this.model.activeChat.value;
    if (this.view === 'chat' && active?.id === chatId && active.isSubscribed !== false) {
      if (!messageId) return;
      const message = this.container?.querySelector<HTMLElement>(
        `[data-message-history] [data-message-id="${CSS.escape(messageId)}"]`,
      );
      if (message && !this.openingMessage) {
        message.focus({ preventScroll: true });
        this.scrollToReply(message);
        return;
      }
    }
    closeAttachmentViewer();
    this.saveChatPosition();
    if (ROUTES.CHANNEL_PATTERN.test(window.location.pathname)) router.replaceState(ROUTES.HOME);
    const version = ++this.chatNavigationVersion;
    const position = !messageId ? this.chatPositions.get(chatId) : undefined;
    const pending = position ? { chatId, position } : undefined;
    this.returningPosition = pending;
    const targetId = messageId ?? (position && !position.pinned ? position.messageId : undefined);
    this.openingMessage = Boolean(targetId);
    this.openingSearchMessage = Boolean(messageId);
    window.clearTimeout(this.messageSearchTimer);
    this.messageSearch = null;
    this.view = 'chat';
    this.deleteConfirmOpen = false;
    this.groupAction = null;
    this.groupMemberQuery = '';
    this.openMemberMenuId = null;
    this.removeMemberId = null;
    this.createMenuOpen = false;
    this.dialogMenuOpen = false;
    this.messagePickerOpen = false;
    this.messagePickerOwner = null;
    this.messageActions.reset();

    void this.model
      .selectChat(
        chatId,
        targetId,
        channelResult ? 'search' : undefined,
        position && !position.pinned
          ? position.after
            ? { after: position.after }
            : { before: position.before }
          : undefined,
        Boolean(position),
      )
      .then(async (found) => {
        if (!this.container || version !== this.chatNavigationVersion) return;
        if (
          found &&
          this.returningPosition?.position.pinned &&
          this.model.messagePagination.state.value.previous
        ) {
          await this.model.loadLatestMessages();
          if (!this.container || version !== this.chatNavigationVersion) return;
        }
        this.openingMessage = false;
        if (this.openingSearchMessage) {
          this.openingSearchMessage = false;
          this.update();
        }
        const history = this.container.querySelector<HTMLElement>('[data-message-history]');
        this.restoreChatPosition(history);
        if (this.returningPosition === pending) this.returningPosition = undefined;
        if (!messageId) {
          if (!found && channelResult) {
            eventBus.emit('snackbar:show', { text: 'Не удалось открыть канал', type: 'error' });
          }
          return;
        }
        const message = history?.querySelector<HTMLElement>(
          `[data-message-id="${CSS.escape(messageId)}"]`,
        );
        if (found && message) {
          message.focus({ preventScroll: true });
          this.scrollToReply(message, true);
        } else if (this.view === 'chat') {
          eventBus.emit('snackbar:show', { text: 'Не удалось открыть сообщение', type: 'error' });
        }
      });
  }

  private async jumpToMessage(messageId: string): Promise<void> {
    const chatId = this.model.activeChat.value?.id;
    if (!chatId || !this.container) return;

    const visibleMessage = this.container.querySelector<HTMLElement>(
      `[data-message-id="${CSS.escape(messageId)}"]`,
    );
    if (visibleMessage) {
      this.scrollToReply(visibleMessage);
      return;
    }

    this.messageSearch = null;
    this.openingMessage = true;
    const found = await this.model.selectChat(chatId, messageId);
    this.openingMessage = false;
    if (!this.container || this.model.activeChat.value?.id !== chatId) return;

    const message = this.container.querySelector<HTMLElement>(
      `[data-message-id="${CSS.escape(messageId)}"]`,
    );
    if (found && message) {
      this.scrollToReply(message);
      return;
    }

    eventBus.emit('snackbar:show', { text: 'Не удалось открыть сообщение', type: 'error' });
  }

  private scrollToReply(message: HTMLElement, instant = false): void {
    const history = message.closest<HTMLElement>('[data-message-history]');
    if (!history) return;
    const rect = message.getBoundingClientRect();
    const viewport = history.getBoundingClientRect();
    const top =
      history.scrollTop + rect.top - viewport.top - (history.clientHeight - rect.height) / 2;
    const destination = Math.max(0, Math.min(top, history.scrollHeight - history.clientHeight));
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    history.scrollTo({
      top: destination,
      behavior: instant || reduceMotion ? 'instant' : 'smooth',
    });
    this.highlightMessage(message);
  }

  private highlightMessage(message: HTMLElement): void {
    window.clearTimeout(this.replyHighlightTimer);
    this.highlightedMessage?.classList.remove('chat-area__message-row_reply-target');
    message.classList.remove('chat-area__message-row_reply-target');
    void message.offsetWidth;
    message.classList.add('chat-area__message-row_reply-target');
    this.highlightedMessage = message;
    this.replyHighlightTimer = window.setTimeout(() => {
      message.classList.remove('chat-area__message-row_reply-target');
      if (this.highlightedMessage === message) this.highlightedMessage = null;
    }, 1500);
  }

  bindEvents(): void {
    this.layout.bindEvents();
    if (this.publicProfile && this.container) bindCopyValue(this.container);
    if (this.avatarCrop) {
      bindAvatarCrop(this.container, this.avatarCrop, {
        onConfirm: (file) => this.applyAvatarCropResult(file),
        onCancel: () => this.closeAvatarCrop(),
        onCropError: () => {
          eventBus.emit('snackbar:show', {
            text: 'Не удалось обработать изображение. Попробуйте другой файл.',
            type: 'error',
          });
        },
      });
    }
  }

  private isProtectedCommentBackdrop(target: EventTarget | null): boolean {
    return (
      target instanceof Element &&
      target.matches('[data-channel-comments-backdrop]') &&
      (this.channelCommentDraft.length > 0 ||
        this.channelCommentSending ||
        this.messageActions.hasUnsavedChanges())
    );
  }

  private readonly handleContainerPointerDown = (event: PointerEvent): void => {
    if (this.isProtectedCommentBackdrop(event.target)) {
      event.preventDefault();
      return;
    }
    if (event.button !== 0 || event.pointerType === 'touch') return;
    const target = event.target;
    if (
      target instanceof Element &&
      target.closest('[data-message-picker] button, [data-message-emoji]')
    ) {
      event.preventDefault();
    }
  };

  private readonly handleContainerClick = (event: MouseEvent): void => {
    const target = event.target as HTMLElement | null;
    if (!target || this.isProtectedCommentBackdrop(target)) {
      return;
    }

    const pickerTab = target.closest<HTMLElement>('[data-picker-tab]')?.dataset.pickerTab as
      MessagePickerTab | undefined;
    if (pickerTab === 'emoji' || pickerTab === 'stickers' || pickerTab === 'kaomoji') {
      this.messagePickerTab = pickerTab;
      this.update();
      return;
    }

    const text = target.closest<HTMLElement>('[data-picker-text]')?.dataset.pickerText;
    if (text) {
      const owner = this.messagePickerOwner;
      if (owner === 'edit') {
        this.messageActions.insertTextAtSelection(text);
        return;
      }
      if (owner !== 'comments' && owner !== 'composer') return;
      const inputSelector =
        owner === 'comments' ? '[data-channel-comment-input]' : '[data-message-input]';
      const input = this.container?.querySelector<HTMLTextAreaElement>(inputSelector);
      if (input) insertTextAtSelection(input, text);
      return;
    }

    const stickerId = target.closest<HTMLElement>('[data-picker-sticker]')?.dataset.pickerSticker;
    if (stickerId) {
      const owner = this.messagePickerOwner;
      this.messagePickerOpen = false;
      this.messagePickerOwner = null;
      if (owner === 'comments') {
        this.sendChannelCommentSticker(stickerId);
        return;
      }
      if (owner !== 'composer') return;
      void this.model
        .sendSticker(stickerId, this.messageActions.getReplyTargetId() ?? undefined)
        .then((message) => {
          if (!message) return;
          this.messageActions.clearReplyTarget();
          this.update();
        });
      return;
    }

    if (target.closest('[data-message-emoji]')) {
      const owner = target.closest('[data-channel-comment-form]')
        ? 'comments'
        : target.closest('[data-message-edit-form]')
          ? 'edit'
          : 'composer';
      if (this.messagePickerOpen && this.messagePickerOwner === owner) {
        this.messagePickerOpen = false;
        this.messagePickerOwner = null;
      } else {
        this.messagePickerOpen = true;
        this.messagePickerOwner = owner;
      }
      this.update();
      return;
    }

    if (
      this.searchQuery &&
      event.button === 0 &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.shiftKey &&
      !event.altKey &&
      target.closest('[data-chats-nav]')
    ) {
      window.clearTimeout(this.searchTimer);
      this.searchQuery = '';
      this.sidebarSearch = null;
      this.update();
      return;
    }

    const voiceAction =
      target.closest<HTMLButtonElement>('[data-voice-action]')?.dataset.voiceAction;
    if (voiceAction) {
      const chat = this.model.activeChat.value;
      if (voiceAction === 'cancel') {
        this.voiceRecorder.close();
        this.update();
      } else if (voiceAction === 'stop') this.voiceRecorder.stop();
      else if (
        voiceAction === 'start' &&
        chat?.id &&
        !this.messageDraft.trim() &&
        !this.model.sending.value &&
        !this.messageDrafts.pending(chat.id) &&
        (chat.type !== 'channel' || this.model.role.value === 'creator')
      ) {
        this.attachmentComposer.close();
        this.messagePickerOpen = false;
        this.messagePickerOwner = null;
        const reply =
          chat.type === 'channel'
            ? undefined
            : (this.messageActions.getReplyTargetId() ?? undefined);
        void this.voiceRecorder.start(chat.id, reply);
      } else if (voiceAction === 'send' && chat?.id === this.voiceRecorder.chat && chat?.id) {
        const chatId = chat.id;
        const reply = this.messageActions.getReplyTargetId();
        pauseVoiceDraft();
        void this.voiceRecorder.send(
          chat.type === 'channel' ? undefined : (reply ?? undefined),
          (message, sentReply) => {
            if (
              this.model.activeChat.value?.id === chatId &&
              (this.messageActions.getReplyTargetId() ?? undefined) === sentReply
            )
              this.messageActions.clearReplyTarget();
            this.model.acceptMessage(message);
            this.update();
            if (this.model.activeChat.value?.id === chatId && this.container)
              this.chatArea.scrollToLatest(this.container, chatId);
          },
        );
      }
      return;
    }

    if (handleAttachmentAction(event, target)) return;
    const gallery = this.gallery;
    const groupTab = target.closest<HTMLElement>('[data-group-info-tab]')?.dataset.groupInfoTab;
    if (
      groupTab === 'members' ||
      groupTab === 'media' ||
      groupTab === 'file' ||
      groupTab === 'voice'
    ) {
      const chatId = this.model.activeChat.value?.id;
      if (
        !chatId ||
        this.view !== 'group-info' ||
        !this.canReadGallery(chatId, 'group') ||
        groupTab === this.groupInfoTab
      )
        return;
      this.groupInfoTab = groupTab;
      this.openMemberMenuId = null;
      if (groupTab === 'members') {
        if (gallery?.surface === 'group') this.pauseGalleryPane(gallery);
        this.update();
      } else if (gallery?.surface === 'group' && gallery.kind === groupTab && gallery.request) {
        this.update();
      } else {
        void this.loadAttachmentGallery(chatId, groupTab, 'refresh', false, 'group');
      }
      this.container
        ?.querySelector<HTMLButtonElement>(`[data-group-info-tab="${groupTab}"]`)
        ?.focus({ preventScroll: true });
      return;
    }
    const galleryKind = target.closest<HTMLElement>('[data-gallery-kind]')?.dataset.galleryKind;
    if (
      gallery?.surface === 'profile' &&
      (galleryKind === 'media' || galleryKind === 'file' || galleryKind === 'voice')
    ) {
      if (gallery.kind !== galleryKind) {
        void this.loadAttachmentGallery(
          gallery.chat,
          galleryKind,
          'refresh',
          false,
          'profile',
          galleryKind,
        );
      }
      return;
    }
    const voiceJump = target.closest<HTMLElement>('[data-voice-gallery-jump]');
    const voiceMessageId = voiceJump?.dataset.voiceGalleryJump;
    if (
      voiceMessageId &&
      gallery?.kind === 'voice' &&
      this.canReadGallery(gallery.chat, gallery.surface) &&
      voiceJump.closest(`#${gallery.surface}-attachment-voice`)
    ) {
      if (gallery.surface === 'profile') this.closePublicProfile();
      else {
        this.resetGallery();
        this.groupInfoTab = 'members';
        this.view = 'chat';
        this.update();
      }
      void this.jumpToMessage(voiceMessageId);
      return;
    }
    const galleryButton = target.closest('[data-gallery-more], [data-gallery-retry]');
    if (gallery && galleryButton?.closest(`#${gallery.surface}-attachment-${gallery.kind}`)) {
      const request = galleryButton.matches('[data-gallery-more]') ? 'append' : gallery.retry;
      void this.loadAttachmentGallery(gallery.chat, gallery.kind, request, false, gallery.surface);
      return;
    }
    const attach = target.closest<HTMLButtonElement>('[data-message-attach]');
    const chat = this.model.activeChat.value;
    if (attach && chat?.id) {
      const chatId = chat.id;
      const draft = this.messageDraft;
      const reply =
        chat.type === 'channel' ? undefined : (this.messageActions.getReplyTargetId() ?? undefined);
      this.attachmentComposer.open(attach, chatId, draft, reply, (message) => {
        if (this.messageDrafts.get(chatId) === draft) this.messageDrafts.set(chatId, '');
        if (this.model.activeChat.value?.id === chatId) this.messageActions.clearReplyTarget();
        this.model.acceptMessage(message);
        this.update();
        if (this.model.activeChat.value?.id === chatId && this.container)
          this.chatArea.scrollToLatest(this.container, chatId);
      });
      return;
    }

    if (this.messageActions.handleClick(target)) return;

    if (target.closest('[data-channel-comments-close]')) {
      this.closeChannelComments();
      return;
    }
    const commentsBackdrop = target.closest<HTMLElement>('[data-channel-comments-backdrop]');
    if (commentsBackdrop && target === commentsBackdrop) {
      this.closeChannelComments();
      return;
    }
    const commentPostId = target.closest<HTMLElement>('[data-channel-comment-open]')?.dataset
      .channelCommentOpen;
    if (commentPostId) {
      this.openChannelComments(commentPostId);
      return;
    }
    if (target.closest('[data-channel-comments-older]')) {
      const before = this.channelComments[0]?.id;
      if (before && !this.channelCommentsLoading) void this.loadChannelPostComments(before);
      return;
    }
    const commentReplyId =
      target.closest<HTMLElement>('[data-comment-reply]')?.dataset.commentReply;
    if (commentReplyId) {
      this.messageActions.closeMenu();
      this.setChannelCommentReply(commentReplyId);
      return;
    }
    if (target.closest('[data-cancel-comment-reply]')) {
      this.channelCommentReply = null;
      this.update();
      this.container?.querySelector<HTMLTextAreaElement>('[data-channel-comment-input]')?.focus();
      return;
    }
    const commentJumpId = target.closest<HTMLElement>('[data-channel-comment-jump]')?.dataset
      .channelCommentJump;
    if (commentJumpId && this.channelCommentsPostId) {
      const row = this.container?.querySelector<HTMLElement>(
        `[data-channel-comment-id="${CSS.escape(commentJumpId)}"]`,
      );
      row?.scrollIntoView({ block: 'nearest' });
      row?.focus({ preventScroll: true });
      return;
    }
    if (target.closest('[data-public-profile-close]')) {
      this.closePublicProfile();
      return;
    }

    const profileBackdrop = target.closest<HTMLElement>('[data-public-profile-backdrop]');
    if (profileBackdrop && target === profileBackdrop) {
      this.closePublicProfile();
      return;
    }

    const profileButton = target.closest<HTMLElement>('[data-open-user-profile]');
    const profileUserId = profileButton?.dataset.openUserProfile;
    if (profileUserId) {
      const commentId = profileButton.closest<HTMLElement>('[data-channel-comment-id]')?.dataset
        .channelCommentId;
      void this.openPublicProfile(profileUserId, undefined, commentId);
      return;
    }

    const replyMessageId = target.closest<HTMLElement>('[data-message-jump]')?.dataset.messageJump;
    if (replyMessageId) {
      void this.jumpToMessage(replyMessageId);
      return;
    }

    if (target.closest('[data-public-profile-remove-contact]')) {
      void this.removePublicContact();
      return;
    }
    if (target.closest('[data-public-profile-add-contact]')) {
      void this.addPublicProfileToContacts();
      return;
    }

    const more = target.closest<HTMLElement>('[data-search-more]')?.dataset.searchMore as
      SearchSection | undefined;
    if (more && this.sidebarSearch && !this.sidebarSearch.results[more].loading) {
      void this.loadSidebarSearch(this.sidebarSearch, more);
      return;
    }

    const writeUserId = target.closest<HTMLElement>('[data-search-write]')?.dataset.searchWrite;
    if (writeUserId) {
      void this.startDialog(writeUserId);
      return;
    }

    const addUserId = target.closest<HTMLElement>('[data-search-add-contact]')?.dataset
      .searchAddContact;
    if (addUserId) {
      const profile = this.sidebarSearch?.results.users.items.find(
        (item) => item.id === addUserId,
      )?.profile;
      if (profile) void this.addPublicProfileToContacts(profile);
      return;
    }

    const result = target.closest<HTMLElement>('[data-search-result]')?.dataset;
    const resultId = result?.searchResult;
    if (resultId) {
      switch (result.searchSection) {
        case 'contacts': {
          const contact = this.sidebarSearch?.contacts.get(resultId);
          void this.openPublicProfile(resultId, contact);
          break;
        }
        case 'chats':
          this.openChat(resultId, undefined, result.searchChannel === 'true');
          break;
        case 'messages':
          if (result.searchChat) {
            this.openChat(result.searchChat, resultId);
          }
          break;
      }
      return;
    }

    if (target.closest('[data-chat-search]') && this.model.activeChat.value) {
      this.messageSearch = {
        chatId: this.model.activeChat.value.id,
        query: '',
        items: [],
        loading: false,
        error: false,
        scrollTop: this.container?.querySelector('[data-message-history]')?.scrollTop ?? 0,
      };
      this.dialogMenuOpen = false;
      this.update();
      this.container?.querySelector<HTMLInputElement>('[name="message-search"]')?.focus();
      return;
    }
    if (target.closest('[data-close-search]')) {
      this.closeMessageSearch();
      return;
    }
    const step = target.closest<HTMLElement>('[data-search-step]')?.dataset.searchStep;
    if (step) {
      this.moveSearchResult(Number(step));
      return;
    }

    const chatItem = target.closest<HTMLElement>('[data-chat-id]');
    if (chatItem?.dataset.chatId) {
      this.openChat(chatItem.dataset.chatId);
      return;
    }

    if (target.closest('[data-retry-connection]')) {
      eventBus.emit('chats:load');
      return;
    }

    const selectedFilter = target.closest<HTMLElement>('[data-chat-filter]')?.dataset.chatFilter;
    if (
      selectedFilter &&
      (['all', 'unread', 'dialog', 'group', 'channel'] as string[]).includes(selectedFilter)
    ) {
      this.chatFilter = selectedFilter as ChatFilter;
      this.chatListEnter.play();
      this.model.setChatFilter(this.chatFilter);
      return;
    }

    if (target.closest('[data-messages-retry]')) {
      void this.model.loadMessages();
      return;
    }

    if (target.closest('[data-message-search-more], [data-message-search-retry]')) {
      void this.loadMessageSearch();
      return;
    }

    if (target.closest('[data-group-retry]')) {
      void this.model.loadMembers();
      return;
    }

    if (target.closest('#new-chat-button, [data-new-chat-toggle]')) {
      this.setCreateMenuOpen(!this.createMenuOpen);
      return;
    }

    if (target.closest('[data-create-dialog]')) {
      this.createMenuOpen = false;
      this.view = 'contact-picker';
      void this.loadContacts();
      this.update();
      return;
    }

    if (target.closest('[data-contacts-retry]')) {
      void this.loadContacts();
      if (this.view === 'group-add-members' && this.model.membersError.value) {
        void this.model.loadMembers();
      }
      return;
    }
    const contactId = target.closest<HTMLElement>('[data-contact-id]')?.dataset.contactId;
    if (contactId) {
      void this.startDialog(contactId);
      return;
    }
    if (target.closest('[data-group-add-submit]')) {
      if (this.actionPending) return;
      const ids = [...this.selectedAdditionalMemberIds];
      if (!ids.length) return;
      const chat = this.model.activeChat.value;
      this.actionPending = true;
      this.update();
      void this.model.addMembers(ids).then(({ errors, addedIds }) => {
        this.actionPending = false;
        if (this.model.activeChat.value?.id !== chat?.id || this.view !== 'group-add-members')
          return;
        for (const id of addedIds) this.selectedAdditionalMemberIds.delete(id);
        if (errors.length) {
          this.createForm.membersError = errors.join('; ');
        } else {
          this.createForm.membersError = '';
          this.view = this.memberPickerReturnView;
        }
        this.update();
        if (chat?.type === 'channel' && chat.id) void this.loadChannelSubscribers(chat.id);
      });
      return;
    }

    if (target.closest('[data-contact-back]')) {
      this.view = 'chat';
      this.update();
      return;
    }

    if (target.closest('[data-create-channel]')) {
      this.createMenuOpen = false;
      if (this.channelAvatarObjectUrl) {
        URL.revokeObjectURL(this.channelAvatarObjectUrl);
      }
      this.channelAvatarObjectUrl = null;
      this.channelAvatarFile = null;
      this.channelForm = { isPublic: false, publishPolicy: 'creator', commentsEnabled: true };
      this.view = 'channel-create';
      this.update();
      return;
    }

    if (target.closest('[data-create-group]')) {
      this.createMenuOpen = false;
      if (this.createAvatarObjectUrl) {
        URL.revokeObjectURL(this.createAvatarObjectUrl);
      }
      this.createAvatarObjectUrl = null;
      this.createAvatarFile = null;
      this.createForm = {};
      this.selectedMemberIds.clear();
      this.view = 'group-members';
      void this.loadContacts();
      this.update();
      return;
    }

    if (target.closest('[data-group-member]')) {
      if (this.view === 'group-add-members' && this.actionPending) return;
      const row = target.closest<HTMLElement>('[data-group-member]');
      const id = row?.dataset.groupMember;
      if (!row || !id) {
        return;
      }

      const adding = this.view === 'group-add-members';
      const selection = adding ? this.selectedAdditionalMemberIds : this.selectedMemberIds;
      const total = adding ? this.model.members.value.length : 1;
      const selectionError = this.container?.querySelector<HTMLElement>(
        '.group-create-panel__selection-error',
      );

      if (!selection.has(id) && total + selection.size >= 100) {
        this.createForm.membersError =
          this.model.activeChat.value?.type === 'channel'
            ? 'В канале может быть не больше 100 участников.'
            : 'В группе может быть не больше 100 участников.';
        if (selectionError) {
          selectionError.textContent = this.createForm.membersError;
        }
        return;
      }
      this.createForm.membersError = '';
      if (selectionError) {
        selectionError.textContent = '';
      }

      if (selection.has(id)) {
        selection.delete(id);
      } else {
        selection.add(id);
      }

      // Обновляем только строку и счётчики, чтобы не сбрасывать скролл списка.
      updateMemberRowState(row, selection.has(id));
      const countText = groupSelectionCountText(selection, adding);
      const counters = this.container?.querySelectorAll<HTMLElement>('[data-group-selected-count]');
      for (const counter of counters ?? []) {
        counter.textContent = countText;
      }
      return;
    }

    if (target.closest('[data-group-next]')) {
      this.view = 'group-details';
      this.update();
      return;
    }

    if (target.closest('[data-group-back]')) {
      if (this.view === 'group-info' && this.gallery?.surface === 'group') this.resetGallery();
      switch (this.view) {
        case 'group-details':
          this.view = 'group-members';
          break;
        case 'group-add-members':
          if (this.actionPending) return;
          this.view = this.memberPickerReturnView;
          break;
        case 'group-edit':
          this.view = 'group-info';
          break;
        default:
          this.view = 'chat';
      }
      this.update();
      return;
    }

    if (target.closest('[data-open-group-info]')) {
      if (this.model.activeChat.value?.type !== 'group') return;
      this.groupMemberQuery = '';
      this.groupInfoTab = 'members';
      if (this.gallery?.surface === 'group') this.resetGallery();
      this.view = 'group-info';
      this.dialogMenuOpen = false;
      this.update();
      return;
    }

    if (target.closest('[data-open-group-edit]')) {
      const activeChat = this.model.activeChat.value;
      if (this.editAvatarObjectUrl) {
        URL.revokeObjectURL(this.editAvatarObjectUrl);
      }
      this.editAvatarObjectUrl = null;
      this.editAvatarFile = null;
      this.editForm = {
        name: activeChat?.name ?? '',
        description: activeChat?.description ?? '',
      };
      this.view = 'group-edit';
      this.dialogMenuOpen = false;
      this.update();
      return;
    }

    if (target.closest('[data-group-cancel]')) {
      this.view = 'group-info';
      this.update();
      return;
    }

    if (target.closest('[data-group-add], [data-channel-add]')) {
      if (this.view === 'group-add-members') return;
      this.memberPickerReturnView =
        this.view === 'group-edit'
          ? 'group-edit'
          : this.model.activeChat.value?.type === 'channel'
            ? 'channel-info'
            : 'group-info';
      this.selectedAdditionalMemberIds.clear();
      this.createForm.membersError = '';
      this.view = 'group-add-members';
      if (!this.model.members.value.length && !this.model.membersLoading.value) {
        void this.model.loadMembers();
      }
      void this.loadContacts();
      this.update();
      return;
    }

    const memberMenuId = target.closest<HTMLElement>('[data-member-menu-toggle]')?.dataset
      .memberMenuToggle;
    if (memberMenuId) {
      this.openMemberMenuId = this.openMemberMenuId === memberMenuId ? null : memberMenuId;
      this.update();
      return;
    }

    const roleTarget = target.closest<HTMLElement>('[data-member-set-role]');
    const roleTargetId = roleTarget?.dataset.memberSetRole;
    const nextRole = roleTarget?.dataset.memberRole;
    if (roleTargetId && nextRole === 'creator') {
      if (
        this.actionPending ||
        this.model.activeChat.value?.type !== 'group' ||
        this.model.role.value !== 'creator' ||
        roleTargetId === user.getId()
      ) {
        return;
      }
      this.openMemberMenuId = null;
      this.groupAction = { leave: false, transfer: true, userId: roleTargetId };
      this.update();
      return;
    }
    if (roleTargetId && (nextRole === 'admin' || nextRole === 'member')) {
      if (this.actionPending) return;
      this.actionPending = true;
      this.openMemberMenuId = null;
      void this.model.updateMemberRole(roleTargetId, nextRole).then((result) => {
        this.actionPending = false;
        if (result instanceof ApiError) this.editForm.submitError = result.message;
        else this.editForm.submitError = '';
        this.update();
      });
      return;
    }

    const removeId = target.closest<HTMLElement>('[data-member-remove]')?.dataset.memberRemove;
    if (removeId) {
      this.removeMemberId = removeId;
      this.openMemberMenuId = null;
      this.update();
      return;
    }

    if (target.closest('[data-member-remove-cancel]')) {
      this.removeMemberId = null;
      this.update();
      return;
    }

    const confirmedMemberId = target.closest<HTMLElement>('[data-member-remove-confirm]')?.dataset
      .memberRemoveConfirm;

    if (confirmedMemberId) {
      if (this.actionPending) {
        return;
      }
      this.actionPending = true;

      const chat = this.model.activeChat.value;
      void this.model.removeMember(confirmedMemberId).then((result) => {
        this.actionPending = false;
        if (this.model.activeChat.value?.id !== chat?.id) return;
        if (result instanceof ApiError) {
          eventBus.emit('snackbar:show', { text: result.message, type: 'error' });
        } else if (result?.success) {
          this.removeMemberId = null;
          this.editForm.submitError = '';
          if (chat?.type === 'channel' && chat.id) {
            this.channelSubscribers = this.channelSubscribers.filter(
              (subscriber) => subscriber.user_id !== confirmedMemberId,
            );
            void this.loadChannelSubscribers(chat.id);
          }
        }
        this.update();
      });
      return;
    }

    if (target.closest('[data-group-leave]')) {
      const role = this.model.role.value;
      if (!role || this.actionPending || this.model.activeChat.value?.type !== 'group') return;
      if (
        role === 'creator' &&
        !this.model.members.value.length &&
        !this.model.membersLoading.value
      ) {
        void this.model.loadMembers();
      }
      this.view = 'group-info';
      this.dialogMenuOpen = false;
      this.openMemberMenuId = null;
      this.groupAction = { leave: true, transfer: role === 'creator', userId: '' };
      this.update();
      return;
    }

    if (target.closest('[data-group-action-cancel]')) {
      if (this.actionPending) return;
      this.groupAction = null;
      this.update();
      return;
    }

    if (target.closest('[data-group-action-confirm]')) {
      const action = this.groupAction;
      if (!action || this.actionPending) return;
      const successorMissing = action.transfer && !action.userId;
      if (successorMissing) return;
      this.actionPending = true;
      this.update();

      const leavingGroupId = action.leave ? this.model.activeChat.value?.id : undefined;
      const request = action.transfer
        ? this.model.changeGroupCreator(action.userId, action.leave)
        : this.model.leaveGroup();
      void request.then((result) => {
        this.actionPending = false;
        if (result?.success && leavingGroupId) {
          forgetChatAttachmentCache(leavingGroupId, true);
          this.invalidateGallery(leavingGroupId, true, false);
        }
        if (this.groupAction !== action) return;
        if (result?.success) {
          this.groupAction = null;
          this.view = action.leave ? 'chat' : 'group-info';
        } else {
          eventBus.emit('snackbar:show', {
            text: result instanceof ApiError ? result.message : 'Не удалось изменить состав группы',
            type: 'error',
          });
        }
        this.update();
      });
      return;
    }

    if (target.closest('[data-confirm-delete]')) {
      if (this.actionPending || !this.deleteConfirmOpen) return;
      this.actionPending = true;

      const deletingChannel = this.model.activeChat.value?.type === 'channel';
      const deletingGroupId =
        this.model.activeChat.value?.type === 'group' ? this.model.activeChat.value.id : undefined;
      void (
        deletingChannel
          ? ChannelsApi.deleteChannel(this.model.activeChat.value?.id ?? '')
          : this.model.deleteChat()
      ).then((result) => {
        this.actionPending = false;
        if (result instanceof ApiError) {
          this.deleteError = result.message;
        } else {
          if (deletingGroupId) {
            forgetChatAttachmentCache(deletingGroupId, true);
            this.invalidateGallery(deletingGroupId, true, false);
          }
          this.deleteConfirmOpen = false;
          this.view = 'chat';
          if (deletingChannel) {
            this.model.chats.value = this.model.chats.value.filter(
              (chat) => chat.id !== this.model.activeChat.value?.id,
            );
            this.model.activeChat.value = null;
          }
        }
        this.update();
      });
      return;
    }

    if (target.closest('[data-chat-back]')) {
      this.closeChat();
      return;
    }

    if (target.closest('[data-dialog-menu-toggle]')) {
      this.dialogMenuOpen = !this.dialogMenuOpen;
      this.update();
      return;
    }

    if (target.closest('[data-channel-info]')) {
      const chat = this.model.activeChat.value;
      this.dialogMenuOpen = false;
      this.channelSubscriberQuery = '';
      this.openMemberMenuId = null;
      this.removeMemberId = null;
      this.channelSubscribers = [];
      this.view = 'channel-info';
      this.update();
      if (chat && this.model.role.value === 'creator') {
        if (chat.id) void this.loadChannelSubscribers(chat.id);
      }
      return;
    }

    if (target.closest('[data-channel-edit]')) {
      const chat = this.model.activeChat.value;
      if (chat?.type !== 'channel') return;
      this.channelSubscriberQuery = '';
      this.channelForm = {
        name: chat.name,
        description: chat.description ?? '',
        isPublic: chat.isPublic ?? false,
        publishPolicy: chat.publishPolicy ?? 'creator',
        commentsEnabled: chat.commentsEnabled ?? true,
        avatarUrl: chat.icon_url ?? undefined,
      };
      this.view = 'channel-edit';
      this.update();
      if (chat.id) void this.loadChannelSubscribers(chat.id);
      return;
    }

    if (target.closest('[data-channel-back]') || target.closest('[data-channel-cancel]')) {
      const chat = this.model.activeChat.value;
      this.view = this.view === 'channel-edit' && chat ? 'channel-info' : 'chat';
      this.channelSubscriberQuery = '';
      if (this.channelAvatarObjectUrl) {
        URL.revokeObjectURL(this.channelAvatarObjectUrl);
      }
      this.channelAvatarObjectUrl = null;
      this.channelAvatarFile = null;
      this.update();
      return;
    }

    if (target.closest('[data-channel-copy-link]')) {
      const link = target.closest<HTMLElement>('[data-copy-link]')?.dataset.copyLink ?? '';
      void navigator.clipboard.writeText(link).then(
        () => eventBus.emit('snackbar:show', { text: 'Ссылка скопирована', type: 'success' }),
        () =>
          eventBus.emit('snackbar:show', { text: 'Не удалось скопировать ссылку', type: 'error' }),
      );
      return;
    }

    const settingButton = target.closest<HTMLElement>('[data-channel-setting]');
    if (settingButton) {
      const setting = settingButton.dataset.channelSetting;
      if (setting === 'type') this.channelForm.isPublic = !this.channelForm.isPublic;
      if (setting === 'publish') {
        this.channelForm.publishPolicy =
          this.channelForm.publishPolicy === 'creator' ? 'subscribers' : 'creator';
      }
      if (setting === 'comments')
        this.channelForm.commentsEnabled = !this.channelForm.commentsEnabled;
      this.update();
      return;
    }

    if (target.closest('[data-chat-mute-toggle]')) {
      const chat = this.model.activeChat.value;
      if (!chat?.id || chat.isMuted === undefined || this.actionPending) return;

      this.actionPending = true;
      this.dialogMenuOpen = false;
      this.update();
      this.container
        ?.querySelector<HTMLButtonElement>('[data-dialog-menu-toggle]')
        ?.focus({ preventScroll: true });

      const request =
        chat.type === 'channel'
          ? ChannelsApi.setMuted(chat.id, !chat.isMuted)
          : ChatsApi.setMuted(chat.id, !chat.isMuted);
      void request.then((result) => {
        this.actionPending = false;
        if (result instanceof ApiError) {
          eventBus.emit('snackbar:show', { text: result.message, type: 'error' });
          return;
        }
        this.model.applyChatMute(result.data.chat_id, result.data.is_muted);
      });
      return;
    }

    if (target.closest('[data-channel-subscribe]')) {
      const chat = this.model.activeChat.value;
      if (chat?.type !== 'channel') return;
      void ChannelsApi.subscribe(chat.id ?? '').then((detail) => {
        if (detail instanceof ApiError) {
          eventBus.emit('snackbar:show', { text: detail.message, type: 'error' });
          return;
        }
        eventBus.emit('snackbar:show', { text: 'Вы подписались на канал', type: 'success' });
        if (this.model.activeChat.value?.id === chat.id) {
          this.mergeChannelDetail(detail.data);
          void this.model.loadMessages();
        }
        void this.model.loadChats();
      });
      return;
    }

    if (target.closest('[data-channel-leave]')) {
      const chat = this.model.activeChat.value;
      if (chat?.type !== 'channel') return;
      void this.model.leaveGroup().then((result) => {
        if (!result) return;
        if (result instanceof ApiError) {
          eventBus.emit('snackbar:show', { text: result.message, type: 'error' });
          return;
        }
        eventBus.emit('snackbar:show', { text: 'Вы покинули канал', type: 'success' });
        void this.model.loadChats();
      });
      return;
    }

    if (target.closest('[data-dialog-delete]')) {
      const chat = this.model.activeChat.value;
      if (!chat || (chat.type === 'group' && this.model.role.value !== 'creator')) return;
      if (chat.type === 'channel' && this.model.role.value !== 'creator') return;
      this.dialogMenuOpen = false;
      this.deleteError = '';
      this.deleteConfirmOpen = true;
      this.update();
      this.container?.querySelector<HTMLButtonElement>('[data-cancel-delete]')?.focus();
      return;
    }

    if (target.closest('[data-cancel-delete]')) {
      this.closeDeleteConfirm();
      return;
    }

    if (this.createMenuOpen || this.dialogMenuOpen || this.openMemberMenuId) {
      this.createMenuOpen = false;
      this.dialogMenuOpen = false;
      this.openMemberMenuId = null;
      this.update();
    }
  };

  private updateSearchMessage(message: ChatMessage): void {
    if (this.messageSearch?.chatId !== message.chat_id) return;
    this.messageSearch.items = this.messageSearch.items.map((item) =>
      item.id === message.id
        ? { ...message, reply_to: message.reply_to ?? item.reply_to }
        : updateReplyPreview(item, message),
    );
  }

  private readonly handleContainerContextMenu = (event: MouseEvent): void => {
    if (!this.messageActions.handleContextMenu(event)) return;
    this.dialogMenuOpen = false;
    this.update();
  };

  private closeDeleteConfirm(): void {
    if (this.actionPending) return;
    this.deleteConfirmOpen = false;
    this.update();
    const selector =
      this.view === 'group-edit' ? '[data-dialog-delete]' : '[data-dialog-menu-toggle]';
    this.container?.querySelector<HTMLButtonElement>(selector)?.focus();
  }

  private setCreateMenuOpen(open: boolean): void {
    this.createMenuOpen = open;
    this.update();
    this.container
      ?.querySelector<HTMLButtonElement>(
        open ? '#chat-create-menu [role="menuitem"]' : '#new-chat-button',
      )
      ?.focus({ preventScroll: true });
  }

  private closeChat(): boolean {
    this.saveChatPosition();
    const id = this.model.activeChat.value?.id;
    this.chatNavigationVersion += 1;
    this.openingMessage = false;
    this.openingSearchMessage = false;
    this.returningPosition = undefined;
    if (!this.model.closeChat()) return false;
    this.resetPublicProfile();
    if (ROUTES.CHANNEL_PATTERN.test(window.location.pathname)) router.replaceState(ROUTES.HOME);
    this.view = 'list';
    this.messageDraft = '';
    this.dialogMenuOpen = false;
    this.update();
    if (id) {
      this.container
        ?.querySelector<HTMLButtonElement>(`[data-chat-id="${CSS.escape(id)}"]`)
        ?.focus({ preventScroll: true });
    }
    return true;
  }

  private readonly handleEscape = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
    if (document.querySelector('.attachment-dialog[open], .attachment-image-viewer[open]')) return;
    if (this.voiceRecorder.view) {
      event.preventDefault();
      this.voiceRecorder.close();
      this.update();
      return;
    }
    if (this.avatarCrop) {
      this.closeAvatarCrop();
    } else if (this.publicProfile) {
      const fromComment = Boolean(this.publicProfileOrigin?.comment);
      this.closePublicProfile();
      if (!fromComment)
        this.container
          ?.querySelector<HTMLButtonElement>('.chat-area__identity[data-open-user-profile]')
          ?.focus({ preventScroll: true });
    } else if (this.messageActions.handleKeydown(event)) {
      return;
    } else if (this.channelCommentsPostId) {
      this.closeChannelComments();
    } else if (this.deleteConfirmOpen) {
      this.closeDeleteConfirm();
    } else if (this.groupAction || this.removeMemberId) {
      this.container
        ?.querySelector<HTMLButtonElement>(
          '[data-group-action-cancel], [data-member-remove-cancel]',
        )
        ?.click();
    } else if (this.messageSearch) {
      this.closeMessageSearch();
    } else if (this.createMenuOpen) {
      this.setCreateMenuOpen(false);
    } else if (this.dialogMenuOpen || this.openMemberMenuId) {
      this.dialogMenuOpen = false;
      this.openMemberMenuId = null;
      this.update();
    } else if (this.view !== 'chat' && this.view !== 'list') {
      this.container
        ?.querySelector<HTMLButtonElement>(
          '[data-group-back], [data-channel-back], [data-contact-back]',
        )
        ?.click();
    } else if (!this.closeChat()) {
      return;
    }
    event.preventDefault();
  };

  private readonly handleContainerKeydown = (event: KeyboardEvent): void => {
    if (event.key === 'Tab' && this.publicProfile && this.publicProfileOrigin?.comment) {
      const controls = this.container?.querySelectorAll<HTMLButtonElement>(
        '[data-public-profile-backdrop] button:enabled',
      );
      const first = controls?.[0];
      const last = controls?.[controls.length - 1];
      if (first && last && document.activeElement === (event.shiftKey ? first : last)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus({ preventScroll: true });
        return;
      }
    }
    if (
      event.key === 'Enter' &&
      event.target instanceof HTMLInputElement &&
      event.target.name === 'group-member-search' &&
      !event.isComposing
    ) {
      event.preventDefault();
      return;
    }
    if (handleMessageSendKeydown(event)) return;
    if (
      event.key === 'Enter' &&
      (event.target as HTMLElement)?.matches('[name="message-search"]') &&
      !event.isComposing
    ) {
      event.preventDefault();
      this.moveSearchResult(event.shiftKey ? -1 : 1);
    }
  };

  private readonly handleFilterWheel = (event: WheelEvent): void => {
    const filters = (event.target as Element | null)?.closest<HTMLElement>('.chat-panel__filters');
    if (!filters || event.ctrlKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
    const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? filters.clientWidth : 1;
    const start = filters.scrollLeft;
    filters.scrollLeft += event.deltaY * scale;
    if (filters.scrollLeft !== start) event.preventDefault();
  };

  private readonly handleContainerInput = (event: Event): void => {
    const input = event.target as HTMLInputElement | HTMLTextAreaElement | null;
    if (!input) {
      return;
    }

    if (input.name === 'channel-comment') {
      this.messageDrafts.set(this.commentDraftKey, input.value);
      const send = this.container?.querySelector<HTMLButtonElement>(
        '.channel-comments__composer .chat-area__send',
      );
      if (send) send.disabled = !input.value.trim() || this.channelCommentSending;
      return;
    }

    if (input.name === 'sidebar-search') {
      window.clearTimeout(this.searchTimer);
      this.searchQuery = input.value;
      const query = input.value.trim();
      const search = query ? new SidebarSearchModel(query) : null;
      this.sidebarSearch = search;
      this.update();
      const list = this.container?.querySelector('.chat-panel__list');
      if (list) {
        list.scrollTop = 0;
      }

      if (search) {
        this.searchTimer = window.setTimeout(() => {
          for (const section of SEARCH_SECTIONS) {
            void this.loadSidebarSearch(search, section);
          }
        }, 250);
      }
      return;
    }

    if (input.name === 'message-search' && this.messageSearch) {
      window.clearTimeout(this.messageSearchTimer);
      this.messageSearchVersion += 1;
      this.messageSearch.query = input.value;
      this.messageSearch.currentId = undefined;
      this.messageSearch.items = [];
      this.messageSearch.before = undefined;
      this.messageSearch.error = false;
      this.messageSearch.loading = Boolean(input.value.trim());
      if (this.messageSearch.loading) {
        this.messageSearchTimer = window.setTimeout(() => void this.loadMessageSearch(), 250);
      }
      this.update();
      const history = this.container?.querySelector<HTMLElement>('[data-message-history]');
      if (history) history.scrollTop = 0;
      return;
    }

    if (input.name === 'group-member-search') {
      this.groupMemberQuery = input.value;
      const section = input.closest('.group-view_info, .group-view_edit');
      if (section) filterGroupMembers(section, input.value);
      return;
    }

    if (input.matches('[data-channel-subscriber-search]')) {
      this.channelSubscriberQuery = input.value;
      const query = this.channelSubscriberQuery.trim().toLocaleLowerCase('ru-RU');
      this.container?.querySelectorAll<HTMLElement>('[data-subscriber-name]').forEach((row) => {
        row.hidden = Boolean(query) && !row.dataset.subscriberName?.includes(query);
      });
      return;
    }

    if (input.matches('[data-message-input]')) {
      if (this.voiceRecorder.error && !this.voiceRecorder.view) {
        this.voiceRecorder.close();
        this.container?.querySelector('.chat-area__send-error')?.remove();
      }
      this.messageDraft = input.value;
      this.model.updateTyping(input.value);
      const form = input.closest('form');
      const sendButton = form?.querySelector<HTMLButtonElement>(
        'button[type=submit].chat-area__send',
      );
      const micButton = form?.querySelector<HTMLButtonElement>('[data-voice-action="start"]');
      const hasText = Boolean(input.value.trim());
      const sending =
        this.messageDrafts.pending(this.model.activeChat.value?.id) || this.model.sending.value;
      if (sendButton) {
        sendButton.disabled = !hasText || sending;
        sendButton.hidden = !hasText;
      }
      if (micButton) {
        micButton.hidden = hasText;
        micButton.disabled = sending;
      }
      return;
    }

    if (this.messageActions.handleInput(event)) return;

    const form = input.closest<HTMLFormElement>(
      '[data-group-create-form], [data-group-edit-form], [data-channel-create-form], [data-channel-edit-form]',
    );
    if (!form) {
      return;
    }

    if (input.name === 'channel-name') {
      this.channelForm.name = input.value;
    }
    if (input.name === 'channel-description') {
      this.channelForm.description = input.value;
    }

    const draft = form.matches('[data-group-create-form]') ? this.createForm : this.editForm;
    if (input.name === 'group-name') {
      draft.name = input.value;
    }
    if (input.name === 'group-description') {
      draft.description = input.value;
    }
  };

  private readonly handleContainerChange = (event: Event): void => {
    if (this.messageActions.handleChange(event)) return;
    const select = event.target;
    if (
      select instanceof HTMLSelectElement &&
      select.matches('[data-group-creator]') &&
      this.groupAction
    ) {
      this.groupAction.userId = select.value;
      this.update();
      return;
    }
    const input = event.target as HTMLInputElement | null;

    if (input?.matches('[data-channel-avatar]')) {
      const file = input.files?.[0] ?? null;
      const avatarError = validateAvatar(file);
      this.channelForm.avatarError = avatarError;
      if (avatarError || !file) {
        this.update();
        return;
      }

      // Файл пока не сохраняем: сначала кадрирование, как у профиля.
      this.openAvatarCrop(file, this.view === 'channel-edit' ? 'channel-edit' : 'channel-create');
      return;
    }

    if (!input?.matches('[data-group-avatar]')) {
      return;
    }
    const file = input.files?.[0] ?? null;
    const avatarError = validateAvatar(file);
    const mode = input.dataset.groupAvatar;
    if (avatarError || !file) {
      if (mode === 'create') {
        this.createForm.avatarError = avatarError;
      } else {
        this.editForm.avatarError = avatarError;
      }
      this.update();
      return;
    }

    // Файл пока не сохраняем: сначала кадрирование, как у профиля.
    this.openAvatarCrop(file, mode === 'create' ? 'group-create' : 'group-edit');
  };

  /** Открывает модалку кадрирования для выбранного файла. */
  private openAvatarCrop(file: File, target: AvatarCropTarget): void {
    this.avatarCrop = {
      src: URL.createObjectURL(file),
      fileName: file.name,
      scale: 1,
      offsetX: 0,
      offsetY: 0,
      target,
    };
    this.update();
  }

  /** Закрывает модалку кадрирования, освобождая ссылку на картинку. */
  private closeAvatarCrop(): void {
    if (this.avatarCrop) {
      URL.revokeObjectURL(this.avatarCrop.src);
    }
    this.avatarCrop = null;
    this.update();
  }

  /** Сохраняет нарезанный файл в форму, выбранную при открытии модалки. */
  private applyAvatarCropResult(file: File): void {
    const target = this.avatarCrop?.target;
    if (!target) return;
    const previewUrl = URL.createObjectURL(file);
    if (target === 'group-create') {
      if (this.createAvatarObjectUrl) {
        URL.revokeObjectURL(this.createAvatarObjectUrl);
      }
      this.createAvatarFile = file;
      this.createAvatarObjectUrl = previewUrl;
      this.createForm.avatarUrl = previewUrl;
      this.createForm.avatarFileName = file.name;
      this.createForm.avatarError = '';
    } else if (target === 'group-edit') {
      if (this.editAvatarObjectUrl) {
        URL.revokeObjectURL(this.editAvatarObjectUrl);
      }
      this.editAvatarFile = file;
      this.editAvatarObjectUrl = previewUrl;
      this.editForm.avatarUrl = previewUrl;
      this.editForm.avatarFileName = file.name;
      this.editForm.avatarError = '';
    } else {
      if (this.channelAvatarObjectUrl) {
        URL.revokeObjectURL(this.channelAvatarObjectUrl);
      }
      this.channelAvatarFile = file;
      this.channelAvatarObjectUrl = previewUrl;
      this.channelForm.avatarUrl = previewUrl;
      this.channelForm.avatarFileName = file.name;
      this.channelForm.avatarError = '';
    }
    this.closeAvatarCrop();
  }

  private readonly handleContainerSubmit = (event: SubmitEvent): void => {
    if (this.messageActions.handleSubmit(event)) return;
    const form = event.target as HTMLFormElement | null;
    if (!form) {
      return;
    }

    if (form.matches('[data-channel-comment-form]')) {
      event.preventDefault();
      this.messagePickerOpen = false;
      this.messagePickerOwner = null;
      void this.submitChannelComment();
      return;
    }

    if (form.matches('[data-message-form]')) {
      event.preventDefault();
      this.messagePickerOpen = false;
      this.messagePickerOwner = null;

      void this.submitMessage();
      return;
    }

    if (form.matches('[data-channel-create-form]')) {
      event.preventDefault();
      if (this.channelForm.submitting) return;

      const name = this.channelForm.name?.trim() ?? '';
      if (!name) {
        this.channelForm.nameError = 'Введите название канала';
        this.update();
        return;
      }
      this.channelForm.nameError = '';
      this.channelForm.submitting = true;
      this.update();

      void ChannelsApi.createChannel({
        name,
        description: this.channelForm.description?.trim() || undefined,
        icon_url: this.channelAvatarObjectUrl,
        is_public: this.channelForm.isPublic ?? false,
        publish_policy: this.channelForm.publishPolicy ?? 'creator',
        comments_enabled: this.channelForm.commentsEnabled ?? true,
      }).then((result) => {
        this.channelForm.submitting = false;
        if (result instanceof ApiError) {
          this.channelForm.submitError = result.message;
          this.update();
          return;
        }

        const existing = this.model.chats.value.find((chat) => chat.id === result.data.chat.id);
        const merged = {
          ...toDisplayChat({ ...existing, ...result.data.chat }),
          isSubscribed: result.data.is_subscribed,
          isMuted: result.data.is_muted,
          isPublic: result.data.is_public,
          publishPolicy: result.data.publish_policy,
          commentsEnabled: result.data.comments_enabled,
          isCreator: true,
          link: result.data.link,
        };
        this.model.chats.value = sortChatsByLastMessage([...this.model.chats.value, merged]);
        this.channelForm = { isPublic: false, publishPolicy: 'creator', commentsEnabled: true };
        const avatarFile = this.channelAvatarFile;
        if (this.channelAvatarObjectUrl) {
          URL.revokeObjectURL(this.channelAvatarObjectUrl);
        }
        this.channelAvatarObjectUrl = null;
        this.channelAvatarFile = null;
        this.view = 'chat';
        this.update();
        void this.model.selectChat(merged.id ?? '');
        eventBus.emit('snackbar:show', { text: 'Канал создан', type: 'success' });
        if (avatarFile && merged.id) {
          void ChannelsApi.uploadChannelAvatar(merged.id, avatarFile).then((avatarResult) => {
            if (!(avatarResult instanceof ApiError)) {
              this.mergeChannelDetail(avatarResult.data);
            }
          });
        }
      });
      return;
    }

    if (form.matches('[data-channel-edit-form]')) {
      event.preventDefault();
      const edit = this.channelForm;
      const chat = this.model.activeChat.value;
      if (edit.submitting || chat?.type !== 'channel' || !chat.id) return;
      const id = chat.id;
      const navigation = this.chatNavigationVersion;
      const name = edit.name?.trim() ?? '';
      if (!name) {
        edit.nameError = 'Введите название канала';
        this.update();
        return;
      }
      edit.nameError = '';
      edit.submitting = true;
      this.update();

      void ChannelsApi.updateChannel(id, {
        name,
        description: edit.description?.trim() || null,
        icon_url: this.channelAvatarObjectUrl ?? chat.icon_url ?? null,
        is_public: edit.isPublic ?? false,
        publish_policy: edit.publishPolicy ?? 'creator',
        comments_enabled: edit.commentsEnabled ?? true,
      }).then((result) => {
        edit.submitting = false;
        if (
          this.view !== 'channel-edit' ||
          this.channelForm !== edit ||
          this.chatNavigationVersion !== navigation ||
          this.model.activeChat.value?.id !== id
        )
          return;
        if (result instanceof ApiError) {
          edit.submitError = result.message;
          this.update();
          return;
        }

        this.view = 'channel-info';
        this.mergeChannelDetail(result.data);
        eventBus.emit('snackbar:show', { text: 'Изменения сохранены', type: 'success' });
        const avatarFile = this.channelAvatarFile;
        if (avatarFile) {
          void ChannelsApi.uploadChannelAvatar(id, avatarFile).then((avatarResult) => {
            if (!(avatarResult instanceof ApiError)) {
              this.mergeChannelDetail(avatarResult.data);
            }
          });
        }
        if (this.channelAvatarObjectUrl) {
          URL.revokeObjectURL(this.channelAvatarObjectUrl);
        }
        this.channelAvatarObjectUrl = null;
        this.channelAvatarFile = null;
      });
      return;
    }

    if (form.matches('[data-group-create-form]')) {
      event.preventDefault();
      if (this.createForm.submitting) {
        return;
      }

      const valid = validateGroupForm(
        this.createForm,
        this.selectedMemberIds.size + 1,
        this.createAvatarFile,
      );

      if (!valid) {
        this.update();
        return;
      }

      this.createForm.submitting = true;
      this.createForm.submitError = '';
      this.update();

      void this.model
        .createGroup(this.createForm.name!.trim(), (this.createForm.description ?? '').trim(), [
          ...this.selectedMemberIds,
        ])
        .then(async (result) => {
          if (!(result instanceof ApiError) && this.createAvatarFile) {
            const upload = await this.model.uploadGroupAvatar(this.createAvatarFile);
            if (upload instanceof ApiError) {
              eventBus.emit('snackbar:show', {
                text: `Группа создана, но фото не загружено: ${upload.message}`,
                type: 'error',
              });
              this.createForm.submitting = false;
              this.view = 'group-info';
              this.update();
              return;
            }
          }
          this.createForm.submitting = false;

          if (result instanceof ApiError) {
            this.createForm.submitError = result.message;
          } else {
            this.view = 'chat';
            this.selectedMemberIds.clear();
            this.createForm = {};
          }

          this.update();
        });
      return;
    }

    if (form.matches('[data-group-edit-form]')) {
      event.preventDefault();
      const edit = this.editForm;
      const chatId = this.model.activeChat.value?.id;
      if (edit.submitting || !chatId) return;
      const navigation = this.chatNavigationVersion;
      const avatar = this.editAvatarFile;
      const isCurrentEdit = () =>
        this.view === 'group-edit' &&
        this.editForm === edit &&
        this.chatNavigationVersion === navigation &&
        this.model.activeChat.value?.id === chatId;

      const valid = validateGroupForm(edit, this.model.members.value.length, avatar);

      if (!valid) {
        this.update();
        return;
      }

      edit.submitting = true;
      edit.submitError = '';
      this.update();

      void this.model
        .updateGroup(edit.name!.trim(), (edit.description ?? '').trim())
        .then(async (result) => {
          if (!isCurrentEdit()) {
            edit.submitting = false;
            return;
          }
          if (result?.success && avatar) {
            const upload = await this.model.uploadGroupAvatar(avatar);
            if (!isCurrentEdit()) {
              edit.submitting = false;
              return;
            }
            if (upload instanceof ApiError) {
              edit.submitError = upload.message;
              edit.submitting = false;
              this.update();
              return;
            }
          }
          edit.submitting = false;

          if (result instanceof ApiError) {
            edit.submitError = result.message;
          } else {
            this.view = 'group-info';
            this.editForm = {};
          }

          this.update();
        });
    }
  };

  private loadContacts(): Promise<void> {
    if (this.contactsLoadPromise) return this.contactsLoadPromise;

    const request = this.fetchContacts();
    this.contactsLoadPromise = request;
    void request.then(
      () => {
        if (this.contactsLoadPromise === request) this.contactsLoadPromise = null;
      },
      () => {
        if (this.contactsLoadPromise === request) this.contactsLoadPromise = null;
      },
    );
    return request;
  }

  private async fetchContacts(): Promise<void> {
    const version = ++this.contactRequestVersion;
    this.contactsLoading = true;
    this.contactsError = '';
    this.update();

    const contacts: ContactPreview[] = [];
    let offset = 0;
    while (true) {
      const result = await ContactsApi.getContacts({ limit: 20, offset });
      if (version !== this.contactRequestVersion) return;
      if (result instanceof ApiError) {
        this.contactsError = result.message;
        break;
      }
      const page = result.data ?? [];
      contacts.push(
        ...page.map((contact: Contact): ContactPreview => {
          const name =
            contact.pseudonym ||
            [contact.first_name, contact.last_name].filter(Boolean).join(' ') ||
            contact.nickname;
          return {
            id: contact.contact_user_id,
            name,
            nickname: contact.nickname,
            initials: getChatInitials(name),
            avatarUrl: contact.icon_url ?? undefined,
            online: contact.is_online,
          };
        }),
      );
      if (page.length < 20) break;
      offset += page.length;
    }

    if (!this.contactsError) {
      this.contacts = contacts;
      this.contactsLoaded = true;
      this.groupContacts = contacts.map((contact) => ({
        id: contact.id,
        name: contact.name,
        initials: contact.initials,
        avatarUrl: contact.avatarUrl,
        status: contact.online ? 'в сети' : contact.nickname,
      }));
    }
    this.contactsLoading = false;
    this.update();
  }

  async afterMount(): Promise<void> {
    this.container?.addEventListener('pointerdown', this.handleContainerPointerDown);
    this.container?.addEventListener('click', this.handleContainerClick);
    this.container?.addEventListener('load', handleAttachmentMediaEvent, true);
    this.container?.addEventListener('error', handleAttachmentMediaEvent, true);
    this.container?.addEventListener('contextmenu', this.handleContainerContextMenu);
    if (this.container) {
      this.messageActions.bindAttachmentGestures(this.container);
      hydrateAttachmentMedia(this.container);
    }
    this.container?.addEventListener('keydown', this.handleContainerKeydown);
    document.addEventListener('keydown', this.handleEscape);
    document.addEventListener('visibilitychange', this.handleTypingVisibility);
    this.container?.addEventListener('wheel', this.handleFilterWheel, { passive: false });
    this.container?.addEventListener('input', this.handleContainerInput);
    this.container?.addEventListener('change', this.handleContainerChange);
    this.container?.addEventListener('submit', this.handleContainerSubmit);
    if (this.container) this.chatArea.rememberRows(this.container);
    this.offSelect = eventBus.on('chats:select', ({ id }) => this.openChat(id));
    const clearGallery = () => {
      this.voiceRecorder.closeAll();
      this.messageDrafts.clear();
      this.commentStickerSends.clear();
      this.chatPositions.clear();
      this.returningPosition = undefined;
      this.forgetGalleryCache();
      const hadProfile = this.publicProfile !== null;
      this.resetPublicProfile();
      if (this.gallery?.surface === 'group') {
        this.resetGallery();
        this.groupInfoTab = 'members';
        this.update();
      } else if (hadProfile) this.update();
    };
    this.galleryEventUnsubscribers = [
      eventBus.on('user:login', clearGallery),
      eventBus.on('user:logout', clearGallery),
      eventBus.on('auth:unauthorized', clearGallery),
      eventBus.on('chats:access-lost', ({ id }) => {
        this.messageDrafts.clear(id);
        this.chatPositions.delete(id);
        if (this.returningPosition?.chatId === id) this.returningPosition = undefined;
        forgetChatAttachmentCache(id, true);
        this.invalidateGallery(id, true, false);
      }),
      eventBus.on('ws:event', ({ type, payload }) => {
        if (
          !payload ||
          typeof payload !== 'object' ||
          !('chat_id' in payload) ||
          typeof payload.chat_id !== 'string'
        )
          return;
        const member =
          'member' in payload && payload.member && typeof payload.member === 'object'
            ? payload.member
            : payload;
        if (
          type === 'chat.deleted' ||
          (type === 'member.deleted' && 'user_id' in member && member.user_id === user.getId())
        ) {
          this.messageDrafts.clear(payload.chat_id);
          this.chatPositions.delete(payload.chat_id);
          if (this.returningPosition?.chatId === payload.chat_id)
            this.returningPosition = undefined;
          this.invalidateGallery(payload.chat_id, true, false);
        } else if (type === 'message.deleted') {
          this.forgetGalleryCache(payload.chat_id);
        }
      }),
    ];
    this.model.start();
    window.addEventListener('popstate', this.openChannelFromLocation);
    this.openChannelFromLocation();
  }

  unmount(): void {
    this.voiceRecorder.closeAll();
    this.messageDrafts.clear();
    this.commentStickerSends.clear();
    this.attachmentComposer.close();
    closeAttachmentViewer();
    this.messageActions.unbindAttachmentGestures();
    if (this.container) releaseAttachmentBranch(this.container);
    this.resetPublicProfile();
    this.resetGallery();
    this.forgetGalleryCache();
    for (const unsubscribe of this.galleryEventUnsubscribers) unsubscribe();
    this.galleryEventUnsubscribers = [];
    window.removeEventListener('popstate', this.openChannelFromLocation);
    this.offSelect?.();
    window.clearTimeout(this.searchTimer);
    this.sidebarSearch = null;
    this.chatNavigationVersion += 1;
    window.clearTimeout(this.messageSearchTimer);
    window.clearTimeout(this.replyHighlightTimer);
    this.highlightedMessage?.classList.remove('chat-area__message-row_reply-target');
    this.highlightedMessage = null;
    this.messageSearchVersion += 1;
    this.container?.removeEventListener('pointerdown', this.handleContainerPointerDown);
    this.container?.removeEventListener('click', this.handleContainerClick);
    this.container?.removeEventListener('load', handleAttachmentMediaEvent, true);
    this.container?.removeEventListener('error', handleAttachmentMediaEvent, true);
    this.container?.removeEventListener('contextmenu', this.handleContainerContextMenu);
    this.container?.removeEventListener('keydown', this.handleContainerKeydown);
    document.removeEventListener('keydown', this.handleEscape);
    document.removeEventListener('visibilitychange', this.handleTypingVisibility);
    this.container?.removeEventListener('wheel', this.handleFilterWheel);
    this.container?.removeEventListener('input', this.handleContainerInput);
    this.container?.removeEventListener('change', this.handleContainerChange);
    this.container?.removeEventListener('submit', this.handleContainerSubmit);
    this.model.typingUsers.unsubscribe(this.handleTypingChange);
    this.model.messageMutation.unsubscribe(this.handleMessageMutation);
    this.model.channelCommentMutation.unsubscribe(this.handleChannelCommentMutation);
    document.body.style.overflow = this.previousBodyOverflow;
    if (this.createAvatarObjectUrl) {
      URL.revokeObjectURL(this.createAvatarObjectUrl);
    }
    if (this.editAvatarObjectUrl) {
      URL.revokeObjectURL(this.editAvatarObjectUrl);
    }
    this.layout.unmount();
    super.unmount();
    this.chatScroll.disconnect();
    this.messageScroll.disconnect();
    this.chatArea.disconnectHistory();
    this.model.destroy();
  }
}
