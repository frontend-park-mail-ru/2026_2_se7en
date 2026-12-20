import './ProfilePage.scss';
import { DefaultLayout } from '@/layouts/DefaultLayout';
import { Page } from '@/pages/Page';
import { ProfileContent } from '@/components/profile/ProfileContent';
import type { ProfileField } from '@/api/profile/profile.types';
import type { ProfileTab } from '@/components/profile/profile.types';
import { ROUTES } from '@/constants/Routes';
import { bindCopyValue } from '@/helpers/CopyValue';
import { bindPasswordToggles } from '@/helpers/PasswordToggle';

import { eventBus } from '@/helpers/EventBus';
import { renderFieldError } from '@/helpers/FieldError';
import { renderProfileFormError } from '@/components/profile/ProfileForm';
import { router } from '@/helpers/Router';
import { updateProfileMenu } from '@/components/profile/ProfileMenu';
import { user } from '@/store/User.ts';
import { AvatarCropModal, bindAvatarCrop } from '@/components/profile/AvatarCropModal';
import { PROFILE_FORM_ID, PROFILE_SUBMIT_ID, PROFILE_TEXTS } from '@/constants/Profile';
import { ProfilePageModel, VALID_TABS } from './ProfilePage.model';
import { getProfileErrorMessage, validateAvatarFile } from './profile.helpers';

const ALL_PROFILE_FIELDS: ProfileField[] = [
  'bio',
  'first_name',
  'last_name',
  'nickname',
  'phone',
  'email',
  'old_password',
  'new_password',
  'confirm_password',
];

/**
 * Страница профиля.
 */
export class ProfilePage extends Page {
  static route = ROUTES.PROFILE;

  private readonly layout = new DefaultLayout();
  private readonly model = new ProfilePageModel();
  private renderedTab = this.model.activeTab.value;

  /** Выбранная для аватара картинка до подтверждения кадрирования. */
  private avatarCrop: {
    src: string;
    fileName: string;
    scale: number;
    offsetX: number;
    offsetY: number;
  } | null = null;

  constructor() {
    super();

    this.setSubscribers(
      [
        this.model.activeTab,
        this.model.profile,
        this.model.errorMessage,
        this.model.isAvatarUploading,
      ],
      () => this.update(),
    );
    this.setSubscribers([this.model.fieldErrors], () => this.updateFieldErrors());
    this.setSubscribers([this.model.formError], () => this.updateFormError());
    this.setSubscribers([this.model.isSubmitting], () => this.updateSubmittingState());
  }

  render(): string {
    const avatarCropHtml = this.avatarCrop ? AvatarCropModal({ src: this.avatarCrop.src }) : '';
    return this.layout.render(
      `${ProfileContent({
        profile: this.model.profile.value,
        overview: user.getProfileOverview(),
        activeTab: this.model.activeTab.value,
        formValues: this.model.formValues,
        fieldErrors: this.model.fieldErrors.value,
        isSubmitting: this.model.isSubmitting.value,
        formError: this.model.formError.value,
        errorMessage: this.model.errorMessage.value,
        isAvatarUploading: this.model.isAvatarUploading.value,
      })}${avatarCropHtml}`,
    );
  }

  async afterMount(): Promise<void> {
    window.addEventListener('popstate', this.handlePopState);
    window.addEventListener('beforeunload', this.handleBeforeUnload);

    const segments = window.location.pathname.split('/').filter(Boolean);
    const tab = segments[1];

    if (tab && !VALID_TABS.includes(tab as ProfileTab)) {
      router.replaceState(ROUTES.PROFILE);
      this.model.syncTabWithUrl();
    }

    if (this.model.activeTab.value !== 'overview' || !user.getProfileOverview(true)) {
      await this.model.loadProfile();
    }
  }

