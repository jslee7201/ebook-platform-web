'use client';
// 책 정보: 책 종류·학문 분야·언어·저자 표기·ISBN·POD·표지·판권면. 관리자만 저장, 구성원은 읽기 전용.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { sb } from '@/lib/supabase';
import { useAuth } from '@/components/AuthProvider';
import { BOOK_KINDS, defaultsFor, POD_DEFAULTS } from '@/lib/profiles';
import { DEFAULT_ACCENT } from '@/lib/cover';
import { inkOf, isBrightSpot } from '@/lib/ink';
import { isbnValid, normalizeIsbn } from '@/lib/pod';
import { SubjectFields, type Field } from './SubjectFields';

type Book = {
  id: string; title: string; work_type: string | null; imprint_id: string | null;
  book_kind: string | null; subject_field: string | null; language: string | null; author_line: string | null; isbn: string | null;
  pod: Record<string, unknown> | null; cover: Record<string, string> | null; colophon: Record<string, string> | null;
};
const DEFAULT_SPOT = '#0f5c6e';
type Form = {
  title: string; work_type: string; book_kind: string; subject_field: string; language: string; author_line: string; isbn: string;
  paper_mm: string; bleed_mm: string; inks: '' | '1' | '2' | '4'; spot_hex: string; spot_name: string; pad_unit: string;
  subtitle: string; back_text: string; accent: string; front_image_path: string;
  col: Record<string, string>;
};

const COLOPHON: [string, string][] = [
  ['edition', '판'], ['printing', '쇄'], ['published_on', '발행일'], ['publisher_person', '발행인'], ['imprint_name', '펴낸곳'],
  ['registration', '출판 등록'], ['address', '주소'], ['contact', '전화·이메일'], ['price', '정가'], ['copyright_note', '저작권 문구'],
];
const KIND_NAME = Object.fromEntries(BOOK_KINDS.map(k => [k.key, k.name]));
const TEMPLATE_NAME: Record<string, string> = { print: '인쇄용(POD)', ebook: 'PDF e-book', cover: '표지 펼침면' };
const SIZE_NAME: Record<string, string> = { b5: '4×6배판', shin: '신국판', a4: 'A4', crown: '크라운판' };
const THEME_NAME: Record<string, string> = { medical: '메디컬', classic: '클래식', modern: '모던', health: '건강실용서', essay: '에세이' };

const HEX_RE = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const EMPTY: Form = {
  title: '', work_type: '번역서', book_kind: '', subject_field: '', language: 'ko', author_line: '', isbn: '',
  paper_mm: String(POD_DEFAULTS.paper_mm), bleed_mm: String(POD_DEFAULTS.bleed_mm), inks: '', spot_hex: '', spot_name: '', pad_unit: String(POD_DEFAULTS.pad_unit),
  subtitle: '', back_text: '', accent: '', front_image_path: '', col: {},
};

function toForm(b: Book): Form {
  const pod = { ...POD_DEFAULTS, ...(b.pod ?? {}) };
  const ink = inkOf(b.pod);
  const c = b.cover ?? {};
  return {
    title: b.title, work_type: b.work_type ?? '번역서', book_kind: b.book_kind ?? '', subject_field: b.subject_field ?? '',
    language: b.language ?? 'ko', author_line: b.author_line ?? '', isbn: b.isbn ?? '',
    paper_mm: String(pod.paper_mm), bleed_mm: String(pod.bleed_mm), inks: ink ? (String(ink.inks) as '1' | '2' | '4') : '', spot_hex: ink?.spot?.hex ?? '', spot_name: ink?.spot?.name ?? '', pad_unit: String(pod.pad_unit),
    subtitle: c.subtitle ?? '', back_text: c.back_text ?? '', accent: c.accent ?? '', front_image_path: c.front_image_path ?? '',
    col: { ...(b.colophon ?? {}) },
  };
}

