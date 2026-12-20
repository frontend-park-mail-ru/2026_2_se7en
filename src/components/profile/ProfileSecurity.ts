import './ProfileSecurity.scss';
import { PROFILE_TEXTS } from '@/constants/Profile';
import type { ProfileSecurityParams } from './profile.types';
import { ROUTES } from '@/constants/Routes';
import { escapeHtml } from '@/helpers/EscapeHtml';

export function ProfileSecurity({ email, phone }: ProfileSecurityParams): string {
  const rows = [
    {
      label: PROFILE_TEXTS.LABEL_EMAIL,
      value: email,
      href: ROUTES.PROFILE_EMAIL,
      action: 'Изменить почту',
    },
    {
      label: PROFILE_TEXTS.LABEL_PHONE,
      value: phone,
      href: ROUTES.PROFILE_PHONE,
      action: phone ? 'Изменить телефон' : 'Добавить телефон',
    },
    {
      label: PROFILE_TEXTS.LABEL_PASSWORD,
      value: '',
      href: ROUTES.PROFILE_PASSWORD,
      action: 'Сменить пароль',
    },
  ];

  return `
    <section class="profile-security" aria-labelledby="profile-security-title">
      <h2 id="profile-security-title" class="profile-security__title">Почта, телефон и пароль</h2>
      <ul class="profile-security__rows">
        ${rows
          .map(
            ({ label, value, href, action }) => `
          <li class="profile-security__row">
            <div class="profile-security__info">${label}
              ${value ? `<span class="profile-security__value">${escapeHtml(value)}</span>` : ''}
            </div>
            <a href="${href}" class="button button_ghost profile-security__btn">${action}</a>
          </li>
        `,
          )
          .join('')}
      </ul>
    </section>
  `;
}
