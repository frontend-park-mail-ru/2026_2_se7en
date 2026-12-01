import './ChatList.scss';
import { Button } from '@/components/core/Button.ts';
import type { ChatFilter } from './chat.types.ts';
import type { DisplayChat } from '@/api/chats/chats.types.ts';
import type { PaginationState } from '@/helpers/PagedWindow.ts';
import { PanelSearch } from '@/components/core/PanelSearch.ts';
import { escapeHtml } from '@/helpers/EscapeHtml.ts';
import { renderPageControl } from '@/helpers/PagedScroll.ts';
import { user } from '@/store/User.ts';
import { ChatsIcon, MessageReadIcon, MessageSentIcon } from '@/components/core/Icons.ts';
import { type SidebarSearchResults, renderSidebarSearch } from './SidebarSearch.ts';
export type { ChatFilter } from './chat.types.ts';

const asset = (name: string): string => `/design-assets/${name}`;

/** Отображает и фильтрует список диалогов и групп. */
export class ChatList {
  /** Возвращает строку списка с данными одного чата. */
  renderChatItem(chat: DisplayChat, activeChatId: string | null): string {
    const isActive = activeChatId === chat.id;
    const unreadBadge =
      chat.type !== 'channel' && chat.unreadCount
        ? `<span class="chat-item__unread">${chat.unreadCount}</span>`
        : '';
    const lastMessage = chat.last_message;
    const receipt =
      chat.type !== 'channel' && lastMessage?.user_id === user.getId()
        ? lastMessage.is_read === true
          ? MessageReadIcon
          : lastMessage.is_read === false
            ? MessageSentIcon
            : ''
        : '';

    return `
      ${Button({
        text: `
        <span class="chat-item__avatar-box">
          <span class="chat-item__avatar">${chat.icon_url ? `<img class="chat-item__avatar-image" src="${escapeHtml(chat.icon_url)}" alt="">` : escapeHtml(chat.initials)}</span>
          ${chat.isOnline ? '<span class="chat-item__online"></span>' : ''}
        </span>
        <span class="chat-item__body">
          <span class="chat-item__name" data-tooltip="${escapeHtml(chat.name)}">${escapeHtml(chat.name)}</span>
          <span class="chat-item__message" data-tooltip="${escapeHtml(chat.lastMessage)}">${escapeHtml(chat.lastMessage)}</span>
        </span>
        <span class="chat-item__meta">
          <span class="chat-item__time">${receipt}${escapeHtml(chat.time)}</span>
          ${unreadBadge}
        </span>
`,
        mode: 'unstyled',
        className: `chat-item${isActive ? ' chat-item_active' : ''}`,
        attrs: { 'data-chat-id': chat.id ?? '', 'data-scroll-row': chat.id ?? '' },
      })}
    `;
  }

  private renderHeader(isCreateMenuOpen: boolean, networkError: boolean): string {
    return `
      <div class="chat-panel__header">
        <div>
          <h2 class="chat-panel__title">Чаты</h2>
          <p class="chat-panel__status${networkError ? ' chat-panel__status_error' : ''}">${networkError ? 'Нет подключения' : 'В сети'}</p>
        </div>
        ${Button({ text: `<img src="${asset('f1f87.svg')}" alt="" width="19" height="19">`, id: 'new-chat-button', mode: 'unstyled', className: 'chat-panel__new', ariaLabel: 'Создать чат', attrs: { 'aria-haspopup': 'menu', 'aria-expanded': String(isCreateMenuOpen) } })}
      </div>
    `;
  }

  private renderFilters(activeFilter: ChatFilter): string {
    return `
        <div class="chat-panel__filters" role="group" aria-label="Фильтр чатов">
          ${Button({ text: 'Все', mode: 'unstyled', className: `chat-panel__filter${activeFilter === 'all' ? ' chat-panel__filter_active' : ''}`, attrs: { 'data-chat-filter': 'all', 'aria-pressed': String(activeFilter === 'all') } })}
          ${Button({ text: 'Непрочитанные', mode: 'unstyled', className: `chat-panel__filter${activeFilter === 'unread' ? ' chat-panel__filter_active' : ''}`, attrs: { 'data-chat-filter': 'unread', 'aria-pressed': String(activeFilter === 'unread') } })}
          ${Button({ text: 'Диалоги', mode: 'unstyled', className: `chat-panel__filter${activeFilter === 'dialog' ? ' chat-panel__filter_active' : ''}`, attrs: { 'data-chat-filter': 'dialog', 'aria-pressed': String(activeFilter === 'dialog') } })}
          ${Button({ text: 'Группы', mode: 'unstyled', className: `chat-panel__filter${activeFilter === 'group' ? ' chat-panel__filter_active' : ''}`, attrs: { 'data-chat-filter': 'group', 'aria-pressed': String(activeFilter === 'group') } })}
          ${Button({ text: 'Каналы', mode: 'unstyled', className: `chat-panel__filter${activeFilter === 'channel' ? ' chat-panel__filter_active' : ''}`, attrs: { 'data-chat-filter': 'channel', 'aria-pressed': String(activeFilter === 'channel') } })}
        </div>
    `;
  }

