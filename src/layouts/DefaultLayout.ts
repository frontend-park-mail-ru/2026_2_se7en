import './DefaultLayout.scss';
import { BottomTabBar } from '@/components/core/BottomTabBar.ts';
import { PageEnter } from '@/helpers/EnterAnimation.ts';
import { Sidebar } from '@/components/core/Sidebar.js';

interface LayoutUpdateOptions {
  preserve?: (current: Element, next: Element) => Map<Element, Element>;
  dispose?: (element: Element) => void;
  updateChatList?: (current: Element, incoming: Element) => void;
}

/**
 * Базовый лейаут приложения с боковой панелью Sidebar
 * и мобильной нижней панелью навигации BottomTabBar.
 */
export class DefaultLayout {
  private readonly sidebar: Sidebar;
  private readonly bottomBar: BottomTabBar;

  constructor() {
    this.sidebar = new Sidebar();
    this.bottomBar = new BottomTabBar();
  }

  /**
   * Рендерит общий контейнер страницы.
   *
   * @param contentHtml HTML-строка контента конкретной страницы.
   * @returns Итоговая разметка страницы в лейауте.
   */
  render(contentHtml: string, modifier = ''): string {
    return `
      <div class="layout${modifier ? ` ${modifier}` : ''}">
        ${this.sidebar.render()}
        ${contentHtml}
        ${this.bottomBar.render()}
      </div>
    `;
  }

  static update(container: HTMLElement, html: string, options: LayoutUpdateOptions = {}): void {
    const current = container.querySelector<HTMLElement>(':scope > .layout');
    const sidebar = current?.querySelector(':scope > .sidebar');
    if (!current || !sidebar) {
      options.dispose?.(container);
      container.innerHTML = html;
      DefaultLayout.enterContent(container.querySelector(':scope > .layout'));
      return;
    }

    const template = document.createElement('template');
    template.innerHTML = html;
    const next = template.content.firstElementChild;
    const nextSidebar = next?.querySelector(':scope > .sidebar');
    if (!next || !nextSidebar) {
      options.dispose?.(container);
      container.replaceChildren(template.content);
      return;
    }

    current.className = next.className;
    const nextLinks = nextSidebar.querySelectorAll('.sidebar__nav-item');
    sidebar.querySelectorAll('.sidebar__nav-item').forEach((link, index) => {
      const active = nextLinks[index]?.hasAttribute('aria-current') ?? false;
      link.classList.toggle('sidebar__nav-item_active', active);
      if (active) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
    const avatar = sidebar.querySelector('.sidebar__avatar-letter');
    if (avatar)
      avatar.textContent = nextSidebar.querySelector('.sidebar__avatar-letter')?.textContent ?? '';

    const chatPanel = current.querySelector(':scope > .chat-panel');
    const nextChatPanel = next.querySelector(':scope > .chat-panel');
    const keepChatPanel = chatPanel && nextChatPanel;
    if (keepChatPanel) {
      const previousChildren = [...chatPanel.children];
      const nextChildren = [...nextChatPanel.children];
      for (const child of previousChildren) {
        if (!nextChildren.some((incoming) => incoming.className === child.className))
          child.remove();
      }
      for (const incoming of nextChildren) {
        const existing = previousChildren.find((child) => child.className === incoming.className);
        if (!existing) chatPanel.append(incoming);
        else if (!existing.isEqualNode(incoming)) {
          if (
            options.updateChatList &&
            incoming.hasAttribute('data-chat-list') &&
            existing.getAttribute('data-scroll-key') === incoming.getAttribute('data-scroll-key')
          )
            options.updateChatList(existing, incoming);
          else existing.replaceWith(incoming);
        }
      }
      nextChatPanel.remove();
    }

    const preserved = options.preserve?.(current, next) ?? new Map<Element, Element>();
    const keep = new Set<Node>([sidebar, ...preserved.values()]);
    if (keepChatPanel) keep.add(chatPanel);
    for (const node of [...current.childNodes]) {
      if (keep.has(node)) continue;
      if (node instanceof Element) options.dispose?.(node);
      node.remove();
    }
    nextSidebar.remove();
    let anchor = (keepChatPanel ? chatPanel : sidebar).nextSibling;
    for (const incoming of [...next.childNodes]) {
      const node = incoming instanceof Element ? (preserved.get(incoming) ?? incoming) : incoming;
      if (node !== anchor) {
        if (node.parentNode === current && typeof current.moveBefore === 'function')
          current.moveBefore(node, anchor);
        else current.insertBefore(node, anchor);
      }
      anchor = node.nextSibling;
    }
    DefaultLayout.enterContent(current);
  }

  /** Появление содержимого после перехода между экранами. */
  private static enterContent(layout: HTMLElement | null): void {
    layout
      ?.querySelectorAll<HTMLElement>(':scope > :not(.sidebar):not(.bottom-bar)')
      .forEach((node) => PageEnter.apply(node));
  }

  bindEvents(): void {
    this.sidebar.bindEvents();
    this.bottomBar.bindEvents();
  }

  unmount(): void {
    this.sidebar.unbindEvents();
    this.bottomBar.unbindEvents();
  }
}
