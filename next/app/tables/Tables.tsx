'use client';
// 표 편집기: 변환 때 풀린 셀 병합을 자동 점검으로 찾아 고치고, 칸 병합·분할·줄/칸 넣기·지우기로 원래 모양을 되돌림(버전 충돌 방지 저장). 기존 tables.html.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { sb } from '@/lib/supabase';
import { pageHref } from '@/lib/stages';
import css from './tables.module.css';

type Cell = { t: string; rs: number; cs: number; hid?: boolean; raw_len?: number };
type Grid = Cell[][];
type Sel = [number, number, number, number];
type Book = { id: string; title: string };
type TItem = { id: number; no: string; caption: string | null; status: string };
type Tbl = TItem & { book_id: string; grid: Grid; header_rows: number; note: string | null; version: number };
// 고치기·편집 도구가 바꾸는 대상: 표(g), 선택(sel), 표 주석(note)
type Ctx = { g: Grid; sel: Sel | null; note: string };
type Warn = { i: number; j?: number; cls: string; t: string; fixes: { l: string; f: (x: Ctx) => void }[] };

const clone = <T,>(o: T): T => JSON.parse(JSON.stringify(o));
const nC = (g: Grid) => g[0]?.length || 0, nR = (g: Grid) => g.length;
const blank = (): Cell => ({ t: '', rs: 1, cs: 1 });

// 병합 정보로 가려진 칸 다시 계산
function normalize(G: Grid) {
  G.forEach(r => r.forEach(c => { delete c.hid; c.rs = Math.max(1, c.rs || 1); c.cs = Math.max(1, c.cs || 1); }));
  G.forEach((r, i) => r.forEach((c, j) => {
    if (c.hid) return;
    c.rs = Math.min(c.rs, nR(G) - i); c.cs = Math.min(c.cs, nC(G) - j);
    for (let a = i; a < i + c.rs; a++) for (let b = j; b < j + c.cs; b++) if (a !== i || b !== j) { G[a][b].hid = true; G[a][b].rs = 1; G[a][b].cs = 1; }
  }));
}
function anchorOf(G: Grid, r: number, c: number): [number, number] { for (let i = r; i >= 0; i--) for (let j = c; j >= 0; j--) { const x = G[i][j]; if (!x.hid && i + x.rs > r && j + x.cs > c) return [i, j]; } return [r, c]; }
function rect(G: Grid, sel: Sel | null): Sel | null {
  if (!sel) return null;
  let [r0, c0, r1, c1] = [Math.min(sel[0], sel[2]), Math.min(sel[1], sel[3]), Math.max(sel[0], sel[2]), Math.max(sel[1], sel[3])];
  // 걸친 병합 영역까지 넓힘
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = r0; i <= r1; i++) for (let j = c0; j <= c1; j++) {
      const [ai, aj] = anchorOf(G, i, j), a = G[ai][aj];
      if (ai < r0) { r0 = ai; changed = true; } if (aj < c0) { c0 = aj; changed = true; }
      if (ai + a.rs - 1 > r1) { r1 = ai + a.rs - 1; changed = true; } if (aj + a.cs - 1 > c1) { c1 = aj + a.cs - 1; changed = true; }
    }
  }
  return [r0, c0, r1, c1];
}

function insRow(G: Grid, at: number) { G.forEach((r, i) => r.forEach(c => { if (!c.hid && i < at && i + c.rs > at) c.rs++; })); G.splice(at, 0, Array.from({ length: nC(G) }, blank)); }
function delRow(G: Grid, at: number) {
  G[at].forEach((c, j) => { if (!c.hid && c.rs > 1 && at + 1 < nR(G)) Object.assign(G[at + 1][j], { t: c.t, rs: c.rs - 1, cs: c.cs }); });
  G.forEach((r, i) => r.forEach(c => { if (!c.hid && i < at && i + c.rs > at) c.rs--; })); G.splice(at, 1);
}
function insCol(G: Grid, at: number) { G.forEach(r => r.forEach((c, j) => { if (!c.hid && j < at && j + c.cs > at) c.cs++; })); G.forEach(r => r.splice(at, 0, blank())); }
function delCol(G: Grid, at: number) {
  G.forEach(r => { const c = r[at]; if (!c.hid && c.cs > 1 && at + 1 < nC(G)) Object.assign(r[at + 1], { t: c.t, rs: c.rs, cs: c.cs - 1 }); });
  G.forEach(r => r.forEach((c, j) => { if (!c.hid && j < at && j + c.cs > at) c.cs--; })); G.forEach(r => r.splice(at, 1));
}

