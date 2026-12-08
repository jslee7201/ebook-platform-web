'use client';
// 공용 용어집: 실시간 공유 목록, 일관성 경고, 원고 용어 검사, 용어 추가·수정(버전 충돌 방지). 기존 glossary.html.
import { useEffect, useMemo, useRef, useState } from 'react';
import { sb } from '@/lib/supabase';
import { useAuth } from '@/components/AuthProvider';

type Term = {
  id: number | string; ko: string; en: string | null; prev_ko: string | null; status: string;
  kma: boolean | null; sense: string | null; note: string | null; source: string | null;
  version: number; updated_at: string; updated_by: string | null;
};
type Form = { ko: string; en: string; prev: string; status: string; kma: string; sense: string; note: string; source: string };
type Warn = { cls: 'bad' | 'warn'; t: string; q: string };
type Hit = { i: number; w: string; to: string; why: string };

const norm = (s: string | null | undefined) => (s || '').toLowerCase().replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
const olds = (t: Term) => (t.prev_ko || '').split(/[,，、]/).map(s => s.trim()).filter(Boolean);
const byKo = (a: Term, b: Term) => a.ko.localeCompare(b.ko, 'ko');
const EMPTY: Form = { ko: '', en: '', prev: '', status: '검토', kma: '', sense: '', note: '', source: '' };
const LIMIT = 600;

function warnings(terms: Term[]): Warn[] {
  const live = terms.filter(t => t.status !== '사용 금지');
  const byEn: Record<string, Term[]> = {}, byK: Record<string, Term[]> = {}, koSet = new Set(live.map(t => t.ko));
  live.forEach(t => { if (t.en) (byEn[norm(t.en)] ||= []).push(t); (byK[t.ko] ||= []).push(t); });
  const out: Warn[] = [];
  Object.values(byEn).forEach(g => { const kos = [...new Set(g.map(t => t.ko))]; if (kos.length > 1) out.push({ cls: 'bad', t: `용어 불일치: ${g[0].en} → ${kos.join(' / ')}`, q: g[0].en || '' }); });
  Object.values(byK).forEach(g => { const ens = [...new Set(g.map(t => norm(t.en)).filter(Boolean))]; if (ens.length > 1 && g.some(t => !t.sense)) out.push({ cls: 'warn', t: `동음이의어 의심: ${g[0].ko} → ${ens.join(' / ')}`, q: g[0].ko }); });
  terms.forEach(t => olds(t).forEach(o => { if (koSet.has(o) && o !== t.ko) out.push({ cls: 'warn', t: `옛 용어 충돌: '${o}'은(는) ${t.ko}의 옛 용어이면서 다른 항목의 표준어`, q: o }); }));
  return out;
}

// 옛 용어·사용 금지 용어를 찾음(긴 말부터, 겹치면 앞선 것만)
function findHits(text: string, terms: Term[]): Hit[] {
  const rules: Omit<Hit, 'i'>[] = [];
  terms.forEach(t => {
    olds(t).forEach(o => { if (o.length >= 2 && o !== t.ko && !t.ko.includes(o)) rules.push({ w: o, to: t.ko, why: '옛 용어' }); });
    if (t.status === '사용 금지') rules.push({ w: t.ko, to: '', why: '사용 금지' });
  });
  rules.sort((a, b) => b.w.length - a.w.length);
  const hits: Hit[] = [], taken = new Array(text.length).fill(false);
  rules.forEach(r => {
    let i = -1;
    while ((i = text.indexOf(r.w, i + 1)) !== -1) {
      if (taken.slice(i, i + r.w.length).some(Boolean)) continue;
      for (let k = i; k < i + r.w.length; k++) taken[k] = true;
      hits.push({ i, ...r });
    }
  });
  return hits.sort((a, b) => a.i - b.i);
}

function CheckResult({ text, hits }: { text: string; hits: Hit[] }) {
  const parts: React.ReactNode[] = []; let p = 0;
  hits.forEach((h, k) => {
    parts.push(text.slice(p, h.i));
    parts.push(<mark key={'m' + k} className="old" title={h.why + (h.to ? ' → ' + h.to : '')}>{h.w}</mark>);
    if (h.to) parts.push(<sup key={'s' + k} className="note">→{h.to}</sup>);
    p = h.i + h.w.length;
  });
  parts.push(text.slice(p));
  return <div className="out">{parts}</div>;
}

