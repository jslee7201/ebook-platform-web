# 분야 프로필 + 인쇄용 PDF·표지 + PDF e-book 구현 계획 (1단계)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 책마다 '책 종류 × 학문 분야'를 고르면 조판 기본값이 잡히고, 조판 화면에서 인쇄용(POD) 본문 PDF·PDF e-book·표지 펼침면을 만들 수 있게 한다.

**Architecture:** 학문 분야 목록과 책 정보는 Supabase(열·표 추가만), 책 종류와 그 기본값·POD 계산·앞부분/표지 HTML은 `next/lib/`의 순수 함수(테스트 대상). 조판 엔진(`lib/engine/layoutengine.js`)은 **고치지 않는다** — 엔진이 만든 HTML 문자열을 `lib/output.ts`가 받아 에세이 CSS·앞부분·재단 여백을 덧붙인다. 그래서 기존 사이트(`web/layoutengine.js`)와 두 파일 동기화 약속도 건드리지 않는다.

**Tech Stack:** Next.js 16.5 App Router, React 19, TypeScript, Supabase JS v2, Paged.js 0.4.3(iframe, 기존), Node 24 `node --test`(TS 타입 제거 내장).

**Spec:** `docs/superpowers/specs/2026-12-15-genre-profiles-design.md`

## Global Constraints

- 모든 명령은 `C:\AX실습\docs(jslee)\web\next`에서. 새 npm 패키지 설치 금지(Windows 보안 정책이 네이티브 실행 파일을 막음).
- 테스트: `node --test tests/` — 테스트 파일은 `next/tests/*.test.ts`, lib 파일을 `../lib/x.ts`처럼 **확장자까지** 적어 가져옴. 테스트 대상 lib 파일(`profiles.ts`, `pod.ts`, `frontmatter.ts`, `output.ts`, `cover.ts`)은 서로를 가져올 때도 `.ts` 확장자를 붙이고, `@/` 별칭·React·Supabase를 가져오지 않는다. TS 문법은 타입 제거로 되는 것만(enum·namespace·생성자 매개변수 속성 금지).
- 빌드 확인: `npm run build` 성공(타입 검사 포함).
- 기존 세 권의 조판 결과(쪽수·그림 배치)가 바뀌면 실패. 미리보기(`preview`/`run`)에 넘기는 HTML은 테마가 `essay`가 아니면 엔진 결과와 **글자 하나 다르지 않아야** 한다.
- 공개 저장소: 원고·그림·PDF·비공개 자료를 커밋하지 않는다. 시험 책은 짧은 공개 가능 샘플 원고만.
- 운영 DB를 바꾸는 단계(마이그레이션 적용, 시험 책 만들기)는 **실행 전에 사용자에게 묻는다**.
- 화면 문구는 한국어. 권한: `books`는 구성원 읽기·관리자 쓰기(기존 정책 `books_read`/`books_admin` 유지), `book_layouts`는 구성원 쓰기(기존).
- 판형 키: `b5`(4×6배판 188×257), `shin`(신국판 152×225, **이미 패키지에 있음**), `a4`, `crown`. 크기는 패키지 `sizes[key] = { w, h, m:[top,outer,bottom,inner], label }`.
- POD 기본값: `{ paper_mm: 0.1, bleed_mm: 3, color: 'mono', binding: 'perfect', pad_unit: 2 }`.

## Review Focus

1. **저장 설정이 없는 책·책 종류가 비어 있는 책** — 기본값 '전문서'(일반·메디컬·b5)로 열려야 함. → Task 1 `defaultsFor(null)` 테스트, Task 5 화면.
2. **책등이 6mm 미만인 얇은 책** — 책등 글자를 빼고 안내를 띄워야 함(글자가 책등 밖으로 넘치면 안 됨). → Task 7 `buildCoverHtml` 테스트.
3. **미리보기 뒤에 설정·고정·패키지를 바꾸고 표지를 누름** — 옛 쪽수로 책등을 계산하면 안 됨, 표지 버튼이 막혀야 함. → Task 6 `layoutKey` 테스트 + Task 7 화면 규칙.
4. **제목·저자·소개 글에 `<`, `&`, 따옴표가 들어감(영어·한자 제목 포함)** — 앞부분·표지 HTML이 깨지지 않아야 함. → Task 6·7 이스케이프 테스트.
5. **ISBN을 하이픈·공백과 함께 입력하거나 체크 숫자가 틀림** — 하이픈·공백은 받아들이고, 틀리면 저장 전에 알려야 함. → Task 2 `isbnValid` 테스트, Task 4 화면.

