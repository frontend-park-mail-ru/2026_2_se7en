import './PublicProfileModal.scss';
import { Button } from '@/components/core/Button.ts';
import { LabeledBack } from '@/components/core/LabeledBack';
import { ProfileCard } from '@/components/profile/ProfileCard.ts';
import { escapeHtml } from '@/helpers/EscapeHtml.ts';
import { user } from '@/store/User';

export interface PublicProfileView {
  userId: string;
  firstName: string;
  lastName?: string | null;
  nickname: string;
  bio?: string | null;
  avatarUrl?: string | null;
  initials: string;
  isContact?: boolean;
  isAddingContact?: boolean;
  isRemovingContact?: boolean;
}

const galleryModalSelector = '.public-profile-modal_dialog-gallery';
const galleryTabsSelector = '[data-profile-gallery] .attachment-gallery-tabs';
const profileDialogSelector = '.public-profile-modal__dialog';

type ProfileGalleryAnchor = {
  branch: string;
  scrollTop: number;
  tabOffset?: number;
  minBlockSize?: number;
  focusedTab?: string;
};

export function captureProfileGalleryAnchor(
  root: ParentNode,
  branch: string,
): ProfileGalleryAnchor | undefined {
  const modal = root.querySelector<HTMLElement>(galleryModalSelector);
  const dialog = modal?.querySelector<HTMLElement>(profileDialogSelector);
  const tabs = dialog?.querySelector<HTMLElement>(galleryTabsSelector);
  if (!branch || modal?.dataset.attachmentBranchKey !== branch || !dialog || !tabs) return;

  const viewportTop = dialog.getBoundingClientRect().top + dialog.clientTop;
  const tabsBounds = tabs.getBoundingClientRect();
  const tabOffset = tabsBounds.top - viewportTop;
  const visible = tabsBounds.bottom > viewportTop && tabOffset < dialog.clientHeight;
  const focused = document.activeElement;
  const focusedTab =
    focused instanceof HTMLElement && tabs.contains(focused)
      ? focused.dataset.galleryKind
      : undefined;
  const anchor: ProfileGalleryAnchor = { branch, scrollTop: dialog.scrollTop, focusedTab };
  if (!dialog.scrollTop) return anchor;
  if (tabOffset < dialog.clientHeight) anchor.tabOffset = tabOffset;
  if (!visible) return anchor;

  const section = tabs.closest<HTMLElement>('[data-profile-gallery]');
  const sectionOffset = (section?.getBoundingClientRect().top ?? tabsBounds.top) - viewportTop;
  const trailingPadding = Number.parseFloat(getComputedStyle(dialog).paddingBottom) || 0;
  anchor.minBlockSize = Math.max(
    0,
    Math.ceil(dialog.clientHeight - sectionOffset - trailingPadding),
  );
  return anchor;
}

export function restoreProfileGalleryAnchor(
  root: ParentNode,
  anchor: ProfileGalleryAnchor,
  activatedTab?: string,
): void {
  const modal = root.querySelector<HTMLElement>(galleryModalSelector);
  const dialog = modal?.querySelector<HTMLElement>(profileDialogSelector);
  const tabs = dialog?.querySelector<HTMLElement>(galleryTabsSelector);
  if (!dialog || !tabs || modal?.dataset.attachmentBranchKey !== anchor.branch) return;

  const currentOffset =
    tabs.getBoundingClientRect().top - (dialog.getBoundingClientRect().top + dialog.clientTop);
  const target =
    anchor.tabOffset === undefined
      ? anchor.scrollTop
      : dialog.scrollTop + currentOffset - anchor.tabOffset;
  if (Math.abs(dialog.scrollTop - target) >= 1) dialog.scrollTop = target;

  const tab = activatedTab ?? anchor.focusedTab;
  if (tab === 'media' || tab === 'file' || tab === 'voice') {
    const button = tabs.querySelector<HTMLButtonElement>(`[data-gallery-kind="${tab}"]`);
    if (button && document.activeElement !== button) button.focus({ preventScroll: true });
  }
}

