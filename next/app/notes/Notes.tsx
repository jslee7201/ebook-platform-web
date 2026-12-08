'use client';
// 원고 속 편집 지시문: 변환 저장 때 찾은 '편집자에게 남긴 작업 지시'를 판정·처리. 규칙 시험(저장 안 함). 기존 notes.html.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { sb } from '@/lib/supabase';
import { pageHref } from '@/lib/stages';
import { NoteSplit } from '@/lib/engine/notesplit';
import css from './notes.module.css';

type Ms = { id: string; filename: string; kind: string; convert_status: string; book_id: string };
type Note = { id: number; block_seq: number; note_text: string; rule: string; level: string; status: string; task_memo: string | null; decided_at: string | null };
type Blk = { seq: number; type: string; page: number | null; text: string | null };
type Log = { note_id: number; changed_at: string; action: string; memo: string | null };

const ST: Record<string, string> = { '확인 필요': 'warn', '지시문(할 일)': 'bad', '처리 완료': 'ok', '본문 유지': '' };
const RULES_TEXT = (NoteSplit.RULES as { id: string; level: string }[]).map(r => `${r.id}(${r.level})`).join(', ');
const fmt = (t: string | null) => (t ? new Date(t).toLocaleString('ko-KR', { dateStyle: 'short', timeStyle: 'short' }) : '');

function Context({ n, b }: { n: Note; b?: Blk }) {
  if (!b) return <span className="note">블록이 없습니다(다시 변환됨)</span>;
  const t = b.text || '', k = n.note_text, i = t.indexOf(k);
  return (
    <>{b.type} · {b.page}쪽 — {i >= 0 ? <>{t.slice(0, i)}<mark>{k}</mark>{t.slice(i + k.length)}</> : <>{t} <span className="pill">본문에서 빠짐</span></>}</>
  );
}