  bindEvents(): void {
    this.layout.bindEvents();

    const avatar = this.container?.querySelector<HTMLImageElement>('[data-profile-avatar]');
    avatar?.addEventListener('error', () => avatar.remove(), { once: true });
    if (avatar?.complete && !avatar.naturalWidth) avatar.remove();

    this.container?.querySelector('[data-profile-retry]')?.addEventListener('click', () => {
      void this.model.loadProfile();
    });

    bindCopyValue(this.container);
    this.updateFormActionsVisibility();

    this.container
      ?.querySelector('.profile-page')
      ?.addEventListener('click', this.handleNavigation);

    const form = document.getElementById(PROFILE_FORM_ID);
    form?.addEventListener('submit', (event: SubmitEvent) => {
      event.preventDefault();
      eventBus.emit('profile:submit');
    });

    ALL_PROFILE_FIELDS.forEach((field) => {
      const input = document.getElementById(field);
      if (!(input instanceof HTMLInputElement) && !(input instanceof HTMLTextAreaElement)) return;

      input.addEventListener('input', () => {
        eventBus.emit('profile:field-change', { field, value: input.value });
        this.updateFormActionsVisibility();
      });

      input.addEventListener('blur', () => {
        eventBus.emit('profile:field-blur', { field });
      });
    });

    const avatarTrigger = this.container?.querySelector<HTMLButtonElement>(
      '[data-profile-avatar-trigger]',
    );
    const avatarInput = this.container?.querySelector<HTMLInputElement>(
      '[data-profile-avatar-input]',
    );

    avatarTrigger?.addEventListener('click', () => avatarInput?.click());
    avatarInput?.addEventListener('change', () => {
      const file = avatarInput.files?.[0];
      avatarInput.value = '';
      if (!file) return;

      const validationError = validateAvatarFile(file);
      if (validationError) {
        eventBus.emit('snackbar:show', { text: validationError, type: 'error' });
        return;
      }

      this.avatarCrop = {
        src: URL.createObjectURL(file),
        fileName: file.name,
        scale: 1,
        offsetX: 0,
        offsetY: 0,
      };
      this.update();
    });

    if (this.avatarCrop) {
      this.bindAvatarCropEvents();
    }

    if (this.container) {
      bindPasswordToggles(this.container);
    }
  }

  /** Поведение модалки кадрирования: перетаскивание, зум, подтверждение. */
  private bindAvatarCropEvents(): void {
    bindAvatarCrop(this.container, this.avatarCrop, {
      onConfirm: (file) => {
        this.closeAvatarCrop();
        void this.model.uploadAvatar(file);
      },
      onCancel: () => this.closeAvatarCrop(),
      onCropError: () => {
        eventBus.emit('snackbar:show', {
          text: 'Не удалось обработать изображение. Попробуйте другой файл.',
          type: 'error',
        });
      },
    });
  }

  private closeAvatarCrop(): void {
    if (this.avatarCrop) {
      URL.revokeObjectURL(this.avatarCrop.src);
    }
    this.avatarCrop = null;
    this.update();
  }

  private readonly handleNavigation = (event: Event): void => {
    const target = event.target as Element | null;
    const link = target?.closest<HTMLAnchorElement>('.profile-menu a, .profile-page__back');
    if (!link || link.pathname === location.pathname || !this.model.hasUnsavedChanges()) return;
    if (!window.confirm('Выйти без сохранения изменений?')) {
      event.preventDefault();
      event.stopPropagation();
    }
  };

  private readonly handleBeforeUnload = (event: BeforeUnloadEvent): void => {
    if (this.model.hasUnsavedChanges()) event.preventDefault();
  };

  private readonly handlePopState = (): void => {
    if (ROUTES.PROFILE_PATTERN.test(window.location.pathname)) {
      const segments = window.location.pathname.split('/').filter(Boolean);
      const tab = segments[1] as ProfileTab | undefined;

      if (tab && !VALID_TABS.includes(tab)) {
        router.replaceState(ROUTES.PROFILE);
      }

      if (this.avatarCrop) {
        URL.revokeObjectURL(this.avatarCrop.src);
        this.avatarCrop = null;
      }
      this.model.syncTabWithUrl();
      if (this.model.activeTab.value !== 'overview' && !this.model.profile.value) {
        void this.model.loadProfile();
      }
    }
  };

