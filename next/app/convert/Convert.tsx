'use client';
// 변환 확인: PDF 원고를 블록(제목·본문·캡션·그림 속 글자·목록)으로 바꾸고, 쪽 그림 위에 블록 상자를 겹쳐 사람이 쪽마다 확인. 기존 convert.html.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { sb } from '@/lib/supabase';
import { getPdfjs } from '@/lib/cdn';
import { pageHref } from '@/lib/stages';
import { PdfConvert, tableMeta } from '@/lib/engine/pdfconvert';
import { NoteSplit } from '@/lib/engine/notesplit';
import { blockRow, badTypes } from '@/lib/blockrows';
import { convertStatus } from '@/lib/convertstatus';
import type { Block } from '@/lib/engine/types';
import css from './convert.module.css';

/* eslint-disable @typescript-eslint/no-explicit-any */
type MsItem = { id: string; filename: string; kind: string; pages: number | null; convert_status: string; mime: string | null };
type MsRow = MsItem & { storage_path: string; reviewed_pages: number[] | null };
type Note = { status: string; [k: string]: unknown };

const TN: Record<string, string> = { heading: '제목', para: '본문', caption: '캡션', label: '그림 속 글자', list: '목록', table: '표', drop: '버림', dialog: '대화' };
// 표 블록은 글을 고치면 조판에 쓰는 칸 내용(meta)도 같이 고침
const withTable = (b: Block): Block => (b.type === 'table' ? { ...b, meta: tableMeta(b.text) } : b);
const renumber = (bs: Block[]) => bs.map((b, i) => ({ ...b, seq: i }));

