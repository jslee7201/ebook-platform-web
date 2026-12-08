'use client';
// 원서 의문점 감수: 확인·기각·보류 판정, 한국어판 역주 목록, 원출판사 전달 목록(내려받기·전달 처리), 실시간 반영. 기존 queries.html.
import { useCallback, useEffect, useRef, useState } from 'react';
import { sb } from '@/lib/supabase';
import { useAuth } from '@/components/AuthProvider';
import css from './queries.module.css';

type Id = number | string;
type Book = { id: string; title: string; work_type: string };
type Q = {
  id: Id; book_id: string; code: string; location: string; category: string; status: string; sent_batch: string | null; sent_at: string | null;
  ai_confidence: string | null; source_excerpt: string; issue_ko: string; suggested_en: string | null; verdict_note: string | null;
  reviewed_at: string | null; translator_note_ko: string | null; report_en: string | null; block_id: string | null; chapter: string | number; page: number | null;
};
type Log = { query_id: Id; action: string; changed_at: string; changed_by: string | null };
type Form = { status: string; verdict: string; tn: string; rep: string };

const ST: Record<string, string> = { '검토 대기': '', '확인': 'ok', '기각': 'bad', '보류': 'warn', '전달': 'ok' };
const chEn = (c: Q['chapter']) => 'Chapter ' + parseInt(String(c).replace(/\D/g, ''), 10);
const locEn = (q: Q) => `${chEn(q.chapter)}, p. ${q.page ?? '?'}`;
const fmt = (t: string | null) => (t ? new Date(t).toLocaleString('ko-KR', { dateStyle: 'short', timeStyle: 'short' }) : '');

function report(items: Q[], b?: Book) {
  return `# Queries on the source text\n\nKorean edition: ${b?.title || ''}\nPrepared during translation and confirmed by the Korean medical reviewer.\nItems: ${items.length}\n\n` +
    items.map((q, i) => `${i + 1}. ${locEn(q)} (${q.code})\n   Original: "${q.source_excerpt}"\n   ${(q.report_en || '(English note missing)').replace(/\n/g, '\n   ')}`).join('\n\n') +
    `\n\nThese notes are offered to help a future printing or edition. In the Korean edition we follow the original text and add a translator's note where needed.\n`;
}

