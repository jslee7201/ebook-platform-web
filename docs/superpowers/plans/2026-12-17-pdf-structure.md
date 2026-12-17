# PDF 원고 제목 단계 지정·장 나누기 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** PDF 원고의 제목을 부·장·소제목·장면 구분·뺌으로 자동 지정·사람 확인하고, 패키지에서 장을 나눠 부 쪽·장 머리말·장면 구분·차례가 나오게 한다.

**Architecture:** 분류 규칙(`lib/pdfstructure.ts`)과 장 나누기(`lib/pdfchapters.ts`)는 React·Supabase 없는 순수 함수로 두고 단위 시험한다. `pkgbuild.js`는 새 장 필드(`kind`·`chapLabel`)와 블록 종류(`break`·`skip`·`label`)를 알아보되, 필드가 없으면 지금과 똑같이 동작한다. 화면은 원고 구조 확인(`Structure.tsx`)과 패키지 만들기(`LayoutScreen.tsx`)에 연결한다.

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript, Supabase JS v2, `node --test`(Node 24 type stripping).

**Spec:** `docs/superpowers/specs/2026-12-17-pdf-structure-design.md` (5절 설계, 10절 결정)

## Global Constraints

- `next/lib/engine/layoutengine.js` 수정 금지.
- 새 라이브러리 금지. `lib/*.ts`에는 React·Supabase import 금지, `.ts` 확장자로 import.
- DB 구조 변경 없음. 쓰는 칸: `structured_blocks.type`·`text`·`infer_rule`·`infer_confidence`·`meta`·`confirmed_at`.
- PDF 원고 = 파일 이름이 `.pdf`로 끝남(대소문자 무시).
- 블록 종류(PDF): `part` 부 · `h1` 장 · `h2` 소제목 · `h3` 작은 제목 · `break` 장면 구분 · `skip` 뺌 · `para` 본문.
- 확신도 값: '높음' · '중간'. '중간'이 확인(`confirmed_at`) 전이면 '원고 확인 완료로 바꾸기'가 막힌다(지금 규칙 그대로).
- 한글·Word 원고와 지금 세 권(사람해부학 41쪽, Passing the Torch 70쪽)의 패키지·미리보기 결과 불변.
- 운영 DB에 쓰는 확인은 사용자에게 먼저 묻는다.

## Review Focus

1. 변환 확인에서 다시 저장하면 블록이 지워졌다가 새로 들어가 단계 지정이 사라진다 — 원고 구조 확인 화면이 '단계 정하기 전' 상태임을 알 수 있어야 한다(Task 4: 요약에 `heading`이 남아 있으면 "제목 단계를 아직 정하지 않았습니다" 안내).
2. '제목 단계 정하기'를 두 번 누르거나 사람이 고친 뒤 누름 — 사람이 고친(`confirmed_at` 있음) 블록은 그대로, 결과 동일(Task 1 시험).
3. 부 제목 둘째 줄이 다음 쪽에 있거나 '1장.'인 경우 — 합치지 않는다(Task 1 시험).
4. `part`·`h1`이 하나도 없는 PDF, 또는 한글·Word 원고만 고름 — 지금처럼 원고 하나 = 장 하나(Task 2 시험).
5. 첫 장 앞에 본문 블록이 있음(뺌 아님) — 첫 장에 붙고 사라지지 않는다(Task 2 시험).

---

### Task 1: 제목 단계 자동 지정 규칙 (`lib/pdfstructure.ts`)

**Files:**
- Create: `next/lib/pdfstructure.ts`
- Test: `next/tests/pdfstructure.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type PdfBlock = { seq: number; page: number | null; type: string; text: string | null;
    infer_rule: string | null; infer_confidence: string | null; confirmed_at: string | null; meta: Record<string, unknown> | null };
  export type BlockPatch = { seq: number; type: string; text?: string; infer_rule: string; infer_confidence: '높음' | '중간'; meta: Record<string, unknown> };
  export function isPdfName(filename: string): boolean;
  export function classifyPdf(blocks: PdfBlock[]): BlockPatch[];   // 바뀌는 블록만
  export const PDF_TYPES: Record<string, string>;   // { part:'부', h1:'장', h2:'소제목', h3:'작은 제목', break:'장면 구분', skip:'뺌', para:'본문' }
  ```
- 원래 종류는 `meta.orig`에 남긴다(처음 분류할 때 `meta.orig = 원래 type`). 다시 분류할 때 후보 = `confirmed_at`이 없고 (`type === 'heading'` 또는 `meta.orig`가 있는) 블록, 원래 종류는 `meta.orig ?? type`. `infer_rule`은 'PDF: '로 시작.

