import { escapeHtml } from '@/helpers/EscapeHtml.ts';

export const STICKER_OPTIONS = [
  {
    id: '30000000-0000-0000-0000-000000000001',
    emoji: '💪',
    image: '/pictures/stickers/00-original.png',
  },
  {
    id: '30000000-0000-0000-0000-000000000002',
    emoji: '😏',
    image: '/pictures/stickers/01-sigma.png',
  },
  {
    id: '30000000-0000-0000-0000-000000000003',
    emoji: '🤷',
    image: '/pictures/stickers/02-67.png',
  },
  {
    id: '30000000-0000-0000-0000-000000000004',
    emoji: '😎',
    image: '/pictures/stickers/03-cool.png',
  },
  {
    id: '30000000-0000-0000-0000-000000000005',
    emoji: '👋',
    image: '/pictures/stickers/04-hello.png',
  },
  {
    id: '30000000-0000-0000-0000-000000000006',
    emoji: '👍',
    image: '/pictures/stickers/05-like.png',
  },
  {
    id: '30000000-0000-0000-0000-000000000007',
    emoji: '😂',
    image: '/pictures/stickers/06-haha.png',
  },
  {
    id: '30000000-0000-0000-0000-000000000008',
    emoji: '❤️',
    image: '/pictures/stickers/07-love.png',
  },
  {
    id: '30000000-0000-0000-0000-000000000009',
    emoji: '🤦',
    image: '/pictures/stickers/08-facepalm.png',
  },
  {
    id: '30000000-0000-0000-0000-00000000000a',
    emoji: '😡',
    image: '/pictures/stickers/09-rage.png',
  },
  {
    id: '30000000-0000-0000-0000-00000000000b',
    emoji: '🚀',
    image: '/pictures/stickers/10-delivery.png',
  },
  {
    id: '30000000-0000-0000-0000-00000000000c',
    emoji: '🥺',
    image: '/pictures/stickers/11-please.png',
  },
  {
    id: '30000000-0000-0000-0000-00000000000d',
    emoji: '🤔',
    image: '/pictures/stickers/12-peek.png',
  },
  {
    id: '30000000-0000-0000-0000-00000000000e',
    emoji: '😴',
    image: '/pictures/stickers/13-sleep.png',
  },
  {
    id: '30000000-0000-0000-0000-00000000000f',
    emoji: '☕',
    image: '/pictures/stickers/14-coffee.png',
  },
  {
    id: '30000000-0000-0000-0000-000000000010',
    emoji: '💻',
    image: '/pictures/stickers/15-working.png',
  },
  {
    id: '30000000-0000-0000-0000-000000000011',
    emoji: '😱',
    image: '/pictures/stickers/16-shock.png',
  },
  {
    id: '30000000-0000-0000-0000-000000000012',
    emoji: '📞',
    image: '/pictures/stickers/17-call.png',
  },
  {
    id: '30000000-0000-0000-0000-000000000013',
    emoji: '🫡',
    image: '/pictures/stickers/18-salute.png',
  },
  {
    id: '30000000-0000-0000-0000-000000000014',
    emoji: '🏋️',
    image: '/pictures/stickers/19-strong.png',
  },
  {
    id: '30000000-0000-0000-0000-000000000015',
    emoji: '🌹',
    image: '/pictures/stickers/20-rose.png',
  },
  {
    id: '30000000-0000-0000-0000-000000000016',
    emoji: '🎉',
    image: '/pictures/stickers/21-party.png',
  },
  {
    id: '30000000-0000-0000-0000-000000000017',
    emoji: '✋',
    image: '/pictures/stickers/22-stop.png',
  },
  {
    id: '30000000-0000-0000-0000-000000000018',
    emoji: '😮‍💨',
    image: '/pictures/stickers/23-done.png',
  },
] as const;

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
