import './ProfileOverview.scss';
import { Button } from '@/components/core/Button';
import { PROFILE_TEXTS } from '@/constants/Profile';
import { ProfileAvatar } from './ProfileAvatar';
import type { PublicProfileData } from '@/api/profile/profile.types';
import { ROUTES } from '@/constants/Routes';
import { escapeHtml } from '@/helpers/EscapeHtml';
import { CheckIcon, CopyIcon } from '@/components/core/Icons';

export function ProfileOverview(profile: PublicProfileData, isOwnProfile = true): string {
  const name = [profile.first_name, profile.last_name].filter(Boolean).join(' ').trim();
  const displayName = name || PROFILE_TEXTS.FALLBACK_NAME;
  const initial = Array.from(displayName)[0].toLocaleUpperCase('ru-RU');
  let avatarUrl = '';

  if (profile.icon_url) {
    try {
      const url = new URL(profile.icon_url, window.location.origin);
      if (['http:', 'https:'].includes(url.protocol)) avatarUrl = url.href;
    } catch {
      avatarUrl = '';
    }
  }

  const rows = [
    { label: 'Имя', value: profile.first_name },
    { label: 'Фамилия', value: profile.last_name },
    { label: 'Никнейм', value: profile.nickname ? `@${profile.nickname}` : null },
  ];

  const renderRows = (items: Array<{ label: string; value?: string | null }>): string =>
    items
      .map(
        ({ label, value }) => `
    <div class="profile-overview__row">
      <dt>${label}</dt>
      <dd${value?.trim() ? '' : ' class="profile-overview__muted"'}>${escapeHtml(value?.trim() || 'Не указано')}</dd>
    </div>
  `,
      )
      .join('');

  const avatar =
    !isOwnProfile && avatarUrl
      ? ProfileAvatar({
          ownerId: profile.id,
          name: displayName,
          url: avatarUrl,
          initials: initial,
          className: 'profile-overview__avatar',
        })
      : `<div class="profile-overview__avatar" role="img" aria-label="Аватар ${escapeHtml(displayName)}">
        <span aria-hidden="true">${escapeHtml(initial)}</span>
        ${avatarUrl ? `<img src="${escapeHtml(avatarUrl)}" alt="" data-profile-avatar>` : ''}
      </div>`;
  const heading = `<h2 class="profile-overview__name">${escapeHtml(displayName)}</h2>`;
  const nickname = profile.nickname
    ? `
      <div class="profile-overview__nickname-row">
        <p class="profile-overview__nickname">@${escapeHtml(profile.nickname)}</p>
        ${
          isOwnProfile
            ? `${Button({
                text: `<span data-copy-glyph>${CopyIcon}</span><span data-copy-success>${CheckIcon}</span>`,
                mode: 'ghost',
                className: 'profile-overview__copy',
                ariaLabel: 'Скопировать никнейм',
                title: 'Скопировать никнейм',
                attrs: { 'data-copy-value': profile.nickname, 'data-copy-feedback': 'icon' },
              })}
              <span class="profile-overview__copy-status" role="status" data-copy-status></span>`
            : Button({
                text: 'Скопировать',
                mode: 'secondary',
                className: 'profile-overview__copy',
                attrs: { 'data-copy-value': profile.nickname },
              })
        }
      </div>
    `
    : '';

  return `
    <article class="profile-overview${isOwnProfile ? ' profile-overview_own' : ''}" aria-label="Данные профиля">
      <div class="profile-overview__cover" aria-hidden="true"></div>
      <div class="profile-overview__body">
        ${avatar}
        ${
          isOwnProfile
            ? `<div class="profile-overview__identity">
                <div class="profile-overview__identity-text">${heading}${nickname}</div>
                <a href="${ROUTES.PROFILE_PUBLIC}" class="button button_secondary profile-overview__edit">Редактировать</a>
              </div>`
            : `${heading}${nickname}`
        }
        ${isOwnProfile ? '' : '<div class="profile-overview__actions" data-profile-contact-actions></div>'}
        ${isOwnProfile ? '' : '<div data-profile-mute-row></div>'}
        <section class="profile-overview__section" aria-labelledby="profile-public-title">
          ${
            isOwnProfile
              ? '<h3 id="profile-public-title" class="profile-overview__heading profile-overview__about-title">О себе</h3>'
              : `
                <h3 id="profile-public-title" class="profile-overview__heading">Публичная информация</h3>
                <dl class="profile-overview__details">${renderRows(rows)}</dl>
                <h4 class="profile-overview__heading profile-overview__about-title">О себе</h4>
              `
          }
          <p class="profile-overview__bio${profile.bio?.trim() ? '' : ' profile-overview__muted'}">${escapeHtml(profile.bio?.trim() || 'Описание пока не добавлено')}</p>
        </section>
      </div>
    </article>
  `;
}
