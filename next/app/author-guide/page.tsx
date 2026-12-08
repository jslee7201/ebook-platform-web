import type { Metadata } from 'next';
import { AuthorGuide } from './AuthorGuide';

export const metadata: Metadata = { title: '저자 원고 작성 가이드' };

// 저자에게 보내는 공개 화면: 로그인 없이 열림(RequireMember로 감싸지 않음)
export default function Page() {
  return <AuthorGuide />;
}
