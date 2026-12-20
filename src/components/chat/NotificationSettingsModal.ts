import './NotificationSettingsModal.scss';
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

const BROWSER_HINT =
  'Разрешите уведомления в настройках браузера — иначе переключатель не включится.';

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
  root.innerHTML = renderDialog(getNotificationSettings());
  document.body.append(root);

  const refresh = () => {
    const dialog = root.querySelector('[data-settings-dialog]');
    if (dialog) dialog.innerHTML = renderDialog(getNotificationSettings()).trim();
  };
  const onSettings = () => refresh();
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

function handleBrowserToggle(root: HTMLElement): void {
  const turningOn = !getNotificationSettings().browser;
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
  void Notification.requestPermission().then((permission) => {
    if (permission === 'granted') {
      setBrowserNotifications(true);
    } else {
      setBrowserNotifications(false);
      showBrowserHint(root);
    }
  });
}

/** Показывает подсказку под первой строкой, когда браузер запретил уведомления. */
function showBrowserHint(root: HTMLElement): void {
  const hint = root.querySelector('[data-browser-hint]');
  if (hint) {
    hint.textContent = BROWSER_HINT;
    hint.classList.add('notification-settings__hint_visible');
  }
}

function renderDialog(settings: NotificationSettings): string {
  const browserBlocked =
    typeof Notification !== 'undefined' && Notification.permission === 'denied';
  const previewText = settings.showText ? 'Отправила фотографии ✨' : 'У вас новое сообщение';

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
            data-browser-hint>${browserBlocked ? BROWSER_HINT : 'Личные сообщения, группы и каналы'}</p>
        </div>
        ${ToggleSwitch({
          checked: settings.browser,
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
          checked: settings.sound,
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
          checked: settings.showText,
          ariaLabel: 'Показывать текст сообщения',
          className: 'notification-settings__switch',
          attrs: { 'data-settings-text': '' },
        })}
      </div>

      <div class="notification-settings__preview">
        <span class="notification-settings__preview-avatar" aria-hidden="true">А</span>
        <div class="notification-settings__preview-text">
          <p class="notification-settings__preview-name">Анна Смирнова <span>сейчас</span></p>
          <p class="notification-settings__preview-message">${previewText}</p>
        </div>
      </div>
    </div>
  `;
}
