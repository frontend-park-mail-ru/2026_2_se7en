import { ApiSuccess } from '@/api/ApiResponse.ts';
import { AuthApi } from '@/api/auth/AuthApi.ts';
import { STATUSES } from '@/constants/Statuses.ts';
import { Signal } from '@/reactive/Signal.ts';
import { eventBus } from '@/helpers/EventBus.ts';
import { user } from '@/store/User.ts';
import { validateRegistrationCode } from '@/helpers/Validation.ts';
import type {
  RegisterField,
  RegisterFieldErrors,
  RegisterFormData,
  RegistrationChallenge,
} from '@/api/auth/auth.types.ts';
import {
  normalizeValidationReason,
  validateForm,
  validateSingleField,
} from './register.helpers.ts';

import { readRegistration, saveRegistration } from '@/store/Registration.ts';

/**
 * Модель страницы регистрации.
 *
 * Хранит стейт (Signal) и содержит всю логику: валидацию, запрос к API,
 * разбор ошибок.
 *
 * Связь с View:
 * - View → Model: EventBus (`register:submit`, `register:field-change`).
 * - Model → View: Signal (View подписан на изменения стейта).
 * - Model → кто угодно: EventBus (`register:success`).
 */
export class RegisterPageModel {
  readonly fieldErrors = new Signal<RegisterFieldErrors>({});
  readonly generalError = new Signal<string | null>(null);
  readonly isSubmitting = new Signal<boolean>(false);

  readonly challenge = new Signal<RegistrationChallenge | null>(readRegistration());
  readonly attemptsExhausted = new Signal(false);
  private destroyed = false;

  formData: RegisterFormData = {
    first_name: '',
    nickname: '',
    email: '',
    password: '',
  };

  private readonly touchedFields = new Set<RegisterField>();

  private readonly offSubmit: () => void;
  private readonly offFieldChange: () => void;
  private readonly offFieldBlur: () => void;

  constructor() {
    this.offSubmit = eventBus.on('register:submit', () => {
      void this.submit();
    });

    this.offFieldChange = eventBus.on('register:field-change', ({ field, value }) => {
      this.setField(field, value);
    });

    this.offFieldBlur = eventBus.on('register:field-blur', ({ field }) => {
      this.touchedFields.add(field);
      this.updateFieldError(field);
    });
  }

  destroy(): void {
    this.destroyed = true;
    this.offSubmit();
    this.offFieldChange();
    this.offFieldBlur();
  }

  private setField(field: RegisterField, value: string): void {
    this.formData[field] = value;

    this.generalError.value = null;

    if (this.touchedFields.has(field)) {
      this.updateFieldError(field);
    }
  }

  /**
   * Live-валидация поля: кладёт ошибку в сигнал fieldErrors (или убирает её),
   * если поле уже посещено. Пароль не триммится.
   */
  private updateFieldError(field: RegisterField): void {
    const value = this.formData[field];
    const reason = validateSingleField(field, field === 'password' ? value : value.trim());

    const errors = { ...this.fieldErrors.value };
    if (reason) errors[field] = reason;
    else delete errors[field];
    this.fieldErrors.value = errors;
  }

  private setChallenge(challenge: RegistrationChallenge | null): void {
    saveRegistration(challenge);
    this.attemptsExhausted.value = false;
    this.challenge.value = challenge;
  }

  editRegistration(): void {
    if (this.isSubmitting.value) return;
    this.formData.email = this.challenge.value?.email ?? this.formData.email;
    this.generalError.value = null;
    this.setChallenge(null);
  }

  async verify(code: string): Promise<void> {
    const challenge = this.challenge.value;
    if (!challenge || this.isSubmitting.value || this.destroyed) return;
    this.generalError.value = null;
    const codeError = validateRegistrationCode(code);
    if (codeError) {
      this.generalError.value = codeError;
      return;
    }
    this.isSubmitting.value = true;
    const result = await AuthApi.verifyRegistration(challenge.registration_id, code);
    if (this.destroyed) return;
    this.isSubmitting.value = false;
    if (result instanceof ApiSuccess) {
      saveRegistration(null);
      user.setAuthenticatedUser(result.data);
      eventBus.emit('register:success');
      return;
    }
    this.attemptsExhausted.value = result.code === 'CODE_ATTEMPTS_EXHAUSTED';
    this.generalError.value = result.message;
  }

  async resend(): Promise<void> {
    const challenge = this.challenge.value;
    if (!challenge || this.isSubmitting.value || this.destroyed) return;
    if (Date.now() < Date.parse(challenge.resend_at)) return;
    this.generalError.value = null;
    this.isSubmitting.value = true;
    const result = await AuthApi.resendRegistration(challenge.registration_id);
    if (this.destroyed) return;
    this.isSubmitting.value = false;
    if (result instanceof ApiSuccess) this.setChallenge(result.data);
    else this.generalError.value = result.message;
  }

  private async submit(): Promise<void> {
    if (this.isSubmitting.value || this.challenge.value || this.destroyed) return;

    (Object.keys(this.formData) as RegisterField[]).forEach((field) => {
      this.touchedFields.add(field);
    });

    this.fieldErrors.value = {};
    this.generalError.value = null;

    const { isValid, fieldErrors } = validateForm((field) => {
      const value = this.formData[field];
      return field === 'password' ? value : value.trim();
    });

    if (!isValid) {
      this.fieldErrors.value = fieldErrors;
      return;
    }

    this.isSubmitting.value = true;

    const result = await AuthApi.register({
      email: this.formData.email.trim().toLowerCase(),
      password: this.formData.password,
      nickname: this.formData.nickname.trim(),
      first_name: this.formData.first_name.trim(),
    });

    if (this.destroyed) return;
    this.isSubmitting.value = false;

    if (result instanceof ApiSuccess) {
      this.formData.password = '';
      this.setChallenge(result.data);
      return;
    }

    const nextErrors: RegisterFieldErrors = {};

    if (Array.isArray(result.details)) {
      for (const detail of result.details) {
        const field = detail.field as RegisterField;

        if (field in this.formData && !nextErrors[field]) {
          nextErrors[field] = normalizeValidationReason(field, detail.reason);
        }
      }
    }

    if (result.status === STATUSES.CONFLICT) {
      switch (result.code) {
        case 'EMAIL_TAKEN':
          nextErrors.email = 'email_already_exists';
          break;
        case 'NICKNAME_TAKEN':
          nextErrors.nickname = 'nickname_already_exists';
          break;
        default:
          break;
      }
    }

    if (Object.keys(nextErrors).length > 0) {
      this.fieldErrors.value = nextErrors;
      return;
    }

    this.generalError.value =
      result.status === STATUSES.BAD_REQUEST
        ? 'Проверьте правильность заполнения полей'
        : result.message || 'Произошла ошибка при регистрации';
  }
}
