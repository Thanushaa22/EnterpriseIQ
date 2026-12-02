import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { onAuthStateChanged, signInWithPopup, signOut as firebaseSignOut } from 'firebase/auth';
import {
  fetchCurrentUserApi,
  loginAccountApi,
  logoutAccountApi,
  refreshSessionApi,
  registerAccountApi,
  syncFirebaseSessionApi,
  type AuthContextPayload,
} from '../api/auth.api';
import { setAccessToken } from '../api/client';
import {
  auth,
  clearGoogleDriveAccessToken,
  googleAuthProvider,
} from '../lib/firebase';

interface AuthContextValue {
  session: AuthContextPayload | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  signInWithGoogle: (options?: {
    organizationName?: string;
    organizationSlug?: string;
    inviteToken?: string;
  }) => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  registerWithEmail: (payload: {
    email: string;
    password: string;
    fullName: string;
    organizationName?: string;
    organizationSlug?: string;
    department?: string;
    jobTitle?: string;
    inviteToken?: string;
  }) => Promise<void>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  hasPermission: (resource: string, action: string) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<AuthContextPayload | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  // Kept strictly in memory (never localStorage or sessionStorage)
  const refreshTokenRef = useRef<string | null>(null);
  const refreshTimerRef = useRef<number | null>(null);
  const authMethodRef = useRef<'jwt' | 'firebase' | null>(null);

  const clearRefreshTimer = () => {
    if (refreshTimerRef.current !== null) {
      window.clearTimeout(refreshTimerRef.current);
      refreshTimerRef.current = null;
    }
  };

  const scheduleJwtRefresh = useCallback((expiresInSeconds: number) => {
    clearRefreshTimer();
    const delayMs = Math.max(30_000, (expiresInSeconds - 90) * 1000);
    refreshTimerRef.current = window.setTimeout(async () => {
      const currentRefresh = refreshTokenRef.current;
      if (!currentRefresh || authMethodRef.current !== 'jwt') return;
      try {
        const refreshed = await refreshSessionApi(currentRefresh);
        setAccessToken(refreshed.tokens.accessToken);
        refreshTokenRef.current = refreshed.tokens.refreshToken;
        setSession({
          user: refreshed.user,
          organization: refreshed.organization,
          role: refreshed.role,
          permissions: refreshed.permissions,
          authMethod: 'jwt',
        });
        scheduleJwtRefresh(refreshed.tokens.expiresIn);
      } catch {
        setAccessToken(null);
        refreshTokenRef.current = null;
        authMethodRef.current = null;
        setSession(null);
      }
    }, delayMs);
  }, []);

  // Hydrate Google SSO session if Firebase already has an active user
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      // Do not overwrite an active local JWT session
      if (authMethodRef.current === 'jwt') {
        setIsLoading(false);
        return;
      }

      if (!firebaseUser) {
        setAccessToken(null);
        authMethodRef.current = null;
        setSession(null);
        setIsLoading(false);
        return;
      }

      try {
        const idToken = await firebaseUser.getIdToken();
        setAccessToken(idToken);
        const context = await syncFirebaseSessionApi(idToken);
        authMethodRef.current = 'firebase';
        setSession(context);
      } catch (error) {
        console.error('[Auth] Failed to hydrate Firebase session:', error);
        setAccessToken(null);
        authMethodRef.current = null;
        setSession(null);
      } finally {
        setIsLoading(false);
      }
    });

    return () => {
      unsubscribe();
      clearRefreshTimer();
    };
  }, []);

  // Periodically refresh Firebase ID token in memory while signed in via Google SSO
  useEffect(() => {
    if (session?.authMethod !== 'firebase') return;
    const interval = window.setInterval(async () => {
      const currentUser = auth.currentUser;
      if (!currentUser) return;
      try {
        const freshToken = await currentUser.getIdToken(true);
        setAccessToken(freshToken);
      } catch {
        // Ignore transient token refresh failures until next request
      }
    }, 45 * 60 * 1000);

    return () => window.clearInterval(interval);
  }, [session?.authMethod]);

  const signInWithGoogle = useCallback(
    async (options?: {
      organizationName?: string;
      organizationSlug?: string;
      inviteToken?: string;
    }) => {
      clearRefreshTimer();
      refreshTokenRef.current = null;
      const result = await signInWithPopup(auth, googleAuthProvider);
      const idToken = await result.user.getIdToken();
      setAccessToken(idToken);
      const context = await syncFirebaseSessionApi(idToken, options);
      authMethodRef.current = 'firebase';
      setSession(context);
    },
    [],
  );

  const signInWithEmail = useCallback(
    async (email: string, password: string) => {
      const response = await loginAccountApi({ email, password });
      setAccessToken(response.tokens.accessToken);
      refreshTokenRef.current = response.tokens.refreshToken;
      authMethodRef.current = 'jwt';
      setSession({
        user: response.user,
        organization: response.organization,
        role: response.role,
        permissions: response.permissions,
        authMethod: 'jwt',
      });
      scheduleJwtRefresh(response.tokens.expiresIn);
    },
    [scheduleJwtRefresh],
  );

  const registerWithEmail = useCallback(
    async (payload: {
      email: string;
      password: string;
      fullName: string;
      organizationName?: string;
      organizationSlug?: string;
      department?: string;
      jobTitle?: string;
      inviteToken?: string;
    }) => {
      const response = await registerAccountApi(payload);
      setAccessToken(response.tokens.accessToken);
      refreshTokenRef.current = response.tokens.refreshToken;
      authMethodRef.current = 'jwt';
      setSession({
        user: response.user,
        organization: response.organization,
        role: response.role,
        permissions: response.permissions,
        authMethod: 'jwt',
      });
      scheduleJwtRefresh(response.tokens.expiresIn);
    },
    [scheduleJwtRefresh],
  );

  const signOut = useCallback(async () => {
    clearRefreshTimer();
    clearGoogleDriveAccessToken();
    try {
      await logoutAccountApi();
    } catch {
      // Proceed with client sign-out even if token already expired
    }
    if (auth.currentUser) {
      await firebaseSignOut(auth);
    }
    setAccessToken(null);
    refreshTokenRef.current = null;
    authMethodRef.current = null;
    setSession(null);
  }, []);

  const refreshProfile = useCallback(async () => {
    const context = await fetchCurrentUserApi();
    setSession(context);
  }, []);

  const hasPermission = useCallback(
    (resource: string, action: string) => {
      if (!session) return false;
      return (
        session.permissions.includes(`${resource}:${action}`) ||
        session.permissions.includes(`${resource}:manage`)
      );
    },
    [session],
  );

  return (
    <AuthContext.Provider
      value={{
        session,
        isLoading,
        isAuthenticated: Boolean(session),
        signInWithGoogle,
        signInWithEmail,
        registerWithEmail,
        signOut,
        refreshProfile,
        hasPermission,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
