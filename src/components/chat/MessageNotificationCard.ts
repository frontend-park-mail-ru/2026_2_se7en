import './MessageNotificationCard.scss';
import { AvatarImage } from '@/components/core/AvatarImage.ts';
import type { MessageNotificationPreview } from '@/api/chats/chats.types.ts';
import { MessageTextIcon } from '@/components/core/Icons.ts';
import { escapeHtml } from '@/helpers/EscapeHtml.ts';
import { messageNotificationContent } from '@/helpers/Notifications.ts';

export function MessageNotificationCard(preview?: MessageNotificationPreview): string {
  const { title, body } = messageNotificationContent(
    Boolean(preview),
    preview?.title ?? '',
    preview?.body ?? '',
  );
  const initial = Array.from(title.trim())[0]?.toUpperCase() ?? '';
  return `<span class="message-notification-card">
    <span class="message-notification-card__avatar" aria-hidden="true">${preview ? AvatarImage(preview.avatar_url, initial) : MessageTextIcon}</span>
    <strong class="message-notification-card__title">${escapeHtml(title)}</strong>
    <span class="message-notification-card__time">сейчас</span>
    <span class="message-notification-card__body">${escapeHtml(body)}</span>
  </span>`;
}
