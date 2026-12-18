# 중요 장 색띠 + 앞부분 인포그래픽 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 조판 설정에서 고른 '중요 장'의 모든 쪽 바깥 가장자리에 연한 색띠와 세로 글자를 그리고, 그림 대장의 `앞-N` 그림을 첫 부 앞 펼침면 전면 그림으로 넣는다.

**Architecture:** 색띠는 `lib/output.ts`의 순수 함수가 만든 CSS(Paged.js 이름 있는 쪽)를 테마 CSS와 같은 자리에 덧붙인다. 설정은 `book_layouts.key_chapters`에 저장한다. 앞부분 그림은 `lib/engine/pkgbuild.js`가 패키지에 제목 없는 장으로 넣는다. `layoutengine.js`는 고치지 않는다.

**Tech Stack:** Next.js 16, React 19, TypeScript, Supabase JS v2, Paged.js 0.4.3, node --test (`cd next && npm test`).

**Spec:** `docs/superpowers/specs/2026-12-18-key-chapters-design.md`

## Global Constraints

- `lib/engine/layoutengine.js`는 고치지 않는다.
- CSS 선택자 괄호 안에 쉼표를 쓰지 않는다(Paged.js가 선택자를 쉼표로 자름). 시험 `건강 테마: 괄호 안에 쉼표 없음`과 같은 검사를 새 CSS에도 적용한다.
- 띠: 폭 8mm, 오른쪽 쪽=오른쪽 가장자리, 왼쪽 쪽=왼쪽 가장자리, 재단 여백까지(`var(--pagedjs-bleed-right)`·`var(--pagedjs-bleed-left)`, 없으면 0mm), 바탕 `var(--quote-bg)`, 글자 `var(--accent)` 9pt 굵게 세로쓰기(`writing-mode:vertical-rl`) 세로 가운데, `-webkit-print-color-adjust:exact;print-color-adjust:exact`.
- 이름 있는 쪽 이름: `kc-<장 id>` (장 id는 패키지의 `S6` 같은 값). 규칙: `article.chapter:has(> header#S6){page:kc-S6}`.
- 설정 저장 형식: `book_layouts.key_chapters` jsonb, 기본 `'[]'`, 원소 `{ "title": string, "band": string }`. 장은 제목으로 찾는다.
- 앞부분 그림 번호: `앞-1`, `앞-2`… (정규식 `^앞-(\d+)$`), 번호 순서대로.
- 운영 DB 변경은 사용자 승인 뒤에 controller가 한다(구현자는 SQL 파일만 쓴다).
- lib/*.ts에는 React·Supabase 코드를 넣지 않는다. 시험 import는 `.ts` 확장자를 붙인다.

## Review Focus

- 띠 글자에 `"`·`\`·줄바꿈이 있을 때 CSS `content` 문자열이 깨지지 않아야 한다 → Task 1 시험 `keyBandCss: 띠 글자 따옴표·역슬래시 이스케이프`.
- 같은 제목의 장이 둘이면 둘 다 띠가 붙어야 한다(제목으로 찾으므로) → Task 1 시험 `matchKeyChapters: 같은 제목 둘 다`.
- 못 찾은 제목은 CSS에 넣지 않고 따로 돌려줘야 한다 → Task 1 시험 `matchKeyChapters: 못 찾음`.
- `앞-N`이 있지만 부가 없는 원고(장만 있는 PDF·HWPX)에서도 앞 장이 맨 앞에 들어가야 한다 → Task 2 시험 `앞부분 그림: 부 없으면 맨 앞`.
- `앞-N` 그림에 파일이 없으면 빈 figure를 만들지 않아야 한다 → Task 2 시험 `앞부분 그림: 파일 없는 것은 뺌`.

---

### Task 1: 중요 장 색띠 CSS + 조판 설정 + 열 추가 SQL

**Files:**
- Modify: `next/lib/output.ts`
- Modify: `next/app/layout/LayoutScreen.tsx`
- Create: `sql/2026-12-18-key-chapters.sql`
- Test: `next/tests/output.test.ts`

**Interfaces:**
- Produces (`lib/output.ts`):
  - `export type KeyChapter = { title: string; band: string }`
  - `export function matchKeyChapters(chapters: { id: string; title: string; kind?: string | null }[], keys: KeyChapter[]): { hits: { id: string; band: string }[]; missing: string[] }` — 부(`kind==='part'`)는 제외, 제목은 앞뒤 공백을 빼고 같으면 일치, 같은 제목 여러 장 모두 hit, 어느 장에도 없는 key의 title은 missing.
  - `export function keyBandCss(hits: { id: string; band: string }[]): string` — hits가 비면 `''`.
  - `decorate(html, { theme, accent, keys? })`와 `themePkg(pkg, theme, accent, keys?)`: `keys`(= `keyBandCss` 결과 문자열)가 있으면 모든 테마에서 테마 CSS 뒤에 덧붙임. 없으면 지금과 똑같은 결과.

- [ ] **Step 1: 실패하는 시험 쓰기** (`tests/output.test.ts`에 추가)

```ts
test('matchKeyChapters: 제목으로 찾고 부는 뺌', () => {
  const ch = [{ id: 'P1', title: '3S 그리고 119', kind: 'part' }, { id: 'S6', title: '3S 그리고 119', kind: null }, { id: 'S7', title: '응급실' }];
  assert.deepEqual(matchKeyChapters(ch, [{ title: ' 3S 그리고 119 ', band: '3S·119' }]), { hits: [{ id: 'S6', band: '3S·119' }], missing: [] });
});
test('matchKeyChapters: 같은 제목 둘 다', () => {
  const ch = [{ id: 'S1', title: 'A' }, { id: 'S2', title: 'A' }];
  assert.deepEqual(matchKeyChapters(ch, [{ title: 'A', band: 'a' }]).hits.map(h => h.id), ['S1', 'S2']);
});
test('matchKeyChapters: 못 찾음', () => {
  assert.deepEqual(matchKeyChapters([{ id: 'S1', title: 'A' }], [{ title: 'B', band: 'b' }]), { hits: [], missing: ['B'] });
});
test('keyBandCss: 이름 있는 쪽과 띠', () => {
  const css = keyBandCss([{ id: 'S6', band: '3S 그리고 119' }]);
  assert.ok(css.includes('article.chapter:has(> header#S6){page:kc-S6}'));
  assert.ok(css.includes('.pagedjs_kc-S6_page.pagedjs_right_page'));
  assert.ok(css.includes('.pagedjs_kc-S6_page.pagedjs_left_page'));
  assert.ok(css.includes('content:"3S 그리고 119"'));
  assert.ok(css.includes('width:calc(8mm + var(--pagedjs-bleed-right, 0mm))'));
  assert.ok(css.includes('writing-mode:vertical-rl') && css.includes('print-color-adjust:exact'));
  assert.equal(keyBandCss([]), '');
});
test('keyBandCss: 띠 글자 따옴표·역슬래시 이스케이프', () => {
  const css = keyBandCss([{ id: 'S1', band: 'a"b\\c\nd' }]);
  assert.ok(css.includes('content:"a\\"b\\\\c d"'));
});
test('keyBandCss: 괄호 안에 쉼표 없음', () => {
  const css = keyBandCss([{ id: 'S1', band: 'x, y' }, { id: 'S2', band: 'z' }]).replace(/content:"[^"]*"/g, '');
  let d = 0; for (const c of css) { if (c === '(') d++; else if (c === ')') d--; else if (c === ',' && d > 0) assert.fail('괄호 안 쉼표'); }
});
test('decorate·themePkg: keys를 모든 테마에 덧붙이고, 없으면 그대로', () => {
  const html = '<head><style>a{}</style></head>';
  assert.equal(decorate(html, { theme: 'medical' }), html);
  assert.ok(decorate(html, { theme: 'medical', keys: 'K{}' }).includes('a{}K{}</style>'));
  assert.ok(decorate(html, { theme: 'health', keys: 'K{}' }).indexOf('K{}') > decorate(html, { theme: 'health', keys: 'K{}' }).indexOf('html[data-theme=health]'));
  assert.equal(themePkg({ css: 'a{}' }, 'medical', undefined, 'K{}').css, 'a{}K{}');
  assert.deepEqual(themePkg({ css: 'a{}' }, 'medical'), { css: 'a{}' });
});
```

- [ ] **Step 2: 시험이 실패하는지 확인** — `cd next && npm test` → 새 시험 7개 FAIL(함수 없음).

- [ ] **Step 3: `lib/output.ts`에 `KeyChapter`·`matchKeyChapters`·`keyBandCss` 구현, `decorate`·`themePkg`에 선택 인자 추가**
  - 띠는 `.pagedjs_kc-<id>_page.pagedjs_right_page .pagedjs_sheet::after`(오른쪽: `right:0`, 폭 `calc(8mm + var(--pagedjs-bleed-right, 0mm))`, `padding-right`로 재단 여백만큼 글자를 안쪽에)와 `.pagedjs_left_page` 쪽(`left:0`, bleed-left)으로 그린다. `.pagedjs_sheet`에 `position:relative`가 없으면 같은 규칙에서 준다.
  - 띠 글자 이스케이프: `\` → `\\`, `"` → `\"`, 줄바꿈 → 공백.
  - decorate는 health 이외 테마에서도 `keys`가 있으면 `</style>` 앞에 넣는다(health·essay면 테마 CSS 다음).

- [ ] **Step 4: 조판 화면 연결 (`app/layout/LayoutScreen.tsx`)**
  - `book_layouts`를 읽을 때 `key_chapters`(없으면 `[]`)를 상태 `keys: KeyChapter[]`로 둔다. `saveSettings`의 row에 `key_chapters: keys`를 넣는다.
  - '조판 설정' 안 '디자인' 근처에 `<fieldset>` '중요 장(가장자리 색띠)': 지금 패키지의 장(부 제외, 제목 있는 장) 목록마다 체크칸 + 띠 글자 입력칸(기본 = 장 제목). `matchKeyChapters(pkg.chapters, keys).missing`이 있으면 "못 찾음: …"을 보여 준다.
  - `decorate(...)` 세 곳과 `themePkg(...)` 한 곳에 `keys: keyBandCss(matchKeyChapters(pkg.chapters, keys).hits)`를 넘긴다.
  - 미리보기 결과를 재사용하는 키(`layoutKey`)가 색띠 설정이 바뀌면 달라지게, `layoutKey`에 넘기는 객체에 `keys`를 더한다(`keys`가 빈 배열이면 키에 넣지 않아 이전 키와 같게 — accent와 같은 방식).

- [ ] **Step 5: `sql/2026-12-18-key-chapters.sql` 작성**

```sql
-- 중요 장 가장자리 색띠 설정. 운영 적용: controller가 사용자 승인 후 apply_migration(이름 key_chapters).
alter table public.book_layouts add column if not exists key_chapters jsonb not null default '[]'::jsonb;
```

- [ ] **Step 6: 확인** — `cd next && npm test` 모두 통과, `npx tsc --noEmit`, `npm run build` 통과.

- [ ] **Step 7: 커밋** — `git add -- next/lib/output.ts next/app/layout/LayoutScreen.tsx next/tests/output.test.ts sql/2026-12-18-key-chapters.sql && git commit -m "중요 장 가장자리 색띠: CSS·조판 설정·열 추가 SQL"`

### Task 2: 앞부분 전면 그림 장 (pkgbuild)

**Files:**
- Modify: `next/lib/engine/pkgbuild.js`
- Test: `next/tests/pdfchapters.test.ts`

**Interfaces:**
- Consumes: `PkgBuild.build({ template, book, lang, chapters, figures, videos, qrBase })` (기존).
- Produces: 패키지 `chapters`에 `{ id: 'F0', num: 0, title: '', label: '', kind: 'front', header: '<header class="chap-open front-open" id="F0"></header>', blocks: [{ tag: 'figure', html: '<figure class="fullpage" id="front-1"><img data-file="…" src="" alt="앞부분 그림 1"/></figure>', fig: null }, …] }`. 위치: 첫 `kind==='part'` 장 바로 앞, 없으면 맨 앞. CSS(`SPLIT_CSS`와 같은 곳에 늘 붙임): `.book .front-open{display:none}` `.book figure.fullpage{break-before:page;margin:0;height:100%;display:flex;align-items:center;justify-content:center}` `.book .fullpage img{max-width:100%;max-height:100%;object-fit:contain}` 그리고 첫 그림 `.book figure#front-1{break-before:left}`.

- [ ] **Step 1: 실패하는 시험 쓰기** (`tests/pdfchapters.test.ts`, 기존 `PkgBuild.build` 호출 모양을 따름)
  - `앞부분 그림: 첫 부 앞에 번호 순서로` — chapters = [프롤로그 장, 부 P1, 1장], figures = [`앞-2`(files ['b.png']), `앞-1`(['a.png'])] → 결과 chapters의 id 순서 `[…프롤로그, 'F0', 'P1', …]`, F0 blocks의 html 순서가 a.png, b.png, 첫 figure id `front-1`, `fig`가 모두 `null`, `figure_files`에 a.png·b.png 포함, `unplaced_figures`에 `앞-1`·`앞-2` 없음.
  - `앞부분 그림: 부 없으면 맨 앞` — 부 없는 chapters → 결과 첫 장 id `F0`.
  - `앞부분 그림: 파일 없는 것은 뺌` — `앞-1` files [] , `앞-2` files ['b.png'] → F0 blocks 1개(b.png). 모두 파일 없으면 F0 장 없음.
  - `앞부분 그림이 없으면 패키지 그대로` — `앞-N` 없음 → chapters에 F0 없음.

- [ ] **Step 2: 실패 확인** — `cd next && npm test`.
- [ ] **Step 3: `pkgbuild.js`의 `build`에서 구현** — `outCh`를 만든 뒤 `figures`에서 `^앞-(\d+)$`를 골라 숫자 순서로 정렬, 파일 있는 것만 블록으로 만들어 위 모양의 장을 끼운다. `unplaced_figures` 계산에서 `앞-N`은 뺀다. `num: 0`인 장을 엔진이 '절 0'으로 표시하지 않도록 header를 위 모양 그대로 쓴다.
- [ ] **Step 4: 통과 확인** — `npm test`, `npx tsc --noEmit`, `npm run build`.
- [ ] **Step 5: 커밋** — `git add -- next/lib/engine/pkgbuild.js next/tests/pdfchapters.test.ts && git commit -m "패키지: 앞부분 전면 그림(앞-N)을 첫 부 앞 펼침면에"`
