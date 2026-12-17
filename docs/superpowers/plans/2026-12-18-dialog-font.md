# 대화 문단 글꼴 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 대화만으로 된 문단을 블록 종류 `dialog`로 찾아 두고, 조판에서 고딕으로 낸다.

**Architecture:** 순수 판정 함수 `lib/dialog.ts` → 원고 구조 확인 화면의 '대화 문단 찾기'가 DB 블록 종류를 `dialog`로 바꿈 → `pkgbuild.js`가 `<p class="dialog">`와 CSS를 냄. 변환 확인 저장이 블록 부가 칸을 지우던 버그를 함께 고친다.

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript, Supabase JS v2, node --test(타입 스트리핑, `.ts` 확장자로 import).

**Spec:** `docs/superpowers/specs/2026-12-18-dialog-font-design.md`

## Global Constraints

- 작업 폴더 `web/next`. 시험 `npm test`, 형 검사 `npx tsc --noEmit`, `npx eslint .`, `npm run build` 모두 통과.
- `lib/*.ts`에는 React·Supabase 코드를 넣지 않는다.
- `lib/engine/layoutengine.js`는 고치지 않는다.
- 블록 종류 값 `dialog`, 화면 이름 `대화`.
- 대화 CSS: `.book p.dialog{font-family:"Noto Sans KR","Malgun Gothic","Apple SD Gothic Neo",sans-serif}` / `html[lang=en] .book p.dialog{font-family:"Noto Sans","Noto Sans KR",sans-serif}`. 크기·들여쓰기·줄 간격은 바꾸지 않음.
- 대화 블록이 없는 원고의 블록 HTML은 지금과 같아야 한다.
- 여는 따옴표 `“ " 「`, 닫는 따옴표 `” " 」`, 닫힌 뒤 허용 문자: 공백과 `.,!?…`.
- 화면 문구는 한국어.

## Review Focus

1. 따옴표 뒤에 설명이 붙은 문단(`“…”는 근력 등급…`, `“…” 딸이 물었다.`)이 대화로 잡히면 안 됨 → Task 1 시험.
2. 닫히지 않은 대화 사이에 각주 `label`·`skip` 블록이 끼어도 이어서 닫힘을 찾고, 그 블록들의 종류는 그대로 → Task 1 시험.
3. 끝내 닫히지 않으면 여는 문단만 대화(뒤 본문으로 번지지 않음) → Task 1 시험.
4. `dialog` 문단도 그림·영상 인용 배치와 `[그림 N-M]` 설명 줄 처리에서 본문과 같게 동작 → Task 1 pkgbuild 시험(인용 배치).
5. 변환 확인 저장 뒤 `meta`·`infer_rule`·`infer_confidence`·`confirmed_by`·`confirmed_at`이 남아야 함 → Task 2에서 저장 행 만드는 부분을 순수 함수로 떼어 시험.

---

### Task 1: 판정 함수와 조판 출력

**Files:**
- Create: `next/lib/dialog.ts`
- Create: `next/tests/dialog.test.ts`
- Modify: `next/lib/engine/pkgbuild.js`
- Modify: `next/tests/pdfchapters.test.ts` (pkgbuild 출력 시험 추가 — 이 파일에 이미 `PkgBuild.build` 도우미가 있음)

**Interfaces:**
- Produces: `export type DlgBlock = { seq: number; type: string; text?: string | null }`
- Produces: `export function findDialogs(blocks: DlgBlock[]): number[]` — 입력은 seq 순서. 새로 `dialog`로 바꿀 블록의 seq 목록(이미 `dialog`인 것은 넣지 않음), 오름차순.
- Produces: `export function isQuoteOnly(text: string): boolean` — 규칙 1.

