# 확인본 넘겨 보기 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 조판 PDF를 쪽 사진 '확인본 v1, v2…'로 고정해, 팀은 로그인 화면 `/proof`에서, 저자는 기한 있는 링크 `/proof/view?t=…`로 펼침면 넘겨 보기를 한다.

**Architecture:** 순수 함수는 `lib/proof.ts`(시험). 넘겨 보기 화면은 공용 컴포넌트 `app/proof/Flipbook.tsx`(사진 URL 배열만 받음). 팀 화면은 Supabase 표 `proofs`·`proof_links`·비공개 저장소 `proof-pages`를 직접 쓰고, 저자 화면은 Edge Function `proof-share`가 토큰을 확인해 서명 URL만 돌려준다.

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript, Supabase JS v2, pdf.js 3.11.174(`lib/cdn.ts` `getPdfjs`), Supabase Edge Function(Deno), `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-17-proof-viewer-design.md`

## Global Constraints

- `next/lib/engine/layoutengine.js` 수정 금지. 새 npm 라이브러리 금지(넘겨 보기는 직접 만듦).
- 화면 글은 한국어. lib 파일에는 React·Supabase 코드 없음. 시험은 `cd next && npm test`(`node --test "tests/*.test.ts"`, `.ts` 확장자 붙여 import).
- 사진: 긴 변 **1600px**, JPEG 품질 **0.85**, 한 장이 **10MB** 넘으면 품질 **0.7**로 다시. 경로 `{book}/{proof_id}/p{쪽 번호 3자리}.jpg`(예 `p001.jpg`). 저장소 `proof-pages`(비공개).
- 예상 용량 = 쪽 수 × **0.28MB**. 강제 상한 없음.
- 확인본 종류는 `'인쇄용' | 'e-book' | '기타'`, 상태는 `'만드는 중' | '완료'`. 판 번호는 DB 트리거가 매긴다.
- 링크: 토큰 32바이트 무작위 base64url(43자), DB에는 SHA-256 16진수만. 기한 7/14(기본)/30일. 전체 링크는 만들 때 한 번만 보임. 주소 `${location.origin}/proof/view?t=<토큰>`, `&p=<쪽>` 붙으면 그 쪽부터.
- 서명 URL 3600초. 저자 화면은 로그인 검사 밖, 머리글(Header) 없이, `noindex`.
- 저자 링크로는 그 확인본의 사진·책 제목·이름·v번호·쪽 수·기한만 보인다(책 id·다른 판·원고 금지). 익명(anon)에게 표·저장소 권한 없음.
- 서비스 키는 Edge Function 안의 환경 변수(`SUPABASE_SERVICE_ROLE_KEY`)로만. 웹 코드·저장소에 넣지 않음.
- 운영 DB 적용·저장소 만들기·Edge Function 배포는 controller가 사용자 승인 후에 한다. 구현 작업자는 운영에 쓰지 않는다.
- 커밋 메시지 한국어, 끝에 `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. push 금지.

## Review Focus

1. 홀수·짝수 쪽 수, 1쪽짜리 확인본에서 펼침면 묶음과 '마지막 쪽'이 맞아야 한다 → Task 1 시험.
2. 쪽 번호 입력이 범위 밖(0, 전체+1, 글자)일 때 넘겨 보기가 깨지지 않고 가까운 끝으로 간다 → Task 1 `clampPage` 시험.
3. 기한이 정확히 지금인 링크, 거둔 뒤 기한이 남은 링크 → '기한 지남'/'거둠' → Task 1 `linkState` 시험.
4. 서명 URL이 1시간 뒤 끝나 사진이 깨지면 저자 화면이 다시 받아 온다 → Task 5 (onError 1회 재요청) 수동 확인.
5. 만들기 중간에 창을 닫아 '만드는 중'으로 남은 판 → 만든 본인에게 '정리하기'가 보이고 목록 기본 보기에는 안 보인다 → Task 4 `visibleProofs` 시험(Task 1에 함수).

---

### Task 1: `lib/proof.ts` 순수 함수

**Files:**
- Create: `next/lib/proof.ts`
- Test: `next/tests/proof.test.ts`

**Interfaces:**
- Produces:
  - `type ViewMode = 'spread' | 'single'`
  - `spreads(pages: number, mode: ViewMode): number[][]` — 1부터 시작하는 쪽 번호 묶음. spread: `[[1],[2,3],[4,5],…]`, 마지막이 홀로 남으면 `[n]`. single: `[[1],[2],…]`. pages ≤ 0 → `[]`.
  - `spreadOf(page: number, pages: number, mode: ViewMode): number` — 그 쪽이 든 묶음의 0부터 index(범위 밖 쪽은 clamp 후).
  - `clampPage(v: unknown, pages: number): number` — 숫자로 바꿔 정수화, NaN → 1, 1..pages로 자름(pages<1이면 1).
  - `fitSize(w: number, h: number, maxLong: number): { w: number; h: number }` — 긴 변이 maxLong보다 크면 비율 유지 축소(반올림), 아니면 그대로.
  - `pagePath(book: string, proofId: number, page: number): string` — `${book}/${proofId}/p${3자리}.jpg`(1000쪽 이상은 자릿수 그대로).
  - `estimateMb(pages: number): number` — `pages*0.28`을 소수 첫째 자리 반올림.
  - `type LinkRow = { expires_at: string; revoked_at: string | null }`; `linkState(l: LinkRow, now: Date): '쓸 수 있음' | '기한 지남' | '거둠'` — 거둠이 먼저, `expires_at <= now`면 기한 지남.
  - `type ProofRow = { id: number; status: '만드는 중' | '완료'; created_by: string | null }`; `visibleProofs<T extends ProofRow>(rows: T[], uid: string | null): { done: T[]; mine: T[] }` — done = 완료, mine = 만드는 중이면서 created_by === uid.
  - `newToken(): string` — `crypto.getRandomValues` 32바이트 → base64url(패딩 없음, 43자).
  - `sha256Hex(text: string): Promise<string>` — `crypto.subtle.digest('SHA-256', …)` 소문자 16진수 64자.
  - `shareUrl(origin: string, token: string, page?: number): string` — `${origin}/proof/view?t=${token}` + (page>1이면 `&p=${page}`).

- [ ] **Step 1: 실패하는 시험 쓰기** (`next/tests/proof.test.ts`)

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spreads, spreadOf, clampPage, fitSize, pagePath, estimateMb, linkState, visibleProofs, newToken, sha256Hex, shareUrl } from '../lib/proof.ts';

test('spreads: 첫 쪽 혼자, 이후 2쪽씩', () => {
  assert.deepEqual(spreads(5, 'spread'), [[1], [2, 3], [4, 5]]);
  assert.deepEqual(spreads(4, 'spread'), [[1], [2, 3], [4]]);
  assert.deepEqual(spreads(1, 'spread'), [[1]]);
  assert.deepEqual(spreads(0, 'spread'), []);
  assert.deepEqual(spreads(3, 'single'), [[1], [2], [3]]);
});
test('spreadOf·clampPage', () => {
  assert.equal(spreadOf(1, 5, 'spread'), 0);
  assert.equal(spreadOf(3, 5, 'spread'), 1);
  assert.equal(spreadOf(4, 4, 'spread'), 2);
  assert.equal(spreadOf(99, 5, 'spread'), 2);
  assert.equal(spreadOf(3, 5, 'single'), 2);
  assert.equal(clampPage('0', 10), 1);
  assert.equal(clampPage(11, 10), 10);
  assert.equal(clampPage('abc', 10), 1);
  assert.equal(clampPage('4.7', 10), 4);
  assert.equal(clampPage(3, 0), 1);
});
test('fitSize·pagePath·estimateMb', () => {
  assert.deepEqual(fitSize(3200, 4736, 1600), { w: 1081, h: 1600 });
  assert.deepEqual(fitSize(4000, 2000, 1600), { w: 1600, h: 800 });
  assert.deepEqual(fitSize(800, 1000, 1600), { w: 800, h: 1000 });
  assert.equal(pagePath('b1', 7, 3), 'b1/7/p003.jpg');
  assert.equal(pagePath('b1', 7, 1234), 'b1/7/p1234.jpg');
  assert.equal(estimateMb(110), 30.8);
});
test('linkState', () => {
  const now = new Date('2026-12-17T00:00:00Z');
  assert.equal(linkState({ expires_at: '2026-12-18T00:00:00Z', revoked_at: null }, now), '쓸 수 있음');
  assert.equal(linkState({ expires_at: '2026-12-17T00:00:00Z', revoked_at: null }, now), '기한 지남');
  assert.equal(linkState({ expires_at: '2026-12-30T00:00:00Z', revoked_at: '2026-12-16T00:00:00Z' }, now), '거둠');
});
test('visibleProofs', () => {
  const rows = [
    { id: 1, status: '완료' as const, created_by: 'u2' },
    { id: 2, status: '만드는 중' as const, created_by: 'u1' },
    { id: 3, status: '만드는 중' as const, created_by: 'u2' },
  ];
  const v = visibleProofs(rows, 'u1');
  assert.deepEqual(v.done.map((r) => r.id), [1]);
  assert.deepEqual(v.mine.map((r) => r.id), [2]);
});
test('newToken·sha256Hex·shareUrl', async () => {
  const t = newToken();
  assert.match(t, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(t, newToken());
  assert.equal(await sha256Hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.equal(shareUrl('https://x.app', 'TOK'), 'https://x.app/proof/view?t=TOK');
  assert.equal(shareUrl('https://x.app', 'TOK', 24), 'https://x.app/proof/view?t=TOK&p=24');
  assert.equal(shareUrl('https://x.app', 'TOK', 1), 'https://x.app/proof/view?t=TOK');
});
```

