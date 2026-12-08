import type { Metadata } from 'next';
import { RequireMember } from '@/components/RequireMember';
import { Queries } from './Queries';

export const metadata: Metadata = { title: '원서 의문점 감수' };

export default function Page() {
  return <RequireMember><Queries /></RequireMember>;
}
