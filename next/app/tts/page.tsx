import type { Metadata } from 'next';
import { RequireMember } from '@/components/RequireMember';
import { Tts } from './Tts';

export const metadata: Metadata = { title: 'TTS 비교' };

export default function Page() {
  return <RequireMember><Tts /></RequireMember>;
}
