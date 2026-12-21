import './styles/base.scss';
import './styles/theme.scss';
import { ChatsPage } from '@/pages/ChatsPage/ChatsPage.ts';
import { ContactsPage } from '@/pages/ContactsPage/ContactsPage.ts';
import { LoginPage } from '@/pages/LoginPage/LoginPage.ts';
import { ProfilePage } from '@/pages/ProfilePage/ProfilePage.ts';
import { ROUTES } from '@/constants/Routes.ts';
import { RegisterPage } from '@/pages/RegisterPage/RegisterPage.ts';
import { UserProfilePage } from '@/pages/UserProfilePage/UserProfilePage';
import { UsersPage } from '@/pages/UsersPage/UsersPage.ts';
import { bindAvatarFallbacks } from '@/components/core/AvatarImage';
import { bindProfileAvatarViewer } from '@/components/profile/ProfileAvatar';
import { bindTooltips } from '@/components/core/Tooltip.ts';
import { chatSocket } from '@/api/ws/WebSocketApi.ts';
import { eventBus } from '@/helpers/EventBus.ts';
import { initChatNotifications } from '@/components/chat/ChatNotifications.ts';
import { initNotificationSettings } from '@/helpers/NotificationSettings.ts';
import { initTheme } from '@/helpers/Theme.ts';
import { router } from '@/helpers/Router.ts';
import { user } from '@/store/User';

router.setAuthCheck(() => user.getIsAuth());

router
  .use(ROUTES.HOME, ChatsPage, { requiresAuth: true })
  .use(ROUTES.CHANNEL_PATTERN, ChatsPage, { requiresAuth: true })
  .use(ROUTES.CONTACTS, ContactsPage, { requiresAuth: true })
  .use(ROUTES.USERS, UsersPage, { requiresAuth: true })
  .use(ROUTES.LOGIN, LoginPage, { guestOnly: true })
  .use(ROUTES.REGISTER, RegisterPage, { guestOnly: true })
  .use(ROUTES.USER_PROFILE_PATTERN, UserProfilePage, { requiresAuth: true })
  .use(ROUTES.PROFILE_PATTERN, ProfilePage, { requiresAuth: true });

function initChats(): void {
  initChatNotifications();
  eventBus.on('user:login', () => chatSocket.connect());
  eventBus.on('user:logout', () => chatSocket.disconnect());
}

async function initApp() {
  initTheme();
  initNotificationSettings();
  bindProfileAvatarViewer();
  bindAvatarFallbacks();
  initChats();
  await user.updateCurrentUser();
  bindTooltips();
  router.start();

  // Service Worker в продакшене
  if ('serviceWorker' in navigator && import.meta.env.PROD) {
    navigator.serviceWorker.register('/sw.js');
  }
}

void initApp();
