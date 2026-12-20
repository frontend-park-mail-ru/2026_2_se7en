import './BottomTabBar.scss';
import { Button } from '@/components/core/Button.ts';
import { ROUTES } from '@/constants/Routes.ts';
import { openNotificationSettings } from '@/components/chat/NotificationSettingsModal.ts';
import { router } from '@/helpers/Router.ts';
import { toggleTheme } from '@/helpers/Theme.ts';
import { user } from '@/store/User';
import {
  BellIcon,
  ChatsIcon,
  ContactsIcon,
  LogoutIcon,
  ThemeIcon,
  UserIcon,
} from '@/components/core/Icons.ts';

const BAR_ID = 'bottom-bar';
const TOGGLE_ID = 'bottom-bar-profile-toggle';
const MENU_OPEN_CLASS = 'bottom-bar_menu-open';
const CONFIRM_OPEN_CLASS = 'bottom-bar_confirm-open';

/**
 * Нижняя панель навигации мобильной версии: Чаты, Контакты и Профиль
 * с поповером. На десктопе скрыта CSS-ом; показывается
 * только на экранах списка чатов, контактов и пользователей
 */
export class BottomTabBar {
  private outsideBound = false;
  private barBound = false;

  render(): string {
    return `
      <nav class="bottom-bar" id="${BAR_ID}" aria-label="Основная навигация">
        <a href="${ROUTES.HOME}" data-chats-nav class="bottom-bar__tab bottom-bar__tab_chats">
          ${ChatsIcon}
          <span>Чаты</span>
        </a>
        <a href="${ROUTES.CONTACTS}" class="bottom-bar__tab bottom-bar__tab_contacts">
          ${ContactsIcon}
          <span>Контакты</span>
        </a>
        ${Button({
          text: 'Профиль',
          mode: 'unstyled',
          className: 'bottom-bar__tab bottom-bar__tab_profile',
          id: TOGGLE_ID,
          iconBefore: UserIcon,
          attrs: { 'aria-haspopup': 'menu', 'aria-expanded': 'false' },
        })}
        <div class="bottom-bar__menu" role="menu" aria-label="Меню профиля">
          <a href="${ROUTES.PROFILE_MENU}" class="bottom-bar__menu-item" role="menuitem" data-menu-close>
            Профиль
          </a>
          ${Button({
            text: `${ThemeIcon}<span class="bottom-bar__theme-label_light">Тёмная тема</span><span class="bottom-bar__theme-label_dark">Светлая тема</span>`,
            mode: 'unstyled',
            className: 'bottom-bar__menu-item bottom-bar__theme-button',
            attrs: { role: 'menuitem', 'data-theme-toggle': '' },
          })}
          ${Button({
            text: 'Уведомления',
            mode: 'unstyled',
            className: 'bottom-bar__menu-item',
            iconBefore: BellIcon,
            attrs: { role: 'menuitem', 'data-notifications-open': '' },
          })}
          ${Button({
            text: 'Выход',
            mode: 'unstyled',
            className: 'bottom-bar__menu-item',
            iconBefore: LogoutIcon,
            attrs: { role: 'menuitem', 'data-logout-open': '' },
          })}
        </div>
        <div class="bottom-bar__modal-backdrop" data-logout-cancel role="presentation"></div>
        <div class="bottom-bar__modal" role="dialog" aria-modal="true" aria-labelledby="logout-confirm-title">
          <h3 id="logout-confirm-title">Выйти из аккаунта?</h3>
          <p>Вы покинете приложение и вернётесь на экран входа.</p>
          <div class="bottom-bar__modal-actions">
            ${Button({ text: 'Отмена', mode: 'unstyled', className: 'bottom-bar__modal-cancel', attrs: { 'data-logout-cancel': '' } })}
            ${Button({ text: 'Выйти', mode: 'unstyled', className: 'bottom-bar__modal-confirm', attrs: { 'data-logout-confirm': '' } })}
          </div>
        </div>
      </nav>
    `;
  }

  bindEvents(): void {
    // Делегирование на document: бар пересоздаётся при перерисовках страниц,
    // а обработчик должен переживать замены узла.
    if (!this.barBound) {
      document.addEventListener('click', this.handleBarClick);
      this.barBound = true;
    }

    if (!this.outsideBound) {
      document.addEventListener('click', this.handleOutsideClick);
      this.outsideBound = true;
    }
  }

  unbindEvents(): void {
    document.removeEventListener('click', this.handleBarClick);
    document.removeEventListener('click', this.handleOutsideClick);
    this.barBound = false;
    this.outsideBound = false;
  }

  private readonly handleBarClick = (event: MouseEvent): void => {
    const target = event.target as Element | null;
    if (!target?.closest(`#${BAR_ID}`)) {
      return;
    }
    const bar = document.getElementById(BAR_ID);
    if (!bar) {
      return;
    }

    if (target.closest('[data-logout-confirm]')) {
      void this.confirmLogout(bar);
      return;
    }

    if (target.closest('[data-logout-cancel]')) {
      bar.classList.remove(CONFIRM_OPEN_CLASS);
      return;
    }

    if (target.closest(`#${TOGGLE_ID}`)) {
      const isOpen = bar.classList.toggle(MENU_OPEN_CLASS);
      bar.querySelector(`#${TOGGLE_ID}`)?.setAttribute('aria-expanded', String(isOpen));
      return;
    }

    if (target.closest('[data-logout-open]')) {
      bar.classList.remove(MENU_OPEN_CLASS);
      bar.classList.add(CONFIRM_OPEN_CLASS);
      return;
    }

    if (target.closest('[data-notifications-open]')) {
      this.closeMenu(bar);
      openNotificationSettings();
      return;
    }

    if (target.closest('[data-theme-toggle]')) {
      toggleTheme();
      this.closeMenu(bar);
      return;
    }

    if (target.closest('.bottom-bar__tab, .bottom-bar__menu-item')) {
      this.closeMenu(bar);
    }
  };

  private readonly handleOutsideClick = (event: MouseEvent): void => {
    const bar = document.getElementById(BAR_ID);
    const target = event.target as Element | null;
    if (!bar || !bar.classList.contains(MENU_OPEN_CLASS)) {
      return;
    }
    if (target?.closest(`#${BAR_ID}`)) {
      return;
    }
    this.closeMenu(bar);
  };

  private closeMenu(bar: HTMLElement): void {
    bar.classList.remove(MENU_OPEN_CLASS);
    bar.querySelector(`#${TOGGLE_ID}`)?.setAttribute('aria-expanded', 'false');
  }

  private async confirmLogout(bar: HTMLElement): Promise<void> {
    const confirmButton = bar.querySelector<HTMLButtonElement>('[data-logout-confirm]');
    if (confirmButton) {
      confirmButton.disabled = true;
    }

    await user.logout();
    void router.goTo(ROUTES.LOGIN, { replace: true });
  }
}
