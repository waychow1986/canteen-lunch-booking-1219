import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, type Me } from './api';

interface Session {
  me: Me | null;
  loading: boolean;
  setMe: (m: Me | null) => void;
  /** 按服务器时间（含测试时钟）推算的当前时刻 */
  nowMs: () => number;
  /** 用接口返回的 now 校准 */
  syncNow: (iso: string) => void;
  toast: (msg: string) => void;
}

const Ctx = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [me, setMeState] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const offset = useRef(0);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);

  const syncNow = useCallback((iso: string) => {
    offset.current = new Date(iso).getTime() - Date.now();
  }, []);
  const setMe = useCallback((m: Me | null) => {
    if (m) syncNow(m.now);
    setMeState(m);
  }, [syncNow]);
  const nowMs = useCallback(() => Date.now() + offset.current, []);
  const toast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setToastMsg(null), 2600);
  }, []);

  useEffect(() => {
    api<Me>('GET', '/api/me')
      .then(setMe)
      .catch(() => setMe(null))
      .finally(() => setLoading(false));
  }, [setMe]);

  const value = useMemo(() => ({ me, loading, setMe, nowMs, syncNow, toast }), [me, loading, setMe, nowMs, syncNow, toast]);
  return (
    <Ctx.Provider value={value}>
      {children}
      {toastMsg && <div className="toast" role="status">{toastMsg}</div>}
    </Ctx.Provider>
  );
}

export function useSession(): Session {
  const s = useContext(Ctx);
  if (!s) throw new Error('SessionProvider 缺失');
  return s;
}

export function homeOf(me: Me): string {
  return me.role === 'canteen' ? '/canteen/menu' : '/order';
}

/** 每隔 interval 毫秒重绘一次（倒计时用） */
export function useTick(interval = 30000): void {
  const [, set] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => set((x) => x + 1), interval);
    return () => window.clearInterval(id);
  }, [interval]);
}
