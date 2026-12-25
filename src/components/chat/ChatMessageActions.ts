import { ApiError } from '@/api/ApiResponse.ts';
import type { ChatAreaOptions } from './chat.types.ts';
import { debugError } from '@/helpers/DebugError.ts';
import { eventBus } from '@/helpers/EventBus.ts';
import { insertTextAtSelection } from '@/helpers/InsertText.ts';
import {
  ATTACHMENT_CLICK_SUPPRESSION_MS,
  ATTACHMENT_LONG_PRESS_MOVE_LIMIT_PX,
  ATTACHMENT_LONG_PRESS_MS,
} from './ChatMessageActions.constants.ts';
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
  private gestureListeners?: AbortController;
  private attachmentPress?: { id: string; pointer: number; x: number; y: number; timer: number };
  private suppressTouchClickUntil = 0;
  private longPressPointer?: number;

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
        allowEmpty: this.findMessage(this.editState.messageId ?? '')?.type === 'attachment',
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
    this.cancelAttachmentPress();
    this.suppressTouchClickUntil = 0;
    this.longPressPointer = undefined;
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

  hasUnsavedChanges(): boolean {
    return this.pending || this.editState.draft !== this.editState.original;
  }

  getReplyTargetId(): string | null {
    return this.replyTargetId;
  }

  /** Вставляет эмодзи или каомодзи в редактируемое сообщение на месте курсора. */
  insertTextAtSelection(text: string): number | null {
    const input = document.querySelector<HTMLTextAreaElement>('[data-message-edit-input]');
    if (!input || this.editState.messageId === null) return null;
    return insertTextAtSelection(input, text);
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
      if (
        !message ||
        message.is_deleted ||
        message.attachments?.some((attachment) => attachment.kind === 'voice') ||
        (message.type !== 'text' && message.type !== 'attachment')
      )
        return true;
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
    const target = event.target instanceof Element ? event.target : null;
    const bubble = target?.closest<HTMLElement>('.chat-area__message');
    const attachment = Boolean(bubble?.classList.contains('chat-area__message_attachments'));
    const messageId = this.getActionRow(bubble)?.dataset.messageId;
    if (!messageId) return false;
    if (!attachment && target?.closest('button, input, textarea, a')) return false;
    event.preventDefault();
    if (attachment && this.attachmentPress?.id === messageId) {
      this.longPressPointer = this.attachmentPress.pointer;
      this.cancelAttachmentPress();
      this.suppressTouchClickUntil = Date.now() + ATTACHMENT_CLICK_SUPPRESSION_MS;
    }
    this.openMessageMenu(messageId);
    return true;
  }

  bindAttachmentGestures(container?: HTMLElement | null): void {
    this.unbindAttachmentGestures();
    if (!container) return;
    this.gestureListeners = new AbortController();
    const { signal } = this.gestureListeners;
    container.addEventListener('pointerdown', this.beginAttachmentPress, { passive: true, signal });
    window.addEventListener('pointermove', this.moveAttachmentPress, {
      capture: true,
      passive: true,
      signal,
    });
    for (const type of ['pointerup', 'pointercancel'] as const) {
      window.addEventListener(type, this.endAttachmentPress, {
        capture: true,
        passive: true,
        signal,
      });
    }
    window.addEventListener('scroll', this.cancelAttachmentPress, {
      capture: true,
      passive: true,
      signal,
    });
    window.addEventListener('blur', this.cancelAttachmentPress, { signal });
    container.addEventListener('click', this.ignoreLongPressClick, { capture: true, signal });
    container.addEventListener('keydown', this.handleAttachmentMenuKey, { signal });
  }

  unbindAttachmentGestures(): void {
    this.gestureListeners?.abort();
    this.cancelAttachmentPress();
    this.suppressTouchClickUntil = 0;
    this.longPressPointer = undefined;
  }

  private getActionRow(target: Element | null | undefined): HTMLElement | null {
    const row = target?.closest<HTMLElement>('[data-message-id]');
    return row?.querySelector('[data-message-actions], [data-message-context]') ? row : null;
  }

  private openMessageMenu(messageId: string, focus = false): void {
    if (this.messageMenuId !== messageId) {
      this.messageMenuId = messageId;
      this.update();
    }
    if (focus) {
      document
        .querySelector<HTMLElement>(
          `[data-message-id="${CSS.escape(messageId)}"] [data-message-context] button`,
        )
        ?.focus({ preventScroll: true });
    }
  }

  private readonly beginAttachmentPress = (event: PointerEvent): void => {
    if (!event.isPrimary) {
      this.cancelAttachmentPress();
      return;
    }
    this.suppressTouchClickUntil = 0;
    this.longPressPointer = undefined;
    this.cancelAttachmentPress();
    if (event.pointerType !== 'touch') return;
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest('[data-voice-player] button, [data-voice-player] input')) return;
    const bubble = target?.closest('.chat-area__message_attachments');
    const row = this.getActionRow(bubble);
    const id = row?.dataset.messageId;
    if (!row || !id) return;
    const timer = window.setTimeout(() => {
      this.attachmentPress = undefined;
      if (!row.isConnected) return;
      this.longPressPointer = event.pointerId;
      this.suppressTouchClickUntil = Date.now() + ATTACHMENT_CLICK_SUPPRESSION_MS;
      this.openMessageMenu(id);
    }, ATTACHMENT_LONG_PRESS_MS);
    this.attachmentPress = {
      id,
      pointer: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      timer,
    };
  };

  private readonly moveAttachmentPress = (event: PointerEvent): void => {
    const press = this.attachmentPress;
    if (
      press?.pointer === event.pointerId &&
      Math.hypot(event.clientX - press.x, event.clientY - press.y) >
        ATTACHMENT_LONG_PRESS_MOVE_LIMIT_PX
    ) {
      this.cancelAttachmentPress();
    }
  };

  private readonly endAttachmentPress = (event: PointerEvent): void => {
    if (this.attachmentPress?.pointer === event.pointerId) this.cancelAttachmentPress();
    if (this.longPressPointer === event.pointerId) {
      this.longPressPointer = undefined;
      this.suppressTouchClickUntil = Date.now() + ATTACHMENT_CLICK_SUPPRESSION_MS;
    }
  };

  private readonly cancelAttachmentPress = (): void => {
    if (this.attachmentPress) window.clearTimeout(this.attachmentPress.timer);
    this.attachmentPress = undefined;
  };

  private readonly ignoreLongPressClick = (event: MouseEvent): void => {
    if (Date.now() > this.suppressTouchClickUntil || event.detail === 0) return;
    this.suppressTouchClickUntil = 0;
    this.longPressPointer = undefined;
    event.preventDefault();
    event.stopImmediatePropagation();
  };

  private readonly handleAttachmentMenuKey = (event: KeyboardEvent): void => {
    if (
      event.defaultPrevented ||
      event.isComposing ||
      (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10'))
    )
      return;
    const target = event.target instanceof Element ? event.target : null;
    const row = this.getActionRow(target);
    const id = row?.dataset.messageId;
    if (!id || !row?.querySelector('.chat-area__message_attachments')) return;
    event.preventDefault();
    this.openMessageMenu(id, true);
  };

  handleInput(event: Event): boolean {
    const input = event.target as HTMLInputElement | HTMLTextAreaElement | null;
    if (!input?.matches('[data-message-edit-input]')) return false;
    this.editState.draft = input.value;
    const saveButton = document.querySelector<HTMLButtonElement>('[data-save-message-edit]');
    if (saveButton)
      saveButton.disabled =
        (!input.value.trim() &&
          this.findMessage(this.editState.messageId ?? '')?.type !== 'attachment') ||
        this.pending;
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
    if (this.messageMenuId) {
      const rowSelector = `[data-message-id="${CSS.escape(this.messageMenuId)}"]`;
      const restoreFocus = document.activeElement?.closest(`${rowSelector} [data-message-context]`);
      this.messageMenuId = null;
      this.update();
      if (restoreFocus)
        document.querySelector<HTMLElement>(rowSelector)?.focus({ preventScroll: true });
      return true;
    }
    if (this.replyTargetId) {
      event.preventDefault();
      this.replyTargetId = null;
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
    if (!this.editState.draft.trim() && this.findMessage(messageId)?.type !== 'attachment') {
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
