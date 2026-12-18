'use client';
// 스타일 가이드: 책별 가이드 버전(초안·잠금·폐기), 잠금·연결·폐기 기록, 기준 가이드 규칙으로 문장 검사. 기존 guides.html.
import { useCallback, useEffect, useRef, useState } from 'react';
import { sb } from '@/lib/supabase';
import { useAuth } from '@/components/AuthProvider';
import css from './guides.module.css';

type Book = { id: string; title: string; style_guide_id: number | null };
type Rule = { kind: string; label?: string; severity?: string; units?: string[]; max?: number; pairs?: [string, string][] };
type Guide = {
  id: number; book_id: string; name: string; version: string; status: string; content: string | null;
  rules: Rule[] | null; locked_at: string | null; based_on: number | null; created_at: string;
};
type Ev = { guide_id: number; action: string; reason: string | null; changed_at: string };
type Ms = { id: string; filename: string; convert_status: string };
type Ctx = { pre: string; hit: string; post: string } | { plain: string };
type Viol = { r: Rule; ctx: Ctx; fix: string };
type Res = { error: { message: string } | null };
type Ask = { title: string; desc: string; fn: (r: string) => PromiseLike<Res> };

const KIND: Record<string, string> = { ending: '종결 어미', unit_space: '숫자·단위', first_english: '영문 병기', quotes: '따옴표', sentence_length: '문장 길이', replace: '용어 바꾸기' };
const ACT: Record<string, string> = { lock: '잠금', activate: '책에 연결', switch: '기준 교체', retire: '폐기' };

