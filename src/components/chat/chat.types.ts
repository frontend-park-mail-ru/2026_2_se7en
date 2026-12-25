import type { PaginationState } from '@/helpers/PagedWindow.ts';
import type { VoiceRecordingView } from './VoiceRecorder.ts';
import type { ChannelPublishPolicy, Message, MessageDeleteScope } from '@/api/chats/chats.types.ts';

/** Вкладка общего пикера эмодзи, стикеров и текстовых смайликов. */
export type MessagePickerTab = 'emoji' | 'stickers' | 'kaomoji';

/** Роль пользователя в канале. */
export type ChannelRole = 'creator' | 'subscriber' | 'guest';

export interface MessageEditView {
  allowEmpty?: boolean;
  draft?: string;
  error?: string;
}

export interface MessageDeleteView {
  confirmOpen?: boolean;
  confirmId?: string | number;
  deleteForEveryone?: boolean;
  canDeleteForEveryone?: boolean;
  error?: string;
  scope?: MessageDeleteScope;
}

export interface MessageReplyView {
  thumbnail?: string;
  id: string;
  authorName: string;
  text: string;
  stickerId?: string;
}

/** Настройки отображения области диалога. */
export interface ChatAreaOptions {
  searchQuery?: string;
  searchMessageId?: string;
  moreSearchResults?: boolean;
  messages?: Message[];
  messagesLoading?: boolean;
  openingSearchMessage?: boolean;
  messagesError?: string;
  sendError?: string;
  sending?: boolean;
  voice?: VoiceRecordingView;
  draft?: string;
  replyingTo?: MessageReplyView;
  dateLabel?: string;
  messagePagination?: PaginationState;
  firstUnreadId?: string;
  typingLabel?: string;
  peerUserId?: string;
  canEditGroup?: boolean;
  canDeleteGroup?: boolean;
  menuOpen?: boolean;
  deleteConfirmOpen?: boolean;
  deleteError?: string;
  messageMenuId?: string | number;
  editingMessageId?: string | number;
  messageEdit?: MessageEditView;
  messageDelete?: MessageDeleteView;
  messageActionPending?: boolean;
  replyTargetId?: string;
  channelRole?: ChannelRole;
  messagePickerOpen?: boolean;
  messagePickerTab?: MessagePickerTab;
  messageEditPickerOpen?: boolean;
}

/** Доступные фильтры списка чатов. */
export type ChatFilter = 'all' | 'unread' | 'dialog' | 'group' | 'channel';

export interface ContactPreview {
  id: string;
  name: string;
  nickname: string;
  initials: string;
  avatarUrl?: string;
  online: boolean;
}

export interface ContactPickerView {
  loading?: boolean;
  error?: string;
}

export interface GroupMemberView {
  id: string;
  name: string;
  nickname?: string;
  initials: string;
  avatarUrl?: string;
  status: string;
  role?: 'creator' | 'admin' | 'member';
}

export interface GroupFormView {
  name?: string;
  description?: string;
  avatarUrl?: string;
  avatarFileName?: string;
  nameError?: string;
  descriptionError?: string;
  avatarError?: string;
  membersError?: string;
  submitError?: string;
  submitting?: boolean;
}

export interface GroupAction {
  leave: boolean;
  transfer: boolean;
  userId: string;
}

export interface GroupMembersView {
  searchQuery?: string;
  inert?: boolean;
  loading?: boolean;
  error?: string;
  openMemberMenuId?: string | null;
  removeMemberId?: string | null;
  canManage?: boolean;
  canManageRoles?: boolean;
  canDeleteGroup?: boolean;
  action?: GroupAction | null;
  pending?: boolean;
}

/** Состояние формы создания/редактирования канала. */
export interface ChannelFormView {
  name?: string;
  description?: string;
  isPublic?: boolean;
  publishPolicy?: ChannelPublishPolicy;
  commentsEnabled?: boolean;
  avatarUrl?: string;
  avatarFileName?: string;
  avatarError?: string;
  nameError?: string;
  submitError?: string;
  submitting?: boolean;
}
