// PDF 변환 확인 화면의 원고 상태 계산 (순수 함수, 테스트 대상)
// 이미 '확인 완료'(구조 확인 화면 버튼 등)인 원고는 블록을 고쳐 저장해도 완료를 유지한다.
// 다시 변환했거나 확인 필요 지시문이 남으면 완료를 풀고 쪽 확인 진행으로 계산한다.

export type ConvertStatus = '변환됨' | '확인 중' | '확인 완료';

export function convertStatus(o: { numPages: number; reviewed: number; pending: number; prev?: string | null; reconverted: boolean }): ConvertStatus {
  if (o.pending > 0) return o.reviewed > 0 || o.prev === '확인 완료' ? '확인 중' : '변환됨';
  if (o.prev === '확인 완료' && !o.reconverted) return '확인 완료';
  if (o.numPages > 0 && o.reviewed >= o.numPages) return '확인 완료';
  return o.reviewed > 0 ? '확인 중' : '변환됨';
}
