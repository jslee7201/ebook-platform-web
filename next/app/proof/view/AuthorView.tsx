'use client';
// 확인본 넘겨 보기(저자 화면): 링크 토큰을 Edge Function proof-share에 보내 사진 주소를 받아 넘겨 본다. 로그인 없음.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { sb } from '@/lib/supabase';
import { clampPage } from '@/lib/proof';
import { Flipbook } from '../Flipbook';

type Shared = { title: string; label: string; version: number; pages: number; expires_at: string; urls: string[] };
const GONE = '이 링크는 기한이 지났거나 거둬졌습니다. 출판사에 새 링크를 요청해 주세요.';
const BAD = '링크 주소가 올바르지 않습니다.';
const ymd = (t: string) => new Date(t).toLocaleDateString('sv-SE'); // YYYY-MM-DD

/** 함수 호출. 성공이면 data, 실패면 화면에 보일 문구. */
async function fetchShared(token: string): Promise<{ data: Shared } | { msg: string }> {
  const { data, error } = await sb.functions.invoke('proof-share', { body: { token } });
  if (!error) return { data: data as Shared };
  const res = (error as { context?: unknown }).context;
  if (res instanceof Response) {
    let body: { error?: unknown } | null = null;
    try { body = await res.json(); } catch { /* 본문 없음 */ }
    const m = typeof body?.error === 'string' ? body.error : '';
    if (res.status === 400) return { msg: BAD };
    return { msg: m || (res.status === 410 ? GONE : '확인본을 불러오지 못했습니다. 잠시 뒤 다시 열어 주세요.') };
  }
  return { msg: '확인본을 불러오지 못했습니다. 인터넷 연결을 확인하고 다시 열어 주세요.' };
}

export function AuthorView() {
  const params = useSearchParams();
  const token = params.get('t') ?? '';
  const [startPage] = useState(() => params.get('p'));

  const [shared, setShared] = useState<Shared | null>(null);
  const [msg, setMsg] = useState<string | null>(token ? null : BAD);
  const [stuck, setStuck] = useState(false);
  const lastRefetch = useRef(0);
  const busy = useRef(false);

  useEffect(() => {
    if (!token) return;
    let alive = true;
    fetchShared(token).then((r) => {
      if (!alive) return;
      if ('data' in r) setShared(r.data); else setMsg(r.msg);
    });
    return () => { alive = false; };
  }, [token]);

  // 사진 주소가 끝나 깨지면 다시 받되 60초에 한 번까지. 그 안에 또 깨지면 멈추고 안내.
  const onImageError = useCallback(() => {
    if (!token || busy.current) return;
    const t = Date.now();
    if (lastRefetch.current && t - lastRefetch.current < 60000) { setStuck(true); return; }
    lastRefetch.current = t;
    busy.current = true;
    fetchShared(token).then((r) => {
      busy.current = false;
      if ('data' in r) setShared(r.data); else setMsg(r.msg);
    });
  }, [token]);

  if (msg) return <main><p className="msg bad">{msg}</p></main>;
  if (!shared) return <main><p className="note">확인본을 불러오는 중…</p></main>;
  return (
    <main>
      <p style={{ margin: 0 }}><b>{shared.title}</b> · {shared.label} (v{shared.version}) · 링크 기한 {ymd(shared.expires_at)}까지</p>
      {stuck && <p className="msg bad">사진을 불러오지 못했습니다. 잠시 뒤 다시 열어 주세요.</p>}
      <Flipbook urls={shared.urls} startPage={clampPage(startPage, shared.pages)} onImageError={onImageError} />
    </main>
  );
}
