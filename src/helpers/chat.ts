import { stickerEmoji } from '@/components/chat/stickers.ts';
import type { Chat, ChatMessage, DisplayChat } from '@/api/chats/chats.types.ts';

/**
 * Форматирует дату последнего сообщения.
 */
export function formatMessageTime(messageDate: Date | null): string {
  if (!messageDate || Number.isNaN(messageDate.getTime())) {
    return '';
  }
  const now = new Date();

  const isSameDay = (left: Date, right: Date): boolean =>
    left.getFullYear() === right.getFullYear() &&
    left.getMonth() === right.getMonth() &&
    left.getDate() === right.getDate();

  if (isSameDay(messageDate, now)) {
    return messageDate.toLocaleTimeString('ru-RU', {
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);

  if (isSameDay(messageDate, yesterday)) {
    return 'вчера';
  }

  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  const startOfMessageDay = new Date(
    messageDate.getFullYear(),
    messageDate.getMonth(),
    messageDate.getDate(),
  );

  const daysAgo = Math.floor((startOfToday.getTime() - startOfMessageDay.getTime()) / 86_400_000);

  if (daysAgo > 1 && daysAgo < 7) {
    return messageDate.toLocaleDateString('ru-RU', {
      weekday: 'short',
    });
  }

  return messageDate.toLocaleDateString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    ...(messageDate.getFullYear() !== now.getFullYear() ? { year: 'numeric' as const } : {}),
  });
}

/** Форматирует разделитель дня в истории переписки. */
export function formatMessageDate(messageDate: Date | null): string {
  if (!messageDate || Number.isNaN(messageDate.getTime())) return '';

  const today = new Date();
  const isSameDay = (left: Date, right: Date): boolean =>
    left.getFullYear() === right.getFullYear() &&
    left.getMonth() === right.getMonth() &&
    left.getDate() === right.getDate();

  if (isSameDay(messageDate, today)) return 'Сегодня';

  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  if (isSameDay(messageDate, yesterday)) return 'Вчера';

  return messageDate.toLocaleDateString('ru-RU', {
    day: '2-digit',
    month: 'long',
    ...(messageDate.getFullYear() !== today.getFullYear() ? { year: 'numeric' as const } : {}),
  });
}

/** Возвращает инициалы из первых двух слов имени. */
export function getChatInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0] ?? '')
    .join('')
    .toUpperCase();
}

/** Склоняет слово «подписчик» после числа. */
export function formatSubscriberCount(count: number): string {
  const value = Math.abs(Math.trunc(count));
  const lastTwo = value % 100;
  const last = value % 10;
  const word =
    lastTwo >= 11 && lastTwo <= 14
      ? 'подписчиков'
      : last === 1
        ? 'подписчик'
        : last >= 2 && last <= 4
          ? 'подписчика'
          : 'подписчиков';
  return `${count.toLocaleString('ru-RU')} ${word}`;
}

/** Форматирует счётчик просмотров публикации: 1 200 → «1,2 тыс.». */
export function formatViewsCount(views: number): string {
  if (views >= 1_000_000) {
    const millions = Math.round(views / 100_000) / 10;
    return `${String(millions).replace('.', ',')} млн`;
  }

  if (views >= 1000) {
    const thousands = views >= 100_000 ? Math.round(views / 1000) : Math.round(views / 100) / 10;
    return `${String(thousands).replace('.', ',')} тыс.`;
  }

  return String(views);
}

/**
 * Преобразует чат из ответа backend в формат для UI.
 */
export function attachmentCaption(
  message: Pick<ChatMessage, 'content' | 'type' | 'attachments'>,
): string {
  if (message.content) return message.content;
  if (message.type !== 'attachment') return '';
  if (message.attachments?.[0]?.kind === 'voice') return 'Голосовое сообщение';
  const count = message.attachments?.length ?? 0;
  if (count > 1) return `Альбом · ${count} ${count < 5 ? 'файла' : 'файлов'}`;
  const item = message.attachments?.[0];
  return item?.kind === 'image'
    ? 'Фото'
    : item?.kind === 'video'
      ? 'Видео'
      : (item?.name ?? 'Вложение');
}

export function updateReplyPreview(current: ChatMessage, updated: ChatMessage): ChatMessage {
  if (current.reply_to?.id !== updated.id) return current;
  const deleted = updated.is_deleted || updated.deleted_for_me;
  return {
    ...current,
    reply_to: {
      ...current.reply_to,
      content: deleted ? null : attachmentCaption(updated),
      is_deleted: deleted,
    },
  };
}

export function toDisplayChat(chat: Chat): DisplayChat {
  const name = chat.name ?? '';

  const initials = getChatInitials(name);

  const createdAt = chat.last_message?.created_at ?? chat.created_at;

  const messageDate = createdAt ? new Date(createdAt) : null;

  return {
    ...chat,
    initials,
    isOnline: chat.is_online ?? false,
    isMuted: chat.is_muted,
    time: formatMessageTime(messageDate),
    lastMessage:
      chat.last_message?.type === 'sticker'
        ? 'Стикер ' + stickerEmoji(chat.last_message.sticker_id ?? undefined)
        : chat.last_message?.content ||
          (chat.last_message?.type === 'attachment' ? 'Вложение' : ''),
    unreadCount: chat.unread_count ?? 0,
  };
}

function sameFields<T extends object>(left: T, right: T): boolean {
  const keys = Object.keys(left) as (keyof T)[];
  return (
    keys.length === Object.keys(right).length &&
    keys.every(
      (key) => Object.prototype.hasOwnProperty.call(right, key) && left[key] === right[key],
    )
  );
}

export function sameDisplayChat(left: DisplayChat, right: DisplayChat): boolean {
  const { last_message: a, ...leftFields } = left;
  const { last_message: b, ...rightFields } = right;
  return sameFields(leftFields, rightFields) && (a === b || Boolean(a && b && sameFields(a, b)));
}

export function sortChatsByLastMessage(chats: DisplayChat[]): DisplayChat[] {
  return [...chats].sort((left, right) => {
    const leftDate = left.last_message?.created_at ?? left.created_at ?? '';
    const rightDate = right.last_message?.created_at ?? right.created_at ?? '';

    return Date.parse(rightDate) - Date.parse(leftDate);
  });
}
