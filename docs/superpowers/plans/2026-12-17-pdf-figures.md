# PDF 원고 속 그림 꺼내기 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 그림 원본 검수 화면에서 PDF 원고 속 이미지를 꺼내 [그림 N-M] 설명과 짝지어 그림 대장에 등록·원본으로 올리고, 장을 나눈 패키지에서 설명 줄 자리에 그림이 나오게 한다.

**Architecture:** 설명 줄 해석·짝짓기·파일 이름·파일 목록 합치기는 순수 함수(`lib/pdffigures.ts`)로 시험한다. pdf.js로 이미지를 꺼내는 브라우저 코드는 `app/figreview/pdfExtract.ts`, 화면은 `FigReview.tsx`에 구역 하나를 더한다. `pkgbuild.js`는 장을 나눈 장에만 새 그림 갈래를 둔다.

**Tech Stack:** Next.js 16, React 19, TypeScript, Supabase JS v2, pdf.js 3.11.174(`lib/cdn.ts`), `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-17-pdf-figures-design.md` (5절 설계, 8절 결정)

## Global Constraints

- `next/lib/engine/layoutengine.js` 수정 금지. 새 라이브러리 금지. `lib/*.ts`에 React·Supabase import 금지, `.ts` 확장자로 import.
- DB 구조 변경 없음. 쓰는 표: `figures`(`no`,`caption`,`source_files`,`source_type`='미확인',`rights_status`='확인 필요',`note`), `figure_images`(`variant`='원본'), 저장소 `figure-images` 경로 `{book}/{figure}/orig/{파일 이름의 영문·숫자·.-_ 외는 _}`.
- 설명 줄: `^\s*\[그림\s+(.+?)\]\s*(.*)$`. 번호 비교는 앞뒤 공백 제거, 줄표(`-`,`–`,`—`)를 `-`로, 연속 공백 하나로.
- 이미지: 긴 변 최대 2400px로 줄여 JPEG 품질 0.9. 원래 픽셀 가로·세로 150px 미만 또는 쪽 넓이 3% 미만(변환된 상자 기준)은 버림. 마스크(`paintImageMaskXObject`)는 뺌.
- 파일 이름 `PDF-{번호에서 공백 제거}-{순번}.jpg` (예 `PDF-1-1-1.jpg`, `PDF-연구이야기2-1-1.jpg`).
- 장을 나누지 않은 장(한글·Word, 지금 세 권)의 패키지 결과 불변.
- 운영 DB·저장소에 쓰는 일은 사용자 승인 후. 꺼낸 이미지·원고를 공개 저장소나 git에 넣지 않음.

## Review Focus

1. 같은 번호 그림을 다시 등록 — 사람이 적은 `source_files` 이름·권리 정보·수정본이 남아야 한다(Task 1 `mergeSourceFiles` 시험, Task 3 upsert).
2. 같은 쪽에 그림·설명이 둘 이상 — 각 이미지가 자기 아래 가장 가까운 설명에 붙는다(Task 1 시험).
3. 설명은 있는데 이미지가 없는 그림(선 도표) — 미리 보기에 '이미지 없는 설명', 패키지엔 `p.figcap-missing`(Task 1·2 시험).
4. 그림이 다음 쪽으로 넘어간 설명 — 다음 쪽 첫 설명보다 위에 이미지가 없을 때만 넘김(Task 1 시험).
5. 그림이 든 옛 책(`S○-F○`, 장 안 나눔) — 패키지 결과 그대로(Task 2 시험).

---

### Task 1: 짝짓기 순수 함수 (`lib/pdffigures.ts`)

**Files:** Create `next/lib/pdffigures.ts`, Test `next/tests/pdffigures.test.ts`

**Interfaces — Produces:**
```ts
export type Box = { x: number; y: number; w: number; h: number };          // 쪽 비율 0~1, 위에서부터 y
export type PageImage = { page: number; key: string; box: Box; pxW: number; pxH: number };   // key = 이미지 객체 이름(반복 판별)
export type CaptionBlock = { seq: number; page: number; type: string; text: string; bbox: Box | null; order: number }; // order = 쪽 안 블록 순서
export type Caption = { no: string; caption: string; page: number; seq: number };
export type Pairing = { figures: { no: string; caption: string; page: number; images: PageImage[] }[]; orphans: PageImage[]; noImage: Caption[] };
export function normNo(s: string): string;
export function parseCaption(text: string): { no: string; caption: string } | null;
export function captionsOf(blocks: CaptionBlock[]): (Caption & { box: Box | null; order: number })[];   // type 'skip'은 제외
export function keepImage(img: PageImage): boolean;                       // 150px·3% 규칙
export function pairImages(images: PageImage[], blocks: CaptionBlock[]): Pairing;
export function fileNameFor(no: string, index: number): string;           // index 1부터
export function mergeSourceFiles(existing: string[] | null, fresh: string[]): string[];   // 'PDF-'로 시작하는 기존 이름은 fresh로 바꾸고 나머지는 앞에 그대로
export function staleFiles(existing: string[] | null, fresh: string[]): string[];         // 기존 'PDF-' 중 fresh에 없는 것
```
- `pairImages`: 반복 이미지(같은 `key`가 2쪽 이상)와 `keepImage` false는 버리거나 orphans로(반복은 orphans). 짝짓기 규칙·예외는 설계서 5.2·8절 7항 그대로. 설명 줄 상자가 없으면 `order`로 위아래를 정함(이미지는 그 쪽 블록 순서와 비교 불가 → 상자 없는 설명은 '쪽의 맨 아래'로 봄). 한 그림의 이미지 순서: 위→아래, 같은 줄이면 왼→오른.