- [ ] **Step 2: 실패 확인** — Run: `cd next && npm test` · Expected: proof.test.ts가 모듈 없음으로 FAIL.
- [ ] **Step 3: `next/lib/proof.ts`에 위 Interfaces 그대로 구현.** base64url은 `btoa(String.fromCharCode(...bytes))`에서 `+`→`-`, `/`→`_`, `=` 제거.
- [ ] **Step 4: 통과 확인** — `cd next && npm test` 전부 PASS, `npx tsc --noEmit` 깨끗.
- [ ] **Step 5: 커밋** — `git add next/lib/proof.ts next/tests/proof.test.ts && git commit -m "확인본: 펼침면·링크 순수 함수"`

---

### Task 2: DB 변경 SQL과 Edge Function 소스(운영 적용은 하지 않음)

**Files:**
- Create: `sql/2026-12-17-proof-viewer.sql`
- Create: `supabase/functions/proof-share/index.ts`

**Interfaces:**
- Produces(이름 고정 — 뒤 작업이 씀):
  - 표 `public.proofs(id bigint identity pk, book_id uuid not null references books(id) on delete cascade, version int not null, label text not null, kind text not null check (kind in ('인쇄용','e-book','기타')), status text not null default '만드는 중' check (status in ('만드는 중','완료')), pages int, page_w int, page_h int, bytes bigint, created_by uuid default auth.uid(), created_at timestamptz not null default now(), unique(book_id, version))`
  - 트리거 `proofs_set_version` (before insert): `pg_advisory_xact_lock(hashtext(new.book_id::text))` 후 `new.version := coalesce(max(version),0)+1` (그 책). 클라이언트가 넣은 version은 무시.
  - 표 `public.proof_links(id bigint identity pk, proof_id bigint not null references proofs(id) on delete cascade, token_hash text not null unique, expires_at timestamptz not null, revoked_at timestamptz, note text, created_by uuid default auth.uid(), created_at timestamptz not null default now())`
  - RLS(두 표 모두 enable): proofs — select/insert/update `is_member()`, delete `is_admin() or (status='만드는 중' and created_by = auth.uid())`. proof_links — select/insert/update `is_member()`, delete `is_admin()`. anon 정책 없음.
  - 저장소: `insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values ('proof-pages','proof-pages',false,10485760,array['image/jpeg'])`. storage.objects 정책 4개(`proof_read`, `proof_ins`, `proof_upd`: `bucket_id='proof-pages' and is_member()`; `proof_del`: `bucket_id='proof-pages' and (is_admin() or owner = auth.uid())`).
  - Edge Function `proof-share`: `POST` JSON `{ token: string }` → 200 `{ title: string, label: string, version: number, pages: number, expires_at: string, urls: string[] }` (urls는 쪽 순서, 길이 = pages) / 410 `{ error: '이 링크는 기한이 지났거나 거둬졌습니다. 출판사에 새 링크를 요청해 주세요.' }`(없음·거둠·기한 지남·확인본 미완료 모두 같은 응답) / 400 `{ error: '잘못된 요청입니다.' }`(token이 43자 base64url 아님). CORS: `Access-Control-Allow-Origin: *`, `OPTIONS` 응답, 허용 헤더 `authorization, x-client-info, apikey, content-type`.

