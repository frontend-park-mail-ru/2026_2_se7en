import './ChatArea.scss';
import { AvatarImage } from '@/components/core/AvatarImage';
import { Button } from '@/components/core/Button.ts';
import type { ChatAreaOptions } from './chat.types.ts';
import { MessageEditForm } from './MessageEditForm.ts';
import { MessageSendForm } from './MessageSendForm.ts';
import { PanelSearch } from '@/components/core/PanelSearch.ts';
import { designAsset } from '@/helpers/PublicArt.ts';
import { escapeHtml } from '@/helpers/EscapeHtml.ts';
import { formatSubscriberCount } from '@/helpers/chat.ts';
import { formatViewsCount } from '@/helpers/chat.ts';
import {
  ChatMutedIcon,
  EditGroupIcon,
  EyeOpenIcon,
  MessageReadIcon,
  MessageSentIcon,
  SearchIcon,
} from '@/components/core/Icons.ts';
import type { DisplayChat, Message } from '@/api/chats/chats.types.ts';
import {
  MessageAttachments,
  attachmentMessageWidth,
} from '@/components/chat/attachments/MessageAttachments.ts';
import { renderStickerImage, renderStickerReplyPreview } from './stickers.ts';

const READ_SCROLL_IDLE_MS = 200;

/** Формирует подпись с количеством комментариев к публикации. */
function commentsCountLabel(count: number): string {
  const mod100 = count % 100;
  const mod10 = count % 10;
  const suffix =
    mod100 >= 11 && mod100 <= 14
      ? 'комментариев'
      : mod10 === 1
        ? 'комментарий'
        : mod10 >= 2 && mod10 <= 4
          ? 'комментария'
          : 'комментариев';
  return `${count} ${suffix}`;
}

/** Проверяет, состоит ли сообщение только из одного-трёх эмодзи. */
function isLargeEmojiMessage(text: string): boolean {
  return /^(?:\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic}|\p{Emoji_Modifier})*){1,3}$/u.test(
    text,
  );
}

/** Отображает выбранный диалог, сообщения и форму отправки. */
export class ChatArea {
  private readonly renderedRows = new WeakMap<Element, string>();
  private pendingRows = new Map<string, string>();

  rememberRows(container: HTMLElement): void {
    if (!this.pendingRows.size) return;
    for (const row of container.querySelectorAll<HTMLElement>(
      '.chat-area__messages > [data-message-id]',
    )) {
      const markup = this.pendingRows.get(row.dataset.messageId!);
      if (markup !== undefined) this.renderedRows.set(row, markup);
    }
    this.pendingRows.clear();
  }

  private positionedUnreadId?: string;
  private historyFrame = 0;
  private historyReadTimer?: number;
  private viewObserver?: IntersectionObserver;
  private readonly trackedViewIds = new Set<string>();

