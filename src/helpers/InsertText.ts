/** Вставляет текст вместо выделения, сохраняя курсор и ограничение длины поля. */
export function insertTextAtSelection(input: HTMLTextAreaElement, text: string): number | null {
  if (input.disabled || input.readOnly) return null;

  const start = input.selectionStart;
  const end = input.selectionEnd;
  const nextLength = input.value.length - (end - start) + text.length;
  if (input.maxLength >= 0 && nextLength > input.maxLength) return null;

  input.focus({ preventScroll: true });
  input.setRangeText(text, start, end, 'end');
  const cursor = input.selectionEnd;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  return cursor;
}
