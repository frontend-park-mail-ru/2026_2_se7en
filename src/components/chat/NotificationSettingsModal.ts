import './NotificationSettingsModal.scss';
import { MessageNotificationCard } from './MessageNotificationCard.ts';
import { ToggleSwitch } from '@/components/core/ToggleSwitch.ts';
import { eventBus } from '@/helpers/EventBus.ts';
import { BellIcon, MessageTextIcon, SoundIcon } from '@/components/core/Icons.ts';
import {
  type NotificationSettings,
  getNotificationSettings,
  setBrowserNotifications,
  setMessageTextShown,
  setSoundEnabled,
} from '@/helpers/NotificationSettings.ts';

const BROWSER_HINT = 'Разрешите уведомления в настройках браузера';

/**
 * Центр настроек уведомлений: три тумблера
 * и превью-карточка. Открывается из колокольчика сайдбара и мобильного меню.
 */
export function openNotificationSettings(): void {
  if (document.querySelector('[data-notification-settings]')) return;

  const root = document.createElement('div');
  root.className = 'notification-settings';
  root.setAttribute('data-notification-settings', '');
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-labelledby', 'notification-settings-title');
  root.innerHTML = renderDialog();
  document.body.append(root);

  const browser = root.querySelector<HTMLButtonElement>('[data-settings-browser]')!;
  const hint = root.querySelector<HTMLElement>('[data-browser-hint]')!;
  const sound = root.querySelector<HTMLButtonElement>('[data-settings-sound]')!;
  const text = root.querySelector<HTMLButtonElement>('[data-settings-text]')!;
  const preview = root.querySelector<HTMLElement>('[data-notification-preview]')!;
  let previewShowsText: boolean | undefined;
  const onSettings = (settings: NotificationSettings) => {
    browser.setAttribute('aria-checked', String(browserEnabled(settings)));
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      hint.classList.remove('notification-settings__hint_visible');
    }
    sound.setAttribute('aria-checked', String(settings.sound));
    text.setAttribute('aria-checked', String(settings.showText));
    if (settings.showText !== previewShowsText) {
      preview.innerHTML = MessageNotificationCard(
        settings.showText
          ? {
              title: 'Анна Смирнова',
              body: 'Отправила фотографии ✨',
            }
          : undefined,
      );
      previewShowsText = settings.showText;
    }
  };
  onSettings(getNotificationSettings());
  const onKeydown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') close();
  };

  const close = () => {
    root.remove();
    eventBus.off('notifications:settings', onSettings);
    document.removeEventListener('keydown', onKeydown);
  };

  root.addEventListener('click', (event) => {
    const target = event.target as Element | null;
    if (!target) return;
    if (target.closest('[data-settings-close]')) {
      close();
      return;
    }
    if (target.closest('[data-settings-browser]')) void handleBrowserToggle(root);
    if (target.closest('[data-settings-sound]')) {
      setSoundEnabled(!getNotificationSettings().sound);
    }
    if (target.closest('[data-settings-text]')) {
      setMessageTextShown(!getNotificationSettings().showText);
    }
  });

  eventBus.on('notifications:settings', onSettings);
  document.addEventListener('keydown', onKeydown);
}

function browserEnabled(settings: NotificationSettings): boolean {
  return (
    settings.browser && typeof Notification !== 'undefined' && Notification.permission === 'granted'
  );
}

function handleBrowserToggle(root: HTMLElement): void {
  const turningOn = !browserEnabled(getNotificationSettings());
  if (!turningOn) {
    setBrowserNotifications(false);
    return;
  }
  if (typeof Notification === 'undefined') {
    showBrowserHint(root);
    return;
  }
  if (Notification.permission === 'granted') {
    setBrowserNotifications(true);
    return;
  }
  if (Notification.permission === 'denied') {
    showBrowserHint(root);
    return;
  }
  void Notification.requestPermission()
    .then((permission) => {
      if (permission === 'granted') {
        setBrowserNotifications(true);
      } else {
        setBrowserNotifications(false);
        showBrowserHint(root);
      }
    })
    .catch(() => showBrowserHint(root));
}

/** Показывает подсказку под первой строкой, когда браузер запретил уведомления. */
function showBrowserHint(root: HTMLElement): void {
  const hint = root.querySelector('[data-browser-hint]');
  hint?.classList.add('notification-settings__hint_visible');
}

function renderDialog(): string {
  const browserBlocked =
    typeof Notification === 'undefined' || Notification.permission === 'denied';

  return `
    <div class="notification-settings__dialog" data-settings-dialog>
      <div class="notification-settings__head">
        <h2 id="notification-settings-title">Уведомления</h2>
        <button type="button" class="notification-settings__close" data-settings-close aria-label="Закрыть">×</button>
      </div>

      <div class="notification-settings__row">
        <span class="notification-settings__icon">${BellIcon}</span>
        <div class="notification-settings__text">
          <p class="notification-settings__title">Уведомления в браузере</p>
          <p class="notification-settings__hint${browserBlocked ? ' notification-settings__hint_visible' : ''}"
            data-browser-hint><span>Личные сообщения, группы и каналы</span><span>${typeof Notification === 'undefined' ? 'Браузер не поддерживает уведомления' : BROWSER_HINT}</span></p>
        </div>
        ${ToggleSwitch({
          checked: false,
          ariaLabel: 'Уведомления в браузере',
          className: 'notification-settings__switch',
          attrs: { 'data-settings-browser': '' },
        })}
      </div>

      <div class="notification-settings__row">
        <span class="notification-settings__icon">${SoundIcon}</span>
        <div class="notification-settings__text">
          <p class="notification-settings__title">Звук сообщений</p>
          <p class="notification-settings__hint">Тихий сигнал при новом сообщении</p>
        </div>
        ${ToggleSwitch({
          checked: false,
          ariaLabel: 'Звук сообщений',
          className: 'notification-settings__switch',
          attrs: { 'data-settings-sound': '' },
        })}
      </div>

      <div class="notification-settings__row">
        <span class="notification-settings__icon">${MessageTextIcon}</span>
        <div class="notification-settings__text">
          <p class="notification-settings__title">Показывать текст сообщения</p>
          <p class="notification-settings__hint">Имя отправителя и начало сообщения</p>
        </div>
        ${ToggleSwitch({
          checked: false,
          ariaLabel: 'Показывать текст сообщения',
          className: 'notification-settings__switch',
          attrs: { 'data-settings-text': '' },
        })}
      </div>

      <div data-notification-preview aria-live="polite" aria-atomic="true"></div>
    </div>
  `;
}
