import { MS_IN_SECOND } from '@/constants/Time.ts';

export const BASE_URL = '/api/v1';
export const REQUEST_TIMEOUT_MS = 30 * MS_IN_SECOND;

export const USING_MOCK = {
  AUTH: false,
  CHATS: false,
  PROFILE: false,
  CONTACTS: false,
  CHANNELS: false,
};
