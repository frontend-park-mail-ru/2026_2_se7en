import { Button } from '@/components/core/Button.ts';
import { MessageReplyPreview } from './MessageReplyPreview.ts';
import type { VoiceRecordingView } from './VoiceRecorder.ts';
import { attachmentIcon } from './attachments/AttachmentIcons.ts';
import { designAsset } from '@/helpers/PublicArt.ts';
import { escapeHtml } from '@/helpers/EscapeHtml.ts';
import { renderStickerImage } from './stickers.ts';
import { EMOJI_OPTIONS, KAOMOJI_OPTIONS, STICKER_OPTIONS } from '@/constants/Picker.ts';
import type { MessagePickerTab, MessageReplyView } from './chat.types.ts';
import { VoicePlayer, voiceTime } from './VoicePlayer.ts';
export { stickerEmoji } from './stickers.ts';

const SEND_ICON = `<img src="${designAsset('1dc80.svg')}" alt="" width="20" height="20">`;

interface MessageSendFormOptions {
  draft?: string;
  sending?: boolean;
  voice?: VoiceRecordingView;
  replyingTo?: MessageReplyView;
  placeholder?: string;
  pickerOpen?: boolean;
  pickerTab?: MessagePickerTab;
}

/** Формирует общий пикер эмодзи, стикеров и каомодзи для формы сообщения. */
export function renderMessagePicker(
  open: boolean,
  tab: MessagePickerTab,
  { showStickerTab = true }: { showStickerTab?: boolean } = {},
): string {
  if (!open) return '';
  const effectiveTab = !showStickerTab && tab === 'stickers' ? 'emoji' : tab;
  const tabs: { id: MessagePickerTab; label: string }[] = [
    { id: 'emoji', label: 'Эмодзи' },
    ...(showStickerTab ? [{ id: 'stickers' as const, label: 'Стикеры' }] : []),
    { id: 'kaomoji', label: 'Каомодзи' },
  ];
  const tabButtons = tabs
    .map(({ id, label }) =>
      Button({
        text: label,
        mode: 'unstyled',
        className:
          'chat-area__picker-tab' + (effectiveTab === id ? ' chat-area__picker-tab_active' : ''),
        ariaLabel: label,
        title: id === 'kaomoji' ? 'Японские текстовые смайлики' : label,
        attrs: { 'data-picker-tab': id, role: 'tab', 'aria-selected': String(effectiveTab === id) },
      }),
    )
    .join('');
  let grid: string;
  if (effectiveTab === 'stickers') {
    grid = STICKER_OPTIONS.map((sticker) =>
      Button({
        text:
          '<span class="chat-area__sticker-preview">' + renderStickerImage(sticker.id) + '</span>',
        mode: 'unstyled',
        className: 'chat-area__picker-item chat-area__picker-sticker',
        ariaLabel: 'Отправить стикер ' + sticker.emoji,
        attrs: { 'data-picker-sticker': sticker.id },
      }),
    ).join('');
  } else if (effectiveTab === 'kaomoji') {
    grid = KAOMOJI_OPTIONS.map((kaomoji) =>
      Button({
        text: escapeHtml(kaomoji),
        mode: 'unstyled',
        className: 'chat-area__picker-item chat-area__picker-kaomoji',
        ariaLabel: kaomoji,
        attrs: { 'data-picker-text': kaomoji },
      }),
    ).join('');
  } else {
    grid = EMOJI_OPTIONS.map((emoji) =>
      Button({
        text: emoji,
        mode: 'unstyled',
        className: 'chat-area__picker-item chat-area__picker-emoji',
        ariaLabel: emoji,
        attrs: { 'data-picker-text': emoji },
      }),
    ).join('');
  }
  return [
    '<div class="chat-area__picker" data-message-picker role="dialog" aria-label="Выбор эмодзи, стикеров и каомодзи">',
    '<div class="chat-area__picker-tabs' +
      (showStickerTab ? '' : ' chat-area__picker-tabs_text-only') +
      '" role="tablist" aria-label="Разделы смайликов">',
    tabButtons,
    '</div>',
    '<div class="chat-area__picker-grid chat-area__picker-grid_' +
      effectiveTab +
      '" data-picker-grid="' +
      effectiveTab +
      '" role="tabpanel" aria-label="' +
      tabs.find(({ id }) => id === effectiveTab)?.label +
      '">' +
      grid +
      '</div>',
    '</div>',
  ].join('');
}

/** Формирует кнопку открытия пикера эмодзи, стикеров и каомодзи. */
export function MessagePickerButton(open = false): string {
  return Button({
    text: `<img src="${designAsset('5a40e.svg')}" alt="" width="20" height="20">`,
    mode: 'unstyled',
    className: `chat-area__emoji${open ? ' chat-area__emoji_active' : ''}`,
    ariaLabel: 'Добавить эмодзи',
    title: 'Эмодзи, стикеры и каомодзи',
    attrs: { 'data-message-emoji': '' },
  });
}

