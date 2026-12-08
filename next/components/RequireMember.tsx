'use client';
// 회원(member·admin)만 보는 화면을 감쌉니다. 로그인 안 했거나 승인 전이면 홈(로그인 화면)으로 보냅니다.
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from './AuthProvider';

export function RequireMember({ children }: { children: React.ReactNode }) {
  const { loading, isMember } = useAuth();
  const router = useRouter();
  useEffect(() => { if (!loading && !isMember) router.replace('/'); }, [loading, isMember, router]);
  if (loading || !isMember) return <p className="note">불러오는 중…</p>;
  return <>{children}</>;
}
