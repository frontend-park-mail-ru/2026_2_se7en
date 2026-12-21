import './ProfileAvatar.scss';
import { AvatarImage } from '@/components/core/AvatarImage';
import { escapeHtml } from '@/helpers/EscapeHtml';
import { openRenderedProfileAvatar } from '@/components/chat/attachments/AttachmentImageViewer';

interface ViewableAvatar {
  ownerId: string;
  name: string;
  url: string;
  initials: string;
  className: string;
}

export function ProfileAvatar({ ownerId, name, url, initials, className }: ViewableAvatar): string {
  return `<button type="button" class="${escapeHtml(className)} profile-avatar-view" data-view-profile-avatar="${escapeHtml(ownerId)}" aria-haspopup="dialog" aria-label="Открыть фото профиля: ${escapeHtml(name)}" disabled>${AvatarImage(url, initials)}</button>`;
}

export function bindProfileAvatarViewer(): void {
  document.addEventListener(
    'load',
    ({ target }) => {
      if (!(target instanceof HTMLImageElement) || !target.naturalWidth) return;
      const button = target.closest<HTMLButtonElement>('[data-view-profile-avatar]');
      if (button) button.disabled = false;
    },
    true,
  );
  document.addEventListener(
    'error',
    ({ target }) => {
      if (!(target instanceof HTMLImageElement)) return;
      const button = target.closest<HTMLButtonElement>('[data-view-profile-avatar]');
      if (!button) return;
      const placeholder = document.createElement('span');
      placeholder.className = button.className;
      placeholder.classList.remove('profile-avatar-view');
      placeholder.textContent = target.dataset.avatarFallback ?? '';
      button.replaceWith(placeholder);
    },
    true,
  );
  document.addEventListener('click', ({ target }) => {
    if (!(target instanceof Element)) return;
    const button = target.closest<HTMLButtonElement>('button[data-view-profile-avatar]:enabled');
    const image = button?.querySelector('img');
    if (button && image) openRenderedProfileAvatar(button, image);
  });
}
