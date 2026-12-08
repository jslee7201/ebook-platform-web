import type { Metadata } from 'next';
import { RequireMember } from '@/components/RequireMember';
import { Chatbot } from './Chatbot';

export const metadata: Metadata = { title: '챗봇 거절 관리' };

export default function Page() {
  return <RequireMember><Chatbot /></RequireMember>;
}