---

### Task 1: 테스트 환경 + 책 종류와 기본값 (`lib/profiles.ts`)

**Files:**
- Create: `next/lib/profiles.ts`, `next/tests/profiles.test.ts`
- Modify: `next/package.json` (`"test": "node --test tests/"`), `next/tsconfig.json` (`"allowImportingTsExtensions": true` — `noEmit: true`라서 허용됨)

**Interfaces:**
- Produces:
  - `type BookKind = 'professional' | 'textbook' | 'essay' | 'general' | 'practical'`
  - `type OutputKind = 'print' | 'ebook' | 'cover'`
  - `type KindDefaults = { template: '학습서' | '일반'; theme: 'medical' | 'classic' | 'modern' | 'health' | 'essay'; size: 'b5' | 'shin' | 'a4' | 'crown'; outputs: OutputKind[] }`
  - `const BOOK_KINDS: { key: BookKind; name: string }[]` — 순서와 이름: 전문서, 강의교재, 의학·건강 에세이, 일반 단행본, 건강실용서
  - `function defaultsFor(kind: string | null | undefined): KindDefaults`
  - `const POD_DEFAULTS = { paper_mm: 0.1, bleed_mm: 3, color: 'mono', binding: 'perfect', pad_unit: 2 }`

- [ ] **Step 1: 실패하는 테스트 작성** (`tests/profiles.test.ts`, `node:test` + `node:assert/strict`)

```ts
test('essay defaults', () => assert.deepEqual(defaultsFor('essay'), { template: '일반', theme: 'essay', size: 'shin', outputs: ['print', 'ebook', 'cover'] }));
test('textbook defaults', () => assert.deepEqual(defaultsFor('textbook'), { template: '학습서', theme: 'medical', size: 'b5', outputs: ['print', 'ebook', 'cover'] }));
test('professional/general/practical', () => {
  assert.deepEqual(defaultsFor('professional'), { template: '일반', theme: 'medical', size: 'b5', outputs: ['print'] });
  assert.equal(defaultsFor('general').theme, 'modern');
  assert.equal(defaultsFor('practical').theme, 'health');
});
test('unknown or empty kind falls back to professional', () => {
  for (const k of [null, undefined, '', 'exam?']) assert.deepEqual(defaultsFor(k), defaultsFor('professional'));
});
test('kind list', () => assert.deepEqual(BOOK_KINDS.map(k => k.name), ['전문서', '강의교재', '의학·건강 에세이', '일반 단행본', '건강실용서']));
test('returned defaults are copies', () => { defaultsFor('essay').outputs.push('x' as any); assert.equal(defaultsFor('essay').outputs.length, 3); });
```

- [ ] **Step 2:** `node --test tests/` → FAIL (모듈 없음)
- [ ] **Step 3:** `lib/profiles.ts` 구현(설계서 6.2 표 그대로), `package.json`·`tsconfig.json` 수정
- [ ] **Step 4:** `node --test tests/` → PASS, `npm run build` → 성공
- [ ] **Step 5: 커밋** `git add next/lib/profiles.ts next/tests/profiles.test.ts next/package.json next/tsconfig.json && git commit -m "책 종류와 종류별 조판 기본값, 테스트 환경"`

### Task 2: POD 계산 (`lib/pod.ts`)

**Files:** Create `next/lib/pod.ts`, `next/tests/pod.test.ts`

**Interfaces:**
- Produces:
  - `function spineMm(pages: number, paperMm: number): number` — `pages / 2 * paperMm`, 소수 첫째 자리 반올림
  - `type CoverGeometry = { widthMm: number; heightMm: number; bleedMm: number; panelMm: number; spineMm: number; backX: number; spineX: number; frontX: number }` — x는 왼쪽 끝(재단 여백 포함)에서 잰 mm
  - `function coverGeometry(size: { w: number; h: number }, spine: number, bleed: number): CoverGeometry`
  - `function padPages(total: number, unit: number): number` — 보충할 빈 쪽 수
  - `function normalizeIsbn(s: string): string` (하이픈·공백 제거), `function isbnValid(s: string): boolean` (ISBN-13만)

