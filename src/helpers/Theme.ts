export type Theme = 'light' | 'dark';

const STORAGE_KEY = 'svyaz-theme';

/** Возвращает тему, установленную на корневом элементе страницы. */
export function getTheme(): Theme {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

/** Применяет тему и сохраняет выбор для следующих посещений. */
export function setTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    return;
  }
}

/** Восстанавливает тему и синхронизирует её между вкладками. */
export function initTheme(): void {
  try {
    document.documentElement.dataset.theme =
      localStorage.getItem(STORAGE_KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    document.documentElement.dataset.theme = 'light';
  }

  window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEY) {
      document.documentElement.dataset.theme = event.newValue === 'dark' ? 'dark' : 'light';
    }
  });
}

/** Переключает текущую тему и возвращает новое значение. */
export function toggleTheme(): Theme {
  const next = getTheme() === 'light' ? 'dark' : 'light';
  setTheme(next);
  return next;
}
