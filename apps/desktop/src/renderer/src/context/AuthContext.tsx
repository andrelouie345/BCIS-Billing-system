import React, { createContext, useContext, useState } from 'react';
import { UserProfile, PermissionKey } from '@bcis/shared';

interface AuthContextType {
  user: UserProfile | null;
  token: string | null;
  isAuthenticated: boolean;
  isLocked: boolean;
  login: (token: string, user: UserProfile) => void;
  logout: () => Promise<void>;
  lockScreen: () => void;
  unlockScreen: () => void;
  hasPermission: (permission: PermissionKey) => boolean;
  hasRole: (role: string) => boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode; apiBaseUrl: string }> = ({
  children,
  apiBaseUrl,
}) => {
  const [user, setUser] = useState<UserProfile | null>(() => {
    const saved = localStorage.getItem('bcis_user');
    return saved ? JSON.parse(saved) : null;
  });

  const [token, setToken] = useState<string | null>(() => {
    return localStorage.getItem('bcis_token');
  });

  const [isLocked, setIsLocked] = useState<boolean>(() => {
    return localStorage.getItem('bcis_locked') === 'true';
  });

  const login = (newToken: string, newUser: UserProfile) => {
    setToken(newToken);
    setUser(newUser);
    setIsLocked(false);
    localStorage.setItem('bcis_token', newToken);
    localStorage.setItem('bcis_user', JSON.stringify(newUser));
    localStorage.removeItem('bcis_locked');
  };

  const logout = async () => {
    if (token) {
      try {
        await fetch(`${apiBaseUrl}/auth/logout`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });
      } catch (err) {
        console.error('Logout error:', err);
      }
    }
    setToken(null);
    setUser(null);
    setIsLocked(false);
    localStorage.removeItem('bcis_token');
    localStorage.removeItem('bcis_user');
    localStorage.removeItem('bcis_locked');
  };

  const lockScreen = () => {
    setIsLocked(true);
    localStorage.setItem('bcis_locked', 'true');
  };

  const unlockScreen = () => {
    setIsLocked(false);
    localStorage.removeItem('bcis_locked');
  };

  const hasPermission = (permission: PermissionKey): boolean => {
    if (!user) return false;
    if (user.roles.includes('SUPER_ADMIN')) return true;
    return user.permissions.includes(permission);
  };

  const hasRole = (role: string): boolean => {
    if (!user) return false;
    return user.roles.includes(role);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        isAuthenticated: !!token && !!user,
        isLocked,
        login,
        logout,
        lockScreen,
        unlockScreen,
        hasPermission,
        hasRole,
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
