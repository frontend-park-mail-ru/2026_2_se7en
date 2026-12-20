import { eventBus } from '@/helpers/EventBus.ts';

const BROWSER_KEY = 'svyaz-notif-browser';
const TEXT_KEY = 'svyaz-notif-show-text';

/** Ключ «звук выключен» — общий с кнопкой mute в тосте. */
const MUTED_KEY = 'svyaz-notification-muted';

export interface NotificationSettings {
  /** Мастер-выключатель браузерных уведомлений. */
  browser: boolean;
  /** Тихий сигнал при новом сообщении (внутренние тосты). */
  sound: boolean;
  /** Показывать имя отправителя и начало сообщения. */
  showText: boolean;
}

function readFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) !== '0';
  } catch {
    return true;
  }
}

function writeFlag(key: string, enabled: boolean): void {
  try {
    localStorage.setItem(key, enabled ? '1' : '0');
  } catch {
    return;
  }
}

function readMuted(): boolean {
  try {
    return localStorage.getItem(MUTED_KEY) === '1';
  } catch {
    return false;
  }
}

/** Текущие настройки уведомлений. */
export function getNotificationSettings(): NotificationSettings {
  return {
    browser: readFlag(BROWSER_KEY),
    sound: !readMuted(),
    showText: readFlag(TEXT_KEY),
  };
}

function save(key: string, enabled: boolean): void {
  writeFlag(key, enabled);
  eventBus.emit('notifications:settings', getNotificationSettings());
}

export function setBrowserNotifications(enabled: boolean): void {
  save(BROWSER_KEY, enabled);
}

export function setSoundEnabled(enabled: boolean): void {
  writeFlag(MUTED_KEY, !enabled);
  eventBus.emit('notifications:settings', getNotificationSettings());
}

export function setMessageTextShown(enabled: boolean): void {
  save(TEXT_KEY, enabled);
}

export function initNotificationSettings(): void {
  window.addEventListener('storage', (event) => {
    if (event.key === BROWSER_KEY || event.key === TEXT_KEY || event.key === MUTED_KEY) {
      eventBus.emit('notifications:settings', getNotificationSettings());
    }
  });
}
