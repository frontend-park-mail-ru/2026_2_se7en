import { MS_IN_SECOND } from '@/constants/Time.ts';

/** Возвращает число секунд до указанной даты, но не меньше нуля. */
export function secondsUntil(date: string): number {
  return Math.max(0, Math.ceil((Date.parse(date) - Date.now()) / MS_IN_SECOND));
}

/** Форматирует длительность в секундах как минуты:секунды. */
export function formatDuration(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
