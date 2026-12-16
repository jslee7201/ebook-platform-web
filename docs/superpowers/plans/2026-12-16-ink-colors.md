# 본문 도수(1도·2도·4도) 디자인 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 책의 도수(1도·2도·4도, 2도는 별색 하나)를 정하면 조판 미리보기와 인쇄용 POD 본문이 그 도수 안의 색으로만 나오고, 그림은 1·2도에서 흑백이 되며 색 구분 의심 그림과 도수 밖 색을 알려 준다.

**Architecture:** 색 규칙은 `lib/ink.ts`의 순수 함수(색 읽기·도수 팔레트로 바꾸기·그림 색 위험 판정·예전 POD 값 읽기). 렌더가 끝난 iframe 문서에 규칙을 적용하는 DOM 함수는 `lib/inkdom.ts`. 책 정보(`Books.tsx`)는 도수·별색을 저장하고, 조판 화면(`LayoutScreen.tsx`)은 모든 본문 렌더 뒤와 인쇄용 출력 뒤에 `applyInk`를 부른다. 조판 엔진은 건드리지 않는다.

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript, Supabase JS v2, Paged.js 0.4.3(엔진 경유), Node 24 `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-16-ink-colors-design.md`

## Global Constraints

- `next/lib/engine/layoutengine.js`는 고치지 않는다.
- 4도, 그리고 도수를 고른 적 없는 책(`pod.inks` 없음)은 기존 출력과 바이트 단위로 같아야 한다(`applyInk`를 아예 부르지 않음). 세 권의 미리보기 쪽수 유지: 영어 저술서 70쪽, 사람해부학 41쪽.
- 색만 바꾼다: 쪽 나누기 뒤에 적용, 다시 쪽을 나누지 않는다.
- 저장 값: `pod.inks: 1 | 2 | 4`, 2도면 `pod.spot: { hex: string, name: string }`. `pod.color`는 저장할 때 지운다. `pod.inks`가 없으면 "도수 미지정 — 지금은 원래 색"(= 적용 안 함). DB 마이그레이션 없음.
- 1도: 모든 색 → 같은 밝기의 순회색(R=G=B); 거의 검정(밝기 L ≤ 0.2, 채도 무관)은 `#000`.
- 2도: 채도 S ≥ 0.15인 색 → 별색 농도(100/80/60/40/20/10% 중 원래 밝기에 가장 가까운 것, 별색과 흰색 섞기); 채도 있는 진한 색(L ≤ 0.35)은 별색 100%; 채도 없는 색은 1도 규칙.
- 투명(alpha 0)은 그대로, 반투명은 흰 바탕과 합친 색으로 계산해 불투명으로 바꾼다.
- 적용 대상: 미리보기(모든 본문 렌더)와 인쇄용 POD 본문 출력. PDF e-book과 표지 펼침면에는 적용하지 않는다.
- 바꾸는 속성: color, background-color, border-top/right/bottom/left-color, outline-color, text-decoration-color, column-rule-color, SVG fill/stroke; `::before`/`::after`/`::marker`의 같은 속성은 생성한 스타일시트로. 1·2도에서 box-shadow·text-shadow는 none. 그라데이션·url() 배경 그림은 바꾸지 않고 검사 목록에 남긴다.
- 1·2도에서 본문 그림 `figure img`에 `filter: grayscale(1)`(원본 파일은 그대로).
- 색 함수는 React·Supabase 없이 `lib/` 순수 TS, 시험은 `npm test`(= `node --test "tests/*.test.ts"`), `.ts` 확장자 import.
- 운영 DB 쓰기 없음. 원고·PDF를 공개 저장소에 넣지 않음.
- 커밋 메시지는 한국어, 끝에 `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

- 별색이 아주 밝은 색(예: 노랑 `#ffe600`)이면 100% 농도가 흰 바탕에서 안 보일 수 있음 → 그래도 규칙대로 별색 농도로 바꾸고, 책 정보에서 "밝은 별색 — 글자에 쓰면 읽기 어려움" 안내(작업 3).
- 별색 hex가 잘못된 값(빈 값, `red;}`)이면 → 2도로 저장 불가, 조판 화면에서는 2도를 1도처럼 처리하고 안내(작업 1 시험 `inkOf`).
- `rgb()`가 아닌 형태(`rgba(0, 0, 0, 0)`, `transparent`, `currentcolor`, 공백 구분 `rgb(0 0 0 / 50%)`)가 계산 색에 섞임 → 바꾸지 않거나 정상 해석(작업 1 시험).
- 그림을 캔버스로 읽지 못함(서명 주소의 CORS) → 목록에 "확인 못 함"으로, 출력은 계속(작업 4).
- 도수를 바꾼 뒤 미리보기를 다시 만들지 않고 출력 → 현재 키와 맞지 않으면 출력 막기(작업 4, 기존 stale 규칙에 도수 포함).