- [ ] **Step 1: 실패하는 테스트**

```ts
test('spine', () => { assert.equal(spineMm(200, 0.1), 10); assert.equal(spineMm(70, 0.08), 2.8); assert.equal(spineMm(0, 0.1), 0); });
test('cover geometry shin', () => assert.deepEqual(coverGeometry({ w: 152, h: 225 }, 10, 3),
  { widthMm: 320, heightMm: 231, bleedMm: 3, panelMm: 152, spineMm: 10, backX: 3, spineX: 155, frontX: 165 }));
test('pad', () => { assert.equal(padPages(70, 2), 0); assert.equal(padPages(71, 2), 1); assert.equal(padPages(70, 16), 10); assert.equal(padPages(64, 16), 0); assert.equal(padPages(5, 1), 0); assert.equal(padPages(5, 0), 0); });
test('isbn', () => {
  assert.equal(isbnValid('9780306406157'), true);
  assert.equal(isbnValid('978-0-306-40615-7'), true);
  assert.equal(isbnValid(' 978 0306406157 '), true);
  assert.equal(isbnValid('9780306406158'), false);
  assert.equal(isbnValid('0306406152'), false);   // ISBN-10은 받지 않음
  assert.equal(isbnValid(''), false);
  assert.equal(normalizeIsbn('978-0-306-40615-7'), '9780306406157');
});
```

- [ ] **Step 2:** FAIL 확인 → **Step 3:** 구현 → **Step 4:** PASS
- [ ] **Step 5: 커밋** `"POD 계산: 책등·표지 크기·빈 쪽 보충·ISBN 검사"`

### Task 3: DB — 학문 분야 표와 책 정보 열 (운영 DB, 사용자 확인 후 적용)

**Files:** Create `web/sql/2026-12-15-genre-profiles.sql` (저장소에 기록용)

**Interfaces:**
- Produces (Supabase):
  - 표 `subject_fields(id text primary key, name text not null, medical_terms boolean not null default false, sort int not null default 0, active boolean not null default true)`; RLS 켬, `sf_read` SELECT `is_member()`, `sf_admin` INSERT/UPDATE `is_admin()` (DELETE 정책 없음)
  - `books` 열: `book_kind text`, `subject_field text references subject_fields(id)`, `language text not null default 'ko' check (language in ('ko','en'))`, `author_line text`, `isbn text`, `pod jsonb not null default '{"paper_mm":0.1,"bleed_mm":3,"color":"mono","binding":"perfect","pad_unit":2}'`, `cover jsonb not null default '{}'`, `colophon jsonb not null default '{}'`; `book_kind`는 check `(book_kind in ('professional','textbook','essay','general','practical'))` 또는 null
  - 초기 분야(id, name, medical_terms, sort): medicine 의학 t 10, health 보건 t 20, nursing 간호 t 30, natural_science 자연과학 f 40, animal_health 동물보건 f 50, veterinary 수의학 f 60, emergency_rescue 응급구조학 t 70, physical_therapy 물리치료 t 80, occupational_therapy 작업치료 t 90, clinical_pathology 임상병리 t 100, dental_hygiene 치위생 t 110
  - 기존 책: 『안면마비…』 professional·medicine·ko, 『사람해부학』 textbook·medicine·ko, 『Passing the Torch…』 general·medicine·en (제목 `like` 앞부분으로 찾음)

- [ ] **Step 1:** SQL 파일 작성(위 내용, 한 트랜잭션, 다시 실행해도 안전하게 `if not exists`/`on conflict do nothing`)
- [ ] **Step 2: 사용자에게 운영 DB 적용 허락받기** (무엇이 바뀌는지: 표 1개 추가, books 열 8개 추가, 세 권 값 채움 — 기존 사이트는 열 추가만이라 영향 없음)
- [ ] **Step 3:** Supabase `apply_migration`(name `genre_profiles`)으로 적용
- [ ] **Step 4: 확인 쿼리** — `select title, book_kind, subject_field, language from books` → 세 권 값이 위와 같음; `select count(*) from subject_fields` → 11; `get_advisors(security)`에 `subject_fields` RLS 경고 없음
- [ ] **Step 5: 커밋** `"DB: 학문 분야 표와 책 정보 열(종류·분야·언어·ISBN·POD·표지·판권)"`

