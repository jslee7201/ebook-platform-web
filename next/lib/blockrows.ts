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
