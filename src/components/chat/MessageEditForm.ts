import { Button } from '@/components/core/Button.ts';
import type { MessagePickerTab } from './chat.types.ts';
import { escapeHtml } from '@/helpers/EscapeHtml.ts';
import { MessagePickerButton, renderMessagePicker } from './MessageSendForm.ts';

interface MessageEditFormOptions {
  allowEmpty?: boolean;
  draft?: string;
  error?: string;
  pending?: boolean;
  pickerOpen?: boolean;
  pickerTab?: MessagePickerTab;
  showStickerTab?: boolean;
}

/** Формирует HTML-разметку формы редактирования сообщения. */
export function MessageEditForm({
  draft = '',
  allowEmpty = false,
  error,
  pending = false,
  pickerOpen = false,
  pickerTab = 'emoji',
  showStickerTab = true,
}: MessageEditFormOptions): string {
  return `
    <form class="chat-area__composer chat-area__composer_edit" data-message-edit-form>
      <div class="chat-area__edit-header">
        <span class="chat-area__edit-label">Редактирование сообщения</span>
        ${Button({ text: 'Отмена', mode: 'unstyled', className: 'chat-area__edit-cancel', disabled: pending, attrs: { type: 'button', 'data-cancel-message-edit': '' } })}
      </div>
      <textarea name="message-edit" rows="1" maxlength="4096" placeholder="Текст сообщения…" aria-label="Редактируемое сообщение" ${pending ? 'disabled' : ''} data-message-edit-input>
${escapeHtml(draft)}</textarea>
      <div class="chat-area__edit-tools">${MessagePickerButton(pickerOpen)}</div>
      ${error ? `<span class="chat-area__edit-error" role="alert">${escapeHtml(error)}</span>` : '<span class="chat-area__edit-hint">Изменения появятся после сохранения.</span>'}
      ${Button({ text: pending ? 'Сохранение…' : error ? 'Повторить' : 'Сохранить', type: 'submit', mode: 'unstyled', className: 'chat-area__edit-save', disabled: (!allowEmpty && !draft.trim()) || pending, attrs: { 'data-save-message-edit': '' } })}
      ${renderMessagePicker(pickerOpen, pickerTab, { showStickerTab })}
    </form>
  `;
}