### Task 4: 책 정보 화면 (`/books`)

**Files:**
- Create: `next/app/books/page.tsx` (glossary와 같은 `RequireMember` 감싸기, 제목 '책 정보'), `next/app/books/Books.tsx`
- Modify: `next/lib/stages.ts` — ① 원고 접수 맨 앞에 `{ slug: 'books', name: '책 정보', desc: '책 종류·학문 분야·판권·POD 설정', ported: true }`

**Interfaces:**
- Consumes: `BOOK_KINDS`, `defaultsFor`, `POD_DEFAULTS` (Task 1), `isbnValid`, `normalizeIsbn` (Task 2), Task 3 열
- Produces: `books` 행의 `book_kind, subject_field, language, author_line, isbn, pod, cover, colophon` 값(다른 화면이 읽음). 표지 앞면 그림은 `figure-images` 버킷 `covers/<book_id>/<파일명>` 경로, `cover.front_image_path`에 경로 저장.

화면 규칙:
- 왼쪽: 책 목록(제목·종류·분야). 오른쪽: 고르거나 '새 책' → 폼. 관리자(`my_role() = 'admin'`, AuthProvider의 역할 값 사용)만 입력·저장·분야 관리 가능, 구성원은 읽기 전용(입력 칸 `disabled`, 안내 한 줄).
- 폼 칸: 제목(필수), 번역서/저술서(`work_type`), 책 종류(선택 시 아래에 "기본값: 템플릿·디자인·판형·출력" 한 줄), 학문 분야(`active` 목록), 언어, 저자 표기, ISBN(입력 즉시 `isbnValid` 결과 표시, 비어 있으면 통과, 틀리면 저장 막음, 저장은 `normalizeIsbn` 값), POD(종이 두께 mm, 재단 여백 mm, 흑백/컬러, 쪽 단위 2·4·16), 표지(부제, 뒤표지 소개 글, 포인트 색, 앞면 그림 올리기), 판권면(설계서 6.1 `colophon` 칸들).
- 새 책 만들기는 `imprint_id`를 기존 임프린트(현재 하나)로 기본 선택.
- 아래 '학문 분야 관리'(관리자): 이름 바꾸기, 의학 용어 대상 표시, 순서, 숨김/보이기, 추가(id는 영문 소문자·밑줄만).

- [ ] **Step 1:** 화면 구현 (순수 로직은 Task 1·2 함수만 사용, 새 순수 함수가 필요하면 `lib/`에 테스트와 함께)
- [ ] **Step 2:** `npm run build` 성공, `node --test tests/` PASS
- [ ] **Step 3: 로컬 확인** (`npm run dev`, 관리자 계정은 사용자가 로그인) — 세 권이 Task 3 값으로 보임, ISBN `978-0-306-40615-7` 입력 시 '올바름', `9780306406158` 입력 시 저장 막힘. 운영 DB에 저장은 하지 않음(시험 책은 Task 8에서)
- [ ] **Step 4: 커밋** `"책 정보 화면: 책 종류·학문 분야·ISBN·POD·표지·판권 입력, 분야 관리"`

### Task 5: 에세이 디자인 + 조판 화면 기본값

**Files:**
- Create: `next/lib/output.ts`, `next/tests/output.test.ts`
- Modify: `next/app/layout/LayoutScreen.tsx`

**Interfaces:**
- Consumes: `defaultsFor` (Task 1)
- Produces:
  - `const ESSAY_CSS: string` — `[data-theme=essay]` 선택자만 씀(다른 테마에 영향 없음)
  - `function decorate(html: string, o: { theme: string }): string` — 테마가 `essay`면 `</style>` 앞에 `ESSAY_CSS`를 넣고, 아니면 **입력을 그대로** 돌려줌