  bindHistory(
    container: HTMLElement,
    markRead: (id: string) => void,
    loadLatest: () => Promise<boolean>,
    markViews?: (ids: string[]) => Promise<boolean>,
  ): void {
    this.disconnectHistory();
    const history = container.querySelector<HTMLElement>('[data-message-history]');
    const latest = container.querySelector<HTMLButtonElement>('[data-jump-to-latest]');
    const unreadId = history?.dataset.firstUnreadId;
    if (!unreadId) this.positionedUnreadId = undefined;
    if (!history || !latest) return;
    const separator = history.querySelector<HTMLElement>('[data-unread-separator]');
    const viewRows = history.querySelectorAll<HTMLElement>('[data-track-view]');
    if (markViews && viewRows.length && 'IntersectionObserver' in window) {
      const pendingViewIds = new Set<string>();
      const targetsByViewId = new Map<string, Element>();
      this.viewObserver = new IntersectionObserver(
        (entries) => {
          const visibleIds: string[] = [];
          for (const entry of entries) {
            if (!entry.isIntersecting || entry.intersectionRatio < 0.25) continue;
            const target = entry.target;
            const id = target instanceof HTMLElement ? target.dataset.messageId : undefined;
            if (!id || this.trackedViewIds.has(id) || pendingViewIds.has(id)) continue;
            pendingViewIds.add(id);
            targetsByViewId.set(id, target);
            visibleIds.push(id);
          }
          if (!visibleIds.length) return;

          const complete = (recorded: boolean) => {
            for (const id of visibleIds) {
              pendingViewIds.delete(id);
              const target = targetsByViewId.get(id);
              targetsByViewId.delete(id);
              if (recorded) {
                this.trackedViewIds.add(id);
                if (target) this.viewObserver?.unobserve(target);
              } else if (target?.isConnected) {
                window.setTimeout(() => {
                  if (target.isConnected) this.viewObserver?.observe(target);
                }, 1500);
              }
            }
          };
          void markViews(visibleIds)
            .then(complete)
            .catch(() => complete(false));
        },
        { root: history, threshold: 0.25 },
      );
      viewRows.forEach((row) => this.viewObserver?.observe(row));
    }
    if (unreadId && separator && this.positionedUnreadId !== unreadId) {
      history.scrollTop +=
        separator.getBoundingClientRect().top - history.getBoundingClientRect().top - 16;
      this.positionedUnreadId = unreadId;
    }

    const markVisible = () => {
      this.historyReadTimer = undefined;
      if (document.hidden || !history.isConnected) return;
      const rows = history.querySelectorAll<HTMLElement>('[data-unread-message]');
      if (!rows.length) return;
      const bounds = history.getBoundingClientRect();
      if (!bounds.height) return;
      let first = 0;
      let end = rows.length;
      while (first < end) {
        const middle = Math.floor((first + end) / 2);
        if (rows[middle].getBoundingClientRect().top < bounds.bottom) first = middle + 1;
        else end = middle;
      }
      const last = rows[first - 1];
      if (last?.dataset.messageId && last.getBoundingClientRect().bottom > bounds.top)
        markRead(last.dataset.messageId);
    };

    const onScroll = () => {
      window.clearTimeout(this.historyReadTimer);
      this.historyReadTimer = window.setTimeout(markVisible, READ_SCROLL_IDLE_MS);

      if (this.historyFrame) return;
      this.historyFrame = requestAnimationFrame(() => {
        this.historyFrame = 0;
        if (!history.isConnected || !history.clientHeight) return;
        latest.hidden =
          history.dataset.hasNewer !== 'true' &&
          history.scrollHeight - history.scrollTop - history.clientHeight < 32;
      });
    };

    history.onscroll = onScroll;
    latest.onclick = async () => {
      const hasNewerMessages = history.dataset.hasNewer === 'true';
      if (!hasNewerMessages || (await loadLatest())) {
        this.scrollToLatest(container, history.dataset.scrollKey);
      }
    };
    onScroll();
  }

  updateTypingStatus(container: HTMLElement | null, label: string): void {
    const status = container?.querySelector<HTMLElement>('[data-chat-presence]');
    if (!status) return;
    status.toggleAttribute('data-chat-typing', Boolean(label));
    status.textContent = label || status.dataset.chatPresence || '';
  }

  updateViewCounts(container: HTMLElement | null, counts: ReadonlyMap<string, number>): void {
    if (!container) return;

    for (const [messageId, count] of counts) {
      const row = container.querySelector<HTMLElement>(
        `[data-message-id="${CSS.escape(messageId)}"]`,
      );
      const label = row?.querySelector<HTMLElement>('.chat-area__message-views-count');
      if (label) label.textContent = formatViewsCount(count);
    }
  }

  scrollToLatest(container: HTMLElement, chatId: string | undefined): void {
    const history = container.querySelector<HTMLElement>('[data-message-history]');
    if (history && history.dataset.scrollKey === chatId) {
      history.scrollTop = history.scrollHeight;
    }
  }

  disconnectHistory(): void {
    if (this.historyFrame) cancelAnimationFrame(this.historyFrame);
    this.historyFrame = 0;
    window.clearTimeout(this.historyReadTimer);
    this.historyReadTimer = undefined;
    this.viewObserver?.disconnect();
    this.viewObserver = undefined;
  }

