import { eventBus } from '@/helpers/EventBus.ts';
import { user } from '@/store/User.ts';

const BROWSER_KEY = 'svyaz-notif-browser';
const TEXT_KEY = 'svyaz-notif-show-text';
const MUTED_KEY = 'svyaz-notification-muted';

export interface NotificationSettings {
  browser: boolean;
  sound: boolean;
  showText: boolean;
}

const blockedKeys = new Set<string>();
let masterRevision = 0;

function browserKey(): string | undefined {
  const id = user.getId();
  return id ? BROWSER_KEY + ':' + id : undefined;
}

function readValue(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeFlag(key: string, enabled: boolean): boolean {
  try {
    localStorage.setItem(key, enabled ? '1' : '0');
    return true;
  } catch {
    return false;
  }
}

function permissionGranted(): boolean {
  return typeof Notification !== 'undefined' && Notification.permission === 'granted';
}

export function getNotificationSettings(): NotificationSettings {
  const key = browserKey();
  return {
    browser: Boolean(key && !blockedKeys.has(key) && permissionGranted() && readValue(key) === '1'),
    sound: readValue(MUTED_KEY) !== '1',
    showText: readValue(TEXT_KEY) !== '0',
  };
}

function publish(): void {
  eventBus.emit('notifications:settings', getNotificationSettings());
}

export function getBrowserNotificationRevision(): string {
  const key = browserKey();
  return JSON.stringify([key, key ? readValue(key) : null, masterRevision]);
}

export function setBrowserNotifications(enabled: boolean): void {
  const key = browserKey();
  if (!key) return;
  masterRevision++;
  const on = enabled && permissionGranted();
  if (writeFlag(key, on)) blockedKeys.delete(key);
  else blockedKeys.add(key);
  publish();
}

export function setSoundEnabled(enabled: boolean): void {
  writeFlag(MUTED_KEY, !enabled);
  publish();
}

export function setMessageTextShown(enabled: boolean): void {
  writeFlag(TEXT_KEY, enabled);
  publish();
}

export function initNotificationSettings(): void {
  const refresh = () => {
    const key = browserKey();
    if (key && !permissionGranted() && readValue(key) === '1') setBrowserNotifications(false);
    else publish();
  };
  window.addEventListener('storage', (event) => {
    if (event.key === null || event.key === browserKey()) masterRevision++;
    if (event.key === null || [browserKey(), TEXT_KEY, MUTED_KEY].includes(event.key)) refresh();
  });
  window.addEventListener('focus', refresh);
  window.addEventListener('pageshow', refresh);
  document.addEventListener('visibilitychange', refresh);
  eventBus.on('user:login', () => {
    masterRevision++;
    refresh();
  });
  eventBus.on('user:logout', () => {
    masterRevision++;
    publish();
  });
  navigator.permissions
    ?.query({ name: 'notifications' })
    .then((status) => status.addEventListener('change', refresh))
    .catch(() => undefined);
}
