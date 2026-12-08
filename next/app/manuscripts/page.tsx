import type { Metadata } from 'next';
import { RequireMember } from '@/components/RequireMember';
import { Manuscripts } from './Manuscripts';

export const metadata: Metadata = { title: '원고 입력' };

export default function Page() {
  return <RequireMember><Manuscripts /></RequireMember>;
}
