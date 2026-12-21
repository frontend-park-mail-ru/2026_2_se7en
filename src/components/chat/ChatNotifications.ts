import './ChatNotifications.scss';
import { APP_ID } from '@/constants/App.ts';
import { ChatsApi } from '@/api/chats/ChatsApi.ts';
import { MessageNotificationCard } from './MessageNotificationCard.ts';
import type { MessageNotificationPreview } from '@/api/chats/chats.types.ts';
import { ROUTES } from '@/constants/Routes.ts';
import { STATUSES } from '@/constants/Statuses.ts';
import { clearSystemNotifications } from '@/helpers/Notifications.ts';
import { eventBus } from '@/helpers/EventBus.ts';
import notificationSound from './notification.wav';
import { router } from '@/helpers/Router.ts';
import { user } from '@/store/User.ts';
import { getNotificationSettings, setSoundEnabled } from '@/helpers/NotificationSettings.ts';

const TIMEOUT = 6000;

type NotificationKind = 'message' | 'group' | 'channel';

const labels: Record<Exclude<NotificationKind, 'message'>, string> = {
  group: 'Вас добавили в группу',
  channel: 'Вас добавили в канал',
};

interface NotificationCard {
  element: HTMLElement;
  openButton: HTMLButtonElement;
  muteButton?: HTMLButtonElement;
  progress?: HTMLElement;
  message?: {
    id: string;
    chatId: string;
    request?: AbortController;
    preview?: MessageNotificationPreview;
  };
  timer?: number;
}

interface NotificationPayload {
  chat_id?: string;
  id?: string;
  user_id?: string;
  member?: { user_id?: string };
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

  const audio = new Audio();

  const playSound = () => {
    const settings = getNotificationSettings();
    if (!settings.browser || !settings.sound) return;
    if (!audio.src) audio.src = notificationSound;
    audio.currentTime = 0;
    void audio.play().catch(() => undefined);
  };

  const updateMuteButton = (button: HTMLButtonElement) => {
    button.textContent = getNotificationSettings().sound ? 'Выключить звук' : 'Включить звук';
  };

  const removeCard = (key: string) => {
    const card = cards.get(key);
    if (!card) return;
    window.clearTimeout(card.timer);
    card.message?.request?.abort();
    card.element.remove();
    cards.delete(key);
  };

  const startTimer = (card: NotificationCard, key: string) => {
    card.timer ??= window.setTimeout(() => removeCard(key), TIMEOUT);
  };

  const updateMessage = async (card: NotificationCard, key: string) => {
    const message = card.message;
    if (!message) return;
    const settings = getNotificationSettings();
    if (!settings.browser) {
      removeCard(key);
      return;
    }
    if (!settings.showText) {
      message.request?.abort();
      message.request = undefined;
      message.preview = undefined;
      card.openButton.innerHTML = MessageNotificationCard();
    } else if (message.preview) {
      card.openButton.innerHTML = MessageNotificationCard(message.preview);
    } else {
      if (message.request) return;
      const request = new AbortController();
      message.request = request;
      const result = await ChatsApi.getNotificationPreview(
        message.chatId,
        message.id,
        request.signal,
      );
      if (request.signal.aborted || cards.get(key) !== card || card.message !== message) return;
      message.request = undefined;
      const current = getNotificationSettings();
      if (!current.browser) {
        removeCard(key);
        return;
      }
      if (!current.showText) {
        void updateMessage(card, key);
        return;
      }
      if (result.success) {
        message.preview = result.data;
      } else if (
        result.status === STATUSES.UNAUTHORIZED ||
        result.status === STATUSES.FORBIDDEN ||
        result.status === STATUSES.NOT_FOUND
      ) {
        removeCard(key);
        return;
      }
      card.openButton.innerHTML = MessageNotificationCard(message.preview);
    }
    card.element.hidden = false;
    startTimer(card, key);
  };

  const show = (chatId: string, kind: NotificationKind, messageId?: string) => {
    if (!getNotificationSettings().browser) return;
    const key = kind + ':' + chatId;
    let card = cards.get(key);
    const isNew = !card;

    if (!card) {
      const openButton = document.createElement('button');
      openButton.type = 'button';
      openButton.addEventListener('click', async () => {
        removeCard(key);
        await router.goTo(ROUTES.HOME);
        if (user.getIsAuth()) eventBus.emit('chats:select', { id: chatId });
      });

      if (kind === 'message') {
        openButton.className = 'chat-notifications__message';
        openButton.hidden = true;
        card = { element: openButton, openButton };
      } else {
        const element = document.createElement('div');
        element.className = 'chat-notifications__card';
        openButton.className = 'chat-notifications__open';
        openButton.textContent = labels[kind];
        const muteButton = document.createElement('button');
        muteButton.type = 'button';
        muteButton.className = 'chat-notifications__mute';
        updateMuteButton(muteButton);
        muteButton.addEventListener('click', () => {
          setSoundEnabled(!getNotificationSettings().sound);
          if (!getNotificationSettings().sound) audio.pause();
        });
        const progress = document.createElement('div');
        progress.className = 'chat-notifications__progress';
        progress.setAttribute('aria-hidden', 'true');
        element.append(openButton, muteButton, progress);
        card = { element, openButton, muteButton, progress };
      }
      stack.prepend(card.element);
      cards.set(key, card);
    }

    window.clearTimeout(card.timer);
    card.timer = undefined;
    if (kind === 'message' && messageId) {
      card.message?.request?.abort();
      card.message = { id: messageId, chatId };
      if (getNotificationSettings().showText) {
        card.openButton.replaceChildren();
        card.element.hidden = true;
      }
      void updateMessage(card, key);
    } else {
      card.progress?.replaceChildren(document.createElement('span'));
      startTimer(card, key);
    }
    if (isNew) playSound();
  };

  const clearCards = () => {
    for (const key of cards.keys()) removeCard(key);
    seenMessages.clear();
    audio.pause();
    clearSystemNotifications();
  };
  let showText = getNotificationSettings().showText;
  eventBus.on('notifications:settings', () => {
    const settings = getNotificationSettings();
    if (!settings.browser) {
      clearCards();
    } else {
      if (!settings.sound) audio.pause();
      if (!settings.showText && showText) clearSystemNotifications();
      for (const [key, card] of cards) {
        if (card.muteButton) updateMuteButton(card.muteButton);
        if (card.message && showText !== settings.showText) void updateMessage(card, key);
      }
    }
    showText = settings.showText;
  });

  window.addEventListener('pagehide', clearCards);
  eventBus.on('user:logout', clearCards);
  eventBus.on('auth:unauthorized', clearCards);
  eventBus.on('user:login', clearCards);

  eventBus.on('ws:event', ({ type, payload }) => {
    const userId = user.getId();
    const data = (payload as NotificationPayload | undefined) ?? {};
    const {
      chat_id: chatId,
      new_message: message,
      invited_to: invitedTo,
      is_muted: isMuted,
    } = data;
    if (!userId || typeof chatId !== 'string' || !chatId) return;

    if (
      type === 'chat.deleted' ||
      (type === 'chat.updated' && isMuted === true) ||
      (type === 'member.deleted' && (data.member?.user_id ?? data.user_id) === userId) ||
      (type === 'message.deleted' &&
        data.id &&
        cards.get('message:' + chatId)?.message?.id === data.id)
    ) {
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

    show(chatId, 'message', message.message_id);
  });
}
