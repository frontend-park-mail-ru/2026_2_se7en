export const CHANNELS_URL = '/channels';
export const CHANNEL_URL = (id: string): string => `${CHANNELS_URL}/${id}`;
export const CHANNEL_POSTS_URL = (id: string): string => `${CHANNELS_URL}/${id}/posts`;
export const CHANNEL_SUBSCRIBE_URL = (id: string): string => `${CHANNELS_URL}/${id}/subscribe`;
export const CHANNEL_LEAVE_URL = (id: string): string => `${CHANNELS_URL}/${id}/leave`;
export const CHANNEL_MUTE_URL = (id: string): string => `${CHANNELS_URL}/${id}/mute`;
export const CHANNEL_SUBSCRIBERS_URL = (id: string): string => `${CHANNELS_URL}/${id}/subscribers`;
export const CHANNEL_SUBSCRIBER_URL = (id: string, userId: string): string =>
  `${CHANNELS_URL}/${id}/subscribers/${userId}`;