- LayoutScreen 변경:
  - 책 목록 쿼리에 `book_kind, subject_field, language, author_line, isbn, pod, cover, colophon` 추가(Book 타입 확장)
  - `loadAll`: `book_layouts` 행이 없으면 `DEFAULT_LAY` 대신 `defaultsFor(book.book_kind)`의 template·size·theme
  - 설정 카드 위에 "책 종류: ○○ · 분야: ○○ (책 정보에서 바꿈)" 한 줄과 [종류 기본값으로 되돌리기] 버튼(값만 바꾸고 저장은 '설정 저장'으로)
  - 디자인 선택에 `<option value="essay">에세이</option>` 추가(판형 신국판은 패키지에 이미 있음)
  - `LayoutEngine.render(LayoutEngine.buildHtml(...))`를 부르는 세 곳(`rerender`, `run`의 최종 그리기, `preview`)과 `optimize`에 넘기는 측정 문서에 같은 `decorate`가 적용되게 함. `optimize`는 엔진 안에서 `buildHtml`을 부르므로 **에세이 테마일 때만** 영향이 있음 → `optimize` 호출 전 `pkg`를 `{ ...pkg, css: pkg.css + (theme === 'essay' ? ESSAY_CSS : '') }`로 넘기는 방식으로 통일(엔진 수정 없이). `decorate`도 같은 원리로 `pkg.css` 덧붙이기로 구현해도 됨 — 둘 중 하나로 일관되게.

에세이 CSS 요구(세부 수치는 빌더): 본문 `Noto Serif KR`, 줄 간격 1.75 안팎, 장 시작 제목을 쪽 위에서 1/3쯤 내린 큰 제목, 머리글 최소, 포인트 색 한 가지(`--accent`), 그림은 본문 폭 안.

- [ ] **Step 1: 실패하는 테스트**

```ts
const sample = '<!doctype html><html data-theme="medical"><head><style>a{}</style></head><body></body></html>';
test('non-essay unchanged', () => { for (const t of ['medical', 'classic', 'modern', 'health']) assert.equal(decorate(sample, { theme: t }), sample); });
test('essay css injected once', () => { const h = decorate(sample, { theme: 'essay' }); assert.equal(h.split(ESSAY_CSS).length, 2); assert.ok(h.indexOf(ESSAY_CSS) < h.indexOf('</style>')); });
test('essay css scoped', () => assert.ok(ESSAY_CSS.split('}').filter(r => r.includes('{')).every(r => r.includes('[data-theme=essay]') || r.trim().startsWith('@'))));
```

