import { eventBus } from '@/helpers/EventBus.ts';

/**
 * Вешает копирование в буфер на кнопки [data-copy-value].
 * Поддерживает текстовый и компактный режимы подтверждения копирования.
 */
export function bindCopyValue(container: ParentNode): void {
  container.querySelectorAll<HTMLButtonElement>('[data-copy-value]').forEach((button) => {
    let resetFeedback: number | undefined;
    let announceFeedback: number | undefined;
    const showError = (): void => {
      eventBus.emit('snackbar:show', { text: 'Не удалось скопировать', type: 'error' });
    };

    button.addEventListener('click', () => {
      if (!navigator.clipboard?.writeText) {
        showError();
        return;
      }

      void navigator.clipboard.writeText(button.dataset.copyValue ?? '').then(() => {
        if (button.dataset.copyFeedback === 'icon') {
          const status = button.parentElement?.querySelector('[data-copy-status]');
          window.clearTimeout(announceFeedback);
          window.clearTimeout(resetFeedback);
          button.dataset.copied = '';
          if (status) {
            status.textContent = '';
            announceFeedback = window.setTimeout(() => {
              status.textContent = 'Никнейм скопирован';
            }, 50);
          }
          resetFeedback = window.setTimeout(() => {
            delete button.dataset.copied;
            if (status) status.textContent = '';
          }, 2000);
          return;
        }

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
      }, showError);
    });
  });
}
