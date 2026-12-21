import { ApiError } from '@/api/ApiResponse.ts';
import { Signal, batchSignals } from '@/reactive/Signal.ts';

export type PageDirection = 'previous' | 'next';
type PageRequest = PageDirection | 'refresh';

interface Page<T, Cursor> {
  items: T[];
  next: Cursor | null;
  previous?: Cursor | null;
}

interface LoadedWindow<T, Cursor> {
  pages: Page<T, Cursor>[];
  cursors: (Cursor | null)[];
}

export interface WindowPosition<Cursor> {
  cursor: Cursor | null;
  pageCount: number;
  atLatest: boolean;
}

export interface WindowReplay<T, Cursor> {
  cursor: Cursor | null;
  pageCount: number;
  anchor?: string;
  fallback?: Cursor;
  reconcile?: (item: T) => T;
}

export interface PaginationState {
  previous: boolean;
  next: boolean;
  pending: PageRequest | 'latest' | null;
  error: PageRequest | null;
}

const WINDOW_SIZE = 3;

/** Хранит до трёх соседних страниц и курсоры для обратной прокрутки. */
export class PagedWindow<T extends { id: string }, Cursor> {
  readonly items = new Signal<T[]>([]);
  readonly state = new Signal<PaginationState>({
    previous: false,
    next: false,
    pending: null,
    error: null,
  });

  private pages: Page<T, Cursor>[] = [];
  private readonly pageCursors = new WeakMap<Page<T, Cursor>, Cursor | null>();
  private cursors: (Cursor | null)[] = [null];
  private first = 0;
  private version = 0;

  constructor(
    private readonly fetchPage: (cursor: Cursor | null) => Promise<Page<T, Cursor> | ApiError>,
  ) {}

  reset(cursor: Cursor | null = null): void {
    this.version += 1;
    this.pages = [];
    this.cursors = [cursor];
    this.first = 0;
    this.publish(null);
  }

  windowPosition(): WindowPosition<Cursor> | undefined {
    const first = this.pages[0];
    if (!first) return;
    return {
      cursor: this.pageCursors.get(first) ?? null,
      pageCount: this.pages.length,
      atLatest: !this.state.value.previous,
    };
  }

  /** Заменяет окно первой страницей после успешной загрузки. */
  async loadLatest(): Promise<ApiError | void> {
    const state = this.state.value;
    const version = ++this.version;
    this.state.value = { ...state, pending: 'latest', error: null };
    const page = await this.fetchPage(null);
    if (version !== this.version) return;
    if (page instanceof ApiError) {
      this.state.value = { ...state, pending: null };
      return page;
    }

    this.pages = [page];
    this.pageCursors.set(page, null);
    this.cursors = [null];
    this.first = 0;
    this.publish(null);
  }

  async load(request: PageRequest, replay?: WindowReplay<T, Cursor>): Promise<ApiError | void> {
    const state = this.state.value;
    if (state.pending) return;
    if ((request === 'previous' && !state.previous) || (request === 'next' && !state.next)) return;

    const version = this.version;
    const first = this.pages[0];
    const last = this.pages[this.pages.length - 1];
    const linked = first?.previous !== undefined;
    let index = this.first;
    if (request === 'previous' && !linked) index -= 1;
    if (request === 'next' && !linked) index += this.pages.length;

    const rebuild = request === 'refresh' || (request === 'previous' && !linked && index === 0);
    const count = rebuild
      ? Math.min(WINDOW_SIZE, replay?.pageCount ?? (this.pages.length || 1))
      : 1;
    let cursor = this.cursors[index];
    if (request === 'next') cursor = last.next;
    if (request === 'previous' && linked) cursor = first.previous!;
    if (request === 'refresh' && linked) cursor = null;
    if (replay) cursor = replay.cursor;
    this.state.value = { ...state, pending: request, error: null };

    let loaded = await this.fetchWindow(cursor, count, version);
    if (!loaded || version !== this.version) return;

    const fallback = replay?.fallback;
    const anchor = replay?.anchor;
    if (
      !(loaded instanceof ApiError) &&
      fallback &&
      anchor &&
      !loaded.pages.some((page) => page.items.some(({ id }) => id === anchor))
    ) {
      loaded = await this.fetchWindow(fallback, count, version);
      if (!loaded || version !== this.version) return;
    }
    if (loaded instanceof ApiError) {
      this.state.value = { ...state, error: request };
      return loaded;
    }

    const { cursors } = loaded;
    const reconcile = replay?.reconcile;
    const pages = reconcile
      ? loaded.pages.map((page) => ({ ...page, items: page.items.map(reconcile) }))
      : loaded.pages;
    if (version !== this.version) return;
    pages.forEach((page, offset) => this.pageCursors.set(page, cursors[offset]));

    if (!linked) this.cursors.splice(index, cursors.length, ...cursors);
    if (rebuild) {
      this.first = index;
      this.pages = pages;
      this.cursors.length = index + pages.length;
    } else if (request === 'previous') {
      this.first = index;
      if (linked && !pages[0].items.length) {
        first.previous = null;
      } else {
        this.pages.unshift(pages[0]);
        if (this.pages.length > WINDOW_SIZE) this.pages.pop();
      }
    } else if (pages[0].items.length || pages[0].next !== null) {
      this.pages.push(pages[0]);
      if (this.pages.length > WINDOW_SIZE) {
        this.pages.shift();
        if (!linked) this.first += 1;
      }
    } else {
      last.next = null;
    }

    this.publish(null);
  }

