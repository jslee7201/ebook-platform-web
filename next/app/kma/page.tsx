import type { Metadata } from 'next';
import { RequireMember } from '@/components/RequireMember';
import { Kma } from './Kma';

export const metadata: Metadata = { title: 'KMA 용어 대조' };

export default function Page() {
  return <RequireMember><Kma /></RequireMember>;
}
