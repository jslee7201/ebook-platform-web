import type { Metadata } from 'next';
import { Suspense } from 'react';
import { RequireMember } from '@/components/RequireMember';
import { ProofScreen } from './ProofScreen';

export const metadata: Metadata = { title: '확인본 넘겨 보기' };

// ?book=&v=&p= 를 읽으므로 Suspense로 감쌈
export default function Page() {
  return <RequireMember><Suspense fallback={<p className="note">불러오는 중…</p>}><ProofScreen /></Suspense></RequireMember>;
}