---

### Task 1: 색 규칙 (`lib/ink.ts`)

**Files:**
- Create: `next/lib/ink.ts`
- Test: `next/tests/ink.test.ts`
- Modify: `next/lib/profiles.ts` (POD_DEFAULTS에서 `color` 제거)

**Interfaces:**
- Produces:
  - `type Inks = 1 | 2 | 4`
  - `type Ink = { inks: Inks; spot?: { hex: string; name: string } }`
  - `inkOf(pod: Record<string, unknown> | null | undefined): Ink | null` — `inks`가 1·2·4가 아니면 null(미지정). 2도인데 spot.hex가 `#rrggbb`/`#rgb`가 아니면 `{ inks: 1 }`로 낮추고 `downgraded: true` 붙임(반환형에 `downgraded?: boolean` 포함).
  - `parseColor(css: string): { r: number; g: number; b: number; a: number } | null` — `rgb(…)`, `rgba(…)`, 공백·슬래시 구문, `#rgb/#rrggbb`, `transparent`. 그 밖(`currentcolor`, 이름 색)은 null.
  - `mapColor(css: string, ink: Ink): string | null` — 바꿀 필요 없으면 null(투명, 4도, 해석 불가). 결과는 `rgb(r, g, b)`.
  - `isInkColor(css: string, ink: Ink): boolean` — 이미 도수 안의 색인지(1도: R=G=B 허용오차 1; 2도: 그것 또는 별색 농도와 거리 ≤ 3).
  - `figureRisk(px: Uint8ClampedArray): { satRatio: number; hues: number; suspect: boolean }` — RGBA 픽셀; S ≥ 0.35·L 0.15~0.9인 픽셀 비율, 그 픽셀을 색상 6갈래(30°씩 묶어 빨강·주황노랑·초록·청록·파랑·자주)로 나눠 전체의 2% 이상인 갈래 수. `suspect = satRatio ≥ 0.05 && hues ≥ 2`.
  - `spotTint(hex: string, pct: number): string`

- [ ] **Step 1: 시험 작성** (`tests/ink.test.ts`)

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inkOf, parseColor, mapColor, isInkColor, figureRisk, spotTint } from '../lib/ink.ts';

const ONE = { inks: 1 } as const, TWO = { inks: 2, spot: { hex: '#0f5c6e', name: 'PANTONE 3155 C' } } as const, FOUR = { inks: 4 } as const;