// 간단한 마크다운 → 화면 (제목·굵게·목록·인용)
const inl = (t: string) => t.split(/\*\*(.+?)\*\*/).map((p, i) => (i % 2 ? <b key={i}>{p}</b> : p));
function Md({ s }: { s: string }) {
  const out: React.ReactNode[] = [];
  let list: { tag: 'ul' | 'ol'; items: React.ReactNode[] } | null = null;
  const close = () => { if (list) { const L = list.tag; out.push(<L key={out.length}>{list.items}</L>); list = null; } };
  for (const l of s.split('\n')) {
    const m = l.match(/^(\d+\.|-)\s+(.*)/);
    if (m) {
      const tag = m[1] === '-' ? 'ul' : 'ol';
      if (!list || list.tag !== tag) { close(); list = { tag, items: [] }; }
      list.items.push(<li key={list.items.length}>{inl(m[2])}</li>); continue;
    }
    close();
    const k = out.length;
    if (/^#\s/.test(l)) out.push(<h1 key={k}>{inl(l.slice(2))}</h1>);
    else if (/^##\s/.test(l)) out.push(<h2 key={k}>{inl(l.slice(3))}</h2>);
    else if (/^>\s?/.test(l)) out.push(<blockquote key={k}>{inl(l.replace(/^>\s?/, ''))}</blockquote>);
    else if (l.trim()) out.push(<p key={k}>{inl(l)}</p>);
  }
  close();
  return <>{out}</>;
}

// 규칙 검사
function runRules(text: string, rules: Rule[]): Viol[] {
  const out: Viol[] = [], sents = text.split(/(?<=[.!?。])\s+|\n+/).map(s => s.trim()).filter(Boolean);
  const ctx = (s: string, a: number, b: number): Ctx => ({ pre: s.slice(Math.max(0, a - 20), a), hit: s.slice(a, b), post: s.slice(b, b + 20) });
  for (const r of rules) {
    if (r.kind === 'ending') sents.forEach(s => { const m = s.match(/(요|니다|습니까|세요)[.!?]?["”’)]?$/); if (m) out.push({ r, ctx: ctx(s, s.length - m[0].length, s.length), fix: '평서체(~다)로' }); });
    if (r.kind === 'unit_space') {
      const u = (r.units || []).map(x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
      for (const m of text.matchAll(new RegExp(`(\\d+(?:\\.\\d+)?)(${u})(?![A-Za-z])`, 'g'))) out.push({ r, ctx: ctx(text, m.index!, m.index! + m[0].length), fix: `${m[1]} ${m[2]}` });
      for (const m of text.matchAll(/(\d+(?:\.\d+)?)\s+%/g)) out.push({ r, ctx: ctx(text, m.index!, m.index! + m[0].length), fix: `${m[1]}%` });
    }
    if (r.kind === 'first_english') {
      const seen: Record<string, number> = {};
      for (const m of text.matchAll(/([가-힣][가-힣 ]*)\(([A-Za-z][A-Za-z \-]{2,})\)/g)) { const k = m[2].toLowerCase().trim(); seen[k] = (seen[k] || 0) + 1; if (seen[k] > 1) out.push({ r, ctx: ctx(text, m.index!, m.index! + m[0].length), fix: `${m[1].trim()} (영문 빼기)` }); }
    }
    if (r.kind === 'quotes') for (const m of text.matchAll(/["']/g)) out.push({ r, ctx: ctx(text, m.index!, m.index! + 1), fix: '“ ” 또는 ‘ ’' });
    if (r.kind === 'sentence_length') sents.forEach(s => { if (s.length > (r.max || 200)) out.push({ r, ctx: { plain: s.slice(0, 60) + '…' }, fix: `${s.length}자 → 나누기 검토` }); });
    if (r.kind === 'replace') (r.pairs || []).forEach(([a, b]) => { let i = -1; while ((i = text.indexOf(a, i + 1)) !== -1) out.push({ r, ctx: ctx(text, i, i + a.length), fix: b }); });
  }
  return out;
}

export function Guides() {
  const { profile } = useAuth();
  const isAdmin = profile?.role === 'admin';
  const [books, setBooks] = useState<Book[]>([]);
  const [cur, setCur] = useState<string | null>(null);
  const [guides, setGuides] = useState<Guide[]>([]);
  const [selId, setSelId] = useState<number | null>(null);
  const [usage, setUsage] = useState('');
  const [events, setEvents] = useState<Ev[]>([]);
  const [mss, setMss] = useState<Ms[]>([]);
  const [editing, setEditing] = useState(false);
  const [edContent, setEdContent] = useState('');
  const [edRules, setEdRules] = useState('');
  const [dmsg, setDmsg] = useState<{ t: string; bad?: boolean } | null>(null);
  const [ctext, setCtext] = useState('');
  const [cms, setCms] = useState('');
  const [cres, setCres] = useState('');
  const [viol, setViol] = useState<Viol[]>([]);
  const dlg = useRef<HTMLDialogElement>(null);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [reason, setReason] = useState('');
  const [rmsg, setRmsg] = useState('');

  // 책 목록 → 고른 책의 가이드·작업별 기준 버전·기록·변환한 원고
  const refresh = useCallback(async (want: string | null, selWant: number | null) => {
    const { data: bs } = await sb.from('books').select('id,title,style_guide_id').order('title');
    const list = (bs as Book[]) || [];
    const c = want || list[0]?.id || null;
    setBooks(list); setCur(c);
    if (!c) return;
    const bg = list.find(x => x.id === c)?.style_guide_id || null;
    const { data } = await sb.from('style_guides').select('*').eq('book_id', c).order('created_at');
    const gs = (data as Guide[]) || [];
    const [t, m, ev, ms] = await Promise.all([
      sb.from('book_tables').select('style_guide_id').eq('book_id', c),
      sb.from('manuscripts').select('style_guide_id').eq('book_id', c),
      sb.from('guide_events').select('*').eq('book_id', c).order('changed_at', { ascending: false }),
      sb.from('manuscripts').select('id,filename,convert_status').eq('book_id', c).neq('convert_status', '변환 전'),
    ]);
    const cnt: Record<string, number> = {};
    [...(t.data || []), ...(m.data || [])].forEach(x => { const v = gs.find(g => g.id === x.style_guide_id)?.version || '기준 없음(가이드 전)'; cnt[v] = (cnt[v] || 0) + 1; });
    setGuides(gs);
    setUsage(Object.keys(cnt).length ? '작업별 기준 버전: ' + Object.entries(cnt).map(([v, n]) => `${v} ${n}건`).join(' · ') : '');
    setEvents((ev.data as Ev[]) || []);
    setMss((ms.data as Ms[]) || []); setCms('');
    const def = gs.find(g => g.id === bg) || gs[gs.length - 1];
    const g = (selWant != null && gs.find(x => x.id === selWant)) || def;
    setSelId(g?.id ?? null); setEditing(false); setDmsg(null);
  }, []);

  // 응답을 받은 뒤(await 뒤)에만 상태를 바꿈
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { refresh(null, null); }, [refresh]);

  const book = books.find(b => b.id === cur);
  const bookGuide = book?.style_guide_id || null;
  const ag = guides.find(g => g.id === bookGuide);
  const sel = guides.find(g => g.id === selId) || null;
  const activeRules = () => ag ? (ag.rules || []) : null;

  function showGuide(id: number) { setSelId(id); setEditing(false); setDmsg(null); }
  function startEdit() { if (!sel) return; setEdContent(sel.content || ''); setEdRules(JSON.stringify(sel.rules, null, 1)); setEditing(true); }

  async function saveDraft() {
    if (!sel) return;
    let rules; try { rules = JSON.parse(edRules); } catch { return setDmsg({ t: '규칙 JSON 형식이 맞지 않습니다.', bad: true }); }
    const { error } = await sb.from('style_guides').update({ content: edContent, rules }).eq('id', sel.id);
    if (error) return setDmsg({ t: error.message, bad: true });
    await refresh(cur, sel.id); setDmsg({ t: '초안을 저장했습니다.' });
  }

  function openAsk(title: string, desc: string, fn: Ask['fn']) { setAsk({ title, desc, fn }); setReason(''); setRmsg(''); dlg.current?.showModal(); }
  async function submitAsk(e: React.FormEvent) {
    e.preventDefault(); if (!ask) return;
    const { error } = await ask.fn(reason.trim());
    if (error) { setRmsg(error.message); return; }
    dlg.current?.close(); await refresh(cur, selId);
  }

  function lock() {
    if (!sel) return; const g = sel;
    openAsk('가이드 잠그기', `${g.version}을(를) 잠그면 내용을 더 고칠 수 없습니다. 이후 수정은 새 버전으로 합니다.`, r => sb.rpc('lock_style_guide', { p_id: g.id, p_reason: r || null }));
  }
  function link() {
    if (!sel) return; const g = sel, c = cur;
    openAsk('이 책의 기준 가이드로 연결', bookGuide ? '작업 중에 기준을 바꾸면 이전 버전으로 한 작업과 문체가 달라질 수 있습니다. 이유를 꼭 적으세요.' : '이후 저장하는 작업은 이 버전 기준으로 기록됩니다.', r => sb.rpc('set_book_guide', { p_book: c, p_guide: g.id, p_reason: r || null }));
  }
  function retire() {
    if (!sel) return; const g = sel, c = cur;
    openAsk('가이드 폐기', '폐기한 버전은 다시 쓸 수 없습니다.', async r => {
      const x = await sb.from('style_guides').update({ status: '폐기' }).eq('id', g.id);
      if (!x.error) await sb.from('guide_events').insert({ book_id: c, guide_id: g.id, action: 'retire', reason: r || null }).then(() => {}, () => {});
      return x;
    });
  }
  async function newVersion() {
    const base = sel || guides[guides.length - 1];
    const ver = prompt('새 버전 이름', base ? base.version.replace(/(\d+)(?!.*\d)/, n => String(+n + 1)) : 'v0.1'); if (!ver) return;
    const { data, error } = await sb.from('style_guides').insert({ book_id: cur, name: base?.name || (book?.title + ' 스타일 가이드'), version: ver, content: base?.content || '', rules: base?.rules || [], based_on: base?.id || null }).select().single();
    if (error) return alert(error.message);
    await refresh(cur, (data as Guide).id);
  }

  function showViol(v: Viol[]) { setCres(v.length ? `${v.length}곳` : '규칙에 어긋난 곳이 없습니다.'); setViol(v); }
  function check() { const rules = activeRules(); if (!rules) return setCres('이 책에 잠긴 기준 가이드가 없습니다.'); showViol(runRules(ctext, rules)); }
  async function pickMs(id: string) {
    setCms(id); if (!id) return; const rules = activeRules(); if (!rules) return setCres('이 책에 잠긴 기준 가이드가 없습니다.');
    const { data } = await sb.from('structured_blocks').select('text,type').eq('manuscript_id', id).in('type', ['para', 'list', 'heading', 'caption', 'dialog']).order('seq');
    const text = (data || []).map(b => b.text).join('\n'); setCtext(text.slice(0, 20000)); showViol(runRules(text, rules));
  }

  return (
    <main>
      <div>
        <h1>스타일 가이드</h1>
        <p className="muted" style={{ margin: 0 }}>번역·교정을 시작하기 전에 가이드를 <b>잠그고</b> 책에 연결합니다. 잠긴 가이드는 고칠 수 없고, 바꾸려면 새 버전을 만듭니다. 책에 잠긴 가이드가 없으면 표 편집·변환 확인 같은 작업이 막히고, 저장된 작업마다 어느 버전 기준이었는지 기록됩니다.</p>
      </div>
      <div className="row">
        {books.map(b => (
          <button key={b.id} type="button" className={'btn ' + (b.id === cur ? '' : 'ghost')} onClick={() => refresh(b.id, null)}>
            {b.title} {b.style_guide_id ? <span className="pill ok">가이드 잠김</span> : <span className="pill bad">가이드 없음</span>}
          </button>
        ))}
      </div>

      <section className="card" aria-labelledby="a-h">
        <h2 id="a-h">이 책의 기준 가이드</h2>
        <div className="row">
          {cur && (ag
            ? <><span className="pill ok">{ag.name} {ag.version}</span><span className="note">잠금 {new Date(ag.locked_at || '').toLocaleDateString('ko-KR')}</span></>
            : <><span className="pill bad">잠긴 가이드가 연결되지 않았습니다</span><span className="note">이 책은 표 편집·변환 확인을 저장할 수 없습니다. 초안을 잠그고 연결하세요.</span></>)}
        </div>
        <div className="note">{usage}</div>
      </section>

      <section className="card" aria-labelledby="v-h">
        <div className="row" style={{ justifyContent: 'space-between' }}><h2 id="v-h">버전</h2><button className="btn ghost" type="button" onClick={newVersion}>새 버전 만들기</button></div>
        <div className={css.vers}>
          {guides.length ? guides.map(g => (
            <button key={g.id} type="button" className={'btn ' + (sel && sel.id === g.id ? '' : 'ghost')} onClick={() => showGuide(g.id)}>
              {g.version} <span className={'pill ' + (g.status === '잠금' ? 'ok' : g.status === '폐기' ? 'bad' : 'warn')}>{g.status}</span>{g.id === bookGuide && <> <span className="pill">기준</span></>}
            </button>
          )) : <span className="note">가이드가 없습니다. 새 버전을 만드세요.</span>}
        </div>
        {sel && (
          <div style={{ display: 'grid', gap: 12 }}>
            <div className="row">
              <span className="pill">{sel.name} {sel.version}</span>
              {sel.status === '잠금' && <span className="note">잠금 {new Date(sel.locked_at || '').toLocaleString('ko-KR')} · 내용을 바꾸려면 새 버전을 만드세요</span>}
              {sel.status === '초안' && <button className="btn ghost" type="button" onClick={startEdit}>고치기</button>}
              {sel.status === '초안' && isAdmin && <button className="btn" type="button" onClick={lock}>잠그기</button>}
              {sel.status === '잠금' && sel.id !== bookGuide && isAdmin && <button className="btn" type="button" onClick={link}>이 책의 기준으로 연결</button>}
              {sel.status === '잠금' && sel.id !== bookGuide && isAdmin && <button className="btn ghost" type="button" onClick={retire}>폐기</button>}
              {!isAdmin && sel.status === '초안' && <span className="note">잠그기는 관리자(편집장)만 할 수 있습니다.</span>}
            </div>
            {!editing && <div className={css.md + ' card'} style={{ background: 'var(--bg)' }}><Md s={sel.content || ''} /></div>}
            {editing && (
              <div style={{ display: 'grid', gap: 8 }}>
                <label className="note" htmlFor="ed_content">본문(마크다운)</label><textarea id="ed_content" style={{ minHeight: 260 }} value={edContent} onChange={e => setEdContent(e.target.value)} />
                <label className="note" htmlFor="ed_rules">자동 검사 규칙(JSON)</label><textarea id="ed_rules" style={{ minHeight: 160, fontFamily: 'monospace', fontSize: 12 }} value={edRules} onChange={e => setEdRules(e.target.value)} />
                <div className="row"><button className="btn" type="button" onClick={saveDraft}>초안 저장</button><button className="btn ghost" type="button" onClick={() => showGuide(sel.id)}>취소</button></div>
              </div>
            )}
            <div>
              <h2 style={{ fontSize: 15 }}>자동 검사 규칙</h2>
              <ul style={{ margin: 0, paddingLeft: '1.2em' }}>
                {(sel.rules || []).length ? (sel.rules || []).map((r, i) => (
                  <li key={i}><b>{KIND[r.kind] || r.kind}</b> · {r.label} <span className={'pill ' + (r.severity === 'warn' ? 'warn' : '')}>{r.severity === 'warn' ? '경고' : '참고'}</span></li>
                )) : <li className="note">규칙 없음</li>}
              </ul>
            </div>
            {dmsg && <div className={'msg' + (dmsg.bad ? ' bad' : '')}>{dmsg.t}</div>}
          </div>
        )}
      </section>

      <section className="card" aria-labelledby="c-h">
        <h2 id="c-h">가이드 검사</h2>
        <p className="note" style={{ margin: 0 }}>이 책의 기준 가이드 규칙으로 문장을 검사합니다. 문장을 붙여 넣거나, 변환한 원고를 고르세요.</p>
        <textarea value={ctext} onChange={e => setCtext(e.target.value)} placeholder="예: 안면신경은 경유돌공을 지나요. 근육 길이는 65mm이며 15 %가 type 1이다." />
        <div className="row">
          <button className="btn" type="button" onClick={check}>검사</button>
          <label className="note" htmlFor="cms">또는 변환한 원고</label>
          <select id="cms" value={cms} onChange={e => pickMs(e.target.value)}>
            <option value="">고르기</option>
            {mss.map(m => <option key={m.id} value={m.id}>{m.filename} ({m.convert_status})</option>)}
          </select>
          <span className="muted">{cres}</span>
        </div>
        <ul className={css.viol}>
          {viol.slice(0, 200).map((x, i) => (
            <li key={i}>
              <span className={'pill ' + (x.r.severity === 'warn' ? 'warn' : '')}>{KIND[x.r.kind]}</span>{' '}
              …{'plain' in x.ctx ? x.ctx.plain : <>{x.ctx.pre}<mark>{x.ctx.hit}</mark>{x.ctx.post}</>}…{' '}
              <span className="note">→ {x.fix}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="card" aria-labelledby="e-h">
        <h2 id="e-h">잠금·연결 기록</h2>
        <ul className="note" style={{ margin: 0, paddingLeft: '1.2em', display: 'grid', gap: 4 }}>
          {events.length ? events.map((e, i) => (
            <li key={i}>{new Date(e.changed_at).toLocaleString('ko-KR')} · {guides.find(g => g.id === e.guide_id)?.version || ''} {ACT[e.action] || e.action}{e.reason ? ' — ' + e.reason : ''}</li>
          )) : <li>기록이 없습니다.</li>}
        </ul>
      </section>

      <dialog ref={dlg}>
        <form onSubmit={submitAsk} style={{ display: 'grid', gap: 12 }}>
          <h2>{ask?.title}</h2><p className="note" style={{ margin: 0 }}>{ask?.desc}</p>
          <label className="note" htmlFor="reason">이유</label>
          <input id="reason" value={reason} onChange={e => setReason(e.target.value)} placeholder="예: 편집장 확정(11-27), 인용문 문체 결정 반영" />
          {rmsg && <div className="msg bad">{rmsg}</div>}
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button className="btn ghost" type="button" onClick={() => dlg.current?.close()}>닫기</button>
            <button className="btn" type="submit">확인</button>
          </div>
        </form>
      </dialog>
    </main>
  );
}
