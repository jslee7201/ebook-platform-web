// 확인본 넘겨 보기: 순수 함수(React·Supabase 코드 없음)

export type ViewMode = 'spread' | 'single';

/** 1부터 시작하는 쪽 번호 묶음. spread는 [1],[2,3],[4,5]…, single은 한 쪽씩. */
export function spreads(pages: number, mode: ViewMode): number[][] {
  const out: number[][] = [];
  if (!(pages > 0)) return out;
  if (mode === 'single') {
    for (let p = 1; p <= pages; p++) out.push([p]);
    return out;
  }
  out.push([1]);
  for (let p = 2; p <= pages; p += 2) out.push(p + 1 <= pages ? [p, p + 1] : [p]);
  return out;
}

/** 그 쪽이 든 묶음의 0부터 index(범위 밖 쪽은 clamp 후). */
export function spreadOf(page: number, pages: number, mode: ViewMode): number {
  const p = clampPage(page, pages);
  return mode === 'single' ? p - 1 : p === 1 ? 0 : Math.floor(p / 2);
}

/** 숫자로 바꿔 정수화, NaN → 1, 1..pages로 자름(pages<1이면 1). */
export function clampPage(v: unknown, pages: number): number {
  const n = Math.trunc(Number(v));
  if (!Number.isFinite(n) || !(pages >= 1)) return 1;
  return Math.min(Math.max(n, 1), Math.floor(pages));
}

/** 긴 변이 maxLong보다 크면 비율 유지 축소(반올림). */
export function fitSize(w: number, h: number, maxLong: number): { w: number; h: number } {
  const long = Math.max(w, h);
  if (long <= maxLong) return { w, h };
  const k = maxLong / long;
  return { w: Math.round(w * k), h: Math.round(h * k) };
}

export function pagePath(book: string, proofId: number, page: number): string {
  return `${book}/${proofId}/p${String(page).padStart(3, '0')}.jpg`;
}

export function estimateMb(pages: number): number {
  return Math.round(pages * 0.28 * 10) / 10;
}

export type LinkRow = { expires_at: string; revoked_at: string | null };

export function linkState(l: LinkRow, now: Date): '쓸 수 있음' | '기한 지남' | '거둠' {
  if (l.revoked_at) return '거둠';
  if (new Date(l.expires_at).getTime() <= now.getTime()) return '기한 지남';
  return '쓸 수 있음';
}

export type ProofRow = { id: number; status: '만드는 중' | '완료'; created_by: string | null };

export function visibleProofs<T extends ProofRow>(rows: T[], uid: string | null): { done: T[]; mine: T[] } {
  return {
    done: rows.filter((r) => r.status === '완료'),
    mine: rows.filter((r) => r.status === '만드는 중' && uid !== null && r.created_by === uid),
  };
}

/** 32바이트 무작위 → base64url(패딩 없음, 43자). */
export function newToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function shareUrl(origin: string, token: string, page?: number): string {
  return `${origin}/proof/view?t=${token}` + (page !== undefined && page > 1 ? `&p=${page}` : '');
}
