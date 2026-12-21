import './ToggleSwitch.scss';
import { escapeHtml } from '@/helpers/EscapeHtml.ts';
import { renderAttrs } from '@/helpers/RenderAttrs.ts';

export interface ToggleSwitchParams {
  checked: boolean;
  ariaLabel: string;
  id?: string;
  className?: string;
  attrs?: Record<string, string>;
}

/**
 * Переключатель-«пилюля»: кнопка с role="switch".
 */
export function ToggleSwitch({
  checked,
  ariaLabel,
  id,
  className = '',
  attrs = {},
}: ToggleSwitchParams): string {
  const idAttr = id ? `id="${escapeHtml(id)}"` : '';
  const classes = `toggle-switch ${className}`.trim();
  return `
    <button ${idAttr} type="button" role="switch" aria-checked="${checked}"
      aria-label="${escapeHtml(ariaLabel)}" class="${escapeHtml(classes)}" ${renderAttrs(attrs)}>
      <span class="toggle-switch__knob" aria-hidden="true"></span>
    </button>
  `;
}
