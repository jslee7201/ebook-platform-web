# e-book 제작 플랫폼 — Next.js 이전판

기존 정적 사이트(`web/*.html`, GitHub Pages)를 Next.js(App Router, TypeScript)로 하나씩 옮기는 중입니다.
옮기는 동안 기존 사이트는 그대로 운영합니다. 올릴 곳은 Vercel입니다(시범은 Hobby, 실제 업무에 쓰기 시작하면 Pro).

## 실행

```
npm install
npm run dev      # http://localhost:3000
npm run build
```

이 PC는 Windows 보안 정책이 Next.js 네이티브 컴파일러(`.node`)를 막습니다. 그래서 `scripts/run-next.mjs`가
Windows에서만 WASM 컴파일러(`@next/swc-wasm-nodejs`)와 webpack으로 실행합니다. Vercel(리눅스)에서는 기본 방식(Turbopack)으로 돌아갑니다.
막히지 않는 PC에서 네이티브로 돌리려면 환경 변수 `NEXT_NATIVE=1`을 주세요.

## 시험

어떤 파일에 시험이 몇 개 있는지는 [TESTING.md](TESTING.md)에 있습니다.

```
npm test                  # 단위 시험 (tests/*.test.ts)
npm run test:integration  # 통합 시험 (tests/integration/)
npm run test:e2e          # E2E 시험 (e2e/, Playwright) — 처음 한 번 npx playwright install chromium
```

- **통합 시험**은 기획안 9절 백로그 기능을 화면이 하는 순서대로 실제 모듈을 이어서 돌립니다. DB 없이 돕니다.
  - `manuscript-pdf`: `samples/` PDF → pdf.js(화면과 같은 3.11.174) → 변환기(P-02·16·17) → 지시문 분리 → 저장 행, 글자층 없는 PDF(P-01)
  - `manuscript-hwpx`: 시험용 HWPX를 그 자리에서 만들어 구조 추정(S-05) → 편집 지시문(S-01) → 저장 행
  - `manuscript-docx-layout`: DOCX → 구조 추정 → 지시문 → 조판 원고 패키지(그림·영상 QR) → 학습서 조판 HTML(S-03) → 수동 배치·고정(S-04)
  - `chatbot-tts`: 거절 사유 4가지·평가 실행, 낭독문·발음 사전
  - 공개 저장소라 실제 원고·책 원문은 넣지 않고 시험용 글을 직접 씁니다.
- **E2E 시험**은 앱을 빌드해 띄우고 브라우저로 로그인·홈·원고 입력·용어집·권리 게이트·챗봇 화면을 씁니다.
  Supabase는 `e2e/support/supabase-mock.ts`가 브라우저에서 가로채 메모리 표로 답합니다. 빌드할 때 Supabase 주소를 가짜 주소(`http://supabase.e2e.local`)로 넣고 외부 요청은 모두 막으므로 운영 DB에 닿지 않습니다.
  DB 규칙(트리거·행 단위 보안)이 거부하는 경우는 흉내만 냅니다. 규칙 자체는 이 시험이 확인하지 않습니다.
- `npm run test:e2e`는 `.next`를 가짜 주소로 다시 빌드합니다. 끝난 뒤 `npm start`로 운영 주소를 쓰려면 `npm run build`를 다시 하세요(`npm run dev`는 상관없음).
- CI: `.github/workflows/next-tests.yml` (push·PR에서 단위·통합 시험과 E2E, 비밀 값 필요 없음)

## 구조

| 파일 | 역할 | 기존 파일 |
|---|---|---|
| `lib/supabase.ts` | Supabase 연결 | `config.js` |
| `lib/stages.ts` | 제작 5단계 메뉴 정의, `ported` 표시 | `nav.js` |
| `components/AuthProvider.tsx` | 로그인·프로필 상태 | `config.js` requireMember |
| `components/RequireMember.tsx` | 회원 전용 화면 감싸기 | `config.js` requireMember |
| `components/Header.tsx` | 상단 메뉴·단계 막대·기능 탭 | `nav.js` |
| `app/app.css` | 공통 스타일(그대로 복사) | `app.css` |
| `app/Home.tsx` | 로그인·승인 대기·홈 | `index.html` |

## 화면 옮기기 순서

1. 화면 하나를 `app/<이름>/page.tsx`로 만들고 `<RequireMember>`로 감쌉니다.
2. `lib/stages.ts`에서 그 화면에 `ported: true`를 붙이면 메뉴가 새 화면으로 연결됩니다.
   아직 옮기지 않은 화면은 기존 사이트로 연결됩니다(주소가 달라 그쪽에서 한 번 더 로그인해야 함).
3. 기존 화면과 결과가 같은지 확인합니다.

PDF 변환(`pdfconvert.js`), HWPX·DOCX 변환(`hwpx.js`·`docx.js`), 편집 지시문 감지(`notesplit.js`), 조판 엔진(`layoutengine.js`), 패키지 생성(`pkgbuild.js`), 챗봇(`chatbot.js`), 낭독문(`narrate.js`)은 `lib/engine/`에 모듈로 옮겼습니다. 기존 사이트를 닫을 때까지 `web/`의 원본과 같이 고칩니다.


| 상태 | 화면 |
|---|---|
| 완료 | 메뉴 화면 16개 전부(원고 접수 4, 편집 4, 검수 2, 조판 1, 출간 5) + 홈 + 저자 원고 작성 가이드(로그인 없이 열림) |
| 남김 | `v.html`(책에 인쇄된 QR이 여는 페이지): 인쇄된 주소가 GitHub Pages라서 기존 사이트에 그대로 둡니다. 영상 QR 화면·패키지의 QR 이미지(`qr/`)도 기존 사이트 것을 씁니다. |
