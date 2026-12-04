import './ChannelViews.scss';
import { Button } from '@/components/core/Button.ts';
import { ChannelFormView } from '@/components/chat/chat.types.ts';
import { ChannelSubscriber } from '@/api/channels/channels.types.ts';
import type { DisplayChat } from '@/api/chats/chats.types.ts';
import { Image } from '@/components/core/Image.ts';
import { Input } from '@/components/core/Input.ts';
import { escapeHtml } from '@/helpers/EscapeHtml.ts';
import { formatSubscriberCount } from '@/helpers/chat.ts';
import { getChatInitials } from '@/helpers/chat.ts';
import { renderMemberRemoveConfirm } from '@/components/chat/GroupViews.ts';

/** Подпись типа канала: заголовок + пояснение. */
function channelTypeLabel(isPublic?: boolean): { title: string; hint: string } {
  return isPublic
    ? { title: 'Публичный канал', hint: 'Доступен в поиске и по ссылке' }
    : { title: 'Приватный канал', hint: 'Только по приглашению' };
}

/** Кнопка «назад» с указанием действия. */
function backButton(action: string): string {
  return Button({
    text: `<img src="/design-assets/63b18.svg" alt="" width="20" height="20">`,
    mode: 'unstyled',
    className: 'channel-view__back',
    ariaLabel: 'Назад',
    attrs: { [action]: '' },
  });
}

/** Выбор фото канала (необязательно). */
function avatarPicker(
  initials: string,
  mode: 'create' | 'edit',
  imageUrl?: string,
  error?: string,
  fileName?: string,
): string {
  const id = `channel-${mode}-avatar`;
  return `
    <div class="channel-view__avatar-field">
      <label class="channel-view__photo" for="${id}">
        <span class="channel-view__photo-avatar">
          ${imageUrl ? Image({ src: imageUrl, alt: '', className: 'channel-view__photo-preview' }) : escapeHtml(initials)}
        </span>
        <span>
          <strong>${mode === 'create' ? 'Добавить фото канала' : 'Изменить фото канала'}</strong>
          <small>${escapeHtml(fileName || 'Необязательно')}</small>
        </span>
      </label>
      ${Input({ className: 'channel-view__file-input', id, type: 'file', name: 'channel-avatar', unstyled: true, attrs: { accept: 'image/png,image/jpeg,image/webp', 'data-channel-avatar': mode, 'aria-describedby': `${id}-error` } })}
      <small id="${id}-error" class="channel-view__error" role="status">${escapeHtml(error)}</small>
    </div>
  `;
}

/** Поле названия. */
function nameField(id: string, value?: string, error?: string): string {
  return `
    <label class="channel-view__field" for="${id}">
      <span>Название канала</span>
      ${Input({ id, name: 'channel-name', placeholder: 'Название канала', value, unstyled: true, attrs: { maxlength: '100', autocomplete: 'off', 'aria-invalid': String(Boolean(error)), required: '' } })}
      <small class="channel-view__error" role="status">${escapeHtml(error)}</small>
    </label>
  `;
}

/** Поле описания (необязательно). */
function descriptionField(id: string, value?: string): string {
  return `
    <label class="channel-view__field" for="${id}">
      <span>Описание <small>Необязательно</small></span>
      <textarea id="${id}" name="channel-description" maxlength="500" placeholder="Описание канала">${escapeHtml(value ?? '')}</textarea>
    </label>
  `;
}

function channelTypeField(isPublic?: boolean): string {
  const { title, hint } = channelTypeLabel(isPublic);
  return `
    <div class="channel-view__setting">
      <span>Тип канала</span>
      ${Button({
        text: `${title}<small>${hint}</small><span class="channel-view__chevron" aria-hidden="true"></span>`,
        mode: 'unstyled',
        className: 'channel-view__setting-value',
        attrs: { 'data-channel-setting': 'type' },
      })}
    </div>
  `;
}

function channelCommentsField(enabled = true): string {
  return `
    <div class="channel-view__setting">
      <span>Комментарии к публикациям</span>
      ${Button({
        text: `${enabled ? 'Включены' : 'Выключены'}<small>Подписчики смогут обсуждать посты</small><span class="channel-view__setting-state${enabled ? ' channel-view__setting-state_enabled' : ''}" aria-hidden="true"></span>`,
        mode: 'unstyled',
        className: 'channel-view__setting-value',
        attrs: { 'data-channel-setting': 'comments', 'aria-pressed': String(enabled) },
      })}
    </div>
  `;
}

