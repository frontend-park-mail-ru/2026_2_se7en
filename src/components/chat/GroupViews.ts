import './GroupViews.scss';
import { AvatarImage } from '@/components/core/AvatarImage';
import { Button } from '@/components/core/Button.ts';
import type { DisplayChat } from '@/api/chats/chats.types.ts';
import { GROUP_INFO_TABS } from './GroupViews.constants.ts';
import { GROUP_MAX_MEMBERS } from '@/pages/ChatsPage/chats.constants.ts';
import type { GroupInfoView } from './GroupViews.types.ts';
import { Input } from '@/components/core/Input.ts';
import { PanelSearch } from '@/components/core/PanelSearch.ts';
import { chatMuteRow } from '@/components/chat/ChatMuteRow.ts';
import { designAsset } from '@/helpers/PublicArt.ts';
import { escapeHtml } from '@/helpers/EscapeHtml.ts';
import { user } from '@/store/User.ts';
import type { GroupFormView, GroupMemberView, GroupMembersView } from './chat.types.ts';

function avatar(initials: string, small = false, online = true, imageUrl?: string): string {
  return `
    <span class="group-view__avatar${small ? ' group-view__avatar_small' : ''}">
      ${AvatarImage(imageUrl, initials, 'group-view__avatar-image')}
      ${online ? '<span class="group-view__online"></span>' : ''}
    </span>
  `;
}

function backButton(): string {
  return Button({
    text: `<img src="${designAsset('63b18.svg')}" alt="" width="20" height="20">`,
    mode: 'unstyled',
    className: 'group-view__back',
    ariaLabel: 'Назад',
    attrs: { 'data-group-back': '' },
  });
}

function avatarPicker(
  initials: string,
  mode: 'create' | 'edit',
  imageUrl?: string,
  error?: string,
  fileName?: string,
): string {
  const id = `${mode}-group-avatar`;
  return `
    <div class="group-view__avatar-field">
      <label class="${mode === 'create' ? 'group-create-panel__photo' : 'group-view__photo'}" for="${id}">
        ${avatar(initials, mode === 'create', false, imageUrl)}
        <span>
          <strong>${mode === 'create' ? 'Добавить фото группы' : 'Изменить фото группы'}</strong>
          <small ${fileName ? `data-tooltip="${escapeHtml(fileName)}"` : ''}>${escapeHtml(fileName || 'Необязательно')}</small>
        </span>
      </label>
      ${Input({ className: 'group-view__file-input', id, type: 'file', name: 'avatar', unstyled: true, attrs: { accept: 'image/png,image/jpeg,image/webp', 'data-group-avatar': mode, 'aria-describedby': `${id}-error` } })}
      <small id="${id}-error" class="group-view__error" role="status">${escapeHtml(error)}</small>
    </div>
  `;
}

/** Иконка-галочка выбора участника: отмечена или нет. */
function checkIcon(selected: boolean): string {
  return `
    <span class="group-view__check${selected ? ' group-view__check_selected' : ''}" aria-hidden="true"></span>
  `;
}

/** Считает и формирует текст счётчика выбранных участников для панели группы. */
export function groupSelectionCountText(selectedIds: Set<string>, adding: boolean): string {
  return adding
    ? `${selectedIds.size} выбрано`
    : `${selectedIds.size + 1} из ${GROUP_MAX_MEMBERS} участников`;
}

/** Переключает отметку выбора в строке участника без полной перерисовки списка. */
export function updateMemberRowState(row: HTMLElement, selected: boolean): void {
  row.setAttribute('aria-pressed', String(selected));
  const icon = row.querySelector('.group-view__check');
  if (icon) {
    icon.outerHTML = checkIcon(selected);
  }
}

export function renderMemberIdentity(member: GroupMemberView, selectable = false): string {
  const isOnline = member.status === 'в сети';
  const caption = !selectable && member.role && !isOnline ? 'не в сети' : member.status;
  const memberAvatar = avatar(member.initials, selectable, isOnline, member.avatarUrl);
  const memberText = `
    <span class="group-view__member-text">
      <strong data-tooltip="${escapeHtml(member.name)}">${escapeHtml(member.name)}</strong>
      ${!selectable && member.nickname ? `<small title="${escapeHtml('@' + member.nickname)}">${escapeHtml('@' + member.nickname)}</small>` : ''}
      <small>${escapeHtml(caption)}</small>
    </span>
  `;
  return selectable
    ? `${memberAvatar}${memberText}`
    : Button({
        text: `${memberAvatar}${memberText}`,
        mode: 'unstyled',
        className: 'group-view__member-profile',
        ariaLabel: `Открыть профиль ${member.name}`,
        attrs: { 'data-open-user-profile': member.id },
      });
}

