import { MS_IN_SECOND, SECONDS_IN_DAY, SECONDS_IN_HOUR } from '@/constants/Time.ts';

export const CSRF_URL = '/csrf';
export const CSRF_HEADER = 'X-CSRF-Token';
export const SAFE_METHODS = ['GET', 'HEAD', 'OPTIONS'];
export const CSRF_TOKEN_REFRESH_MS = (SECONDS_IN_DAY - SECONDS_IN_HOUR) * MS_IN_SECOND;
