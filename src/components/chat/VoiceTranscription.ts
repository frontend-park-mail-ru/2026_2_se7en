import './VoiceMessage.scss';
import { AttachmentsApi } from '@/api/chats/attachments/AttachmentsApi.ts';
import { MS_IN_SECOND } from '@/constants/Time.ts';
import { STATUSES } from '@/constants/Statuses.ts';
import { VoicePlayer } from './VoicePlayer.ts';
import { escapeHtml } from '@/helpers/EscapeHtml.ts';
import { eventBus } from '@/helpers/EventBus.ts';
import {
  attachmentSource,
  onAttachmentChatInvalidated,
} from './attachments/AttachmentMediaCache.ts';

const POLL_INTERVAL_MS = 2 * MS_IN_SECOND;
const TRANSCRIPTION_LABEL = 'Расшифровать через Groq (аудио отправляется в сервис)';
const COLLAPSE_LABEL = 'Свернуть расшифровку';
const TRANSCRIPTION_ERROR = 'Не удалось расшифровать сообщение. Попробуйте ещё раз.';

interface TranscriptionView {
  source: string;
  button: HTMLButtonElement;
  panel: HTMLElement;
  text: HTMLElement;
  retry: HTMLButtonElement;
  open: boolean;
  controller?: AbortController;
  listeners: AbortController;
}

const views = new Map<HTMLElement, TranscriptionView>();

export function VoiceMessage(source: string, duration: number): string {
  const player = VoicePlayer(source, duration);
  if (!source) return player;
  return `<div class="voice-message" data-voice-transcription="${escapeHtml(source)}">
    <div class="voice-message__row">
      ${player}
      <button type="button" class="voice-transcription__button" title="${TRANSCRIPTION_LABEL}" aria-label="${TRANSCRIPTION_LABEL}" aria-expanded="false">
        <svg class="voice-transcription__icon" aria-hidden="true" focusable="false" viewBox="0 0 18 18" fill="none"><path d="M3 5h12M3 9h9M3 13h7" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
        <svg class="voice-transcription__chevron" aria-hidden="true" focusable="false" viewBox="0 0 16 16" fill="none"><path d="M4 6l4 4 4-4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </button>
    </div>
    <div class="voice-transcription__panel" aria-hidden="true">
      <div class="voice-transcription__content">
        <div class="voice-transcription__text" aria-live="polite"></div>
        <button type="button" class="voice-transcription__retry" title="${TRANSCRIPTION_LABEL}" aria-label="Повторить расшифровку через Groq (аудио отправляется в сервис)" hidden>Повторить</button>
      </div>
    </div>
  </div>`;
}

function hide(view: TranscriptionView, clear = false): void {
  view.controller?.abort();
  view.controller = undefined;
  view.open = false;
  view.panel.classList.remove('is-open');
  view.panel.setAttribute('aria-hidden', 'true');
  view.retry.hidden = true;
  if (clear) view.text.textContent = '';
  view.button.title = TRANSCRIPTION_LABEL;
  view.button.setAttribute('aria-label', TRANSCRIPTION_LABEL);
  view.button.setAttribute('aria-expanded', 'false');
}

function showError(view: TranscriptionView, message: string): void {
  view.text.textContent = message;
  view.retry.hidden = false;
}

async function openTranscription(element: HTMLElement, view: TranscriptionView): Promise<void> {
  view.controller?.abort();
  const controller = new AbortController();
  view.controller = controller;
  const { signal } = controller;
  const current = () => element.isConnected && !signal.aborted && view.controller === controller;
  view.open = true;
  view.retry.hidden = true;
  view.text.textContent = 'Загрузка…';
  view.panel.classList.add('is-open');
  view.panel.setAttribute('aria-hidden', 'false');
  view.button.title = COLLAPSE_LABEL;
  view.button.setAttribute('aria-label', COLLAPSE_LABEL);
  view.button.setAttribute('aria-expanded', 'true');

  try {
    let result = await AttachmentsApi.transcription(view.source, false, signal);
    if (!current()) return;
    if (result.success && (result.data.state === 'idle' || result.data.state === 'failed')) {
      result = await AttachmentsApi.transcription(view.source, true, signal);
    }
    while (current() && result.success && result.data.state === 'pending') {
      view.text.textContent = 'Распознаём…';
      await new Promise<void>((resolve) => window.setTimeout(resolve, POLL_INTERVAL_MS));
      if (!current()) return;
      result = await AttachmentsApi.transcription(view.source, false, signal);
    }
    if (!current()) return;
    if (!result.success) {
      if (result.status === STATUSES.FORBIDDEN || result.status === STATUSES.NOT_FOUND) {
        view.text.textContent = 'Голосовое сообщение недоступно.';
        return;
      }
      showError(view, TRANSCRIPTION_ERROR);
      return;
    }
    switch (result.data.state) {
      case 'ready':
        view.text.textContent = result.data.text || 'Речь не распознана.';
        break;
      case 'rate_limited':
        showError(view, 'Достигнут лимит запросов. Попробуйте позже.');
        break;
      case 'busy':
        showError(view, 'Сервис занят. Попробуйте чуть позже.');
        break;
      case 'unavailable':
        showError(view, 'Расшифровка пока недоступна.');
        break;
      default:
        showError(view, TRANSCRIPTION_ERROR);
    }
  } catch {
    if (current()) showError(view, TRANSCRIPTION_ERROR);
  } finally {
    if (view.controller === controller) view.controller = undefined;
  }
}

export function bindVoiceTranscriptions(root: ParentNode): void {
  for (const element of views.keys()) {
    if (!element.isConnected) releaseVoiceTranscriptions(element);
  }
  for (const element of root.querySelectorAll<HTMLElement>('[data-voice-transcription]')) {
    if (views.has(element)) continue;
    const source = attachmentSource(element.dataset.voiceTranscription ?? '');
    const button = element.querySelector<HTMLButtonElement>('.voice-transcription__button');
    const panel = element.querySelector<HTMLElement>('.voice-transcription__panel');
    const text = element.querySelector<HTMLElement>('.voice-transcription__text');
    const retry = element.querySelector<HTMLButtonElement>('.voice-transcription__retry');
    if (!source || !button || !panel || !text || !retry) continue;
    const view = {
      source,
      button,
      panel,
      text,
      retry,
      open: false,
      listeners: new AbortController(),
    };
    views.set(element, view);
    button.addEventListener(
      'click',
      (event) => {
        event.stopPropagation();
        if (view.open) hide(view);
        else void openTranscription(element, view);
      },
      { signal: view.listeners.signal },
    );
    retry.addEventListener(
      'click',
      (event) => {
        event.stopPropagation();
        button.focus();
        void openTranscription(element, view);
      },
      { signal: view.listeners.signal },
    );
  }
}

export function releaseVoiceTranscriptions(root: Element): void {
  for (const [element, view] of views) {
    if (root !== element && !root.contains(element)) continue;
    hide(view, true);
    view.listeners.abort();
    views.delete(element);
  }
}

onAttachmentChatInvalidated((prefix, accessLost) => {
  if (!accessLost) return;
  for (const view of views.values()) if (view.source.startsWith(prefix)) hide(view, true);
});

function clearTranscriptions(): void {
  for (const view of views.values()) hide(view, true);
}

eventBus.on('user:logout', clearTranscriptions);
eventBus.on('user:login', clearTranscriptions);
eventBus.on('auth:unauthorized', clearTranscriptions);
window.addEventListener('pagehide', clearTranscriptions);
