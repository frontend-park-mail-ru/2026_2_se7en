export type VoiceButtonIcon = 'mic' | 'stop' | 'trash' | 'send';

type VoicePhase = 'requesting' | 'recording' | 'finishing' | 'preview' | 'sending';

export interface VoiceRecordingView {
  phase: VoicePhase;
  duration: number;
  url?: string;
}

export interface Recording extends VoiceRecordingView {
  chat: string;
  reply?: string;
  clientId: string;
  recorder?: MediaRecorder;
  stream?: MediaStream;
  timer?: number;
  limitTimer?: number;
  started?: number;
  file?: File;
  uploadId?: string;
  uploadExpiresAt?: number;
  transfer?: AbortController;
  error?: string;
}
