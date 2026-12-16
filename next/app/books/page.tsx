import type { Metadata } from 'next';
import { RequireMember } from '@/components/RequireMember';
import { Books } from './Books';

export const metadata: Metadata = { title: '책 정보' };

export default function Page() {
  return <RequireMember><Books /></RequireMember>;
}
