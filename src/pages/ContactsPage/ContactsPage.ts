import './ContactsPage.scss';
import { ApiError } from '@/api/ApiResponse.ts';
import { ChatsApi } from '@/api/chats/ChatsApi.ts';
import { ContactDialog } from '@/components/contacts/ContactDialog.ts';
import { ContactsApi } from '@/api/contacts/ContactsApi.ts';
import { ContactsList } from '@/components/contacts/ContactsList.ts';
import { ContactsPageModel } from './ContactsPage.model.ts';
import { DefaultLayout } from '@/layouts/DefaultLayout.ts';
import { Page } from '@/pages/Page.ts';
import { PagedScroll } from '@/helpers/PagedScroll.ts';
import { ROUTES } from '@/constants/Routes.ts';
import { eventBus } from '@/helpers/EventBus.ts';
import { router } from '@/helpers/Router.ts';

/**
 * View страницы контактов.
 * */
export class ContactsPage extends Page {
  static route = ROUTES.CONTACTS;

  private readonly model = new ContactsPageModel();
  private readonly layout = new DefaultLayout();
  private readonly contactsList = new ContactsList();
  private readonly contactsScroll = new PagedScroll('[data-contact-list]', (direction) => {
    if (this.searchTimer === null) void this.model.pagination.load(direction);
  });
  private readonly contactDialog = new ContactDialog();
  private searchTimer: number | null = null;
  private presenceTimer: number | null = null;
  private contactMenuOpenId: string | null = null;
  private pendingContactDeleteId: string | null = null;
  private dialogRequestVersion = 0;

  constructor() {
    super();

    this.setSubscribers(
      [
        this.model.contacts,
        this.model.pagination.state,
        this.model.activeContact,
        this.model.isLoading,
        this.model.hasError,
      ],
      () => this.update(),
    );
  }

  render(): string {
    const isLoading = this.model.isLoading.value;
    const hasError = this.model.hasError.value;
    const contacts = this.model.contacts.value;
    return this.layout.render(
      `
      <main class="contacts-page">
        ${this.contactsList.render(
          contacts,
          this.model.activeContact.value?.id ?? null,
          isLoading,
          hasError,
          contacts.length,
          this.model.query,
          this.contactMenuOpenId,
          this.pendingContactDeleteId,
          this.model.pagination.state.value,
        )}
        ${this.contactDialog.render()}
      </main>
    `,
      'layout_messenger layout_contacts',
    );
  }

  private update(): void {
    if (!this.container) return;
    const selector = 'input[name="contact-search"]';
    const focusedInput = this.container.querySelector<HTMLInputElement>(selector);
    const restoreFocus = focusedInput && document.activeElement === focusedInput;
    const start = focusedInput?.selectionStart;
    const end = focusedInput?.selectionEnd;
    this.contactsScroll.capture(this.container);
    this.replaceContent(this.render());
    if (restoreFocus) {
      const next = this.container.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector);
      next?.focus();
      if (start != null && end != null) next?.setSelectionRange(start, end);
    }
    this.contactsScroll.connect(this.container);
  }

  private updateContactItems(): void {
    const list = this.container?.querySelector<HTMLElement>('[data-contact-list]');
    if (!list || !this.container) return;

    this.contactsScroll.capture(this.container);
    list.innerHTML = this.contactsList.renderItems(
      this.model.contacts.value,
      this.model.activeContact.value?.id ?? null,
      this.model.isLoading.value,
      this.model.hasError.value,
      this.model.contacts.value.length,
      this.model.query,
      this.contactMenuOpenId,
      this.pendingContactDeleteId,
      this.model.pagination.state.value,
    );
    this.contactsScroll.connect(this.container);
  }

  bindEvents(): void {
    this.layout.bindEvents();
    this.container?.addEventListener('click', this.handleContainerClick);
    this.container?.addEventListener('input', this.handleContainerInput);
  }

  private readonly handleContainerInput = (event: Event): void => {
    const input = event.target as HTMLInputElement | HTMLTextAreaElement;
    if (input.name !== 'contact-search') return;
    this.model.query = input.value;
    if (this.searchTimer !== null) window.clearTimeout(this.searchTimer);
    this.searchTimer = window.setTimeout(() => {
      this.searchTimer = null;
      void this.model.loadContacts();
    }, 250);
  };

  private readonly handleContainerClick = (event: MouseEvent): void => {
    const target = event.target as HTMLElement | null;
    if (!target) return;
    const contactMenuId = target.closest<HTMLElement>('[data-contact-menu-toggle]')?.dataset
      .contactMenuToggle;
    if (contactMenuId) {
      this.contactMenuOpenId = this.contactMenuOpenId === contactMenuId ? null : contactMenuId;
      this.updateContactItems();
      return;
    }

    const deleteContactId =
      target.closest<HTMLElement>('[data-contact-delete]')?.dataset.contactDelete;
    if (deleteContactId) {
      void this.deleteContact(deleteContactId);
      return;
    }

    if (this.contactMenuOpenId && !target.closest('[data-contact-row]')) {
      this.contactMenuOpenId = null;
      this.updateContactItems();
    }

    const contactItem = target.closest<HTMLElement>('[data-contact-id]');
    if (contactItem?.dataset.contactId) {
      void this.openDialog(contactItem.dataset.contactId);
      return;
    }

    if (target.closest('#contacts-retry')) {
      eventBus.emit('contacts:load');
    }
  };

  private async openDialog(peerId: string): Promise<void> {
    const version = ++this.dialogRequestVersion;
    this.contactMenuOpenId = null;
    eventBus.emit('contacts:select', { id: peerId });
    const result = await ChatsApi.createDialog(peerId);
    if (version !== this.dialogRequestVersion) return;
    if (result instanceof ApiError) {
      this.model.activeContact.value = null;
      eventBus.emit('snackbar:show', { text: result.message, type: 'error' });
      return;
    }

    await router.goTo(ROUTES.HOME);
    if (window.location.pathname === ROUTES.HOME) {
      eventBus.emit('chats:select', { id: result.data.chat.id });
    }
  }

  private async deleteContact(contactId: string): Promise<void> {
    if (this.pendingContactDeleteId) return;

    this.pendingContactDeleteId = contactId;
    this.updateContactItems();
    const result = await ContactsApi.deleteContact({ contact_user_id: contactId });
    this.pendingContactDeleteId = null;
    this.contactMenuOpenId = null;

    if (result instanceof ApiError) {
      eventBus.emit('snackbar:show', { text: result.message, type: 'error' });
      this.updateContactItems();
      return;
    }

    if (this.model.activeContact.value?.id === contactId) {
      this.model.activeContact.value = null;
    }
    void this.model.loadContacts();
    eventBus.emit('snackbar:show', { text: 'Контакт удалён', type: 'success' });
  }

  async afterMount(): Promise<void> {
    eventBus.emit('contacts:load');
    this.presenceTimer = window.setInterval(() => {
      if (!document.hidden) void this.model.loadContacts(true);
    }, 10000);
  }

  unmount(): void {
    this.dialogRequestVersion += 1;
    window.clearInterval(this.presenceTimer ?? undefined);
    this.container?.removeEventListener('click', this.handleContainerClick);
    this.container?.removeEventListener('input', this.handleContainerInput);
    if (this.searchTimer !== null) window.clearTimeout(this.searchTimer);
    super.unmount();
    this.contactsScroll.disconnect();
    this.layout.unmount();
    this.model.destroy();
  }
}
