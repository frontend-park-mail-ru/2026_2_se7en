import { AttachmentsApi } from '@/api/chats/attachments/AttachmentsApi.ts';
import type { ChatMessage } from '@/api/chats/chats.types.ts';
import { STATUSES } from '@/constants/Statuses.ts';
import { pauseVoicePlayback } from './VoicePlayer.ts';
import {
  MAX_VOICE_BYTES,
  MAX_VOICE_DURATION_MS,
  VOICE_MP4_MIME,
  VOICE_WEBM_MIME,
} from './voice.constants.ts';

const FORMATS = [
  `${VOICE_WEBM_MIME};codecs=opus`,
  `${VOICE_MP4_MIME};codecs=mp4a.40.2`,
  VOICE_MP4_MIME,
];
const VOICE_BIT_RATE = 48000;
const RECORDING_CHUNK_INTERVAL_MS = 250;
const RECORDING_TIMER_INTERVAL_MS = 200;
const RECORDING_STOP_MARGIN_MS = 100;

type VoicePhase = 'requesting' | 'recording' | 'finishing' | 'preview' | 'sending';

export interface VoiceRecordingView {
  phase: VoicePhase;
  duration: number;
  url?: string;
}

interface Recording extends VoiceRecordingView {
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

export class VoiceRecorder {
  private recording?: Recording;
  private readonly submitted = new Map<string, Recording>();
  private errorChat?: string;
  private startError = '';

  constructor(
    private readonly update: () => void,
    private readonly tick: (duration: number) => void,
  ) {}

  get chat(): string | undefined {
    return this.recording?.chat ?? this.errorChat;
  }
  get view(): VoiceRecordingView | undefined {
    return this.recording;
  }

  get error(): string {
    return this.recording?.error ?? this.startError;
  }

  setChat(chat?: string): void {
    if (this.chat === chat) return;
    const state = this.recording;
    if (state && this.submitted.get(state.chat) === state) this.clearView();
    else this.close();
    if (chat) this.recording = this.submitted.get(chat);
  }