  prependRecent(
    items: T[],
    pageSize: number,
    olderCursor: (item: T) => Cursor,
    newerCursor: (item: T) => Cursor,
  ): void {
    if (
      this.state.value.previous ||
      this.state.value.pending ||
      !this.pages.length ||
      !items.length
    )
      return;
    const known = new Set(this.items.value.map((item) => item.id));
    const additions = items.filter((item) => {
      if (known.has(item.id)) return false;
      known.add(item.id);
      return true;
    });
    if (!additions.length) return;

    const all = additions.concat(this.items.value);
    const capacity = WINDOW_SIZE * pageSize;
    this.pages = [];
    this.cursors = [null];
    for (let offset = 0; offset < Math.min(all.length, capacity); offset += pageSize) {
      const page = all.slice(offset, offset + pageSize);
      const hasNext = offset + page.length < all.length || this.state.value.next;
      const next = hasNext ? olderCursor(page[page.length - 1]) : null;
      const previous = offset > 0 ? newerCursor(page[0]) : null;
      const current = { items: page, next, previous };
      this.pages.push(current);
      this.pageCursors.set(current, offset > 0 ? olderCursor(all[offset - 1]) : null);
      this.cursors.push(next);
    }
    this.publish(this.state.value.error);
  }

  updateItems(update: (item: T) => T | null): void {
    for (const page of this.pages) {
      page.items = page.items.map(update).filter((item): item is T => item !== null);
    }
    batchSignals(() => this.publishItems());
  }

  private async fetchWindow(
    start: Cursor | null,
    count: number,
    version: number,
  ): Promise<LoadedWindow<T, Cursor> | ApiError | undefined> {
    const pages: Page<T, Cursor>[] = [];
    const cursors: (Cursor | null)[] = [];
    let cursor = start;
    for (let offset = 0; offset < count; offset += 1) {
      if (version !== this.version) return;
      const page = await this.fetchPage(cursor);
      if (version !== this.version) return;
      if (page instanceof ApiError) return page;
      pages.push(page);
      cursors.push(cursor);
      if (page.next === null) break;
      cursor = page.next;
    }
    return { pages, cursors };
  }

  private publishItems(): void {
    const items = [
      ...new Map(this.pages.flatMap((page) => page.items).map((item) => [item.id, item])).values(),
    ];
    const current = this.items.value;
    if (items.length !== current.length || items.some((item, index) => item !== current[index])) {
      this.items.value = items;
    }
  }

  private publish(error: PageRequest | null): void {
    batchSignals(() => {
      this.publishItems();
      const previous =
        this.pages[0]?.previous !== undefined ? this.pages[0].previous !== null : this.first > 0;
      const next = this.pages.length > 0 && this.pages[this.pages.length - 1].next !== null;
      const state = this.state.value;
      if (
        state.previous !== previous ||
        state.next !== next ||
        state.pending !== null ||
        state.error !== error
      )
        this.state.value = { previous, next, pending: null, error };
    });
  }
}
