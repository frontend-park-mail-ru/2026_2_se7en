import { Button } from '@/components/core/Button.ts';
import {
  PAGINATION_EDGE_DISTANCE_PX,
  PAGINATION_GESTURE_LIFETIME_MS,
} from './PagedScroll.constants.ts';
import type { PageDirection, PaginationState } from './PagedWindow.ts';

export function renderPageControl(
  direction: PageDirection,
  state: PaginationState,
  label: string,
  className?: string,
): string {
  if (!state[direction]) return '';
  return Button({
    text:
      state.pending === direction
        ? 'Загрузка…'
        : state.error === direction
          ? 'Повторить загрузку'
          : label,
    mode: 'unstyled',
    className: ['pagination-control', className].filter(Boolean).join(' '),
    disabled: state.pending !== null,
    attrs: {
      'data-page-direction': direction,
      ...(state.error === direction ? {} : { 'data-page-observe': '' }),
    },
  });
}

/** Следит за границами списка и сохраняет положение при обновлении разметки. */
export class PagedScroll {
  private gestureListeners: AbortController | null = null;
  private observer: IntersectionObserver | null = null;
  private key: string | undefined;
  private top = 0;
  private pinned = false;
  private fillFrame = 0;
  private lastFill?: {
    key: string | undefined;
    edge: string;
    direction: PageDirection;
  };
  private anchor: { id: string; top: number } | null = null;

  constructor(
    private readonly rootSelector: string,
    private readonly load: (direction: PageDirection) => void,
    private readonly startAtBottom = false,
  ) {}

  capture(container: HTMLElement): void {
    this.disconnect();
    const root = container.querySelector<HTMLElement>(this.rootSelector);
    if (root?.dataset.scrollKey !== this.key) this.lastFill = undefined;
    this.key = root?.dataset.scrollKey;
    this.anchor = null;
    this.top = root?.scrollTop ?? 0;
    this.pinned = false;
    if (!root || !root.clientHeight) return;

    const bounds = root.getBoundingClientRect();
    this.pinned =
      this.startAtBottom &&
      root.dataset.hasNewer !== 'true' &&
      root.scrollHeight - root.clientHeight - root.scrollTop <= 2;
    for (const row of root.querySelectorAll<HTMLElement>('[data-scroll-row]')) {
      const rect = row.getBoundingClientRect();
      if (rect.bottom > bounds.top && rect.top < bounds.bottom) {
        this.anchor = { id: row.dataset.scrollRow!, top: rect.top - bounds.top };
        break;
      }
    }
  }

  connect(container: HTMLElement): void {
    const root = container.querySelector<HTMLElement>(this.rootSelector);
    if (!root) return;

    const currentTop = root.scrollTop;
    let desiredTop = this.top;
    if (this.key !== root.dataset.scrollKey || this.pinned) {
      desiredTop = this.startAtBottom ? Math.max(0, root.scrollHeight - root.clientHeight) : 0;
    } else if (this.anchor) {
      const row = root.querySelector<HTMLElement>(
        `[data-scroll-row="${CSS.escape(this.anchor.id)}"]`,
      );
      if (row)
        desiredTop =
          currentTop +
          row.getBoundingClientRect().top -
          root.getBoundingClientRect().top -
          this.anchor.top;
    }
    if (Math.abs(currentTop - desiredTop) > 0.5) root.scrollTop = desiredTop;

    if (this.startAtBottom) {
      this.bindHistoryPagination(root);
      return;
    }
    const buttons = [...root.querySelectorAll<HTMLButtonElement>('[data-page-direction]')];
    for (const button of buttons) {
      button.onclick = () => this.load(button.dataset.pageDirection as PageDirection);
    }
    if (!buttons.some((button) => !button.disabled && button.hasAttribute('data-page-observe')))
      return;

    if (!buttons.some((button) => !button.disabled) || typeof IntersectionObserver === 'undefined')
      return;

    this.observer = new IntersectionObserver(
      (entries, observer) => {
        if (observer !== this.observer || !root.clientHeight) return;
        const visible = entries.filter((entry) => entry.isIntersecting);
        const next = visible.find(
          (entry) => (entry.target as HTMLElement).dataset.pageDirection === 'next',
        );
        const entry = next ?? (root.scrollHeight > root.clientHeight ? visible[0] : undefined);
        if (entry)
          this.load((entry.target as HTMLButtonElement).dataset.pageDirection as PageDirection);
      },
      { root, rootMargin: '120px 0px' },
    );
    for (const button of buttons) {
      if (!button.disabled && button.hasAttribute('data-page-observe'))
        this.observer.observe(button);
    }
  }