- [ ] **Step 1: 실패하는 시험 쓰기** (`tests/dialog.test.ts`, 도우미 `B = (seq, type, text) => ({ seq, type, text })`)
  - `isQuoteOnly('“신경계 진찰은?”')` true, `isQuoteOnly('“네…”')` true, `isQuoteOnly('“A.” “B.”')` true, `isQuoteOnly('  "OK."  ')` true, `isQuoteOnly('「예」')` true
  - `isQuoteOnly('“좌측 팔 grade 1”는 근력 등급')` false, `isQuoteOnly('“주사도 안 했는데요.” 딸이 물었다.')` false, `isQuoteOnly('평범한 문장')` false, `isQuoteOnly('“열린 채')` false
  - 규칙 1: `findDialogs([B(1,'para','“과거력은?”'), B(2,'para','설명 문장이다.')])` → `[1]`
  - 종류 제한: `findDialogs([B(1,'h2','“제목 같은 인용”'), B(2,'dialog','“이미”'), B(3,'label','“그림 속”')])` → `[]`
  - 규칙 2(각주 건너뜀): `[B(1,'para','“교수님, 55세 남자분인데요,'), B(2,'label','*'), B(3,'para','좌측 다리는 grade 3입니다.”'), B(4,'para','본문.')]` → `[1,3]`
  - 규칙 2(두 블록 이어짐): `[B(1,'para','“시간이 곧'), B(2,'para','뇌다. 그래서 말해.'), B(3,'para','줄어든다는 뜻이야.”'), B(4,'para','만약 늦었다면.')]` → `[1,2,3]`
  - 규칙 2(닫힌 뒤 설명): `[B(1,'para','“그만하자'), B(2,'para','이제.” 그가 말했다.')]` → `[1]`
  - 규칙 2(skip 건너뜀): `[B(1,'para','“가자'), B(2,'skip','12'), B(3,'para','지금.”')]` → `[1,3]`
  - 규칙 2(안 닫힘·제목에서 멈춤): `[B(1,'para','“열린 채'), B(2,'para','본문 하나'), B(3,'h2','소제목'), B(4,'para','본문 둘')]` → `[1]`
  - 규칙 2(새 여는 따옴표에서 멈춤): `[B(1,'para','“열린 채'), B(2,'para','“새 대화”')]` → `[1,2]` (2는 규칙 1로 대화)
  - 규칙 2(4개 넘게 안 닫힘): 여는 문단 + 닫힘 없는 para 5개 + `'끝.”'` → `[1]`
  - 규칙 3: `findDialogs([B(1,'para','“출혈입니다”와 “출혈은 없습니다.”')])`는 `isQuoteOnly`로 판정되는 결과를 따른다 — 이 문장은 `”와 “` 사이에 글자 `와`가 있으므로 `[]`.
- [ ] **Step 2: `npm test` → dialog 시험 실패 확인**
- [ ] **Step 3: `lib/dialog.ts` 구현** (스펙 '판정 규칙' 1~4. 모은 문단 한도 4개)
- [ ] **Step 4: pkgbuild 시험 추가** (`tests/pdfchapters.test.ts`의 기존 `build` 도우미 사용)
  - 장 하나에 `B(1,'h1','제목')`, `B(2,'dialog','“과거력은?”')`, `B(3,'para','본문')` → 패키지 HTML에 `<p class="dialog" id="` 로 시작하는 문단이 정확히 1개, 본문 문단에는 `class` 없음.
  - `dialog` 블록이 인용한 그림이 그 문단 바로 뒤에 놓임: 기존 시험이 쓰는 그림 인용 형식(한국어 `그림 1.1`, 그림 `no: 'S1-F1.1'`… 기존 시험의 그림 도우미를 따름)으로 `dialog` 문단에 인용을 넣고, 그 `<figure>`가 그 문단 다음 항목인지 확인.
  - 패키지 CSS(또는 `css` 필드 — 기존 SPLIT_CSS·EN_CSS가 붙는 곳과 같은 자리)에 Global Constraints의 두 CSS 줄이 들어 있음.
  - 대화 블록 없는 기존 시험들은 그대로 통과.
- [ ] **Step 5: `pkgbuild.js` 고치기** — 마지막 본문 문단 `push('p', …)`에서 `b.type === 'dialog'`면 `<p class="dialog" id=…>`. CSS 두 줄은 언제나 붙는 CSS(EN_CSS가 붙는 자리)에 추가. `split` 설명 줄 판정 조건(`b.type === 'para' || …`)에도 `'dialog'`를 넣는다(대화 문단이 `[그림 …]`으로 시작할 일은 없지만 본문과 같게).
- [ ] **Step 6: `npm test`, `npx tsc --noEmit`, `npx eslint .` 통과**
- [ ] **Step 7: 커밋** `대화 문단 판정 함수와 조판 출력(p.dialog 고딕)`

### Task 2: 화면 — 대화 문단 찾기, 종류 이름, 변환 저장 버그

**Files:**
- Modify: `next/app/structure/Structure.tsx`
- Modify: `next/lib/pdfstructure.ts` (`PDF_TYPES`에 `dialog: '대화'`)
- Modify: `next/app/convert/Convert.tsx`
- Create: `next/lib/blockrows.ts`, `next/tests/blockrows.test.ts`