export function Notes() {
  const want = useSearchParams().get('ms');
  const [mss, setMss] = useState<Ms[] | null>(null);
  const [pending, setPending] = useState<Record<string, number>>({});
  const [cur, setCur] = useState<string | undefined>(undefined);
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [blocks, setBlocks] = useState<Record<number, Blk>>({});
  const [logs, setLogs] = useState<Record<number, Log[]>>({});
  const [fs, setFs] = useState('');
  const [err, setErr] = useState('');
  const [tk, setTk] = useState('para');
  const [tin, setTin] = useState('');
  const dlg = useRef<HTMLDialogElement>(null);
  const [doing, setDoing] = useState<Note | null>(null);
  const [memo, setMemo] = useState('');

  const loadMs = useCallback(async (pick?: string | null) => {
    const [{ data }, { data: cnt }] = await Promise.all([
      sb.from('manuscripts').select('id,filename,kind,convert_status,book_id').order('created_at', { ascending: false }),
      sb.from('manuscript_notes').select('manuscript_id,status'),
    ]);
    const list = (data as Ms[]) || [];
    const c: Record<string, number> = {};
    (cnt || []).forEach(x => { if (x.status === '확인 필요') c[x.manuscript_id] = (c[x.manuscript_id] || 0) + 1; });
    setMss(list); setPending(c);
    setCur(prev => { const w = pick ?? prev; return w && list.some(m => m.id === w) ? w : list[0]?.id; });
  }, []);

  const load = useCallback(async (id: string) => {
    const [{ data: n }, { data: b }] = await Promise.all([
      sb.from('manuscript_notes').select('*').eq('manuscript_id', id).order('block_seq'),
      sb.from('structured_blocks').select('seq,type,page,text').eq('manuscript_id', id),
    ]);
    const ns = (n as Note[]) || [];
    const lg: Record<number, Log[]> = {};
    if (ns.length) {
      const { data } = await sb.from('manuscript_note_log').select('*').in('note_id', ns.map(x => x.id)).order('changed_at');
      ((data as Log[]) || []).forEach(l => (lg[l.note_id] ||= []).push(l));
    }
    setNotes(ns); setBlocks(Object.fromEntries(((b as Blk[]) || []).map(x => [x.seq, x]))); setLogs(lg);
  }, []);

  // 두 함수 모두 응답을 받은 뒤(await 뒤)에만 상태를 바꿈
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { loadMs(want); }, [loadMs, want]);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (cur) load(cur); }, [cur, load]);

  function pickMs(id: string) { setCur(id); window.history.replaceState(null, '', '?ms=' + id); }

  async function act(id: number, action: string, m?: string) {
    const { error } = await sb.rpc('decide_manuscript_note', { p_id: id, p_action: action, p_memo: m || null });
    setErr(error ? '처리하지 못했습니다: ' + error.message : '');
    await loadMs(cur); if (cur) await load(cur);
  }
  function keep(n: Note) { if (confirm('이 문장을 본문(인쇄되는 글)으로 되돌릴까요?')) act(n.id, '본문 유지'); }
  function openDone(n: Note) { setDoing(n); setMemo(''); dlg.current?.showModal(); }
  function submitDone(e: React.FormEvent) {
    e.preventDefault(); const m = memo.trim(); if (!m || !doing) return;
    dlg.current?.close(); act(doing.id, '처리 완료', m);
  }

  const m = mss?.find(x => x.id === cur);
  const all = notes ?? [];
  const list = all.filter(n => !fs || n.status === fs);
  const test = tin.trim() ? NoteSplit.detect(tin, { kind: tk }) as { notes: { level: string; rule: string; text: string }[]; keep: string } : null;

  return (
    <main>
      <div>
        <h1>원고 속 편집 지시문</h1>
        <p className="muted" style={{ margin: 0 }}>저자가 본문·캡션 안에 편집자에게 남긴 작업 지시(&quot;그림은 원본 사용&quot;, &quot;B에 백혈구 표기&quot; 등)를 변환 저장 때 자동으로 찾습니다. <b>확실</b>한 것은 본문에서 빼서 할 일로 넘기고, <b>의심</b>스러운 것은 본문에 둔 채 판정을 기다립니다. 의심 항목이 남아 있으면 원고를 &apos;확인 완료&apos;로 바꿀 수 없습니다.</p>
      </div>
      <div className="row">
        <label className="note" htmlFor="ms">원고</label>
        <select id="ms" style={{ minWidth: '16em' }} value={cur ?? ''} onChange={e => pickMs(e.target.value)}>
          {mss && !mss.length && <option>원고가 없습니다</option>}
          {mss?.map(x => <option key={x.id} value={x.id}>{x.filename} · {x.convert_status}{pending[x.id] ? ` · 확인 필요 ${pending[x.id]}` : ''}</option>)}
        </select>
        {m && <span className="note">상태 {m.convert_status} · <a href={pageHref('convert')}>변환 확인에서 열기</a></span>}
      </div>

      <section className="card" aria-labelledby="l-h">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2 id="l-h">지시문 {notes && <span className="pill">{list.length} / {all.length}</span>}</h2>
          <div className="row">
            <label className="note" htmlFor="fs">상태</label>
            <select id="fs" value={fs} onChange={e => setFs(e.target.value)}><option value="">전체</option>{Object.keys(ST).map(s => <option key={s}>{s}</option>)}</select>
          </div>
        </div>
        <div className="row">{Object.keys(ST).map(s => <span key={s} className={'pill ' + ST[s]}>{s} {all.filter(n => n.status === s).length}</span>)}</div>
        <div style={{ display: 'grid', gap: 10 }}>
          {mss && !mss.length ? <p className="note">원고가 없습니다.</p>
            : !notes ? <p className="note">불러오는 중…</p>
            : !list.length ? <p className="note">이 원고에서 찾은 편집 지시문이 없습니다.</p>
            : list.map(n => (
              <article key={n.id} className={css.n}>
                <div className="row">
                  <span className={'pill ' + ST[n.status]}>{n.status}</span>
                  <span className={'pill ' + (n.level === '확실' ? '' : 'warn')}>{n.level} · {n.rule}</span>
                  <span className="note">블록 {n.block_seq}</span>
                </div>
                <div className={css.say}>“{n.note_text}”</div>
                <div className={css.ctx}><Context n={n} b={blocks[n.block_seq]} /></div>
                {n.task_memo && <div className="note"><b>처리:</b> {n.task_memo} · {fmt(n.decided_at)}</div>}
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <details>
                    <summary className="note">기록 {(logs[n.id] || []).length}건</summary>
                    <ol className="note">{(logs[n.id] || []).map((l, i) => <li key={i}>{fmt(l.changed_at)} · {l.action}{l.memo ? ' — ' + l.memo : ''}</li>)}</ol>
                  </details>
                  <div className="row">
                    {n.status === '확인 필요' && <button className="btn" type="button" onClick={() => act(n.id, '지시문 맞음')}>지시문 맞음 (본문에서 빼기)</button>}
                    {n.status === '지시문(할 일)' && <button className="btn" type="button" onClick={() => openDone(n)}>처리 완료</button>}
                    {n.status !== '본문 유지' && <button className="btn ghost" type="button" onClick={() => keep(n)}>본문 유지</button>}
                  </div>
                </div>
              </article>
            ))}
        </div>
        {err && <div className="msg bad">{err}</div>}
      </section>

      <section className="card" aria-labelledby="t-h">
        <h2 id="t-h">규칙 시험</h2>
        <p className="note" style={{ margin: 0 }}>원고 문장을 붙여 넣으면 어떤 문장이 지시문으로 잡히는지 바로 보여 줍니다(저장하지 않음). 규칙: {RULES_TEXT}</p>
        <div className="row">
          <label className="note" htmlFor="tk">블록 종류</label>
          <select id="tk" value={tk} onChange={e => setTk(e.target.value)}><option value="para">본문</option><option value="figure">그림 캡션</option><option value="activity">활동·문제</option><option value="quote">인용문</option></select>
        </div>
        <textarea value={tin} onChange={e => setTin(e.target.value)} placeholder="예: 세포의 여러 가지 모양. A. 편평세포. 지시선과 텍스트는 직접 편집해야 합니다(그림은 원본 사용)" />
        <div className={css.out}>
          {test && (test.notes.length
            ? test.notes.map(n => `• [${n.level} · ${n.rule}] ${n.text}`).join('\n') + `\n\n본문에 남는 글: ${test.keep}`
            : '지시문으로 잡힌 문장이 없습니다.')}
        </div>
      </section>

      <dialog ref={dlg}>
        <form onSubmit={submitDone} style={{ display: 'grid', gap: 12 }}>
          <h2>처리 완료</h2>
          <p className="note" style={{ margin: 0 }}>{doing?.note_text}</p>
          <label className="note" htmlFor="dm">무엇을 처리했나요?</label>
          <input id="dm" required value={memo} onChange={e => setMemo(e.target.value)} placeholder="예: 그림 2.2 지시선·글자를 새로 그림 (재작업 지시서 B)" />
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button className="btn ghost" type="button" onClick={() => dlg.current?.close()}>닫기</button>
            <button className="btn" type="submit">완료</button>
          </div>
        </form>
      </dialog>
    </main>
  );
}
