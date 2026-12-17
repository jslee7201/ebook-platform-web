// PDF 원고의 부·장 표시로 패키지의 장을 나눈다. React·Supabase 없는 순수 함수.
import { isPdfName } from './pdfstructure.ts';

export type SrcMs = { filename: string; blocks: { seq: number; type: string; text: string | null; meta?: unknown }[] };
export type Chapter = {
  id: string; no: number; author: string; label: string; blocks: SrcMs['blocks'];
  kind?: 'part'; chapLabel?: string | null; title?: string;
};

/** 각주 기호만 있는 줄인지: '*', '†', '‡', '§', '**' 같은 것 */
export function isMarkOnly(t: string | null): boolean {
  return /^[\s*†‡§¶]*$/.test(t || '');
}

export function needsSplit(ms: SrcMs[]): boolean {
  return ms.some(m => isPdfName(m.filename) && m.blocks.some(b => b.type === 'part' || b.type === 'h1'));
}

// 지금 LayoutScreen.buildPackage와 같은 규칙: 원고 하나 = 장 하나
function whole(m: SrcMs, i: number): Chapter {
  const no = +(m.filename.match(/(\d+)/) || [0, i + 1])[1] || i + 1;
  const author = (m.filename.match(/\(([^)]+)\)/) || [])[1] || '';
  return { id: 'S' + no, no, author, label: m.filename, blocks: m.blocks };
}

export function toChapters(ms: SrcMs[]): Chapter[] {
  if (!needsSplit(ms)) return ms.map(whole);
  const out: Chapter[] = [];
  let n = 0;                       // 부를 뺀 장 번호
  let cur: Chapter | null = null;
  let nPart = 0;                   // 부 번호표(P1, P2…)
  let pending: SrcMs['blocks'] = []; // 첫 장이 시작되기 전 블록
  const open = (h1: SrcMs['blocks'][number], label: string): Chapter => {
    n++;
    const t = (h1.text || '').trim();
    const m = t.match(/^(\d+)\s*장\s*[.:]?\s*(.*)$/);
    const chapLabel = m ? m[1] + '장' : null;
    const c: Chapter = { id: 'S' + n, no: n, author: '', label, blocks: [...pending, h1],
      chapLabel, title: (m ? m[2] : t) || chapLabel || '' };   // '1장.'만 있으면 라벨이 제목
    pending = [];
    out.push(c);
    return c;
  };
  ms.forEach((m, i) => {
    if (!isPdfName(m.filename)) {
      n++;
      const w = whole(m, i);
      out.push({ ...w, id: 'S' + n, no: n });
      cur = null;
      return;
    }
    for (const b of m.blocks) {
      // 'label'은 PDF 쪽 아래 각주(작은 글씨). 기호만 있는 줄(*, †, ‡ …)만 빼고 남긴다.
      if (b.type === 'skip' || (b.type === 'label' && isMarkOnly(b.text))) continue;
      if (b.type === 'part') {
        const t = (b.text || '').trim();
        const pm = t.match(/^(\d+)\s*부\s*[.:]?\s*(.*)$/);
        out.push({ id: 'P' + (++nPart), no: 0, author: '', label: m.filename,
          kind: 'part', chapLabel: pm ? pm[1] + '부' : null, title: (pm ? pm[2] : t) || (pm ? pm[1] + '부' : ''), blocks: [] });
        continue;
      }
      if (b.type === 'h1') { cur = open(b, m.filename); continue; }
      const nb = b.type === 'heading' ? { ...b, type: 'h2' } : b;
      if (cur) cur.blocks.push(nb); else pending.push(nb);
    }
  });
  if (pending.length) {   // 장 없이 끝난 앞쪽 블록도 버리지 않는다(제목 없음: 머리글에 h1을 만들지 않아 차례에도 안 들어감)
    n++;
    out.push({ id: 'S' + n, no: n, author: '', label: ms[0].filename, blocks: pending, chapLabel: null, title: '' });
  }
  return out;
}