test('inkOf: 미지정·예전 color 값은 null', () => {
  assert.equal(inkOf(null), null);
  assert.equal(inkOf({ color: 'mono' }), null);
  assert.equal(inkOf({ color: 'color', paper_mm: 0.1 }), null);
  assert.deepEqual(inkOf({ inks: 1 }), { inks: 1 });
  assert.deepEqual(inkOf({ inks: 2, spot: { hex: '#0f5c6e', name: 'X' } }), { inks: 2, spot: { hex: '#0f5c6e', name: 'X' } });
});
test('inkOf: 2도 별색이 잘못되면 1도로 낮춤', () => {
  assert.deepEqual(inkOf({ inks: 2, spot: { hex: 'red;}', name: '' } }), { inks: 1, downgraded: true });
  assert.deepEqual(inkOf({ inks: 2 }), { inks: 1, downgraded: true });
});
test('parseColor: 여러 형태', () => {
  assert.deepEqual(parseColor('rgb(28, 34, 48)'), { r: 28, g: 34, b: 48, a: 1 });
  assert.deepEqual(parseColor('rgba(0, 0, 0, 0)'), { r: 0, g: 0, b: 0, a: 0 });
  assert.deepEqual(parseColor('rgb(0 0 0 / 50%)'), { r: 0, g: 0, b: 0, a: 0.5 });
  assert.deepEqual(parseColor('#fff'), { r: 255, g: 255, b: 255, a: 1 });
  assert.equal(parseColor('currentcolor'), null);
});
test('mapColor 4도·투명은 그대로(null)', () => {
  assert.equal(mapColor('rgb(15, 92, 110)', FOUR), null);
  assert.equal(mapColor('rgba(0, 0, 0, 0)', ONE), null);
});
test('mapColor 1도: 거의 검정은 #000, 나머지는 같은 밝기 회색', () => {
  assert.equal(mapColor('rgb(28, 34, 48)', ONE), 'rgb(0, 0, 0)');
  const g = parseColor(mapColor('rgb(232, 241, 243)', ONE)!)!;
  assert.ok(g.r === g.g && g.g === g.b && g.r > 220);
});
test('mapColor 1도: 반투명은 흰 바탕과 합침', () => {
  assert.equal(mapColor('rgba(0, 0, 0, 0.5)', ONE), 'rgb(128, 128, 128)');
});
test('mapColor 2도: 채도 있는 진한 색은 별색 100%', () => {
  assert.equal(mapColor('rgb(15, 92, 110)', TWO), 'rgb(15, 92, 110)');
  assert.equal(mapColor('rgb(20, 30, 80)', TWO), 'rgb(15, 92, 110)'); // 채도 있고 L≤0.35
  assert.ok(isInkColor(mapColor('rgb(181, 83, 42)', TWO)!, TWO));     // 주황(L≈0.44) → 별색의 어떤 농도
});
test('mapColor 2도: 연한 상자 바탕은 별색 옅은 농도, 회색은 회색', () => {
  const t = mapColor('rgb(232, 241, 243)', TWO)!;
  assert.ok(isInkColor(t, TWO));
  const g = parseColor(mapColor('rgb(217, 221, 229)', TWO)!)!;
  assert.ok(Math.abs(g.r - g.b) <= 1);
});
test('isInkColor', () => {
  assert.equal(isInkColor('rgb(10, 10, 10)', ONE), true);
  assert.equal(isInkColor('rgb(10, 10, 20)', ONE), false);
  assert.equal(isInkColor(spotTint('#0f5c6e', 20), TWO), true);
});
test('spotTint: 100%는 별색, 0%에 가까울수록 흰색', () => {
  assert.equal(spotTint('#0f5c6e', 100), 'rgb(15, 92, 110)');
  assert.equal(spotTint('#000000', 50), 'rgb(128, 128, 128)');
});
test('figureRisk: 회색 그림은 안전, 빨강·파랑 섞인 그림은 의심', () => {
  const px = (cols: number[][], n = 100) => Uint8ClampedArray.from(cols.flatMap(c => Array.from({ length: n }, () => [...c, 255])).flat());
  assert.equal(figureRisk(px([[120, 120, 120]])).suspect, false);
  assert.equal(figureRisk(px([[200, 30, 30], [30, 30, 200], [240, 240, 240]])).suspect, true);
  assert.equal(figureRisk(px([[200, 30, 30], [240, 240, 240]])).suspect, false);
});
```

- [ ] **Step 2: 실패 확인** — Run: `cd next && npm test` / Expected: `ink.test.ts`가 "Cannot find module" 류로 FAIL
- [ ] **Step 3: `lib/ink.ts` 구현** — 밝기는 HSL의 L, 채도는 HSL의 S(0~1). 농도 고르기는 후보 6개의 상대 밝기와 원래 색 밝기 차가 가장 작은 것. `POD_DEFAULTS`에서 `color`를 빼고, 그것을 쓰던 곳의 컴파일 오류는 작업 3·4에서 고치기 전까지 깨지지 않게 이 작업에서 `pod.color` 참조를 `inkOf`로 바꾸는 최소 수정만(LayoutScreen의 `MONO` 조건 2곳: `inkOf(curBook.pod)?.inks` 가 1·2일 때)으로 처리.
- [ ] **Step 4: 통과 확인** — Run: `cd next && npm test && npm run build` / Expected: 모든 시험 PASS, 빌드 성공
- [ ] **Step 5: 커밋** — `git add next/lib/ink.ts next/tests/ink.test.ts next/lib/profiles.ts next/app/layout/LayoutScreen.tsx` / message "도수 색 규칙: 1도 순회색·2도 별색 농도·그림 색 위험 판정"

### Task 2: 문서에 도수 적용 (`lib/inkdom.ts`)

**Files:**
- Create: `next/lib/inkdom.ts`

**Interfaces:**
- Consumes: Task 1의 `Ink`, `mapColor`, `isInkColor`, `figureRisk`.
- Produces:
  - `applyInk(doc: Document, ink: Ink): InkResult` where `type InkResult = { changed: number; residual: { what: string; value: string }[] }`. 4도면 아무것도 하지 않고 `{changed:0,residual:[]}`. 같은 문서에 두 번 불러도 결과가 같아야 함(이미 바꾼 색은 `isInkColor`라 다시 안 바꿈). 가상 요소용 규칙은 `<style id="__inkpost">`에 넣고(있으면 내용 교체), 각 요소에 `data-ink-i` 번호를 붙여 선택자로 씀. 1·2도면 `__inkpost`에 `figure img{filter:grayscale(1)!important}` 와 그림자 제거 규칙도 넣음. `residual`: 바꾼 뒤에도 도수 밖인 계산 색 + `background-image`에 `gradient(` 또는 `url(`이 있는 요소(쪽 여백 칸 포함)를 `what`=`"요소설명 속성"` 형태로, 같은 값은 한 번만, 최대 50개.
  - `figureRisks(doc: Document): Promise<{ no: string; caption: string; status: 'suspect' | 'ok' | 'unreadable' }[]>` — `figure` 안 `img`를 크기 줄인 캔버스(긴 변 200px)로 그려 `getImageData` → `figureRisk`. 그림 번호는 엔진이 붙이는 `figure`의 데이터 속성이나 캡션 앞 번호에서(구현자가 엔진 출력 HTML을 보고 고름). 읽기 실패(오염된 캔버스·로드 실패)는 `unreadable`. 그림 로드 대기 포함.

DOM 함수라 `node --test` 시험은 없다(이 저장소엔 DOM 시험 도구가 없음, 새 의존성 추가 금지). 확인은 Step 2의 시험 페이지와 작업 5 브라우저 확인.

- [ ] **Step 1: `lib/inkdom.ts` 구현** — `doc.querySelectorAll('*')`를 돌며 `getComputedStyle(el)`과 `getComputedStyle(el,'::before'|'::after'|'::marker')`(내용이 있는 것만)에서 Global Constraints의 속성을 읽어 `mapColor`; 요소 자체는 `el.style.setProperty(prop, v, 'important')`.
- [ ] **Step 2: 시험 페이지로 확인** — `web/.superpowers/sdd/<plan>/ink-spike.html`(git 제외 폴더)에 테마 색·가상 요소·반투명·그라데이션 상자를 넣은 간단한 문서를 만들어, `node`가 아닌 브라우저(로컬 미리보기 서버 `content-analysis-ui`, localhost:8765)에서 `applyInk` 결과를 열어 본다. 이 페이지를 만들려면 `inkdom.ts`·`ink.ts`를 브라우저에서 쓸 수 있게 해야 하므로, 시험 페이지 전용으로 `npx esbuild`가 없으면 TS 타입만 지운 사본을 만드는 짧은 스크립트(같은 폴더, git 제외)를 써도 된다. 기대: 1도에서 남은 색 0개(그라데이션 상자는 residual 1개), 두 번 적용해도 `changed`가 두 번째엔 0.
- [ ] **Step 3: 빌드 확인** — Run: `cd next && npm test && npm run build` / Expected: PASS, 빌드 성공
- [ ] **Step 4: 커밋** — `git add next/lib/inkdom.ts` / message "도수 적용: 렌더된 문서의 색·가상 요소·그림을 도수 팔레트로"

### Task 3: 책 정보에 도수·별색

**Files:**
- Modify: `next/app/books/Books.tsx`

**Interfaces:**
- Consumes: Task 1의 `inkOf`, `Inks`.
- Produces: 저장되는 `pod.inks`, `pod.spot` (Global Constraints 형식).

- [ ] **Step 1: 폼 바꾸기** — `Form.color` → `inks: '' | '1' | '2' | '4'`, `spot_hex`, `spot_name`. `toForm`은 `inkOf(b.pod)`로 채우고 미지정이면 `''`. POD 칸의 "색" select를 "도수" select로: `''`=도수 미지정 — 지금은 원래 색, `1`=1도(먹), `2`=2도(먹+별색), `4`=4도(컬러). 2도일 때만 별색 색 고르기(`input type=color`)와 이름 칸을 보여 줌.
- [ ] **Step 2: 저장·검사** — 저장 시 `pod`에서 `color`를 지우고, `inks`가 `''`이면 `inks`·`spot`도 지움. 2도인데 별색 hex가 없으면 저장 막고 "2도는 별색을 정해야 합니다". 별색 밝기 L ≥ 0.75면 저장은 하되 "밝은 별색 — 글자색으로 쓰이면 읽기 어려울 수 있습니다" 안내. 기존 dirty 검사에 새 칸 포함.
- [ ] **Step 3: 확인** — Run: `cd next && npm test && npm run build` / Expected: PASS, 빌드 성공
- [ ] **Step 4: 커밋** — `git add next/app/books/Books.tsx` / message "책 정보: POD 흑백/컬러를 도수(1·2·4도)와 별색으로"

### Task 4: 조판 화면에 도수 연결

**Files:**
- Modify: `next/app/layout/LayoutScreen.tsx`
- Modify: `next/lib/output.ts` (`layoutKey` 입력에 도수 추가, 시험 갱신)
- Test: `next/tests/output.test.ts`

**Interfaces:**
- Consumes: Task 1 `inkOf`, `Ink`; Task 2 `applyInk`, `figureRisks`.
- Produces: 없음(화면).

- [ ] **Step 1: 시험 추가** (`tests/output.test.ts`)

```ts
test('layoutKey: 도수가 다르면 키가 다르고, 미지정·4도는 예전 키 그대로', () => {
  const base = { /* 기존 layoutKey 시험의 입력 그대로 */ };
  assert.equal(layoutKey({ ...base, inks: undefined }), layoutKey(base));
  assert.equal(layoutKey({ ...base, inks: 4 }), layoutKey(base));
  assert.notEqual(layoutKey({ ...base, inks: 1 }), layoutKey(base));
  assert.notEqual(layoutKey({ ...base, inks: 2, spot: '#0f5c6e' }), layoutKey({ ...base, inks: 2, spot: '#123456' }));
});
```

- [ ] **Step 2: 실패 확인** — Run: `cd next && npm test` / Expected: 새 시험 FAIL
- [ ] **Step 3: `layoutKey`에 `inks?: number; spot?: string` 추가** — 1·2일 때만 키에 넣음. Run `npm test` → PASS.
- [ ] **Step 4: 화면 연결**
  - 판형·디자인 옆에 **도수** select(`id="inks"`): 처음 값은 책의 `inkOf(curBook.pod)`(미지정이면 "원래 색(도수 미지정)"), 바꾸면 미리보기·출력용으로만 쓰고 저장하지 않음. 책 정보의 도수와 다르면 "책 정보와 다름(저장 안 됨)" 표시. 2도인데 책에 별색이 없으면 2도 선택지를 막음.
  - 모든 본문 렌더 뒤(`renderBody`, `run()`의 실제 그림 다시 그리기) 도수가 1·2면 `applyInk(frRef.current.contentDocument, ink)`. 4도·미지정이면 부르지 않음.
  - `renderOutput`에 `inkMode: Ink | null` 인자를 더해, 인쇄용 POD 본문일 때만 적용(e-book·표지는 null). 인쇄용 출력 메시지에 `residual` 개수와 처음 5개, 의심 그림 수를 붙임: "도수 밖 색 N곳(…)". 0이면 "도수 검사: 이상 없음".
  - 도수 1·2일 때 미리보기 뒤 `figureRisks`를 돌려 조판 화면에 "색 구분 의심 그림" 칸: 의심·확인 못 함 그림의 번호·캡션, 각 줄에 "확인함" 체크(저장 안 함, 체크하면 줄이 흐려짐).
  - 안내 정리: `MONO_BODY_NOTE` 대신 도수 안내("1도 — 본문은 먹 한 가지로 나옵니다", "2도 — 먹 + 별색 {name}", `downgraded`면 "별색이 없어 1도로 보여 줍니다"). 표지의 `MONO_NOTE`는 도수 1·2일 때.
  - `keyOf`에 현재 도수 선택을 넣어 도수를 바꾸면 기존 미리보기가 stale이 되어 출력이 막히게.
- [ ] **Step 5: 확인** — Run: `cd next && npm test && npm run build` / Expected: PASS, 빌드 성공
- [ ] **Step 6: 커밋** — `git add next/app/layout/LayoutScreen.tsx next/lib/output.ts next/tests/output.test.ts` / message "조판 화면: 도수 선택·미리보기와 인쇄용 출력에 도수 적용·검사·의심 그림 목록"

### Task 5: 수동 확인과 기록 (컨트롤러)

**Files:**
- Modify: `docs/superpowers/specs/2026-12-16-ink-colors-design.md` (끝에 "10. 검증 기록")

- [ ] **Step 1:** `cd next && npm test && npm run build` → PASS·성공.
- [ ] **Step 2:** 사용자 승인 후 브랜치 push → Vercel 미리보기에서(사용자 로그인) 영어 저술서·사람해부학 미리보기 쪽수가 70·41쪽 그대로(도수 미지정).
- [ ] **Step 3:** 영어 저술서를 조판 화면에서만 1도로 → 미리보기 70쪽, 인쇄용 출력 메시지의 도수 밖 색이 0곳(또는 배경 그림만), 문서 안 모든 계산 색이 R=G=B인지 스크립트로 확인. 2도는 책 정보 저장이 필요하므로 **운영 DB 쓰기 → 사용자에게 먼저 묻고**, 허락이 없으면 화면 상태만 바꿔(저장 없이) 확인.
- [ ] **Step 4:** e-book 출력이 원래 색 그대로인지(계산 색에 원래 테마 색 `rgb(15, 92, 110)` 등이 남아 있음).
- [ ] **Step 5:** 결과를 설계서 10절에 적고 커밋 — message "도수 디자인 검증 기록".
