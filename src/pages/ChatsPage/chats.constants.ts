import { MS_IN_SECOND } from '@/constants/Time.ts';

/** Время ожидания после последнего ввода перед отправкой typing.stop. */
export const TYPING_IDLE_MS = 2 * MS_IN_SECOND;

/** Максимальное время показа удалённого статуса набора без новых событий. */
export const REMOTE_TYPING_TIMEOUT_MS = 6 * MS_IN_SECOND;
export const TYPING_REFRESH_MS = REMOTE_TYPING_TIMEOUT_MS / 2;

/** Максимальное количество участников в группе, включая создателя. */
export const GROUP_MAX_MEMBERS = 100;

/** Максимум сессионных позиций и границ истории для возврата в чаты. */
export const CHAT_HISTORY_LIMIT = 12;

export const GALLERY_LOADER_DELAY_MS = 300;
