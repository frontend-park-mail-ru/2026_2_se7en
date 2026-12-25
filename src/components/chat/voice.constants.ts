import { BYTES_IN_MIB } from '@/constants/Bytes.ts';
import { MS_IN_SECOND, SECONDS_IN_MINUTE } from '@/constants/Time.ts';

export const MAX_VOICE_BYTES = 5 * BYTES_IN_MIB;
export const MAX_VOICE_DURATION_MS = 5 * SECONDS_IN_MINUTE * MS_IN_SECOND;
export const VOICE_WEBM_MIME = 'audio/webm';
export const VOICE_MP4_MIME = 'audio/mp4';