- [ ] **Step 1: 시험 작성** — `parseCaption('[그림 1-1] 어느 휴일 당직')` → `{no:'1-1', caption:'어느 휴일 당직'}`; `'[그림 연구 이야기 2-1] 1,452장'` → no `'연구 이야기 2-1'`; `normNo(' 1–1 ')==='1-1'`; 본문 문장은 null. `captionsOf`가 `skip` 블록 제외. 같은 쪽 이미지 2개(y 0.1, 0.5) + 설명 2개(y 0.4, 0.8) → 각자 아래 설명. 2단(x 0~0.45, 0.55~1) 그림·설명 → x 겹치는 설명 우선. 쪽 끝 이미지 + 다음 쪽 첫 설명(그 위 이미지 없음) → 짝; 다음 쪽 첫 설명 위에 이미지가 있으면 앞 쪽 이미지는 orphan. 같은 설명 아래 이미지 2개(나란히) → `images` 순서 왼→오른. 이미지 없는 설명 → `noImage`. 반복 key 이미지 → orphans. `keepImage` 140px·2% → false. `fileNameFor('연구 이야기 2-1', 1)==='PDF-연구이야기2-1-1.jpg'`. `mergeSourceFiles(['S1.png','PDF-1-1-1.jpg','PDF-1-1-2.jpg'], ['PDF-1-1-1.jpg'])` → `['S1.png','PDF-1-1-1.jpg']`; `staleFiles` 같은 입력 → `['PDF-1-1-2.jpg']`.
- [ ] **Step 2:** `cd next && npm test` 실패 확인 → **Step 3:** 구현 → **Step 4:** 전부 통과.
- [ ] **Step 5: Commit** `PDF 그림 꺼내기: 설명 줄 해석·짝짓기 규칙`

### Task 2: 패키지에 설명 줄 자리 그림 (`pkgbuild.js`, `LayoutScreen.tsx` 메시지)

**Files:** Modify `next/lib/engine/pkgbuild.js`, `next/app/layout/LayoutScreen.tsx`; Test `next/tests/pdfchapters.test.ts`

