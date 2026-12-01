import './ContactsPage.scss';
import { ApiError } from '@/api/ApiResponse.ts';
import { ChatArea } from '@/components/chat/ChatArea.ts';
import { ChatMessageActions } from '@/components/chat/ChatMessageActions.ts';
import { ChatsPageModel } from '@/pages/ChatsPage/ChatsPage.model.ts';
import { ContactDialog } from '@/components/contacts/ContactDialog.ts';
import { ContactsApi } from '@/api/contacts/ContactsApi.ts';
import { ContactsList } from '@/components/contacts/ContactsList.ts';
import { ContactsPageModel } from './ContactsPage.model.ts';
import { DefaultLayout } from '@/layouts/DefaultLayout.ts';
import type { Message } from '@/api/chats/chats.types.ts';
import { Page } from '@/pages/Page.ts';
import { PagedScroll } from '@/helpers/PagedScroll.ts';
import { PublicProfileModal } from '@/components/profile/PublicProfileModal.ts';
import type { PublicProfileView } from '@/components/profile/PublicProfileModal.ts';
import { ROUTES } from '@/constants/Routes.ts';
import { eventBus } from '@/helpers/EventBus.ts';
import { handleMessageSendKeydown } from '@/components/chat/MessageSendForm.ts';
import { router } from '@/helpers/Router.ts';
import { user } from '@/store/User.ts';
import { formatMessageDate, formatMessageTime, getChatInitials } from '@/helpers/chat.ts';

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
  private readonly chatModel = new ChatsPageModel();
  private readonly chatArea = new ChatArea();
  private readonly messageActions = new ChatMessageActions(
    this.chatModel,
    () => this.chatModel.messages.value,
    () => this.update(),
  );
  private readonly messageScroll = new PagedScroll(
    '[data-message-history]',
    (direction) => {
      void this.chatModel.loadMoreMessages(direction);
    },
    true,
  );
  private searchTimer: number | null = null;
  private presenceTimer: number | null = null;
  private messageDraft = '';
  private dialogMenuOpen = false;
  private deleteConfirmOpen = false;
  private contactMenuOpenId: string | null = null;
  private pendingContactDeleteId: string | null = null;
  private publicProfile: PublicProfileView | null = null;
  private replyHighlightTimer?: number;
  private highlightedMessage: HTMLElement | null = null;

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
    this.setSubscribers(
      [
        this.chatModel.activeChat,
        this.chatModel.chats,
        this.chatModel.members,
        this.chatModel.messages,
        this.chatModel.firstUnreadId,
        this.chatModel.messagesLoading,
        this.chatModel.messagesError,
        this.chatModel.sendError,
        this.chatModel.sending,
        this.chatModel.messagePagination.state,
        this.chatModel.typingUsers,
      ],
      () => this.update(),
    );
  }

  render(): string {
    const isLoading = this.model.isLoading.value;
    const hasError = this.model.hasError.value;
    const contacts = this.model.contacts.value;
    const chat = this.chatModel.activeChat.value;
    const peerUserId = this.chatModel.members.value.find(
      (member) => member.user_id !== user.getId(),
    )?.user_id;
    const chatMessages = this.chatModel.messages.value;
    const messages: Message[] = chatMessages.map((message) => {
      const replySource = message.reply_to?.id
        ? chatMessages.find((candidate) => candidate.id === message.reply_to?.id)
        : undefined;
      const replyAuthor =
        message.reply_to?.nickname ??
        (replySource
          ? replySource.user_id === user.getId()
            ? user.getName()
            : (this.chatModel.members.value.find((member) => member.user_id === replySource.user_id)
                ?.profile.nickname ?? 'Пользователь')
          : '');
      return {
        id: message.id,
        text: message.content ?? '',
        isOutgoing: message.user_id === user.getId(),
        isRead: message.is_read,
        time: formatMessageTime(new Date(message.created_at)),
        dateLabel: formatMessageDate(new Date(message.created_at)),
        canEdit: message.user_id === user.getId() && message.type === 'text' && !message.is_deleted,
        canDelete: !message.is_deleted,
        canCopy: !message.is_deleted && message.type === 'text' && Boolean(message.content),
        isDeleted: message.is_deleted,
        deletedScope: message.deleted_for_me ? 'me' : 'everyone',
        isEdited: message.is_edited,
        replyTo: message.reply_to?.nickname
          ? {
              id: message.reply_to.id,
              authorName: message.reply_to.nickname,
              text: message.reply_to.is_deleted
                ? 'Сообщение удалено'
                : (message.reply_to.content ?? ''),
            }
          : replySource
            ? {
                id: replySource.id,
                authorName: replyAuthor,
                text: replySource.is_deleted ? 'Сообщение удалено' : (replySource.content ?? ''),
              }
            : undefined,
      };
    });
    const replyTargetId = this.messageActions.getReplyTargetId();
    const replyTarget = replyTargetId
      ? chatMessages.find((message) => message.id === replyTargetId)
      : undefined;
    const replyingTo = replyTarget
      ? {
          id: replyTarget.id,
          authorName:
            replyTarget.user_id === user.getId()
              ? user.getName()
              : (this.chatModel.members.value.find(
                  (member) => member.user_id === replyTarget.user_id,
                )?.profile.nickname ?? 'Пользователь'),
          text: replyTarget.is_deleted ? 'Сообщение удалено' : (replyTarget.content ?? ''),
        }
      : undefined;
    const rightPanel = chat
      ? this.chatArea.render(chat, this.chatModel.chats.value, false, false, {
          messages,
          firstUnreadId: this.chatModel.firstUnreadId.value,
          messagesLoading: this.chatModel.messagesLoading.value,
          messagesError: this.chatModel.messagesError.value,
          sendError: this.chatModel.sendError.value,
          sending: this.chatModel.sending.value,
          messagePagination: this.chatModel.messagePagination.state.value,
          draft: this.messageDraft,
          replyingTo,
          typingLabel: this.chatModel.typingUsers.value.length ? 'Собеседник печатает…' : '',
          peerUserId,
          menuOpen: this.dialogMenuOpen,
          deleteConfirmOpen: this.deleteConfirmOpen,
          ...this.messageActions.getOptions(user.getId()),
        })
      : this.contactDialog.render();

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
        ${rightPanel}
      </main>
      ${PublicProfileModal(this.publicProfile)}
    `,
      `layout_messenger layout_contacts${this.model.activeContact.value ? ' layout_contacts-open' : ''}`,
    );
  }

  private update(): void {
    if (!this.container) return;
    const focusedInput = document.activeElement?.matches(
      'input[name="contact-search"], [data-message-input]',
    )
      ? (document.activeElement as HTMLInputElement | HTMLTextAreaElement)
      : null;
    const selector = focusedInput?.matches('[data-message-input]')
      ? '[data-message-input]'
      : 'input[name="contact-search"]';
    const start = focusedInput?.selectionStart;
    const end = focusedInput?.selectionEnd;
    this.contactsScroll.capture(this.container);
    this.messageScroll.capture(this.container);
    this.replaceContent(this.render());
    if (focusedInput) {
      const next = this.container.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector);
      next?.focus();
      if (start != null && end != null) next?.setSelectionRange(start, end);
    }
    this.contactsScroll.connect(this.container);
    this.messageScroll.connect(this.container);
    this.chatArea.bindHistory(
      this.container,
      (id) => {
        this.chatModel.markVisibleMessageRead(id);
      },
      () => this.chatModel.loadLatestMessages(),
    );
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
    this.container?.addEventListener('contextmenu', this.handleContainerContextMenu);
    this.container?.addEventListener('keydown', this.handleContainerKeydown);
    this.container?.addEventListener('input', this.handleContainerInput);
    this.container?.addEventListener('change', this.handleContainerChange);
    this.container?.addEventListener('submit', this.handleContainerSubmit);
  }

  private readonly handleContainerInput = (event: Event): void => {
    const input = event.target as HTMLInputElement | HTMLTextAreaElement;
    if (this.messageActions.handleInput(event)) return;
    if (input.matches('[data-message-input]')) {
      this.messageDraft = input.value;
      this.chatModel.updateTyping(input.value);
      const sendButton = this.container?.querySelector<HTMLButtonElement>('.chat-area__send');
      if (sendButton) sendButton.disabled = !input.value.trim();
      return;
    }
    if (input.name !== 'contact-search') return;
    this.model.query = input.value;
    if (this.searchTimer !== null) window.clearTimeout(this.searchTimer);
    this.searchTimer = window.setTimeout(() => {
      this.searchTimer = null;
      void this.model.loadContacts();
    }, 250);
  };

  private readonly handleContainerChange = (event: Event): void => {
    this.messageActions.handleChange(event);
  };

  private readonly handleContainerKeydown = (event: KeyboardEvent): void => {
    if (this.messageActions.handleKeydown(event) || handleMessageSendKeydown(event)) return;
    if (event.key === 'Escape' && this.publicProfile) {
      this.closePublicProfile();
    }
  };

  private readonly handleContainerClick = (event: MouseEvent): void => {
    const target = event.target as HTMLElement | null;
    if (!target) return;
    if (this.messageActions.handleClick(target)) return;

    if (target.closest('[data-public-profile-close]')) {
      this.closePublicProfile();
      return;
    }

    const profileBackdrop = target.closest<HTMLElement>('[data-public-profile-backdrop]');
    if (profileBackdrop && target === profileBackdrop) {
      this.closePublicProfile();
      return;
    }

    const profileUserId = target.closest<HTMLElement>('[data-open-user-profile]')?.dataset
      .openUserProfile;
    if (profileUserId) {
      this.openPublicProfile(profileUserId);
      return;
    }

    const replyMessageId = target.closest<HTMLElement>('[data-message-jump]')?.dataset.messageJump;
    if (replyMessageId) {
      void this.jumpToMessage(replyMessageId);
      return;
    }

    const addContactButton = target.closest('[data-public-profile-add-contact]');
    if (addContactButton && this.publicProfile) {
      void this.addPublicProfileToContacts();
      return;
    }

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
      this.openDialog(contactItem.dataset.contactId);
      return;
    }

    if (target.closest('[data-messages-retry]')) {
      void this.chatModel.loadMessages();
      return;
    }
    if (target.closest('[data-dialog-menu-toggle]')) {
      this.dialogMenuOpen = !this.dialogMenuOpen;
      this.update();
      return;
    }
    if (target.closest('[data-dialog-delete]')) {
      this.dialogMenuOpen = false;
      this.deleteConfirmOpen = true;
      this.update();
      return;
    }
    if (target.closest('[data-cancel-delete]')) {
      this.deleteConfirmOpen = false;
      this.update();
      return;
    }
    if (target.closest('[data-chat-back]')) {
      this.model.activeContact.value = null;
      this.messageDraft = '';
      this.update();
      return;
    }

    if (target.closest('[data-confirm-delete]')) {
      void this.chatModel.deleteChat().then((result) => {
        if (result instanceof ApiError) {
          eventBus.emit('snackbar:show', { text: result.message, type: 'error' });
        } else {
          this.deleteConfirmOpen = false;
          this.model.activeContact.value = null;
        }
        this.update();
      });
      return;
    }

    if (target.closest('#contacts-retry')) {
      eventBus.emit('contacts:load');
    }
  };

  private readonly handleContainerContextMenu = (event: MouseEvent): void => {
    if (!this.messageActions.handleContextMenu(event)) return;
    this.dialogMenuOpen = false;
    this.update();
  };

  private readonly handleContainerSubmit = (event: SubmitEvent): void => {
    if (this.messageActions.handleSubmit(event)) return;
    const form = event.target as HTMLElement;
    if (!form.matches('[data-message-form]')) return;
    event.preventDefault();
    const text = this.messageDraft;
    if (!text.trim() || this.chatModel.sending.value) return;
    void this.chatModel
      .sendMessage(text, this.messageActions.getReplyTargetId() ?? undefined)
      .then(async (message) => {
        if (!message || this.chatModel.activeChat.value?.id !== message.chat_id) return;
        this.messageDraft = '';
        this.messageActions.clearReplyTarget();
        this.update();
        await this.chatModel.loadLatestMessages();
        if (this.container) {
          this.chatArea.scrollToLatest(this.container, message.chat_id);
        }
      });
  };

  private openDialog(peerId: string): void {
    eventBus.emit('contacts:select', { id: peerId });
    this.messageDraft = '';
    this.dialogMenuOpen = false;
    this.deleteConfirmOpen = false;
    this.messageActions.reset();
    this.contactMenuOpenId = null;
    void this.chatModel.createDialog(peerId).then((result) => {
      if (this.model.activeContact.value?.id !== peerId) return;
      if (result instanceof ApiError) {
        eventBus.emit('snackbar:show', { text: result.message, type: 'error' });
        return;
      }
      // Диалог открыт — переключаемся на чаты: слева список чатов, справа диалог.
      void router.goTo(ROUTES.HOME).then(() => {
        eventBus.emit('chats:select', { id: result.data.chat.id });
      });
    });
  }

  private async jumpToMessage(messageId: string): Promise<void> {
    const chatId = this.chatModel.activeChat.value?.id;
    if (!chatId || !this.container) return;

    const visibleMessage = this.container.querySelector<HTMLElement>(
      `[data-message-id="${CSS.escape(messageId)}"]`,
    );
    if (visibleMessage) {
      visibleMessage.scrollIntoView({ behavior: 'smooth', block: 'center' });
      this.highlightMessage(visibleMessage);
      return;
    }

    const found = await this.chatModel.selectChat(chatId, messageId);
    if (!this.container || this.chatModel.activeChat.value?.id !== chatId) return;

    const message = this.container.querySelector<HTMLElement>(
      `[data-message-id="${CSS.escape(messageId)}"]`,
    );
    if (found && message) {
      message.scrollIntoView({ behavior: 'smooth', block: 'center' });
      this.highlightMessage(message);
      return;
    }

    eventBus.emit('snackbar:show', { text: 'Не удалось открыть сообщение', type: 'error' });
  }

  private highlightMessage(message: HTMLElement): void {
    window.clearTimeout(this.replyHighlightTimer);
    this.highlightedMessage?.classList.remove('chat-area__message-row_reply-target');
    message.classList.remove('chat-area__message-row_reply-target');
    void message.offsetWidth;
    message.classList.add('chat-area__message-row_reply-target');
    this.highlightedMessage = message;
    this.replyHighlightTimer = window.setTimeout(() => {
      message.classList.remove('chat-area__message-row_reply-target');
      if (this.highlightedMessage === message) this.highlightedMessage = null;
    }, 1500);
  }

  private openPublicProfile(userId: string): void {
    const member = this.chatModel.members.value.find((candidate) => candidate.user_id === userId);
    if (!member?.profile) return;

    const profile = member.profile;
    const fullName = [profile.first_name, profile.last_name].filter(Boolean).join(' ');
    const name = fullName || profile.nickname;
    this.publicProfile = {
      userId,
      firstName: profile.first_name,
      lastName: profile.last_name,
      nickname: profile.nickname,
      bio: profile.bio,
      avatarUrl: profile.icon_url,
      initials: getChatInitials(name),
      isContact: true,
    };
    this.contactMenuOpenId = null;
    this.update();
    this.container?.querySelector<HTMLButtonElement>('[data-public-profile-close]')?.focus();
  }

  private closePublicProfile(): void {
    this.publicProfile = null;
    this.update();
  }

  private async addPublicProfileToContacts(): Promise<void> {
    const profile = this.publicProfile;
    if (!profile || profile.isContact || profile.isAddingContact) return;

    profile.isAddingContact = true;
    this.update();
    const result = await ContactsApi.createContact({ nickname: profile.nickname });
    if (this.publicProfile?.userId === profile.userId) {
      this.publicProfile.isAddingContact = false;
      if (result.success || (result instanceof ApiError && result.status === 409)) {
        this.publicProfile.isContact = true;
      }
      this.update();
    }
    if (result.success) {
      eventBus.emit('snackbar:show', { text: 'Контакт добавлен', type: 'success' });
    } else if (result instanceof ApiError && result.status === 409) {
      eventBus.emit('snackbar:show', { text: 'Пользователь уже в контактах', type: 'info' });
    } else if (result instanceof ApiError) {
      eventBus.emit('snackbar:show', { text: result.message, type: 'error' });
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
    this.chatModel.start(false);
    eventBus.emit('contacts:load');
    this.presenceTimer = window.setInterval(() => {
      if (!document.hidden) void this.model.loadContacts(true);
    }, 10000);
  }

  unmount(): void {
    window.clearInterval(this.presenceTimer ?? undefined);
    window.clearTimeout(this.replyHighlightTimer);
    this.highlightedMessage?.classList.remove('chat-area__message-row_reply-target');
    this.highlightedMessage = null;
    this.container?.removeEventListener('click', this.handleContainerClick);
    this.container?.removeEventListener('contextmenu', this.handleContainerContextMenu);
    this.container?.removeEventListener('keydown', this.handleContainerKeydown);
    this.container?.removeEventListener('input', this.handleContainerInput);
    this.container?.removeEventListener('change', this.handleContainerChange);
    this.container?.removeEventListener('submit', this.handleContainerSubmit);
    if (this.searchTimer !== null) window.clearTimeout(this.searchTimer);
    super.unmount();
    this.contactsScroll.disconnect();
    this.messageScroll.disconnect();
    this.chatArea.disconnectHistory();
    this.chatModel.destroy();
    this.layout.unmount();
    this.model.destroy();
  }
}
