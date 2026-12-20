import type { ApiResult } from '@/api/ApiResponse.ts';
import { AuthApi } from '@/api/auth/AuthApi.ts';
import { ProfileApi } from '@/api/profile/ProfileApi.ts';
import { ROUTES } from '@/constants/Routes.ts';
import { STATUSES } from '@/constants/Statuses.ts';
import { eventBus } from '@/helpers/EventBus.ts';
import { isAuthPath } from '@/helpers/Navigation.ts';
import { router } from '@/helpers/Router.ts';
import type { User as AuthUser, CurrentUser, LoginData } from '@/api/auth/auth.types.ts';
import type { ProfileData, PublicProfileData } from '@/api/profile/profile.types.ts';

const OVERVIEW_FRESH_MS = 5_000;
const OVERVIEW_TTL_MS = 20_000;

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
  private readonly sessionChanges =
    typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('svyaz-session');
  private overview?: { data: PublicProfileData; stored: number };
  private overviewExpiry?: number;
  private profileRequest?: {
    controller: AbortController;
    result: Promise<ApiResult<ProfileData> | null>;
  };

  constructor() {
    this.sessionChanges?.addEventListener('message', ({ data }) => {
      if (typeof data !== 'string' || (data && data === this.getId())) return;
      this.clearSession();
      if (!isAuthPath(window.location.pathname)) window.location.replace(ROUTES.LOGIN);
    });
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
    this.invalidateProfile();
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

  setAuthenticatedUser(account: AuthUser, announce = true): void {
    if (this._data.id !== account.id) this.clearSession();
    const wasAuthenticated = this._isAuth;
    this._isAuth = true;
    this._data.id = account.id;
    this._data.name = account.profile?.nickname || '';
    if (!wasAuthenticated) eventBus.emit('user:login', { ...this._data });
    if (announce) this.sessionChanges?.postMessage(account.id);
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
      this.sessionChanges?.postMessage('');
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
      this.setAuthenticatedUser(response.data, false);
      await this.loadAvatar();
    } else {
      this.clearSession();
    }

    return response;
  }

  invalidateProfile(): void {
    this.profileRequest?.controller.abort();
    this.profileRequest = undefined;
    window.clearTimeout(this.overviewExpiry);
    this.overview = undefined;
  }

  getProfileOverview(freshOnly = false): PublicProfileData | null {
    if (!this._isAuth || !this.overview) return null;
    const maxAge = freshOnly ? OVERVIEW_FRESH_MS : OVERVIEW_TTL_MS;
    return Date.now() - this.overview.stored < maxAge ? this.overview.data : null;
  }

  rememberProfile(data: ProfileData): void {
    this.invalidateProfile();
    if (!this._isAuth) return;
    this.overview = {
      data: {
        id: data.id,
        first_name: data.first_name,
        last_name: data.last_name,
        nickname: data.nickname,
        bio: data.bio,
        icon_id: data.icon_id,
        icon_url: data.icon_url,
      },
      stored: Date.now(),
    };
    this.overviewExpiry = window.setTimeout(() => {
      this.overview = undefined;
    }, OVERVIEW_TTL_MS);
    this.setAvatarUrl(data.icon_url);
  }

  loadOwnProfile(): Promise<ApiResult<ProfileData> | null> {
    if (!this._isAuth) return Promise.resolve(null);
    if (this.profileRequest) return this.profileRequest.result;
    const version = this.sessionVersion;
    const controller = new AbortController();
    const result = ProfileApi.getProfile(controller.signal).then((response) => {
      if (version !== this.sessionVersion || this.profileRequest?.controller !== controller)
        return null;
      this.profileRequest = undefined;
      if (response.success) this.rememberProfile(response.data);
      else this.invalidateProfile();
      return response;
    });
    this.profileRequest = { controller, result };
    return result;
  }

  private async loadAvatar(): Promise<void> {
    await this.loadOwnProfile();
  }
}

/**
 * Единственный экземпляр сервиса пользователя на всё приложение.
 */
export const user = new User();