- [ ] **Step 1: SQL 파일 작성** — 위 내용을 한 파일에, 맨 위에 "운영 적용: controller가 사용자 승인 후 apply_migration(이름 `proof_viewer`)" 주석. 다른 표 SQL(`sql/2026-12-15-genre-profiles.sql`)의 정책 이름·문체를 따른다.
- [ ] **Step 2: Edge Function 작성** — Deno, `import { createClient } from 'npm:@supabase/supabase-js@2'`, `Deno.env.get('SUPABASE_URL')`·`Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')`. 토큰 SHA-256(Web Crypto) → `proof_links` 행(`revoked_at is null`, `expires_at > now()`) → `proofs`(status '완료') → `books.title` → 경로 `pagePath` 규칙으로 1..pages 만들고 `storage.from('proof-pages').createSignedUrls(paths, 3600)`. 서명 URL 중 하나라도 실패하면 500 `{ error: '사진을 불러오지 못했습니다.' }`. 응답에 book_id·proof id를 넣지 않는다. 경로 규칙은 함수 안에 복사(주석에 `lib/proof.ts pagePath와 같아야 함`).
- [ ] **Step 3: 확인** — `cd next && npm test`(기존 그대로 PASS), SQL을 눈으로 두 번 읽어 Interfaces와 이름이 같은지 대조. Deno가 없으면 타입 검사는 생략하고 보고서에 적는다.
- [ ] **Step 4: 커밋** — `git add sql/2026-12-17-proof-viewer.sql supabase/functions/proof-share/index.ts && git commit -m "확인본: DB 변경 SQL·저자 링크 확인 함수 소스(운영 적용 전)"`

