import { DEFAULT_ERROR_MESSAGE } from '@/api/error.constants';
import { PROFILE_TAB_FIELDS } from '@/constants/Profile';
import { ProfileApi } from '@/api/profile/ProfileApi';
import type { ProfileTab } from '@/components/profile/profile.types';
import { ROUTES } from '@/constants/Routes';
import { STATUSES } from '@/constants/Statuses';
import { Signal } from '@/reactive/Signal';
import { eventBus } from '@/helpers/EventBus';
import { router } from '@/helpers/Router';
import { user } from '@/store/User';
import { ApiError, ApiSuccess } from '@/api/ApiResponse';
import type {
  ProfileData,
  ProfileField,
  ProfileFieldErrors,
  ProfileFormValues,
  UpdateProfileData,
} from '@/api/profile/profile.types';
import {
  normalizeProfileBackendReason,
  validateProfileField,
  validateProfileTab,
} from './profile.helpers';

export const VALID_TABS: ProfileTab[] = [
  'overview',
  'public',
  'security',
  'email',
  'phone',
  'password',
];

/**
 * Модель страницы профиля.
 */
export class ProfilePageModel {
  readonly activeTab = new Signal<ProfileTab>(this.getTabFromUrl());
  readonly profile = new Signal<ProfileData | null>(null);
  readonly errorMessage = new Signal<string | null>(null);
  readonly fieldErrors = new Signal<ProfileFieldErrors>({});
  readonly formError = new Signal<string | null>(null);
  readonly isSubmitting = new Signal<boolean>(false);
  readonly isAvatarUploading = new Signal<boolean>(false);

  formValues: ProfileFormValues = {
    bio: '',
    first_name: '',
    last_name: '',
    nickname: '',
    phone: '',
    email: '',
    old_password: '',
    new_password: '',
    confirm_password: '',
  };

  private destroyed = false;
  private readonly touchedFields = new Set<ProfileField>();

  private readonly offSubmit: () => void;
  private readonly offFieldChange: () => void;
  private readonly offFieldBlur: () => void;

  constructor() {
    this.offSubmit = eventBus.on('profile:submit', () => {
      void this.submit();
    });

    this.offFieldChange = eventBus.on('profile:field-change', ({ field, value }) => {
      this.setField(field, value);
    });

    this.offFieldBlur = eventBus.on('profile:field-blur', ({ field }) => {
      this.touchedFields.add(field);
      this.updateSingleFieldError(field);
    });
  }

  destroy(): void {
    this.destroyed = true;
    this.offSubmit();
    this.offFieldChange();
    this.offFieldBlur();
  }

  getTabFromUrl(): ProfileTab {
    const segments = window.location.pathname.split('/').filter(Boolean);
    const tab = segments[1] as ProfileTab | undefined;

    return tab && VALID_TABS.includes(tab) ? tab : 'overview';
  }

  /**
   * Переключает активную вкладку и сбрасывает временные состояния формы.
   */
  syncTabWithUrl(): void {
    const nextTab = this.getTabFromUrl();
    this.touchedFields.clear();
    this.fieldErrors.value = {};
    this.formError.value = null;
    this.syncFormValuesWithProfile(this.profile.value);
    this.activeTab.value = nextTab;
  }

  async loadProfile(): Promise<void> {
    const accountId = user.getId();
    this.activeTab.value = this.getTabFromUrl();
    this.errorMessage.value = null;

    const res = await user.loadOwnProfile();
    if (!res || this.destroyed || user.getId() !== accountId) return;
    if (res instanceof ApiSuccess) {
      this.syncFormValuesWithProfile(res.data);
      this.profile.value = res.data;
    } else {
      this.errorMessage.value = DEFAULT_ERROR_MESSAGE;
    }
  }

  /** Загружает новый аватар и обновляет карточку профиля после ответа сервера. */
  async uploadAvatar(file: File): Promise<void> {
    if (this.isAvatarUploading.value) return;

    this.isAvatarUploading.value = true;
    const accountId = user.getId();

    try {
      const result = await ProfileApi.uploadAvatar(file);
      if (user.getId() !== accountId) return;
      if (result instanceof ApiSuccess && result.data.icon_url) {
        if (this.profile.value) {
          this.profile.value = { ...this.profile.value, icon_url: result.data.icon_url };
          user.rememberProfile(this.profile.value);
        }
        user.setAvatarUrl(result.data.icon_url);
        eventBus.emit('snackbar:show', { text: 'Фотография профиля обновлена', type: 'success' });
        return;
      }

      eventBus.emit('snackbar:show', {
        text: result instanceof ApiError ? result.message : DEFAULT_ERROR_MESSAGE,
        type: 'error',
      });
    } finally {
      this.isAvatarUploading.value = false;
    }
  }

  private syncFormValuesWithProfile(data: ProfileData | null = this.profile.value): void {
    this.formValues = {
      bio: data?.bio ?? '',
      first_name: data?.first_name ?? '',
      last_name: data?.last_name ?? '',
      nickname: data?.nickname ?? '',
      phone: data?.phone_number ?? '',
      email: data?.email ?? '',
      old_password: '',
      new_password: '',
      confirm_password: '',
    };
  }

  /** Изменил ли пользователь хоть одно поле публичного профиля относительно сохранённого. */
  isPublicFormDirty(): boolean {
    return this.changedPublicFields().length > 0;
  }