// 편집 도구. 오류 문구를 돌려주면 메시지로 보여 줌
const OPS: Record<string, (x: Ctx & { sel: Sel }) => string | void> = {
  merge(x) {
    const G = x.g, q = rect(G, x.sel); if (!q) return; const [r0, c0, r1, c1] = q; if (r0 === r1 && c0 === c1) return '두 칸 이상을 선택하세요.';
    const texts: string[] = [];
    for (let i = r0; i <= r1; i++) for (let j = c0; j <= c1; j++) { const c = G[i][j]; if (!c.hid && c.t.trim()) texts.push(c.t.trim()); if (i !== r0 || j !== c0) { c.t = ''; } }
    Object.assign(G[r0][c0], { t: texts.join('\n'), rs: r1 - r0 + 1, cs: c1 - c0 + 1 }); x.sel = [r0, c0, r0, c0];
  },
  unmerge(x) { const [i, j] = anchorOf(x.g, x.sel[0], x.sel[1]); x.g[i][j].rs = 1; x.g[i][j].cs = 1; },
  rowAbove(x) { insRow(x.g, x.sel[0]); },
  rowBelow(x) { const [i] = anchorOf(x.g, x.sel[0], x.sel[1]); insRow(x.g, i + x.g[i][anchorOf(x.g, x.sel[0], x.sel[1])[1]].rs); },
  rowDel(x) { if (nR(x.g) < 2) return; delRow(x.g, x.sel[0]); const r = Math.min(x.sel[0], nR(x.g) - 1); x.sel = [r, x.sel[1], r, x.sel[1]]; },
  colLeft(x) { insCol(x.g, x.sel[1]); },
  colRight(x) { const [i, j] = anchorOf(x.g, x.sel[0], x.sel[1]); insCol(x.g, j + x.g[i][j].cs); },
  colDel(x) { if (nC(x.g) < 2) return; delCol(x.g, x.sel[1]); const c = Math.min(x.sel[1], nC(x.g) - 1); x.sel = [x.sel[0], c, x.sel[0], c]; },
};
const TOOLS: [string, string][] = [['merge', '칸 병합'], ['unmerge', '병합 풀기'], ['rowAbove', '위에 줄 넣기'], ['rowBelow', '아래에 줄 넣기'], ['rowDel', '줄 지우기'], ['colLeft', '왼쪽에 칸 넣기'], ['colRight', '오른쪽에 칸 넣기'], ['colDel', '칸 지우기']];

function fixRowspan(G: Grid, i: number, k: number) {
  const row = G[i];
  // 줄의 글을 오른쪽으로 k칸 밀고, 앞 k칸은 위 칸의 세로 병합에 포함
  for (let j = nC(G) - 1; j >= k; j--) row[j].t = row[j - k].t;
  for (let j = 0; j < k; j++) { row[j].t = ''; const [ai, aj] = anchorOf(G, i - 1, j); if (aj === j) G[ai][aj].rs = (i - ai) + 1; }
  delete row[0].raw_len; if (row[k]) delete row[k].raw_len;
}
function fixColspan(G: Grid, i: number, k: number) { const row = G[i]; for (let j = nC(G) - 1; j > k; j--) row[j].t = row[j - k].t; for (let j = 1; j <= k; j++) row[j].t = ''; row[0].cs = k + 1; delete row[0].raw_len; }

const GLUED = /\)(?=[A-Z]|(?![과와은는이가을를의에도로])[가-힣])|[가-힣](?=[a-z]?RNA:)/g;