**Interfaces:** Consumes `parseCaption`, `normNo`은 엔진이 `.js`라 같은 규칙을 엔진 안에 둔다(엔진은 lib/*.ts를 import하지 않음 — 정규식만 같게, 시험으로 맞춤). Produces: `PkgBuild.build` 결과에 `unplaced_figures: string[]`(장을 나눈 패키지에서 자리를 못 찾은 그림 `no`).

- 장을 나눈 장(`split`): 본문 블록(`para`·`label`·`h2`·`h3`, `skip` 제외) 글자가 설명 줄이면 → 그림 대장에서 `normNo(no)`가 같은 그림을 찾아 `source_files`가 있으면 `<figure id="fig-{no를 id용으로}" class="wide">…<figcaption><b>그림 {no}</b> {caption}</figcaption></figure>`(`fig` = 그림 `no`)를 그 자리에 넣고 설명 문단은 내지 않음. 그림이 없거나 파일이 없으면 `<p class="figcap-missing" id=…>원문</p>`. 이 장에서는 인용 배치·장 끝 몰아넣기를 하지 않음. 엔진 `figures` 목록에서 어떤 장에서도 놓이지 않은 그림 `no`는 `unplaced_figures`.
- 장을 나누지 않은 장: 지금 코드 그대로(`figParts`).
- CSS(`SPLIT_CSS`에): `.book .figcap-missing{font-size:.85em;color:var(--muted);text-indent:0}`.
- `LayoutScreen` `buildPackage` 메시지: `unplaced_figures`가 있으면 ' · 자리를 못 찾은 그림 n개: 1-3, …'.
- 패키지의 `figure_files`(그림 파일 목록)에 새 갈래로 놓인 그림 파일도 들어가는지 확인(지금 계산 방식을 따름).

- [ ] **Step 1: 시험** — 장 나눈 PDF 장에 `para '[그림 1-1] 설명'` + figures `[{no:'1-1', caption:'설명', source_files:['PDF-1-1-1.jpg']}]` → 블록 html에 `<figure` 와 `그림 1-1`, `data-file="PDF-1-1-1.jpg"`, 설명 문단 없음; `[그림 1–2]`(줄표) + 그림 없음 → `figcap-missing`; 놓이지 않은 그림 `{no:'9-9'}` → `unplaced_figures` 에 `'9-9'`. 옛 장(필드 없음) + `S1-F1` 그림 + 본문 '그림 1.1' → 지금처럼 그 자리에 figure(라벨 `그림 1`), `unplaced_figures` 비어 있음.
- [ ] **Step 2:** 실패 확인 → **Step 3:** 구현 → **Step 4:** `npm test`·`npx tsc --noEmit` 통과.
- [ ] **Step 5: Commit** `패키지: 장을 나눈 PDF 책은 [그림 N-M] 설명 줄 자리에 그림`

### Task 3: 그림 원본 검수에 'PDF에서 그림 꺼내기' (`pdfExtract.ts`, `FigReview.tsx`)

**Files:** Create `next/app/figreview/pdfExtract.ts`; Modify `next/app/figreview/FigReview.tsx` (필요하면 `figreview.module.css`)

**Interfaces:** Consumes Task 1 전부, `loadPdfjs`류 함수(`lib/cdn.ts`에서 변환 화면이 쓰는 것). Produces:
```ts
export type Extracted = PageImage & { blob: Blob; w: number; h: number; thumb: string };   // w,h = 줄인 뒤 크기, thumb = 작은 dataURL
export async function extractImages(pdf: any, onProgress: (page: number, total: number) => void): Promise<Extracted[]>;
```
- `extractImages`: 쪽마다 `getOperatorList()`에서 `OPS.paintImageXObject`/`paintInlineImageXObject`와 그때까지의 변환 행렬(`save`/`restore`/`transform` 추적)로 네 모서리 → viewport 좌표 → 쪽 비율 상자. 이미지는 `page.objs.get(name)`(콜백형)으로 받아 RGBA(`kind` 1/2/3) 또는 `bitmap`을 캔버스에 그리고, 긴 변 2400 이하로 줄여 `toBlob('image/jpeg', 0.9)`. `keepImage`로 미리 거름. 쪽 하나씩, 캔버스 재사용.
- 화면(책을 고른 상태에서, 그 책의 `.pdf` 원고 중 `convert_status !== '변환 전'`이 있으면 보임):
  - 원고 선택 칸(하나면 고정) + **'꺼내 보기'**(DB에 안 씀): 원고 PDF 받기(변환 화면과 같은 방법) → `extractImages` → 그 원고 `structured_blocks`(seq, page, type, text, bbox) 읽기 → `pairImages`. 진행 'p/전체 쪽'.
  - 결과 표: 그림마다 '등록' 체크(기본 켬), 번호, 설명 글(고칠 수 있는 입력), 쪽, 썸네일들(각 이미지마다 소속 그림 바꾸기 선택 칸: 그림 번호들 + '빼기'), 크기, 이미 대장에 있으면 '덮어씀'. '설명 없는 이미지' 목록(기본 '빼기', 그림 번호로 붙이기 선택). '이미지 없는 설명' 목록(보기만). 예상 용량 합계(MB).
  - **'그림 대장에 등록하고 올리기'**: 등록 체크된 그림마다 — `figures` upsert(`onConflict: 'book_id,no'`; 새 행이면 `source_type`·`rights_status`·`note` 넣고, 있으면 `caption`과 `mergeSourceFiles` 결과만 갱신), 파일 upload(upsert) + `figure_images` upsert(`onConflict: 'figure_id,filename,variant'`, `variant` '원본', `natural_w/h` = 줄인 크기), `staleFiles`는 `figure_images` 행·저장소 파일 삭제. 진행 'n/전체', 끝 요약(등록 n·갱신 n·파일 n·지운 옛 파일 n·실패 목록). 끝나면 화면 목록 다시 불러오기.
- [ ] **Step 1:** 구현.
- [ ] **Step 2:** `npm test`, `npx tsc --noEmit`, `npm run build` 성공, `npx eslint app/figreview` 새 오류 없음.
- [ ] **Step 3:** 운영에 쓰지 말 것('등록하고 올리기' 누르지 않음). 
- [ ] **Step 4: Commit** `그림 원본 검수: PDF에서 그림 꺼내기(꺼내 보기 → 등록하고 올리기)`

### Task 4: 미리보기 사이트 확인 (컨트롤러)

- [ ] push 승인 → 미리보기. 세 권 쪽수 불변(사람해부학 41, Torch 70).
- [ ] 『뇌졸중』 '꺼내 보기'(쓰기 없음): 그림 23개 중 짝 수, 설명 없는 이미지·이미지 없는 설명 확인, 예상 용량.
- [ ] 사용자 승인 후 '등록하고 올리기' → 패키지 다시 만들기(승인) → 미리보기에서 그림 자리·캡션·같은 쪽 배치 확인.
- [ ] 설계서에 '9. 검증 기록' 추가.
