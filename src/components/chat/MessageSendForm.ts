import { Button } from '@/components/core/Button.ts';
import { EMOJI_OPTIONS } from '@/constants/Picker.ts';
import { KAOMOJI_OPTIONS } from './kaomoji.ts';
import { MessageReplyPreview } from './MessageReplyPreview.ts';
import { escapeHtml } from '@/helpers/EscapeHtml.ts';
import type { MessagePickerTab, MessageReplyView } from './chat.types.ts';
import { STICKER_OPTIONS, renderStickerImage } from './stickers.ts';
export { STICKER_OPTIONS, stickerEmoji } from './stickers.ts';

interface MessageSendFormOptions {
  draft?: string;
  sending?: boolean;
  replyingTo?: MessageReplyView;
  placeholder?: string;
  pickerOpen?: boolean;
  pickerTab?: MessagePickerTab;
}

const asset = (name: string): string => `/design-assets/${name}`;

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
    text: `<img src="${asset('5a40e.svg')}" alt="" width="20" height="20">`,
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
  const send = input.form?.querySelector<HTMLButtonElement>('.chat-area__send');
  if (send && !send.disabled) input.form?.requestSubmit(send);
  return true;
}

/** Та же кнопка отправки используется в форме сообщения и комментария. */
export function MessageSendButton({ disabled = false }: { disabled?: boolean } = {}): string {
  return Button({
    text: `<img src="${asset('1dc80.svg')}" alt="" width="20" height="20">`,
    type: 'submit',
    mode: 'unstyled',
    className: 'chat-area__send',
    ariaLabel: 'Отправить сообщение',
    disabled,
  });
}

/** Формирует HTML-разметку формы отправки сообщения. */
export function MessageSendForm({
  draft = '',
  sending,
  replyingTo,
  placeholder = 'Напишите сообщение…',
  pickerOpen = false,
  pickerTab = 'emoji',
}: MessageSendFormOptions): string {
  return `
    <form class="chat-area__composer${replyingTo ? ' chat-area__composer_reply' : ''}" data-message-form>
      ${replyingTo ? MessageReplyPreview({ replyingTo }) : ''}
      ${Button({ text: '<span class="chat-area__attach-icon" aria-hidden="true"></span>', mode: 'unstyled', className: 'chat-area__attach', ariaLabel: 'Прикрепить файл', title: 'Прикрепить файл', attrs: { 'data-message-attach': '' } })}
      <div class="chat-area__input-wrap">
        <textarea name="message" rows="1" spellcheck="false" maxlength="4096" placeholder="${escapeHtml(placeholder)}" aria-label="Сообщение" data-message-input>
${escapeHtml(draft)}</textarea>
      </div>
      ${MessagePickerButton(pickerOpen)}
      ${MessageSendButton({ disabled: !draft.trim() || Boolean(sending) })}
      ${renderMessagePicker(pickerOpen, pickerTab)}
    </form>
  `;
}
