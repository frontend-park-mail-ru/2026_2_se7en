import { debugError } from '@/helpers/DebugError.ts';
import { getNotificationSettings } from '@/helpers/NotificationSettings.ts';
import type { ChatMessage, DisplayChat } from '@/api/chats/chats.types.ts';

const shown = new Map<string, Notification>();

export function clearSystemNotifications(): void {
  for (const notification of shown.values()) notification.close();
  shown.clear();
}

export function messageNotificationContent(showText: boolean, title: string, body: string) {
  return showText ? { title, body } : { title: 'Уведомление', body: 'Новое сообщение' };
}

/**
 * Браузерное уведомление о новом сообщении.
 * Показываем только когда вкладка не видна и включён мастер-выключатель.
 */
export function showMessageNotification(chat: DisplayChat, message: ChatMessage): void {
  const settings = getNotificationSettings();
  if (!settings.browser || !document.hidden) return;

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
      silent: !settings.sound,
      icon: settings.showText ? (chat.icon_url ?? undefined) : undefined,
    });
    shown.set(chat.id, notification);
    notification.onclose = () => {
      if (shown.get(chat.id) === notification) shown.delete(chat.id);
    };
    notification.onclick = () => {
      window.focus();
      notification.close();
    };
  } catch (error) {
    debugError(error);
  }
}