  private renderMessage(
    message: Message,
    pattern?: RegExp,
    current = false,
    menuOpen = false,
    isGroup = false,
  ): string {
    const canEdit = message.canEdit ?? message.isOutgoing;
    const canDelete = message.canDelete ?? message.isOutgoing;
    const canCopy = message.canCopy ?? true;
    const hasGroupAuthor = isGroup && !message.isOutgoing;
    const author = message.author;
    const authorId = hasGroupAuthor ? author?.id : undefined;
    const canReply = !message.isDeleted && !message.isChannel;
    const hasMessageActions = canEdit || canDelete || canCopy || canReply;
    const attachments = message.attachments ?? [];
    if (message.isDeleted) {
      return `
        <div class="chat-area__message-row${message.isOutgoing ? ' chat-area__message-row_outgoing' : ''}" ${current ? 'aria-current="true"' : ''} tabindex="-1" data-scroll-row="${escapeHtml(String(message.id))}" data-message-id="${escapeHtml(String(message.id))}">
          <div class="chat-area__deleted-message">
            <span>${escapeHtml(message.deletedScope === 'me' ? 'Сообщение удалено у меня' : 'Сообщение удалено у всех')}</span>
            <span class="chat-area__deleted-message-time">${escapeHtml(message.time)}</span>
          </div>
        </div>
      `;
    }

    const emojiOnly =
      !attachments.length && !message.stickerId && !pattern && isLargeEmojiMessage(message.text);
    const compactChannelMessage = Boolean(message.isChannel && (emojiOnly || message.stickerId));
    const messageHtml = message.stickerId
      ? `<span class="chat-area__sticker-message">${renderStickerImage(message.stickerId)}</span>`
      : pattern
        ? message.text
            .split(pattern)
            .map((part, index) => {
              const escapedPart = escapeHtml(part);
              return index % 2 ? `<mark>${escapedPart}</mark>` : escapedPart;
            })
            .join('')
        : escapeHtml(message.text);
    const messageMetaHtml = [
      `<span class="chat-area__message-meta${compactChannelMessage ? ' chat-area__channel-compact-meta' : ''}">`,
      message.viewsLabel
        ? '<span class="chat-area__message-views"><span class="chat-area__message-views-icon">' +
          EyeOpenIcon.replace('is-hidden', '') +
          '</span><span class="chat-area__message-views-count">' +
          escapeHtml(message.viewsLabel) +
          '</span></span>'
        : '',
      message.isEdited ? '<span class="chat-area__message-edited">Ред.</span>' : '',
      escapeHtml(message.time),
      message.isOutgoing && !message.isChannel
        ? message.isRead
          ? MessageReadIcon
          : MessageSentIcon
        : '',
      '</span>',
    ].join('');
    const replyHtml = message.replyTo
      ? Button({
          text: message.replyTo.stickerId
            ? renderStickerReplyPreview(message.replyTo.stickerId, message.replyTo.authorName)
            : `${message.replyTo.thumbnail ? `<img class="chat-area__reply-thumbnail" data-attachment-source="${escapeHtml(message.replyTo.thumbnail)}" data-attachment-render-key="reply:${escapeHtml(message.replyTo.thumbnail)}" alt="">` : ''}<span class="chat-area__reply-quote-copy"><span class="chat-area__reply-quote-author">${escapeHtml(message.replyTo.authorName)}</span><span class="chat-area__reply-quote-text">${escapeHtml(message.replyTo.text)}</span></span>`,
          mode: 'unstyled',
          className: 'chat-area__reply-quote',
          attrs: { 'data-message-jump': escapeHtml(message.replyTo.id) },
        })
      : '';
    const commentCount = message.commentsCount ?? 0;
    const channelCommentsHtml =
      message.isChannel && (message.commentsEnabled || commentCount > 0)
        ? Button({
            text:
              '<svg class="chat-area__channel-comments-icon" viewBox="0 0 20 20" aria-hidden="true"><path d="M4 4.75h12a1.75 1.75 0 0 1 1.75 1.75v6A1.75 1.75 0 0 1 16 14.25H9l-4.5 2v-2H4a1.75 1.75 0 0 1-1.75-1.75v-6A1.75 1.75 0 0 1 4 4.75Z"/><path d="M6 8h8M6 10.75h5"/></svg>' +
              (compactChannelMessage
                ? ''
                : '<span>Комментарии</span>' +
                  (commentCount ? '<strong>' + commentCount + '</strong>' : '')) +
              '<span class="chat-area__channel-comments-chevron" aria-hidden="true">›</span>',
            mode: 'unstyled',
            className:
              'chat-area__channel-comments' +
              (compactChannelMessage ? ' chat-area__channel-comments_compact' : ''),
            ariaLabel:
              'Открыть комментарии к публикации' +
              (commentCount ? ', ' + commentsCountLabel(commentCount) : ''),
            attrs: { 'data-channel-comment-open': String(message.id) },
          })
        : '';
    return `
      <div class="chat-area__message-row${message.isOutgoing ? ' chat-area__message-row_outgoing' : ''}${hasGroupAuthor ? ' chat-area__message-row_group' : ''}${message.isChannel ? ' chat-area__message-row_channel' : ''}${menuOpen ? ' chat-area__message-row_context-open' : ''}" ${current ? 'aria-current="true"' : ''} tabindex="${attachments.length && hasMessageActions ? 0 : -1}" data-scroll-row="${escapeHtml(String(message.id))}" data-message-id="${escapeHtml(String(message.id))}" ${!message.isChannel && !message.isOutgoing && !message.isRead ? 'data-unread-message' : ''} ${message.trackView ? 'data-track-view' : ''}>
        ${
          hasMessageActions && !menuOpen
            ? `
          <div class="chat-area__message-actions" data-message-actions>
            ${canReply ? Button({ text: 'Ответить', mode: 'unstyled', attrs: { 'data-message-reply': escapeHtml(String(message.id)) } }) : ''}
            ${canEdit ? Button({ text: 'Редактировать', mode: 'unstyled', attrs: { 'data-message-edit': escapeHtml(String(message.id)) } }) : ''}
            ${canDelete ? Button({ text: 'Удалить', mode: 'unstyled', className: 'chat-area__message-action-danger', attrs: { 'data-message-delete': escapeHtml(String(message.id)) } }) : ''}
            ${canCopy ? Button({ text: 'Копировать', mode: 'unstyled', attrs: { 'data-message-copy': escapeHtml(String(message.id)) } }) : ''}
          </div>
        `
            : ''
        }
        ${
          hasGroupAuthor
            ? authorId
              ? Button({
                  text: AvatarImage(author?.avatarUrl, author?.initials ?? '?'),
                  mode: 'unstyled',
                  className: 'chat-area__message-author-avatar',
                  ariaLabel: `Открыть профиль ${author?.name ?? ''}`,
                  attrs: { 'data-open-user-profile': authorId },
                })
              : `<span class="chat-area__message-author-avatar" aria-hidden="true">${AvatarImage(author?.avatarUrl, author?.initials ?? '?')}</span>`
            : ''
        }
        ${message.isChannel ? `<div class="chat-area__channel-thread${channelCommentsHtml ? ' chat-area__channel-thread_has-comments' : ''}${compactChannelMessage ? ' chat-area__channel-thread_compact' : ''}${compactChannelMessage && channelCommentsHtml ? ' chat-area__channel-thread_compact-comments' : ''}">` : ''}
        <div class="chat-area__message${attachments.length ? ' chat-area__message_attachments' : ''}${message.isOutgoing ? ' chat-area__message_outgoing' : ''}${hasGroupAuthor || author?.name ? ' chat-area__message_group' : ''}${message.replyTo ? ' chat-area__message_reply' : ''}${emojiOnly ? ' chat-area__message_emoji-only' : ''}${message.stickerId ? ' chat-area__message_sticker-only' : ''}${compactChannelMessage && channelCommentsHtml ? ' chat-area__message_channel-compact' : ''}"${attachments.length ? ` style="--attachment-width:${attachmentMessageWidth(attachments)}px"` : ''}>
          ${
            author?.name
              ? authorId
                ? Button({
                    text: escapeHtml(author.name),
                    mode: 'unstyled',
                    className: 'chat-area__message-author',
                    attrs: {
                      'data-open-user-profile': authorId,
                      'data-tooltip': author.name,
                    },
                  })
                : `<span class="chat-area__message-author" data-tooltip="${escapeHtml(author.name)}">${escapeHtml(author.name)}</span>`
              : hasGroupAuthor
                ? '<span class="chat-area__message-author" aria-hidden="true">&nbsp;</span>'
                : ''
          }
          ${replyHtml}
          ${attachments.length ? MessageAttachments(attachments) : ''}
          ${messageHtml ? `<span class="chat-area__message-text">${messageHtml}</span>` : ''}
          ${compactChannelMessage && channelCommentsHtml ? '' : messageMetaHtml}
        </div>
        ${compactChannelMessage && channelCommentsHtml ? `<div class="chat-area__channel-compact-footer">${messageMetaHtml}${channelCommentsHtml}</div>` : channelCommentsHtml}
        ${message.isChannel ? '</div>' : ''}
        ${
          menuOpen
            ? `
          <div class="chat-area__message-context" role="menu" data-message-context>
            ${canReply ? Button({ text: 'Ответить', mode: 'unstyled', attrs: { role: 'menuitem', 'data-message-reply': escapeHtml(String(message.id)) } }) : ''}
            ${canEdit ? Button({ text: 'Редактировать', mode: 'unstyled', attrs: { role: 'menuitem', 'data-message-edit': escapeHtml(String(message.id)) } }) : ''}
            ${canDelete ? Button({ text: 'Удалить', mode: 'unstyled', className: 'chat-area__message-context-danger', attrs: { role: 'menuitem', 'data-message-delete': escapeHtml(String(message.id)) } }) : ''}
            ${canCopy ? Button({ text: 'Копировать', mode: 'unstyled', attrs: { role: 'menuitem', 'data-message-copy': escapeHtml(String(message.id)) } }) : ''}
          </div>
        `
            : ''
        }
      </div>
    `;
  }