// 자동 점검: 병합이 풀린 흔적 찾기 + 고치기
function checks(G: Grid, hdr: number): Warn[] {
  const out: Warn[] = [], n = nC(G);
  G.forEach((r, i) => {
    const vis = r.filter(c => !c.hid), filled = r.filter(c => !c.hid && c.t.trim());
    const raw = r[0].raw_len;
    if ((raw === 1 && r[0].t.trim().length > 40) || (filled.length === 1 && vis[0].t.length > 60 && /^[†*주※]/.test(vis[0].t.trim()))) {
      out.push({ i, cls: 'warn', t: `${i + 1}째 줄: 긴 글 한 칸 (각주로 보임)`, fixes: [
        { l: '표 주석으로 옮기기', f: x => { x.note = (x.note ? x.note + ' ' : '') + x.g[i][0].t.trim(); delRow(x.g, i); } },
        { l: '가로로 전체 병합', f: x => { x.g[i][0].cs = n; delete x.g[i][0].raw_len; } }] });
    } else if (raw && raw < n) {
      const k = n - raw;
      out.push({ i, cls: 'warn', t: `${i + 1}째 줄: 칸이 ${k}개 모자랍니다 (병합이 풀려 앞으로 밀린 것으로 보임)`,
        fixes: [{ l: `위 칸과 세로 병합 (앞 ${k}칸)`, f: x => fixRowspan(x.g, i, k) }, { l: `첫 칸을 가로 ${k + 1}칸으로`, f: x => fixColspan(x.g, i, k) }] });
    } else if (i >= hdr && filled.length === 1 && vis.length > 1 && vis[0].t.trim() && !(raw === 1 && vis[0].t.length > 60)) {
      out.push({ i, cls: 'warn', t: `${i + 1}째 줄: 첫 칸만 있습니다 (묶음 제목 줄로 보임)`, fixes: [{ l: '가로로 전체 병합', f: x => { x.g[i][0].cs = n; } }] });
    }
    r.forEach((c, j) => {
      if (c.hid) return;
      const glued = c.t.match(GLUED);
      if (glued && !c.t.includes('\n')) out.push({ i, j, cls: 'warn', t: `${i + 1}째 줄 ${j + 1}째 칸: 여러 항목이 붙어 있는 듯합니다 ("${c.t.slice(0, 40)}…")`,
        fixes: [{ l: '항목마다 줄바꿈', f: x => { const d = x.g[i][j]; d.t = d.t.replace(/\)(?=[A-Z]|(?![과와은는이가을를의에도로])[가-힣])/g, ')\n').replace(/([가-힣])(?=[a-z]?RNA:)/g, '$1\n'); } }] });
    });
  });
  return out;
}

