import { debugError } from '@/helpers/DebugError.ts';
import { getNotificationSettings } from '@/helpers/NotificationSettings.ts';
import type { ChatMessage, DisplayChat } from '@/api/chats/chats.types.ts';

export function messageNotificationContent(showText: boolean, title: string, body: string) {
  return showText ? { title, body } : { title: 'Уведомление', body: 'Новое сообщение' };
}

/**
 * Браузерное уведомление о новом сообщении.
 * Показываем только когда вкладка не видна и включён мастер-выключатель.
 */
export function showMessageNotification(chat: DisplayChat, message: ChatMessage): void {
  const settings = getNotificationSettings();
  if (!settings.browser) return;
  if (typeof Notification === 'undefined') return;
  if (Notification.permission === 'default') {
    // Разрешение спрашиваем при первом подходящем моменте;
    // само уведомление покажем со следующего сообщения.
    void Notification.requestPermission();
    return;
  }
  if (Notification.permission !== 'granted') return;

  const author = message.author?.nickname || chat.name || 'Собеседник';
  const text = message.type === 'sticker' ? 'отправил стикер' : (message.content ?? '');
  const { title, body } = messageNotificationContent(
    settings.showText,
    chat.name || 'Новое сообщение',
    chat.type === 'dialog' ? text : `${author}: ${text}`,
  );

  try {
    const notification = new Notification(title, {
      body,
      tag: chat.id,
      icon: settings.showText ? (chat.icon_url ?? undefined) : undefined,
    });
    notification.onclick = () => {
      window.focus();
      notification.close();
    };
  } catch (error) {
    debugError(error);
  }
}