  private renderMessageDeleteConfirm(
    deleteForEveryone = false,
    canDeleteForEveryone = false,
    error = '',
    pending = false,
  ): string {
    const deleteForEveryoneOption = canDeleteForEveryone
      ? `<label class="chat-area__delete-everyone">
            <input type="checkbox" ${deleteForEveryone ? 'checked' : ''} ${pending ? 'disabled' : ''} data-message-delete-everyone>
            <span>Также удалить у всех</span>
          </label>`
      : '';
    return `
      <div class="chat-area__modal-backdrop" role="presentation">
        <div class="chat-area__modal chat-area__message-delete-modal" role="dialog" aria-modal="true" aria-labelledby="delete-message-title">
          <h2 id="delete-message-title">Удалить сообщение?</h2>
          <p>${error ? escapeHtml(error) : 'Удаление нельзя отменить. Выберите, у кого удалить сообщение.'}</p>
          ${deleteForEveryoneOption}
          <div class="chat-area__modal-actions">
            ${Button({ text: 'Отмена', mode: 'unstyled', disabled: pending, attrs: { 'data-cancel-message-delete': '' } })}
            ${Button({ text: pending ? 'Удаление…' : error ? 'Повторить удаление' : deleteForEveryone ? 'Удалить у всех' : 'Удалить у себя', mode: 'unstyled', className: 'chat-area__modal-danger', disabled: pending, attrs: { 'data-confirm-message-delete': '' } })}
          </div>
        </div>
      </div>
    `;
  }

