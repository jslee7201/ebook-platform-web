'use client';
// 홈: 로그인 안 했으면 로그인·가입, 승인 전이면 대기 안내, 회원이면 제작 흐름 5단계와 지금 할 일.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { sb } from '@/lib/supabase';
import { NUM, STAGES, hrefOf, type Stage, type StageItem } from '@/lib/stages';
import { useAuth } from '@/components/AuthProvider';

type Badge = { n?: number; label: string; warn?: boolean; ok?: boolean; todo?: string; count?: string } | null;

// 표의 행 수만 셈. 실패하면 null(숫자 없이 그림)
type Q = ReturnType<ReturnType<typeof sb.from>['select']>;
const head = async (t: string, f?: (q: Q) => Q) => {
  const q = sb.from(t).select('*', { count: 'exact', head: true });
  const r = await (f ? f(q) : q);
  return r.error ? null : r.count;
};

const COUNTS: Record<string, () => Promise<Badge>> = {
  manuscripts: async () => { const n = await head('manuscripts'); return n == null ? null : { n, label: `원고 ${n}` }; },
  convert: async () => { const n = await head('manuscripts', q => q.ilike('mime', '%pdf%').neq('convert_status', '확인 완료')); return n ? { n, label: `확인 중 ${n}`, warn: true, todo: 'PDF 변환 확인이 끝나지 않은 원고' } : { label: '모두 확인', ok: true }; },
  structure: async () => { const n = await head('structured_blocks', q => q.eq('infer_confidence', '중간').is('confirmed_at', null)); return n ? { n, label: `확인 ${n}`, warn: true, todo: '추정한 제목 구조 확인' } : null; },
  notes: async () => { const n = await head('manuscript_notes', q => q.eq('status', '확인 필요')); const t = await head('manuscript_notes', q => q.eq('status', '지시문(할 일)')); return n ? { n, label: `판정 ${n}`, warn: true, todo: '편집 지시문 의심 판정' + (t ? ` (할 일 ${t}건 별도)` : '') } : t ? { label: `할 일 ${t}` } : null; },
  guides: async () => { const n = await head('style_guides', q => q.eq('status', '초안')); return n ? { n, label: `초안 ${n}`, warn: true, todo: '스타일 가이드 잠금 (잠그기 전에는 그 책 작업 저장 불가)' } : { label: '모두 잠금', ok: true }; },
  glossary: async () => { const n = await head('glossary_terms'); return n == null ? null : { label: `용어 ${n}` }; },
  kma: async () => { const t = await head('glossary_terms'), c = await head('kma_checks'); if (t == null || c == null) return null; const n = Math.max(0, t - c); return n ? { n, label: `미확인 ${n}`, warn: true, todo: 'KMA 의학용어집 대조' } : { label: '모두 확인', ok: true }; },
  tables: async () => { const n = await head('book_tables'); return n == null ? null : { label: `표 ${n}` }; },
  queries: async () => { const n = await head('source_queries', q => q.eq('status', '검토 대기')); return n ? { n, label: `감수 ${n}`, warn: true, todo: '원서 의문점 감수 판정' } : { label: '판정 끝', ok: true }; },
  figreview: async () => { const n = await head('figure_findings', q => q.eq('status', '확인 필요')); return n ? { n, label: `판정 ${n}`, warn: true, todo: '그림 판독 결과를 원본 확대로 판정' } : { label: '판정 끝', ok: true }; },
  layout: async () => { const { data } = await sb.from('layout_runs').select('summary').order('created_at', { ascending: false }).limit(1); const s = data?.[0]?.summary as Record<string, number> | undefined; if (!s) return { label: '계산 전' }; const tot = Object.values(s).reduce((a, b) => a + b, 0); return { label: `같은 쪽 ${s['같은 쪽'] || 0}/${tot}`, ok: true }; },
  rights: async () => { const n = await head('book_rights', q => q.eq('publish_status', '배포')); return n == null ? null : { label: `배포 ${n}` }; },
  figures: async () => { const n = await head('figures', q => q.not('rights_status', 'in', '("불필요","허락")')); return n ? { n, label: `권리 확인 ${n}`, warn: true, todo: '그림 권리(출처·허락) 확인' } : { label: '모두 확인', ok: true }; },
  chatbot: async () => { const { data } = await sb.from('chat_eval_runs').select('passed,total').order('created_at', { ascending: false }).limit(1); const r = data?.[0]; return r ? { label: `평가 ${r.passed}/${r.total}`, ok: r.passed === r.total } : { label: '평가 전' }; },
  videos: async () => { const n = await head('videos', q => q.neq('status', '연결됨')); const t = await head('videos'); if (!t) return null; return n ? { n, label: `연결 전 ${n}`, warn: true, todo: '영상 호스팅 후 QR에 실제 영상 주소 연결' } : { label: '모두 연결', ok: true }; },
  tts: async () => { const n = await head('tts_ratings'); return n ? { label: `평가 ${n}` } : { n: 1, label: '평가 0', warn: true, todo: 'TTS 음성 청취 평가 (아직 0건)', count: '시작' }; },
};