- [ ] **Step 1: 실패하는 시험 작성** — `tests/pdfstructure.test.ts`, 블록은 `b(seq, page, type, text)` 도우미로 만든다:
  - `'1부'` + 같은 쪽 다음 `heading` '뇌졸중은 왜 생기고, 어떻게 나타나는가' → 첫째 `{type:'part', text:'1부 뇌졸중은 왜 생기고, 어떻게 나타나는가', infer_confidence:'높음'}`, 둘째 `{type:'skip', infer_rule:'PDF: 부 제목 둘째 줄', infer_confidence:'높음'}`.
  - `'2 부'` → `part`. 다음 블록이 다른 쪽이거나 '1장. …'이면 합치지 않음.
  - `'1장. 두 가지 뇌졸중, 막힌 것과 터진 것'`, `'12장. 두 번째 골든타임'` → `h1` '높음'.
  - `'· · ·'`, `'* * *'`, `'***'`, `'—'` → `break` '높음'. `'얼마나 좋아지는가'` → `h2` '중간'.
  - 1쪽 `'뇌졸중의 밤과 아침'`(heading), 1쪽 `'목차'`(heading), 1~2쪽 `para` 목차 줄들, 3쪽 `'추천의 글'` → 책 제목 `skip` '중간', '목차' `skip` '중간', 1~2쪽 나머지 블록 `skip` `infer_rule:'PDF: 목차 쪽'` '높음', '추천의 글' `h1` '중간'.
  - `'프롤로그'`, `'에필로그'`, `'참고문헌'`, `'연구 이야기 2. 세 글자'` → `h1` '중간'.
  - 본문 `para`(목차 쪽 아님)는 결과에 없음.
  - 멱등: `classifyPdf`를 적용한 블록 목록에 다시 돌리면 `[]`(바뀔 것 없음).
  - 사람이 고친 블록(`confirmed_at` 있음, type `h1`)은 결과에 없음.
  - `isPdfName('a.PDF') === true`, `isPdfName('a.docx') === false`.
- [ ] **Step 2:** `cd next && npm test` → 새 시험 실패 확인.
- [ ] **Step 3:** `classifyPdf` 구현. 규칙 순서는 설계서 5.2·10절 6항 그대로(부 → 장 → 장면 구분 → 목차·책 제목 → 번호 없는 장 → 나머지 `h2`). 목차 쪽 범위 = '목차'/'차례' 블록의 쪽부터, 그 뒤 처음 나오는 '뺌'이 아닌 제목(분류 결과 기준)의 쪽 바로 앞 쪽까지. 책 제목 = 원고 첫 블록이 1쪽 `heading`이고 '목차'가 아니면.
- [ ] **Step 4:** `npm test` 전부 통과.
- [ ] **Step 5: Commit** `git add next/lib/pdfstructure.ts next/tests/pdfstructure.test.ts && git commit -m "PDF 제목 단계 자동 지정 규칙"`

### Task 2: 장 나누기와 패키지 (`lib/pdfchapters.ts`, `pkgbuild.js`)

**Files:**
- Create: `next/lib/pdfchapters.ts`
- Modify: `next/lib/engine/pkgbuild.js`
- Test: `next/tests/pdfchapters.test.ts`

**Interfaces:**
- Consumes: `isPdfName` (Task 1).
- Produces:
  ```ts
  export type SrcMs = { filename: string; blocks: { seq: number; type: string; text: string | null; meta?: unknown }[] };
  export type Chapter = { id: string; no: number; author: string; label: string; blocks: SrcMs['blocks'];
    kind?: 'part'; chapLabel?: string | null; title?: string };
  export function needsSplit(ms: SrcMs[]): boolean;   // .pdf 원고 중 part 또는 h1 블록이 있으면 true
  export function toChapters(ms: SrcMs[]): Chapter[];
  ```
  - `needsSplit`이 false면 `toChapters`는 지금 `buildPackage`와 같은 결과(원고마다 `{ id:'S'+no, no, author, label: filename, blocks }`, `no` = 파일 이름 첫 숫자 또는 순번, `author` = 파일 이름 괄호 안).
  - true면: 고른 원고 순서대로 블록을 이어, PDF 원고는 `part`·`h1` 자리마다 새 장. `skip`·`label` 블록 제외, 남은 `heading`은 `h2`로. 장 번호는 부를 빼고 1부터(번호 없는 장 포함). 장: `{ id:'S'+n, no:n, title, chapLabel, blocks }` — `h1` 텍스트가 `^(\d+)\s*장\s*[.:]?\s*(.*)$`이면 `chapLabel = '$1장'`, `title = '$2'`, 아니면 `chapLabel = null`, `title = 텍스트`. 장 `blocks`에는 그 `h1` 블록도 맨 앞에 둔다(pkgbuild가 첫 `h1`을 머리말로 씀). 부: `{ id:'P'+k, no:0, kind:'part', chapLabel: '$1부'(텍스트 앞 숫자), title: 텍스트에서 '○부 ' 뗀 나머지, blocks: [] }`. 첫 `part`/`h1` 앞 블록은 첫 장에 붙인다. 한글·Word 원고는 그 안에서 나누지 않고 원고 하나 = 장 하나로 번호를 이어 받는다.
