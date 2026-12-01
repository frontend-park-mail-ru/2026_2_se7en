import {
  GET_CHATS_URL,
  chatMembersUrl,
  chatMessagesUrl,
  chatUrl,
} from '@/api/chats/chats.constants.ts';

// Каналы на бэкенде реализованы через общие чатовые ручки (см. internal/messenger/delivery/http/router.go).
export const GET_CHANNELS_URL = `${GET_CHATS_URL}?type=channel`;
export const CREATE_CHANNEL_URL = `${GET_CHATS_URL}/channels`;
export { chatMessagesUrl as channelMessagesUrl };
export const channelMembersUrl = chatMembersUrl;
export const CHANNEL_READ_URL = (id: string): string => `${chatUrl(id)}/read`;
export const channelViewsUrl = (id: string): string => `${chatUrl(id)}/views`;
export const CHANNEL_LEAVE_URL = (id: string): string => `${chatUrl(id)}/leave`;
export const CHANNEL_AVATAR_URL = (id: string): string => `${chatUrl(id)}/avatar`;
export const channelSubscriberUrl = (id: string, userId: string): string =>
  `${chatMembersUrl(id)}/${encodeURIComponent(userId)}`;