function FeatLink({ item, children }: { item: StageItem; children: React.ReactNode }) {
  return item.ported ? <Link className="feat" href={hrefOf(item)}>{children}</Link> : <a className="feat" href={hrefOf(item)}>{children}</a>;
}

function Dashboard() {
  const [badges, setBadges] = useState<Record<string, Badge>>({});
  const [kpis, setKpis] = useState<(number | null)[] | null>(null);

  useEffect(() => {
    let alive = true;
    Promise.all(Object.entries(COUNTS).map(async ([slug, fn]) => { try { return [slug, await fn()] as const; } catch { return [slug, null] as const; } }))
      .then(r => alive && setBadges(Object.fromEntries(r)));
    Promise.all([head('books'), head('manuscripts'), head('figures'), head('glossary_terms')]).then(r => alive && setKpis(r));
    return () => { alive = false; };
  }, []);

  const loaded = Object.keys(badges).length > 0;
  const todo = STAGES.flatMap(st => st.items.map(it => ({ st, it, b: badges[it.slug] }))).filter(x => x.b?.todo) as { st: Stage; it: StageItem; b: NonNullable<Badge> }[];

  return (
    <section style={{ display: 'grid', gap: 22 }}>
      <div className="hero">
        <h1>e-book 제작 흐름</h1>
        <p className="muted" style={{ margin: 0 }}>원고 접수부터 출간·2차 산출물까지 다섯 단계입니다. 단계마다 기능을 누르면 바로 들어가고, 숫자는 지금 사람이 처리해야 할 일입니다.</p>
        <div className="kpis" aria-label="현황">
          {[['책', '종'], ['원고', '개'], ['그림', '개'], ['공용 용어', '개']].map(([l, u], i) => (
            <div className="kpi" key={l}><b>{kpis?.[i] ?? '-'}</b><span>{l} ({u})</span></div>
          ))}
        </div>
      </div>
      <div className="flow">
        {STAGES.map(s => (
          <section className="stage" key={s.no} style={{ ['--i' as string]: s.no - 1 }} aria-labelledby={`st-${s.no}`}>
            <div className="sh"><span className="sn">{s.no}</span><div><h2 id={`st-${s.no}`}>{s.title}</h2></div></div>
            <p className="ss">{s.sub}</p>
            <div className="feats">
              {s.items.map(i => {
                const b = badges[i.slug];
                return (
                  <FeatLink key={i.slug} item={i}>
                    <b>{i.name}</b>
                    {b && <span className={'badge' + (b.warn ? ' warn' : b.ok ? ' ok' : '')}>{b.label}</span>}
                    <span className="d">{i.desc}</span>
                  </FeatLink>
                );
              })}
            </div>
          </section>
        ))}
      </div>
      <section className="card" aria-labelledby="todo-h">
        <div className="row" style={{ justifyContent: 'space-between' }}><h2 id="todo-h">지금 할 일</h2>{loaded && <span className="pill warn">{todo.length}가지</span>}</div>
        <ul className="todo">
          {!loaded ? <li className="note">불러오는 중…</li>
            : todo.length === 0 ? <li className="note">지금 사람이 처리할 일이 없습니다.</li>
            : todo.map(({ st, it, b }) => (
              <li key={it.slug}>
                <FeatLinkPlain item={it}>
                  <span className="tn">{b.count || (b.n ?? '')}</span><span>{b.todo}</span><span className="ts">{NUM[st.no]} {st.title} · {it.name}</span>
                </FeatLinkPlain>
              </li>
            ))}
        </ul>
        <p className="note" style={{ margin: 0 }}>저자에게는 로그인 없이 열리는 <Link href="/author-guide">저자 원고 작성 가이드</Link>를 보내 주세요.</p>
        <p className="note" style={{ margin: 0 }}>인쇄소용 PDF·전자책(EPUB) 검사를 할 컴퓨터에는 먼저 <Link href="/print-setup">출력 준비 안내</Link>대로 Ghostscript와 EPUBCheck를 설치하세요.</p>
      </section>
    </section>
  );
}

