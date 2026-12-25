import type { AttachmentsPage } from '@/api/chats/attachments/AttachmentsApi.ts';
import type { ChatMessage } from '@/api/chats/chats.types.ts';
import type { CropState } from '@/helpers/ImageCrop.ts';

/** Доступные экраны страницы чатов. */
export type ChatsView =
  | 'chat'
  | 'list'
  | 'contact-picker'
  | 'group-members'
  | 'group-details'
  | 'group-add-members'
  | 'group-info'
  | 'group-edit'
  | 'channel-create'
  | 'channel-edit'
  | 'channel-info';

export type ChatPosition = {
  messageId: string;
  top: number;
  before?: string;
  after?: string;
  pinned: boolean;
};

export type GalleryKind = 'media' | 'file' | 'voice';
export type GallerySurface = 'profile' | 'group';
export type GalleryRequest = 'refresh' | 'append';
export type GalleryState = {
  chat: string;
  kind: GalleryKind;
  surface: GallerySurface;
  generation: number;
  pages: AttachmentsPage[];
  ready: boolean;
  request?: GalleryRequest;
  requestId: number;
  loadingVisible: boolean;
  error?: string;
  retry?: GalleryRequest;
};

export type GalleryCacheEntry = {
  chat: string;
  generation: number;
  expires: number;
  pages: AttachmentsPage[];
};

export type GroupGalleryTab = 'members' | GalleryKind;

export type MessageSearchState = {
  chatId: string;
  query: string;
  currentId?: string;
  scrollTop: number;
  items: ChatMessage[];
  before?: string;
  loading: boolean;
  error: boolean;
};

export type ReturningChatPosition = {
  chatId: string;
  position: ChatPosition;
};

export type PublicProfileOrigin = {
  chatId: string | null;
  generation: number;
  comment?: { id: string; postId: string };
};

export type MemberPickerReturnView = 'group-info' | 'group-edit' | 'channel-info';

export type AvatarCropTarget = 'group-create' | 'group-edit' | 'channel-create' | 'channel-edit';

export type AvatarCropState = CropState & {
  src: string;
  fileName: string;
  target: AvatarCropTarget;
};

/** Владение открытым пикером эмодзи и стикеров. */
export type MessagePickerOwner = 'composer' | 'comments' | 'edit' | null;
