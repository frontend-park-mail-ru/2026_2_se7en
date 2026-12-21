import { CHAT_HISTORY_LIMIT } from './chats.constants.ts';
import type { WindowPosition } from '@/helpers/PagedWindow.ts';
import { eventBus } from '@/helpers/EventBus.ts';
import { user } from '@/store/User.ts';
import type { ChatMessage, MessageCursor } from '@/api/chats/chats.types.ts';

type HistoryWindow = WindowPosition<MessageCursor> & {
  snapshot?: { messages: ChatMessage[]; until: number };
};

const windows = new Map<string, HistoryWindow>();
let account = '';
let timer: number | undefined;

function clear(): void {
  windows.clear();
  window.clearTimeout(timer);
  account = '';
}

function expire(): void {
  window.clearTimeout(timer);
  let next = Infinity;
  for (const entry of windows.values()) {
    if (!entry.snapshot) continue;
    if (entry.snapshot.until <= Date.now()) delete entry.snapshot;
    else next = Math.min(next, entry.snapshot.until);
  }
  if (Number.isFinite(next)) timer = window.setTimeout(expire, next - Date.now());
}

export const historyWindows = {
  get(id: string): HistoryWindow | undefined {
    return user.getIsAuth() && account === user.getId() ? windows.get(id) : undefined;
  },
  set(id: string, entry: HistoryWindow): void {
    if (account !== user.getId()) clear();
    if (!user.getIsAuth() || !user.getId()) return;
    account = user.getId();
    windows.delete(id);
    windows.set(id, entry);
    if (windows.size > CHAT_HISTORY_LIMIT) {
      const oldest = windows.keys().next().value;
      if (oldest !== undefined) windows.delete(oldest);
    }
    expire();
  },
  delete(id: string): void {
    windows.delete(id);
  },
  invalidate(id: string): void {
    const entry = windows.get(id);
    if (entry) delete entry.snapshot;
  },
};

eventBus.on('user:login', clear);
eventBus.on('user:logout', clear);
eventBus.on('auth:unauthorized', clear);
eventBus.on('ws:disconnected', clear);
eventBus.on('ws:reconnected', clear);
window.addEventListener('offline', clear);
eventBus.on('chats:access-lost', ({ id }) => historyWindows.delete(id));
eventBus.on('ws:event', ({ type, payload }) => {
  if (
    !payload ||
    typeof payload !== 'object' ||
    !('chat_id' in payload) ||
    typeof payload.chat_id !== 'string'
  )
    return;
  if (type === 'chat.deleted') historyWindows.delete(payload.chat_id);
  else if (type.startsWith('chat.') || type.startsWith('message.') || type.startsWith('member.')) {
    historyWindows.invalidate(payload.chat_id);
  }
});