/** Отображает публичные данные профиля поверх текущей страницы. */
export function PublicProfileModal(
  profile: PublicProfileView | null,
  gallery = '',
  galleryKey = '',
): string {
  if (!profile) return '';

  const fullName = [profile.firstName, profile.lastName].filter(Boolean).join(' ');
  const displayName = fullName || profile.nickname || 'Пользователь';
  const valueOrFallback = (value?: string | null): string =>
    value?.trim() ? escapeHtml(value) : 'Не указано';

  return `
    <div class="public-profile-modal${gallery ? ' public-profile-modal_dialog-gallery' : ''}"${galleryKey ? ` data-attachment-branch-key="${escapeHtml(galleryKey)}"` : ''} data-public-profile-backdrop role="presentation">
      <section class="public-profile-modal__dialog"${galleryKey ? ' data-attachment-scroll' : ''} role="dialog" aria-modal="true" aria-labelledby="public-profile-title">
        <header class="public-profile-modal__header">
          <h2 id="public-profile-title">${gallery ? 'Профиль пользователя' : 'Профиль'}</h2>
          ${
            gallery
              ? LabeledBack(
                  'К диалогу',
                  { attrs: { 'data-public-profile-close': '' } },
                  'public-profile-modal__back',
                )
              : Button({
                  text: '×',
                  mode: 'unstyled',
                  className: 'public-profile-modal__close',
                  ariaLabel: 'Закрыть профиль',
                  attrs: { 'data-public-profile-close': '' },
                })
          }
        </header>
        ${ProfileCard({ name: displayName, subtitle: gallery ? `@${profile.nickname}` : 'Публичный профиль', avatarUrl: profile.avatarUrl, initials: profile.initials, viewAvatarOwnerId: profile.userId !== user.getId() ? profile.userId : undefined })}
        <dl class="public-profile-modal__details">
          <div class="public-profile-modal__field">
            <dt>Имя</dt>
            <dd>${valueOrFallback(profile.firstName)}</dd>
          </div>
          <div class="public-profile-modal__field">
            <dt>Фамилия</dt>
            <dd>${valueOrFallback(profile.lastName)}</dd>
          </div>
          <div class="public-profile-modal__field">
            <dt>Никнейм</dt>
            <dd class="public-profile-modal__nickname">
              <span>${valueOrFallback(profile.nickname)}</span>
              ${
                profile.nickname
                  ? Button({
                      text: 'Скопировать',
                      ariaLabel: 'Скопировать никнейм',
                      mode: 'secondary',
                      className: 'public-profile-modal__copy',
                      attrs: { 'data-copy-value': profile.nickname },
                    })
                  : ''
              }
            </dd>
          </div>
          <div class="public-profile-modal__field public-profile-modal__field_about">
            <dt>О себе</dt>
            <dd>${valueOrFallback(profile.bio)}</dd>
          </div>
        </dl>
        <div class="public-profile-modal__actions">
          ${
            profile.userId === user.getId()
              ? '<span>Это вы</span>'
              : Button({
                  text: profile.isRemovingContact
                    ? 'Удаляем…'
                    : profile.isContact
                      ? 'Удалить из контактов'
                      : profile.isAddingContact
                        ? 'Добавляем…'
                        : 'Добавить в контакты',
                  mode: profile.isContact ? 'secondary' : 'primary',
                  className: profile.isContact ? 'public-profile-modal__remove' : '',
                  disabled: Boolean(profile.isAddingContact || profile.isRemovingContact),
                  attrs: {
                    [profile.isContact
                      ? 'data-public-profile-remove-contact'
                      : 'data-public-profile-add-contact']: '',
                  },
                })
          }
        </div>
        ${gallery}
      </section>
    </div>
  `;
}
