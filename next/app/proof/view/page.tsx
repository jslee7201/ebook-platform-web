import type { Metadata } from 'next';
import { Suspense } from 'react';
import { AuthorView } from './AuthorView';

export const metadata: Metadata = { title: '확인본 보기', robots: { index: false, follow: false }, referrer: 'no-referrer' };

// 저자용 링크 화면: 로그인 검사(RequireMember) 밖. ?t=&p= 를 읽으므로 Suspense로 감쌈
export default function Page() {
  return <Suspense fallback={<p className="note">확인본을 불러오는 중…</p>}><AuthorView /></Suspense>;
}
