import { BannerErrorIcon } from '@/components/core/Icons';
import { Button } from '@/components/core/Button';
import { Image } from '@/components/core/Image';
import { PROFILE_TEXTS } from '@/constants/Profile';
import { ProfileCard } from '@/components/profile/ProfileCard';
import { ProfileForm } from '@/components/profile/ProfileForm';
import { ProfileMenu } from '@/components/profile/ProfileMenu';
import { ProfileOverview } from './ProfileOverview';
import { ProfileSecurity } from '@/components/profile/ProfileSecurity';
import { ROUTES } from '@/constants/Routes';
import { designAsset } from '@/helpers/PublicArt.ts';
import { escapeHtml } from '@/helpers/EscapeHtml';
import { getProfileErrorMessage } from '@/pages/ProfilePage/profile.helpers';
import type { FormFieldParams, FormRenderOptions, ProfileContentParams } from './profile.types';

/**
 * Генерирует HTML разметку формы публичного профиля.
 */
function renderPublicForm({ values, errors, isSubmitting, formError }: FormRenderOptions): string {
  const fields: FormFieldParams[] = [
    {
      id: 'first_name',
      name: 'first_name',
      label: PROFILE_TEXTS.LABEL_NAME,
      value: values.first_name,
      error: getProfileErrorMessage(errors.first_name),
    },
    {
      id: 'last_name',
      name: 'last_name',
      label: PROFILE_TEXTS.LABEL_SURNAME,
      value: values.last_name,
      hint: PROFILE_TEXTS.HINT_OPTIONAL,
      error: getProfileErrorMessage(errors.last_name),
    },
    {
      id: 'nickname',
      name: 'nickname',
      label: PROFILE_TEXTS.LABEL_NICKNAME,
      value: values.nickname,
      error: getProfileErrorMessage(errors.nickname),
    },
    {
      id: 'bio',
      name: 'bio',
      label: PROFILE_TEXTS.LABEL_BIO,
      value: values.bio,
      hint: PROFILE_TEXTS.HINT_BIO,
      error: getProfileErrorMessage(errors.bio),
      multiline: true,
    },
  ];
  return ProfileForm({
    fields,
    cancelHref: ROUTES.PROFILE,
    isSubmitting,
    formError,
    hideActionsUntilDirty: true,
  });
}

/**
 * Генерирует HTML разметку формы изменения номера телефона.
 */
function renderPhoneForm({ values, errors, isSubmitting, formError }: FormRenderOptions): string {
  const fields: FormFieldParams[] = [
    {
      id: 'phone',
      name: 'phone',
      label: PROFILE_TEXTS.LABEL_PHONE,
      value: values.phone,
      error: getProfileErrorMessage(errors.phone),
    },
  ];
  return ProfileForm({
    fields,
    cancelHref: ROUTES.PROFILE_SECURITY,
    isSubmitting,
    formError,
  });
}

/**
 * Генерирует HTML разметку формы изменения почты.
 */
function renderEmailForm({ values, errors, isSubmitting, formError }: FormRenderOptions): string {
  const fields: FormFieldParams[] = [
    {
      id: 'email',
      name: 'email',
      label: PROFILE_TEXTS.LABEL_EMAIL,
      inputMode: 'email',
      autocomplete: 'email',
      value: values.email,
      error: getProfileErrorMessage(errors.email),
    },
  ];
  return ProfileForm({
    fields,
    cancelHref: ROUTES.PROFILE_SECURITY,
    isSubmitting,
    formError,
  });
}

/**
 * Генерирует HTML разметку формы смены пароля.
 */
function renderPasswordForm({
  values,
  errors,
  isSubmitting,
  formError,
}: FormRenderOptions): string {
  const fields: FormFieldParams[] = [
    {
      id: 'old_password',
      name: 'old_password',
      label: PROFILE_TEXTS.LABEL_OLD_PASSWORD,
      type: 'password',
      value: values.old_password,
      isPassword: true,
      error: getProfileErrorMessage(errors.old_password),
    },
    {
      id: 'new_password',
      name: 'new_password',
      label: PROFILE_TEXTS.LABEL_NEW_PASSWORD,
      type: 'password',
      value: values.new_password,
      isPassword: true,
      hint: PROFILE_TEXTS.HINT_PASSWORD_LENGTH,
      error: getProfileErrorMessage(errors.new_password),
    },
    {
      id: 'confirm_password',
      name: 'confirm_password',
      label: PROFILE_TEXTS.LABEL_CONFIRM_PASSWORD,
      type: 'password',
      value: values.confirm_password,
      isPassword: true,
      error: getProfileErrorMessage(errors.confirm_password),
    },
  ];
  return ProfileForm({
    fields,
    cancelHref: ROUTES.PROFILE_SECURITY,
    isSubmitting,
    formError,
  });
}

