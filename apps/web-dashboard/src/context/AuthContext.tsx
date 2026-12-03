import React, { createContext, useContext, useState, useEffect } from 'react';
import * as ApiContracts from '@accident-alarm/api-contracts';
import { api } from '../services/api';

interface AuthContextType {
  user: ApiContracts.UserProfile | null;
  loading: boolean;
  login: (email: string, pass: string) => Promise<void>;
  logout: () => Promise<void>;
  isAdmin: boolean;
  isDispatcher: boolean;
  isResponder: boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<ApiContracts.UserProfile | null>(null);
  const [loading, setLoading] = useState(true);

  // Any 401 on a signed-in request (logout elsewhere, suspension, expiry) returns to sign-in.
  useEffect(() => {
    api.onUnauthorized(() => setUser(null));
    return () => api.onUnauthorized(null);
  }, []);

  useEffect(() => {
    async function initAuth() {
      const token = api.getToken();
      if (token) {
        try {
          const profile = await api.getCurrentUser();
          if (profile.role === ApiContracts.UserRole.REPORTER) {
            api.clearSession();
          } else {
            setUser(profile);
          }
        } catch (err) {
          console.warn('Failed to restore session:', err);
          api.clearSession();
        }
      }
      setLoading(false);
    }
    initAuth();
  }, []);

  const login = async (email: string, pass: string) => {
    setLoading(true);
    try {
      const res = await api.login(email, pass);
      if (res.user.role === ApiContracts.UserRole.REPORTER) {
        api.clearSession();
        throw new Error('This dashboard is for emergency staff. Members of the public should use the AccidentAlarm mobile app.');
      }
      setUser(res.user);
    } finally {
      setLoading(false);
    }
  };

  const logout = async () => {
    await api.logout();
    setUser(null);
  };

  const isAdmin = user?.role === ApiContracts.UserRole.ADMIN;
  const isDispatcher = user?.role === ApiContracts.UserRole.DISPATCHER || isAdmin;
  const isResponder = user?.role === ApiContracts.UserRole.RESPONDER || isAdmin;

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        login,
        logout,
        isAdmin,
        isDispatcher,
        isResponder
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