function memberRow(
  member: GroupMemberView,
  options: {
    selectable?: boolean;
    selected?: boolean;
    showMenu?: boolean;
    canManageRoles?: boolean;
    menuOpen?: boolean;
  } = {},
): string {
  const content = `
      ${renderMemberIdentity(member, options.selectable)}
      ${options.selectable ? checkIcon(Boolean(options.selected)) : ''}
      ${!options.selectable && member.role ? `<span class="group-view__role">${member.role === 'creator' ? 'Создатель' : member.role === 'admin' ? 'Администратор' : 'Участник'}</span>` : ''}
      ${
        options.showMenu && member.role !== 'creator'
          ? `
        <span class="group-view__member-actions">
          ${Button({ text: '⋯', mode: 'unstyled', className: 'group-view__member-menu', ariaLabel: `Действия с участником ${member.name}`, attrs: { 'data-member-menu-toggle': member.id, 'aria-expanded': String(Boolean(options.menuOpen)) } })}
          ${
            options.menuOpen
              ? `<span class="group-view__member-popover" role="menu">
            ${options.canManageRoles ? Button({ text: member.role === 'admin' ? 'Снять права администратора' : 'Назначить администратором', mode: 'unstyled', className: 'group-view__member-role-action', attrs: { role: 'menuitem', 'data-member-set-role': member.id, 'data-member-role': member.role === 'admin' ? 'member' : 'admin' } }) : ''}
            ${options.canManageRoles && member.id !== user.getId() ? Button({ text: 'Передать роль создателя', mode: 'unstyled', className: 'group-view__member-role-action', attrs: { role: 'menuitem', 'data-member-set-role': member.id, 'data-member-role': 'creator' } }) : ''}
            ${Button({ text: 'Удалить из группы', mode: 'unstyled', className: 'group-view__member-remove-action', attrs: { role: 'menuitem', 'data-member-remove': member.id } })}
          </span>`
              : ''
          }
        </span>
      `
          : ''
      }
  `;
  return options.selectable
    ? Button({
        text: content,
        mode: 'unstyled',
        className: 'group-view__member',
        attrs: {
          'data-group-member': member.id,
          'aria-pressed': String(Boolean(options.selected)),
        },
      })
    : `<div class="group-view__member" data-group-member-search-text="${escapeHtml(`${member.name} @${member.nickname ?? ''}`.toLocaleLowerCase('ru-RU'))}">${content}</div>`;
}

/** Фильтрует уже загруженных участников без перерисовки формы или сетевых запросов. */
export function filterGroupMembers(section: Element, value: string): void {
  const query = value.trim().toLocaleLowerCase('ru-RU');
  const rows = section.querySelectorAll<HTMLElement>('[data-group-member-search-text]');
  let visible = 0;
  for (const row of rows) {
    row.hidden = Boolean(query) && !row.dataset.groupMemberSearchText?.includes(query);
    if (!row.hidden) visible += 1;
  }
  const empty = section.querySelector<HTMLElement>('[data-group-member-no-results]');
  if (empty) empty.hidden = visible > 0;
}

