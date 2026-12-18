// 변환 확인 저장용 블록 행 (순수 함수). 블록의 부가 칸(meta·추정 규칙·확인자)을 지우지 않고 그대로 보낸다.
export function blockRow(manuscriptId: string, b: Record<string, unknown>): Record<string, unknown> {
  return {
    manuscript_id: manuscriptId,
    seq: b.seq,
    page: b.page,
    type: b.type,
    text: b.text,
    bbox: b.bbox ?? null,
    flags: b.flags ?? [],
    edited: !!b.edited,
    meta: b.meta ?? null,
    infer_rule: b.infer_rule ?? null,
    infer_confidence: b.infer_confidence ?? null,
    confirmed_by: b.confirmed_by ?? null,
    confirmed_at: b.confirmed_at ?? null,
  };
}

// 구조 블록 종류 허용 목록 (DB structured_blocks_type_check 와 같아야 함: sql/2026-12-18-dialog-type.sql)
export const BLOCK_TYPES = [
  'heading', 'para', 'caption', 'label', 'list', 'drop', 'h1', 'h2', 'h3', 'h4', 'lead', 'figure', 'table', 'box', 'activity', 'ref',
  'part', 'break', 'skip', 'dialog',
] as const;

// 허용 목록에 없는 블록 종류(중복 없음)
export function badTypes(blocks: { type?: unknown }[]): string[] {
  const ok = new Set<string>(BLOCK_TYPES);
  return [...new Set(blocks.filter(b => typeof b.type !== 'string' || !ok.has(b.type)).map(b => String(b.type)))];
}
