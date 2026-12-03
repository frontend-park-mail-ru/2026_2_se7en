import { user } from '@/store/User.ts';
import type {
  ChannelDetailResponse,
  ChannelSubscriber,
  CreateChannelRequest,
  UpdateChannelRequest,
} from '@/api/channels/channels.types.ts';
import type { Chat, ChatMessage } from '@/api/chats/chats.types.ts';

/**
 * Формат мок-канала: mutable-состояние, которое читают и меняют
 * имитации API-запросов в ChannelsApi.
 */
interface MockChannelPost {
  id: string;
  content: string;
  views: number;
  createdAt: string;
  comments?: ChatMessage[];
}

interface MockChannel {
  id: string;
  name: string;
  description: string;
  iconUrl?: string | null;
  slug: string;
  subscribers: number;
  isPublic: boolean;
  publishPolicy: 'creator' | 'subscribers';
  commentsEnabled: boolean;
  isCreator: boolean;
  isSubscribed: boolean;
  isMuted: boolean;
  unreadCount: number;
  posts: MockChannelPost[];
}

/** Подписчики — общие для мок-каналов. */
const MOCK_SUBSCRIBERS: ChannelSubscriber[] = [
  { user_id: 'mock-1', name: 'Анна Морозова', initials: 'АМ', status: 'в сети' },
  { user_id: 'mock-2', name: 'Михаил Соколов', initials: 'МС', status: 'в сети' },
  { user_id: 'mock-3', name: 'Никита Волков', initials: 'НВ', status: 'был недавно' },
  { user_id: 'mock-4', name: 'Тимур Сулейманов', initials: 'ТС', status: 'был недавно' },
];

const todayAt = (hours: number, minutes: number): string => {
  const date = new Date();
  date.setHours(hours, minutes, 0, 0);
  return date.toISOString();
};

const MOCK_CHANNELS: MockChannel[] = [
  {
    id: 'channel-1',
    name: 'Городские события',
    description: 'Новости, события и места города.',
    slug: 'gorodskie-sobytiya',
    subscribers: 18_420,
    isPublic: true,
    publishPolicy: 'creator',
    commentsEnabled: true,
    isCreator: true,
    isSubscribed: true,
    isMuted: false,
    unreadCount: 0,
    posts: [
      {
        id: 'channel-1-post-1',
        content: 'Подборка событий на выходные уже готова. Сохраняйте себе план ✨',
        views: 1200,
        createdAt: todayAt(9, 56),
        comments: [
          {
            id: 'channel-1-post-1-comment-1',
            user_id: 'mock-1',
            chat_id: 'channel-1',
            reply_to: { id: 'channel-1-post-1' },
            content: 'Спасибо, как раз выбирали, куда сходить!',
            type: 'text',
            is_edited: false,
            is_read: true,
            is_deleted: false,
            deleted_for_me: false,
            author: { user_id: 'mock-1', nickname: 'anna', first_name: 'Анна' },
            created_at: todayAt(10, 4),
            updated_at: todayAt(10, 4),
          },
        ],
      },
    ],
  },
  {
    id: 'channel-2',
    name: 'Городской транспорт',
    description: 'Маршруты, изменения расписания и новости транспорта.',
    slug: 'gorodskoy-transport',
    subscribers: 5230,
    isPublic: true,
    publishPolicy: 'creator',
    commentsEnabled: true,
    isCreator: false,
    isSubscribed: true,
    isMuted: false,
    unreadCount: 2,
    posts: [
      {
        id: 'channel-2-post-1',
        content: 'Новые маршруты с понедельника: добавили ночные автобусы.',
        views: 3400,
        createdAt: todayAt(11, 6),
        comments: [
          {
            id: 'channel-2-post-1-comment-1',
            user_id: 'mock-2',
            chat_id: 'channel-2',
            reply_to: { id: 'channel-2-post-1' },
            content: 'Отличная новость. На каких остановках они будут?',
            type: 'text',
            is_edited: false,
            is_read: true,
            is_deleted: false,
            deleted_for_me: false,
            author: { user_id: 'mock-2', nickname: 'mikhail', first_name: 'Михаил' },
            created_at: todayAt(11, 18),
            updated_at: todayAt(11, 18),
          },
        ],
      },
    ],
  },
  {
    id: 'channel-3',
    name: 'Афиша выходных',
    description: 'Куда пойти в городе на выходных.',
    slug: 'afisha-vyhodnyh',
    subscribers: 980,
    isPublic: true,
    publishPolicy: 'creator',
    commentsEnabled: true,
    isCreator: false,
    isSubscribed: true,
    isMuted: false,
    unreadCount: 1,
    posts: [
      {
        id: 'channel-3-post-1',
        content: 'Суббота: концерт в парке, вход свободный.',
        views: 460,
        createdAt: todayAt(10, 48),
      },
    ],
  },
  {
    id: 'channel-4',
    name: 'Места рядом',
    description: 'Сохраняем лучшие кофени, парки и смотровые площадки.',
    slug: 'mesta-ryadom',
    subscribers: 4310,
    isPublic: true,
    publishPolicy: 'creator',
    commentsEnabled: true,
    isCreator: false,
    isSubscribed: false,
    isMuted: false,
    unreadCount: 0,
    posts: [
      {
        id: 'channel-4-post-1',
        content: 'Сохранили лучшие кофейни города в подборке ниже.',
        views: 880,
        createdAt: todayAt(18, 20),
      },
    ],
  },
];