---

### Task 3: 넘겨 보기 컴포넌트 `Flipbook`

**Files:**
- Create: `next/app/proof/Flipbook.tsx`, `next/app/proof/proof.module.css`

**Interfaces:**
- Consumes: Task 1 `spreads`, `spreadOf`, `clampPage`, `ViewMode`.
- Produces: `export function Flipbook(props: { urls: string[]; startPage?: number; onPage?: (page: number) => void; onImageError?: () => void }): JSX.Element`
  - urls[i] = i+1쪽 사진. 보기 방식 단추 '펼침면'/'한 쪽씩', 화면 너비 < 768px이면 자동 'single'(단추로 바꿀 수 있음).
  - 좌우 화살표 단추, 키보드 ←/→(입력칸에 초점 있을 때는 무시), 터치 밀기(가로 50px 이상), 쪽 번호 입력칸+'가기'(clampPage). 아래 'n–m / 전체'(한 쪽이면 'n / 전체')와 진행 막대.
  - '전체보기' 단추 → 작은 그림 격자(쪽 번호 표시), 누르면 그 쪽으로 가고 닫힘. 격자 이미지는 `loading="lazy"`.
  - 쪽 사진을 누르면 화면 가득 크게(원래 크기, 스크롤), 다시 누르거나 Esc로 돌아옴.
  - 지금 묶음 앞뒤 2묶음만 `<img>`를 미리 만든다(나머지는 안 만듦).
  - 쪽이 바뀔 때마다 `onPage(묶음의 첫 쪽)` 호출. 어떤 `<img>`든 오류가 나면 `onImageError()`를 부른다(같은 urls 배열에 대해 한 번만).
  - 펼침면은 왼쪽 짝수·오른쪽 홀수, 첫 쪽은 오른쪽에 혼자. 가운데 접는 선 그림자 정도의 스타일.

