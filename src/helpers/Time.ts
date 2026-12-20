import { MS_IN_SECOND, SECONDS_IN_MINUTE } from '@/constants/Time.ts';

/** Возвращает число секунд до указанной даты, но не меньше нуля. */
export function secondsUntil(date: string): number {
  return Math.max(0, Math.ceil((Date.parse(date) - Date.now()) / MS_IN_SECOND));
}

/** Форматирует длительность в секундах как минуты:секунды. */
export function formatDuration(seconds: number): string {
  return `${Math.floor(seconds / SECONDS_IN_MINUTE)}:${String(seconds % SECONDS_IN_MINUTE).padStart(2, '0')}`;
}

export function formatDurationFromMilliseconds(milliseconds: number): string {
  if (!Number.isFinite(milliseconds) || milliseconds < 0) return '';
  return formatDuration(Math.floor(milliseconds / MS_IN_SECOND));
}
