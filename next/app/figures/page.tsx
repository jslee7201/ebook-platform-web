import type { Metadata } from 'next';
import { RequireMember } from '@/components/RequireMember';
import { Figures } from './Figures';

export const metadata: Metadata = { title: '그림 대장' };

export default function Page() {
  return <RequireMember><Figures /></RequireMember>;
}
