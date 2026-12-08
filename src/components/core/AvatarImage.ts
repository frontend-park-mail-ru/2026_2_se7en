import { escapeHtml } from '@/helpers/EscapeHtml';

export function AvatarImage(
  src: string | null | undefined,
  initials: string,
  className = '',
): string {
  if (!src) return escapeHtml(initials);

  return `<img class="${escapeHtml(className)}" src="${escapeHtml(src)}" alt="" data-avatar-fallback="${escapeHtml(initials)}">`;
}

export function bindAvatarFallbacks(): void {
  document.addEventListener(
    'error',
    (event) => {
      const image = event.target;
      if (image instanceof HTMLImageElement && image.hasAttribute('data-avatar-fallback')) {
        image.replaceWith(document.createTextNode(image.dataset.avatarFallback ?? ''));
      }
    },
    true,
  );
}
