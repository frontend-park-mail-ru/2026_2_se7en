const ENTER_DURATION = 220;
const ENTER_ATTRIBUTE = 'data-enter';

/**
 * Анимация появления содержимого при переходе между экранами.
 *
 * Экраны перерисовываются заменой DOM, поэтому анимация привязана не к элементу,
 * а к моменту перехода: все перерисовки, пока она идёт, продолжают её с того же места.
 */
export class EnterAnimation {
  private startedAt = 0;

  /** Запускает анимацию: содержимое ближайшей перерисовки появится плавно. */
  play(): void {
    this.startedAt = Date.now();
  }

  /** Помечает элемент анимацией, пока она идёт. */
  apply(element: HTMLElement | null): void {
    if (!element || element.hasAttribute(ENTER_ATTRIBUTE)) return;
    const elapsed = Date.now() - this.startedAt;
    if (elapsed >= ENTER_DURATION) return;
    element.style.setProperty('--enter-delay', `${-elapsed}ms`);
    element.setAttribute(ENTER_ATTRIBUTE, '');
  }
}

export const PageEnter = new EnterAnimation();
