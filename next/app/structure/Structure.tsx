'use client';
// 원고 구조 확인: HWPX·DOCX 원고를 구조화 블록으로 바꾸고, 모양으로 추정한 제목(확신도 '중간')을 사람이 확인. 기존 structure.html.
import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { sb } from '@/lib/supabase';
import { pageHref } from '@/lib/stages';
import { useAuth } from '@/components/AuthProvider';
import { Hwpx } from '@/lib/engine/hwpx';
import { Docx } from '@/lib/engine/docx';
import { NoteSplit } from '@/lib/engine/notesplit';
import { findDialogs } from '@/lib/dialog';
import { isPdfName, classifyPdf, PDF_TYPES, type PdfBlock } from '@/lib/pdfstructure';
import css from './structure.module.css';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Ms = { id: string; filename: string; kind: string; convert_status: string; book_id: string; storage_path: string; converted_at: string | null };
type Blk = { id: number | string; seq: number; type: string; text: string | null; infer_rule: string | null; infer_confidence: string | null; confirmed_at: string | null; page?: number | null; meta?: Record<string, unknown> | null };
type Msg = { node: React.ReactNode; bad?: boolean } | null;

const TYPES: Record<string, string> = { h1: '절 제목', h2: '중제목', h3: '소제목', h4: '세부 제목', lead: '도입문', para: '본문', dialog: '대화' };
const isPdf = (m: Ms) => isPdfName(m.filename);
const isStructured = (m: Ms) => /\.(hwpx|docx)$/i.test(m.filename || '') || (isPdf(m) && m.convert_status !== '변환 전');
const fmt = (t: string | null) => (t ? new Date(t).toLocaleString('ko-KR', { dateStyle: 'short', timeStyle: 'short' }) : '');
const need = (b: Blk) => b.infer_confidence === '중간' && !b.confirmed_at;
const PDF_SHOWN = ['part', 'h1', 'h2', 'h3', 'break', 'skip', 'heading'];
// PDF 원고 개요에 올릴 블록: 규칙·사람이 건드린 것(meta.orig, 'PDF:' 규칙), PDF 제목 종류, 확인 남은 것 전부
const pdfTouched = (b: Blk) => PDF_SHOWN.includes(b.type) || !!b.meta?.orig || (b.infer_rule || '').startsWith('PDF:') || need(b);
// 목차 쪽으로 뺀 줄(높음): 기본은 접어 두고 토글로 펼침
const tocSkip = (b: Blk) => b.type === 'skip' && b.infer_rule === 'PDF: 목차 쪽' && b.infer_confidence === '높음' && !b.confirmed_at;

