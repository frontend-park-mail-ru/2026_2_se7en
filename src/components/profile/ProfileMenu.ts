import './ProfileMenu.scss';
import type { ProfileTab } from './profile.types';
import { ROUTES } from '@/constants/Routes';

export function ProfileMenu(activeTab: ProfileTab): string {
  const isPublic = activeTab === 'overview' || activeTab === 'public';
  const sections = [
    {
      href: ROUTES.PROFILE,
      label: 'Публичный профиль',
      selected: isPublic,
      exact: activeTab === 'overview',
    },
    {
      href: ROUTES.PROFILE_SECURITY,
      label: 'Аккаунт',
      selected: !isPublic,
      exact: activeTab === 'security',
    },
  ];

  return `
    <nav class="profile-menu" aria-label="Разделы профиля">
      ${sections
        .map(
          ({ href, label, selected, exact }) => `
        <a href="${href}" class="profile-menu__item"
          ${selected ? `aria-current="${exact ? 'page' : 'location'}"` : ''}>${label}${selected ? '<span class="profile-menu__marker" aria-hidden="true"></span>' : ''}</a>
      `,
        )
        .join('')}
    </nav>
  `;
}

function readMarkerPosition(marker: HTMLElement) {
  const box = marker.getBoundingClientRect();
  const menu = marker.closest('.profile-menu')?.getBoundingClientRect();
  return { x: box.left - (menu?.left ?? 0), y: box.top - (menu?.top ?? 0), width: box.width };
}

export function updateProfileMenu(current: HTMLElement, next: HTMLElement): void {
  const marker = current.querySelector<HTMLElement>('.profile-menu__marker');
  const previous = marker?.parentElement;
  const links = [...current.querySelectorAll('a')];
  const nextLinks = [...next.querySelectorAll('a')];
  const selected = links[nextLinks.findIndex((link) => link.hasAttribute('aria-current'))];
  if (!marker || !selected || links.length !== nextLinks.length) return;

  const moved = selected !== previous;
  const from = moved ? readMarkerPosition(marker) : null;
  links.forEach((link, index) => {
    const active = nextLinks[index]?.getAttribute('aria-current');
    if (active) link.setAttribute('aria-current', active);
    else link.removeAttribute('aria-current');
  });
  if (!from) return;

  marker.getAnimations().forEach((animation) => animation.cancel());
  selected.append(marker);
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const to = readMarkerPosition(marker);
  if (!from.width || !to.width) return;
  marker.animate(
    [
      {
        transform: `translate(${from.x - to.x}px, ${from.y - to.y}px) scaleX(${from.width / to.width})`,
      },
      { transform: 'none' },
    ],
    { duration: 200, easing: 'cubic-bezier(0.4, 0, 0.2, 1)' },
  );
}
