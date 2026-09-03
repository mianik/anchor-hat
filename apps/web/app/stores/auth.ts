import { defineStore } from 'pinia';

export interface AuthUser {
  id: string;
  email: string;
  name: string | null;
  workspaceId: string;
  workspaceName: string;
  /**
   * Super admin: the automation tool (dashboard, projects, prospecting, Site Finder, outreach)
   * plus marketplace moderation. Platform-wide, not a workspace role, and granted by hand —
   * signing up never sets it. Regular users get the marketplace and nothing else.
   */
  isPlatformAdmin?: boolean;
  /** False right after signup until the emailed code is confirmed — see verify-email.vue and
   * server/middleware/require-verified-email.ts, which blocks everything else until this flips. */
  emailVerified: boolean;
}

interface ApiError {
  data?: { statusMessage?: string };
  statusMessage?: string;
}

function errorMessage(err: unknown, fallback: string): string {
  const e = err as ApiError;
  return e?.data?.statusMessage || e?.statusMessage || fallback;
}

/**
 * Real session state, backed by httpOnly cookies the server sets (see
 * server/utils/session.ts) — this store never touches a token directly, it just asks
 * /api/v1/auth/me who the cookies belong to. `initialized` gates that check to once per app
 * load; after login/signup/logout the actions below update `user` directly instead of
 * re-fetching.
 */
export const useAuthStore = defineStore('auth', {
  state: () => ({
    user: null as AuthUser | null,
    initialized: false,
  }),
  getters: {
    isAuthenticated: (state) => state.user !== null,
    /** Defaults to false on anything unexpected — the closed door is the safe default. */
    isSuperAdmin: (state) => state.user?.isPlatformAdmin === true,
    isEmailVerified: (state) => state.user?.emailVerified === true,
  },
  actions: {
    /** SSR-safe: uses useRequestFetch() so the incoming request's cookies are forwarded to
     * our own /api/v1/auth/me route during server rendering. */
    async fetchMe() {
      if (this.initialized) return;
      const requestFetch = import.meta.server ? useRequestFetch() : $fetch;
      try {
        this.user = await requestFetch('/api/v1/auth/me') as AuthUser;
      } catch {
        this.user = null;
      } finally {
        this.initialized = true;
      }
    },

    async login(email: string, password: string) {
      try {
        this.user = await $fetch('/api/v1/auth/login', { method: 'POST', body: { email, password } }) as AuthUser;
        this.initialized = true;
      } catch (err) {
        throw new Error(errorMessage(err, 'Login failed.'));
      }
    },

    async signup(email: string, password: string, name: string, workspaceName: string) {
      try {
        this.user = await $fetch('/api/v1/auth/signup', {
          method: 'POST',
          body: { email, password, name, workspaceName },
        }) as AuthUser;
        this.initialized = true;
      } catch (err) {
        throw new Error(errorMessage(err, 'Sign up failed.'));
      }
    },

    async verifyEmail(code: string) {
      try {
        this.user = await $fetch('/api/v1/auth/verify-email', { method: 'POST', body: { code } }) as AuthUser;
      } catch (err) {
        throw new Error(errorMessage(err, 'Verification failed.'));
      }
    },

    async resendVerification() {
      try {
        await $fetch('/api/v1/auth/resend-verification', { method: 'POST' });
      } catch (err) {
        throw new Error(errorMessage(err, 'Could not resend the code.'));
      }
    },

    async logout() {
      await $fetch('/api/v1/auth/logout', { method: 'POST' }).catch(() => {});
      this.user = null;
      this.initialized = true;
    },

    async forgotPassword(email: string): Promise<{ devResetUrl?: string }> {
      return await $fetch('/api/v1/auth/forgot-password', { method: 'POST', body: { email } });
    },

    async resetPassword(token: string, password: string) {
      try {
        await $fetch('/api/v1/auth/reset-password', { method: 'POST', body: { token, password } });
      } catch (err) {
        throw new Error(errorMessage(err, 'Password reset failed.'));
      }
    },
  },
});