interface ChannelSubscribersView {
  subscribers: ChannelSubscriber[];
  searchQuery: string;
  currentUserId: string;
  openMemberMenuId: string | null;
  removeMemberId: string | null;
}

/** Список подписчиков с поиском. */
function subscribersBlock(
  count: number,
  {
    searchQuery,
    subscribers,
    currentUserId,
    openMemberMenuId,
    removeMemberId,
  }: ChannelSubscribersView,
): string {
  const query = searchQuery.trim().toLocaleLowerCase('ru-RU');
  const memberToRemove = subscribers.find(
    (subscriber) => subscriber.user_id === removeMemberId && subscriber.user_id !== currentUserId,
  );
  const rows = subscribers
    .map(
      (subscriber) => `
      <div class="channel-view__subscriber" data-subscriber-name="${escapeHtml(subscriber.name.toLocaleLowerCase('ru-RU'))}" ${query && !subscriber.name.toLocaleLowerCase('ru-RU').includes(query) ? 'hidden' : ''}>
        <span class="channel-view__subscriber-avatar">${subscriber.avatarUrl ? `<img class="channel-view__subscriber-photo" src="${escapeHtml(subscriber.avatarUrl)}" alt="">` : escapeHtml(subscriber.initials)}${subscriber.status === 'в сети' ? '<span class="channel-view__subscriber-online"></span>' : ''}</span>
        <span class="channel-view__subscriber-text">
          <strong>${escapeHtml(subscriber.name)}</strong>
          <small>${escapeHtml(subscriber.status)}</small>
        </span>
        ${
          subscriber.user_id !== currentUserId
            ? `
          <span class="group-view__member-actions">
            ${Button({
              text: '⋯',
              mode: 'unstyled',
              className: 'group-view__member-menu',
              ariaLabel: `Действия с подписчиком ${subscriber.name}`,
              attrs: {
                'data-member-menu-toggle': subscriber.user_id,
                'aria-haspopup': 'menu',
                'aria-expanded': String(openMemberMenuId === subscriber.user_id),
              },
            })}
            ${
              openMemberMenuId === subscriber.user_id
                ? `
              <span class="group-view__member-popover" role="menu">
                ${Button({ text: 'Удалить из канала', mode: 'unstyled', className: 'group-view__member-remove-action', attrs: { role: 'menuitem', 'data-member-remove': subscriber.user_id } })}
              </span>
            `
                : ''
            }
          </span>
        `
            : ''
        }
      </div>
    `,
    )
    .join('');

  return `
    <div class="channel-view__subscribers">
      <div class="channel-view__subscribers-heading">
        <span>Подписчики</span>
        <span>${formatSubscriberCount(count)}</span>
      </div>
      <div class="channel-view__search">
        ${Input({ name: 'channel-subscriber-search', placeholder: 'Поиск подписчиков', value: searchQuery, unstyled: true, attrs: { 'data-channel-subscriber-search': '', autocomplete: 'off' } })}
      </div>
      <div class="channel-view__subscribers-list" data-channel-subscribers-list>
        ${rows || '<p class="channel-view__subscribers-empty">Подписчики не найдены</p>'}
      </div>
      ${renderMemberRemoveConfirm(
        memberToRemove && { id: memberToRemove.user_id, name: memberToRemove.name },
        'channel',
      )}
    </div>
  `;
}

/** Экран создания канала. */
export function renderChannelCreate(form: ChannelFormView): string {
  const initials = (form.name || 'К').trim().slice(0, 1).toLocaleUpperCase('ru-RU');

  return `
    <section class="channel-view channel-view_create" aria-label="Новый канал">
      <header class="channel-view__header">
        ${backButton('data-channel-back')}
        <h2>Новый канал</h2>
      </header>
      <form class="channel-view__form" data-channel-create-form novalidate>
        ${avatarPicker(initials, 'create', form.avatarUrl, form.avatarError, form.avatarFileName)}
        ${nameField('channel-create-name', form.name, form.nameError)}
        ${descriptionField('channel-create-description', form.description)}
        ${channelTypeField(form.isPublic)}
        ${channelCommentsField(form.commentsEnabled)}
        <p class="channel-view__error" role="status">${escapeHtml(form.submitError)}</p>
        <footer class="channel-view__footer channel-view__footer_create">
          ${Button({ text: form.submitting ? 'Создание…' : 'Создать канал', type: 'submit', mode: 'unstyled', className: 'channel-view__submit', disabled: form.submitting, attrs: { 'data-channel-create-submit': '' } })}
        </footer>
      </form>
    </section>
  `;
}

