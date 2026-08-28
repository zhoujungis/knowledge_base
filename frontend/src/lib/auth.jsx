import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, getAccess, logoutLocal, onLogout, setTokens } from './api.jsx';

const AuthCtx = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [booting, setBooting] = useState(true);

  const loadMe = useCallback(async () => {
    try {
      const data = await api('/auth/me');
      setUser(data.user);
      return data.user;
    } catch { setUser(null); return null; }
  }, []);

  useEffect(() => {
    if (!getAccess()) { setBooting(false); return; }
    loadMe().finally(() => setBooting(false));
    const unsubscribe = onLogout(() => setUser(null));
    return unsubscribe;
  }, [loadMe]);

  const login = async (email, password) => {
    const data = await api('/auth/login', { method: 'POST', body: { email, password } });
    setTokens(data.access, data.refresh);
    setUser(data.user);
    return data.user;
  };
  const register = async (email, password, name) => {
    const data = await api('/auth/register', { method: 'POST', body: { email, password, name } });
    setTokens(data.access, data.refresh);
    setUser(data.user);
    return data.user;
  };
  const logout = async () => {
    try { await api('/auth/logout', { method: 'POST', body: {} }); } catch { /* ignore */ }
    logoutLocal(); setUser(null);
  };

  return <AuthCtx.Provider value={{ user, booting, login, register, logout, setUser, reload: loadMe }}>{children}</AuthCtx.Provider>;
}
export const useAuth = () => useContext(AuthCtx);