- [ ] **Step 1: 구현** — 상태 `idx`(묶음 index), `mode`. 묶음은 `spreads(urls.length, mode)`, 모드가 바뀌면 지금 첫 쪽을 유지(`spreadOf`).
- [ ] **Step 2: 확인** — `cd next && npx tsc --noEmit` 깨끗, `npx eslint app/proof` 오류 없음, `npm test` PASS. (화면 확인은 Task 6에서 controller가 함.)
- [ ] **Step 3: 커밋** — `git commit -m "확인본: 펼침면 넘겨 보기 컴포넌트"`

---

### Task 4: 팀 화면 `/proof` — 확인본 목록·만들기·링크·지우기

**Files:**
- Create: `next/app/proof/page.tsx`, `next/app/proof/ProofScreen.tsx`, `next/app/proof/makeProof.ts`
- Modify: `next/lib/stages.ts`(조판 단계 items에 `{ slug: 'proof', name: '확인본 넘겨 보기', desc: '조판 PDF를 판으로 고정해 저자·팀이 넘겨 봄', ported: true }`를 'layout' 다음에)
- Modify: `next/app/proof/proof.module.css`(필요한 클래스 추가)

**Interfaces:**
- Consumes: Task 1 전부, Task 2 표·저장소 이름, Task 3 `Flipbook`. `sb`(`@/lib/supabase`), `useAuth()`(`@/components/AuthProvider` — uid·관리자 여부를 거기서 얻는 방식은 기존 화면 FigReview/LayoutScreen을 따른다), `getPdfjs()`(`@/lib/cdn`).
- Produces: `makeProof.ts` — `renderPdfToJpegs(file: File, onEach: (page: number, total: number, blob: Blob, w: number, h: number) => Promise<void>): Promise<number>` (쪽 수 반환). 쪽마다 `fitSize(…,1600)`로 캔버스를 그려 `toBlob('image/jpeg',0.85)`, 10MB 넘으면 0.7로 다시, 그린 뒤 `page.cleanup()`과 캔버스 크기 0으로 비움. 끝에 `pdf.destroy()`(finally).

- [ ] **Step 1: page.tsx** — `export const metadata = { title: '확인본 넘겨 보기' }`, `<RequireMember><ProofScreen /></RequireMember>`.
- [ ] **Step 2: ProofScreen 위쪽** — 책 고르기(모든 책, `books` id·title), 주소 `?book=&v=&p=`를 읽고 쓴다(`router.replace`, 쪽이 바뀌면 p 갱신). 확인본 목록은 `visibleProofs`: 완료만 표(v·이름(고치기 가능, 칸에서 벗어나면 update)·종류·쪽 수·만든 날). 만든 사람 칸은 두지 않는다(사용자 이름을 읽을 공용 방법이 없음 — 설계서 4.2와 다른 점, controller 결정). 내가 만들다 남긴 '만드는 중'은 따로 "만들다 멈춘 확인본" 줄과 '정리하기'(그 폴더 사진 `list`→`remove` 후 행 delete).
- [ ] **Step 3: 확인본 만들기(접힌 구역)** — PDF 파일, 이름(필수), 종류 select(기본 '인쇄용'). 파일을 고르면 pdf.js로 쪽 수만 읽어 '예상 용량 약 {estimateMb}MB'. '만들기' → ① `proofs` insert(book_id,label,kind) `select('id,version')` → ② `renderPdfToJpegs`로 쪽마다 `upload(pagePath(...), blob, { contentType:'image/jpeg', upsert:true })`, 진행 'n/전체 쪽 올리는 중' → ③ update pages·bytes(합)·page_w·page_h(1쪽)·status '완료' → 목록 새로 고침·그 판 열기. 실패하면 '{n}쪽에서 멈췄습니다: {오류}. 아래 "만들다 멈춘 확인본"에서 정리할 수 있습니다.'
- [ ] **Step 4: 넘겨 보기** — 고른 확인본의 경로 1..pages를 `createSignedUrls(…,3600)` 한 번에 받아 `<Flipbook urls startPage={p} onPage={…} onImageError={다시 받기}/>`.
- [ ] **Step 5: 저자에게 보낼 링크 구역**(고른 확인본 아래) — 받는 사람 메모, 기한 select 7/14/30(기본 14) → '링크 만들기': `newToken()` → `sha256Hex` → `proof_links` insert(proof_id, token_hash, expires_at=now+일수, note) → `shareUrl(location.origin, token)`를 입력칸(읽기 전용)+'복사'(navigator.clipboard)로 보여 주고 "이 링크는 지금만 보입니다. 잃어버리면 새로 만드세요." 링크 목록: 메모·만든 날·기한(YYYY-MM-DD)·`linkState` + 쓸 수 있는 것에 '거두기'(update revoked_at=now()).
- [ ] **Step 6: 지우기** — 관리자에게만 '이 확인본 지우기'(confirm "v{n} {이름}의 사진 {pages}장과 링크를 지웁니다. 되돌릴 수 없습니다."): 폴더 `list`(limit 2000) → `remove` → 실패 수가 0이면 행 delete, 아니면 '사진 n장을 못 지웠습니다. 다시 눌러 주세요.'
- [ ] **Step 7: 확인** — `npm test` PASS, `npx tsc --noEmit` 깨끗, `npx eslint app/proof lib/stages.ts` 오류 없음, `npm run build` 성공. 운영 DB에는 쓰지 않는다(표가 아직 없음).
- [ ] **Step 8: 커밋** — `git commit -m "확인본: 팀 화면(목록·만들기·저자 링크·지우기), 흐름도 항목"`

