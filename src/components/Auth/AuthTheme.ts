import './AuthTheme.scss';
import { Button } from '@/components/core/Button.ts';
import { ThemeIcon } from '@/components/core/Icons.ts';
import { toggleTheme } from '@/helpers/Theme.ts';

export function renderAuthThemeButton(): string {
  return Button({
    text: ThemeIcon,
    mode: 'unstyled',
    className: 'auth-theme-button',
    ariaLabel: 'Переключить тему',
    title: 'Переключить тему',
  });
}

export function bindAuthThemeButton(root: ParentNode | null): void {
  root?.querySelector('.auth-theme-button')?.addEventListener('click', toggleTheme);
}
