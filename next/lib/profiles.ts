// 책 종류와 종류별 조판 기본값 (순수 함수, 테스트 대상)
export type BookKind = 'professional' | 'textbook' | 'essay' | 'general' | 'practical';
export type OutputKind = 'print' | 'ebook' | 'cover';
export type KindDefaults = {
  template: '학습서' | '일반';
  theme: 'medical' | 'classic' | 'modern' | 'health' | 'essay';
  size: 'b5' | 'shin' | 'a4' | 'crown';
  outputs: OutputKind[];
};

export const BOOK_KINDS: { key: BookKind; name: string }[] = [
  { key: 'professional', name: '전문서' },
  { key: 'textbook', name: '강의교재' },
  { key: 'essay', name: '의학·건강 에세이' },
  { key: 'general', name: '일반 단행본' },
  { key: 'practical', name: '건강실용서' },
];

const TABLE: Record<BookKind, KindDefaults> = {
  professional: { template: '일반', theme: 'medical', size: 'b5', outputs: ['print'] },
  textbook: { template: '학습서', theme: 'medical', size: 'b5', outputs: ['print', 'ebook', 'cover'] },
  essay: { template: '일반', theme: 'essay', size: 'shin', outputs: ['print', 'ebook', 'cover'] },
  general: { template: '일반', theme: 'modern', size: 'b5', outputs: ['print'] },
  practical: { template: '일반', theme: 'health', size: 'b5', outputs: ['print'] },
};

export function defaultsFor(kind: string | null | undefined): KindDefaults {
  const d = Object.prototype.hasOwnProperty.call(TABLE, kind ?? '') ? TABLE[kind as BookKind] : TABLE.professional;
  return { ...d, outputs: [...d.outputs] };
}

export const POD_DEFAULTS = { paper_mm: 0.1, bleed_mm: 3, color: 'mono', binding: 'perfect', pad_unit: 2 };