- [ ] **Step 2:** FAIL → **Step 3:** 구현 → **Step 4:** PASS, `npm run build` 성공
- [ ] **Step 5: 로컬 확인** — 세 권 각각 '현재 배치로 미리보기' 쪽수가 운영 사이트(https://ebook-platform-web-pqs4.vercel.app/layout)와 같음(값을 기록해 둠). 영어 저술서 70쪽.
- [ ] **Step 6: 커밋** `"에세이 디자인, 조판 화면에 책 종류 기본값"`

### Task 6: 앞부분(속표지·판권면·목차) + 출력 문서(인쇄용·PDF e-book)

**Files:**
- Create: `next/lib/frontmatter.ts`, `next/tests/frontmatter.test.ts`
- Modify: `next/lib/output.ts` (+ `tests/output.test.ts`), `next/app/layout/LayoutScreen.tsx`

**Interfaces:**
- Consumes: `padPages` (Task 2), `decorate` (Task 5), Task 4의 책 행
- Produces:
  - `type Heading = { level: 1 | 2; text: string; page: number; id: string | null }`
  - `function collectHeadings(doc: Document): Heading[]` — 미리보기 iframe 문서에서 `.pagedjs_page`마다 `.chap-open h1`(level 1)과 `.flow > h2`(level 2, `refs-head` 제외)를 찾아 `data-page-number`로 쪽 번호. 갈라져 다음 쪽에 이어진 조각(`data-split-from`)은 세지 않음
  - `type BookInfo = { title: string; subtitle?: string; author_line?: string; imprint?: string; isbn?: string; colophon?: Record<string, string>; lang: 'ko' | 'en' }`
  - `function tocHtml(hs: Heading[], lang: 'ko' | 'en'): string` — `<nav class="toc">`, 항목마다 제목·쪽 번호, `id`가 있으면 `<a href="#id">`
  - `function frontMatterHtml(b: BookInfo, hs: Heading[]): string` — `<section class="fm fm-title">`(속표지) + `<section class="fm fm-colophon">`(판권면: 값이 있는 칸만, ISBN) + `<section class="fm fm-toc">`; 모든 사용자 글은 이스케이프
  - `type OutputMode = 'print' | 'ebook'`
  - `function buildOutputHtml(bodyHtml: string, o: { mode: OutputMode; book: BookInfo; headings: Heading[]; bleedMm: number; padBlank: number; ebookCover?: string }): string`
    - `<main class="book…">` 바로 뒤에 (`ebook`이면 `ebookCover`) + 앞부분을 넣음
    - 앞부분은 이름 있는 쪽 `@page front`(쪽 번호·메모 칸 머리 없음). 엔진의 첫 쪽 `section.cover`는 반표제지 이름 쪽 `@page halftitle`(머리·쪽 번호 없음)로 두고 `break-before: right; counter-reset: page 1` → 앞부분이 홀수 쪽이면 Paged.js가 빈 쪽을 넣어 본문은 언제나 오른쪽 1쪽에서 시작
    - `print`: `@page { bleed: <bleedMm>mm; marks: crop; }` 추가, 끝에 `padBlank`개의 빈 쪽(`<div class="pad-blank" style="break-before:page"></div>`)
    - `ebook`: 재단 여백·재단선·빈 쪽 없음
  - `function layoutKey(s: { tpl: string; size: string; theme: string; pins: object; pkgVersion: number | null; bookId: string | null }): string` — 키 순서와 무관하게 같은 값이면 같은 문자열

LayoutScreen 변경:
- 미리보기(`preview`/`run`/`rerender`)가 끝날 때 `collectHeadings(frame.contentDocument)`, 본문 쪽수, 그때의 `layoutKey`를 상태에 저장(`rendered = { key, pages, headings, bodyHtml }` — `bodyHtml`은 실제 그림으로 그린 HTML)
- '인쇄·PDF 저장' 자리를 '출력' 선택(인쇄용 POD / PDF e-book / 표지 펼침면) + [출력 만들기] 버튼으로 바꿈. 지금 `layoutKey`와 `rendered.key`가 다르면 버튼을 막고 "설정이 바뀌었습니다. 미리보기를 다시 그려 주세요" 안내
- 인쇄용: `buildOutputHtml(..., padBlank: 0)`로 그림 → 총 쪽수로 `padPages(total, pod.pad_unit)` 계산 → 0이 아니면 그 값으로 다시 그림 → 펼침면 모양 없이 `print()`. 화면에 "앞부분 n쪽 + 본문 m쪽 + 빈 쪽 k쪽 = 총 T쪽" 표시, `rendered.totalPrint = T` 저장(표지가 씀)
- e-book: `ebookCover`는 Task 7의 `ebookCoverHtml`이 생기기 전까지 속표지와 같은 내용의 간단한 한 쪽
- 출력 뒤에도 미리보기 iframe은 출력 문서 상태로 남음 → '현재 배치로 미리보기'를 다시 누르면 본문만으로 돌아옴(안내 문구)

- [ ] **Step 1: 실패하는 테스트**

```ts
// frontmatter.test.ts
const hs = [{ level: 1, text: '1장 <뼈> & 관절', page: 3, id: 'ch1' }, { level: 2, text: '1.1 개요', page: 4, id: null }] as const;
test('toc escapes and numbers', () => { const h = tocHtml([...hs], 'ko'); assert.ok(h.includes('1장 &lt;뼈&gt; &amp; 관절')); assert.ok(h.includes('href="#ch1"')); assert.ok(/1\.1 개요[\s\S]*4/.test(h)); assert.ok(!h.includes('href="#null"')); });
test('colophon omits empty fields', () => { const h = frontMatterHtml({ title: 'T', lang: 'ko', isbn: '9780306406157', colophon: { edition: '1판', price: '' } }, []); assert.ok(h.includes('1판')); assert.ok(h.includes('9780306406157')); assert.ok(!h.includes('정가')); });
test('title escaped', () => assert.ok(frontMatterHtml({ title: 'A "B" <C>', lang: 'en' }, []).includes('A &quot;B&quot; &lt;C&gt;')));
// output.test.ts
const body = '<!doctype html><html><head><style>x{}</style></head><body><main class="book memo"><section class="cover"><h1>T</h1></section><article class="chapter"></article></main></body></html>';
const base = { book: { title: 'T', lang: 'ko' as const }, headings: [], bleedMm: 3, padBlank: 0 };
test('print has bleed and crop marks', () => { const h = buildOutputHtml(body, { ...base, mode: 'print' }); assert.ok(h.includes('bleed:3mm')); assert.ok(h.includes('marks:crop')); assert.ok(h.indexOf('fm-title') < h.indexOf('class="cover"')); });
test('ebook has no bleed', () => { const h = buildOutputHtml(body, { ...base, mode: 'ebook', ebookCover: '<section class="ecover"></section>' }); assert.ok(!h.includes('bleed:')); assert.ok(h.indexOf('ecover') < h.indexOf('fm-title')); });
test('pad blanks', () => assert.equal(buildOutputHtml(body, { ...base, mode: 'print', padBlank: 3 }).split('pad-blank').length - 1, 3));
test('layoutKey stable', () => assert.equal(layoutKey({ tpl: '일반', size: 'b5', theme: 'medical', pins: { a: 1, b: 2 }, pkgVersion: 6, bookId: 'x' }), layoutKey({ bookId: 'x', pkgVersion: 6, pins: { b: 2, a: 1 }, theme: 'medical', size: 'b5', tpl: '일반' })));
test('layoutKey changes', () => assert.notEqual(layoutKey({ tpl: '일반', size: 'b5', theme: 'medical', pins: {}, pkgVersion: 6, bookId: 'x' }), layoutKey({ tpl: '일반', size: 'shin', theme: 'medical', pins: {}, pkgVersion: 6, bookId: 'x' })));
```

(CSS 문자열은 공백 없이 `bleed:3mm`, `marks:crop`로 씀 — 테스트가 그 형태를 찾음)

- [ ] **Step 2:** FAIL → **Step 3:** 구현 → **Step 4:** PASS, `npm run build` 성공
- [ ] **Step 5: 로컬 확인** (영어 저술서) — 인쇄용 출력: 첫 쪽 속표지, 판권면, 목차(쪽 번호가 미리보기의 장 시작 쪽과 같음), 본문 첫 쪽이 오른쪽이고 쪽 번호 1, 본문 쪽수 = 미리보기 쪽수, 총 쪽수 짝수, PDF로 저장 시 재단선 보임. e-book: 재단선 없음, 목차 링크가 PDF에서 눌리는지 확인해 결과를 기록(안 되면 설계서 6.5대로 기록만)
- [ ] **Step 6: 커밋** `"앞부분(속표지·판권면·목차)과 출력: 인쇄용(POD)·PDF e-book"`

### Task 7: 표지 펼침면 + e-book 앞표지

**Files:**
- Create: `next/lib/cover.ts`, `next/tests/cover.test.ts`
- Modify: `next/app/layout/LayoutScreen.tsx`, `next/lib/output.ts`(e-book 앞표지를 `ebookCoverHtml`로 교체)

**Interfaces:**
- Consumes: `spineMm`, `coverGeometry` (Task 2), `BookInfo` (Task 6), `rendered.totalPrint`·`layoutKey` (Task 6)
- Produces:
  - `type CoverInfo = BookInfo & { back_text?: string; accent?: string; imageUrl?: string }`
  - `function buildCoverHtml(c: CoverInfo, g: CoverGeometry, fontLink: string): { html: string; spineText: boolean }` — 한 쪽짜리 문서, `@page { size: <widthMm>mm <heightMm>mm; margin: 0 }`(재단 여백은 크기에 포함), 뒤표지·책등·앞표지를 `position:absolute`로 `backX/spineX/frontX`에 배치, 앞표지 그림이 있으면 앞표지 판 전체(재단 여백까지) 배경, 없으면 `accent` 색 글자 표지. 책등 글자(세로쓰기 `writing-mode: vertical-rl`): `g.spineMm < 6`이면 넣지 않고 `spineText: false`. 뒤표지: 소개 글, ISBN 글자(바코드 없음)
  - `function ebookCoverHtml(c: CoverInfo): string` — 판형 한 쪽 크기의 앞표지 `<section class="ecover">`

LayoutScreen 변경:
- 출력 '표지 펼침면': `rendered.totalPrint`가 없거나 `layoutKey`가 바뀌었으면 막고 "먼저 인쇄용 출력을 만들어 쪽수를 정해 주세요". 있으면 `spineMm(totalPrint, pod.paper_mm)` → `coverGeometry(pkg.sizes[size], spine, pod.bleed_mm)` → `buildCoverHtml` → iframe에 그려 `print()`
- 화면에 "총 T쪽 × 종이 p mm ÷ 2 = 책등 s mm, 표지 W×H mm" 표시, `spineText === false`면 "책등이 6mm 미만이라 책등 글자를 넣지 않았습니다" 안내, `pod.color === 'mono'`면 "흑백 인쇄 설정 — 표지는 보통 컬러이니 인쇄소와 확인" 안내
- 앞표지 그림: `cover.front_image_path`가 있으면 `figure-images` 서명 주소(3600초)

- [ ] **Step 1: 실패하는 테스트**

```ts
const g = coverGeometry({ w: 152, h: 225 }, 10, 3);
test('page size', () => assert.ok(buildCoverHtml({ title: 'T', lang: 'ko' }, g, '').html.includes('size:320mm 231mm')));
test('spine text present when wide', () => { const r = buildCoverHtml({ title: '책 제목', lang: 'ko' }, g, ''); assert.equal(r.spineText, true); assert.ok(r.html.includes('vertical-rl')); });
test('no spine text under 6mm', () => { const r = buildCoverHtml({ title: '책 제목', lang: 'ko' }, coverGeometry({ w: 152, h: 225 }, 5.9, 3), ''); assert.equal(r.spineText, false); assert.ok(!r.html.includes('vertical-rl')); });
test('escapes', () => { const h = buildCoverHtml({ title: '<b>&', back_text: '"x"', lang: 'en' }, g, '').html; assert.ok(h.includes('&lt;b&gt;&amp;')); assert.ok(h.includes('&quot;x&quot;')); });
test('isbn on back only when given', () => { assert.ok(buildCoverHtml({ title: 'T', lang: 'ko', isbn: '9780306406157' }, g, '').html.includes('9780306406157')); assert.ok(!buildCoverHtml({ title: 'T', lang: 'ko' }, g, '').html.includes('ISBN')); });
```

- [ ] **Step 2:** FAIL → **Step 3:** 구현 → **Step 4:** PASS, `npm run build` 성공
- [ ] **Step 5: 로컬 확인** — 영어 저술서(b5, 인쇄용 총 쪽수 T): 표지 PDF 크기가 `2×188 + 책등 + 6` × `263`mm, 미리보기 뒤 디자인을 바꾸면 표지 버튼이 막힘
- [ ] **Step 6: 커밋** `"표지 펼침면(책등 자동 계산)과 e-book 앞표지"`

### Task 8: 회귀·수동 검증 준비 (Vercel 미리보기)

**Files:** Modify `docs/superpowers/specs/2026-12-15-genre-profiles-design.md` (검증 결과·남은 일 기록, 문서 안 링크·책갈피 결과)

- [ ] **Step 1:** `node --test tests/` 전부 PASS, `npm run build` 성공
- [ ] **Step 2:** 브랜치를 push → Vercel 미리보기 주소 확인
- [ ] **Step 3: 사용자에게 시험 책 만들기 허락받기** — 책 정보 화면에서 '의학·건강 에세이 × 의학' 시험 책 1권(공개 가능 짧은 샘플 원고, 그림 0~2개), 이후 원고 넣기·패키지 만들기·조판까지 이 책에만 DB 쓰기
- [ ] **Step 4: 회귀** — 기존 세 권 '현재 배치로 미리보기' 쪽수가 운영(main)과 같음(Task 5 기록값)
- [ ] **Step 5: 시험 책으로 세 출력** — 신국판·에세이 디자인, 인쇄용 PDF(쪽 크기 152×225 + 재단 여백 3mm, 재단선, 총 쪽수가 쪽 단위 배수), e-book PDF(앞표지, 재단 여백 없음), 표지 펼침면 PDF(크기 = 2×152 + 책등 + 6 × 231). PDF 크기는 `py -3.14`(PyMuPDF)로 `page.rect`를 mm로 바꿔 확인
- [ ] **Step 6:** 결과를 설계서 끝에 '검증 기록'으로 적고 커밋 `"1단계 검증 기록"`