/** Экран редактирования канала (только создатель). */
export function renderChannelEdit(
  chat: DisplayChat,
  form: ChannelFormView,
  options: ChannelSubscribersView,
): string {
  const initials = getChatInitials(chat.name || 'К');

  return `
    <section class="channel-view channel-view_edit" aria-label="Редактирование канала">
      <header class="channel-view__header">
        ${backButton('data-channel-back')}
        <h2>Редактирование канала</h2>
      </header>
      <form class="channel-view__form" data-channel-edit-form novalidate>
        ${avatarPicker(initials, 'edit', form.avatarUrl ?? chat.icon_url ?? undefined, form.avatarError, form.avatarFileName)}
        ${nameField('channel-edit-name', form.name ?? chat.name, form.nameError)}
        ${descriptionField('channel-edit-description', form.description ?? chat.description)}
        ${channelTypeField(form.isPublic)}
        ${channelCommentsField(form.commentsEnabled ?? chat.commentsEnabled ?? true)}
        ${subscribersBlock(chat.members_count ?? 0, options)}
        <p class="channel-view__error" role="status">${escapeHtml(form.submitError)}</p>
        <footer class="channel-view__footer">
          ${Button({ text: 'Отмена', mode: 'unstyled', className: 'channel-view__footer-secondary', attrs: { 'data-channel-cancel': '' } })}
          ${Button({ text: form.submitting ? 'Сохранение…' : 'Сохранить', type: 'submit', mode: 'unstyled', className: 'channel-view__footer-primary', disabled: form.submitting, attrs: { 'data-channel-edit-submit': '' } })}
        </footer>
      </form>
    </section>
  `;
}

/** Экран информации о канале: вид зависит от роли. */
export function renderChannelInfo(
  chat: DisplayChat,
  options: ChannelSubscribersView & { role: 'creator' | 'subscriber' | 'guest'; inert?: boolean },
): string {
  const subscribersBlockHtml =
    options.role === 'creator' ? subscribersBlock(chat.members_count ?? 0, options) : '';

  const footer =
    options.role === 'subscriber'
      ? `
      <footer class="group-view__footer group-view__footer_info channel-view__footer-spacer">
        ${Button({ text: `<img src="/design-assets/1df05.svg" alt="" width="19" height="19"> Покинуть канал`, mode: 'unstyled', attrs: { 'data-channel-leave': '' } })}
      </footer>
    `
      : options.role === 'guest' && chat.isPublic
        ? `
      <footer class="channel-view__footer channel-view__footer_info">
        ${Button({ text: 'Подписаться', mode: 'unstyled', className: 'channel-view__channel-subscribe', attrs: { 'data-channel-subscribe': '' } })}
      </footer>
    `
        : '';

  return `
    <section class="channel-view channel-view_info" aria-label="Информация о канале" ${options.inert ? 'inert' : ''}>
      <header class="channel-view__header">
        ${backButton('data-channel-back')}
        <h2>Информация о канале</h2>
        ${options.role === 'creator' ? Button({ text: 'Изменить', mode: 'unstyled', className: 'channel-view__header-edit', attrs: { 'data-channel-edit': '' } }) : ''}
      </header>
      <div class="channel-view__body">
        <div class="channel-view__summary">
          <span class="channel-view__photo-avatar">${chat.icon_url ? `<img class="channel-view__photo-preview" src="${escapeHtml(chat.icon_url)}" alt="">` : escapeHtml(chat.initials)}</span>
          <span>
            <strong>${escapeHtml(chat.name)}</strong>
            <small>${formatSubscriberCount(chat.members_count ?? 0)}</small>
          </span>
        </div>
        <div class="channel-view__description">
          <span>Описание</span>
          <p>${escapeHtml(chat.description || 'Описание канала не добавлено')}</p>
        </div>
        ${
          chat.link
            ? `
        <div class="channel-view__description">
          <span>Ссылка на канал</span>
          <div class="channel-view__link">
            <span class="channel-view__link-text">${escapeHtml(chat.link ?? '')}</span>
            ${Button({ text: 'Копировать', mode: 'unstyled', className: 'channel-view__copy', attrs: { 'data-channel-copy-link': '', 'data-copy-link': escapeHtml(chat.link ?? '') } })}
          </div>
        </div>
        `
            : ''
        }
        ${options.role === 'creator' ? Button({ text: 'Добавить подписчиков', mode: 'unstyled', className: 'channel-view__add-subscribers', attrs: { 'data-channel-add': '' } }) : ''}
        ${subscribersBlockHtml}
      </div>
      ${footer}
    </section>
  `;
}
