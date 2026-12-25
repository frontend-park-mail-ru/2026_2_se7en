import './VoiceMessage.scss';
import { Button } from '@/components/core/Button.ts';
import { STATUSES } from '@/constants/Statuses.ts';
import { attachmentIcon } from './attachments/AttachmentIcons.ts';
import { escapeHtml } from '@/helpers/EscapeHtml.ts';
import { eventBus } from '@/helpers/EventBus.ts';
import { MAX_VOICE_BYTES, VOICE_WEBM_MIME } from './voice.constants.ts';
import { MS_IN_SECOND, SECONDS_IN_MINUTE } from '@/constants/Time.ts';
import {
  attachmentCacheGeneration,
  attachmentSource,
  createAttachmentObjectUrl,
  forgetChatAttachmentCache,
  onAttachmentChatInvalidated,
  releaseAttachmentObjectUrl,
} from './attachments/AttachmentMediaCache.ts';

const MAX_VOICE_POSITIONS = 100;
const VOICE_SEEK_STEP_SECONDS = 0.01;
const VOICE_SEEK_START_TOLERANCE_SECONDS = 0.05;
const VOICE_SEEK_END_TOLERANCE_SECONDS = 0.3;
const VOICE_SEEK_TIMEOUT_MS = 4 * MS_IN_SECOND;
const VOICE_DOWNLOAD_TIMEOUT_MS = SECONDS_IN_MINUTE * MS_IN_SECOND;
const VOICE_CHAT_ID_PATH_INDEX = 4;
const VOICE_PLAY_LABEL = 'Воспроизвести голосовое';

export function voiceTime(ms: number): string {
  const seconds = Math.floor(Math.max(0, ms) / MS_IN_SECOND);
  return `${Math.floor(seconds / SECONDS_IN_MINUTE)}:${String(seconds % SECONDS_IN_MINUTE).padStart(2, '0')}`;
}

export function VoicePlayer(url: string, duration: number, draft = false): string {
  const seconds = Number.isFinite(duration) ? Math.max(0, duration / MS_IN_SECOND) : 0;
  return `<div class="voice-player${draft ? ' voice-player_draft' : ''}" data-voice-player data-voice-url="${escapeHtml(url)}"${draft ? ' data-voice-draft' : ''} data-attachment-render-key="voice:${escapeHtml(url)}:${duration}">
    ${Button({ mode: 'unstyled', className: 'voice-player__play', attrs: { 'data-voice-play': '' }, ariaLabel: VOICE_PLAY_LABEL, disabled: !url, text: attachmentIcon('play') })}
    <div class="voice-player__track"><input type="range" min="0" max="${seconds}" step="${VOICE_SEEK_STEP_SECONDS}" value="0" data-voice-progress aria-label="Позиция воспроизведения" ${url ? '' : 'disabled'}>
      <div class="voice-player__time"><span data-voice-current>0:00</span><span>${voiceTime(duration)}</span></div>
      <small hidden data-voice-play-error role="alert">Не удалось воспроизвести запись</small>
    </div>
  </div>`;
}

interface VoiceSource {
  url: string;
  messageId?: string;
  draft: boolean;
  duration: number;
}

interface VoiceControls extends VoiceSource {
  button: HTMLButtonElement;
  progress: HTMLInputElement;
  current: HTMLElement;
  error: HTMLElement;
  listeners: AbortController;
}

interface Playback extends VoiceSource {
  audio: HTMLAudioElement;
  playing: boolean;
  failed: boolean;
  seekTo?: number;
  seekApplied?: number;
  seekTimer?: number;
  loadingFile?: boolean;
  download?: AbortController;
  objectUrl?: string;
}

let active: Playback | undefined;
const controls = new Map<HTMLElement, VoiceControls>();
const positions = new Map<string, { time: number; messageId?: string }>();

function remember(source: VoiceSource, time: number): void {
  positions.delete(source.url);
  if (Number.isFinite(time) && time > 0) {
    positions.set(source.url, {
      time: Math.min(time, source.duration),
      messageId: source.messageId,
    });
    if (positions.size > MAX_VOICE_POSITIONS) positions.delete(positions.keys().next().value!);
  }
}

