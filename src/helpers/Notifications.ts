import { debugError } from '@/helpers/DebugError.ts';
import { getNotificationSettings } from '@/helpers/NotificationSettings.ts';
import type { ChatMessage, DisplayChat } from '@/api/chats/chats.types.ts';

/**
 * Браузерное уведомление о новом сообщении.
 * Показываем только когда вкладка не видна и включён мастер-выключатель.
 */
export function showMessageNotification(chat: DisplayChat, message: ChatMessage): void {
  if (!getNotificationSettings().browser) return;
  if (typeof Notification === 'undefined') return;
  if (Notification.permission === 'default') {
    // Разрешение спрашиваем при первом подходящем моменте;
    // само уведомление покажем со следующего сообщения.
    void Notification.requestPermission();
    return;
  }
  if (Notification.permission !== 'granted') return;

  const title = chat.name || 'Новое сообщение';
  const authorName = message.author?.nickname || chat.name || 'Собеседник';
  let body = 'Новое сообщение';
  if (getNotificationSettings().showText) {
    body =
      message.type === 'sticker'
        ? `${authorName}: отправил стикер`
        : `${authorName}: ${message.content ?? ''}`;
  }

  try {
    const notification = new Notification(title, {
      body,
      tag: chat.id,
      icon: chat.icon_url ?? undefined,
    });
    notification.onclick = () => {
      window.focus();
      notification.close();
    };
  } catch (error) {
    debugError(error);
  }
}
