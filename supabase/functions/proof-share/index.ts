// proof-share: 저자 링크 토큰을 확인해 확인본 사진의 서명 URL만 돌려준다.
// 배포: verify_jwt = false (저자는 로그인하지 않음).
// 환경 변수 SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY는 Supabase가 자동으로 넣어 준다.
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8' },
  });
}

const GONE = { error: '이 링크는 기한이 지났거나 거둬졌습니다. 출판사에 새 링크를 요청해 주세요.' };

// lib/proof.ts pagePath와 같아야 함
function pagePath(book: string, proofId: number, page: number): string {
  return `${book}/${proofId}/p${String(page).padStart(3, '0')}.jpg`;
}

// lib/proof.ts sha256Hex와 같아야 함(UTF-8 → SHA-256 → 소문자 16진수)
async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

// DB 오류는 로그(토큰 없이)만 남기고 500으로 답한다.
function fail(where: string, e: { message?: string }): Response {
  console.error('proof-share', where, e?.message);
  return json({ error: '사진을 불러오지 못했습니다.' }, 500);
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: '잘못된 요청입니다.' }, 400);

  let token: unknown;
  try {
    token = (await req.json())?.token;
  } catch {
    return json({ error: '잘못된 요청입니다.' }, 400);
  }
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
    return json({ error: '잘못된 요청입니다.' }, 400);
  }

  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  });

  const hash = await sha256Hex(token);
  const nowIso = new Date().toISOString();
  const { data: link, error: linkErr } = await sb
    .from('proof_links')
    .select('proof_id, expires_at')
    .eq('token_hash', hash)
    .is('revoked_at', null)
    .gt('expires_at', nowIso)
    .maybeSingle();
  if (linkErr) return fail('proof_links', linkErr);
  if (!link) return json(GONE, 410);

  const { data: proof, error: proofErr } = await sb
    .from('proofs')
    .select('id, book_id, version, label, pages, status')
    .eq('id', link.proof_id)
    .maybeSingle();
  if (proofErr) return fail('proofs', proofErr);
  if (!proof || proof.status !== '완료' || !proof.pages || proof.pages < 1) return json(GONE, 410);

  const { data: book, error: bookErr } = await sb.from('books').select('title').eq('id', proof.book_id).maybeSingle();
  if (bookErr) return fail('books', bookErr);
  if (!book) return json(GONE, 410);

  const paths: string[] = [];
  for (let p = 1; p <= proof.pages; p++) paths.push(pagePath(proof.book_id, proof.id, p));

  const { data: signed, error } = await sb.storage.from('proof-pages').createSignedUrls(paths, 600); // 10분: 거두기가 이미 열린 화면에도 10분 안에 듣게
  if (error || !signed || signed.length !== paths.length || signed.some((s) => !s.signedUrl || s.error)) {
    console.error('proof-share', 'createSignedUrls', error?.message ?? 'incomplete result');
    return json({ error: '사진을 불러오지 못했습니다.' }, 500);
  }

  // 책 id·확인본 id는 응답에 넣지 않는다.
  return json({
    title: book.title,
    label: proof.label,
    version: proof.version,
    pages: proof.pages,
    expires_at: link.expires_at,
    urls: signed.map((s) => s.signedUrl),
  });
});