function refresh(): void {
  for (const [element, view] of controls) {
    if (!element.isConnected) {
      view.listeners.abort();
      controls.delete(element);
      continue;
    }
    const playback = active?.url === view.url ? active : undefined;
    const time = playback?.seekTo ?? positions.get(view.url)?.time ?? 0;
    view.progress.value = String(time);
    if (!view.draft) {
      const fraction = view.duration > 0 ? Number(view.progress.value) / view.duration : 0;
      view.progress.style.setProperty('--voice-slider-position', `${fraction * 100}%`);
    }
    view.current.textContent = voiceTime(time * MS_IN_SECOND);
    const label = playback?.playing ? 'Пауза' : VOICE_PLAY_LABEL;
    if (view.button.getAttribute('aria-label') !== label) {
      view.button.setAttribute('aria-label', label);
      view.button.innerHTML = attachmentIcon(playback?.playing ? 'pause' : 'play');
    }
    view.error.hidden = !playback?.failed;
  }
}

function closePlayback(): void {
  const playback = active;
  active = undefined;
  if (!playback) return;
  window.clearTimeout(playback.seekTimer);
  playback.download?.abort();
  playback.audio.pause();
  playback.audio.removeAttribute('src');
  playback.audio.load();
  if (playback.objectUrl) releaseAttachmentObjectUrl(playback.objectUrl);
}

function fail(playback: Playback): void {
  if (active !== playback) return;
  window.clearTimeout(playback.seekTimer);
  playback.seekApplied = undefined;
  playback.failed = true;
  playback.playing = false;
  playback.audio.pause();
  refresh();
}

function play(playback: Playback): void {
  void playback.audio.play().catch((reason: unknown) => {
    if (!(reason instanceof DOMException && reason.name === 'AbortError')) fail(playback);
  });
}

async function downloadVoice(playback: Playback, signal: AbortSignal): Promise<Blob> {
  const response = await fetch(playback.url, {
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    signal,
  });
  if (!playback.draft && response.status === STATUSES.UNAUTHORIZED)
    eventBus.emit('auth:unauthorized');
  if (!playback.draft && response.status === STATUSES.FORBIDDEN) {
    const chat = playback.url.split('/')[VOICE_CHAT_ID_PATH_INDEX];
    if (chat) forgetChatAttachmentCache(decodeURIComponent(chat), true);
  }
  if (
    !response.ok ||
    response.status === STATUSES.PARTIAL_CONTENT ||
    !response.body ||
    Number(response.headers.get('content-length')) > MAX_VOICE_BYTES
  ) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error('Вложение недоступно');
  }
  const reader = response.body.getReader();
  const chunks: BlobPart[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_VOICE_BYTES) {
        await reader.cancel();
        throw new Error('Голосовое сообщение слишком большое');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return new Blob(chunks, { type: response.headers.get('content-type') ?? '' });
}

async function loadSeekableFile(playback: Playback): Promise<void> {
  if (active !== playback || playback.loadingFile) return;
  if (playback.objectUrl) {
    fail(playback);
    return;
  }
  window.clearTimeout(playback.seekTimer);
  playback.loadingFile = true;
  playback.seekApplied = undefined;
  playback.audio.pause();
  playback.audio.removeAttribute('src');
  playback.audio.load();
  const generation = attachmentCacheGeneration();
  const controller = new AbortController();
  playback.download = controller;
  const timeout = window.setTimeout(() => controller.abort(), VOICE_DOWNLOAD_TIMEOUT_MS);
  try {
    let blob = await downloadVoice(playback, controller.signal);
    if (blob.type.toLowerCase().split(';')[0] === VOICE_WEBM_MIME) {
      const { default: fixWebmDuration } = await import('fix-webm-duration');
      blob = await fixWebmDuration(blob, playback.duration * MS_IN_SECOND, { logger: false });
    }
    if (active !== playback) return;
    if (controller.signal.aborted || generation !== attachmentCacheGeneration())
      throw new Error('Загрузка прервана');
    playback.objectUrl = createAttachmentObjectUrl(blob);
    playback.audio.src = playback.objectUrl;
    playback.loadingFile = false;
    playback.audio.load();
    if (playback.playing) play(playback);
  } catch {
    if (active === playback) {
      playback.loadingFile = false;
      fail(playback);
    }
  } finally {
    window.clearTimeout(timeout);
    if (playback.download === controller) playback.download = undefined;
  }
}

