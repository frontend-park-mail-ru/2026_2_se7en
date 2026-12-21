import './Sidebar.scss';
import { APP_LOGO_URL } from '@/helpers/PublicArt.ts';
import { AvatarImage } from '@/components/core/AvatarImage';
import { Button } from '@/components/core/Button.js';
import { ROUTES } from '@/constants/Routes.ts';
import { escapeHtml } from '@/helpers/EscapeHtml.ts';
import { openNotificationSettings } from '@/components/chat/NotificationSettingsModal.ts';
import { router } from '@/helpers/Router.ts';
import { user } from '@/store/User';
import {
  BellIcon,
  ChatsIcon,
  ContactsIcon,
  LogoutIcon,
  ThemeIcon,
} from '@/components/core/Icons.js';
import { getTheme, toggleTheme } from '@/helpers/Theme.ts';

/** Компонент боковой панели навигации. */
export class Sidebar {
  render(): string {
    const activeRoute = window.location.pathname;
    const firstLetter =
      Array.from(String(user.getName() || '').trim())[0]?.toLocaleUpperCase('ru-RU') || '?';
    const safeFirstLetter = escapeHtml(firstLetter);

    const isChatsActive = activeRoute === ROUTES.HOME || ROUTES.CHANNEL_PATTERN.test(activeRoute);
    const isContactsActive = activeRoute === ROUTES.CONTACTS;
    const dark = getTheme() === 'dark';

    return `
      <aside class="sidebar">
        <div class="sidebar__logo-box">
          <a href="${ROUTES.HOME}" class="sidebar__logo" aria-label="На главную">
            <img src="${APP_LOGO_URL}" alt="Логотип" class="sidebar__logo-img">
          </a>
        </div>

        <nav class="sidebar__nav">
          <a href="${ROUTES.HOME}" data-chats-nav class="sidebar__nav-item${isChatsActive ? ' sidebar__nav-item_active' : ''}"${isChatsActive ? ' aria-current="page"' : ''}>
            ${ChatsIcon}
            <span class="sidebar__nav-label">Чаты</span>
          </a>

          <a href="${ROUTES.CONTACTS}" class="sidebar__nav-item${isContactsActive ? ' sidebar__nav-item_active' : ''}"${isContactsActive ? ' aria-current="page"' : ''}>
            ${ContactsIcon}
            <span class="sidebar__nav-label">Контакты</span>
          </a>
        </nav>

        <div class="sidebar__bottom">
          ${Button({
            id: 'notifications-button',
            text: BellIcon,
            mode: 'unstyled',
            ariaLabel: 'Настройки уведомлений',
            title: 'Уведомления',
            className: 'sidebar__theme-button',
          })}
          ${Button({
            id: 'theme-button',
            text: ThemeIcon,
            mode: 'unstyled',
            ariaLabel: dark ? 'Включить светлую тему' : 'Включить тёмную тему',
            title: dark ? 'Светлая тема' : 'Тёмная тема',
            className: 'sidebar__theme-button',
            attrs: { 'aria-pressed': String(dark) },
          })}
          ${Button({
            id: 'logout-button',
            text: '',
            type: 'button',
            mode: 'ghost',
            ariaLabel: 'Выйти из аккаунта',
            title: 'Выйти',
            iconBefore: LogoutIcon,
            className: 'button_icon',
          })}
          <a href="${ROUTES.PROFILE}" class="sidebar__avatar-box" aria-label="Профиль" title="Профиль">
            <div class="sidebar__avatar">
              <span class="sidebar__avatar-letter">${safeFirstLetter}</span>
              ${user.getAvatarUrl() ? AvatarImage(user.getAvatarUrl(), '', 'sidebar__avatar-image') : ''}
            </div>
            <div class="sidebar__status"></div>
          </a>
        </div>
      </aside>
    `;
  }

  bindEvents(): void {
    document
      .getElementById('notifications-button')
      ?.addEventListener('click', this.handleNotificationsOpen);
    document.getElementById('theme-button')?.addEventListener('click', this.handleThemeToggle);
    document.getElementById('logout-button')?.addEventListener('click', this.handleLogout);
  }

  private readonly handleNotificationsOpen = (): void => {
    openNotificationSettings();
  };

  private readonly handleThemeToggle = (event: MouseEvent): void => {
    const dark = toggleTheme() === 'dark';
    const button = event.currentTarget;
    if (button instanceof HTMLButtonElement) {
      button.setAttribute('aria-pressed', String(dark));
      button.setAttribute('aria-label', dark ? 'Включить светлую тему' : 'Включить тёмную тему');
      button.title = dark ? 'Светлая тема' : 'Тёмная тема';
    }
  };

  handleLogout = async (event: MouseEvent): Promise<void> => {
    const btn = event.currentTarget;

    if (btn instanceof HTMLButtonElement) btn.disabled = true;

    await user.logout();
    void router.goTo(ROUTES.LOGIN, { replace: true });
  };

  unbindEvents(): void {
    document
      .getElementById('notifications-button')
      ?.removeEventListener('click', this.handleNotificationsOpen);
    document.getElementById('theme-button')?.removeEventListener('click', this.handleThemeToggle);
    document.getElementById('logout-button')?.removeEventListener('click', this.handleLogout);
  }
}