export function Books() {
  const { profile } = useAuth();
  const admin = profile?.role === 'admin';
  const [books, setBooks] = useState<Book[] | null>(null);
  const [fields, setFields] = useState<Field[]>([]);
  const [imprints, setImprints] = useState<{ id: string; name: string }[]>([]);
  const [loadErr, setLoadErr] = useState('');
  const [sel, setSel] = useState<string | 'new' | null>(null);
  const [form, setForm] = useState<Form>(EMPTY);
  const [msg, setMsg] = useState<{ t: string; bad?: boolean }>({ t: '' });
  const [busy, setBusy] = useState(false);
  const [base, setBase] = useState(JSON.stringify(EMPTY)); // 마지막으로 불러오거나 저장한 값
  const dirty = sel !== null && JSON.stringify(form) !== base;

  const load = useCallback(async () => {
    const [b, f, i] = await Promise.all([
      sb.from('books').select('id,title,work_type,imprint_id,book_kind,subject_field,language,author_line,isbn,pod,cover,colophon').order('title'),
      sb.from('subject_fields').select('*').order('sort'),
      sb.from('imprints').select('id,name'),
    ]);
    const err = b.error || f.error || i.error;
    if (err) { setLoadErr(err.message); return; }
    setBooks(b.data as Book[]); setFields(f.data as Field[]); setImprints(i.data as { id: string; name: string }[]);
  }, []);
  useEffect(() => { load(); }, [load]);

  const fieldName = (id: string | null) => fields.find(f => f.id === id)?.name ?? '';
  const cur = books?.find(b => b.id === sel) ?? null;
  const ro = !admin;
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setForm(f => ({ ...f, [k]: e.target.value }));
  const setCol = (k: string) => (e: React.ChangeEvent<HTMLInputElement>) => setForm(f => ({ ...f, col: { ...f.col, [k]: e.target.value } }));

  const leaveOk = () => !dirty || confirm('저장하지 않은 변경이 있습니다. 버리고 이동할까요?');
  function pick(b: Book) { if (!leaveOk()) return; const f = toForm(b); setSel(b.id); setForm(f); setBase(JSON.stringify(f)); setMsg({ t: '' }); }
  function newBook() { if (!leaveOk()) return; setSel('new'); setForm(EMPTY); setBase(JSON.stringify(EMPTY)); setMsg({ t: '' }); }
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  const isbnState = useMemo(() => {
    if (!form.isbn.trim()) return null;
    return isbnValid(form.isbn);
  }, [form.isbn]);

  // 선택 가능한 분야: 숨김 분야는 이미 그 값을 가진 책에서만 보임
  const fieldOpts = fields.filter(f => f.active || f.id === form.subject_field);
  const def = defaultsFor(form.book_kind || null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!admin) return;
    const title = form.title.trim();
    if (!title) { setMsg({ t: '제목을 입력하세요.', bad: true }); return; }
    if (form.isbn.trim() && !isbnValid(form.isbn)) { setMsg({ t: 'ISBN이 올바르지 않습니다. 13자리와 체크 숫자를 확인하세요(하이픈·공백은 괜찮습니다).', bad: true }); return; }
    if (form.inks === '2' && !HEX_RE.test(form.spot_hex.trim())) { setMsg({ t: '2도는 별색을 정해야 합니다.', bad: true }); return; }
    const num = (s: string, d: number) => { const n = Number(s); return s.trim() !== '' && Number.isFinite(n) ? n : d; };
    const pod = {
      ...POD_DEFAULTS, ...(cur?.pod ?? {}),
      paper_mm: num(form.paper_mm, POD_DEFAULTS.paper_mm), bleed_mm: num(form.bleed_mm, POD_DEFAULTS.bleed_mm),
      pad_unit: num(form.pad_unit, POD_DEFAULTS.pad_unit),
    } as Record<string, unknown>;
    delete pod.color;
    if (form.inks === '') { delete pod.inks; delete pod.spot; }
    else {
      pod.inks = Number(form.inks);
      if (form.inks === '2') pod.spot = { hex: form.spot_hex.trim(), name: form.spot_name.trim() }; else delete pod.spot;
    }
    const cover = {
      ...(cur?.cover ?? {}), subtitle: form.subtitle.trim(), back_text: form.back_text.trim(), accent: form.accent.trim(), front_image_path: form.front_image_path,
    };
    const colophon: Record<string, string> = {};
    COLOPHON.forEach(([k]) => { const v = (form.col[k] ?? '').trim(); if (v) colophon[k] = v; });
    const row = {
      title, work_type: form.work_type, book_kind: form.book_kind || null, subject_field: form.subject_field || null,
      language: form.language, author_line: form.author_line.trim() || null, isbn: form.isbn.trim() ? normalizeIsbn(form.isbn) : null,
      pod, cover, colophon,
    };
    setBusy(true);
    const isNew = sel === 'new';
    const id = isNew ? crypto.randomUUID() : sel!;
    const { error } = isNew
      ? await sb.from('books').insert({ id, imprint_id: imprints[0]?.id ?? null, ...row })
      : await sb.from('books').update(row).eq('id', id);
    setBusy(false);
    if (error) { setMsg({ t: '저장하지 못했습니다: ' + error.message, bad: true }); return; }
    await load();
    setSel(id);
    const saved = { ...form, isbn: row.isbn ?? '' };
    setForm(saved); setBase(JSON.stringify(saved));
    setMsg({ t: form.inks === '2' && isBrightSpot(form.spot_hex.trim()) ? '저장했습니다. 밝은 별색 — 글자색으로 쓰이면 읽기 어려울 수 있습니다.' : '저장했습니다.' });
  }

  async function uploadFront(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]; e.target.value = '';
    if (!f || !admin || !cur) return;
    const path = `covers/${cur.id}/${f.name.replace(/[^\w.-]/g, '_')}`;
    setBusy(true);
    const r = await sb.storage.from('figure-images').upload(path, f, { upsert: true, contentType: f.type || 'image/png' });
    setBusy(false);
    if (r.error) { setMsg({ t: '그림을 올리지 못했습니다: ' + r.error.message, bad: true }); return; }
    setForm(x => ({ ...x, front_image_path: path }));
    setMsg({ t: '그림을 올렸습니다. 저장을 눌러야 책 정보에 연결됩니다.' });
  }

  if (loadErr) return <main><h1>책 정보</h1><p className="msg bad">불러오지 못했습니다: {loadErr}</p></main>;
  if (!books) return <main><h1>책 정보</h1><p className="muted">불러오는 중…</p></main>;

  return (
    <main>
      <h1>책 정보</h1>
      <p className="muted" style={{ margin: 0 }}>책 종류와 학문 분야를 고르면 조판 기본값이 잡힙니다. 판권·표지·인쇄(POD) 정보도 여기서 입력합니다.</p>
      {ro && <p className="msg">구성원은 읽기만 할 수 있습니다. 책 정보 수정은 관리자만 합니다.</p>}

      <div className="row" style={{ alignItems: 'flex-start' }}>
        <section className="card" aria-labelledby="bl-h" style={{ flex: '0 0 280px' }}>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <h2 id="bl-h">책 목록</h2>
            {admin && <button className="btn" type="button" onClick={newBook}>새 책</button>}
          </div>
          {books.map(b => (
            <button key={b.id} type="button" className={'btn ' + (b.id === sel ? '' : 'ghost')} style={{ display: 'block', width: '100%', textAlign: 'left', marginBottom: 6 }} onClick={() => pick(b)}>
              {b.title}<br /><span className="note">{KIND_NAME[b.book_kind ?? ''] ?? '전문서(기본)'}{fieldName(b.subject_field) ? ' · ' + fieldName(b.subject_field) : ''}</span>
            </button>
          ))}
          {!books.length && <p className="note">등록된 책이 없습니다.</p>}
        </section>

        <div style={{ flex: '1 1 480px', minWidth: 0 }}>
          {!sel ? <section className="card"><p className="muted">왼쪽에서 책을 고르세요.</p></section> : (
            <form className="card form" onSubmit={save} aria-labelledby="bf-h">
              <h2 id="bf-h">{sel === 'new' ? '새 책' : form.title || '책 정보'}</h2>
              <fieldset disabled={ro || busy} style={{ border: 0, padding: 0, margin: 0 }}>
                <label htmlFor="b-title">제목 (필수)</label><input id="b-title" value={form.title} onChange={set('title')} required />
                <label htmlFor="b-wt">번역서/저술서</label>
                <select id="b-wt" value={form.work_type} onChange={set('work_type')}><option>번역서</option><option>저술서</option></select>
                <label htmlFor="b-kind">책 종류</label>
                <select id="b-kind" value={form.book_kind} onChange={set('book_kind')}>
                  <option value="">(미지정 — 전문서로 취급)</option>
                  {BOOK_KINDS.map(k => <option key={k.key} value={k.key}>{k.name}</option>)}
                </select>
                <p className="note" style={{ margin: 0 }}>기본값: {def.template} 템플릿 · {THEME_NAME[def.theme]} 디자인 · {SIZE_NAME[def.size]} 판형 · 출력 {def.outputs.map(o => TEMPLATE_NAME[o]).join('·')}</p>
                <label htmlFor="b-field">학문 분야</label>
                <select id="b-field" value={form.subject_field} onChange={set('subject_field')}>
                  <option value="">(선택 안 함)</option>
                  {fieldOpts.map(f => <option key={f.id} value={f.id}>{f.name}{f.active ? '' : ' (숨김)'}</option>)}
                </select>
                <label htmlFor="b-lang">언어</label>
                <select id="b-lang" value={form.language} onChange={set('language')}><option value="ko">한국어</option><option value="en">영어</option></select>
                <label htmlFor="b-author">저자 표기</label><input id="b-author" value={form.author_line} onChange={set('author_line')} placeholder="예: 홍길동 지음 / 김철수 · 이영희 옮김" />
                <label htmlFor="b-isbn">ISBN (선택)</label>
                <input id="b-isbn" value={form.isbn} onChange={set('isbn')} placeholder="978-0-306-40615-7" aria-describedby="b-isbn-s" />
                <p id="b-isbn-s" className="note" style={{ margin: 0 }}>
                  {isbnState === null ? '비워 두면 검사하지 않습니다. 하이픈·공백은 괜찮습니다.' : isbnState ? <span className="pill ok">올바름</span> : <span className="pill bad">올바르지 않음 — 저장할 수 없습니다</span>}
                </p>

                <h3>인쇄(POD)</h3>
                <div className="row">
                  <label htmlFor="p-paper">종이 두께(mm)</label><input id="p-paper" type="number" step="0.01" min="0" style={{ width: 90 }} value={form.paper_mm} onChange={set('paper_mm')} />
                  <label htmlFor="p-bleed">재단 여백(mm)</label><input id="p-bleed" type="number" step="0.5" min="0" style={{ width: 90 }} value={form.bleed_mm} onChange={set('bleed_mm')} />
                  <label htmlFor="p-inks">도수</label>
                  <select id="p-inks" value={form.inks} onChange={e => { const v = e.target.value as Form['inks']; setForm(f => ({ ...f, inks: v, spot_hex: v === '2' && !f.spot_hex ? DEFAULT_SPOT : f.spot_hex })); }}>
                    <option value="">도수 미지정 — 지금은 원래 색</option><option value="1">1도(먹)</option><option value="2">2도(먹+별색)</option><option value="4">4도(컬러)</option>
                  </select>
                  {form.inks === '2' && <>
                    <label htmlFor="p-spot">별색</label>
                    <input id="p-spot" type="color" value={HEX_RE.test(form.spot_hex) && form.spot_hex.length === 7 ? form.spot_hex : DEFAULT_SPOT} onChange={e => setForm(f => ({ ...f, spot_hex: e.target.value }))} />
                    <label htmlFor="p-spotn">별색 이름</label>
                    <input id="p-spotn" style={{ width: 160 }} value={form.spot_name} onChange={set('spot_name')} placeholder="예: PANTONE 3155 C" />
                    {!form.spot_hex && <span className="note">색을 눌러 정하세요(정하지 않으면 저장할 수 없습니다).</span>}
                    {isBrightSpot(form.spot_hex) && <span className="note">밝은 별색 — 글자에 쓰면 읽기 어려움</span>}
                  </>}
                  <label htmlFor="p-unit">쪽 단위</label>
                  <select id="p-unit" value={form.pad_unit} onChange={set('pad_unit')}><option value="2">2</option><option value="4">4</option><option value="16">16</option></select>
                </div>

                <h3>표지</h3>
                <label htmlFor="c-sub">부제</label><input id="c-sub" value={form.subtitle} onChange={set('subtitle')} />
                <label htmlFor="c-back">뒤표지 소개 글</label><textarea id="c-back" rows={4} value={form.back_text} onChange={set('back_text')} />
                <div className="row">
                  <label htmlFor="c-acc">포인트 색</label><input id="c-acc" type="color" value={form.accent || DEFAULT_ACCENT} onChange={set('accent')} />{form.accent ? <button className="btn" type="button" onClick={() => setForm(f => ({ ...f, accent: '' }))}>기본색으로</button> : <span className="note">기본색 사용 중</span>}
                </div>
                <div className="row">
                  <label htmlFor="c-img">앞면 그림</label>
                  {sel === 'new' ? <span className="note">책을 먼저 저장한 뒤 올릴 수 있습니다.</span> : <input id="c-img" type="file" accept="image/*" onChange={uploadFront} />}
                </div>
                {form.front_image_path && <p className="note" style={{ margin: 0 }}>올린 그림: {form.front_image_path}</p>}

                <h3>판권면</h3>
                <p className="note" style={{ margin: 0 }}>빈 칸은 판권면에서 빠집니다.</p>
                {COLOPHON.map(([k, label]) => (
                  <div key={k}><label htmlFor={'k-' + k}>{label}</label><input id={'k-' + k} value={form.col[k] ?? ''} onChange={setCol(k)} /></div>
                ))}
              </fieldset>
              <div className="row">
                {admin && <button className="btn" type="submit" disabled={busy}>저장</button>}
                {msg.t && <span className={'msg' + (msg.bad ? ' bad' : '')} role={msg.bad ? 'alert' : 'status'}>{msg.t}</span>}
              </div>
            </form>
          )}
        </div>
      </div>

      {admin && <SubjectFields fields={fields} onChanged={load} />}
    </main>
  );
}
