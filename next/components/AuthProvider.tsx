'use client';
// 로그인 상태와 프로필(이름·역할)을 모든 화면에 나눠 줍니다. 기존 config.js의 requireMember 역할.
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { sb } from '@/lib/supabase';

export type Profile = { display_name: string | null; role: 'pending' | 'member' | 'admin' | string };
type Auth = {
  loading: boolean;
  session: Session | null;
  profile: Profile | null;
  isMember: boolean;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<Auth | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);

  const load = useCallback(async (s: Session | null) => {
    setSession(s);
    if (!s) { setProfile(null); setLoading(false); return; }
    const { data } = await sb.from('profiles').select('display_name, role').eq('id', s.user.id).single();
    setProfile((data as Profile) ?? null);
    setLoading(false);
  }, []);

  useEffect(() => {
    sb.auth.getSession().then(({ data }) => load(data.session));
    // 콜백 안에서 Supabase를 바로 부르면 잠금이 걸릴 수 있어 다음 틱으로 미룸
    const { data: sub } = sb.auth.onAuthStateChange((ev, s) => {
      if (ev === 'SIGNED_IN' || ev === 'SIGNED_OUT' || ev === 'USER_UPDATED') setTimeout(() => load(s), 0);
    });
    return () => sub.subscription.unsubscribe();
  }, [load]);

  const signOut = useCallback(async () => { await sb.auth.signOut(); }, []);
  const isMember = !!profile && ['member', 'admin'].includes(profile.role);

  return <AuthContext.Provider value={{ loading, session, profile, isMember, signOut }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const a = useContext(AuthContext);
  if (!a) throw new Error('useAuth는 AuthProvider 안에서만 쓸 수 있습니다');
  return a;
}