  private updateFieldErrors(): void {
    if (!this.container) return;

    const errors = this.model.fieldErrors.value;

    ALL_PROFILE_FIELDS.forEach((field) => {
      const wrapper = this.container?.querySelector(`[data-form-field="${field}"]`);
      if (!wrapper) return;

      const message = getProfileErrorMessage(errors[field]);
      const hasError = Boolean(message);

      wrapper.querySelector('label')?.classList.toggle('profile-field__label_error', hasError);
      wrapper.querySelector('.input')?.classList.toggle('profile-field__input_error', hasError);

      const errorSlot = wrapper.querySelector('[data-field-error]');
      if (errorSlot) {
        errorSlot.innerHTML = renderFieldError(message, 'profile-field__error');
      }
    });
  }

  private updateFormError(): void {
    if (!this.container) return;

    const slot = this.container.querySelector('[data-form-error-slot]');
    if (slot) {
      slot.innerHTML = renderProfileFormError(this.model.formError.value);
    }
  }

  /** Показывает «Отмена»/«Сохранить» публичного профиля только после изменения полей. */
  private updateFormActionsVisibility(): void {
    const actions = this.container?.querySelector<HTMLElement>('[data-actions-until-dirty]');
    if (!actions) return;
    actions.hidden = !this.model.isPublicFormDirty();
  }

  private updateSubmittingState(): void {
    const submitBtn = document.getElementById(PROFILE_SUBMIT_ID);
    if (!(submitBtn instanceof HTMLButtonElement)) return;

    const isSubmitting = this.model.isSubmitting.value;
    submitBtn.disabled = isSubmitting;
    submitBtn.textContent = isSubmitting ? PROFILE_TEXTS.BTN_SAVING : PROFILE_TEXTS.BTN_SAVE;
  }

  private update(): void {
    if (!this.container) return;
    const tab = this.model.activeTab.value;
    const page = this.container.querySelector('.profile-page');
    const template = document.createElement('template');
    template.innerHTML = this.render();

    const currentMenu = page?.querySelector<HTMLElement>('.profile-menu');
    const nextMenu = template.content.querySelector<HTMLElement>('.profile-menu');
    const currentContent = page?.querySelector('[data-profile-content]');
    const nextContent = template.content.querySelector('[data-profile-content]');

    if (!page || !currentMenu || !nextMenu || !currentContent || !nextContent) {
      this.replaceContent(this.render());
      this.bindEvents();
      this.renderedTab = tab;
      return;
    }

    const scrollTop = this.renderedTab === tab ? page.scrollTop : 0;
    this.renderedTab = tab;
    updateProfileMenu(currentMenu, nextMenu);
    currentContent.replaceWith(nextContent);

    const previousCrop = this.container.querySelector('[data-avatar-crop]');
    const nextCrop = template.content.querySelector('[data-avatar-crop]');
    if (nextCrop && previousCrop) previousCrop.replaceWith(nextCrop);
    else if (nextCrop) page.after(nextCrop);
    else previousCrop?.remove();

    const avatarLetter = this.container.querySelector('.sidebar__avatar-letter');
    if (avatarLetter) {
      avatarLetter.textContent =
        template.content.querySelector('.sidebar__avatar-letter')?.textContent ?? '';
    }

    page.scrollTop = scrollTop;
    this.bindEvents();
  }

  unmount(): void {
    window.removeEventListener('popstate', this.handlePopState);
    window.removeEventListener('beforeunload', this.handleBeforeUnload);
    if (this.avatarCrop) URL.revokeObjectURL(this.avatarCrop.src);
    this.layout.unmount();
    this.model.destroy();
    super.unmount();
  }
}
