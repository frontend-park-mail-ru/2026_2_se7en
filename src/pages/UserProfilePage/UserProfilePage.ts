import '@/pages/ProfilePage/ProfilePage.scss';
import { Button } from '@/components/core/Button';
import { ContactsApi } from '@/api/contacts/ContactsApi';
import { DefaultLayout } from '@/layouts/DefaultLayout';
import { LabeledBack } from '@/components/core/LabeledBack';
import { Page } from '@/pages/Page';
import { ProfileContactActions } from '@/components/profile/ProfileContactActions';
import { ProfileOverview } from '@/components/profile/ProfileOverview';
import { ROUTES } from '@/constants/Routes';
import { USING_MOCK } from '@/api/api.constants';
import { UserProfilePageModel } from './UserProfilePage.model';
import { bindCopyValue } from '@/helpers/CopyValue';
import { chatMuteRow } from '@/components/chat/ChatMuteRow';
import { closeAttachmentViewer } from '@/components/chat/attachments/AttachmentImageViewer';
import { escapeHtml } from '@/helpers/EscapeHtml';
import { router } from '@/helpers/Router';
import { user } from '@/store/User';

export class UserProfilePage extends Page {
  private readonly layout = new DefaultLayout();
  private readonly model = new UserProfilePageModel();
  private contactActions: ProfileContactActions | null = null;

  constructor() {
    super();
    this.setSubscribers([this.model.state], () => this.update());
  }

  render(): string {
    const { profile, isLoading, error, contactsError } = this.model.state.value;
    return this.layout.render(`
      <div class="profile-page">
        <main class="profile-page__main">
          <header class="profile-page__header">
            ${LabeledBack('К контактам', { href: ROUTES.CONTACTS }, 'profile-overview__back')}
            <h1 class="profile-page__title">Профиль пользователя</h1>
          </header>
          ${USING_MOCK.CONTACTS ? '<p class="profile-overview__notice">Демонстрационные профили. Контакты сохраняются в этом браузере.</p>' : ''}
          ${isLoading ? '<p class="profile-page__loading" role="status">Загрузка…</p>' : ''}
          ${
            error
              ? `<div class="profile-page__content">
            <p class="profile-page__error" role="alert">${escapeHtml(error)}</p>
            ${Button({ text: 'Попробовать ещё раз', mode: 'secondary', attrs: { 'data-user-profile-retry': '' } })}
          </div>`
              : ''
          }
          ${profile ? ProfileOverview(profile, false) : ''}
          ${
            contactsError
              ? `<div class="profile-page__content">
            <p class="profile-page__error" role="alert">${escapeHtml(contactsError)}</p>
            ${Button({ text: 'Повторить загрузку контактов', mode: 'secondary', attrs: { 'data-user-profile-retry': '' } })}
          </div>`
              : ''
          }
        </main>
      </div>
    `);
  }

  bindEvents(): void {
    this.layout.bindEvents();
    bindCopyValue(this.container);
    this.container
      ?.querySelector('[data-user-profile-retry]')
      ?.addEventListener('click', this.loadProfile);
    const avatar = this.container?.querySelector<HTMLImageElement>('[data-profile-avatar]');
    avatar?.addEventListener('error', () => avatar.remove(), { once: true });
    if (avatar?.complete && !avatar.naturalWidth) avatar.remove();

    const muteSlot = this.container?.querySelector<HTMLElement>('[data-profile-mute-row]');
    const { profile: currentProfile, dialog } = this.model.state.value;
    if (muteSlot && currentProfile && dialog) {
      muteSlot.innerHTML = chatMuteRow({ entity: 'этого диалога', isMuted: dialog.isMuted });
      muteSlot
        .querySelector('[data-chat-mute-toggle]')
        ?.addEventListener('click', () => void this.toggleDialogMute());
    }

    const slot = this.container?.querySelector<HTMLElement>('[data-profile-contact-actions]');
    const { isContact, pseudonym, contactsError } = this.model.state.value;
    if (!slot || !currentProfile || contactsError) return;
    this.contactActions = new ProfileContactActions({
      isOwnProfile: currentProfile.id === user.getId(),
      isContact,
      pseudonym,
      displayName:
        [currentProfile.first_name, currentProfile.last_name].filter(Boolean).join(' ') ||
        currentProfile.nickname,
      addContact: (pseudonym) =>
        ContactsApi.createContact({ nickname: currentProfile.nickname, pseudonym }),
      removeContact: () => ContactsApi.deleteContact({ contact_user_id: currentProfile.id }),
    });
    this.contactActions.mount(slot);
  }

  private async toggleDialogMute(): Promise<void> {
    const { dialog } = this.model.state.value;
    if (!dialog) return;
    await this.model.setDialogMuted(!dialog.isMuted);
  }

  async afterMount(): Promise<void> {
    window.addEventListener('popstate', this.loadProfile);
    await this.loadProfile();
  }

  private readonly loadProfile = async (): Promise<void> => {
    if (!ROUTES.USER_PROFILE_PATTERN.test(window.location.pathname)) return;
    const id = decodeURIComponent(window.location.pathname.split('/')[2]);
    if (id === user.getId()) {
      await router.goTo(ROUTES.PROFILE, { replace: true });
      return;
    }
    await this.model.load(id);
  };

  private update(): void {
    if (!this.container) return;
    this.contactActions?.destroy();
    this.contactActions = null;
    this.replaceContent(this.render());
    this.bindEvents();
  }

  unmount(): void {
    closeAttachmentViewer('profile-avatar:');
    window.removeEventListener('popstate', this.loadProfile);
    this.contactActions?.destroy();
    this.layout.unmount();
    super.unmount();
  }
}