function FeatLinkPlain({ item, children }: { item: StageItem; children: React.ReactNode }) {
  return item.ported ? <Link href={hrefOf(item)}>{children}</Link> : <a href={hrefOf(item)}>{children}</a>;
}

function Login() {
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [nm, setNm] = useState('');
  const [msg, setMsg] = useState<{ t: string; bad?: boolean } | null>(null);

  async function signIn(e: React.FormEvent) {
    e.preventDefault();
    const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password: pw });
    if (error) setMsg({ t: error.message.includes('confirm') ? '이메일 인증이 아직 안 되었습니다. 받은 메일의 링크를 누르세요.' : '이메일 또는 비밀번호가 맞지 않습니다.', bad: true });
  }
  async function signUp() {
    if (!email.trim() || pw.length < 8) { setMsg({ t: '이메일과 8자 이상 비밀번호를 입력하세요.', bad: true }); return; }
    const { data, error } = await sb.auth.signUp({ email: email.trim(), password: pw, options: { data: { display_name: nm.trim() || undefined }, emailRedirectTo: location.href.split('#')[0] } });
    if (error) { setMsg({ t: '가입하지 못했습니다: ' + error.message, bad: true }); return; }
    if (!data.session) setMsg({ t: '가입 메일을 보냈습니다. 메일의 링크를 누른 뒤 로그인하세요. 관리자 승인 후 사용할 수 있습니다.' });
  }

  return (
    <section className="card" style={{ maxWidth: 420 }}>
      <h1>로그인</h1>
      <p className="muted" style={{ margin: 0 }}>편집자·저자·역자·감수자가 함께 쓰는 제작 플랫폼입니다. 처음이면 가입한 뒤 관리자 승인을 받으세요.</p>
      <form id="f" className="form" style={{ gridTemplateColumns: '5em 1fr' }} onSubmit={signIn}>
        <label htmlFor="email">이메일</label><input id="email" type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} />
        <label htmlFor="pw">비밀번호</label><input id="pw" type="password" autoComplete="current-password" minLength={8} required value={pw} onChange={e => setPw(e.target.value)} />
        <label htmlFor="nm">이름</label><input id="nm" autoComplete="name" placeholder="가입할 때만" value={nm} onChange={e => setNm(e.target.value)} />
      </form>
      <div className="row"><button className="btn" form="f">로그인</button><button className="btn ghost" type="button" onClick={signUp}>가입</button></div>
      {msg && <div className={'msg' + (msg.bad ? ' bad' : '')}>{msg.t}</div>}
    </section>
  );
}

export function Home() {
  const { loading, session, profile } = useAuth();
  const member = !!profile && profile.role !== 'pending';
  return (
    <main className={session && member ? 'wide' : undefined}>
      {loading ? <p className="note">불러오는 중…</p>
        : !session ? <Login />
        : !member ? (
          <section className="card">
            <h1>승인 대기 중</h1>
            <p style={{ margin: 0 }}>가입이 접수되었습니다. 관리자가 승인하면 화면을 쓸 수 있습니다. 승인 후 이 페이지를 새로 고치세요.</p>
          </section>
        ) : <Dashboard />}
    </main>
  );
}
