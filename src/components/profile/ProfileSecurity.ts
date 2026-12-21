import './ProfileSecurity.scss';
import { EditGroupIcon } from '@/components/core/Icons';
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
            <div class="profile-security__info"><span class="profile-security__label">${label}</span>
              ${value ? `<span class="profile-security__value">${escapeHtml(value)}</span>` : ''}
            </div>
            <a href="${href}" class="profile-security__btn" aria-label="${action}">
              <span class="button button_secondary profile-security__btn-text">${action}</span>
              <span class="profile-security__edit-icon" aria-hidden="true">${EditGroupIcon}</span>
            </a>
          </li>
        `,
          )
          .join('')}
      </ul>
    </section>
  `;
}