  private renderCreateMenu(isOpen: boolean): string {
    if (!isOpen) return '';

    return `
      <div class="chat-panel__create-menu" role="menu" aria-label="Создать чат">
        ${Button({ text: 'Новый диалог', mode: 'unstyled', attrs: { role: 'menuitem', 'data-create-dialog': '' } })}
        ${Button({ text: 'Новая группа', mode: 'unstyled', attrs: { role: 'menuitem', 'data-create-group': '' } })}
        ${Button({ text: 'Новый канал', mode: 'unstyled', attrs: { role: 'menuitem', 'data-create-channel': '' } })}
      </div>
    `;
  }

  /** Заглушка на время первой загрузки списка. */
  private renderSkeletonRows(): string {
    const row = `
      <div class="chat-panel__skeleton-row">
        <span class="chat-panel__skeleton-avatar"></span>
        <span class="chat-panel__skeleton-lines">
          <span class="chat-panel__skeleton-line chat-panel__skeleton-line_short"></span>
          <span class="chat-panel__skeleton-line"></span>
        </span>
        <span class="chat-panel__skeleton-time"></span>
      </div>
    `;
    return row.repeat(6);
  }

  private renderChatItems(
    chats: DisplayChat[],
    activeChat: DisplayChat | null,
    isLoading: boolean,
    filter: ChatFilter,
  ): string {
    if (isLoading && chats.length === 0) {
      return this.renderSkeletonRows();
    }

    const visibleChats = chats.filter((chat) => {
      switch (filter) {
        case 'unread':
          return chat.type !== 'channel' && chat.unreadCount !== 0;
        case 'dialog':
          return chat.type === 'dialog';
        case 'group':
          return chat.type === 'group';
        case 'channel':
          return chat.type === 'channel';
        case 'all':
          return true;
      }
    });

    if (visibleChats.length) {
      return visibleChats.map((chat) => this.renderChatItem(chat, activeChat?.id ?? null)).join('');
    }

    if (chats.length === 0) {
      if (filter !== 'all') {
        // В отфильтрованных разделах не зовём создавать чат — раздел просто пуст.
        return `
          <div class="chat-panel__empty">
            <p>Пока пусто</p>
            <span>Здесь появятся чаты этого раздела</span>
          </div>
        `;
      }

      return `
        <div class="chat-panel__notice">
          <span class="chat-panel__notice-icon">${ChatsIcon}</span>
          <h3>Начните первый разговор</h3>
          <p>Найдите человека в контактах или создайте новый чат.</p>
          ${Button({ text: 'Новый чат', mode: 'unstyled', className: 'chat-panel__notice-button', attrs: { 'data-new-chat-toggle': '' } })}
        </div>
      `;
    }

    return `
      <div class="chat-panel__empty">
        <p>Ничего не найдено</p>
        <span>Попробуйте другой фильтр</span>
      </div>
    `;
  }

  /** Возвращает список чатов или результаты поиска. */
  render(
    chats: DisplayChat[],
    activeChat: DisplayChat | null,
    isLoading: boolean,
    isCreateMenuOpen = false,
    options: {
      filter?: ChatFilter;
      pagination?: PaginationState;
      query?: string;
      results?: SidebarSearchResults;
      networkError?: boolean;
    } = {},
  ): string {
    const filter = options.filter ?? 'all';
    const query = options.query ?? '';
    const pagination = options.results ? undefined : options.pagination;
    const listContent = options.networkError
      ? `
        <div class="chat-panel__notice">
          <span class="chat-panel__notice-icon">${ChatsIcon}</span>
          <h3>Нет подключения к интернету</h3>
          <p>Проверьте Wi-Fi или мобильную сеть и попробуйте ещё раз.</p>
          ${Button({ text: 'Попробовать ещё раз', mode: 'unstyled', className: 'chat-panel__notice-button', attrs: { 'data-retry-connection': '' } })}
        </div>
      `
      : options.results
        ? renderSidebarSearch(options.results)
        : this.renderChatItems(chats, activeChat, isLoading, filter);
    return `
      <section class="chat-panel" aria-label="Список чатов">
        ${this.renderHeader(isCreateMenuOpen, Boolean(options.networkError))}
        <div class="chat-panel__tools">
          ${PanelSearch({ label: 'Поиск по пользователям, контактам, чатам и сообщениям', placeholder: 'Поиск', name: 'sidebar-search', value: query, maxLength: 200 })}
          ${query.trim() ? '' : this.renderFilters(filter)}
        </div>
        <div class="chat-panel__list" data-chat-list data-scroll-key="${escapeHtml(query.trim() ? 'search:' + query.trim() : filter)}" aria-busy="${isLoading || Boolean(pagination?.pending)}">
          ${pagination ? renderPageControl('previous', pagination, 'Предыдущие чаты') : ''}
          ${listContent}
          ${pagination ? renderPageControl('next', pagination, 'Следующие чаты') : ''}
        </div>
        ${this.renderCreateMenu(isCreateMenuOpen)}
      </section>
    `;
  }
}
