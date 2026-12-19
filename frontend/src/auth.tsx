import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { ApiError, SESSION_EXPIRED_EVENT, api, post, type Agency, type User } from "./api";

interface AuthState {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<User>;
  demoLogin: (role: Agency) => Promise<User>;
  signup: (name: string, email: string, password: string, agency: Agency) => Promise<User>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const r = await api<{ user: User }>("/api/auth/me");
      setUser(r.user);
    } catch (e) {
      if (!(e instanceof ApiError) || e.status !== 401) console.warn("auth check failed", e);
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // A 401 on any signed-in request means the server no longer knows this session: stop acting signed in.
  useEffect(() => {
    const onExpired = () => setUser(null);
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired);
  }, []);

  const login = async (email: string, password: string) => {
    const r = await post<{ user: User }>("/api/auth/login", { email, password });
    setUser(r.user);
    return r.user;
  };
  /** Public demo only: one-click session for the seeded demo account of a workspace (no password). */
  const demoLogin = async (role: Agency) => {
    const r = await post<{ user: User }>("/api/auth/demo-login", { role });
    setUser(r.user);
    return r.user;
  };
  const signup = async (name: string, email: string, password: string, agency: Agency) => {
    const r = await post<{ user: User }>("/api/auth/signup", { name, email, password, agency });
    setUser(r.user);
    return r.user;
  };
  const logout = async () => {
    try {
      await post("/api/auth/logout");
    } finally {
      setUser(null);
    }
  };

  return <AuthContext.Provider value={{ user, loading, login, demoLogin, signup, logout, refresh }}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth outside AuthProvider");
  return ctx;
}

export const PORTAL_PATH: Record<Agency, string> = {
  BRIDGER_OPS: "/ops",
  KWIRS: "/portal/kwirs",
  VIO: "/portal/vio",
  FRSC: "/portal/frsc",
};

export const AGENCY_TITLE: Record<Agency, string> = {
  BRIDGER_OPS: "Bridger Operations",
  KWIRS: "KW-IRS portal",
  VIO: "VIO portal",
  FRSC: "FRSC portal",
};