/** Отображает выбор участников новой группы. */
export function renderGroupCreateMembers(
  selectedIds: Set<string>,
  contacts: GroupMemberView[],
  options: {
    loading?: boolean;
    error?: string;
    membersError?: string;
    submitting?: boolean;
    emptyText?: string;
    mode?: 'create' | 'add';
    channel?: boolean;
  } = {},
): string {
  const adding = options.mode === 'add';

  return `
    <section class="group-create-panel" aria-label="${options.channel ? 'Добавление подписчиков канала' : adding ? 'Добавление участников группы' : 'Выбор участников группы'}">
      <header class="group-create-panel__header">
        ${backButton()}
        <h2>${options.channel ? 'Добавить подписчиков' : adding ? 'Добавить участников' : 'Новая группа'}</h2>
      </header>
      <p class="group-create-panel__count" data-group-selected-count>${groupSelectionCountText(selectedIds, adding)}</p>
      <div class="group-create-panel__members" aria-busy="${Boolean(options.loading)}">
        ${
          options.loading
            ? '<p class="group-create-panel__empty" role="status">Загрузка контактов…</p>'
            : options.error
              ? `<div class="group-create-panel__empty" role="alert"><p>${escapeHtml(options.error)}</p>${Button({ text: 'Повторить', mode: 'unstyled', attrs: { 'data-contacts-retry': '' } })}</div>`
              : contacts.length
                ? contacts
                    .map((member) =>
                      memberRow(member, { selectable: true, selected: selectedIds.has(member.id) }),
                    )
                    .join('')
                : `<p class="group-create-panel__empty">${options.emptyText ?? 'Нет контактов'}</p>`
        }
      </div>
      <p class="group-create-panel__selection-error group-view__error" role="status">${escapeHtml(options.membersError)}</p>
      <footer class="group-create-panel__footer">
        <span data-group-selected-count>${groupSelectionCountText(selectedIds, adding)}</span>
        ${Button({ text: options.submitting ? 'Добавление…' : adding ? 'Добавить' : 'Продолжить', mode: 'unstyled', disabled: options.submitting, attrs: { [adding ? 'data-group-add-submit' : 'data-group-next']: '' } })}
      </footer>
    </section>
  `;
}

/** Отображает форму данных новой группы. */
export function renderGroupCreateDetails(
  selectedIds: Set<string>,
  contacts: GroupMemberView[],
  form: GroupFormView = {},
): string {
  const currentName = user.getName() || 'Вы';
  const currentInitials = currentName.trim().slice(0, 2).toLocaleUpperCase('ru-RU');
  const selectedMembers = contacts.filter((member) => selectedIds.has(member.id));
  const count = selectedMembers.length + 1;

  return `
    <section class="group-create-panel group-create-panel_details" aria-label="Название и аватар группы">
      <header class="group-create-panel__header">
        ${backButton()}
        <h2>Новая группа</h2>
      </header>
      <form class="group-create-panel__form" data-group-create-form novalidate>
        <div class="group-create-panel__details">
        ${avatarPicker('G', 'create', form.avatarUrl, form.avatarError, form.avatarFileName)}
        <label class="group-view__field" for="create-group-name">
          <span>Название группы</span>
          ${Input({ id: 'create-group-name', name: 'group-name', placeholder: 'Название группы', value: form.name, unstyled: true, attrs: { maxlength: '100', autocomplete: 'off', 'aria-invalid': String(Boolean(form.nameError)), 'aria-describedby': 'create-group-name-error', required: '' } })}
          <small id="create-group-name-error" class="group-view__error" role="status">${escapeHtml(form.nameError)}</small>
        </label>
        <label class="group-view__field" for="create-group-description">
          <span>Описание <small>Необязательно</small></span>
          <textarea id="create-group-description" name="group-description" maxlength="500" placeholder="Описание группы" aria-invalid="${Boolean(form.descriptionError)}" aria-describedby="create-group-description-error">${escapeHtml(form.description)}</textarea>
          <small id="create-group-description-error" class="group-view__error" role="status">${escapeHtml(form.descriptionError)}</small>
        </label>
        <div class="group-create-panel__members-heading">
          <strong>Участники</strong>
          <span>${count} из 100 участников</span>
        </div>
        <div class="group-create-panel__selected-members">
          ${memberRow({
            id: 'me',
            name: 'Вы',
            initials: currentInitials,
            avatarUrl: user.getAvatarUrl() || undefined,
            status: 'Создатель и администратор',
          })}
          ${selectedMembers.map((member) => memberRow({ ...member, status: 'Участник' })).join('')}
        </div>
        <p class="group-view__error" role="status">${escapeHtml(form.membersError || form.submitError)}</p>
        </div>
        <footer class="group-create-panel__footer group-create-panel__footer_single">
          ${Button({ text: form.submitting ? 'Создание…' : 'Создать группу', type: 'submit', mode: 'unstyled', disabled: form.submitting, attrs: { 'data-group-create': '' } })}
        </footer>
      </form>
    </section>
  `;
}