  private bindHistoryPagination(root: HTMLElement): void {
    this.gestureListeners = new AbortController();
    const options = { passive: true, signal: this.gestureListeners.signal };
    let lastTop = root.scrollTop;
    let gesture: { direction: PageDirection | null; validUntil: number } | null = null;
    let scrollbarPointer: number | null = null;
    let touchY: number | null = null;
    let requested = false;

    const available = (direction: PageDirection): boolean =>
      root.dataset[direction === 'next' ? 'hasOlder' : 'hasNewer'] === 'true';
    const loadNearEdge = (direction: PageDirection): void => {
      if (
        requested ||
        !root.isConnected ||
        !root.clientHeight ||
        root.getAttribute('aria-busy') === 'true' ||
        !available(direction) ||
        root.dataset.pageError === direction
      )
        return;
      const distance =
        direction === 'next'
          ? root.scrollTop
          : root.scrollHeight - root.clientHeight - root.scrollTop;
      if (distance > PAGINATION_EDGE_DISTANCE_PX) return;
      requested = true;
      this.load(direction);
    };

    for (const button of root.querySelectorAll<HTMLButtonElement>('[data-history-retry]')) {
      button.onclick = () => {
        this.lastFill = undefined;
        this.load(button.dataset.historyRetry as PageDirection);
      };
    }
    if (!available('next') && !available('previous')) return;
    this.fillFrame = requestAnimationFrame(() => {
      const height = root.clientHeight;
      if (
        !root.isConnected ||
        !height ||
        root.scrollHeight - height > 1 ||
        root.getAttribute('aria-busy') === 'true' ||
        root.dataset.pageError
      )
        return;
      const direction = available('next') ? 'next' : 'previous';
      const rows = root.querySelectorAll<HTMLElement>('[data-scroll-row]');
      const edge = rows[direction === 'next' ? 0 : rows.length - 1]?.dataset.scrollRow;
      const key = root.dataset.scrollKey;
      if (
        !edge ||
        (this.lastFill &&
          this.lastFill.key === key &&
          this.lastFill.direction === direction &&
          this.lastFill.edge === edge)
      )
        return;
      this.lastFill = { key, edge, direction };
      loadNearEdge(direction);
    });

    const navigate = (direction: PageDirection): void => {
      lastTop = root.scrollTop;
      this.lastFill = undefined;
      gesture = { direction, validUntil: performance.now() + PAGINATION_GESTURE_LIFETIME_MS };
      loadNearEdge(direction);
    };

    root.addEventListener(
      'wheel',
      (event) => {
        if (!event.isTrusted || event.ctrlKey || event.shiftKey || !event.deltaY) return;
        navigate(event.deltaY < 0 ? 'next' : 'previous');
      },
      options,
    );

    root.addEventListener(
      'keydown',
      (event) => {
        if (!event.isTrusted || event.defaultPrevented || event.altKey || event.metaKey) return;
        if (
          event.target instanceof Element &&
          event.target.closest('input, textarea, select, [contenteditable="true"]')
        )
          return;
        if (['ArrowUp', 'PageUp', 'Home'].includes(event.key)) navigate('next');
        else if (['ArrowDown', 'PageDown', 'End'].includes(event.key)) navigate('previous');
        else if (event.key === ' ' && event.target === root)
          navigate(event.shiftKey ? 'next' : 'previous');
      },
      options,
    );

    root.addEventListener(
      'touchstart',
      (event) => {
        touchY = event.isTrusted && event.touches.length === 1 ? event.touches[0].clientY : null;
      },
      options,
    );
    root.addEventListener(
      'touchmove',
      (event) => {
        if (!event.isTrusted || event.touches.length !== 1 || touchY === null) return;
        const y = event.touches[0].clientY;
        if (Math.abs(y - touchY) < 6) return;
        navigate(y > touchY ? 'next' : 'previous');
        touchY = y;
      },
      options,
    );
    const clearTouch = (): void => {
      touchY = null;
    };
    root.addEventListener('touchend', clearTouch, options);
    root.addEventListener('touchcancel', clearTouch, options);

    root.addEventListener(
      'pointerdown',
      (event) => {
        if (!event.isTrusted || event.button !== 0 || event.target !== root) return;
        const bounds = root.getBoundingClientRect();
        const clientLeft = bounds.left + root.clientLeft;
        const clientRight = clientLeft + root.clientWidth;
        if (event.clientX > clientLeft && event.clientX < clientRight) return;
        scrollbarPointer = event.pointerId;
        lastTop = root.scrollTop;
        gesture = {
          direction: null,
          validUntil: performance.now() + PAGINATION_GESTURE_LIFETIME_MS,
        };
      },
      options,
    );
    const releaseScrollbar = (event: PointerEvent): void => {
      if (event.pointerId === scrollbarPointer) {
        scrollbarPointer = null;
        gesture = { direction: null, validUntil: performance.now() + 100 };
      }
    };
    window.addEventListener('pointerup', releaseScrollbar, options);
    window.addEventListener('pointercancel', releaseScrollbar, options);
    window.addEventListener(
      'blur',
      () => {
        scrollbarPointer = null;
        gesture = null;
      },
      options,
    );

    root.addEventListener(
      'scroll',
      () => {
        const currentTop = root.scrollTop;
        const delta = currentTop - lastTop;
        lastTop = currentTop;
        if (
          !delta ||
          (scrollbarPointer === null && (!gesture || performance.now() > gesture.validUntil))
        )
          return;
        const direction = delta < 0 ? 'next' : 'previous';
        if (
          scrollbarPointer !== null ||
          gesture?.direction === null ||
          gesture?.direction === direction
        )
          loadNearEdge(direction);
      },
      options,
    );
  }

  disconnect(): void {
    cancelAnimationFrame(this.fillFrame);
    this.gestureListeners?.abort();
    this.gestureListeners = null;
    this.observer?.disconnect();
    this.observer = null;
  }
}