- pkgbuild.js 변경(필드 없으면 지금과 동일):
  - `c.kind === 'part'` → header `<header class="chap-open part-open" id="${id}"><div class="chap-no">${chapLabel}</div><h1>${title}</h1></header>`, blocks 없음.
  - `c.title`이 있으면 제목은 그것, `c.chapLabel === null`이면 `.chap-no` 줄 없음, 문자열이면 그 글자를 `.chap-no`에.
  - 블록 `break` → `<p class="scene-break" id="…">· · ·</p>`(tag `p`). `skip`·`label` 블록은 건너뜀 — 단, `label` 건너뛰기는 `c.kind`/`c.chapLabel`/`c.title` 중 하나라도 있는(=나눈) 장에서만.
  - CSS 추가(패키지 css 뒤): `.book .scene-break{text-align:center;text-indent:0;margin:1.2em 0;letter-spacing:.4em;color:var(--muted)}` 와 부 쪽 `.book .part-open{…}`(가운데 정렬, 위쪽 여백 크게; 세부는 만드는 사람).
  - `version`을 '1.3'으로.

- [ ] **Step 1: 실패하는 시험** — `tests/pdfchapters.test.ts`:
  - docx 두 원고(`Section1 (A).docx`, `Section2 (B).docx`) → `needsSplit` false, `toChapters` 결과 `[{id:'S1',no:1,author:'A',…},{id:'S2',no:2,author:'B',…}]`.
  - PDF 한 원고: `[para 앞글, part '1부 원인', h1 '1장. 두 가지', h2 '소제목', break, para, skip, label, heading '남은 제목', h1 '프롤로그', para]` → 첫 `part` 앞 블록(앞글)은 첫 장 `S1`에 붙으므로 결과는 정확히 `[{id:'P1',kind:'part',chapLabel:'1부',title:'원인'},{id:'S1',no:1,chapLabel:'1장',title:'두 가지',blocks 종류:['para'(앞글),'h1','h2','break','para','h2'(남은 제목)]},{id:'S2',no:2,chapLabel:null,title:'프롤로그',blocks 종류:['h1','para']}]`.
  - part·h1 없는 PDF → `needsSplit` false.
  - `PkgBuild.build`(템플릿은 `{imprint:'', layout:{}, sizes:{}, page_css:'', css:'', font_link:''}`, `book:{title:'T'}`, `lang:'ko'`, `figures:[]`, `videos:[]`, `qrBase:''`)에 위 장을 넘기면: `P1` header에 `part-open`·`1부`·`<h1>원인</h1>`; `S2` header에 `chap-no` 없음; `break`가 `class="scene-break"`; `label` 텍스트가 어떤 블록 html에도 없음.
  - 같은 build에 필드 없는 장(`{id:'S1',no:1,author:'',label:'x',blocks:[{seq:1,type:'h1',text:'제목'},{seq:2,type:'label',text:'L'}]}`) → header에 `절 1`, `L`이 문단으로 남음(지금 동작).
- [ ] **Step 2:** `npm test` 실패 확인. (`.js` 엔진을 `.ts` 시험에서 import할 수 있는지 먼저 확인; 안 되면 그 사실과 우회 방법을 보고.)
- [ ] **Step 3:** 구현.
- [ ] **Step 4:** `npm test` 전부 통과.
- [ ] **Step 5: Commit** `git commit -m "PDF 원고 장 나누기, 패키지에 부 쪽·장면 구분"`

### Task 3: 차례에 부 (`lib/frontmatter.ts`)

**Files:**
- Modify: `next/lib/frontmatter.ts`, 차례 CSS가 있는 곳(`lib/output.ts`의 `.toc` 규칙)
- Test: `next/tests/frontmatter.test.ts`