export function renderMemberRemoveConfirm(
  member?: { id: string; name: string },
  chatType: 'group' | 'channel' = 'group',
): string {
  if (!member) return '';
  const from = chatType === 'channel' ? 'из канала' : 'из группы';
  return `
    <div class="group-view__modal-backdrop">
      <div class="group-view__modal" role="dialog" aria-modal="true" aria-labelledby="remove-member-title">
        <h3 id="remove-member-title">Удалить участника?</h3>
        <p>${escapeHtml(member.name)} будет удалён ${from}.</p>
        <div class="group-view__modal-actions">
          ${Button({ text: 'Отмена', mode: 'unstyled', attrs: { 'data-member-remove-cancel': '' } })}
          ${Button({ text: 'Удалить', mode: 'unstyled', className: 'group-view__modal-danger', attrs: { 'data-member-remove-confirm': member.id } })}
        </div>
      </div>
    </div>
  `;
}

/** Показывает окно подтверждения выхода из группы или передачи роли создателя. */
function renderGroupAction(members: GroupMemberView[], options: GroupMembersView): string {
  if (!options.action) return '';
  const { transfer, leave, userId } = options.action;
  let message = 'Вы больше не сможете читать сообщения группы, пока вас не добавят снова.';
  let confirm = 'Выйти';
  let picker = '';
  let disabled = options.pending;

  if (transfer && !leave) {
    const member = members.find((member) => member.id === userId && member.role !== 'creator');
    message = member
      ? `Новый создатель: ${member.name}. Вы останетесь в группе как обычный участник.`
      : 'Этому участнику больше нельзя передать роль.';
    confirm = member ? 'Передать роль' : '';
  } else if (transfer) {
    const candidates = members.filter(
      (member) => member.id !== user.getId() && member.role !== 'creator',
    );
    if (options.loading || options.error || !candidates.length) {
      message = options.loading
        ? 'Загрузка участников…'
        : options.error ||
          'Вы единственный участник. Добавьте кого-нибудь в группу или выберите «Удалить группу» в меню.';
      confirm = '';
    } else {
      message = 'Выберите нового создателя. Вы покинете группу, а остальные участники останутся.';
      confirm = 'Передать роль и выйти';
      disabled = options.pending || !candidates.some((member) => member.id === userId);
      picker = `
        <select data-group-creator aria-label="Новый создатель" ${options.pending ? 'disabled' : ''}>
          <option value="">Выберите участника</option>
          ${candidates
            .map((member) => {
              const name = member.nickname ? `${member.name} (@${member.nickname})` : member.name;
              return `<option value="${escapeHtml(member.id)}" ${member.id === userId ? 'selected' : ''}>${escapeHtml(name)}</option>`;
            })
            .join('')}
        </select>
      `;
    }
  }

  return `
    <div class="group-view__modal-backdrop">
      <div class="group-view__modal" role="dialog" aria-modal="true" aria-labelledby="group-action-title">
        <h3 id="group-action-title">${leave ? 'Выйти из группы?' : 'Передать роль создателя?'}</h3>
        <p>${escapeHtml(message)}</p>
        ${picker}
        <div class="group-view__modal-actions">
          ${Button({ text: 'Отмена', mode: 'unstyled', disabled: options.pending, attrs: { 'data-group-action-cancel': '' } })}
          ${confirm ? Button({ text: confirm, mode: 'unstyled', disabled, className: 'group-view__modal-danger', attrs: { 'data-group-action-confirm': '' } }) : ''}
        </div>
      </div>
    </div>
  `;
}

