function classifyViewRoute({ pathname = '/', hasHomeWallpaper = false, hasHomeSplash = false, hasConversationView = false, hasMessages = false }) {
  const normalized = `/${String(pathname || '/').replace(/^\/+|\/+$/gu, '')}`;
  const isHomeRoute = normalized === '/' || normalized === '/home' || normalized === '/new';
  if (!isHomeRoute || hasConversationView || hasMessages) return 'chat';
  return hasHomeWallpaper || hasHomeSplash ? 'home' : 'chat';
}

export { classifyViewRoute };
