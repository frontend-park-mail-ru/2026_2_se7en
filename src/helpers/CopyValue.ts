/**
 * Вешает копирование в буфер на кнопки [data-copy-value].
 * После успешного копирования подпись меняется на «Скопировано» на 2 секунды.
 */
export function bindCopyValue(container: ParentNode): void {
  container.querySelectorAll<HTMLButtonElement>('[data-copy-value]').forEach((button) => {
    button.addEventListener('click', () => {
      void navigator.clipboard.writeText(button.dataset.copyValue ?? '').then(() => {
        const originalText = button.textContent;
        button.textContent = 'Скопировано';
        button.disabled = true;
        window.setTimeout(() => {
          button.textContent = originalText;
          button.disabled = false;
        }, 2000);
      });
    });
  });
}
