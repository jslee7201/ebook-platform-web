import type { Metadata } from 'next';
import { RequireMember } from '@/components/RequireMember';
import { Glossary } from './Glossary';

export const metadata: Metadata = { title: '공용 용어집' };

export default function Page() {
  return <RequireMember><Glossary /></RequireMember>;
}