/** Отображает информацию о группе и её участниках. */
export function renderGroupInfo(
  chat: DisplayChat,
  members: GroupMemberView[] = [],
  options: GroupInfoView = {},
): string {
  const tab = options.tab ?? 'members';
  const showMemberMenu = (member: GroupMemberView): boolean =>
    member.role !== 'creator' &&
    Boolean(options.canManageRoles || (options.canManage && member.role === 'member'));
  const membersClass = `group-view__members${members.some(showMemberMenu) ? ' group-view__members_has-actions' : ''}`;
  return `
    <section class="group-view group-view_info" aria-label="Информация о группе"${options.attachmentBranchKey ? ` data-attachment-branch-key="${escapeHtml(options.attachmentBranchKey)}"` : ''} ${options.inert ? 'inert' : ''}>
      <header class="group-view__header">
        ${backButton()}
        <h2>Информация о группе</h2>
        ${options.canManage ? Button({ text: '<span class="group-view__edit-label">Изменить</span><svg class="group-view__edit-icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L9 17l-4 1 1-4Z"/></svg>', mode: 'unstyled', className: 'group-view__header-action', ariaLabel: 'Изменить группу', attrs: { 'data-open-group-edit': '' } }) : ''}
      </header>
      <div class="group-view__content">
        <div class="group-view__summary">
          ${avatar(chat.initials, false, false, chat.icon_url ?? undefined)}
          <span>
            <strong data-tooltip="${escapeHtml(chat.name)}">${escapeHtml(chat.name)}</strong>
            <small>${chat.members_count ?? members.length} из 100 участников</small>
          </span>
        </div>
        <div class="group-view__description">
          <span>Описание</span>
          <p>${escapeHtml(chat.description || 'Описание группы не добавлено')}</p>
        </div>
        ${chatMuteRow({ entity: 'этой группы', isMuted: chat.isMuted })}
        <div class="attachment-gallery-tabs group-view__info-tabs" role="group" aria-label="Разделы группы">
          ${GROUP_INFO_TABS.map(([kind, label]) => `<button type="button" data-group-info-tab="${kind}" aria-pressed="${tab === kind}"${kind !== 'members' && !options.attachmentBranchKey ? ' disabled' : ''}>${label}${tab === kind ? '<span class="group-view__info-marker" aria-hidden="true"></span>' : ''}</button>`).join('')}
        </div>
        <div class="group-view__info-pane group-view__info-members"${tab === 'members' ? '' : ' hidden'}>
        <div class="group-view__info-toolbar">
          <div class="group-view__member-search">
            ${PanelSearch({ label: 'Поиск участников', placeholder: 'Поиск участников', name: 'group-member-search', value: options.searchQuery, maxLength: 100 })}
          </div>
          ${options.canManage ? Button({ text: 'Добавить', mode: 'unstyled', className: 'group-view__info-add', attrs: { 'data-group-add': '' } }) : ''}
        </div>
        <div class="${membersClass}" aria-busy="${Boolean(options.loading)}">
          ${
            options.loading
              ? '<p class="group-view__empty" role="status">Загрузка участников…</p>'
              : options.error
                ? `<div class="group-view__empty" role="alert"><p>${escapeHtml(options.error)}</p>${Button({ text: 'Повторить', mode: 'unstyled', attrs: { 'data-group-retry': '' } })}</div>`
                : members.length
                  ? members
                      .map((member) =>
                        memberRow(member, {
                          showMenu: showMemberMenu(member),
                          canManageRoles: options.canManageRoles,
                          menuOpen: options.openMemberMenuId === member.id,
                        }),
                      )
                      .join('')
                  : '<p class="group-view__empty">В группе пока нет участников</p>'
          }
          ${!options.loading && !options.error && members.length ? '<p class="group-view__empty" data-group-member-no-results role="status" hidden>Участники не найдены</p>' : ''}
        </div>
        </div>
        <div class="group-view__info-pane group-view__info-attachments"${tab === 'members' ? ' hidden' : ''}>
          ${options.attachmentPanes ?? ''}
        </div>
      </div>
      <footer class="group-view__footer group-view__footer_info">
        ${Button({ text: `<img src="${designAsset('1df05.svg')}" alt="" width="19" height="19"> Выйти из группы`, mode: 'unstyled', attrs: { 'data-group-leave': '' } })}
      </footer>
      ${renderMemberRemoveConfirm(members.find((member) => member.id === options.removeMemberId))}
      ${renderGroupAction(members, options)}
    </section>
  `;
}

