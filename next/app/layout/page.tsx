import type { Metadata } from 'next';
import { RequireMember } from '@/components/RequireMember';
import { LayoutScreen } from './LayoutScreen';

export const metadata: Metadata = { title: '학습서 조판' };

export default function Page() {
  return <RequireMember><LayoutScreen /></RequireMember>;
}