/** Enter отправляет сообщение, Shift+Enter добавляет строку. */
export function handleMessageSendKeydown(event: KeyboardEvent): boolean {
  const input = event.target;
  if (
    event.key !== 'Enter' ||
    event.shiftKey ||
    event.isComposing ||
    !(input instanceof HTMLTextAreaElement) ||
    !input.matches('[data-message-input], [data-channel-comment-input]')
  )
    return false;

  event.preventDefault();
  const send = input.form?.querySelector<HTMLButtonElement>('button[type=submit].chat-area__send');
  if (send && !send.disabled && !send.hidden) input.form?.requestSubmit(send);
  return true;
}

/** Та же кнопка отправки используется в форме сообщения и комментария. */
export function MessageSendButton({
  disabled = false,
  hidden = false,
}: { disabled?: boolean; hidden?: boolean } = {}): string {
  return Button({
    text: SEND_ICON,
    type: 'submit',
    mode: 'unstyled',
    className: 'chat-area__send',
    ariaLabel: 'Отправить сообщение',
    attrs: hidden ? { hidden: '' } : undefined,
    disabled,
  });
}

function voiceButton(
  icon: 'mic' | 'stop' | 'trash' | 'send',
  action: string,
  label: string,
  disabled = false,
  hidden = false,
): string {
  return Button({
    mode: 'unstyled',
    className: icon === 'trash' ? 'chat-area__attach voice-composer__cancel' : 'chat-area__send',
    ariaLabel: label,
    title: label,
    disabled,
    attrs: { 'data-voice-action': action, ...(hidden ? { hidden: '' } : {}) },
    text: icon === 'send' ? SEND_ICON : attachmentIcon(icon),
  });
}

function voiceComposer(voice: VoiceRecordingView, reply?: MessageReplyView): string {
  const preview = voice.phase === 'preview' || voice.phase === 'sending';
  const recording = voice.phase === 'recording';
  const status =
    voice.phase === 'requesting'
      ? 'Подключение микрофона…'
      : voice.phase === 'finishing'
        ? 'Подготовка записи…'
        : 'Запись…';
  return `<form class="chat-area__composer voice-composer${reply ? ' chat-area__composer_reply' : ''}" data-message-form>
    ${reply ? MessageReplyPreview({ replyingTo: reply }) : ''}
    <div class="voice-composer__row">
      ${voiceButton('trash', 'cancel', 'Удалить запись')}
      ${preview && voice.url ? VoicePlayer(voice.url, voice.duration, true) : `<div class="voice-composer__record"><span class="voice-composer__dot"></span>${status}<strong data-voice-timer>${voiceTime(voice.duration)}</strong></div>`}
      ${preview ? voiceButton('send', 'send', voice.phase === 'sending' ? 'Отправка голосового' : 'Отправить голосовое', voice.phase === 'sending') : voiceButton('stop', 'stop', 'Остановить запись', !recording)}
    </div>
  </form>`;
}

/** Формирует HTML-разметку формы отправки сообщения. */
export function MessageSendForm({
  draft = '',
  sending,
  voice,
  replyingTo,
  placeholder = 'Напишите сообщение…',
  pickerOpen = false,
  pickerTab = 'emoji',
}: MessageSendFormOptions): string {
  if (voice) return voiceComposer(voice, replyingTo);
  const hasText = Boolean(draft.trim());
  return `
    <form class="chat-area__composer${replyingTo ? ' chat-area__composer_reply' : ''}" data-message-form>
      ${replyingTo ? MessageReplyPreview({ replyingTo }) : ''}
      ${Button({ text: '<span class="chat-area__attach-icon" aria-hidden="true"></span>', mode: 'unstyled', className: 'chat-area__attach', ariaLabel: 'Прикрепить файл', title: 'Прикрепить файл', attrs: { 'data-message-attach': '' } })}
      <div class="chat-area__input-wrap">
        <textarea name="message" rows="1" spellcheck="false" maxlength="4096" placeholder="${escapeHtml(placeholder)}" aria-label="Сообщение" data-message-input>
${escapeHtml(draft)}</textarea>
      </div>
      ${MessagePickerButton(pickerOpen)}
      ${MessageSendButton({ disabled: !hasText || Boolean(sending), hidden: !hasText })}
      ${voiceButton('mic', 'start', 'Записать голосовое', Boolean(sending), hasText)}
      ${renderMessagePicker(pickerOpen, pickerTab)}
    </form>
  `;
}