export function Tables() {
  const [books, setBooks] = useState<Book[]>([]);
  const [curBook, setCurBook] = useState<string | null>(null);
  const [tables, setTables] = useState<TItem[]>([]);
  const [T, setT] = useState<Tbl | null>(null);
  const [G, setG] = useState<Grid>([]);
  const [sel, setSel] = useState<Sel | null>(null);
  const [dirty, setDirty] = useState(false);
  const [cap, setCap] = useState('');
  const [hdr, setHdr] = useState('0');
  const [note, setNote] = useState('');
  const [status, setStatus] = useState('추출됨');
  const [bk, setBk] = useState<{ id: number | null; version: string } | null>(null);
  const [m, setM] = useState<{ t: string; bad?: boolean } | null>(null);
  const [editing, setEditing] = useState<[number, number] | null>(null);
  const hist = useRef<Grid[]>([]);
  const mt = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const edRef = useRef<HTMLTableCellElement>(null);
  const cancelEd = useRef(false);

  function msg(t: string, bad?: boolean) { setM({ t, bad }); clearTimeout(mt.current); mt.current = setTimeout(() => setM(null), 5000); }
  useEffect(() => () => clearTimeout(mt.current), []);

  const loadBooks = useCallback(async (want: string | null) => {
    const { data } = await sb.from('books').select('id,title').order('title');
    const list = (data as Book[]) || [], c = want || list[0]?.id || null;
    setBooks(list); setCurBook(c); return c;
  }, []);
  const loadTables = useCallback(async (book: string | null) => {
    const { data } = await sb.from('book_tables').select('id,no,caption,status').eq('book_id', book);
    setTables(((data as TItem[]) || []).sort((a, b) => a.no.localeCompare(b.no, 'ko', { numeric: true })));
  }, []);

  // 응답을 받은 뒤(await 뒤)에만 상태를 바꿈
  useEffect(() => { (async () => { const c = await loadBooks(null); await loadTables(c); })(); }, [loadBooks, loadTables]);

  // 저장하지 않은 수정이 있으면 페이지를 떠날 때 묻기
  useEffect(() => {
    if (!dirty) return;
    const f = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', f);
    return () => window.removeEventListener('beforeunload', f);
  }, [dirty]);

  // 칸을 두 번 누르면 글 고치기: 지금 글을 넣고 커서를 둠
  useEffect(() => {
    const td = edRef.current; if (!editing || !td) return;
    td.textContent = G[editing[0]]?.[editing[1]]?.t ?? ''; td.focus();
    // G는 편집을 시작할 때의 글만 필요함
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);

  function pickBook(id: string) { setT(null); setEditing(null); loadBooks(id); loadTables(id); }

  async function openTable(id: number) {
    if (dirty && !confirm('저장하지 않은 수정이 있습니다. 다른 표를 열까요?')) return;
    const { data } = await sb.from('book_tables').select('*').eq('id', id).single();
    const t = data as Tbl, g = clone(t.grid); normalize(g);
    hist.current = []; setT(t); setG(g); setDirty(false); setSel([0, 0, 0, 0]); setEditing(null); setBk(null);
    setCap(t.caption || ''); setHdr(String(t.header_rows)); setNote(t.note || ''); setStatus(t.status);
    sb.from('books').select('style_guide_id, style_guides!books_style_guide_id_fkey(version)').eq('id', t.book_id).single().then(({ data: b }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const x = b as any; setBk({ id: x?.style_guide_id ?? null, version: x?.style_guides?.version || '' });
    });
    loadTables(t.book_id);
  }

  async function save() {
    if (!T) return;
    const g = clone(G); normalize(g);
    const row = { grid: g, caption: cap.trim() || null, header_rows: +hdr, note: note.trim() || null, status };
    const { data, error } = await sb.from('book_tables').update(row).eq('id', T.id).eq('version', T.version).select().single();
    if (error || !data) return msg(error ? '저장하지 못했습니다: ' + error.message : '다른 사람이 먼저 이 표를 고쳤습니다. 다시 열어 주세요.', true);
    setT(data as Tbl); setDirty(false); msg('저장했습니다.'); loadTables(curBook);
  }

  // 바꾸기 전 표를 되돌리기 기록에 넣고, 사본을 고친 뒤 반영
  function change(fn: (x: Ctx) => string | void, okMsg?: string) {
    const x: Ctx = { g: clone(G), sel, note };
    const err = fn(x);
    hist.current.push(clone(G)); if (hist.current.length > 50) hist.current.shift(); setDirty(true);
    normalize(x.g); setG(x.g); setSel(x.sel); if (x.note !== note) setNote(x.note);
    if (err) msg(err, true); else if (okMsg) msg(okMsg);
  }

  function tool(op: string) {
    if (!T) return;
    if (op === 'undo') { const h = hist.current.pop(); if (h) setG(h); return; }
    if (!sel) return msg('칸을 먼저 고르세요.', true);
    change(x => OPS[op](x as Ctx & { sel: Sel }));
  }

  const hdrN = +hdr;
  const warns = useMemo(() => checks(G, hdrN), [G, hdrN]);
  const warnRows = new Set(warns.map(w => w.i));
  const q = sel && G.length ? rect(G, sel) : null;

  function clickCell(e: React.MouseEvent, r: number, c: number) {
    if (editing && editing[0] === r && editing[1] === c) return;
    setSel(e.shiftKey && sel ? [sel[0], sel[1], r, c] : [r, c, r, c]);
  }
  function startEdit(r: number, c: number) { cancelEd.current = false; setEditing([r, c]); }
  function endEdit(e: React.FocusEvent<HTMLTableCellElement>) {
    if (!editing) return;
    const [r, c] = editing; setEditing(null);
    if (cancelEd.current) { cancelEd.current = false; return; }
    const v = e.currentTarget.innerText.replace(/\n$/, '');
    if (v !== G[r][c].t) change(x => { x.g[r][c].t = v; });
  }
  function editKey(e: React.KeyboardEvent<HTMLTableCellElement>) {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.currentTarget.blur(); }
    if (e.key === 'Escape') { cancelEd.current = true; setEditing(null); }
  }

  return (
    <main>
      <div>
        <h1>표 편집기</h1>
        <p className="muted" style={{ margin: 0 }}>원고를 변환하면 표의 셀 병합이 풀려 칸이 밀리거나, 묶음 제목 줄·각주 줄이 한 칸에 몰립니다. 자동 점검이 의심 줄을 찾아 고칠 방법을 제안하고, 사람이 칸을 병합·분할해 원래 모양으로 되돌립니다.</p>
      </div>
      <div className="row" role="tablist">
        {books.map(b => <button key={b.id} type="button" className={'btn ' + (b.id === curBook ? '' : 'ghost')} onClick={() => pickBook(b.id)}>{b.title}</button>)}
      </div>
      <div className={css.tlist}>
        {tables.length ? tables.map(t => (
          <button key={t.id} type="button" className={'btn ' + (T && T.id === t.id ? '' : 'ghost')} onClick={() => openTable(t.id)}>
            표 {t.no} <span className={'pill ' + (t.status === '확인 완료' ? 'ok' : t.status === '확인 중' ? '' : 'warn')}>{t.status}</span>
          </button>
        )) : <span className="note">이 책에 등록된 표가 없습니다.</span>}
      </div>

      {T && (
        <section className="card">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <h2>
              표 {T.no}
              {bk && <> {bk.id ? <span className="pill ok">기준 가이드 {bk.version}</span> : <><span className="pill bad">잠긴 스타일 가이드 없음 · 저장 불가</span> <a className="note" href={pageHref('guides')}>가이드 잠그기</a></>}</>}
            </h2>
            <div className="row">
              <label className="note" htmlFor="status">상태</label>
              <select id="status" value={status} onChange={e => { setStatus(e.target.value); setDirty(true); }}><option>추출됨</option><option>확인 중</option><option>확인 완료</option></select>
              <button className="btn" type="button" disabled={!dirty} onClick={save}>저장</button>
            </div>
          </div>
          <div className="form" style={{ gridTemplateColumns: '5em 1fr' }}>
            <label htmlFor="cap">캡션</label><input id="cap" value={cap} onChange={e => { setCap(e.target.value); setDirty(true); }} />
            <label htmlFor="hdr">머리글 줄</label>
            <select id="hdr" value={hdr} onChange={e => { setHdr(e.target.value); setDirty(true); }}><option value="0">없음</option><option value="1">1줄</option><option value="2">2줄</option></select>
          </div>
          <div>
            <h2 style={{ fontSize: 15 }}>자동 점검 <span className={'pill ' + (warns.length ? 'warn' : 'ok')}>{warns.length ? warns.length + '건' : '없음'}</span></h2>
            <ul className={css.wl}>
              {warns.length ? warns.map((w, k) => (
                <li key={k}><span>{w.t}</span>{w.fixes.map((f, n) => <button key={n} type="button" className="btn ghost" onClick={() => change(f.f, '고쳤습니다. 결과를 확인하세요(되돌리기 가능).')}>{f.l}</button>)}</li>
              )) : <li className="note">의심되는 곳이 없습니다.</li>}
            </ul>
          </div>
          <div className={css.tools} role="toolbar" aria-label="표 편집 도구">
            {TOOLS.map(([op, l]) => <button key={op} type="button" className="btn ghost" onClick={() => tool(op)}>{l}</button>)}
            <button type="button" className="btn ghost" onClick={() => tool('undo')}>되돌리기</button>
          </div>
          <p className="note" style={{ margin: 0 }}>칸을 누르면 선택, Shift를 누른 채 누르면 범위 선택입니다. 칸을 두 번 누르면 글을 고칠 수 있습니다(줄바꿈은 Shift+Enter).</p>
          <div className={css.ed}>
            <table>
              <tbody>
                {G.map((r, i) => (
                  <tr key={i} className={i < hdrN ? css.hd : undefined}>
                    {r.map((c, j) => {
                      if (c.hid) return null;
                      const cls = [q && i >= q[0] && i <= q[2] && j >= q[1] && j <= q[3] ? css.sel : '', warnRows.has(i) && j === 0 ? css.warn : ''].filter(Boolean).join(' ') || undefined;
                      const isEd = !!editing && editing[0] === i && editing[1] === j;
                      // 고치는 칸은 React가 글을 그리지 않도록 따로 만듦(글은 효과에서 넣음)
                      if (isEd) return <td key={'e' + j} ref={edRef} rowSpan={c.rs} colSpan={c.cs} className={cls} contentEditable suppressContentEditableWarning onBlur={endEdit} onKeyDown={editKey} />;
                      return (
                        <td key={j} rowSpan={c.rs} colSpan={c.cs} className={cls} onClick={e => clickCell(e, i, j)} onDoubleClick={() => startEdit(i, j)}>
                          {c.t}{(c.rs > 1 || c.cs > 1) && <span className={css.sp}>{c.rs > 1 ? '↕' + c.rs : ''}{c.cs > 1 ? '↔' + c.cs : ''}</span>}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="form" style={{ gridTemplateColumns: '5em 1fr' }}>
            <label htmlFor="note">표 주석</label><input id="note" value={note} onChange={e => { setNote(e.target.value); setDirty(true); }} placeholder="표 아래 각주·출처" />
          </div>
          {m && <div className={'msg' + (m.bad ? ' bad' : '')}>{m.t}</div>}
        </section>
      )}
    </main>
  );
}