---

### Task 5: 저자 화면 `/proof/view`

**Files:**
- Create: `next/app/proof/view/page.tsx`, `next/app/proof/view/AuthorView.tsx`
- Modify: `next/components/Header.tsx`(pathname이 `/proof/view`로 시작하면 `return null`)

**Interfaces:**
- Consumes: Task 3 `Flipbook`, Task 1 `clampPage`, Task 2 함수 응답 모양. 함수 호출은 `sb.functions.invoke('proof-share', { body: { token } })`.
- Produces: 화면만.

- [ ] **Step 1: page.tsx** — `export const metadata = { title: '확인본 보기', robots: { index: false, follow: false } }`. RequireMember로 감싸지 않는다. `useSearchParams`를 쓰므로 `<Suspense>`로 감싼다.
- [ ] **Step 2: AuthorView** — `t`, `p` 읽기 → 함수 호출 → 성공이면 위에 '{title} · {label} (v{version}) · 링크 기한 {YYYY-MM-DD}까지', 아래 `<Flipbook urls startPage={clampPage(p,pages)} onImageError={다시 호출해 urls 교체}/>`. 410/오류면 함수가 준 문구(없으면 '이 링크는 기한이 지났거나 거둬졌습니다. 출판사에 새 링크를 요청해 주세요.'), 400이면 '링크 주소가 올바르지 않습니다.' 불러오는 중 '확인본을 불러오는 중…'. `t`가 없으면 400 문구.
- [ ] **Step 3: Header** — 위 조건으로 null. 다른 화면은 그대로.
- [ ] **Step 4: 확인** — `npm test`, `npx tsc --noEmit`, `npx eslint app/proof components/Header.tsx`, `npm run build` 모두 통과.
- [ ] **Step 5: 커밋** — `git commit -m "확인본: 저자용 링크 화면(로그인 없이, 머리글 없음, noindex)"`

---

### Task 6: 운영 적용과 미리보기 확인 (controller)

- [ ] 사용자 승인 받기: ① `sql/2026-12-17-proof-viewer.sql` 운영 적용(`apply_migration` `proof_viewer`) ② Edge Function `proof-share` 배포(JWT 확인 끔) ③ 브랜치 push.
- [ ] 적용 후 확인(읽기 SQL): 표·트리거·정책·버킷이 Interfaces와 같은지, anon 정책 없음.
- [ ] 미리보기에서: 사람해부학 조판 → 'PDF로 저장' 파일(사용자가 저장해 주거나 기존 파일)로 확인본 v1 만들기(운영 저장소에 씀 — 승인 범위 안에서), 펼침면·한 쪽씩·키보드·전체보기·크게 보기·`?p=` 확인, 링크 만들기 → 로그인 안 한 새 탭(또는 사이트 로그아웃 상태)에서 열림 확인, 거두기 후 안 열림 확인, 다른 판 사진 경로를 직접 열 수 없음(비공개) 확인.
- [ ] 결과를 설계서 끝 '검증 기록'에 적고 커밋.
