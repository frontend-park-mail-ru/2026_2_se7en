import { debugError } from '@/helpers/DebugError.ts';
import type { ChatMessage, DisplayChat } from '@/api/chats/chats.types.ts';

/**
 * Браузерное уведомление о новом сообщении.
 * Показываем только когда вкладка не видна.
 */
export function showMessageNotification(chat: DisplayChat, message: ChatMessage): void {
  if (typeof Notification === 'undefined') return;
  if (Notification.permission === 'default') {
    // Разрешение спрашиваем при первом подходящем моменте;
    // само уведомление покажем со следующего сообщения.
    void Notification.requestPermission();
    return;
  }
  if (Notification.permission !== 'granted') return;

  const title = chat.name || 'Новое сообщение';
  const body = message.type === 'sticker' ? 'Отправил стикер' : (message.content ?? '');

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
