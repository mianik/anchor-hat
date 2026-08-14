const PUBLIC_PATHS = new Set(['/login', '/signup', '/forgot-password', '/reset-password']);

export default defineNuxtRouteMiddleware(async (to) => {
  const auth = useAuthStore();
  await auth.fetchMe();

  if (!auth.isAuthenticated && !PUBLIC_PATHS.has(to.path)) {
    return navigateTo('/login');
  }
  if (auth.isAuthenticated && PUBLIC_PATHS.has(to.path)) {
    return navigateTo('/');
  }
});