function finishSeek(playback: Playback): void {
  window.clearTimeout(playback.seekTimer);
  playback.seekTo = undefined;
  playback.seekApplied = undefined;
  playback.audio.muted = false;
  remember(playback, playback.audio.currentTime);
  refresh();
}

function applySeek(playback: Playback): void {
  const audio = playback.audio;
  if (
    active !== playback ||
    playback.loadingFile ||
    playback.seekTo === undefined ||
    audio.readyState === 0
  )
    return;
  const target = Number.isFinite(audio.duration)
    ? Math.min(playback.seekTo, audio.duration)
    : playback.seekTo;
  playback.seekTo = target;
  if (target > 0 && !Number.isFinite(audio.duration) && !audio.seekable.length) {
    audio.muted = true;
    void loadSeekableFile(playback);
    return;
  }
  if (Math.abs(audio.currentTime - target) < VOICE_SEEK_START_TOLERANCE_SECONDS && !audio.seeking) {
    finishSeek(playback);
    return;
  }
  if (playback.seekApplied === target) return;
  playback.seekApplied = target;
  window.clearTimeout(playback.seekTimer);
  audio.muted = true;
  try {
    audio.currentTime = target;
    playback.seekTimer = window.setTimeout(() => {
      if (active !== playback || playback.seekTo === undefined) return;
      if (
        !audio.seeking &&
        Math.abs(audio.currentTime - playback.seekTo) < VOICE_SEEK_END_TOLERANCE_SECONDS
      )
        finishSeek(playback);
      else void loadSeekableFile(playback);
    }, VOICE_SEEK_TIMEOUT_MS);
  } catch {
    void loadSeekableFile(playback);
  }
}

function changePosition(source: VoiceSource, time: number): void {
  if (!Number.isFinite(time)) return;
  const position = Math.max(0, Math.min(time, source.duration));
  remember(source, position);
  if (active?.url === source.url) {
    active.seekTo = position;
    active.seekApplied = undefined;
    applySeek(active);
  }
  refresh();
}

function openPlayback(source: VoiceSource): Playback {
  if (active && !active.failed && !active.loadingFile && active.seekTo === undefined)
    remember(active, active.audio.currentTime);
  closePlayback();
  const audio = new Audio();
  const position = positions.get(source.url)?.time ?? 0;
  const playback: Playback = {
    url: source.url,
    messageId: source.messageId,
    draft: source.draft,
    duration: source.duration,
    audio,
    playing: true,
    failed: false,
    seekTo: position || undefined,
  };
  active = playback;
  audio.preload = 'none';
  audio.muted = position > 0;
  audio.src = source.url;
  audio.addEventListener('loadedmetadata', () => applySeek(playback));
  audio.addEventListener('canplay', () => applySeek(playback));
  audio.addEventListener('seeked', () => {
    if (
      active !== playback ||
      playback.loadingFile ||
      audio.seeking ||
      playback.seekTo === undefined
    )
      return;
    if (Math.abs(audio.currentTime - playback.seekTo) < VOICE_SEEK_END_TOLERANCE_SECONDS)
      finishSeek(playback);
    else void loadSeekableFile(playback);
  });
  audio.addEventListener('timeupdate', () => {
    if (active !== playback || playback.loadingFile || playback.seekTo !== undefined) return;
    remember(playback, audio.currentTime);
    refresh();
  });
  audio.addEventListener('play', () => {
    if (active !== playback) return;
    if (!playback.playing) audio.pause();
    else applySeek(playback);
  });
  audio.addEventListener('pause', () => {
    if (active !== playback || playback.loadingFile || !audio.paused) return;
    playback.playing = false;
    if (!playback.failed && playback.seekTo === undefined) remember(playback, audio.currentTime);
    refresh();
  });
  audio.addEventListener('ended', () => {
    if (active !== playback) return;
    positions.delete(playback.url);
    closePlayback();
    refresh();
  });
  audio.addEventListener('error', () => {
    if (audio.error && !playback.loadingFile) fail(playback);
  });
  return playback;
}

