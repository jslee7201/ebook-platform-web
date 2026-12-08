import type { Metadata } from 'next';
import { RequireMember } from '@/components/RequireMember';
import { FigReview } from './FigReview';

export const metadata: Metadata = { title: '그림 원본 검수' };

export default function Page() {
  return <RequireMember><FigReview /></RequireMember>;
}
