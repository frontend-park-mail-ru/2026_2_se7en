import './RegisterPage.scss';
import { ChatsPage } from '@/pages/ChatsPage/ChatsPage.js';
import { Page } from '@/pages/Page.js';
import { ROUTES } from '@/constants/Routes.js';
import type { RegisterField } from '@/api/auth/auth.types.js';
import { RegisterPageModel } from '@/pages/RegisterPage/RegisterPage.model.js';
import { bindPasswordToggles } from '@/helpers/PasswordToggle.js';
import { eventBus } from '@/helpers/EventBus.js';
import { renderFieldError } from '@/helpers/FieldError.js';
import { renderRegisterError } from '@/components/register/registerError.js';
import { renderRegisterForm } from '@/components/register/registerForm.js';
import { renderRegisterHeader } from '@/components/register/registerHeader.js';
import { renderRegisterVerification } from '@/components/register/registerVerification.ts';
import { showPage } from '@/helpers/ShowPage.js';
import { ELEMENT_IDS, ERROR_MESSAGES } from '@/pages/RegisterPage/register.constants.js';
import { bindAuthThemeButton, renderAuthThemeButton } from '@/components/Auth/AuthTheme.ts';
import { formatDuration, secondsUntil } from '@/helpers/Time.ts';

/**
 * View страницы регистрации.
 */
export class RegisterPage extends Page {
  static route = ROUTES.REGISTER;

  private readonly model = new RegisterPageModel();

  private timer?: ReturnType<typeof setInterval>;

  private offSuccess?: () => void;

  constructor() {
    super();

    this.setSubscribers([this.model.fieldErrors], () => this.updateFieldErrors());
    this.setSubscribers([this.model.generalError], () => this.updateGeneralError());
    this.setSubscribers([this.model.isSubmitting, this.model.attemptsExhausted], () => {
      this.updateSubmittingState();
      this.updateVerificationState();
    });
    this.setSubscribers([this.model.challenge], () => {
      if (!this.container) return;
      this.replaceContent(this.render());
      this.bindEvents();
      this.updateVerificationState();
      this.container.querySelector<HTMLInputElement>('#registration-code')?.focus();
    });
  }

  render(): string {
    const challenge = this.model.challenge.value;
    const form = challenge
      ? renderRegisterVerification(challenge)
      : renderRegisterForm({
          formData: this.model.formData,
          fieldErrors: this.model.fieldErrors.value,
          isSubmitting: this.model.isSubmitting.value,
        });

    return `
      <div class="register-page">
        ${renderRegisterHeader()}
        <div class="register-page__main">
          ${renderAuthThemeButton()}
          <div class="register-page__content">
            <div class="register-page__form-box">
              <div data-general-error-slot>
                ${renderRegisterError(this.model.generalError.value)}
              </div>
              ${form}
            </div>
          </div>
        </div>
      </div>
    `;
  }

  private updateFieldErrors(): void {
    if (!this.container) return;

    const errors = this.model.fieldErrors.value;

    (Object.keys(this.model.formData) as RegisterField[]).forEach((fieldId) => {
      const errKey = errors[fieldId];
      this.setFieldErrorDom(fieldId, errKey ? ERROR_MESSAGES[errKey] || errKey : '');
    });
  }

  private updateGeneralError(): void {
    if (!this.container) return;

    const slot = this.container.querySelector('[data-general-error-slot]');
    if (slot) {
      slot.innerHTML = renderRegisterError(this.model.generalError.value);
    }
  }

  private updateSubmittingState(): void {
    const submitBtn = document.getElementById(ELEMENT_IDS.SUBMIT_BUTTON);
    if (!(submitBtn instanceof HTMLButtonElement)) return;

    const isSubmitting = this.model.isSubmitting.value;
    submitBtn.disabled = isSubmitting;
    submitBtn.textContent = isSubmitting ? 'Создание...' : 'Создать аккаунт';
  }