  renderDeleteConfirm(name: string, kind: 'dialog' | 'group' | 'channel', error = ''): string {
    const title =
      kind === 'channel'
        ? `Удалить канал "${escapeHtml(name)}"?`
        : kind === 'group'
          ? `Удалить группу "${escapeHtml(name)}"?`
          : 'Удалить диалог?';
    const description =
      kind === 'channel'
        ? 'Канал и все публикации будут удалены для всех подписчиков. Это действие нельзя отменить.'
        : kind === 'group'
          ? 'Группа и вся переписка будут удалены для всех участников. Это действие нельзя отменить.'
          : 'Переписка будет удалена у всех. Это действие нельзя отменить.';
    return `
      <div class="chat-area__modal-backdrop" role="presentation">
        <div class="chat-area__modal" role="dialog" aria-modal="true" aria-labelledby="delete-dialog-title">
          <h2 id="delete-dialog-title">${title}</h2>
          <p>${description}</p>
          ${error ? `<p class="chat-area__modal-error" role="alert">${escapeHtml(error)}</p>` : ''}
          <div class="chat-area__modal-actions">
            ${Button({ text: 'Отмена', mode: 'unstyled', attrs: { 'data-cancel-delete': '' } })}
            ${Button({ text: 'Удалить', mode: 'unstyled', className: 'chat-area__modal-danger', attrs: { 'data-confirm-delete': '' } })}
          </div>
        </div>
      </div>
    `;
  }

  private renderSearch(query: string, index: number, count: number): string {
    return `<div class="chat-area__search" role="search">
      ${PanelSearch({ label: 'Поиск по сообщениям', placeholder: 'Поиск по сообщениям', value: query, name: 'message-search', maxLength: 200 })}
      ${
        query.trim() && count
          ? `
        <span role="status">${index + 1}/${count}</span>
        ${Button({ text: '↑', mode: 'unstyled', ariaLabel: 'Предыдущее сообщение', disabled: count < 2, attrs: { 'data-search-step': '-1' } })}
        ${Button({ text: '↓', mode: 'unstyled', ariaLabel: 'Следующее сообщение', disabled: count < 2, attrs: { 'data-search-step': '1' } })}
      `
          : ''
      }
      ${Button({ text: '×', mode: 'unstyled', ariaLabel: 'Закрыть поиск', attrs: { 'data-close-search': '' } })}
    </div>`;
  }

