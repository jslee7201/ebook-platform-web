// 대화만으로 된 문단 찾기 (순수 함수). 스펙: docs/superpowers/specs/2026-12-18-dialog-font-design.md
export type DlgBlock = { seq: number; type: string; text?: string | null; confirmed_at?: string | null };

const OPEN = '“"「';
const CLOSE = '”"」';
const TAIL = /^[\s.,!?…]*$/;
const MAX_COLLECT = 4;

// 규칙 1: 앞뒤 공백을 뺀 글이 따옴표 묶음으로만 되어 있음(묶음 사이·끝에 공백과 .,!?…만)
export function isQuoteOnly(text: string): boolean {
  let s = text.trim();
  if (!s) return false;
  let groups = 0;
  while (s) {
    if (!OPEN.includes(s[0])) return false;
    let end = -1;
    for (let i = 1; i < s.length; i++) {
      if (CLOSE.includes(s[i])) { end = i; break; }
    }
    if (end < 0) return false;
    groups++;
    s = s.slice(end + 1).replace(/^[\s.,!?…]+/, '');
  }
  return groups > 0;
}

const startsOpen = (t: string) => OPEN.includes(t.trimStart()[0] ?? '');
const hasClose = (t: string) => [...t].some(ch => CLOSE.includes(ch));
const lastCloseTailOk = (t: string) => {
  let last = -1;
  for (let i = 0; i < t.length; i++) if (CLOSE.includes(t[i])) last = i;
  return last >= 0 && TAIL.test(t.slice(last + 1));
};

// 새로 'dialog'로 바꿀 para 블록의 seq (오름차순, 중복 없음)
export function findDialogs(blocks: DlgBlock[]): number[] {
  const out = new Set<number>();
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (b.type !== 'para') continue; // 이미 dialog인 블록은 시작점이 되지 않음
    const t = (b.text ?? '').trim();
    if (!t) continue;
    if (isQuoteOnly(t)) { out.add(b.seq); continue; }
    if (!startsOpen(t) || hasClose(t)) continue;
    // 규칙 2: 닫히지 않은 여는 문단
    const collected: number[] = [];
    let closeSeq: number | null = null;
    let closeIsDialog = false;
    for (let j = i + 1; j < blocks.length; j++) {
      const n = blocks[j];
      if (n.type === 'label' || n.type === 'skip') continue;
      if (n.type !== 'para' && n.type !== 'dialog') break; // 이미 대화로 지정된 문단도 이어 읽기에서는 본문처럼 통과
      const nt = (n.text ?? '').trim();
      if (startsOpen(nt)) break;
      if (hasClose(nt)) { closeSeq = n.seq; closeIsDialog = lastCloseTailOk(nt); break; }
      if (collected.length >= MAX_COLLECT) break;
      collected.push(n.seq);
    }
    out.add(b.seq);
    if (closeSeq !== null) {
      collected.forEach(s => out.add(s));
      if (closeIsDialog) out.add(closeSeq);
    }
  }
  // 돌려주는 것은 아직 본문(para)이고 사람이 확인하지 않은 블록만 (사람이 본문으로 되돌린 것은 다시 바꾸지 않음)
  const ok = new Set(blocks.filter(b => b.type === 'para' && !b.confirmed_at).map(b => b.seq));
  return [...out].filter(s => ok.has(s)).sort((a, b) => a - b);
}
