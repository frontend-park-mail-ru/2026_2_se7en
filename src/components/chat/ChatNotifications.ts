import './ChatNotifications.scss';
import { APP_ID } from '@/constants/App.ts';
import { ROUTES } from '@/constants/Routes.ts';
import { eventBus } from '@/helpers/EventBus.ts';
import notificationSound from './notification.wav';
import { router } from '@/helpers/Router.ts';
import { user } from '@/store/User.ts';

const TIMEOUT = 6000;
const MUTE_KEY = 'svyaz-notification-muted';

type NotificationKind = 'message' | 'group' | 'channel';

const labels: Record<NotificationKind, string> = {
  message: 'У вас новое сообщение',
  group: 'Вас добавили в группу',
  channel: 'Вас добавили в канал',
};

interface NotificationCard {
  element: HTMLElement;
  muteButton: HTMLButtonElement;
  progress: HTMLElement;
  timer?: number;
}

interface NotificationPayload {
  chat_id?: string;
  is_muted?: boolean;
  invited_to?: 'group' | 'channel';
  new_message?: {
    message_id: string;
    user_id: string;
  };
}

/** Подключает уведомления о новых сообщениях и приглашениях в группы и каналы. */
export function initChatNotifications(): void {
  const stack = document.createElement('div');
  stack.className = 'chat-notifications';
  stack.setAttribute('aria-live', 'polite');
  stack.style.setProperty('--notification-duration', TIMEOUT + 'ms');
  document.body.append(stack);

  const cards = new Map<string, NotificationCard>();
  const seenMessages = new Set<string>();
  let muted: boolean;
  try {
    muted = localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    muted = false;
  }

  const audio = new Audio(notificationSound);
  audio.preload = 'auto';

  const playSound = () => {
    if (muted) return;
    audio.currentTime = 0;
    void audio.play().catch(() => undefined);
  };

  const updateMuteButton = (button: HTMLButtonElement) => {
    button.textContent = muted ? 'Включить звук' : 'Выключить звук';
  };

  const removeCard = (key: string) => {
    const card = cards.get(key);
    if (!card) return;
    window.clearTimeout(card.timer);
    card.element.remove();
    cards.delete(key);
  };

  const show = (chatId: string, kind: NotificationKind) => {
    const key = kind + ':' + chatId;
    let card = cards.get(key);
    const isNew = !card;

    if (!card) {
      const element = document.createElement('div');
      element.className = 'chat-notifications__card';

      const openButton = document.createElement('button');
      openButton.type = 'button';
      openButton.className = 'chat-notifications__open';
      openButton.textContent = labels[kind];
      openButton.addEventListener('click', async () => {
        removeCard(key);
        await router.goTo(ROUTES.HOME);
        if (user.getIsAuth()) eventBus.emit('chats:select', { id: chatId });
      });

      const muteButton = document.createElement('button');
      muteButton.type = 'button';
      muteButton.className = 'chat-notifications__mute';
      updateMuteButton(muteButton);
      muteButton.addEventListener('click', () => {
        muted = !muted;
        if (muted) audio.pause();
        for (const item of cards.values()) updateMuteButton(item.muteButton);
        try {
          localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
        } catch {
          return;
        }
      });

      const progress = document.createElement('div');
      progress.className = 'chat-notifications__progress';
      progress.setAttribute('aria-hidden', 'true');
      element.append(openButton, muteButton, progress);
      stack.prepend(element);

      card = { element, muteButton, progress };
      cards.set(key, card);
    }

    card.progress.replaceChildren(document.createElement('span'));
    window.clearTimeout(card.timer);
    card.timer = window.setTimeout(() => removeCard(key), TIMEOUT);
    if (isNew) playSound();
  };

  eventBus.on('user:logout', () => {
    for (const key of cards.keys()) removeCard(key);
    seenMessages.clear();
    audio.pause();
  });

  eventBus.on('ws:event', ({ type, payload }) => {
    const userId = user.getId();
    const {
      chat_id: chatId,
      new_message: message,
      invited_to: invitedTo,
      is_muted: isMuted,
    } = (payload as NotificationPayload | undefined) ?? {};
    if (!userId || typeof chatId !== 'string' || !chatId) return;

    if (type === 'chat.updated' && isMuted === true) {
      removeCard('message:' + chatId);
      return;
    }

    if (
      (type === 'chat.created' || type === 'member.added') &&
      ['group', 'channel'].includes(invitedTo)
    ) {
      show(chatId, invitedTo);
      return;
    }

    if (
      type !== 'chat.activity' ||
      typeof message?.message_id !== 'string' ||
      typeof message.user_id !== 'string' ||
      message.user_id === userId ||
      seenMessages.has(message.message_id)
    )
      return;

    seenMessages.add(message.message_id);
    if (seenMessages.size > 100) {
      const oldest = seenMessages.values().next().value;
      if (oldest) seenMessages.delete(oldest);
    }

    const history = document
      .getElementById(APP_ID)
      ?.querySelector<HTMLElement>('[data-message-history]');
    if (
      !document.hidden &&
      document.hasFocus() &&
      history?.dataset.scrollKey === chatId &&
      history.getClientRects().length > 0
    )
      return;

    show(chatId, 'message');
  });
}
