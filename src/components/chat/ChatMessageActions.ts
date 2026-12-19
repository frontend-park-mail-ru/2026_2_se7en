import { ApiError } from '@/api/ApiResponse.ts';
import type { ChatAreaOptions } from './chat.types.ts';
import { debugError } from '@/helpers/DebugError.ts';
import { eventBus } from '@/helpers/EventBus.ts';
import type { ChatMessage, MessageDeleteScope } from '@/api/chats/chats.types.ts';

interface MessageEditState {
  messageId: string | null;
  draft: string;
  original: string;
  error: string;
}

interface MessageDeleteState {
  confirmOpen: boolean;
  confirmId: string | null;
  deleteForEveryone: boolean;
  error: string;
}

interface MessageActionsModel {
  readonly activeChat: { value: { id?: string } | null };
  updateMessage(
    messageId: string,
    content: string,
  ): Promise<{ data: ChatMessage } | ApiError | null>;
  deleteMessage(
    messageId: string,
    scope: MessageDeleteScope,
  ): Promise<{ data: ChatMessage } | ApiError | null>;
}

type MessageActionOptions = Pick<
  ChatAreaOptions,
  | 'messageMenuId'
  | 'editingMessageId'
  | 'messageEdit'
  | 'messageDelete'
  | 'messageActionPending'
  | 'replyTargetId'
>;

/** Управляет меню и действиями редактирования и удаления сообщений. */
export class ChatMessageActions {
  private messageMenuId: string | null = null;
  private replyTargetId: string | null = null;
  private editState: MessageEditState = {
    messageId: null,
    draft: '',
    original: '',
    error: '',
  };
  private deleteState: MessageDeleteState = {
    confirmOpen: false,
    confirmId: null,
    deleteForEveryone: false,
    error: '',
  };
  private pending = false;

  constructor(
    private readonly model: MessageActionsModel,
    private readonly getMessages: () => ChatMessage[],
    private readonly update: () => void,
  ) {}

  getOptions(userId: string | null): MessageActionOptions {
    const deleteTarget = this.getMessages().find(
      (message) => message.id === this.deleteState.confirmId,
    );
    return {
      messageMenuId: this.messageMenuId ?? undefined,
      replyTargetId: this.replyTargetId ?? undefined,
      editingMessageId: this.editState.messageId ?? undefined,
      messageEdit: {
        draft: this.editState.draft,
        error: this.editState.error,
      },
      messageDelete: {
        confirmOpen: this.deleteState.confirmOpen,
        confirmId: this.deleteState.confirmId ?? undefined,
        deleteForEveryone: this.deleteState.deleteForEveryone,
        canDeleteForEveryone: deleteTarget?.user_id === userId && !deleteTarget.is_deleted,
        error: this.deleteState.error,
        scope: this.deleteState.deleteForEveryone ? 'everyone' : 'me',
      },
      messageActionPending: this.pending,
    };
  }

  reset(): void {
    this.messageMenuId = null;
    this.replyTargetId = null;
    this.editState = { messageId: null, draft: '', original: '', error: '' };
    this.deleteState = {
      confirmOpen: false,
      confirmId: null,
      deleteForEveryone: false,
      error: '',
    };
    this.pending = false;
  }

  getReplyTargetId(): string | null {
    return this.replyTargetId;
  }

  insertTextAtSelection(text: string): number | null {
    const input = document.querySelector<HTMLTextAreaElement>('[data-message-edit-input]');
    if (!input || this.editState.messageId === null) return null;
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? start;
    input.value = input.value.slice(0, start) + text + input.value.slice(end);
    this.editState.draft = input.value;
    const cursor = start + text.length;
    input.focus({ preventScroll: true });
    input.setSelectionRange(cursor, cursor);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return cursor;
  }

  closeMenu(): void {
    if (!this.messageMenuId) return;
    this.messageMenuId = null;
    this.update();
  }

  clearReplyTarget(): void {
    if (!this.replyTargetId) return;
    this.replyTargetId = null;
    this.update();
  }

  handleClick(target: HTMLElement): boolean {
    const clickedMessageId = target.closest<HTMLElement>('[data-message-id]')?.dataset.messageId;
    if (this.messageMenuId && clickedMessageId !== this.messageMenuId) {
      this.messageMenuId = null;
      this.update();
    }

    const replyMessageId =
      target.closest<HTMLElement>('[data-message-reply]')?.dataset.messageReply;
    if (replyMessageId) {
      const message = this.findMessage(replyMessageId);
      if (!message || message.is_deleted) return true;
      this.replyTargetId = replyMessageId;
      this.messageMenuId = null;
      this.update();
      document.querySelector<HTMLInputElement>('[data-message-input]')?.focus();
      return true;
    }

    const editMessageId = target.closest<HTMLElement>('[data-message-edit]')?.dataset.messageEdit;
    if (editMessageId) {
      const message = this.findMessage(editMessageId);
      if (!message || message.is_deleted || message.type !== 'text') return true;
      this.messageMenuId = null;
      this.editState.messageId = editMessageId;
      this.editState.draft = message.content ?? '';
      this.editState.original = this.editState.draft;
      this.editState.error = '';
      this.update();
      const editInput = document.querySelector<HTMLTextAreaElement>('[data-message-edit-input]');
      editInput?.focus();
      if (editInput) editInput.setSelectionRange(editInput.value.length, editInput.value.length);
      return true;
    }

    const deleteMessageId =
      target.closest<HTMLElement>('[data-message-delete]')?.dataset.messageDelete;
    if (deleteMessageId) {
      const message = this.findMessage(deleteMessageId);
      if (!message || message.is_deleted) return true;
      this.messageMenuId = null;
      this.deleteState.confirmId = deleteMessageId;
      this.deleteState.confirmOpen = true;
      this.deleteState.deleteForEveryone = false;
      this.deleteState.error = '';
      this.update();
      return true;
    }

    const copyMessageId = target.closest<HTMLElement>('[data-message-copy]')?.dataset.messageCopy;
    if (copyMessageId) {
      const message = this.findMessage(copyMessageId);
      if (message?.content) void this.copyMessage(message.content);
      this.messageMenuId = null;
      this.update();
      return true;
    }

    if (target.closest('[data-cancel-message-edit]')) {
      this.closeEdit();
      return true;
    }
    if (target.closest('[data-cancel-message-reply]')) {
      this.replyTargetId = null;
      this.update();
      document.querySelector<HTMLInputElement>('[data-message-input]')?.focus();
      return true;
    }
    if (target.closest('[data-cancel-message-delete]')) {
      this.closeDelete();
      return true;
    }
    if (target.closest('[data-confirm-message-delete]')) {
      void this.confirmDelete();
      return true;
    }
    return false;
  }