  async start(chat: string, reply?: string): Promise<void> {
    if (this.recording) return;
    this.startError = '';
    this.errorChat = chat;
    const mimeType =
      typeof MediaRecorder !== 'undefined'
        ? FORMATS.find((format) => MediaRecorder.isTypeSupported(format))
        : undefined;
    if (!mimeType || !navigator.mediaDevices?.getUserMedia) {
      this.fail('Запись недоступна в этом браузере. Откройте чат по HTTPS или в другом браузере.');
      return;
    }
    const state: Recording = {
      chat,
      reply,
      clientId: crypto.randomUUID(),
      phase: 'requesting',
      duration: 0,
    };
    this.recording = state;
    this.update();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: { ideal: 1 } },
        video: false,
      });
      if (this.recording !== state) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      state.stream = stream;
      const recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: VOICE_BIT_RATE });
      state.recorder = recorder;
      const chunks: Blob[] = [];
      let size = 0;
      recorder.ondataavailable = ({ data }) => {
        if (this.recording !== state || !data.size) return;
        size += data.size;
        if (size > MAX_VOICE_BYTES) {
          this.fail('Запись превышает 5 МБ. Запишите более короткое сообщение.');
          return;
        }
        chunks.push(data);
        if (
          state.started !== undefined &&
          performance.now() - state.started >= MAX_VOICE_DURATION_MS
        )
          this.stop();
      };
      recorder.onerror = () => {
        if (this.recording === state) this.fail('Не удалось записать голосовое сообщение.');
      };
      recorder.onstop = () => {
        if (this.recording !== state) return;
        this.stopCapture(state);
        state.duration = Math.min(
          MAX_VOICE_DURATION_MS,
          state.duration || performance.now() - (state.started ?? performance.now()),
        );
        if (!size || !state.duration) {
          this.fail('Запись пустая. Попробуйте ещё раз.');
          return;
        }
        const mp4 = recorder.mimeType.startsWith(VOICE_MP4_MIME);
        state.file = new File(chunks, mp4 ? 'voice.m4a' : 'voice.weba', {
          type: mp4 ? VOICE_MP4_MIME : VOICE_WEBM_MIME,
        });
        chunks.length = 0;
        state.url = URL.createObjectURL(state.file);
        state.phase = 'preview';
        this.update();
      };
      pauseVoicePlayback();
      state.started = performance.now();
      recorder.start(RECORDING_CHUNK_INTERVAL_MS);
      state.phase = 'recording';
      state.timer = window.setInterval(() => {
        if (state.phase !== 'recording' || this.recording !== state) return;
        state.duration = Math.min(MAX_VOICE_DURATION_MS, performance.now() - state.started!);
        this.tick(state.duration);
      }, RECORDING_TIMER_INTERVAL_MS);
      state.limitTimer = window.setTimeout(() => {
        if (this.recording === state) this.stop();
      }, MAX_VOICE_DURATION_MS - RECORDING_STOP_MARGIN_MS);
      this.update();
    } catch (error) {
      if (this.recording === state)
        this.fail(
          error instanceof DOMException && error.name === 'NotAllowedError'
            ? 'Разрешите доступ к микрофону в браузере.'
            : 'Не удалось включить микрофон.',
        );
    }
  }

  stop(): void {
    const state = this.recording;
    if (!state || state.phase !== 'recording') return;
    state.duration = Math.min(MAX_VOICE_DURATION_MS, performance.now() - state.started!);
    state.phase = 'finishing';
    this.stopCapture(state);
    this.update();
  }

  private stopCapture(state: Recording): void {
    window.clearInterval(state.timer);
    window.clearTimeout(state.limitTimer);
    if (state.recorder && state.recorder.state !== 'inactive') state.recorder.stop();
    state.stream?.getTracks().forEach((track) => track.stop());
    state.stream = undefined;
  }

  async send(
    reply: string | undefined,
    sent: (message: ChatMessage, reply?: string) => void,
  ): Promise<void> {
    const state = this.recording;
    if (!state?.file || state.phase !== 'preview') return;
    const file = state.file;
    if (!state.uploadId) state.reply = reply;
    const controller = new AbortController();
    state.transfer = controller;
    state.phase = 'sending';
    state.error = '';
    this.submitted.set(state.chat, state);
    this.update();

    const upload = async (): Promise<string> => {
      const result = await AttachmentsApi.upload(state.chat, file, controller.signal);
      if (result.success === false) throw new Error(result.message);
      state.uploadId = result.data.upload_id;
      state.uploadExpiresAt = Date.parse(result.data.expires_at);
      return state.uploadId;
    };
    const post = (uploadId: string) =>
      AttachmentsApi.send(
        state.chat,
        [uploadId],
        state.clientId,
        '',
        state.reply,
        controller.signal,
      );
    try {
      let id = state.uploadId ?? (await upload());
      if (controller.signal.aborted) return;
      let result = await post(id);
      if (controller.signal.aborted) return;
      if (
        result.success === false &&
        result.status === STATUSES.BAD_REQUEST &&
        result.code === 'BAD_REQUEST' &&
        result.message === 'Validation failed' &&
        (state.uploadExpiresAt ?? Infinity) <= Date.now()
      ) {
        state.uploadId = undefined;
        state.uploadExpiresAt = undefined;
        id = await upload();
        if (controller.signal.aborted) return;
        result = await post(id);
      }
      if (controller.signal.aborted || this.submitted.get(state.chat) !== state) return;
      if (result.success === false) throw new Error(result.message);
      if (!result.data?.id || result.data.chat_id !== state.chat)
        throw new Error('Не удалось подтвердить отправку записи. Попробуйте ещё раз.');
      if (this.recording === state) this.clearView();
      this.dispose(state);
      sent(result.data, state.reply);
    } catch (error) {
      if (controller.signal.aborted || this.submitted.get(state.chat) !== state) return;
      state.phase = 'preview';
      state.error = error instanceof Error ? error.message : 'Не удалось отправить запись.';
      if (this.recording === state) this.update();
    } finally {
      if (state.transfer === controller) state.transfer = undefined;
    }
  }

  private fail(message: string): void {
    const chat = this.chat;
    this.close();
    this.errorChat = chat;
    this.startError = message;
    this.update();
  }

  private clearView(): void {
    this.recording = undefined;
    this.errorChat = undefined;
    this.startError = '';
  }

  close(): void {
    const state = this.recording;
    this.clearView();
    if (state) this.dispose(state);
  }

  closeAll(): void {
    this.close();
    for (const state of this.submitted.values()) this.dispose(state);
  }

  private dispose(state: Recording): void {
    if (this.submitted.get(state.chat) === state) this.submitted.delete(state.chat);
    state.transfer?.abort();
    if (state.recorder) {
      state.recorder.onstop = null;
      state.recorder.ondataavailable = null;
      state.recorder.onerror = null;
    }
    this.stopCapture(state);
    if (state.url) URL.revokeObjectURL(state.url);
  }
}