**Interfaces:**
- Consumes: `findDialogs(blocks: DlgBlock[]): number[]` from `@/lib/dialog`
- Produces: `export function blockRow(manuscriptId: string, b: Record<string, unknown>): Record<string, unknown>` in `lib/blockrows.ts` — 변환 확인 저장용 행. 키: `manuscript_id, seq, page, type, text, bbox(없으면 null), flags(없으면 []), edited(!!), meta(없으면 null), infer_rule(없으면 null), infer_confidence(없으면 null), confirmed_by(없으면 null), confirmed_at(없으면 null)`.

- [ ] **Step 1: 실패하는 시험** (`tests/blockrows.test.ts`)
  - `blockRow('m1', { seq: 3, page: 2, type: 'h1', text: 'T', bbox: {x:0,y:0,w:1,h:1}, flags: ['a'], edited: true, meta: { orig: 'heading' }, infer_rule: 'PDF: 큰 글씨', infer_confidence: '높음', confirmed_by: 'u1', confirmed_at: '2026-12-17T00:00:00Z', id: 9 })` 가 `id` 없이 위 13개 키를 같은 값으로 가짐.
  - 빈 블록 `{ seq: 1, page: 1, type: 'para', text: '' }` → `bbox null, flags [], edited false, meta null, infer_rule null, infer_confidence null, confirmed_by null, confirmed_at null`.
- [ ] **Step 2: `npm test` 실패 확인 → `lib/blockrows.ts` 구현 → 통과**
- [ ] **Step 3: `Convert.tsx` 저장에서 `insert(... .map(b => blockRow(ms.id, b)))` 사용.** `TN`에 `dialog: '대화'` 추가(블록 종류 선택에 '대화'가 보이게).
- [ ] **Step 4: `PDF_TYPES`에 `dialog: '대화'` 추가.** (`Structure.tsx`의 비 PDF용 `TYPES`에도 `dialog: '대화'` 추가.) `pdfstructure` 기존 시험 통과 확인.
- [ ] **Step 5: `Structure.tsx`에 '대화 문단 찾기'**
  - 버튼: 원고가 골라져 있고 블록이 있을 때, busy 아닐 때 사용 가능. 문구 `대화 문단 찾기`. '제목 단계 정하기' 버튼과 같은 줄(PDF가 아니어도 보임).
  - 동작: `findDialogs(blocks)`로 seq 목록 → 각 seq에 `update({ type: 'dialog' }).eq('manuscript_id', m.id).eq('seq', seq)` (오류면 멈추고 메시지) → `structure_log`에 `{ manuscript_id, block_seq, before_type: 'para', after_type: 'dialog', action: '대화 자동 지정', changed_by: uid }` 한꺼번에 insert → `loadBlocks` → 메시지 `대화 문단 {새로 정한 수}개를 정했습니다(모두 {전체 dialog 수}개).`, 0개면 `새로 찾은 대화 문단이 없습니다(모두 {n}개).`
  - 목록: 체크박스 `대화 문단도 보기 ({dialog 수})` (상태 `showDialog`, 기본 꺼짐). 켜면 `heads`에 `type === 'dialog'` 블록을 seq 순서로 섞어 보여 줌. 각 줄의 종류 선택으로 '본문'↔'대화'를 바꿀 수 있음(기존 `setBlock` 그대로). 본문으로 바꾼 줄이 목록에서 사라져도 됨.
  - 대화 블록은 `need()`(확인 남음)에 들어가지 않아야 함 — '원고 확인 완료로 바꾸기' 조건이 바뀌지 않게.
- [ ] **Step 6: `npm test`, `npx tsc --noEmit`, `npx eslint .`, `npm run build` 통과**
- [ ] **Step 7: 커밋** `원고 구조 확인: 대화 문단 찾기·대화 종류, 변환 확인 저장이 블록 부가 칸을 지우던 버그`

### Task 3: '건강' 테마 새 디자인 (스펙 2부)

**Files:**
- Modify: `next/lib/output.ts` (건강 테마 CSS·글꼴 link 덧붙이기), `next/tests/output.test.ts`
- Modify: `next/lib/engine/pkgbuild.js` (`.book p.dialog`가 `var(--dialog-font, …)` 사용), `next/tests/pdfchapters.test.ts` (CSS 기대값 갱신)
- Modify: `next/app/layout/LayoutScreen.tsx` (optimize에 넘기는 pkg가 건강 테마도 덧붙이게 — 지금 `essayPkg` 쓰는 자리)

