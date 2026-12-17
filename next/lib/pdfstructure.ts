// PDF 원고의 heading 블록에 제목 단계(부·장·소제목·장면 구분·뺌)를 자동 지정하는 순수 함수.
// 규칙: docs/superpowers/specs/2026-12-17-pdf-structure-design.md 5.2·10절 6항.

export type PdfBlock = {
  seq: number; page: number | null; type: string; text: string | null;
  infer_rule: string | null; infer_confidence: string | null; confirmed_at: string | null;
  meta: Record<string, unknown> | null;
};
export type BlockPatch = {
  seq: number; type: string; text?: string; infer_rule: string;
  infer_confidence: '높음' | '중간'; meta: Record<string, unknown>;
};

export const PDF_TYPES: Record<string, string> = {
  part: '부', h1: '장', h2: '소제목', h3: '작은 제목', break: '장면 구분', skip: '뺌', para: '본문',
};

export function isPdfName(filename: string): boolean {
  return /\.pdf$/i.test((filename || '').trim());
}

type Verdict = { type: string; rule: string; conf: '높음' | '중간' };

const RE_PART = /^\d+\s*부$/;
const RE_CHAPTER = /^\d+\s*장\s*[.:]?/;
const RE_BREAK = /^[\s·•∙・*＊\-–—―_.]{1,12}$/;
const RE_TOC = /^(목차|차례)$/;
const UNNUMBERED = ['추천의 글', '프롤로그', '들어가며', '머리말', '에필로그', '나가며', '참고문헌'];
const RE_RESEARCH = /^연구 이야기\s*\d/;
const HEADING_LIKE = new Set(['part', 'h1', 'h2', 'h3', 'heading']);

const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
const isBreakShape = (t: string) => t.length > 0 && RE_BREAK.test(t) && /[^\s]/.test(t);

function numberedRule(t: string): Verdict | null {
  if (RE_PART.test(t)) return { type: 'part', rule: 'PDF: 부 제목', conf: '높음' };
  if (RE_CHAPTER.test(t)) return { type: 'h1', rule: 'PDF: 장 제목', conf: '높음' };
  return null;
}

function isCandidate(b: PdfBlock): boolean {
  return !b.confirmed_at && (b.type === 'heading' || (b.meta != null && typeof b.meta.orig === 'string'));
}
const origType = (b: PdfBlock) => (b.meta && typeof b.meta.orig === 'string' ? (b.meta.orig as string) : b.type);
const origText = (b: PdfBlock) => (b.meta && typeof b.meta.orig_text === 'string' ? (b.meta.orig_text as string) : (b.text ?? ''));

export function classifyPdf(input: PdfBlock[]): BlockPatch[] {
  const blocks = [...input].sort((a, b) => a.seq - b.seq);
  const n = blocks.length;
  // 후보와 그 원래 상태
  const cand = blocks.map(isCandidate);
  const oType = blocks.map(origType);
  const oText = blocks.map(origText);
  const isOrigHeading = (i: number) => cand[i] && oType[i] === 'heading';

  const verdict: (Verdict | null)[] = new Array(n).fill(null);
  const newText: (string | null)[] = new Array(n).fill(null);

  // 1) 제목 블록 규칙 (부 → 장 → 장면 구분 → 목차·책 제목 → 번호 없는 장 → 소제목)
  for (let i = 0; i < n; i++) {
    if (!isOrigHeading(i) || verdict[i]) continue;
    const t = clean(oText[i]);
    if (RE_PART.test(t)) {
      verdict[i] = { type: 'part', rule: 'PDF: 부 제목', conf: '높음' };
      const j = i + 1;
      if (j < n && isOrigHeading(j) && !verdict[j]) {
        const t2 = clean(oText[j]);
        const samePage = blocks[i].page != null && blocks[i].page === blocks[j].page;
        if (samePage && t2 && !numberedRule(t2)) {
          newText[i] = `${t} ${t2}`;
          verdict[j] = { type: 'skip', rule: 'PDF: 부 제목 둘째 줄', conf: '높음' };
        }
      }
      continue;
    }
    if (RE_CHAPTER.test(t)) { verdict[i] = { type: 'h1', rule: 'PDF: 장 제목', conf: '높음' }; continue; }
    if (isBreakShape(t)) { verdict[i] = { type: 'break', rule: 'PDF: 장면 구분', conf: '높음' }; continue; }
    if (RE_TOC.test(t)) { verdict[i] = { type: 'skip', rule: 'PDF: 목차 제목', conf: '중간' }; continue; }
    if (i === 0 && blocks[i].page === 1) { verdict[i] = { type: 'skip', rule: 'PDF: 책 제목(첫 쪽)', conf: '중간' }; continue; }
    if (UNNUMBERED.some((p) => t.startsWith(p)) || RE_RESEARCH.test(t)) {
      verdict[i] = { type: 'h1', rule: 'PDF: 번호 없는 장', conf: '중간' }; continue;
    }
    verdict[i] = { type: 'h2', rule: 'PDF: 소제목', conf: '중간' };
  }

  // 2) 목차 쪽: '목차' 제목의 쪽부터, 그 뒤 처음 나오는 뺌이 아닌 제목의 쪽 바로 앞 쪽까지의 후보 블록
  const effType = (i: number) => (verdict[i] ? verdict[i]!.type : blocks[i].type);
  const tocIdx = blocks.findIndex((_, i) => verdict[i]?.rule === 'PDF: 목차 제목');
  if (tocIdx >= 0 && blocks[tocIdx].page != null) {
    const tocPage = blocks[tocIdx].page as number;
    let endPage = Infinity;
    for (let i = tocIdx + 1; i < n; i++) {
      const p = blocks[i].page;
      if (p == null) continue;
      const t = effType(i);
      if (HEADING_LIKE.has(t) && t !== 'heading' && p > tocPage) { endPage = p - 1; break; }
    }
    for (let i = 0; i < n; i++) {
      const p = blocks[i].page;
      if (verdict[i] || blocks[i].confirmed_at || p == null || p < tocPage || p > endPage) continue;
      cand[i] = true; // 제목이 아닌 목차 줄도 뺌 대상(원래 종류는 meta.orig에 남음)
      verdict[i] = { type: 'skip', rule: 'PDF: 목차 쪽', conf: '높음' };
    }
  }

  // 3) 바뀌는 블록만 패치
  const out: BlockPatch[] = [];
  for (let i = 0; i < n; i++) {
    if (!cand[i]) continue;
    const b = blocks[i];
    const v: Verdict = verdict[i] ?? { type: oType[i], rule: 'PDF: 원래대로', conf: '높음' };
    const text = newText[i] ?? oText[i];
    const changed = b.type !== v.type || (b.text ?? '') !== text || b.infer_rule !== v.rule || b.infer_confidence !== v.conf;
    if (!changed) continue;
    const meta: Record<string, unknown> = { ...(b.meta ?? {}), orig: oType[i] };
    if (newText[i] != null) meta.orig_text = oText[i]; else delete meta.orig_text;
    const patch: BlockPatch = { seq: b.seq, type: v.type, infer_rule: v.rule, infer_confidence: v.conf, meta };
    if ((b.text ?? '') !== text) patch.text = text;
    out.push(patch);
  }
  return out;
}
