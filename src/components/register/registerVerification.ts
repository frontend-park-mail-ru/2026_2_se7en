import type { RegistrationChallenge } from '@/api/auth/auth.types.ts';
import { escapeHtml } from '@/helpers/EscapeHtml.ts';
import { Button, type ButtonParams } from '@/components/core/Button.ts';

const VERIFICATION_BUTTONS: ButtonParams[] = [
  { id: 'registration-verify', text: 'Подтвердить', type: 'submit', mode: 'primary' },
  { id: 'registration-resend', text: 'Отправить код повторно', mode: 'secondary' },
  { id: 'registration-edit', text: 'Изменить почту или данные', mode: 'ghost' },
];

/** Генерирует форму подтверждения почты для незавершённой регистрации. */
export function renderRegisterVerification(challenge: RegistrationChallenge): string {
  return `
    <div class="register-form__card">
      <h2 class="register-form__title">Подтвердите почту</h2>
      <p class="register-form__subtitle">Отправили код на <strong>${escapeHtml(challenge.email)}</strong>.
        Введите 6 цифр из письма. Если письма нет, проверьте папку «Спам».</p>
      <form id="register-verification-form" class="register-form__form">
        <div>
          <label for="registration-code" class="register-field__label">Код из письма</label>
          <input id="registration-code" name="code" class="register-field__input register-verification__code"
            type="text" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}"
            minlength="6" maxlength="6" required aria-describedby="registration-code-expiry" />
        </div>
        <p id="registration-code-expiry" class="register-form__subtitle" data-code-expiry></p>
        ${VERIFICATION_BUTTONS.map((button) => Button({ ...button, className: 'button_block' })).join('')}
      </form>
    </div>`;
}