/**
 * Основной компонент содержимого страницы профиля.
 */
export function ProfileContent({
  profile,
  overview,
  activeTab,
  formValues,
  fieldErrors,
  isSubmitting,
  formError,
  errorMessage,
  isAvatarUploading = false,
}: ProfileContentParams): string {
  const formOptions: FormRenderOptions = {
    values: formValues,
    errors: fieldErrors,
    isSubmitting,
    formError,
  };
  const displayName =
    [profile?.first_name, profile?.last_name].filter(Boolean).join(' ') ||
    PROFILE_TEXTS.FALLBACK_NAME;
  const formPages = {
    public: [PROFILE_TEXTS.TITLE_PUBLIC, ROUTES.PROFILE, renderPublicForm],
    phone: [
      profile?.phone_number ? PROFILE_TEXTS.TITLE_PHONE : 'Добавить телефон',
      ROUTES.PROFILE_SECURITY,
      renderPhoneForm,
    ],
    email: [PROFILE_TEXTS.TITLE_EMAIL, ROUTES.PROFILE_SECURITY, renderEmailForm],
    password: [PROFILE_TEXTS.TITLE_PASSWORD, ROUTES.PROFILE_SECURITY, renderPasswordForm],
  } as const;

  let content = '';
  if (errorMessage) {
    content = `
      <div class="profile-page__content">
        <div class="profile-page__error" role="alert">
          ${BannerErrorIcon}
          <p>${escapeHtml(errorMessage)}</p>
        </div>
        ${Button({ text: 'Повторить загрузку', mode: 'secondary', attrs: { 'data-profile-retry': '' } })}
      </div>
    `;
  } else if (activeTab === 'overview' && (profile || overview)) {
    content = ProfileOverview((profile ?? overview)!);
  } else if (!profile) {
    content =
      '<div class="profile-page__content profile-page__loading" role="status">Загрузка…</div>';
  } else if (activeTab === 'security') {
    content = `
      <div class="profile-page__content">
        ${ProfileSecurity({ email: profile.email, phone: profile.phone_number || '' })}
      </div>
    `;
  } else {
    const [title, backHref, renderForm] = formPages[activeTab];
    const isPublic = activeTab === 'public';
    content = `
      <div class="profile-page__content">
        <header class="profile-page__form-header">
          <a href="${backHref}" class="button button_ghost profile-page__back"
            aria-label="${isPublic ? 'Назад к публичному профилю' : 'Назад к аккаунту'}">
            ${Image({ src: designAsset('63b18.svg'), alt: '', className: 'profile-page__back-icon' })}
          </a>
          <h2 class="profile-page__form-title">${title}</h2>
        </header>
        ${
          isPublic
            ? ProfileCard({
                name: displayName,
                subtitle: 'Фотография профиля',
                avatarUrl: profile.icon_url,
                canChangeAvatar: true,
                isAvatarUploading,
              })
            : ''
        }
        ${renderForm(formOptions)}
      </div>
    `;
  }

  return `
    <div class="profile-page">
      <main class="profile-page__main">
        <header class="profile-page__header">
          <div class="profile-page__heading">
            <a href="${ROUTES.HOME}" class="button button_ghost profile-page__back profile-page__chat-back" aria-label="Назад к чатам">
              ${Image({ src: designAsset('63b18.svg'), alt: '', className: 'profile-page__back-icon' })}
            </a>
            <h1 class="profile-page__title">Мой профиль</h1>
          </div>
          ${ProfileMenu(activeTab)}
        </header>
        <div data-profile-content>${content}</div>
      </main>
    </div>
  `;
}
