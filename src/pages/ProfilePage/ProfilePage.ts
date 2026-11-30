import './ProfilePage.scss';
import { AvatarCropModal } from '@/components/profile/AvatarCropModal';
import { DefaultLayout } from '@/layouts/DefaultLayout';
import { Page } from '@/pages/Page';
import { ProfileContent } from '@/components/profile/ProfileContent';
import type { ProfileField } from '@/api/profile/profile.types';
import type { ProfileTab } from '@/components/profile/profile.types';
import { ROUTES } from '@/constants/Routes';
import { bindCopyValue } from '@/helpers/CopyValue';
import { bindPasswordToggles } from '@/helpers/PasswordToggle';
import { cropAvatarFile } from '@/helpers/ImageCrop';
import { eventBus } from '@/helpers/EventBus';
import { renderFieldError } from '@/helpers/FieldError';
import { renderProfileFormError } from '@/components/profile/ProfileForm';
import { router } from '@/helpers/Router';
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

    const segments = window.location.pathname.split('/').filter(Boolean);
    const tab = segments[1];

    if (tab && !VALID_TABS.includes(tab as ProfileTab)) {
      router.replaceState(ROUTES.PROFILE);
      this.model.syncTabWithUrl();
    }

    await this.model.loadProfile();
  }

  bindEvents(): void {
    this.layout.bindEvents();

    const avatar = this.container?.querySelector<HTMLImageElement>('[data-profile-avatar]');
    avatar?.addEventListener('error', () => avatar.remove(), { once: true });
    if (avatar?.complete && !avatar.naturalWidth) avatar.remove();

    this.container?.querySelector('[data-profile-retry]')?.addEventListener('click', () => {
      void this.model.loadProfile();
    });

    this.container?.querySelector('[data-profile-menu-back]')?.addEventListener('click', () => {
      void router.goTo(ROUTES.HOME);
    });

    bindCopyValue(this.container);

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
    const viewport = this.container?.querySelector<HTMLElement>('[data-avatar-crop-viewport]');
    const image = this.container?.querySelector<HTMLImageElement>('.avatar-crop__image');
    const zoomInput = this.container?.querySelector<HTMLInputElement>('[data-avatar-crop-zoom]');
    if (!viewport || !image || !zoomInput || !this.avatarCrop) return;

    const viewSize = viewport.clientWidth;

    /** Масштаб «обложки» считается по загруженной картинке, поэтому только после load. */
    const getCoverScale = (): number => {
      if (!image.naturalWidth || !image.naturalHeight) return 1;
      return Math.max(viewSize / image.naturalWidth, viewSize / image.naturalHeight);
    };

    const clampOffsets = (scale: number, offsetX: number, offsetY: number) => {
      const displayWidth = image.naturalWidth * scale;
      const displayHeight = image.naturalHeight * scale;
      return {
        offsetX: Math.min(0, Math.max(viewSize - displayWidth, offsetX)),
        offsetY: Math.min(0, Math.max(viewSize - displayHeight, offsetY)),
      };
    };

    const applyFrame = () => {
      if (!this.avatarCrop) return;
      image.style.width = `${image.naturalWidth * this.avatarCrop.scale}px`;
      image.style.height = `${image.naturalHeight * this.avatarCrop.scale}px`;
      image.style.left = `${this.avatarCrop.offsetX}px`;
      image.style.top = `${this.avatarCrop.offsetY}px`;
    };

    const centerFrame = () => {
      if (!this.avatarCrop) return;
      const centered = clampOffsets(
        this.avatarCrop.scale,
        (viewSize - image.naturalWidth * this.avatarCrop.scale) / 2,
        (viewSize - image.naturalHeight * this.avatarCrop.scale) / 2,
      );
      this.avatarCrop.offsetX = centered.offsetX;
      this.avatarCrop.offsetY = centered.offsetY;
      applyFrame();
    };

    const initFrame = () => {
      if (!this.avatarCrop) return;
      this.avatarCrop.scale = getCoverScale();
      centerFrame();
    };

    if (image.complete && image.naturalWidth) {
      initFrame();
    } else {
      image.addEventListener('load', initFrame, { once: true });
    }

    let dragStart: { pointerX: number; pointerY: number; offsetX: number; offsetY: number } | null =
      null;

    viewport.addEventListener('pointerdown', (event) => {
      if (!this.avatarCrop) return;
      dragStart = {
        pointerX: event.clientX,
        pointerY: event.clientY,
        offsetX: this.avatarCrop.offsetX,
        offsetY: this.avatarCrop.offsetY,
      };
      viewport.classList.add('avatar-crop__viewport_dragging');
      viewport.setPointerCapture(event.pointerId);
    });

    viewport.addEventListener('pointermove', (event) => {
      if (!dragStart || !this.avatarCrop) return;
      const next = clampOffsets(
        this.avatarCrop.scale,
        dragStart.offsetX + (event.clientX - dragStart.pointerX),
        dragStart.offsetY + (event.clientY - dragStart.pointerY),
      );
      this.avatarCrop.offsetX = next.offsetX;
      this.avatarCrop.offsetY = next.offsetY;
      applyFrame();
    });

    const stopDrag = () => {
      dragStart = null;
      viewport.classList.remove('avatar-crop__viewport_dragging');
    };
    viewport.addEventListener('pointerup', stopDrag);
    viewport.addEventListener('pointercancel', stopDrag);

    zoomInput.addEventListener('input', () => {
      if (!this.avatarCrop) return;
      const newScale = getCoverScale() * (Number(zoomInput.value) / 100);
      const ratio = newScale / this.avatarCrop.scale;
      const anchored = clampOffsets(
        newScale,
        viewSize / 2 - (viewSize / 2 - this.avatarCrop.offsetX) * ratio,
        viewSize / 2 - (viewSize / 2 - this.avatarCrop.offsetY) * ratio,
      );
      this.avatarCrop.scale = newScale;
      this.avatarCrop.offsetX = anchored.offsetX;
      this.avatarCrop.offsetY = anchored.offsetY;
      applyFrame();
    });

    this.container?.querySelectorAll('[data-avatar-crop-cancel]').forEach((button) => {
      button.addEventListener('click', () => this.closeAvatarCrop());
    });

    this.container?.querySelector('[data-avatar-crop-confirm]')?.addEventListener('click', () => {
      if (!this.avatarCrop) return;
      const crop = this.avatarCrop;
      void cropAvatarFile(image, viewSize, crop, crop.fileName)
        .then((file) => {
          this.closeAvatarCrop();
          void this.model.uploadAvatar(file);
        })
        .catch(() => {
          eventBus.emit('snackbar:show', {
            text: 'Не удалось обработать изображение. Попробуйте другой файл.',
            type: 'error',
          });
        });
    });
  }

  private closeAvatarCrop(): void {
    if (this.avatarCrop) {
      URL.revokeObjectURL(this.avatarCrop.src);
    }
    this.avatarCrop = null;
    this.update();
  }

  private readonly handlePopState = (): void => {
    if (ROUTES.PROFILE_PATTERN.test(window.location.pathname)) {
      const segments = window.location.pathname.split('/').filter(Boolean);
      const tab = segments[1] as ProfileTab | undefined;

      if (tab && !VALID_TABS.includes(tab)) {
        void router.goTo(ROUTES.PROFILE, { replace: true });
        return;
      }

      this.model.syncTabWithUrl();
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

  private updateSubmittingState(): void {
    const submitBtn = document.getElementById(PROFILE_SUBMIT_ID);
    if (!(submitBtn instanceof HTMLButtonElement)) return;

    const isSubmitting = this.model.isSubmitting.value;
    submitBtn.disabled = isSubmitting;
    submitBtn.textContent = isSubmitting ? PROFILE_TEXTS.BTN_SAVING : PROFILE_TEXTS.BTN_SAVE;
  }

  private update(): void {
    if (!this.container) return;
    this.replaceContent(this.render());
    this.bindEvents();
  }

  unmount(): void {
    window.removeEventListener('popstate', this.handlePopState);
    this.layout.unmount();
    this.model.destroy();
    super.unmount();
  }
}
