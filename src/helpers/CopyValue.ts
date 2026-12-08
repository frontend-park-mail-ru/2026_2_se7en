import { eventBus } from '@/helpers/EventBus.ts';

/**
 * Вешает копирование в буфер на кнопки [data-copy-value].
 * После успешного копирования подпись меняется на «Скопировано» на 2 секунды.
 */
export function bindCopyValue(container: ParentNode): void {
  container.querySelectorAll<HTMLButtonElement>('[data-copy-value]').forEach((button) => {
    button.addEventListener('click', () => {
      void navigator.clipboard.writeText(button.dataset.copyValue ?? '').then(
        () => {
          const originalText = button.textContent;
          const originalLabel = button.getAttribute('aria-label');
          button.textContent = 'Скопировано';
          if (originalLabel) button.setAttribute('aria-label', 'Скопировано');
          button.disabled = true;
          window.setTimeout(() => {
            button.textContent = originalText;
            if (originalLabel) button.setAttribute('aria-label', originalLabel);
            button.disabled = false;
          }, 2000);
        },
        () => {
          eventBus.emit('snackbar:show', { text: 'Не удалось скопировать', type: 'error' });
        },
      );
    });
  });
}
