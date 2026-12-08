import type { Metadata } from 'next';
import { Suspense } from 'react';
import { RequireMember } from '@/components/RequireMember';
import { Structure } from './Structure';

export const metadata: Metadata = { title: '원고 구조 확인' };

// ?ms= 원고 지정을 읽으므로 Suspense로 감쌈
export default function Page() {
  return <Suspense fallback={<p className="note">불러오는 중…</p>}><RequireMember><Structure /></RequireMember></Suspense>;
}
