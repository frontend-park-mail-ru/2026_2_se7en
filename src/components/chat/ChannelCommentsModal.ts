import './ChannelCommentsModal.scss';
import { AvatarImage } from '@/components/core/AvatarImage';
import { Button } from '@/components/core/Button.ts';
import type { ChatAreaOptions } from './chat.types.ts';
import { MessageEditForm } from './MessageEditForm.ts';
import type { MessageReplyView } from './chat.types.ts';
import { MessageSendButton } from './MessageSendForm.ts';
import { escapeHtml } from '@/helpers/EscapeHtml.ts';

export interface ChannelCommentView {
  id: string;
  authorId?: string;
  authorName: string;
  initials: string;
  avatarUrl?: string;
  text: string;
  time: string;
  isOwn: boolean;
  isEdited?: boolean;
  isDeleted?: boolean;
  replyTo?: MessageReplyView;
}

export interface ChannelCommentsModalOptions extends Pick<
  ChatAreaOptions,
  | 'messageMenuId'
  | 'editingMessageId'
  | 'messageEdit'
  | 'messageDelete'
  | 'messageActionPending'
  | 'replyingTo'
> {
  channelName: string;
  postText: string;
  postTime: string;
  comments: ChannelCommentView[];
  commentsCount: number;
  commentsEnabled: boolean;
  canComment: boolean;
  loading: boolean;
  hasMore: boolean;
  error?: string;
  draft?: string;
  sending?: boolean;
}