/** Находит мок-канал по id. */
export function findMockChannel(id: string): MockChannel | undefined {
  return MOCK_CHANNELS.find((channel) => channel.id === id);
}

/** Все каналы. */
export function allMockChannels(): MockChannel[] {
  return MOCK_CHANNELS;
}

/** Приводит мок-канал к формату чата для списка. */
export function toMockChannelChat(channel: MockChannel): Chat {
  const lastPost = channel.posts[channel.posts.length - 1];

  return {
    id: channel.id,
    type: 'channel',
    name: channel.name,
    description: channel.description,
    icon_url: channel.iconUrl ?? null,
    members_count: channel.subscribers,
    unread_count: channel.isSubscribed ? channel.unreadCount : 0,
    last_message: lastPost ? { content: lastPost.content, created_at: lastPost.createdAt } : null,
  };
}

/** Детальный ответ по каналу с ролью пользователя. */
export function toMockChannelDetail(channel: MockChannel): ChannelDetailResponse {
  return {
    chat: toMockChannelChat(channel),
    role: channel.isCreator ? 'creator' : channel.isSubscribed ? 'subscriber' : 'guest',
    is_subscribed: channel.isSubscribed,
    is_muted: channel.isMuted,
    is_public: channel.isPublic,
    publish_policy: channel.publishPolicy,
    comments_enabled: channel.commentsEnabled,
    link: `https://icq.com/c/${channel.slug}`,
  };
}

/** Подписчики канала. */
export function mockChannelSubscribers(): ChannelSubscriber[] {
  return MOCK_SUBSCRIBERS;
}

/** Текущий пользователь как подписчик (для удаления из канала). */
export function mockCurrentUserSubscriber(): ChannelSubscriber {
  const name = user.getName() || 'Вы';
  return {
    user_id: user.getId(),
    name,
    initials: name.slice(0, 2).toLocaleUpperCase('ru-RU'),
    status: 'в сети',
  };
}

/** Создаёт новый канал из запроса и возвращает его мок-запись. */
export function createMockChannel(payload: CreateChannelRequest): MockChannel {
  const nextNumber = MOCK_CHANNELS.length + 1;
  const channel: MockChannel = {
    id: `channel-${nextNumber}`,
    name: payload.name,
    description: payload.description ?? '',
    iconUrl: payload.icon_url ?? null,
    slug:
      payload.name
        .toLowerCase()
        .replace(/[^a-zа-яё0-9]+/gi, '-')
        .replace(/^-+|-+$/g, '') || `kanal-${nextNumber}`,
    subscribers: 1,
    isPublic: payload.is_public,
    publishPolicy: payload.publish_policy,
    commentsEnabled: payload.comments_enabled,
    isCreator: true,
    isSubscribed: true,
    isMuted: false,
    unreadCount: 0,
    posts: [],
  };
  MOCK_CHANNELS.push(channel);
  return channel;
}

/** Обновляет мок-канал из запроса редактирования. */
export function updateMockChannel(channel: MockChannel, payload: UpdateChannelRequest): void {
  channel.name = payload.name;
  channel.description = payload.description ?? '';
  channel.iconUrl = payload.icon_url ?? null;
  channel.isPublic = payload.is_public;
  channel.publishPolicy = payload.publish_policy;
  channel.commentsEnabled = payload.comments_enabled;
}

/** Удаляет мок-канал из списка. */
export function removeMockChannel(id: string): void {
  const index = MOCK_CHANNELS.findIndex((channel) => channel.id === id);
  if (index >= 0) {
    MOCK_CHANNELS.splice(index, 1);
  }
}
