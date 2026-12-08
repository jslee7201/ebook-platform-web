import type { Metadata } from 'next';
import { RequireMember } from '@/components/RequireMember';
import { Guides } from './Guides';

export const metadata: Metadata = { title: '스타일 가이드' };

export default function Page() {
  return <RequireMember><Guides /></RequireMember>;
}
