import { useCallback, useEffect, useMemo, useState } from 'react';
import type { PropsWithChildren } from 'react';
import { ApiError, getErrorMessage } from '@/api/client';
import {
  fetchCurrentUser,
  loginApi,
  logoutApi,
  type AuthUser,
  type LoginCredentials,
} from '@/api/auth.api';
import { AuthContext } from './AuthContext';
import type { AuthStatus } from './AuthContext';

export function AuthProvider({ children }: PropsWithChildren) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [error, setError] = useState<string | null>(null);

  const loadUser = useCallback(
    () =>
      fetchCurrentUser()
        .then((currentUser) => {
          setUser(currentUser);
          setError(null);
          setStatus('authenticated');
        })
        .catch((requestError: unknown) => {
          setUser(null);
          if (
            requestError instanceof ApiError &&
            requestError.status === 401
          ) {
            setError(null);
            setStatus('unauthenticated');
            return;
          }
          setError(
            getErrorMessage(
              requestError,
              'Could not check the current session.',
            ),
          );
          setStatus('error');
        }),
    [],
  );

  const refreshUser = useCallback(async () => {
    setStatus('loading');
    setError(null);
    await loadUser();
  }, [loadUser]);

  const signIn = useCallback(async (credentials: LoginCredentials) => {
    const signedInUser = await loginApi(credentials);
    setUser(signedInUser);
    setError(null);
    setStatus('authenticated');
    return signedInUser;
  }, []);

  // Ends the server session; the app goes back to the login screen even when
  // the request fails (e.g. the server is unreachable).
  const signOut = useCallback(async () => {
    try {
      await logoutApi();
    } catch {
      /* the session is dropped locally either way */
    }
    setUser(null);
    setError(null);
    setStatus('unauthenticated');
  }, []);

  useEffect(() => {
    void loadUser();
  }, [loadUser]);

  const value = useMemo(
    () => ({ user, status, error, signIn, refreshUser, signOut }),
    [user, status, error, signIn, refreshUser, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