**Interfaces:**
- Produces: `Heading = { level: 1 | 2; text: string; page: number; id: string | null; part?: true }`. `collectHeadings`는 `.chap-open.part-open h1`이면 `part: true`, 그 제목 앞에 `.chap-no` 글자를 붙여 `'1부 원인'`으로. `tocHtml`은 `part`면 `<li class="toc-1 toc-part">`.

- [ ] **Step 1: 시험** — `tocHtml([{level:1,text:'1부 원인',page:3,id:'P1',part:true},{level:1,text:'두 가지',page:5,id:'S1'}],'ko')`에 `class="toc-1 toc-part"`와 `class="toc-1"`이 각각 있음. 기존 frontmatter 시험 그대로 통과.
- [ ] **Step 2:** 실패 확인 → **Step 3:** 구현(`.toc-part` 굵게, 위 여백) → **Step 4:** `npm test` 통과.
- [ ] **Step 5: Commit** `git commit -m "차례에 부 제목"`

### Task 4: 화면 연결 (`Structure.tsx`, `LayoutScreen.tsx`)

**Files:**
- Modify: `next/app/structure/Structure.tsx`, `next/app/layout/LayoutScreen.tsx`

**Interfaces:**
- Consumes: `isPdfName`, `classifyPdf`, `PDF_TYPES` (Task 1); `needsSplit`, `toChapters` (Task 2).

- 원고 구조 확인:
  - 목록 = 지금 것 + `.pdf`이면서 `convert_status !== '변환 전'`. 제목 'HWPX·DOCX'를 'HWPX·DOCX·PDF'로.
  - PDF 원고면 '변환' 단추 대신 **'제목 단계 정하기'**: `classifyPdf(blocks)` 결과를 블록별 update(`type`·`text`(있을 때)·`infer_rule`·`infer_confidence`·`meta`)로 저장(이 저장은 `confirmed_at`을 건드리지 않음), `structure_log`에 `action:'PDF 단계 자동 지정'` 한 줄, 다시 불러오기. 메시지 '부 n · 장 n · 소제목 n · 장면 구분 n · 뺌 n으로 정했습니다'.
  - PDF 원고의 종류 선택 칸은 `PDF_TYPES`, 제목 목록(`heads`)은 `part`·`h1`~`h3`·`break`·`skip`(목차 쪽 '높음' 블록은 목록에서 숨김)·`heading`.
  - 요약 줄 '부 n · 장 n · 소제목 n · 장면 구분 n · 뺌 n · 확인 남음 n'. `heading` 블록이 남아 있으면 "제목 단계를 아직 정하지 않았습니다. '제목 단계 정하기'를 누르세요." 안내, 그동안 '원고 확인 완료로 바꾸기' 막음.
  - 들여쓰기 CSS: `part` 0, `h1` 1단, `h2` 2단, `h3` 3단.
- 패키지 만들기(`buildPackage`): 장 목록을 `toChapters(pick.map(m => ({ filename: m.filename, blocks: bl })))`로 만든다(지금 루프를 대체). 메시지에 부 개수 추가('장 n개(부 k개)').

- [ ] **Step 1:** 구현.
- [ ] **Step 2:** `cd next && npm test` 통과, `npm run build` 성공, `npx eslint app/structure app/layout` 새 오류 없음(기존 `Date.now()` purity 오류는 그대로).
- [ ] **Step 3:** 로컬 개발 서버로 확인할 수 있으면 원고 구조 확인 화면이 열리고 PDF 원고가 목록에 보이는지(운영 DB에는 쓰지 않는다 — '제목 단계 정하기'는 누르지 말 것).
- [ ] **Step 4: Commit** `git commit -m "원고 구조 확인에 PDF 원고, 패키지에 장 나누기 연결"`

### Task 5: 미리보기 사이트 확인과 기록 (컨트롤러)

- [ ] push 승인 → Vercel 미리보기.
- [ ] 지금 세 권 미리보기 쪽수 불변(사람해부학 41, Passing the Torch 70; 패키지는 다시 만들지 않음).
- [ ] 사용자 승인 후: 『뇌졸중』 원고 '제목 단계 정하기' → 확인 남음 처리(연구 이야기 제목은 '장'으로) → 패키지 다시 만들기 → 미리보기: 부 쪽, 장마다 새 쪽·'○장' 머리말, 장면 구분, 그림 속 글자 없음, 인쇄용 출력의 차례에 부·장·소제목.
- [ ] 설계서에 '11. 검증 기록' 추가, 커밋.