**Interfaces:**
- Produces: `export const HEALTH_CSS: string`, `export const HEALTH_FONT_LINK: string` in `lib/output.ts`.
- Produces: `decorate(html, { theme, accent })` — theme `health`이면 `</style>` 앞에 `HEALTH_CSS`, 그리고 `<style>` 앞(=head 안)에 `HEALTH_FONT_LINK`를 넣음. essay는 지금과 같음. 그 밖은 입력 그대로.
- Produces: `themePkg(pkg, theme, accent)` — essay면 지금 `essayPkg`와 같은 결과, health면 `{...pkg, css: pkg.css + HEALTH_CSS, font_link: (pkg.font_link||'') + HEALTH_FONT_LINK}`, 그 밖은 같은 pkg. `essayPkg`는 `themePkg`의 별칭으로 남겨 기존 호출이 깨지지 않게(또는 호출 자리를 `themePkg`로 바꿈).

값(그대로 씀):
- `HEALTH_FONT_LINK = '<link href="https://fonts.googleapis.com/css2?family=Gowun+Batang:wght@400;700&family=Gowun+Dodum&family=Jua&display=swap" rel="stylesheet">'`
- 규칙은 모두 `html[data-theme=health]`로 시작:
  - 변수: `--body-font:"Gowun Batang","Noto Serif KR",serif;--dialog-font:"Gowun Dodum","Noto Sans KR",sans-serif`
  - `.book{--base:11pt;--lh:1.9}`
  - `.book p{margin-bottom:1.05em}` (문단 사이)
  - `.book h2{font-family:"Jua","Noto Sans KR",sans-serif;font-weight:400;border:0;border-left:0;padding-left:0;display:flex;align-items:center;gap:.4em}`
  - `.book h2::before{content:'';flex:none;width:1.15em;height:1.15em;background:var(--accent2);-webkit-mask:url("data:image/svg+xml,…") center/contain no-repeat;mask:url("data:image/svg+xml,…") center/contain no-repeat}` — SVG는 Lucide 'brain'(viewBox 0 0 24 24, fill none, stroke black, stroke-width 2, round cap/join), 아래 path 9개. 파일 위에 출처·라이선스 한 줄(Lucide, ISC).
    ```
    M12 5a3 3 0 1 0-5.997.125 4 4 0 0 0-2.526 5.77 4 4 0 0 0 .556 6.588A4 4 0 1 0 12 18Z
    M12 5a3 3 0 1 1 5.997.125 4 4 0 0 1 2.526 5.77 4 4 0 0 1-.556 6.588A4 4 0 1 1 12 18Z
    M15 13a4.5 4.5 0 0 1-3-4 4.5 4.5 0 0 1-3 4
    M17.599 6.5a3 3 0 0 0 .399-1.375
    M6.003 5.125A3 3 0 0 0 6.401 6.5
    M3.477 10.896a4 4 0 0 1 .585-.396
    M19.938 10.5a4 4 0 0 1 .585.396
    M6 18a4 4 0 0 1-1.967-.516
    M19.967 17.484A4 4 0 0 1 18 18
    ```
- pkgbuild: `.book p.dialog{font-family:var(--dialog-font,"Noto Sans KR","Malgun Gothic","Apple SD Gothic Neo",sans-serif)}`; 영어 줄은 그대로.

- [ ] **Step 1: 실패하는 시험** (`tests/output.test.ts`): health decorate가 `</style>` 앞에 HEALTH_CSS, head 안에 HEALTH_FONT_LINK를 정확히 한 번 넣음 / medical·classic은 입력 그대로 / essay 결과는 이전과 같음 / `themePkg(pkg,'health')`의 css·font_link가 덧붙여지고 원래 pkg는 바뀌지 않음 / HEALTH_CSS의 모든 규칙이 `html[data-theme=health]`로 시작 / HEALTH_CSS에 `mask:url("data:image/svg+xml,` 포함, `border-left` 막대를 0으로.
- [ ] **Step 2: 구현** (output.ts, pkgbuild.js, LayoutScreen.tsx의 optimize 자리)
- [ ] **Step 3: `npm test`, `npx tsc --noEmit`, 건드린 파일 eslint, `npm run build` 통과**
- [ ] **Step 4: 커밋** `건강 테마: 고운바탕 본문·고운돋움 대화·주아 소제목+뇌 아이콘, 11pt/1.9`