/** Обсуждение публикации канала. */
export function ChannelCommentsModal(options: ChannelCommentsModalOptions): string {
  const comments = options.comments
    .map((comment) => {
      const id = escapeHtml(comment.id);
      const menuOpen = String(options.messageMenuId ?? '') === comment.id;
      const editing = String(options.editingMessageId ?? '') === comment.id;
      const canChange = comment.isOwn && !comment.isDeleted;
      const canCopy = !comment.isDeleted && Boolean(comment.text);
      const canReply = !comment.isDeleted;
      const replyQuote = comment.replyTo
        ? Button({
            text: `<span class="chat-area__reply-quote-author">${escapeHtml(comment.replyTo.authorName)}</span><span class="chat-area__reply-quote-text">${escapeHtml(comment.replyTo.text)}</span>`,
            mode: 'unstyled',
            className: 'chat-area__reply-quote',
            attrs: { 'data-channel-comment-jump': escapeHtml(comment.replyTo.id) },
          })
        : '';
      const message = comment.isDeleted ? 'Комментарий удалён' : comment.text;
      const avatar =
        comment.isDeleted || comment.isOwn
          ? ''
          : Button({
              text: AvatarImage(comment.avatarUrl, comment.initials),
              mode: 'unstyled',
              className: 'chat-area__message-author-avatar',
              ariaLabel: `Открыть профиль ${comment.authorName}`,
              attrs: { 'data-open-user-profile': escapeHtml(comment.authorId ?? '') },
            });
      const content = comment.isDeleted
        ? `<div class="chat-area__deleted-message">
            <span>Сообщение удалено у всех</span>
            <span class="chat-area__deleted-message-time">${escapeHtml(comment.time)}</span>
          </div>`
        : editing
          ? MessageEditForm({
              draft: options.messageEdit?.draft,
              error: options.messageEdit?.error,
              pending: options.messageActionPending,
            })
          : `
            ${!comment.isOwn ? `<span class="chat-area__message-author" data-tooltip="${escapeHtml(comment.authorName)}">${escapeHtml(comment.authorName)}</span>` : ''}
            ${replyQuote}
            <span class="chat-area__message-text">${escapeHtml(message)}</span>
            <span class="chat-area__message-meta">
              ${comment.isEdited ? '<span class="chat-area__message-edited">Ред.</span>' : ''}
              ${escapeHtml(comment.time)}
            </span>
          `;

      return `
        <article class="channel-comments__item chat-area__message-row chat-area__message-row_group${comment.isOwn ? ' channel-comments__item_own chat-area__message-row_outgoing' : ''}" data-channel-comment-id="${id}" data-scroll-row="${id}" data-message-id="${id}" tabindex="-1">
          <div class="channel-comments__actions-anchor" data-message-actions aria-hidden="true"></div>
          ${avatar}
          ${comment.isDeleted ? content : `<div class="chat-area__message${comment.isOwn ? ' chat-area__message_outgoing' : ''}${!comment.isOwn ? ' chat-area__message_group' : ''}${comment.replyTo ? ' chat-area__message_reply' : ''}">${content}</div>`}
          ${
            menuOpen
              ? `
                <div class="chat-area__message-context" role="menu" data-message-context>
                  ${canReply ? Button({ text: 'Ответить', mode: 'unstyled', attrs: { role: 'menuitem', 'data-comment-reply': id } }) : ''}
                  ${canChange ? Button({ text: 'Редактировать', mode: 'unstyled', attrs: { role: 'menuitem', 'data-message-edit': id } }) : ''}
                  ${canChange ? Button({ text: 'Удалить', mode: 'unstyled', className: 'chat-area__message-context-danger', attrs: { role: 'menuitem', 'data-message-delete': id } }) : ''}
                  ${canCopy ? Button({ text: 'Копировать', mode: 'unstyled', attrs: { role: 'menuitem', 'data-message-copy': id } }) : ''}
                </div>
              `
              : ''
          }
        </article>
      `;
    })
    .join('');

  const commentState =
    options.loading && !comments.length
      ? '<p class="channel-comments__state">Загружаем обсуждение…</p>'
      : options.error
        ? `<p class="channel-comments__state channel-comments__state_error" role="alert">${escapeHtml(options.error)}</p>`
        : comments || '<p class="channel-comments__state">Комментариев пока нет.</p>';
  const deleteView = options.messageDelete;
  const deleteConfirm = deleteView?.confirmOpen
    ? `
      <div class="chat-area__modal-backdrop" role="presentation">
        <div class="chat-area__modal chat-area__message-delete-modal" role="dialog" aria-modal="true" aria-labelledby="delete-message-title">
          <h2 id="delete-message-title">Удалить сообщение?</h2>
          <p>${deleteView.error ? escapeHtml(deleteView.error) : 'Удаление нельзя отменить. Выберите, у кого удалить сообщение.'}</p>
          ${
            deleteView.canDeleteForEveryone
              ? `<label class="chat-area__delete-everyone">
                  <input type="checkbox" ${deleteView.deleteForEveryone ? 'checked' : ''} ${options.messageActionPending ? 'disabled' : ''} data-message-delete-everyone>
                  <span>Также удалить у всех</span>
                </label>`
              : ''
          }
          <div class="chat-area__modal-actions">
            ${Button({ text: 'Отмена', mode: 'unstyled', disabled: options.messageActionPending, attrs: { 'data-cancel-message-delete': '' } })}
            ${Button({ text: options.messageActionPending ? 'Удаление…' : deleteView.error ? 'Повторить удаление' : deleteView.deleteForEveryone ? 'Удалить у всех' : 'Удалить у себя', mode: 'unstyled', className: 'chat-area__modal-danger', disabled: options.messageActionPending, attrs: { 'data-confirm-message-delete': '' } })}
          </div>
        </div>
      </div>
    `
    : '';

  return `
    <div class="channel-comments" data-channel-comments-backdrop>
      <section class="channel-comments__dialog" role="dialog" aria-modal="true" aria-labelledby="channel-comments-title" tabindex="-1">
        <header class="channel-comments__header">
          <div>
            <h2 id="channel-comments-title">Обсуждение</h2>
            <span>${options.commentsCount} ${options.commentsCount === 1 ? 'комментарий' : 'комментариев'}</span>
          </div>
          <button type="button" class="channel-comments__close" aria-label="Закрыть обсуждение" data-channel-comments-close>×</button>
        </header>
        <article class="channel-comments__post">
          <div class="channel-comments__post-author">
            <span class="channel-comments__channel-mark" aria-hidden="true">${escapeHtml(options.channelName.slice(0, 1).toLocaleUpperCase('ru-RU'))}</span>
            <span><strong>${escapeHtml(options.channelName)}</strong><time>${escapeHtml(options.postTime)}</time></span>
          </div>
          <p>${escapeHtml(options.postText)}</p>
        </article>
        <div class="channel-comments__list" data-channel-comments-list aria-live="polite" aria-busy="${options.loading}">
          ${options.hasMore ? '<button type="button" class="channel-comments__older" data-channel-comments-older>Показать предыдущие комментарии</button>' : ''}
          ${comments.length ? '<div class="channel-comments__start">Начало обсуждения</div>' : ''}
          ${commentState}
        </div>
        ${
          options.canComment
            ? options.commentsEnabled
              ? `
              <form class="chat-area__composer chat-area__composer_edit${options.replyingTo ? ' chat-area__composer_reply' : ''} channel-comments__composer" data-channel-comment-form>
                ${
                  options.replyingTo
                    ? `
                  <div class="chat-area__replying-to">
                    <div class="chat-area__replying-to-copy">
                      <strong>В ответ ${escapeHtml(options.replyingTo.authorName)}</strong>
                      <span>${escapeHtml(options.replyingTo.text)}</span>
                    </div>
                    ${Button({ text: '×', mode: 'unstyled', className: 'chat-area__reply-cancel', ariaLabel: 'Отменить ответ', attrs: { 'data-cancel-comment-reply': '' } })}
                  </div>
                `
                    : ''
                }
                <textarea name="channel-comment" maxlength="4000" rows="1" placeholder="Написать комментарий…" aria-label="Комментарий" data-channel-comment-input>${escapeHtml(options.draft ?? '')}</textarea>
                ${MessageSendButton({ disabled: options.sending || !options.draft?.trim() })}
              </form>
            `
              : '<p class="channel-comments__closed">Комментарии к этой публикации закрыты</p>'
            : '<p class="channel-comments__closed">Подпишитесь на канал, чтобы комментировать</p>'
        }
      </section>
      ${deleteConfirm}
    </div>
  `;
}