export function Convert() {
  const want = useSearchParams().get('ms');
  const [msList, setMsList] = useState<MsItem[] | null>(null);
  const [msId, setMsId] = useState('');
  const [ms, setMs] = useState<MsRow | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [blocks, setBlocks] = useState<Block[]>([]);
  const [page, setPage] = useState(1);
  const [sel, setSel] = useState<number | null>(null);
  const [reviewed, setReviewed] = useState<Set<number>>(new Set());
  const reconvRef = useRef(false);   // 이 원고를 이 화면에서 다시 변환했는지(저장하면 다시 false)
  const [dirty, setDirty] = useState(false);
  const [msg, setMsg] = useState<React.ReactNode>('');
  const [running, setRunning] = useState(false);
  const [saving, setSaving] = useState(false);
  const pdfRef = useRef<any>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const taRefs = useRef<Record<number, HTMLTextAreaElement | null>>({});
  const blkRefs = useRef<Record<number, HTMLDivElement | null>>({});

  // 원고 목록(PDF만). 주소에 ?ms=가 있으면 그 원고를 엶
  useEffect(() => {
    sb.from('manuscripts').select('id,filename,kind,pages,convert_status,mime').order('created_at', { ascending: false }).then(({ data }) => {
      const pdfs = ((data as MsItem[]) || []).filter(m => (m.mime || '').includes('pdf') || /\.pdf$/i.test(m.filename));
      setMsList(pdfs);
      setMsId(want && pdfs.some(m => m.id === want) ? want : pdfs[0]?.id || '');
    });
  }, [want]);

  // 원고 열기: 원본 PDF를 받아 pdf.js로 열고, 저장된 블록을 불러옴
  useEffect(() => {
    if (!msId) return;
    let alive = true;
    (async () => {
      const { data: m } = await sb.from('manuscripts').select('*').eq('id', msId).single();
      if (!alive || !m) return;
      setMs(m as MsRow); setReviewed(new Set((m as MsRow).reviewed_pages || [])); reconvRef.current = false; setNumPages(0); pdfRef.current = null;
      setBlocks([]); setPage(1); setSel(null); setDirty(false);
      setMsg('원본 불러오는 중…');
      const { data: f, error } = await sb.storage.from('manuscripts').download(m.storage_path);
      if (error || !f) { if (alive) setMsg('원본을 불러오지 못했습니다: ' + error?.message); return; }
      const lib = await getPdfjs();
      const pdf = await lib.getDocument({ data: await f.arrayBuffer() }).promise;
      const { data: bl } = await sb.from('structured_blocks').select('*').eq('manuscript_id', msId).order('seq');
      if (!alive) return;
      pdfRef.current = pdf; setNumPages(pdf.numPages);
      setBlocks((bl as Block[]) || []);
      setMsg(bl?.length ? '저장된 변환 결과를 불러왔습니다.' : '아직 변환하지 않았습니다. "변환 실행"을 누르세요.');
    })();
    return () => { alive = false; };
  }, [msId]);

  // 쪽 그림: 이전 그리기는 취소 (같은 캔버스 동시 렌더 오류 방지)
  useEffect(() => {
    const pdf = pdfRef.current, cv = canvasRef.current;
    if (!pdf || !cv || !numPages) return;
    let task: any = null, cancelled = false;
    (async () => {
      const pg = await pdf.getPage(page); if (cancelled) return;
      const vp = pg.getViewport({ scale: 1.6 });
      cv.width = vp.width; cv.height = vp.height;
      task = pg.render({ canvasContext: cv.getContext('2d'), viewport: vp });
      try { await task.promise; } catch (e: any) { if (e?.name !== 'RenderingCancelledException') throw e; }
    })();
    return () => { cancelled = true; task?.cancel(); };
  }, [page, numPages]);

  // 저장 안 한 수정이 있으면 창 닫기 전에 경고
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  useEffect(() => { if (sel !== null) blkRefs.current[sel]?.scrollIntoView({ block: 'nearest' }); }, [sel]);

  const edit = useCallback((next: Block[]) => { setBlocks(next); setDirty(true); setMsg('저장하지 않은 수정이 있습니다.'); }, []);
  const patch = (seq: number, p: Partial<Block>) => edit(blocks.map(b => (b.seq === seq ? withTable({ ...b, ...p, edited: true }) : b)));

  function changeMs(id: string) {
    if (dirty && !confirm('저장하지 않은 수정이 있습니다. 다른 원고로 바꿀까요?')) return;
    setMsId(id);
  }

  async function run() {
    const pdf = pdfRef.current; if (!pdf) return;
    if (blocks.length && !confirm('저장된 변환 결과와 수정 내용을 지우고 다시 변환할까요?')) return;
    setRunning(true);
    try {
      const r = await PdfConvert.convert(pdf, { onProgress: (n: number, t: number, ph: string) => setMsg(`${ph === 'read' ? '글자 읽는 중' : '배치 분석 중'} ${n}/${t}`) });
      setReviewed(new Set()); setPage(1); setSel(null); reconvRef.current = true;
      edit(r.blocks);
      setMsg(`변환했습니다: ${r.stats.pages}쪽 중 2단 ${r.stats.twoColPages}쪽. 저장을 누르면 보관됩니다.`);
    } finally { setRunning(false); }
  }

  async function save() {
    if (!ms) return;
    setSaving(true); setMsg('저장 중…');
    try {
      let bs = renumber(blocks);
      // S-01: 원고 속 편집 지시문을 본문에서 떼어 냄 (이미 판정한 문장은 판정대로)
      const { data: dec } = await sb.from('manuscript_notes').select('note_text,status').eq('manuscript_id', ms.id);
      const ns = NoteSplit.apply(bs, Object.fromEntries((dec || []).map(d => [d.note_text, d.status])));
      bs = ns.blocks as Block[];
      const notes = ns.notes as Note[];
      const bad = badTypes(bs);
      if (bad.length) { setMsg('저장하지 못했습니다: 알 수 없는 블록 종류(' + bad.join(', ') + ')가 있어 기존 내용을 지우지 않고 멈췄습니다.'); return; }
      let r: any = await sb.from('structured_blocks').delete().eq('manuscript_id', ms.id); if (r.error) throw r.error;
      for (let i = 0; i < bs.length; i += 200) {
        r = await sb.from('structured_blocks').insert(bs.slice(i, i + 200).map(b => blockRow(ms.id, b)));
        if (r.error) throw r.error;
      }
      if (notes.length) { r = await sb.from('manuscript_notes').insert(notes.map(n => ({ ...n, manuscript_id: ms.id, detector_version: NoteSplit.version }))); if (r.error) throw r.error; }
      const pend = (dec || []).filter(d => d.status === '확인 필요').length + notes.filter(n => n.status === '확인 필요').length;
      // 이미 확인 완료인 원고는 고쳐 저장해도 완료 유지(다시 변환했거나 확인 필요 지시문이 남으면 풂)
      const status = convertStatus({ numPages, reviewed: reviewed.size, pending: pend, prev: ms.convert_status, reconverted: reconvRef.current });
      r = await sb.from('manuscripts').update({ convert_status: status, converted_at: new Date().toISOString(), reviewed_pages: [...reviewed] }).eq('id', ms.id); if (r.error) throw r.error;
      setBlocks(bs); setDirty(false); reconvRef.current = false;
      setMs({ ...ms, convert_status: status });
      setMsList(l => l?.map(m => (m.id === ms.id ? { ...m, convert_status: status } : m)) ?? l);
      setMsg(<>저장했습니다 ({status}).{(notes.length || pend) ? <> 편집 지시문: 새로 {notes.length}건 (자동 분리 {notes.filter(n => n.level === '확실').length}, 확인 필요 {pend}) → <a href={pageHref('notes', `ms=${ms.id}`)}>편집 지시문 화면</a></> : null}</>);
    } catch (e) {
      setMsg('저장하지 못했습니다: ' + (e as Error).message);
    } finally { setSaving(false); }
  }

  const pb = blocks.filter(b => b.page === page);

  function merge(seq: number) {
    const k = pb.findIndex(b => b.seq === seq), prev = pb[k - 1], cur = pb[k]; if (!prev) return;
    const text = prev.text + (/[가-힣]$/.test(prev.text) && /^[가-힣]/.test(cur.text) ? '' : ' ') + cur.text;
    let bbox = prev.bbox;
    if (prev.bbox && cur.bbox) {
      const x0 = Math.min(prev.bbox.x, cur.bbox.x), y0 = Math.min(prev.bbox.y, cur.bbox.y);
      const x1 = Math.max(prev.bbox.x + prev.bbox.w, cur.bbox.x + cur.bbox.w), y1 = Math.max(prev.bbox.y + prev.bbox.h, cur.bbox.y + cur.bbox.h);
      bbox = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    }
    edit(renumber(blocks.filter(b => b.seq !== seq).map(b => (b.seq === prev.seq ? { ...b, text, bbox, edited: true } : b))));
  }

  function split(seq: number) {
    const ta = taRefs.current[seq]; const pos = ta?.selectionStart ?? 0;
    if (!ta || !pos || pos >= ta.value.length) { setMsg('나눌 위치에 글자 커서를 두고 누르세요.'); return; }
    const i = blocks.findIndex(b => b.seq === seq), b = blocks[i];
    const next = [...blocks];
    next.splice(i, 1, { ...b, text: ta.value.slice(0, pos).trim(), edited: true }, { ...b, text: ta.value.slice(pos).trim(), edited: true, flags: [] });
    edit(renumber(next));
  }

  function toggleReviewed(on: boolean) {
    const r = new Set(reviewed); if (on) r.add(page); else r.delete(page);
    setReviewed(r); setDirty(true); setMsg('저장하지 않은 수정이 있습니다.');
  }

  const counts = blocks.reduce<Record<string, number>>((m, b) => ((m[b.type] = (m[b.type] || 0) + 1), m), {});
  const flagged = blocks.filter(b => b.flags?.length).length;

  return (
    <main>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div><h1>변환 확인</h1><p className="muted" style={{ margin: 0 }}>{ms ? `${ms.filename} · ${numPages || ms.pages || '?'}쪽 · 상태 ${ms.convert_status}` : '원고를 고르세요.'}</p></div>
        <div className="row">
          <label className="note" htmlFor="ms">원고</label>
          <select id="ms" value={msId} onChange={e => changeMs(e.target.value)}>
            {msList && !msList.length && <option value="">PDF 원고가 없습니다</option>}
            {msList?.map(m => <option key={m.id} value={m.id}>{m.filename} · {m.kind} · {m.convert_status}</option>)}
          </select>
        </div>
      </div>

      <section className="card">
        <div className="row">
          <button className="btn" type="button" disabled={!numPages || running} onClick={run}>변환 실행</button>
          <button className="btn ghost" type="button" disabled={!dirty || saving} onClick={save}>저장</button>
          <span className="muted">{msg}</span>
        </div>
        <div className="row">
          {Object.entries(TN).filter(([k]) => counts[k]).map(([k, v]) => <span key={k} className="pill">{v} {counts[k]}</span>)}
          {flagged > 0 && <span className="pill warn">확인 표시 {flagged}</span>}
          {numPages > 0 && <span className={'pill' + (reviewed.size === numPages ? ' ok' : '')}>확인한 쪽 {reviewed.size} / {numPages}</span>}
        </div>
        <p className="note" style={{ margin: 0 }}>2단 읽기 순서, 줄 단위로 끊긴 문단 잇기, 캡션·그림 속 글자 분리를 자동으로 한 뒤, 사람이 쪽마다 확인합니다. 그림 속 글자(회색 점선)는 본문에서 빠집니다. 표는 첫 줄이 표 제목, 둘째 줄이 머리줄이고 칸은 | 로 나눕니다. 노란 표시는 사람이 봐야 할 곳(줄끝 붙임, 쪽 넘김 잇기 등)입니다.</p>
      </section>

      <div className="row">
        {Array.from({ length: numPages }, (_, i) => i + 1).map(n => (
          <button key={n} type="button" className={'btn' + (n === page ? '' : ' ghost')} aria-label={`${n}쪽`} onClick={() => { setPage(n); setSel(null); }}>{n}{reviewed.has(n) ? ' ✓' : ''}</button>
        ))}
      </div>

      <div className={css.split}>
        <div className={css.pagewrap}>
          <canvas ref={canvasRef} />
          {pb.map((b, i) => b.bbox && (
            <div key={b.seq} className={`${css.box} ${css['t-' + b.type] || ''} ${sel === b.seq ? css.sel : ''}`} onClick={() => setSel(b.seq)}
              style={{ left: b.bbox.x * 100 + '%', top: b.bbox.y * 100 + '%', width: b.bbox.w * 100 + '%', height: b.bbox.h * 100 + '%' }}>
              <span>{i + 1}</span>
            </div>
          ))}
        </div>
        <div style={{ display: 'grid', gap: 8 }}>
          {pb.length ? pb.map((b, i) => (
            <div key={b.seq} ref={el => { blkRefs.current[b.seq] = el; }} className={`${css.blk} ${sel === b.seq ? css.sel : ''}`}
              onClick={e => { if (!(e.target as Element).closest('textarea,select,button')) setSel(b.seq); }}>
              <div className="row">
                <b>{i + 1}</b>
                <select aria-label={`블록 ${i + 1} 종류`} value={b.type} onChange={e => patch(b.seq, { type: e.target.value })}>
                  {Object.entries(TN).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
                <button className="btn ghost" type="button" disabled={i === 0} title="앞 블록에 합치기" onClick={() => merge(b.seq)}>위와 합치기</button>
                <button className="btn ghost" type="button" title="글자 커서 위치에서 나누기" onClick={() => split(b.seq)}>나누기</button>
              </div>
              {!!b.flags?.length && <div className={css.flag}>⚑ {b.flags.join(' · ')}</div>}
              <textarea ref={el => { taRefs.current[b.seq] = el; }} aria-label={`블록 ${i + 1} 내용`} rows={b.type === 'table' ? 10 : undefined} value={b.text} onChange={e => patch(b.seq, { text: e.target.value })} />
            </div>
          )) : <p className="note">{numPages ? '이 쪽에는 블록이 없습니다.' : ''}</p>}
          {numPages > 0 && (
            <div className="row"><label className="note"><input type="checkbox" checked={reviewed.has(page)} onChange={e => toggleReviewed(e.target.checked)} /> 이 쪽 확인 완료</label></div>
          )}
        </div>
      </div>
    </main>
  );
}
