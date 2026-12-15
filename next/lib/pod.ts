// POD(주문형 인쇄) 계산 — 순수 함수. 외부 의존 없음.

export type CoverGeometry = {
  widthMm: number; heightMm: number; bleedMm: number; panelMm: number;
  spineMm: number; backX: number; spineX: number; frontX: number;
};

const round1 = (n: number) => Math.round(n * 10) / 10;

/** 책등 두께(mm) = 쪽수 / 2 × 종이 두께, 소수 첫째 자리 반올림 */
export function spineMm(pages: number, paperMm: number): number {
  return round1((pages / 2) * paperMm + 1e-9);
}

/** 표지 펼침면 치수. x는 왼쪽 끝(재단 여백 포함)에서 잰 mm */
export function coverGeometry(size: { w: number; h: number }, spine: number, bleed: number): CoverGeometry {
  return {
    widthMm: round1(size.w * 2 + spine + bleed * 2),
    heightMm: round1(size.h + bleed * 2),
    bleedMm: bleed,
    panelMm: size.w,
    spineMm: spine,
    backX: bleed,
    spineX: round1(bleed + size.w),
    frontX: round1(bleed + size.w + spine),
  };
}

/** 단위(쪽)의 배수로 맞추기 위해 보충할 빈 쪽 수 */
export function padPages(total: number, unit: number): number {
  if (!(unit > 1) || !(total > 0)) return 0;
  return (unit - (total % unit)) % unit;
}

export function normalizeIsbn(s: string): string {
  return String(s ?? '').replace(/[\s-]+/g, '');
}

/** ISBN-13 체크 숫자 검사 (ISBN-10 불가) */
export function isbnValid(s: string): boolean {
  const d = normalizeIsbn(s);
  if (!/^\d{13}$/.test(d)) return false;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(d[i]) * (i % 2 === 0 ? 1 : 3);
  return (10 - (sum % 10)) % 10 === Number(d[12]);
}
