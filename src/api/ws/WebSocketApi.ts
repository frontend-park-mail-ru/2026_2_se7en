import { batchSignals } from '@/reactive/Signal.ts';
import { debugError } from '@/helpers/DebugError.ts';
import { eventBus } from '@/helpers/EventBus.ts';
import {
  WS_RECONNECT_BASE_DELAY_MS,
  WS_RECONNECT_MAX_DELAY_MS,
  getWebSocketUrl,
} from './ws.constants.ts';
import type {
  WsClientAction,
  WsConnectedHandler,
  WsErrorHandler,
  WsEventHandler,
  WsServerEvent,
} from './ws.types.ts';

/** Управляет WebSocket-соединением, подписками и повторным подключением. */
export class WebSocketApi {
  private socket: WebSocket | null = null;
  private reconnectTimer: number | null = null;
  private reconnectAttempt = 0;
  private hasConnected = false;
  private stopped = true;
  private readonly subscriptions = new Set<string>();

  constructor(
    private readonly onEvent: WsEventHandler,
    private readonly onError: WsErrorHandler,
    private readonly onConnected?: WsConnectedHandler,
    private readonly onDisconnected?: () => void,
  ) {}

  isConnected(): boolean {
    return this.socket?.readyState === WebSocket.OPEN;
  }

  /** Открывает соединение, если оно ещё не открыто и не открывается. */
  connect(): void {
    this.stopped = false;

    if (
      this.socket?.readyState === WebSocket.OPEN ||
      this.socket?.readyState === WebSocket.CONNECTING
    ) {
      return;
    }

    window.clearTimeout(this.reconnectTimer ?? undefined);
    this.reconnectTimer = null;

    try {
      const socket = new WebSocket(getWebSocketUrl());
      this.socket = socket;

      socket.addEventListener('open', () => {
        if (this.socket !== socket) {
          return;
        }

        const reconnected = this.hasConnected || this.reconnectAttempt > 0;
        this.hasConnected = true;
        this.reconnectAttempt = 0;

        for (const chatId of this.subscriptions) {
          this.send({ type: 'subscribe', chat_id: chatId });
        }

        this.onConnected?.(reconnected);
      });

      socket.addEventListener('message', (event: MessageEvent) => {
        if (this.socket !== socket || typeof event.data !== 'string') {
          return;
        }

        try {
          const parsed: unknown = JSON.parse(event.data);
          if (
            !parsed ||
            typeof parsed !== 'object' ||
            !('type' in parsed) ||
            typeof parsed.type !== 'string'
          ) {
            return;
          }

          this.onEvent(parsed as WsServerEvent);
        } catch (error) {
          this.onError?.(error instanceof Error ? error : new Error('Invalid WebSocket event'));
        }
      });

      socket.addEventListener('error', (event) => {
        if (this.socket === socket) {
          this.onError?.(event);
        }
      });

      socket.addEventListener('close', () => {
        if (this.socket !== socket) {
          return;
        }

        this.socket = null;
        this.onDisconnected?.();
        if (!this.stopped) {
          this.scheduleReconnect();
        }
      });
    } catch (error) {
      this.onError?.(error instanceof Error ? error : new Error('WebSocket connection failed'));
      this.scheduleReconnect();
    }
  }

  /** Подписывает соединение на события указанного чата. */
  subscribe(chatId: string): void {
    if (this.subscriptions.has(chatId)) {
      return;
    }

    this.subscriptions.add(chatId);
    this.send({ type: 'subscribe', chat_id: chatId });
  }

  /** Удаляет подписку на события указанного чата. */
  unsubscribe(chatId: string): void {
    if (!this.subscriptions.delete(chatId)) {
      return;
    }

    this.send({ type: 'unsubscribe', chat_id: chatId });
  }

  unsubscribeAll(): void {
    for (const chatId of this.subscriptions) this.unsubscribe(chatId);
  }

  /** Отправляет действие серверу, если соединение открыто. */
  send(action: WsClientAction): boolean {
    if (this.socket?.readyState !== WebSocket.OPEN) {
      return false;
    }

    this.socket.send(JSON.stringify(action));
    return true;
  }

  /** Останавливает соединение и отменяет повторное подключение. */
  disconnect(): void {
    this.stopped = true;
    this.hasConnected = false;
    this.reconnectAttempt = 0;

    window.clearTimeout(this.reconnectTimer ?? undefined);
    this.reconnectTimer = null;

    const socket = this.socket;
    this.socket = null;
    socket?.close();
    if (socket) this.onDisconnected?.();
    this.subscriptions.clear();
  }

  /** Планирует повторное подключение с увеличивающейся задержкой. */
  private scheduleReconnect(): void {
    if (this.stopped || this.reconnectTimer != null) {
      return;
    }

    const delay = Math.min(
      WS_RECONNECT_BASE_DELAY_MS * 2 ** this.reconnectAttempt,
      WS_RECONNECT_MAX_DELAY_MS,
    );

    this.reconnectAttempt += 1;

    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }
}

export const chatSocket = new WebSocketApi(
  (event) => batchSignals(() => eventBus.emit('ws:event', event)),
  (error) => debugError('WebSocket: ' + String(error)),
  (reconnected) => {
    if (reconnected) eventBus.emit('ws:reconnected');
  },
  () => eventBus.emit('ws:disconnected'),
);
