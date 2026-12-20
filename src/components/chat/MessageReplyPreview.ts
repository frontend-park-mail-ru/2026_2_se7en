import { Button } from '@/components/core/Button.ts';
import type { MessageReplyView } from './chat.types.ts';
import { escapeHtml } from '@/helpers/EscapeHtml.ts';
import { renderStickerReplyPreview } from './stickers.ts';

interface MessageReplyPreviewOptions {
  replyingTo: MessageReplyView;
}

const replyJumpIcon = `<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><path d="M2.25 12s3.5-6 9.75-6 9.75 6 9.75 6-3.5 6-9.75 6-9.75-6-9.75-6Z" stroke-width="1.8" stroke-linejoin="round"/><circle cx="12" cy="12" r="2.75" stroke-width="1.8"/></svg>`;

/** Формирует превью сообщения, на которое отвечает пользователь. */
export function MessageReplyPreview({ replyingTo }: MessageReplyPreviewOptions): string {
  return `
    <div class="chat-area__replying-to">
      ${replyingTo.thumbnail ? `<img class="chat-area__reply-thumbnail" data-attachment-source="${escapeHtml(replyingTo.thumbnail)}" data-attachment-render-key="reply:${escapeHtml(replyingTo.thumbnail)}" alt="">` : ''}
      <div class="chat-area__replying-to-copy">
        ${replyingTo.stickerId ? renderStickerReplyPreview(replyingTo.stickerId, `В ответ ${replyingTo.authorName}`) : `<strong>В ответ ${escapeHtml(replyingTo.authorName)}</strong><span>${escapeHtml(replyingTo.text)}</span>`}
      </div>
      ${Button({ text: '×', mode: 'unstyled', className: 'chat-area__reply-cancel', ariaLabel: 'Отменить ответ', attrs: { 'data-cancel-message-reply': '' } })}
    </div>
    ${Button({
      text: replyJumpIcon,
      mode: 'unstyled',
      className: 'chat-area__reply-jump',
      ariaLabel: 'Перейти к исходному сообщению',
      attrs: { 'data-message-jump': replyingTo.id },
    })}
  `;
}
