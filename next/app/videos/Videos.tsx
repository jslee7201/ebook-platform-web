'use client';
// 영상 QR: 본문 QR(고정 주소 v.html?c=코드)과 실제 영상 주소를 연결하고, 본문에 실을 제목·설명을 관리. 기존 videos.html.
import { useCallback, useEffect, useState } from 'react';
import { sb } from '@/lib/supabase';
import { LEGACY } from '@/lib/stages';
import css from './videos.module.css';

type Book = { id: string; title: string };
type Video = {
  id: number; book_id: string; code: string; section: string | null; label: string; title: string | null; description: string | null;
  desc_status: string; target_url: string | null; status: string; duration_sec: number | null; source_file: string | null;
};
type Row = { title: string; description: string; desc_status: string; target_url: string; status: string };

// QR은 기존 사이트(GitHub Pages)의 v.html을 가리킴: 이미 인쇄된 QR과 같은 주소여야 함
const SITE = LEGACY;
const mmss = (s: number | null) => (s == null ? '-' : `${Math.floor(s / 60)}분 ${String(s % 60).padStart(2, '0')}초`);

function QrImg({ code }: { code: string }) {
  const [broken, setBroken] = useState(false);
  if (broken) return <span className="note">QR 이미지 없음</span>;
  // QR 이미지는 기존 사이트의 qr 폴더에 있음
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={`${LEGACY}qr/${code}.png`} alt={`${code} QR 코드`} onError={() => setBroken(true)} />;
}

function VideoCard({ v, onSave }: { v: Video; onSave: (id: number, row: Row) => void }) {
  const [f, setF] = useState<Row>({ title: v.title ?? '', description: v.description || '', desc_status: v.desc_status, target_url: v.target_url || '', status: v.status });
  const set = (k: keyof Row) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setF(x => ({ ...x, [k]: e.target.value }));
  const id = (k: string) => `${k}-${v.id}`;
  return (
    <article className={css.vid}>
      <div><QrImg code={v.code} /><div className="note" style={{ textAlign: 'center' }}>{v.code}</div></div>
      <div style={{ display: 'grid', gap: 8 }}>
        <div className="row">
          <b>{v.section || ''} · {v.label}</b>
          <span className={'pill ' + (v.status === '연결됨' ? 'ok' : 'warn')}>{v.status}</span>
          <span className={'pill ' + (v.desc_status === '저자 확인' ? 'ok' : '')}>설명 {v.desc_status}</span>
          <span className="note">{mmss(v.duration_sec)}</span>
        </div>
        <div className={css.f}>
          <label htmlFor={id('title')}>제목(본문)</label><input id={id('title')} value={f.title} onChange={set('title')} />
          <label htmlFor={id('desc')}>설명(본문)</label><textarea id={id('desc')} value={f.description} onChange={set('description')} />
          <label htmlFor={id('ds')}>설명 상태</label><select id={id('ds')} value={f.desc_status} onChange={set('desc_status')}><option>초안</option><option>저자 확인</option></select>
          <label htmlFor={id('url')}>영상 주소</label><input id={id('url')} value={f.target_url} onChange={set('target_url')} placeholder="https://… (호스팅 후 입력)" />
          <label htmlFor={id('st')}>상태</label><select id={id('st')} value={f.status} onChange={set('status')}>{['호스팅 전', '연결됨', '중지'].map(s => <option key={s}>{s}</option>)}</select>
          <label>QR 주소</label><span className="note" style={{ overflowWrap: 'anywhere' }}>{SITE}v.html?c={v.code} <a href={`${LEGACY}v.html?c=${v.code}`} target="_blank" rel="noopener">열어 보기</a></span>
          <label>원본 파일</label><span className="note" style={{ overflowWrap: 'anywhere' }}>{v.source_file || ''}</span>
        </div>
        <div className="row" style={{ justifyContent: 'flex-end' }}><button className="btn" type="button" onClick={() => onSave(v.id, f)}>저장</button></div>
      </div>
    </article>
  );
}

export function Videos() {
  const [books, setBooks] = useState<Book[] | null>(null);
  const [cur, setCur] = useState<string | undefined>(undefined);
  const [vids, setVids] = useState<Video[] | null>(null);
  const [gen, setGen] = useState(0);
  const [msg, setMsg] = useState<{ t: string; bad?: boolean } | null>(null);

  const loadBooks = useCallback(async () => {
    const { data } = await sb.from('books').select('id,title').order('created_at', { ascending: false });
    const { data: v } = await sb.from('videos').select('book_id'); const has = new Set((v || []).map(x => x.book_id));
    const list = ((data as Book[]) || []).filter(b => has.has(b.id));
    setBooks(list); setCur(prev => prev ?? list[0]?.id);
  }, []);

  const load = useCallback(async (id: string) => {
    const { data } = await sb.from('videos').select('*').eq('book_id', id).order('code');
    setVids((data as Video[]) || []); setGen(g => g + 1);
  }, []);

  // 두 함수 모두 응답을 받은 뒤(await 뒤)에만 상태를 바꿈
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { loadBooks(); }, [loadBooks]);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (cur) load(cur); }, [cur, load]);

  function pick(id: string) { setCur(id); loadBooks(); }

  async function save(id: number, f: Row) {
    const row: Record<string, string | null> = {};
    (Object.keys(f) as (keyof Row)[]).forEach(k => (row[k] = f[k].trim() || null));
    const { error } = await sb.from('videos').update(row).eq('id', id);
    setMsg(error ? { t: '저장하지 못했습니다: ' + error.message, bad: true } : { t: '저장했습니다.' });
    if (!error && cur) load(cur);
  }

  const all = vids ?? [];
  const c = (s: string) => all.filter(v => v.status === s).length;

  return (
    <main>
      <div>
        <h1>영상 QR</h1>
        <p className="muted" style={{ margin: 0 }}>책 본문에는 영상 대신 <b>QR 코드와 영상 설명</b>이 들어갑니다. QR은 이 사이트의 고정 주소(<code>v.html?c=코드</code>)를 가리키고, 여기서 실제 영상 주소를 연결합니다. 그래서 영상을 어디에 올리든(유튜브 비공개, 회사 서버 등) <b>이미 인쇄된 QR은 그대로</b> 쓸 수 있습니다. 연결 전에 QR을 찍으면 &apos;준비 중&apos; 화면이 나옵니다.</p>
      </div>
      <div className="row" role="tablist" aria-label="책 선택">
        {books && !books.length ? <p className="note">영상이 등록된 책이 없습니다.</p>
          : books?.map(b => <button key={b.id} type="button" role="tab" className={'btn ' + (b.id === cur ? '' : 'ghost')} aria-selected={b.id === cur} onClick={() => pick(b.id)}>{b.title}</button>)}
      </div>
      {vids && (
        <div className="row">
          <span className={'pill ' + (c('연결됨') === all.length ? 'ok' : 'warn')}>연결됨 {c('연결됨')} / {all.length}</span>
          <span className="pill">설명 저자 확인 {all.filter(v => v.desc_status === '저자 확인').length} / {all.length}</span>
        </div>
      )}
      <div className={css.vids}>
        {all.map(v => <VideoCard key={`${v.id}-${gen}`} v={v} onSave={save} />)}
      </div>
      {msg && <div className={'msg' + (msg.bad ? ' bad' : '')}>{msg.t}</div>}
    </main>
  );
}