export function Structure() {
  const want = useSearchParams().get('ms');
  const { session } = useAuth();
  const uid = session?.user.id ?? null;
  const [mss, setMss] = useState<Ms[] | null>(null);
  const [cur, setCur] = useState<string | undefined>(undefined);
  const [blocks, setBlocks] = useState<Blk[]>([]);
  const [onlyNeed, setOnlyNeed] = useState(false);
  const [showToc, setShowToc] = useState(false);
  const [showDialog, setShowDialog] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);

  const loadMs = useCallback(async (pick?: string | null) => {
    const { data } = await sb.from('manuscripts').select('id,filename,kind,convert_status,book_id,storage_path,converted_at').order('created_at', { ascending: false });
    const list = ((data as Ms[]) || []).filter(isStructured);
    setMss(list);
    setCur(c => { const w = pick ?? c; return w && list.some(m => m.id === w) ? w : list[0]?.id; });
  }, []);

  const loadBlocks = useCallback(async (id: string) => {
    const { data } = await sb.from('structured_blocks').select('*').eq('manuscript_id', id).order('seq');
    setBlocks((data as Blk[]) || []);
  }, []);

  useEffect(() => { sb.from('manuscripts').select('id,filename,kind,convert_status,book_id,storage_path,converted_at').order('created_at', { ascending: false }).then(({ data }) => {
    const list = ((data as Ms[]) || []).filter(isStructured);
    setMss(list); setCur(want && list.some(m => m.id === want) ? want : list[0]?.id);
  }); }, [want]);

  useEffect(() => {
    if (!cur) return;
    let alive = true;
    sb.from('structured_blocks').select('*').eq('manuscript_id', cur).order('seq').then(({ data }) => { if (alive) setBlocks((data as Blk[]) || []); });
    return () => { alive = false; };
  }, [cur]);

  // 시험용(개발 서버에서만): 저장하지 않고 변환기만 돌려 볼 수 있게 노출
  useEffect(() => {
    if (process.env.NODE_ENV === 'production') return;
    (window as any).__engines = { Hwpx, Docx, NoteSplit, sb };
    return () => { delete (window as any).__engines; };
  }, []);

  const m = mss?.find(x => x.id === cur);

  function pickMs(id: string) {
    setCur(id); setMsg(null);
    window.history.replaceState(null, '', '?ms=' + id);
  }

  async function convert() {
    if (!m) return;
    if (blocks.length && !confirm('이미 변환한 블록과 확인 기록을 지우고 다시 변환할까요?')) return;
    setBusy(true); setMsg({ node: '원본을 받는 중…' });
    try {
      const { data: file, error: de } = await sb.storage.from('manuscripts').download(m.storage_path); if (de || !file) throw de;
      // eslint-disable-next-line react-hooks/purity -- performance.now()는 클릭 처리(async 이벤트 함수) 안에서만 불려 렌더 순수성과 무관. 규칙이 async 함수 안 호출을 렌더로 오인함
      setMsg({ node: '구조 추정 중…' }); const t0 = performance.now();
      const r: any = await (/\.docx$/i.test(m.filename) ? Docx : Hwpx).convert(file, { chapterId: m.id.slice(0, 8) });
      // 그림 원본을 비공개 보관함에 함께 보관
      const imgPath: Record<string, string> = {};
      for (const [i, im] of (r.images as any[]).entries()) {
        setMsg({ node: `그림 보관 중 ${i + 1}/${r.images.length}` });
        const path = `${m.book_id}/${m.id}/images/${im.file}`;
        const up = await sb.storage.from('manuscripts').upload(path, im.blob, { upsert: true, contentType: im.blob.type || 'image/png' });
        if (!up.error) imgPath[im.file] = path;
      }
      // S-01: 편집 지시문 분리 (본문·캡션 글자 기준)
      let rows: any[] = r.blocks.map((b: any) => ({
        seq: b.seq, type: b.type, text: Hwpx.blockText(b),
        meta: { id: b.id, no: b.no || null, en: b.en || null, caption: b.caption ?? null, head: b.head || null, rows: b.rows || null, grid: b.grid || null, items: b.items || null, kind: b.kind || null, special: b.special || null, images: (b.images || []).map((i: any) => ({ file: i.file, w: i.w, h: i.h, path: imgPath[i.file] || null })) },
        infer_rule: b.infer?.rule || null, infer_confidence: b.infer?.confidence || null,
      }));
      const { data: dec } = await sb.from('manuscript_notes').select('note_text,status').eq('manuscript_id', m.id);
      const ns: any = NoteSplit.apply(rows, Object.fromEntries((dec || []).map(d => [d.note_text, d.status])));
      rows = ns.blocks;
      setMsg({ node: '저장 중…' });
      let q: any = await sb.from('structured_blocks').delete().eq('manuscript_id', m.id); if (q.error) throw q.error;
      for (let i = 0; i < rows.length; i += 200) {
        q = await sb.from('structured_blocks').insert(rows.slice(i, i + 200).map(x => ({ manuscript_id: m.id, seq: x.seq, page: null, type: x.type, text: x.text, flags: x.infer_confidence === '중간' ? ['구조 추정: 확인 필요'] : [], edited: !!x.edited, meta: x.meta, infer_rule: x.infer_rule, infer_confidence: x.infer_confidence })));
        if (q.error) throw q.error;
      }
      if (ns.notes.length) { q = await sb.from('manuscript_notes').insert(ns.notes.map((n: any) => ({ ...n, manuscript_id: m.id, detector_version: NoteSplit.version }))); if (q.error) throw q.error; }
      q = await sb.from('manuscripts').update({ convert_status: '변환됨', converted_at: new Date().toISOString() }).eq('id', m.id); if (q.error) throw q.error;
      const nMid = rows.filter(x => x.infer_confidence === '중간').length;
      // eslint-disable-next-line react-hooks/purity -- 위와 같은 이유(클릭 처리 함수 안의 performance.now(), 렌더 중 호출 아님)
      setMsg({ node: <>변환했습니다: 블록 {rows.length}개 · 그림 {Object.keys(imgPath).length}/{r.images.length}개 보관 · {Math.round(performance.now() - t0)}ms. 확인할 제목 {nMid}곳{ns.notes.length ? <> · 편집 지시문 {ns.notes.length}건 → <a href={pageHref('notes', `ms=${m.id}`)}>편집 지시문 화면</a></> : null}</> });
      await loadMs(m.id); await loadBlocks(m.id);
    } catch (e: any) {
      setMsg({ node: '변환하지 못했습니다: ' + (e?.message || e), bad: true });
    } finally { setBusy(false); }
  }

  async function assignLevels() {
    if (!m || !isPdf(m)) return;
    setBusy(true); setMsg({ node: '제목 단계 정하는 중…' });
    try {
      const patches = classifyPdf(blocks as unknown as PdfBlock[]);
      for (const p of patches) {
        const upd: Record<string, unknown> = { type: p.type, infer_rule: p.infer_rule, infer_confidence: p.infer_confidence, meta: p.meta };
        if (p.text !== undefined) upd.text = p.text;
        const { error } = await sb.from('structured_blocks').update(upd).eq('manuscript_id', m.id).eq('seq', p.seq);
        if (error) throw error;
      }
      if (patches.length) {
        const old = new Map(blocks.map(x => [x.seq, x.type]));
        const rows = patches.map(p => ({ manuscript_id: m.id, block_seq: p.seq, before_type: old.get(p.seq) ?? null, after_type: p.type, action: 'PDF 단계 자동 지정', changed_by: uid }));
        const { error: le } = await sb.from('structure_log').insert(rows);
        if (le) throw le;
      }
      await loadBlocks(m.id);
      const { data } = await sb.from('structured_blocks').select('type').eq('manuscript_id', m.id);
      const n = (t: string) => ((data as { type: string }[]) || []).filter(x => x.type === t).length;
      setMsg({ node: `부 ${n('part')} · 장 ${n('h1')} · 소제목 ${n('h2')} · 장면 구분 ${n('break')} · 뺌 ${n('skip')}으로 정했습니다` });
    } catch (e: any) {
      setMsg({ node: '제목 단계를 정하지 못했습니다: ' + (e?.message || e), bad: true });
    } finally { setBusy(false); }
  }

  async function findDialogParas() {
    if (!m) return;
    setBusy(true); setMsg({ node: '대화 문단 찾는 중…' });
    try {
      const seqs = findDialogs(blocks);
      for (const seq of seqs) {
        const { error } = await sb.from('structured_blocks').update({ type: 'dialog' }).eq('manuscript_id', m.id).eq('seq', seq);
        if (error) throw error;
      }
      if (seqs.length) {
        const rows = seqs.map(seq => ({ manuscript_id: m.id, block_seq: seq, before_type: 'para', after_type: 'dialog', action: '대화 자동 지정', changed_by: uid }));
        const { error: le } = await sb.from('structure_log').insert(rows);
        if (le) throw le;
      }
      await loadBlocks(m.id);
      const { data } = await sb.from('structured_blocks').select('type').eq('manuscript_id', m.id);
      const total = ((data as { type: string }[]) || []).filter(x => x.type === 'dialog').length;
      setMsg({ node: seqs.length ? `대화 문단 ${seqs.length}개를 정했습니다(모두 ${total}개).` : `새로 찾은 대화 문단이 없습니다(모두 ${total}개).` });
    } catch (e: any) {
      setMsg({ node: '대화 문단을 찾지 못했습니다: ' + (e?.message || e), bad: true });
    } finally { setBusy(false); }
  }

  async function setBlock(b: Blk, patch: Partial<Blk>, action: string) {
    const at = new Date().toISOString();
    const { error } = await sb.from('structured_blocks').update({ ...patch, confirmed_by: uid, confirmed_at: at, edited: true }).eq('id', b.id);
    if (error) { setMsg({ node: error.message, bad: true }); return; }
    await sb.from('structure_log').insert({ manuscript_id: cur, block_seq: b.seq, before_type: b.type, after_type: patch.type || b.type, action, changed_by: uid });
    setBlocks(bs => bs.map(x => (x.id === b.id ? { ...x, ...patch, confirmed_at: at } : x)));
  }

  async function markDone() {
    if (!cur) return;
    const { error } = await sb.from('manuscripts').update({ convert_status: '확인 완료' }).eq('id', cur);
    setMsg(error ? { node: error.message, bad: true } : { node: '원고를 확인 완료로 바꿨습니다.' });
    await loadMs(cur); await loadBlocks(cur);
  }

  const pdf = !!m && isPdf(m);
  const types = pdf ? PDF_TYPES : TYPES;
  const nToc = pdf ? blocks.filter(tocSkip).length : 0;
  const nDialog = blocks.filter(b => b.type === 'dialog').length;
  const base = pdf
    ? blocks.filter(b => pdfTouched(b) && (showToc || !tocSkip(b)))
    : blocks.filter(b => /^h[1-4]$/.test(b.type) || b.type === 'lead' || b.infer_confidence);
  const inBase = new Set(base.map(b => b.id));
  const heads = showDialog ? [...base, ...blocks.filter(b => b.type === 'dialog' && !inBase.has(b.id))].sort((x, y) => x.seq - y.seq) : base;
  const nHeading = blocks.filter(b => b.type === 'heading').length;
  const nType = (t: string) => blocks.filter(b => b.type === t).length;
  const nNeed = blocks.filter(need).length;
  const c = (k: string) => blocks.filter(b => b.infer_confidence === k).length;
  const list = onlyNeed ? heads.filter(need) : heads;

  return (
    <main>
      <div>
        <h1>원고 구조 확인 (HWPX·DOCX·PDF)</h1>
        <p className="muted" style={{ margin: 0 }}>한글(HWPX)·Word(DOCX) 원고를 브라우저에서 구조화 블록으로 바꿉니다. 저자가 제목 스타일(한글 &apos;개요 1~4&apos;, Word &apos;Heading 1~4&apos;)을 썼으면 그대로 쓰고, 스타일 없이 굵은 글씨·표 상자·번호로만 표시했으면 <b>모양으로 추정</b>합니다. 번호 없는 굵은 제목처럼 순서로만 정한 곳은 <b>확신도 &apos;중간&apos;</b>이라 사람이 확인해야 하고, 확인 전에는 원고를 &apos;확인 완료&apos;로 바꿀 수 없습니다.</p>
      </div>
      <div className="row">
        <label className="note" htmlFor="ms">원고</label>
        <select id="ms" style={{ minWidth: '16em' }} value={cur ?? ''} onChange={e => pickMs(e.target.value)}>
          {mss && !mss.length && <option value="">HWPX·DOCX·PDF 원고가 없습니다 (원고 입력에서 올려 주세요)</option>}
          {mss?.map(x => <option key={x.id} value={x.id}>{x.filename} · {x.convert_status}</option>)}
        </select>
        {pdf
          ? <button className="btn" type="button" disabled={!cur || busy || !blocks.length} onClick={assignLevels}>제목 단계 정하기</button>
          : <button className="btn" type="button" disabled={!cur || busy} onClick={convert}>변환하기</button>}
        <button className="btn" type="button" disabled={!cur || busy || !blocks.length} onClick={findDialogParas}>대화 문단 찾기</button>
        {m && <span className="note">상태 {m.convert_status}{m.converted_at ? ' · 변환 ' + fmt(m.converted_at) : ''}</span>}
      </div>
      {msg && <div className={'msg' + (msg.bad ? ' bad' : '')}>{msg.node}</div>}

      <section className="card" aria-labelledby="o-h">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2 id="o-h">제목 체계 <span className="pill">{list.length} / {heads.length}</span></h2>
          <div className="row">
            {pdf ? <span className="pill">부 {nType('part')} · 장 {nType('h1')} · 소제목 {nType('h2')} · 장면 구분 {nType('break')} · 뺌 {nType('skip')}</span> : <>
              <span className="pill">스타일 {c('스타일')}</span><span className="pill ok">모양·높음 {c('높음')}</span>
              <span className="pill warn">모양·중간 {c('중간')}</span></>}<span className={'pill ' + (nNeed ? 'bad' : 'ok')}>확인 남음 {nNeed}</span>
          </div>
        </div>
        <div className="row">
          <label className="note"><input type="checkbox" checked={onlyNeed} onChange={e => setOnlyNeed(e.target.checked)} /> 확인할 곳만 보기</label>
          {pdf && <label className="note"><input type="checkbox" checked={showToc} onChange={e => setShowToc(e.target.checked)} /> 목차 쪽 블록도 보기 ({nToc})</label>}
          <label className="note"><input type="checkbox" checked={showDialog} onChange={e => setShowDialog(e.target.checked)} /> 대화 문단도 보기 ({nDialog})</label>
          <button className="btn ghost" type="button" disabled={!blocks.length || nNeed > 0 || (pdf && nHeading > 0) || m?.convert_status === '확인 완료'} onClick={markDone}>원고 확인 완료로 바꾸기</button>
        </div>
        {pdf && nHeading > 0 && <p className="note">제목 단계를 아직 정하지 않았습니다. &apos;제목 단계 정하기&apos;를 누르세요.</p>}
        <div className={css.outline}>
          {!blocks.length && !list.length ? <p className="note">원고를 고르고 변환하거나, 이미 변환한 원고를 고르세요.</p>
            : !list.length ? <p className="note">확인할 제목이 없습니다.</p>
            : list.map(b => (
              <div key={b.id} className={`${css.ol} ${css[(pdf ? 'pv-' : 'lv-') + b.type] || ''} ${need(b) ? css.need : ''}`}>
                <select aria-label={`블록 ${b.seq} 종류`} value={b.type} onChange={e => setBlock(b, { type: e.target.value }, '종류 바꿈')}>
                  {Object.entries(types).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  {!types[b.type] && <option value={b.type}>{b.type}</option>}
                </select>
                <div className={css.t}>{b.text}<small>{b.infer_rule || ''}{b.infer_confidence ? ' · ' + b.infer_confidence : ''}{b.confirmed_at ? ' · 확인함 ' + fmt(b.confirmed_at) : ''}</small></div>
                {need(b)
                  ? <button type="button" className="btn" onClick={() => setBlock(b, {}, '추정 맞음')}>맞음</button>
                  : <span className={'pill ' + (b.infer_confidence === '중간' ? 'ok' : '')}>{b.infer_confidence === '중간' ? '확인함' : (b.infer_confidence || '-')}</span>}
              </div>
            ))}
        </div>
      </section>

      <section className="card" aria-labelledby="b-h">
        <h2 id="b-h">전체 블록 <span className="pill">{blocks.length}</span></h2>
        <div className="tbl">
          <table>
            <thead><tr><th>#</th><th>종류</th><th>내용</th></tr></thead>
            <tbody>
              {blocks.map(b => (
                <tr key={b.id}><td>{b.seq}</td><td><span className={'pill ' + (need(b) ? 'warn' : '')}>{b.type}</span></td><td className="note" style={{ overflowWrap: 'anywhere' }}>{(b.text || '').slice(0, 160)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
