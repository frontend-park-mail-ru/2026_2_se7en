import { AuthApi } from '@/api/auth/AuthApi.ts';
import { ProfileApi } from '@/api/profile/ProfileApi.ts';
import { ROUTES } from '@/constants/Routes.ts';
import { STATUSES } from '@/constants/Statuses.ts';
import { eventBus } from '@/helpers/EventBus.ts';
import { isAuthPath } from '@/helpers/Navigation.ts';
import { router } from '@/helpers/Router.ts';
import type { User as AuthUser, CurrentUser, LoginData } from '@/api/auth/auth.types.ts';

/**
 * Сервис управления состоянием текущего пользователя и авторизации.
 */
class User {
  /** Флаг статуса авторизации пользователя. */
  private _isAuth = false;

  /** Данные текущего пользователя. */
  private _data: CurrentUser = { id: '', name: '' };
  private avatarUrl = '';
  private sessionVersion = 0;

  constructor() {
    eventBus.on('auth:unauthorized', () => {
      this.clearSession();

      const currentPath = window.location.pathname;
      if (!isAuthPath(currentPath)) {
        void router.goTo(ROUTES.LOGIN, { replace: true });
      }
    });
  }

  private clearSession(): void {
    const wasAuthenticated = this._isAuth;
    this.sessionVersion += 1;
    this._isAuth = false;
    this._data = { id: '', name: '' };
    this.setAvatarUrl(null);
    if (wasAuthenticated) eventBus.emit('user:logout');
  }

  getIsAuth(): boolean {
    return this._isAuth;
  }

  getName(): string {
    return this._data.name;
  }

  getId(): string {
    return this._data.id;
  }

  getAvatarUrl(): string {
    return this.avatarUrl;
  }

  setAvatarUrl(url: string | null | undefined): void {
    this.avatarUrl = url || '';
    const avatar = document.querySelector<HTMLElement>('.sidebar__avatar');
    if (avatar) {
      avatar.querySelector('img')?.remove();
      if (this.avatarUrl) {
        const image = document.createElement('img');
        image.src = this.avatarUrl;
        image.alt = '';
        image.className = 'sidebar__avatar-image';
        avatar.append(image);
      }
    }
  }

  setAuthenticatedUser(account: AuthUser): void {
    if (this._data.id !== account.id) this.clearSession();
    const wasAuthenticated = this._isAuth;
    this._isAuth = true;
    this._data.id = account.id;
    this._data.name = account.profile?.nickname || '';
    if (!wasAuthenticated) eventBus.emit('user:login', { ...this._data });
  }

  /**
   * Выполняет вход пользователя через API и обновляет статус.
   *
   * @param loginData Данные формы входа.
   */
  async login(loginData: LoginData) {
    const result = await AuthApi.login(loginData);

    if (result.success) {
      this.setAuthenticatedUser(result.data);
      void this.loadAvatar();
    }

    return result;
  }

  /**
   * Завершает сессию пользователя на сервере и сбрасывает данные.
   */
  async logout() {
    const result = await AuthApi.logout();

    if (result.success || result.status === STATUSES.UNAUTHORIZED) {
      this.clearSession();
    }

    return result;
  }

  /**
   * Запрашивает профиль текущего пользователя и обновляет внутреннее состояние.
   */
  async updateCurrentUser() {
    const version = this.sessionVersion;
    const response = await AuthApi.getCurrentUser();
    if (version !== this.sessionVersion) return response;

    if (response.success) {
      this.setAuthenticatedUser(response.data);
      await this.loadAvatar();
    } else {
      this.clearSession();
    }

    return response;
  }

  private async loadAvatar(): Promise<void> {
    const version = this.sessionVersion;
    const profile = await ProfileApi.getProfile();
    if (version === this.sessionVersion && profile.success) {
      this.setAvatarUrl(profile.data.icon_url);
    }
  }
}

/**
 * Единственный экземпляр сервиса пользователя на всё приложение.
 */
export const user = new User();