  /**
   * Обновляет/убирает сообщение об ошибке под конкретным полем
   * без перерендера всей формы.
   */
  private setFieldErrorDom(field: RegisterField, message: string): void {
    const wrapper = this.container?.querySelector(`[data-form-field="${field}"]`);
    if (!wrapper) return;

    const hasError = Boolean(message);

    (['label', 'input'] as const).forEach((tag) => {
      wrapper.querySelector(tag)?.classList.toggle(`register-field__${tag}_error`, hasError);
    });

    wrapper.querySelector('input')?.setAttribute('aria-invalid', String(hasError));
    wrapper.querySelector('[data-field-description]')?.classList.toggle('is-hidden', hasError);

    const errorSlot = wrapper.querySelector('[data-field-error]');
    if (errorSlot) {
      errorSlot.innerHTML = renderFieldError(message, 'register-field__error');
    }
  }

  private updateVerificationState(): void {
    const challenge = this.model.challenge.value;
    if (!this.container || !challenge) return;
    const expiresIn = secondsUntil(challenge.expires_at);
    const resendIn = secondsUntil(challenge.resend_at);
    const busy = this.model.isSubmitting.value;
    const expiry = this.container.querySelector('[data-code-expiry]');
    if (expiry)
      expiry.textContent = expiresIn
        ? `Код действует ещё ${formatDuration(expiresIn)}`
        : 'Срок действия кода истёк. Запросите новый код.';
    const verify = this.container.querySelector<HTMLButtonElement>('#registration-verify');
    if (verify) {
      verify.disabled = busy || !expiresIn || this.model.attemptsExhausted.value;
      verify.textContent = busy ? 'Подождите…' : 'Подтвердить';
    }
    const resend = this.container.querySelector<HTMLButtonElement>('#registration-resend');
    if (resend) {
      resend.disabled = busy || resendIn > 0;
      resend.textContent = resendIn
        ? `Отправить повторно через ${formatDuration(resendIn)}`
        : 'Отправить код повторно';
    }
    const edit = this.container.querySelector<HTMLButtonElement>('#registration-edit');
    if (edit) edit.disabled = busy;
    const code = this.container.querySelector<HTMLInputElement>('#registration-code');
    if (code) code.disabled = busy;
  }

  bindEvents(): void {
    bindAuthThemeButton(this.container);
    this.container
      ?.querySelector('#register-verification-form')
      ?.addEventListener('submit', (event) => {
        event.preventDefault();
        const code =
          this.container?.querySelector<HTMLInputElement>('#registration-code')?.value ?? '';
        void this.model.verify(code);
      });
    this.container?.querySelector('#registration-resend')?.addEventListener('click', () => {
      void this.model.resend();
    });
    this.container
      ?.querySelector('#registration-edit')
      ?.addEventListener('click', () => this.model.editRegistration());
    document.getElementById(ELEMENT_IDS.FORM)?.addEventListener('submit', (event: SubmitEvent) => {
      event.preventDefault();
      eventBus.emit('register:submit');
    });

    (Object.keys(this.model.formData) as RegisterField[]).forEach((fieldName) => {
      const input = document.getElementById(fieldName);

      input?.addEventListener('input', () => {
        if (!(input instanceof HTMLInputElement)) return;
        eventBus.emit('register:field-change', { field: fieldName, value: input.value });
      });

      input?.addEventListener('blur', () => {
        eventBus.emit('register:field-blur', { field: fieldName });
      });
    });

    if (this.container) {
      bindPasswordToggles(this.container);
    }
  }

  async afterMount(): Promise<void> {
    this.updateVerificationState();
    this.timer = setInterval(() => this.updateVerificationState(), 1000);
    this.offSuccess = eventBus.on('register:success', () => {
      void showPage(ChatsPage, { replace: true });
    });
  }

  unmount(): void {
    if (this.timer) clearInterval(this.timer);
    this.offSuccess?.();
    this.model.destroy();
    super.unmount();
  }
}
