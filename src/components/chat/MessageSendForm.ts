import { Button } from '@/components/core/Button.ts';
import { MessageReplyPreview } from './MessageReplyPreview.ts';
import type { MessageReplyView } from './chat.types.ts';
import { escapeHtml } from '@/helpers/EscapeHtml.ts';

interface MessageSendFormOptions {
  draft?: string;
  sending?: boolean;
  replyingTo?: MessageReplyView;
  placeholder?: string;
}

const asset = (name: string): string => `/design-assets/${name}`;

/** Enter отправляет сообщение, Shift+Enter добавляет строку. */
export function handleMessageSendKeydown(event: KeyboardEvent): boolean {
  const input = event.target;
  if (
    event.key !== 'Enter' ||
    event.shiftKey ||
    event.isComposing ||
    !(input instanceof HTMLTextAreaElement) ||
    !input.matches('[data-message-input], [data-channel-comment-input]')
  )
    return false;

  event.preventDefault();
  const send = input.form?.querySelector<HTMLButtonElement>('.chat-area__send');
  if (send && !send.disabled) input.form?.requestSubmit(send);
  return true;
}

/** Та же кнопка отправки используется в форме сообщения и комментария. */
export function MessageSendButton({ disabled = false }: { disabled?: boolean } = {}): string {
  return Button({
    text: `<img src="${asset('1dc80.svg')}" alt="" width="20" height="20">`,
    type: 'submit',
    mode: 'unstyled',
    className: 'chat-area__send',
    ariaLabel: 'Отправить сообщение',
    disabled,
  });
}

/** Формирует HTML-разметку формы отправки сообщения. */
export function MessageSendForm({
  draft = '',
  sending,
  replyingTo,
  placeholder = 'Напишите сообщение…',
}: MessageSendFormOptions): string {
  return `
    <form class="chat-area__composer${replyingTo ? ' chat-area__composer_reply' : ''}" data-message-form>
      ${replyingTo ? MessageReplyPreview({ replyingTo }) : ''}
      ${Button({ text: `<img src="${asset('f4e99.svg')}" alt="" width="19" height="19">`, mode: 'unstyled', className: 'chat-area__attach', ariaLabel: 'Прикрепить файл', title: 'Вложения скоро появятся', disabled: true, attrs: { 'data-message-attach': '' } })}
      <div class="chat-area__input-wrap">
        <textarea name="message" rows="1" spellcheck="false" maxlength="4096" placeholder="${escapeHtml(placeholder)}" aria-label="Сообщение" data-message-input>
${escapeHtml(draft)}</textarea>
        ${Button({ text: `<img src="${asset('5a40e.svg')}" alt="" width="19" height="19">`, mode: 'unstyled', className: 'chat-area__emoji', ariaLabel: 'Добавить эмодзи', title: 'Выбор эмодзи скоро появится', disabled: true, attrs: { 'data-message-emoji': '' } })}
      </div>
      ${MessageSendButton({ disabled: !draft.trim() || Boolean(sending) })}
    </form>
  `;
}
