import { ApiError } from '@/api/ApiResponse.ts';
import type { ChatAreaOptions } from './chat.types.ts';
import type { ChatMessage } from '@/api/chats/chats.types.ts';
import { debugError } from '@/helpers/DebugError.ts';
import { eventBus } from '@/helpers/EventBus.ts';

interface MessageActionsModel {
  readonly activeChat: { value: { id?: string } | null };
  updateMessage(
    messageId: string,
    content: string,
  ): Promise<{ data: ChatMessage } | ApiError | null>;
  deleteMessage(
    messageId: string,
    scope: 'me' | 'everyone',
  ): Promise<{ data: ChatMessage } | ApiError | null>;
}

type MessageActionOptions = Pick<
  ChatAreaOptions,
  | 'messageMenuId'
  | 'editingMessageId'
  | 'messageEditDraft'
  | 'messageEditError'
  | 'messageDeleteConfirmOpen'
  | 'messageDeleteConfirmId'
  | 'messageDeleteDeleteForEveryone'
  | 'messageDeleteCanDeleteForEveryone'
  | 'messageDeleteError'
  | 'messageActionPending'
>;

export class ChatMessageActions {
  private messageMenuId: string | null = null;
  private editingMessageId: string | null = null;
  private messageEditDraft = '';
  private messageEditOriginal = '';
  private messageEditError = '';
  private messageDeleteConfirmOpen = false;
  private messageDeleteConfirmId: string | null = null;
  private messageDeleteDeleteForEveryone = false;
  private messageDeleteError = '';
  private pending = false;

  constructor(
    private readonly model: MessageActionsModel,
    private readonly getMessages: () => ChatMessage[],
    private readonly update: () => void,
  ) {}

  getOptions(userId: string | null): MessageActionOptions {
    const deleteTarget = this.getMessages().find(
      (message) => message.id === this.messageDeleteConfirmId,
    );
    return {
      messageMenuId: this.messageMenuId ?? undefined,
      editingMessageId: this.editingMessageId ?? undefined,
      messageEditDraft: this.messageEditDraft,
      messageEditError: this.messageEditError,
      messageDeleteConfirmOpen: this.messageDeleteConfirmOpen,
      messageDeleteConfirmId: this.messageDeleteConfirmId ?? undefined,
      messageDeleteDeleteForEveryone: this.messageDeleteDeleteForEveryone,
      messageDeleteCanDeleteForEveryone:
        deleteTarget?.user_id === userId && !deleteTarget.is_deleted,
      messageDeleteError: this.messageDeleteError,
      messageActionPending: this.pending,
    };
  }

  reset(): void {
    this.messageMenuId = null;
    this.editingMessageId = null;
    this.messageEditDraft = '';
    this.messageEditOriginal = '';
    this.messageEditError = '';
    this.messageDeleteConfirmOpen = false;
    this.messageDeleteConfirmId = null;
    this.messageDeleteDeleteForEveryone = false;
    this.messageDeleteError = '';
    this.pending = false;
  }

  handleClick(target: HTMLElement): boolean {
    const clickedMessageId = target.closest<HTMLElement>('[data-message-id]')?.dataset.messageId;
    if (this.messageMenuId && clickedMessageId !== this.messageMenuId) {
      this.messageMenuId = null;
      this.update();
    }

    const editMessageId = target.closest<HTMLElement>('[data-message-edit]')?.dataset.messageEdit;
    if (editMessageId) {
      const message = this.findMessage(editMessageId);
      if (!message || message.is_deleted || message.type !== 'text') return true;
      this.messageMenuId = null;
      this.editingMessageId = editMessageId;
      this.messageEditDraft = message.content ?? '';
      this.messageEditOriginal = this.messageEditDraft;
      this.messageEditError = '';
      this.update();
      document.querySelector<HTMLTextAreaElement>('[data-message-edit-input]')?.focus();
      return true;
    }

    const deleteMessageId =
      target.closest<HTMLElement>('[data-message-delete]')?.dataset.messageDelete;
    if (deleteMessageId) {
      const message = this.findMessage(deleteMessageId);
      if (!message || message.is_deleted) return true;
      this.messageMenuId = null;
      this.messageDeleteConfirmId = deleteMessageId;
      this.messageDeleteConfirmOpen = true;
      this.messageDeleteDeleteForEveryone = false;
      this.messageDeleteError = '';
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
    this.messageEditDraft = input.value;
    const saveButton = document.querySelector<HTMLButtonElement>('[data-save-message-edit]');
    if (saveButton) saveButton.disabled = !input.value.trim() || this.pending;
    return true;
  }

  handleChange(event: Event): boolean {
    const input = event.target as HTMLInputElement | null;
    if (!input?.matches('[data-message-delete-everyone]')) return false;
    this.messageDeleteDeleteForEveryone = input.checked;
    this.update();
    return true;
  }

  handleKeydown(event: KeyboardEvent): boolean {
    if (event.key !== 'Escape') return false;
    if (this.messageDeleteConfirmOpen) {
      event.preventDefault();
      this.closeDelete();
      return true;
    }
    if (this.editingMessageId) {
      event.preventDefault();
      this.closeEdit();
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
    this.editingMessageId = null;
    this.messageEditDraft = '';
    this.messageEditOriginal = '';
    this.messageEditError = '';
    this.update();
  }

  private async saveEdit(): Promise<void> {
    const messageId = this.editingMessageId;
    if (!messageId || this.pending) return;
    if (!this.messageEditDraft.trim()) {
      this.messageEditError = 'Сообщение не может быть пустым.';
      this.update();
      return;
    }
    if (this.messageEditDraft === this.messageEditOriginal) {
      this.closeEdit();
      return;
    }

    this.pending = true;
    this.messageEditError = '';
    const chatId = this.getActiveChatId();
    this.update();
    const result = await this.model.updateMessage(messageId, this.messageEditDraft);
    if (this.getActiveChatId() !== chatId || this.editingMessageId !== messageId) return;
    this.pending = false;
    if (result instanceof ApiError) {
      this.messageEditError = result.message;
    } else {
      this.editingMessageId = null;
      this.messageEditDraft = '';
      this.messageEditOriginal = '';
      this.messageEditError = '';
    }
    this.update();
  }

  private closeDelete(): void {
    if (this.pending) return;
    this.messageDeleteConfirmOpen = false;
    this.messageDeleteConfirmId = null;
    this.messageDeleteDeleteForEveryone = false;
    this.messageDeleteError = '';
    this.update();
  }

  private async confirmDelete(): Promise<void> {
    const messageId = this.messageDeleteConfirmId;
    if (!messageId || this.pending) return;
    this.pending = true;
    this.messageDeleteError = '';
    const chatId = this.getActiveChatId();
    this.update();
    const scope = this.messageDeleteDeleteForEveryone ? 'everyone' : 'me';
    const result = await this.model.deleteMessage(messageId, scope);
    if (this.getActiveChatId() !== chatId || this.messageDeleteConfirmId !== messageId) return;
    this.pending = false;
    if (result instanceof ApiError) {
      this.messageDeleteError = result.message;
    } else {
      this.messageDeleteConfirmOpen = false;
      this.messageDeleteConfirmId = null;
      this.messageDeleteDeleteForEveryone = false;
      this.messageDeleteError = '';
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