export function Glossary() {
  const { session } = useAuth();
  const me = session?.user.id;
  const [terms, setTerms] = useState<Term[] | null>(null);
  const [loadErr, setLoadErr] = useState('');
  const [live, setLive] = useState<{ t: string; ok?: boolean }>({ t: '연결 중…' });
  const [flash, setFlash] = useState<Term['id'] | null>(null);
  const [q, setQ] = useState(''); const [fs, setFs] = useState(''); const [fst, setFst] = useState('');
  const [txt, setTxt] = useState(''); const [check, setCheck] = useState<{ text: string; hits: Hit[] } | null>(null);
  const listHead = useRef<HTMLHeadingElement>(null);

  // 불러오기(1000개씩) + 실시간 변경 반영
  useEffect(() => {
    let alive = true;
    (async () => {
      const all: Term[] = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await sb.from('glossary_terms').select('*').order('ko').range(from, from + 999);
        if (error) { if (alive) setLoadErr(error.message); return; }
        all.push(...(data as Term[])); if (data.length < 1000) break;
      }
      if (alive) setTerms(all);
    })();
    const ch = sb.channel('glossary').on('postgres_changes', { event: '*', schema: 'public', table: 'glossary_terms' }, p => {
      const n = p.new as Term, o = p.old as Partial<Term>;
      setTerms(prev => {
        if (!prev) return prev;
        if (p.eventType === 'DELETE') return prev.filter(t => t.id !== o.id);
        const i = prev.findIndex(t => t.id === n.id);
        const next = i >= 0 ? prev.map((t, k) => (k === i ? n : t)) : [...prev, n];
        return next.sort(byKo);
      });
      if (p.eventType !== 'DELETE') {
        setFlash(n.id);
        if (n.updated_by && n.updated_by !== me) setLive({ t: `방금 다른 사용자가 '${n.ko}'을(를) ${p.eventType === 'INSERT' ? '추가' : '수정'}했습니다` });
      }
    }).subscribe(s => { if (s === 'SUBSCRIBED') setLive(l => (l.t === '연결 중…' ? { t: '실시간 연결됨', ok: true } : l)); });
    return () => { alive = false; sb.removeChannel(ch); };
  }, [me]);

  const all = useMemo(() => terms ?? [], [terms]);
  const sources = useMemo(() => [...new Set(all.map(t => t.source).filter(Boolean))] as string[], [all]);
  const warns = useMemo(() => warnings(all), [all]);
  const list = useMemo(() => {
    const nq = norm(q);
    return all.filter(t => (!fs || t.source === fs) && (!fst || t.status === fst) &&
      (!nq || norm(t.ko).includes(nq) || norm(t.en).includes(nq) || norm(t.prev_ko).includes(nq)));
  }, [all, q, fs, fst]);

  // ---------- 추가·수정 대화상자 ----------
  const dlg = useRef<HTMLDialogElement>(null);
  const [editing, setEditing] = useState<Term | null>(null);
  const [form, setForm] = useState<Form>(EMPTY);
  const [dmsg, setDmsg] = useState('');
  const [clashOk, setClashOk] = useState(false);
  const [hist, setHist] = useState('');
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => { setForm(f => ({ ...f, [k]: e.target.value })); setClashOk(false); };

  async function openEdit(t: Term | null) {
    setEditing(t); setDmsg(''); setClashOk(false); setHist('');
    setForm(t ? { ko: t.ko, en: t.en ?? '', prev: t.prev_ko ?? '', status: t.status, kma: t.kma === null ? '' : String(t.kma), sense: t.sense ?? '', note: t.note ?? '', source: t.source ?? '' } : EMPTY);
    dlg.current?.showModal();
    if (t) {
      let h = `버전 ${t.version} · 마지막 수정 ${new Date(t.updated_at).toLocaleString('ko-KR')}`;
      setHist(h);
      const { data } = await sb.from('glossary_history').select('action, changed_at, before, after').eq('term_id', t.id).order('changed_at', { ascending: false }).limit(5);
      if (data?.length) {
        h += ' · 기록: ' + data.map(x => `${new Date(x.changed_at).toLocaleDateString('ko-KR')} ${x.action === 'insert' ? '추가' : x.action === 'update' ? (x.before?.ko !== x.after?.ko ? `'${x.before?.ko}'→'${x.after?.ko}'` : '수정') : '삭제'}`).join(', ');
        setHist(h);
      }
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const row = {
      ko: form.ko.trim(), en: form.en.trim() || null, prev_ko: form.prev.trim() || null, status: form.status,
      kma: form.kma === '' ? null : form.kma === 'true', sense: form.sense.trim() || null, note: form.note.trim() || null, source: form.source.trim() || null,
    };
    if (!row.ko) return;
    // 저장 전 경고: 같은 영문에 다른 한글
    const clash = row.en && all.find(t => t.id !== editing?.id && norm(t.en) === norm(row.en) && t.ko !== row.ko && t.status !== '사용 금지');
    if (clash && !clashOk) { setDmsg(`'${row.en}'은(는) 이미 '${clash.ko}'(으)로 등록되어 있습니다. 그래도 저장하려면 저장을 한 번 더 누르세요.`); setClashOk(true); return; }
    setClashOk(false);
    const { data, error } = editing
      ? await sb.from('glossary_terms').update(row).eq('id', editing.id).eq('version', editing.version).select()
      : await sb.from('glossary_terms').insert(row).select();
    if (error) { setDmsg('저장하지 못했습니다: ' + error.message); return; }
    if (editing && !data.length) { setDmsg('다른 사람이 먼저 이 용어를 고쳤습니다. 닫고 다시 열어 최신 내용으로 수정하세요.'); return; }
    dlg.current?.close();
  }

  function jump(word: string) { setQ(word); listHead.current?.scrollIntoView({ behavior: 'smooth' }); }
  function runCheck() { if (txt.trim()) setCheck({ text: txt, hits: findHits(txt, all) }); }

  return (
    <main>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div>
          <h1>공용 용어집</h1>
          <p className="muted" style={{ margin: 0 }}>모든 편집자·역자가 같은 용어집을 씁니다. 누가 고치면 다른 사람 화면에도 바로 바뀝니다. <span className={'pill' + (live.ok ? ' ok' : '')}>{live.t}</span></p>
        </div>
        <button className="btn" type="button" onClick={() => openEdit(null)}>용어 추가</button>
      </div>

      <section className="card" aria-labelledby="w-h">
        <h2 id="w-h">일관성 경고 {terms && <span className={'pill ' + (warns.length ? 'warn' : 'ok')}>{warns.length ? `${warns.length}건` : '없음'}</span>}</h2>
        <p className="note" style={{ margin: 0 }}>같은 영문에 한글이 여럿(용어 불일치), 같은 한글에 영문이 여럿(동음이의어 의심, &apos;뜻&apos;을 적으면 해제), 옛 용어가 다른 항목의 표준어로 쓰인 경우를 찾습니다.</p>
        <div className="row">
          {terms && (warns.length
            ? warns.map((w, k) => <button key={k} type="button" className={'pill ' + w.cls} style={{ border: 0, cursor: 'pointer' }} onClick={() => jump(w.q)}>{w.t}</button>)
            : <span className="note">경고가 없습니다.</span>)}
        </div>
      </section>

      <section className="card" aria-labelledby="c-h">
        <h2 id="c-h">원고 용어 검사</h2>
        <p className="note" style={{ margin: 0 }}>번역문이나 원고 문단을 붙여 넣으면 옛 용어(빨강)와 사용 금지 용어를 찾아 표준 용어를 알려 줍니다.</p>
        <label htmlFor="txt" className="note">검사할 문장</label>
        <textarea id="txt" value={txt} onChange={e => setTxt(e.target.value)} placeholder="예: 안면신경은 경유돌공을 지나 이하선 안에서 다섯 가지로 나뉜다." />
        <div className="row">
          <button className="btn" type="button" onClick={runCheck}>검사</button>
          {check && <span className="muted">{check.hits.length ? `${check.hits.length}곳을 고쳐야 합니다.` : '고칠 용어가 없습니다.'}</span>}
        </div>
        {check && <CheckResult text={check.text} hits={check.hits} />}
      </section>

      <section className="card" aria-labelledby="l-h">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2 id="l-h" ref={listHead}>용어 목록 {terms && <span className="pill">{list.length} / {all.length}</span>}</h2>
          <div className="row">
            <label className="note" htmlFor="q">찾기</label><input id="q" value={q} onChange={e => setQ(e.target.value)} placeholder="한글·영문·옛 용어" />
            <label className="note" htmlFor="fs">출처</label>
            <select id="fs" value={fs} onChange={e => setFs(e.target.value)}><option value="">전체</option>{sources.map(s => <option key={s}>{s}</option>)}</select>
            <label className="note" htmlFor="fst">상태</label>
            <select id="fst" value={fst} onChange={e => setFst(e.target.value)}><option value="">전체</option><option>확정</option><option>검토</option><option>사용 금지</option></select>
          </div>
        </div>
        <div className="tbl" style={{ maxHeight: '60vh' }}>
          <table>
            <thead><tr><th>한글(표준)</th><th>영문</th><th>옛 용어</th><th>상태</th><th>뜻·메모</th><th>출처</th><th></th></tr></thead>
            <tbody>
              {loadErr ? <tr><td colSpan={7}>불러오지 못했습니다: {loadErr}</td></tr>
                : !terms ? <tr><td colSpan={7} className="note">불러오는 중…</td></tr>
                : <>
                  {list.slice(0, LIMIT).map(t => (
                    <tr key={t.id} className={t.id === flash ? 'flash' : undefined}>
                      <td><b>{t.ko}</b></td><td>{t.en}</td><td>{t.prev_ko}</td>
                      <td>
                        <span className={'pill ' + (t.status === '확정' ? 'ok' : t.status === '사용 금지' ? 'bad' : '')}>{t.status}</span>
                        {t.kma === true && <> <span className="pill ok">KMA</span></>}
                      </td>
                      <td>{[t.sense, t.note].filter(Boolean).join(' · ')}</td><td className="note">{t.source}</td>
                      <td><button className="btn ghost" type="button" onClick={() => openEdit(t)}>수정</button></td>
                    </tr>
                  ))}
                  {list.length > LIMIT && <tr><td colSpan={7} className="note">앞의 {LIMIT}개만 표시합니다. 찾기로 범위를 좁히세요.</td></tr>}
                </>}
            </tbody>
          </table>
        </div>
      </section>

      <dialog ref={dlg}>
        <form onSubmit={save} style={{ display: 'grid', gap: 14 }}>
          <h2>{editing ? '용어 수정' : '용어 추가'}</h2>
          <div className="form">
            <label htmlFor="f_ko">한글(표준)</label><input id="f_ko" required value={form.ko} onChange={set('ko')} />
            <label htmlFor="f_en">영문</label><input id="f_en" value={form.en} onChange={set('en')} />
            <label htmlFor="f_prev">옛 용어</label><input id="f_prev" placeholder="쉼표로 여러 개" value={form.prev} onChange={set('prev')} />
            <label htmlFor="f_status">상태</label>
            <select id="f_status" value={form.status} onChange={set('status')}><option>검토</option><option>확정</option><option>사용 금지</option></select>
            <label htmlFor="f_kma">KMA 표준</label>
            <select id="f_kma" value={form.kma} onChange={set('kma')}><option value="">확인 전</option><option value="true">맞음</option><option value="false">아님</option></select>
            <label htmlFor="f_sense">뜻(동음이의어)</label><input id="f_sense" placeholder="예: 뒤통수 / 목구멍" value={form.sense} onChange={set('sense')} />
            <label htmlFor="f_note">메모</label><input id="f_note" value={form.note} onChange={set('note')} />
            <label htmlFor="f_source">출처</label><input id="f_source" value={form.source} onChange={set('source')} />
          </div>
          {dmsg && <div className="msg bad">{dmsg}</div>}
          <div className="note">{hist}</div>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button className="btn ghost" type="button" onClick={() => dlg.current?.close()}>닫기</button>
            <button className="btn" type="submit">저장</button>
          </div>
        </form>
      </dialog>
    </main>
  );
}
