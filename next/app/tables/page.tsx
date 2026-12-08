import type { Metadata } from 'next';
import { RequireMember } from '@/components/RequireMember';
import { Tables } from './Tables';

export const metadata: Metadata = { title: '표 편집기' };

export default function Page() {
  return <RequireMember><Tables /></RequireMember>;
}