  hasUnsavedChanges(): boolean {
    switch (this.activeTab.value) {
      case 'public':
        return this.isPublicFormDirty();
      case 'email':
        return this.formValues.email.trim() !== (this.profile.value?.email ?? '');
      case 'phone':
        return this.formValues.phone.trim() !== (this.profile.value?.phone_number ?? '');
      case 'password':
        return Boolean(
          this.formValues.old_password ||
          this.formValues.new_password ||
          this.formValues.confirm_password,
        );
      default:
        return false;
    }
  }

  private changedPublicFields(): Array<'first_name' | 'last_name' | 'nickname' | 'bio'> {
    const data = this.profile.value;
    return (['first_name', 'last_name', 'nickname', 'bio'] as const).filter(
      (field) => this.formValues[field].trim() !== (data?.[field] ?? '').trim(),
    );
  }

  private setField(field: ProfileField, value: string): void {
    this.formValues[field] = value;
    this.formError.value = null;

    if (this.touchedFields.has(field)) {
      this.updateSingleFieldError(field);
    } else if (field in this.fieldErrors.value) {
      const next = { ...this.fieldErrors.value };
      delete next[field];
      this.fieldErrors.value = next;
    }

    if (field === 'new_password' && this.touchedFields.has('confirm_password')) {
      this.updateSingleFieldError('confirm_password');
    }
  }

  private updateSingleFieldError(field: ProfileField): void {
    const error = validateProfileField(field, this.formValues[field], this.formValues);
    const next = { ...this.fieldErrors.value };

    if (error) {
      next[field] = error;
    } else {
      delete next[field];
    }

    this.fieldErrors.value = next;
  }

  private async submit(): Promise<void> {
    const tab = this.activeTab.value;
    if (this.isSubmitting.value || tab === 'security' || tab === 'overview') {
      return;
    }

    this.formError.value = null;

    const fields = tab === 'public' ? this.changedPublicFields() : PROFILE_TAB_FIELDS[tab];
    if (!fields.length) return;
    const { isValid, fieldErrors } = validateProfileTab(tab, this.formValues, fields);
    if (!isValid) {
      (Object.keys(fieldErrors) as ProfileField[]).forEach((f) => this.touchedFields.add(f));
      this.fieldErrors.value = fieldErrors;
      return;
    }

    this.fieldErrors.value = {};
    this.isSubmitting.value = true;

    if (tab === 'password') {
      const result = await ProfileApi.updatePassword({
        old_password: this.formValues.old_password,
        new_password: this.formValues.new_password,
      });

      this.isSubmitting.value = false;

      if (result instanceof ApiSuccess) {
        this.touchedFields.clear();
        this.syncFormValuesWithProfile(this.profile.value);
        void router.goTo(ROUTES.PROFILE_SECURITY);
        return;
      }

      this.handleApiError(result);
      return;
    }

    const accountId = user.getId();
    const payload = this.buildUpdatePayload(tab);
    const result = await ProfileApi.updateProfile(payload);
    if (user.getId() !== accountId) return;

    this.isSubmitting.value = false;

    if (result instanceof ApiSuccess) {
      this.touchedFields.clear();
      const updatedProfile = result.data;
      user.rememberProfile(updatedProfile);

      this.syncFormValuesWithProfile(updatedProfile);
      this.profile.value = updatedProfile;

      void router.goTo(tab === 'public' ? ROUTES.PROFILE : ROUTES.PROFILE_SECURITY);

      void user.updateCurrentUser();
      return;
    }

    this.handleApiError(result);
  }

  private buildUpdatePayload(tab: 'public' | 'email' | 'phone'): UpdateProfileData {
    switch (tab) {
      case 'public':
        return Object.fromEntries(
          this.changedPublicFields().map((field) => [field, this.formValues[field].trim()]),
        );
      case 'email':
        return {
          email: this.formValues.email.trim().toLowerCase(),
        };
      case 'phone':
        return {
          phone_number: this.formValues.phone.trim(),
        };
    }
  }

  private handleApiError(error: ApiError): void {
    const nextErrors: ProfileFieldErrors = {};

    if (Array.isArray(error.details)) {
      for (const detail of error.details) {
        let mappedField: ProfileField;

        switch (detail.field) {
          case 'phone_number':
            mappedField = 'phone';
            break;
          case 'password':
            mappedField = 'new_password';
            break;
          default:
            mappedField = detail.field as ProfileField;
            break;
        }

        if (mappedField in this.formValues && !nextErrors[mappedField]) {
          nextErrors[mappedField] = normalizeProfileBackendReason(mappedField, detail.reason);
        }
      }
    }

    if (error.status === STATUSES.CONFLICT) {
      const tab = this.activeTab.value;
      if (tab === 'public') nextErrors.nickname ??= 'nickname_already_exists';
      if (tab === 'email') nextErrors.email ??= 'email_already_exists';
      if (tab === 'phone') nextErrors.phone ??= 'phone_already_exists';
    }

    if (
      this.activeTab.value === 'password' &&
      (error.code === 'INVALID_CREDENTIALS' || error.status === STATUSES.BAD_REQUEST) &&
      Object.keys(nextErrors).length === 0
    ) {
      nextErrors.old_password = 'invalid_old_password';
    }

    if (Object.keys(nextErrors).length > 0) {
      this.fieldErrors.value = nextErrors;
      return;
    }

    this.formError.value =
      error.status === STATUSES.BAD_REQUEST
        ? 'Проверьте правильность заполнения полей'
        : error.status >= 500
          ? DEFAULT_ERROR_MESSAGE
          : error.message || DEFAULT_ERROR_MESSAGE;
  }
}
