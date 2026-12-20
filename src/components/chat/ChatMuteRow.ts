import './ChatMuteRow.scss';
import { BellIcon } from '@/components/core/Icons.ts';
import { ToggleSwitch } from '@/components/core/ToggleSwitch.ts';

export interface ChatMuteRowParams {
  entity: 'этого диалога' | 'этой группы' | 'этого канала';
  isMuted?: boolean;
}

/**
 * Строка «Уведомления» с переключателем на инфо-экранах
 * (профиль пользователя, группа, канал). Клик по строке обрабатывает
 * владелец экрана.
 */
export function chatMuteRow({ entity, isMuted }: ChatMuteRowParams): string {
  if (isMuted === undefined) return '';
  const state = isMuted ? 'Выключены' : 'Включены';
  return `
    <div class="chat-mute-row" data-chat-mute-toggle>
      <span class="chat-mute-row__icon">${BellIcon}</span>
      <div class="chat-mute-row__text">
        <p class="chat-mute-row__title">Уведомления</p>
        <p class="chat-mute-row__hint">${state} для ${entity}</p>
      </div>
      ${ToggleSwitch({
        checked: !isMuted,
        ariaLabel: `Уведомления ${entity}`,
        className: 'chat-mute-row__switch',
      })}
    </div>
  `;
}