  private renderHeader(chat: DisplayChat, options: ChatAreaOptions): string {
    const isGroup = chat.type === 'group';
    const isChannel = chat.type === 'channel';
    const infoAction = isChannel
      ? { 'data-channel-info': '' }
      : isGroup
        ? { 'data-open-group-info': '' }
        : { 'data-open-user-profile': options.peerUserId ?? '' };
    const infoUnavailable = !isChannel && !isGroup && !options.peerUserId;
    const channelRole = options.channelRole ?? 'guest';
    const hasChannelMenu = isChannel && channelRole !== 'guest';
    const identityLabel = isChannel
      ? `${formatSubscriberCount(chat.members_count ?? 0)}`
      : isGroup
        ? `${chat.members_count ?? 0} участников`
        : chat.isOnline
          ? 'в сети'
          : 'не в сети';
    const presenceAttrs = isChannel
      ? 'class="chat-area__channel-members"'
      : `role="status" data-chat-presence="${escapeHtml(identityLabel)}"${!isGroup && !chat.isOnline ? ' data-chat-offline' : ''}${options.typingLabel ? ' data-chat-typing' : ''}`;
    const infoLabel = isChannel
      ? 'Открыть информацию о канале'
      : isGroup
        ? 'Открыть информацию о группе'
        : 'Открыть профиль собеседника';
    return `
          ${Button({ text: '<span class="chat-area__back-icon" aria-hidden="true"></span>', mode: 'unstyled', className: 'chat-area__back', ariaLabel: 'Назад к чатам', title: 'Закрыть чат', attrs: { 'data-chat-back': '' } })}
          ${Button({
            text: `
            <span class="chat-area__avatar">
              ${AvatarImage(chat.icon_url, chat.initials, 'chat-area__avatar-image')}
              ${chat.isOnline ? '<span class="chat-area__online"></span>' : ''}
            </span>
            <span class="chat-area__identity-text">
              <span class="chat-area__identity-title">
                <strong data-tooltip="${escapeHtml(chat.name)}">${escapeHtml(chat.name)}</strong>
                ${chat.isMuted ? ChatMutedIcon : ''}
              </span>
              <small ${presenceAttrs}>${escapeHtml((!isChannel && options.typingLabel) || identityLabel)}</small>
            </span>
`,
            mode: 'unstyled',
            className: 'chat-area__identity',
            ariaLabel: chat.isMuted ? `${infoLabel}. Уведомления выключены` : infoLabel,
            disabled: infoUnavailable,
            attrs: infoAction,
          })}
          <div class="chat-area__actions">
            ${Button({
              text: SearchIcon,
              mode: 'unstyled',
              className: 'chat-area__icon-button',
              ariaLabel: 'Поиск по чату',
              title: 'Поиск по чату',
              attrs: { 'data-chat-search': '' },
            })}
            ${
              hasChannelMenu || !isChannel
                ? Button({
                    text: '<span class="chat-area__menu-icon" aria-hidden="true"></span>',
                    mode: 'unstyled',
                    className: `chat-area__icon-button${options.menuOpen ? ' chat-area__icon-button_active' : ''}`,
                    ariaLabel: isChannel ? 'Меню канала' : isGroup ? 'Меню группы' : 'Меню диалога',
                    attrs: {
                      'aria-haspopup': 'menu',
                      'aria-expanded': String(Boolean(options.menuOpen)),
                      'data-dialog-menu-toggle': '',
                    },
                  })
                : ''
            }
          </div>
          ${
            options.menuOpen
              ? `
            <div class="chat-area__menu" role="menu">
              ${Button({
                text: isChannel
                  ? 'Информация о канале'
                  : isGroup
                    ? 'Информация о группе'
                    : 'Профиль собеседника',
                mode: 'unstyled',
                disabled: infoUnavailable,
                attrs: { role: 'menuitem', ...infoAction },
              })}
              ${
                chat.id && chat.isMuted !== undefined
                  ? Button({
                      text: chat.isMuted ? 'Включить уведомления' : 'Выключить уведомления',
                      mode: 'unstyled',
                      attrs: { role: 'menuitem', 'data-chat-mute-toggle': '' },
                    })
                  : ''
              }
              ${
                !isChannel && isGroup && options.canEditGroup
                  ? `
                ${Button({ text: `${EditGroupIcon} Изменить группу`, mode: 'unstyled', attrs: { role: 'menuitem', 'data-open-group-edit': '' } })}
              `
                  : ''
              }
              ${
                isChannel && channelRole === 'creator'
                  ? Button({
                      text: `<img src="${designAsset('59372.svg')}" alt="" width="18" height="19"> Удалить канал`,
                      mode: 'unstyled',
                      className: 'chat-area__menu-danger',
                      attrs: { role: 'menuitem', 'data-dialog-delete': '' },
                    })
                  : ''
              }
              ${
                isChannel && channelRole === 'subscriber'
                  ? Button({
                      text: 'Покинуть канал',
                      mode: 'unstyled',
                      className: 'chat-area__menu-danger',
                      attrs: { role: 'menuitem', 'data-channel-leave': '' },
                    })
                  : ''
              }
              ${
                !isChannel && (!isGroup || options.canDeleteGroup)
                  ? Button({
                      text: `<img src="${designAsset('59372.svg')}" alt="" width="18" height="19"> ${isGroup ? 'Удалить группу' : 'Удалить диалог'}`,
                      mode: 'unstyled',
                      className: 'chat-area__menu-danger',
                      attrs: { role: 'menuitem', 'data-dialog-delete': '' },
                    })
                  : ''
              }
              ${isGroup ? Button({ text: 'Выйти из группы', mode: 'unstyled', className: 'chat-area__menu-danger', attrs: { role: 'menuitem', 'data-group-leave': '' } }) : ''}
            </div>
          `
              : ''
          }
    `;
  }

