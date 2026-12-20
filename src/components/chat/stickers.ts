import { STICKER_OPTIONS } from '@/constants/Picker.ts';
import { escapeHtml } from '@/helpers/EscapeHtml.ts';

/** Возвращает эмодзи, связанное со стикером. */
export function stickerEmoji(stickerId?: string): string {
  return STICKER_OPTIONS.find((sticker) => sticker.id === stickerId)?.emoji ?? '🐦';
}

/** Формирует изображение стикера для пикера, сообщения и превью ответа. */
export function renderStickerImage(stickerId: string): string {
  const sticker = STICKER_OPTIONS.find((option) => option.id === stickerId);
  if (!sticker) return '<span>Стикер</span>';

  return (
    '<img class="chat-area__sticker-image" src="' +
    sticker.image +
    '" alt="Стикер ' +
    escapeHtml(sticker.emoji) +
    '" width="512" height="512" loading="lazy" decoding="async" draggable="false">'
  );
}

/** Формирует компактное превью стикера в блоке ответа на сообщение. */
export function renderStickerReplyPreview(stickerId: string, authorLabel: string): string {
  return (
    '<span class="chat-area__sticker-reply-preview"><span class="chat-area__sticker-reply-preview-image">' +
    renderStickerImage(stickerId) +
    '</span><span class="chat-area__sticker-reply-preview-copy"><span class="chat-area__sticker-reply-preview-author">' +
    escapeHtml(authorLabel) +
    '</span><span class="chat-area__sticker-reply-preview-label">Стикер ' +
    escapeHtml(stickerEmoji(stickerId)) +
    '</span></span></span>'
  );
}
