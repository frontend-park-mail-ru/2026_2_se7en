import './Field.scss';
import { escapeHtml } from '@/helpers/EscapeHtml.ts';
import { renderFieldError } from '@/helpers/FieldError.ts';
import { EyeClosedIcon, EyeOpenIcon } from '@/components/core/Icons.ts';

export interface FieldParams {
  id: string;
  name: string;
  type?: string;
  label: string;
  placeholder?: string;
  value?: string;
  error?: string;
}

const authEyeClosedIcon = EyeClosedIcon.replace(
  'class="icon icon_md"',
  'class="icon icon_md is-hidden"',
);
const authEyeOpenIcon = EyeOpenIcon.replace(
  'class="icon icon_md is-hidden"',
  'class="icon icon_md"',
);

/**
 * Генерирует HTML-разметку поля ввода.
 */
export function Field({
  id,
  name,
  type = 'text',
  label,
  placeholder = '',
  value = '',
  error = '',
}: FieldParams): string {
  const isPassword = type === 'password';
  const hasError = Boolean(error);
  const labelClass = `field__label${hasError ? ' field__label_error' : ''}`;
  const inputClass = `field__input${hasError ? ' field__input_error' : ''}`;
  const passwordModifier = isPassword ? 'field__input_password' : '';

  const passwordToggle = isPassword
    ? `
    <button
      type="button"
      data-toggle-password="${id}"
      class="field__toggle"
      aria-label="Показать пароль"
    >
      ${authEyeClosedIcon}
      ${authEyeOpenIcon}
    </button>
  `
    : '';

  return `
  <div data-form-field="${id}">
    <label for="${id}" class="${labelClass}">
      ${escapeHtml(label)}
    </label>
    <div class="field__control">
      <input
        type="${type}"
        id="${id}"
        name="${name}"
        placeholder="${escapeHtml(placeholder)}"
        value="${escapeHtml(value)}"
        class="${inputClass} ${passwordModifier}"
        aria-invalid="${hasError}"
      />
      ${passwordToggle}
    </div>
    <div data-field-error>${renderFieldError(error, 'field__error')}</div>
  </div>
  `;
}
