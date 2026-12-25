import { BYTES_IN_MIB } from '@/constants/Bytes.ts';
import { MS_IN_SECOND, SECONDS_IN_MINUTE } from '@/constants/Time.ts';

export const MAX_VOICE_BYTES = 5 * BYTES_IN_MIB;
export const MAX_VOICE_DURATION_MS = 5 * SECONDS_IN_MINUTE * MS_IN_SECOND;
export const VOICE_WEBM_MIME = 'audio/webm';
export const VOICE_MP4_MIME = 'audio/mp4';

export const FORMATS = [
  `${VOICE_WEBM_MIME};codecs=opus`,
  `${VOICE_MP4_MIME};codecs=mp4a.40.2`,
  VOICE_MP4_MIME,
];
export const VOICE_BIT_RATE = 48000;
export const RECORDING_CHUNK_INTERVAL_MS = 250;
export const RECORDING_TIMER_INTERVAL_MS = 200;
export const RECORDING_STOP_MARGIN_MS = 100;