function toggle(source: VoiceSource): void {
  if (!source.url) return;
  const playback =
    active?.url === source.url && (!active.failed || (active.objectUrl && !active.audio.error))
      ? active
      : openPlayback(source);
  playback.failed = false;
  if (playback.playing && !playback.audio.paused) {
    playback.playing = false;
    playback.audio.pause();
  } else if (playback.loadingFile) playback.playing = !playback.playing;
  else {
    playback.playing = true;
    applySeek(playback);
    if (!playback.loadingFile) play(playback);
  }
  refresh();
}

export function bindVoicePlayers(root: ParentNode): void {
  for (const player of root.querySelectorAll<HTMLElement>('[data-voice-player]')) {
    if (controls.has(player)) continue;
    const draft = player.hasAttribute('data-voice-draft');
    const url = player.dataset.voiceUrl ?? '';
    const progress = player.querySelector<HTMLInputElement>('[data-voice-progress]')!;
    const view: VoiceControls = {
      url: draft ? (url.startsWith('blob:') ? url : '') : (attachmentSource(url) ?? ''),
      draft,
      duration: Number(progress.max),
      messageId:
        player.closest<HTMLElement>('[data-message-id]')?.dataset.messageId ??
        player.closest<HTMLElement>('[data-voice-message-id]')?.dataset.voiceMessageId,
      button: player.querySelector<HTMLButtonElement>('[data-voice-play]')!,
      progress,
      current: player.querySelector<HTMLElement>('[data-voice-current]')!,
      error: player.querySelector<HTMLElement>('[data-voice-play-error]')!,
      listeners: new AbortController(),
    };
    controls.set(player, view);
    const { signal } = view.listeners;
    view.button.addEventListener('click', () => toggle(view), { signal });
    view.progress.addEventListener(
      'input',
      () => changePosition(view, Number(view.progress.value)),
      { signal },
    );
  }
  refresh();
}

export function releaseVoicePlayers(root: Element): void {
  for (const [player, view] of controls) {
    if (root !== player && !root.contains(player)) continue;
    view.listeners.abort();
    controls.delete(player);
    if (view.draft) {
      if (active?.url === view.url) closePlayback();
      positions.delete(view.url);
    }
  }
}

export function pauseVoicePlayback(): void {
  if (!active) return;
  active.playing = false;
  if (!active.failed && !active.loadingFile && active.seekTo === undefined)
    remember(active, active.audio.currentTime);
  active.audio.pause();
  refresh();
}

export function pauseVoiceDraft(): void {
  if (active?.draft) pauseVoicePlayback();
}

export function forgetVoiceMessage(messageId: string): void {
  if (active?.messageId === messageId) closePlayback();
  for (const [url, position] of positions)
    if (position.messageId === messageId) positions.delete(url);
  refresh();
}

onAttachmentChatInvalidated((prefix, accessLost) => {
  if (!accessLost) return;
  if (active?.url.startsWith(prefix)) closePlayback();
  for (const url of positions.keys()) if (url.startsWith(prefix)) positions.delete(url);
  refresh();
});

eventBus.on('ws:event', ({ type, payload }) => {
  if (
    type === 'message.deleted' &&
    payload &&
    typeof payload === 'object' &&
    'id' in payload &&
    typeof payload.id === 'string'
  )
    forgetVoiceMessage(payload.id);
});

function clearVoicePlayback(): void {
  closePlayback();
  positions.clear();
  refresh();
}

eventBus.on('user:logout', clearVoicePlayback);
eventBus.on('user:login', clearVoicePlayback);
eventBus.on('auth:unauthorized', clearVoicePlayback);
window.addEventListener('pagehide', clearVoicePlayback);