/** Отображает форму редактирования группы и управления участниками. */
export function renderGroupEdit(
  chat: DisplayChat,
  members: GroupMemberView[] = [],
  form: GroupFormView = {},
  options: GroupMembersView = {},
): string {
  const memberToRemove = members.find((member) => member.id === options.removeMemberId);
  const hasActions = members.some(
    (member) =>
      member.role !== 'creator' &&
      Boolean(options.canManageRoles || (options.canManage && member.role === 'member')),
  );
  return `
    <section class="group-view group-view_edit" aria-label="Редактирование группы" ${options.inert ? 'inert' : ''}>
      <header class="group-view__header">
        ${backButton()}
        <h2>
          <span class="group-view__desktop-title">Редактирование группы</span>
          <span class="group-view__mobile-title">Редактирование группы</span>
        </h2>
      </header>
      <form class="group-view__form" data-group-edit-form novalidate>
      <div class="group-view__content">
        ${avatarPicker(chat.initials, 'edit', form.avatarUrl ?? chat.icon_url ?? undefined, form.avatarError, form.avatarFileName)}
        <label class="group-view__field" for="edit-group-name">
          <span>Название группы</span>
          ${Input({ id: 'edit-group-name', name: 'group-name', value: form.name ?? chat.name, unstyled: true, attrs: { maxlength: '100', autocomplete: 'off', 'aria-invalid': String(Boolean(form.nameError)), 'aria-describedby': 'edit-group-name-error', required: '' } })}
          <small id="edit-group-name-error" class="group-view__error" role="status">${escapeHtml(form.nameError)}</small>
        </label>
        <label class="group-view__field" for="edit-group-description">
          <span>Описание <small>Необязательно</small></span>
          <textarea id="edit-group-description" name="group-description" maxlength="500" aria-invalid="${Boolean(form.descriptionError)}" aria-describedby="edit-group-description-error">${escapeHtml(form.description ?? chat.description)}</textarea>
          <small id="edit-group-description-error" class="group-view__error" role="status">${escapeHtml(form.descriptionError)}</small>
        </label>
        <div class="group-view__members-heading">
          <strong>Участники</strong>
        </div>
        <div class="group-view__edit-toolbar">
          <div class="group-view__member-search">
            ${PanelSearch({ label: 'Поиск участников', placeholder: 'Поиск участников', name: 'group-member-search', value: options.searchQuery, maxLength: 100 })}
          </div>
          ${options.canManage ? Button({ text: 'Добавить', mode: 'unstyled', className: 'group-view__info-add', attrs: { 'data-group-add': '' } }) : ''}
        </div>
        <div class="group-view__members${hasActions ? ' group-view__members_has-actions' : ''}" aria-busy="${Boolean(options.loading)}">
          ${options.loading ? '<p class="group-view__empty" role="status">Загрузка участников…</p>' : options.error ? `<div class="group-view__empty" role="alert"><p>${escapeHtml(options.error)}</p>${Button({ text: 'Повторить', mode: 'unstyled', attrs: { 'data-group-retry': '' } })}</div>` : members.length ? members.map((member) => memberRow(member, { showMenu: Boolean(options.canManageRoles || (options.canManage && member.role === 'member')), canManageRoles: options.canManageRoles, menuOpen: options.openMemberMenuId === member.id })).join('') : '<p class="group-view__empty">Участники пока не загружены</p>'}
          ${!options.loading && !options.error && members.length ? '<p class="group-view__empty" data-group-member-no-results role="status" hidden>Участники не найдены</p>' : ''}
        </div>
        <p class="group-view__error" role="status">${escapeHtml(form.membersError || form.submitError)}</p>
      </div>
      <footer class="group-view__footer group-view__footer_edit">
        ${options.canDeleteGroup ? Button({ text: 'Удалить группу', mode: 'unstyled', className: 'group-view__delete', disabled: form.submitting, attrs: { 'data-dialog-delete': '' } }) : ''}
        ${Button({ text: 'Отмена', mode: 'unstyled', attrs: { 'data-group-cancel': '' } })}
        ${Button({ text: form.submitting ? 'Сохранение…' : 'Сохранить', type: 'submit', mode: 'unstyled', disabled: form.submitting, attrs: { 'data-group-save': '' } })}
      </footer>
      </form>
      ${renderMemberRemoveConfirm(memberToRemove)}
      ${renderGroupAction(members, options)}
    </section>
  `;
}
