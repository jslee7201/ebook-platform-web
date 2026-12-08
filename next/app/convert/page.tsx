import type { Metadata } from 'next';
import { Suspense } from 'react';
import { RequireMember } from '@/components/RequireMember';
import { Convert } from './Convert';

export const metadata: Metadata = { title: '변환 확인' };

// ?ms= 원고 지정을 읽으므로 Suspense로 감쌈(주소 쿼리는 요청 때 정해짐)
export default function Page() {
  return <Suspense fallback={<p className="note">불러오는 중…</p>}><RequireMember><Convert /></RequireMember></Suspense>;
}