export function Queries() {
  const { profile } = useAuth();
  const isAdmin = profile?.role === 'admin';
  const [books, setBooks] = useState<Book[]>([]);
  const [cur, setCur] = useState<string | undefined>(undefined);
  const [qs, setQs] = useState<Q[]>([]);
  const [logs, setLogs] = useState<Record<string, Log[]>>({});
  const [listErr, setListErr] = useState('');
  const [flash, setFlash] = useState<Id | null>(null);
  const [live, setLive] = useState<{ t: string; ok?: boolean }>({ t: '연결 중…' });
  const [fs, setFs] = useState(''); const [fc, setFc] = useState('');
  const [batch, setBatch] = useState('');
  const [pmsg, setPmsg] = useState<{ t: string; bad: boolean } | null>(null);
  const curRef = useRef<string | undefined>(undefined);

  const loadBooks = useCallback(async () => {
    const { data } = await sb.from('books').select('id,title,work_type').order('title');
    const list = (data as Book[]) || [];
    setBooks(list);
    setCur(prev => prev ?? (list.find(b => b.work_type === '번역서') || list[0])?.id);
  }, []);

  const loadQs = useCallback(async (book: string, fl?: Id) => {
    const { data, error } = await sb.from('source_queries').select('*').eq('book_id', book).order('code');
    if (error) { setListErr(error.message); return; }
    const list = data as Q[]; const lg: Record<string, Log[]> = {};
    if (list.length) {
      const { data: l } = await sb.from('source_query_log').select('query_id,action,changed_at,changed_by').in('query_id', list.map(q => q.id)).order('changed_at');
      ((l as Log[]) || []).forEach(x => (lg[String(x.query_id)] ||= []).push(x));
    }
    if (curRef.current !== book) return;
    setListErr(''); setQs(list); setLogs(lg); setFlash(fl ?? null);
  }, []);

  // 응답을 받은 뒤(await 뒤)에만 상태를 바꿈
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { loadBooks(); }, [loadBooks]);
  useEffect(() => {
    curRef.current = cur;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (cur) loadQs(cur);
  }, [cur, loadQs]);

  // 실시간: 지금 보고 있는 책의 항목이 바뀌면 다시 불러오고 그 항목을 깜빡임
  useEffect(() => {
    const ch = sb.channel('source_queries').on('postgres_changes', { event: '*', schema: 'public', table: 'source_queries' }, p => {
      const n = p.new as Partial<Q> | undefined;
      if (!n || n.book_id !== curRef.current || !curRef.current) return;
      loadQs(curRef.current, n.id);
    }).subscribe(st => { if (st === 'SUBSCRIBED') setLive({ t: '실시간 연결됨', ok: true }); });
    return () => { sb.removeChannel(ch); };
  }, [loadQs]);

  // ---------- 판정 대화상자 ----------
  const dlg = useRef<HTMLDialogElement>(null);
  const [editing, setEditing] = useState<Q | null>(null);
  const [form, setForm] = useState<Form>({ status: '검토 대기', verdict: '', tn: '', rep: '' });
  const [dmsg, setDmsg] = useState('');
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLTextAreaElement | HTMLSelectElement>) => setForm(f => ({ ...f, [k]: e.target.value }));

  function openEdit(q: Q) {
    setEditing(q);
    setForm({ status: q.status === '전달' ? '확인' : q.status, verdict: q.verdict_note || '', tn: q.translator_note_ko || '', rep: q.report_en || '' });
    setDmsg(''); dlg.current?.showModal();
  }
  function fillTpl() {
    const q = editing; if (!q) return;
    setForm(f => ({ ...f, rep: `Issue: [reason in English]\nSuggested reading: "${q.suggested_en || ''}"` }));
  }
  async function save(e: React.FormEvent) {
    e.preventDefault(); if (!editing) return;
    const st = form.status, v = form.verdict.trim();
    if (['확인', '기각'].includes(st) && !v) { setDmsg('확인·기각 판정에는 감수 의견을 적어 주세요.'); return; }
    const row = { status: editing.status === '전달' && st === '확인' ? '전달' : st, verdict_note: v || null, translator_note_ko: form.tn.trim() || null, report_en: form.rep.trim() || null };
    const { error } = await sb.from('source_queries').update(row).eq('id', editing.id);
    if (error) { setDmsg('저장하지 못했습니다: ' + error.message); return; }
    dlg.current?.close(); if (cur) loadQs(cur);
  }

  // ---------- 계산 ----------
  const book = books.find(x => x.id === cur);
  const cnt = (s: string) => qs.filter(q => q.status === s).length;
  const list = qs.filter(q => (!fs || q.status === fs) && (!fc || q.category === fc));
  const tn = qs.filter(q => ['확인', '전달'].includes(q.status) && q.translator_note_ko);
  const ok = qs.filter(q => q.status === '확인');
  const miss = ok.filter(q => !(q.report_en || '').trim());
  const batches: Record<string, { n: number; at: string | null }> = {};
  qs.filter(q => q.status === '전달').forEach(q => { (batches[String(q.sent_batch)] ||= { n: 0, at: q.sent_at }).n++; });

  function download() {
    if (!ok.length) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([report(ok, book)], { type: 'text/markdown' }));
    a.download = 'source_queries_for_publisher.md'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  async function send() {
    const name = batch.trim();
    if (!name) { setPmsg({ t: '묶음 이름을 적어 주세요.', bad: true }); return; }
    if (!confirm(`확인된 ${ok.length}건을 '${name}' 묶음으로 전달 처리합니다. 이후에는 관리자만 고칠 수 있습니다.`)) return;
    const { data, error } = await sb.rpc('send_source_queries', { p_book: cur, p_batch: name });
    setPmsg(error ? { t: '처리하지 못했습니다: ' + error.message, bad: true } : { t: `${data}건을 '${name}' 묶음으로 전달 처리했습니다.`, bad: false });
    if (cur) loadQs(cur);
  }

  return (
    <main>
      <div>
        <h1>원서 의문점 감수</h1>
        <p className="muted" style={{ margin: 0 }}>번역 중 AI와 편집자가 찾은 원서 자체의 의문점입니다. 감수자가 하나씩 <b>확인·기각·보류</b>로 판정하고, 확인된 항목만 한국어판 역주와 <b>원출판사 전달 목록</b>으로 묶습니다. 확인·기각에는 감수 의견이 꼭 필요하고, 전달한 항목은 관리자만 고칠 수 있습니다. <span className={'pill' + (live.ok ? ' ok' : '')}>{live.t}</span></p>
      </div>
      <div className="row" role="tablist" aria-label="책 선택">
        {books.map(b => (
          <button key={b.id} role="tab" type="button" className={'btn' + (b.id === cur ? '' : ' ghost')} aria-selected={b.id === cur} onClick={() => { setCur(b.id); loadBooks(); }}>
            {b.title} <span className="pill">{b.work_type}</span>
          </button>
        ))}
      </div>

      <section className="card" aria-labelledby="s-h">
        <h2 id="s-h">진행 상황</h2>
        <div className="row">
          {Object.keys(ST).map(s => <span key={s} className={'pill ' + ST[s]}>{s} {cnt(s)}</span>)}
          <span className="note">전체 {qs.length}건 · 판정 끝남 {qs.length - cnt('검토 대기')}건</span>
        </div>
      </section>

      <section className="card" aria-labelledby="l-h">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2 id="l-h">의문점 목록 <span className="pill">{list.length} / {qs.length}</span></h2>
          <div className="row">
            <label className="note" htmlFor="fs">상태</label>
            <select id="fs" value={fs} onChange={e => setFs(e.target.value)}><option value="">전체</option><option>검토 대기</option><option>확인</option><option>기각</option><option>보류</option><option>전달</option></select>
            <label className="note" htmlFor="fc">분류</label>
            <select id="fc" value={fc} onChange={e => setFc(e.target.value)}><option value="">전체</option><option>내용 의문</option><option>내부 불일치</option><option>오기·오타</option><option>문장 결손</option><option>표기·서지</option><option>구성</option></select>
          </div>
        </div>
        <div style={{ display: 'grid', gap: 10 }}>
          {listErr ? <div className="msg bad">{listErr}</div>
            : !list.length ? <p className="note">조건에 맞는 항목이 없습니다.</p>
            : list.map(q => {
              const lg = logs[String(q.id)] || [];
              const locked = q.status === '전달' && !isAdmin;
              return (
                <article key={q.id} className={css.q + (q.id === flash ? ' ' + css.flash : '')} aria-labelledby={'h-' + q.id}>
                  <h3 id={'h-' + q.id}>
                    <span>{q.code}</span><span>{q.location}</span><span className="pill">{q.category}</span><span className={'pill ' + ST[q.status]}>{q.status}</span>
                    {q.sent_batch && <span className="pill">전달: {q.sent_batch}</span>}
                    <span className="note">AI 확신 {q.ai_confidence || '-'}</span>
                  </h3>
                  <blockquote lang="en">{q.source_excerpt}</blockquote>
                  <div>{q.issue_ko}</div>
                  {q.suggested_en && <div className="note">제안 수정: <span className={css.sug} lang="en">{q.suggested_en}</span></div>}
                  {(q.verdict_note || q.translator_note_ko) && (
                    <div className={css.verdict}>
                      {q.verdict_note && <div><b>감수 의견</b> {q.verdict_note} <span className="note">{fmt(q.reviewed_at)}</span></div>}
                      {q.translator_note_ko && <div><b>역주</b> {q.translator_note_ko}</div>}
                    </div>
                  )}
                  <div className="row" style={{ justifyContent: 'space-between' }}>
                    <details>
                      <summary className="note">기록 {lg.length}건</summary>
                      <ol className={css.hist}>{lg.map((l, i) => <li key={i}>{fmt(l.changed_at)} · {l.action}</li>)}</ol>
                    </details>
                    <button className="btn ghost" type="button" disabled={locked} title={locked ? '전달한 항목은 관리자만 고칠 수 있습니다' : undefined} onClick={() => openEdit(q)}>판정하기</button>
                  </div>
                </article>
              );
            })}
        </div>
      </section>

      <div className={css.grid2}>
        <section className="card" aria-labelledby="t-h">
          <h2 id="t-h">한국어판 역주 목록 <span className="pill">{tn.length}</span></h2>
          <p className="note" style={{ margin: 0 }}>확인·전달된 항목 가운데 역주 문안이 있는 것입니다. 조판 때 해당 블록에 역주로 붙입니다.</p>
          <div className={css.rep}>{tn.length ? tn.map(q => `[${q.code}] ${q.location} (${q.block_id})\n역주: ${q.translator_note_ko}`).join('\n\n') : '아직 없습니다.'}</div>
        </section>
        <section className="card" aria-labelledby="p-h">
          <h2 id="p-h">원출판사 전달 목록 <span className="pill">{ok.length}</span></h2>
          <p className="note" style={{ margin: 0 }}>감수에서 <b>확인</b>된 항목의 영문 설명을 모은 미리보기입니다. 내려받아 권리 제안서와 함께 보내고, 보낸 뒤 <b>전달 처리</b>를 누르면 묶음 이름과 날짜가 기록됩니다.</p>
          {miss.length > 0 && <div className="msg bad">영문 설명이 빈 항목이 있어 전달 처리할 수 없습니다: {miss.map(q => q.code).join(', ')}</div>}
          <div className={css.rep}>{ok.length ? report(ok, book) : '확인된 항목이 아직 없습니다. 감수자가 판정하면 여기에 모입니다.'}</div>
          <div className="row">
            <button className="btn ghost" type="button" disabled={!ok.length} onClick={download}>목록 내려받기 (.md)</button>
            <label className="note" htmlFor="batch">묶음 이름</label>
            <input id="batch" value={batch} onChange={e => setBatch(e.target.value)} placeholder="예: 1차 (2026-12)" style={{ width: '12em' }} />
            <button className="btn" type="button" disabled={!ok.length || miss.length > 0} onClick={send}>전달 처리</button>
          </div>
          {pmsg && <div className={'msg' + (pmsg.bad ? ' bad' : '')}>{pmsg.t}</div>}
          <div className="note">{Object.keys(batches).length ? '이미 전달: ' + Object.entries(batches).map(([b, v]) => `${b} (${v.n}건, ${fmt(v.at)})`).join(' · ') : ''}</div>
        </section>
      </div>

      <dialog ref={dlg} className={css.dlg}>
        <form onSubmit={save} style={{ display: 'grid', gap: 12 }}>
          <h2>{editing ? `${editing.code} · ${editing.location}` : '판정'}</h2>
          <blockquote style={{ margin: 0, fontFamily: 'Georgia,serif', fontSize: 14, overflowWrap: 'anywhere' }}>{editing?.source_excerpt}</blockquote>
          <p className="note" style={{ margin: 0 }}>{editing?.issue_ko}</p>
          <div className="form">
            <label htmlFor="f_status">판정</label>
            <select id="f_status" value={form.status} onChange={set('status')}><option>검토 대기</option><option>확인</option><option>기각</option><option>보류</option></select>
            <label htmlFor="f_verdict">감수 의견</label>
            <textarea id="f_verdict" value={form.verdict} onChange={set('verdict')} placeholder="확인·기각에는 꼭 적어 주세요. 근거 문헌이 있으면 함께." />
            <label htmlFor="f_tn">역주 문안</label>
            <textarea id="f_tn" value={form.tn} onChange={set('tn')} placeholder="한국어판에 실을 역주 (없으면 비워 둠)" />
            <label htmlFor="f_rep">영문 설명</label>
            <textarea id="f_rep" value={form.rep} onChange={set('rep')} placeholder="원출판사에 보낼 설명 (영문)" />
          </div>
          <div className="row"><button type="button" className="btn ghost" onClick={fillTpl}>영문 설명 초안 채우기</button><span className="note">원문·제안 수정을 넣은 틀을 만듭니다. 이유는 감수자가 영어로 다듬어 주세요.</span></div>
          {dmsg && <div className="msg bad">{dmsg}</div>}
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button className="btn ghost" type="button" onClick={() => dlg.current?.close()}>닫기</button>
            <button className="btn" type="submit">저장</button>
          </div>
        </form>
      </dialog>
    </main>
  );
}