  handleContextMenu(event: MouseEvent): boolean {
    const target = event.target as HTMLElement | null;
    const bubble = target?.closest<HTMLElement>('.chat-area__message');
    const row = bubble?.closest<HTMLElement>('[data-message-id]');
    const messageId = row?.dataset.messageId;
    if (!row || !messageId || !row.querySelector('[data-message-actions]')) return false;
    if (target?.closest('button, input, textarea, a')) return false;
    event.preventDefault();
    this.messageMenuId = messageId;
    this.update();
    return true;
  }

  handleInput(event: Event): boolean {
    const input = event.target as HTMLInputElement | HTMLTextAreaElement | null;
    if (!input?.matches('[data-message-edit-input]')) return false;
    this.editState.draft = input.value;
    const saveButton = document.querySelector<HTMLButtonElement>('[data-save-message-edit]');
    if (saveButton) saveButton.disabled = !input.value.trim() || this.pending;
    return true;
  }

  handleChange(event: Event): boolean {
    const input = event.target as HTMLInputElement | null;
    if (!input?.matches('[data-message-delete-everyone]')) return false;
    this.deleteState.deleteForEveryone = input.checked;
    this.update();
    return true;
  }

  handleKeydown(event: KeyboardEvent): boolean {
    if (event.key !== 'Escape') return false;
    if (this.deleteState.confirmOpen) {
      event.preventDefault();
      this.closeDelete();
      return true;
    }
    if (this.editState.messageId) {
      event.preventDefault();
      this.closeEdit();
      return true;
    }
    if (this.replyTargetId) {
      event.preventDefault();
      this.replyTargetId = null;
      this.update();
      return true;
    }
    if (this.messageMenuId) {
      this.messageMenuId = null;
      this.update();
      return true;
    }
    return false;
  }

  handleSubmit(event: SubmitEvent): boolean {
    const form = event.target as HTMLElement | null;
    if (!form?.matches('[data-message-edit-form]')) return false;
    event.preventDefault();
    void this.saveEdit();
    return true;
  }

  private findMessage(id: string): ChatMessage | undefined {
    return this.getMessages().find((message) => message.id === id);
  }

  private closeEdit(): void {
    if (this.pending) return;
    this.editState = { messageId: null, draft: '', original: '', error: '' };
    this.update();
  }

  private async saveEdit(): Promise<void> {
    const messageId = this.editState.messageId;
    if (!messageId || this.pending) return;
    if (!this.editState.draft.trim()) {
      this.editState.error = 'Сообщение не может быть пустым.';
      this.update();
      return;
    }
    if (this.editState.draft === this.editState.original) {
      this.closeEdit();
      return;
    }

    this.pending = true;
    this.editState.error = '';
    const chatId = this.getActiveChatId();
    this.update();
    const result = await this.model.updateMessage(messageId, this.editState.draft);
    if (this.getActiveChatId() !== chatId || this.editState.messageId !== messageId) return;
    this.pending = false;
    if (result instanceof ApiError) {
      this.editState.error = result.message;
    } else {
      this.editState = { messageId: null, draft: '', original: '', error: '' };
    }
    this.update();
  }

  private closeDelete(): void {
    if (this.pending) return;
    this.deleteState = {
      confirmOpen: false,
      confirmId: null,
      deleteForEveryone: false,
      error: '',
    };
    this.update();
  }

  private async confirmDelete(): Promise<void> {
    const messageId = this.deleteState.confirmId;
    if (!messageId || this.pending) return;
    this.pending = true;
    this.deleteState.error = '';
    const chatId = this.getActiveChatId();
    this.update();
    const scope: MessageDeleteScope = this.deleteState.deleteForEveryone ? 'everyone' : 'me';
    const result = await this.model.deleteMessage(messageId, scope);
    if (this.getActiveChatId() !== chatId || this.deleteState.confirmId !== messageId) return;
    this.pending = false;
    if (result instanceof ApiError) {
      this.deleteState.error = result.message;
    } else {
      this.deleteState = {
        confirmOpen: false,
        confirmId: null,
        deleteForEveryone: false,
        error: '',
      };
    }
    this.update();
  }

  private async copyMessage(content: string): Promise<void> {
    if (!navigator.clipboard?.writeText) {
      eventBus.emit('snackbar:show', { text: 'Не удалось скопировать сообщение.', type: 'error' });
      return;
    }
    try {
      await navigator.clipboard.writeText(content);
    } catch (error) {
      debugError(error);
      eventBus.emit('snackbar:show', { text: 'Не удалось скопировать сообщение.', type: 'error' });
    }
  }

  private getActiveChatId(): string | undefined {
    return this.model.activeChat.value?.id;
  }
}
