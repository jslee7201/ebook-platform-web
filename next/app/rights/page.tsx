import type { Metadata } from 'next';
import { RequireMember } from '@/components/RequireMember';
import { Rights } from './Rights';

export const metadata: Metadata = { title: '권리 게이트' };

export default function Page() {
  return <RequireMember><Rights /></RequireMember>;
}
