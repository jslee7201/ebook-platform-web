import type { Metadata } from 'next';
import { RequireMember } from '@/components/RequireMember';
import { Videos } from './Videos';

export const metadata: Metadata = { title: '영상 QR' };

export default function Page() {
  return <RequireMember><Videos /></RequireMember>;
}