  private renderConversation(
    chat: DisplayChat,
    options: ChatAreaOptions,
    existing?: ReadonlyMap<string, Element>,
  ): string {
    const isGroup = chat.type === 'group';
    const deleteKind = chat.type === 'channel' ? 'channel' : isGroup ? 'group' : 'dialog';
    const query = options.searchQuery?.trim();
    const pattern = query
      ? new RegExp(`(${query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'iu')
      : undefined;
    const messages = options.messages ?? [];
    const pagination = options.messagePagination;
    const currentIndex = Math.max(
      0,
      messages.findIndex((message) => message.id === options.searchMessageId),
    );
    const hasMessages = messages.length > 0;
    const draft = options.draft ?? '';
    const editing = options.editingMessageId !== undefined;

    return `
      <section class="chat-area chat-area_open" aria-label="Переписка">
        <header class="chat-area__header">
          ${options.searchQuery !== undefined ? this.renderSearch(options.searchQuery, currentIndex, messages.length) : this.renderHeader(chat, options)}
        </header>

        <div class="chat-area__history-wrap"${options.openingSearchMessage ? ' data-opening-search-message' : ''}>
          ${options.openingSearchMessage ? '<p class="chat-area__empty-conversation" role="status">Загружаем сообщение…</p>' : ''}
          <div class="chat-area__history" aria-busy="${Boolean(options.messagesLoading || pagination?.pending)}" data-message-history data-scroll-key="${escapeHtml(chat.id ?? '')}" data-first-unread-id="${escapeHtml(options.firstUnreadId ?? '')}" data-has-newer="${Boolean(pagination?.previous)}" data-has-older="${Boolean(pagination?.next)}" data-page-error="${pagination?.error ?? ''}" tabindex="0" role="region" aria-label="История сообщений">
          ${
            options.messagesLoading && !hasMessages
              ? ''
              : options.messagesError
                ? `<div class="chat-area__history-status" role="alert"><p>${escapeHtml(options.messagesError)}</p>${Button({ text: 'Повторить', mode: 'unstyled', attrs: { [query ? 'data-message-search-retry' : 'data-messages-retry']: '' } })}</div>`
                : hasMessages
                  ? `
            ${pagination?.error === 'next' ? Button({ text: 'Повторить загрузку', mode: 'unstyled', className: 'chat-area__load-more', attrs: { 'data-history-retry': 'next' } }) : ''}
            ${options.moreSearchResults ? Button({ text: 'Загрузить ещё совпадения', mode: 'unstyled', className: 'chat-area__load-more', attrs: { 'data-message-search-more': '' } }) : ''}
            ${options.dateLabel && !messages.some((message) => message.dateLabel) ? `<span class="chat-area__date">${escapeHtml(options.dateLabel)}</span>` : ''}
            <div class="chat-area__messages">
              ${messages
                .map((message, index) => {
                  const previousDate = index > 0 ? messages[index - 1].dateLabel : undefined;
                  const dateChanged =
                    Boolean(message.dateLabel) &&
                    (index === 0 || message.dateLabel !== previousDate);
                  const id = String(message.id);
                  const markup = this.renderMessage(
                    message,
                    pattern,
                    Boolean(query) && index === currentIndex,
                    String(options.messageMenuId) === id,
                    isGroup,
                  );
                  const live = existing?.get(id);
                  const retained = live && this.renderedRows.get(live) === markup;
                  if (!retained) this.pendingRows.set(id, markup);
                  return `
                    ${dateChanged ? `<span class="chat-area__date">${escapeHtml(message.dateLabel ?? '')}</span>` : ''}
                    ${chat.type !== 'channel' && !query && message.id === options.firstUnreadId ? '<div class="chat-area__unread" data-unread-separator>Непрочитанные сообщения</div>' : ''}
                    ${retained ? `<template data-retain-message="${escapeHtml(id)}"></template>` : markup}
                  `;
                })
                .join('')}
            </div>
            ${pagination?.error === 'previous' ? Button({ text: 'Повторить загрузку', mode: 'unstyled', className: 'chat-area__load-more', attrs: { 'data-history-retry': 'previous' } }) : ''}
          `
                  : `
            <p class="chat-area__empty-conversation">
              ${query ? `По запросу «${escapeHtml(query)}» ничего не найдено` : chat.type === 'channel' ? (options.channelRole === 'guest' && !chat.isPublic ? 'Публикации доступны после подписки' : 'Публикаций пока нет') : isGroup ? 'Напишите первое сообщение в группе' : 'Напишите первое сообщение в диалоге'}
            </p>
          `
          }
          </div>
          ${
            !query && hasMessages && !options.messagesLoading && !options.messagesError
              ? Button({
                  text: '↓',
                  mode: 'unstyled',
                  className: 'chat-area__jump-latest',
                  ariaLabel: 'К последним сообщениям',
                  attrs: { 'data-jump-to-latest': '', hidden: '' },
                })
              : ''
          }
        </div>

        ${
          editing
            ? MessageEditForm({
                draft: options.messageEdit?.draft,
                allowEmpty: options.messageEdit?.allowEmpty,
                error: options.messageEdit?.error,
                pending: options.messageActionPending,
                pickerOpen: options.messageEditPickerOpen,
                pickerTab: options.messagePickerTab,
              })
            : chat.type === 'channel'
              ? this.renderChannelFooter(chat, options)
              : MessageSendForm({
                  draft,
                  sending: options.sending,
                  voice: options.voice,
                  replyingTo: options.replyingTo,
                  pickerOpen: options.messagePickerOpen,
                  pickerTab: options.messagePickerTab,
                })
        }
        ${options.sendError ? `<p class="chat-area__send-error" role="alert">${escapeHtml(options.sendError)}</p>` : ''}
        ${options.deleteConfirmOpen ? this.renderDeleteConfirm(chat.name ?? '', deleteKind, options.deleteError) : ''}
        ${options.messageDelete?.confirmOpen ? this.renderMessageDeleteConfirm(options.messageDelete.deleteForEveryone, options.messageDelete.canDeleteForEveryone, options.messageDelete.error, options.messageActionPending) : ''}
      </section>
    `;
  }

  /** Футер канала: поле публикации у создателя, подписка у гостя. */
  private renderChannelFooter(chat: DisplayChat, options: ChatAreaOptions): string {
    const role = options.channelRole ?? 'guest';

    if (role === 'guest' && chat.isPublic) {
      return `
        <div class="chat-area__channel-bar">
          <p class="chat-area__channel-hint">Подпишитесь, чтобы не пропустить новые публикации</p>
          ${Button({ text: 'Подписаться', mode: 'unstyled', className: 'chat-area__channel-action', attrs: { 'data-channel-subscribe': '' } })}
        </div>
      `;
    }

    if (role !== 'creator') {
      return '';
    }

    return MessageSendForm({
      draft: options.draft ?? '',
      sending: options.sending,
      voice: options.voice,
      placeholder: 'Опубликуйте запись…',
      pickerOpen: options.messagePickerOpen,
      pickerTab: options.messagePickerTab,
    });
  }

  /** Возвращает переписку либо состояние загрузки, ошибки или пустого списка. */
  render(
    activeChat: DisplayChat | null,
    chats: DisplayChat[],
    isLoading: boolean,
    hasNetworkError: boolean,
    options: ChatAreaOptions = {},
    existing?: ReadonlyMap<string, Element>,
  ): string {
    this.pendingRows.clear();
    if (!activeChat && ((isLoading && chats.length === 0) || options.messagesLoading)) {
      return '<section class="chat-area chat-area_placeholder chat-area_loading" aria-busy="true"></section>';
    }

    if (hasNetworkError) {
      return `
        <section class="chat-area chat-area_placeholder">
          <div>
            <h2>Нет подключения к интернету</h2>
            <p>Проверьте подключение и попробуйте ещё раз.</p>
            ${Button({ text: 'Попробовать ещё раз', mode: 'unstyled', attrs: { 'data-retry-connection': '' } })}
          </div>
        </section>
      `;
    }

    if (activeChat) {
      return this.renderConversation(activeChat, options, existing);
    }

    if (options.messagesError) {
      return `<section class="chat-area chat-area_placeholder" role="alert">
        <div><h2>Не удалось открыть чат</h2><p>${escapeHtml(options.messagesError)}</p>
          ${Button({ text: 'К списку чатов', mode: 'unstyled', attrs: { 'data-chat-back': '' } })}
        </div></section>`;
    }

    return `
      <section class="chat-area chat-area_placeholder">
        <div>
          <h2>${chats.length ? 'Выберите чат' : 'Начните первый разговор'}</h2>
          <p>${chats.length ? 'Выберите любой чат слева — переписка появится здесь.' : 'Создайте новый чат, чтобы начать общение.'}</p>
        </div>
      </section>
    `;
  }
}
