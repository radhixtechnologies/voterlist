import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  loadAuthSession,
  loginMobile,
  logoutMobile,
  setUnauthorizedHandler,
} from '../services/apiClient';
import { clearLocalDatabase } from '../db/localDb';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const session = await loadAuthSession();
        if (mounted && session.token && session.user) {
          setToken(session.token);
          setUser(session.user);
        }
      } finally {
        if (mounted) setLoading(false);
      }
    })();

    setUnauthorizedHandler(() => {
      setToken(null);
      setUser(null);
    });

    return () => {
      mounted = false;
      setUnauthorizedHandler(null);
    };
  }, []);

  async function signIn({ identifier, password }) {
    const res = await loginMobile({ identifier, password });
    setToken(res.token);
    setUser(res.user);
    return res;
  }

  async function signOut({ wipeLocalData = false } = {}) {
    await logoutMobile();
    if (wipeLocalData) {
      await clearLocalDatabase();
    }
    setToken(null);
    setUser(null);
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        loading,
        isAuthenticated: Boolean(token && user),
        signIn,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
