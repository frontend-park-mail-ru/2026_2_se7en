import { Button } from '@/components/core/Button.ts';
import { MessageReplyPreview } from './MessageReplyPreview.ts';
import type { MessageReplyView } from './chat.types.ts';
import { escapeHtml } from '@/helpers/EscapeHtml.ts';
import { STICKER_OPTIONS, renderStickerImage } from './stickers.ts';
export { STICKER_OPTIONS, stickerEmoji } from './stickers.ts';

interface MessageSendFormOptions {
  draft?: string;
  sending?: boolean;
  replyingTo?: MessageReplyView;
  placeholder?: string;
  pickerOpen?: boolean;
  pickerTab?: 'emoji' | 'stickers';
}

const asset = (name: string): string => `/design-assets/${name}`;

export const EMOJI_OPTIONS = [
  '😀',
  '😊',
  '😂',
  '🥰',
  '😍',
  '😘',
  '😜',
  '😇',
  '😢',
  '😁',
  '🤩',
  '😃',
  '😎',
  '😉',
  '👍',
  '🖤',
  '💥',
  '😈',
  '😻',
  '🙏',
  '🤣',
  '😡',
  '😋',
  '🙈',
  '😅',
  '😏',
  '🤗',
  '😱',
  '🤓',
  '✨',
  '🎉',
  '😄',
  '😐',
  '😮',
  '😴',
  '🤭',
  '🤠',
  '💯',
  '🔥',
  '💔',
  '✅',
  '👋',
];

/** Формирует пикер эмодзи и стикеров для формы отправки. */
export function renderMessagePicker(
  open: boolean,
  tab: 'emoji' | 'stickers',
  { showStickerTab = true }: { showStickerTab?: boolean } = {},
): string {
  if (!open) return '';
  const effectiveTab = showStickerTab ? tab : 'emoji';
  const emojiGrid = EMOJI_OPTIONS.map((emoji) =>
    Button({
      text: emoji,
      mode: 'unstyled',
      className: 'chat-area__picker-item chat-area__picker-emoji',
      ariaLabel: emoji,
      attrs: { 'data-picker-emoji': emoji },
    }),
  ).join('');
  const stickerGrid = STICKER_OPTIONS.map((sticker) =>
    Button({
      text:
        '<span class="chat-area__sticker-preview">' + renderStickerImage(sticker.id) + '</span>',
      mode: 'unstyled',
      className: 'chat-area__picker-item chat-area__picker-sticker',
      ariaLabel: 'Отправить стикер ' + sticker.emoji,
      attrs: { 'data-picker-sticker': sticker.id },
    }),
  ).join('');
  const grid = effectiveTab === 'emoji' ? emojiGrid : stickerGrid;
  const activeEmoji = effectiveTab === 'emoji' ? ' chat-area__picker-tab_active' : '';
  const activeStickers = effectiveTab === 'stickers' ? ' chat-area__picker-tab_active' : '';
  return [
    '<div class="chat-area__picker" data-message-picker role="dialog" aria-label="Выбор эмодзи и стикеров">',
    '<div class="chat-area__picker-tabs' +
      (showStickerTab ? '' : ' chat-area__picker-tabs_single') +
      '" role="tablist">',
    Button({
      text: 'Эмодзи',
      mode: 'unstyled',
      className: 'chat-area__picker-tab' + activeEmoji,
      ariaLabel: 'Эмодзи',
      attrs: { 'data-picker-tab': 'emoji', role: 'tab' },
    }),
    showStickerTab
      ? Button({
          text: 'Стикеры',
          mode: 'unstyled',
          className: 'chat-area__picker-tab' + activeStickers,
          ariaLabel: 'Стикеры',
          attrs: { 'data-picker-tab': 'stickers', role: 'tab' },
        })
      : '',
    '</div>',
    '<div class="chat-area__picker-grid' +
      (effectiveTab === 'stickers' ? ' chat-area__picker-grid_stickers' : '') +
      '" data-picker-grid>' +
      grid +
      '</div>',
    '</div>',
  ].join('');
}

/** Формирует кнопку открытия пикера эмодзи и стикеров. */
export function MessagePickerButton(open = false): string {
  return Button({
    text: `<img src="${asset('5a40e.svg')}" alt="" width="19" height="19">`,
    mode: 'unstyled',
    className: `chat-area__emoji${open ? ' chat-area__emoji_active' : ''}`,
    ariaLabel: 'Добавить эмодзи',
    title: 'Эмодзи и стикеры',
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
      ${Button({ text: `<img src="${asset('f4e99.svg')}" alt="" width="19" height="19">`, mode: 'unstyled', className: 'chat-area__attach', ariaLabel: 'Прикрепить файл', title: 'Вложения скоро появятся', disabled: true, attrs: { 'data-message-attach': '' } })}
      <div class="chat-area__input-wrap">
        <textarea name="message" rows="1" spellcheck="false" maxlength="4096" placeholder="${escapeHtml(placeholder)}" aria-label="Сообщение" data-message-input>
${escapeHtml(draft)}</textarea>
        ${MessagePickerButton(pickerOpen)}
      </div>
      ${MessageSendButton({ disabled: !draft.trim() || Boolean(sending) })}
      ${renderMessagePicker(pickerOpen, pickerTab)}
    </form>
  `;
}
