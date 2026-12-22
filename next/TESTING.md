# 시험 파일 안내

어떤 파일에 시험(테스트케이스)이 몇 개 있는지 정리한 문서입니다. 실행 방법과 시험 범위는 [README의 시험 절](README.md#시험)에 있습니다.

개수는 시험 실행기가 세는 실제 실행 개수이며 2026-12-22 기준입니다. 이름이 `.test.ts`·`.spec.ts`로 끝나는 파일에만 시험이 있습니다.

| 종류 | 명령 | 시험 수 |
| --- | --- | ---: |
| 단위 | `npm test` | 214 |
| 통합 | `npm run test:integration` | 23 |
| 브라우저(E2E) | `npm run test:e2e` | 26 |

## 시험이 들어 있는 파일

| 종류 | 파일 | 시험 수 | 내용 |
| --- | --- | ---: | --- |
| 단위 | `tests/blockrows.test.ts` | 3 | 원고 블록 행 처리 |
| 단위 | `tests/convertstatus.test.ts` | 7 | 원고 변환·쪽 확인 진행 상태 |
| 단위 | `tests/cover.test.ts` | 9 | 표지 배치·글자·그림 |
| 단위 | `tests/dialog.test.ts` | 15 | 대화 글 처리 |
| 단위 | `tests/epub.test.ts` | 28 | EPUB 묶기(mimetype·opf·manifest·spine) |
| 단위 | `tests/epubCheck.test.ts` | 15 | EPUB 검사(빠진 그림·대체 글·XML 오류) |
| 단위 | `tests/frontmatter.test.ts` | 7 | 속표지·판권·차례 |
| 단위 | `tests/ink.test.ts` | 17 | 인쇄 잉크 색 |
| 단위 | `tests/output.test.ts` | 34 | 인쇄용·e-book 출력 HTML과 디자인 CSS |
| 단위 | `tests/pdfchapters.test.ts` | 27 | PDF를 장으로 나누기 |
| 단위 | `tests/pdfconvert.test.ts` | 4 | PDF 변환 시 각주 기호·각주와 문단 잇기 |
| 단위 | `tests/pdffigures.test.ts` | 15 | PDF 그림과 설명 짝짓기 |
| 단위 | `tests/pdfstructure.test.ts` | 16 | PDF 제목·본문 구조 분류 |
| 단위 | `tests/pod.test.ts` | 4 | 책등 두께·표지 크기·빈 쪽·ISBN |
| 단위 | `tests/profiles.test.ts` | 7 | 분야별 기본값 |
| 단위 | `tests/proof.test.ts` | 6 | 교정본 펼침면·공유 링크 |
| 통합 | `tests/integration/chatbot-tts.test.ts` | 7 | 챗봇 거절 사유·근거·평가, 낭독문 |
| 통합 | `tests/integration/manuscript-docx-layout.test.ts` | 6 | DOCX → 구조 추정 → 패키지 → 학습서 조판 |
| 통합 | `tests/integration/manuscript-hwpx.test.ts` | 5 | HWPX → 구조 추정 → 편집 지시문 → 저장 행 |
| 통합 | `tests/integration/manuscript-pdf.test.ts` | 5 | PDF → 단 나누기·문단 잇기·캡션 → 저장 행 |
| 브라우저 | `e2e/auth.spec.ts` | 6 | 로그인·승인 대기·로그아웃 |
| 브라우저 | `e2e/chatbot.spec.ts` | 4 | 시험 대화·피드백·평가·안내 문구 |
| 브라우저 | `e2e/dashboard.spec.ts` | 4 | 제작 단계·할 일·메뉴 |
| 브라우저 | `e2e/glossary.spec.ts` | 5 | 용어 일관성·검사·동시 수정 |
| 브라우저 | `e2e/manuscripts.spec.ts` | 3 | 원고 파일 검사와 OCR 안내 |
| 브라우저 | `e2e/rights.spec.ts` | 4 | 권리 확인에 따른 배포 잠금 |

`chatbot-tts.test.ts`의 "과거형 응급 표현" 시험은 아직 못 고친 한계를 적어 둔 것(`todo`)입니다. 목록에 `✖`나 `⚠`로 보여도 전체 결과는 실패가 아닙니다.

## 시험이 없는 파일 (설정·도우미)

| 파일 | 하는 일 |
| --- | --- |
| `playwright.config.ts` | 브라우저 시험 설정(앱 빌드·띄우기) |
| `e2e/support/data.ts` | 브라우저 시험용 사용자·책·표 데이터 |
| `e2e/support/supabase-mock.ts` | 가짜 Supabase(로그인·표·실시간) |
| `tests/epubFixture.ts` | EPUB 시험용 가짜 책 |
| `tests/integration/helpers/dom.ts` | Node에서 DOMParser 쓰게 하기 |
| `tests/integration/helpers/fixtures.ts` | 시험용 HWPX·DOCX 원고 만들기 |
