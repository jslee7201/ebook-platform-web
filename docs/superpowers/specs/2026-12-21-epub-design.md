# EPUB 전자책 출력 설계 (2026-12-21)

## 1. 의도
조판 화면에서 책 한 권을 **서점 판매용 EPUB3 파일**로 바로 내려받게 한다. 첫 대상은 건강실용서 『뇌졸중의 밤과 아침』(시험 중), 최종 목표는 교보·리디·예스24 등 국내 전자책 서점 납품.
- EPUB은 리플로우라 독자가 글자 크기를 키울 수 있음 → 고령 독자용 큰 글씨판을 따로 만들지 않아도 됨.
- 사용자 결정: "최종 목표는 서점용이기 때문에 서점용으로 추천한대로 진행"(12-21).

## 2. 목표 / 비목표 / 반목표
**목표**
- 조판 화면 출력 종류에 **'EPUB 전자책'** 추가. 누르면 인쇄 창 없이 `<책 제목>.epub` 내려받기.
- EPUB 3.3 리플로우, 장마다 XHTML 한 파일, 차례(nav.xhtml + toc.ncx), 표지 그림, 서지·접근성 메타데이터.
- 본문 그림(앞부분 인포그래픽 `앞-N` 포함)은 제자리에, 대체 글과 함께.
- 고른 테마(건강실용서 등)의 장 제목·대화 글꼴/색 모양을 따라감.
- 중요 장(key_chapters)은 장 첫머리에 '★ 꼭 먼저 읽을 장 · <띠 글>' 표시.
- 내려받기 전에 **자체 점검**을 돌려 결과를 화면에 보여 줌.
- **EPUBCheck**(국제 표준 검사기) 통과. 앱 밖에서 돌리는 검사 도구(파일럿 저장소 `4단계_조판/EPUB검사.ps1`).

**비목표(이번에 안 함)**
- 고정 레이아웃 EPUB, 오디오 동기화(미디어 오버레이), 영상 넣기.
- 인쇄 쪽 번호 목록(page-list). 서점 필수 아님.
- 글꼴 넣기(파일 크기·라이선스). 기기 기본 글꼴 + 일반 serif/sans 지정.
- DRM(서점이 처리), ISBN 발급.
- 서점별 업로드 자동화.

**반목표(이러면 실패)**
- EPUBCheck 오류(ERROR/FATAL)가 남는 파일.
- 원고·그림·만든 EPUB이 공개 저장소나 공개 사이트에 올라가는 것(원고 저작권). EPUB은 사용자 컴퓨터로만 내려받음.
- 시험 답·비공개 자료가 섞이는 것(이 책엔 해당 없으나 규칙 유지).
- 기존 PDF 출력(인쇄용·PDF e-book·표지)이 달라지는 것.

## 3. 제약
- Next.js 16 / React 19 / TypeScript, 테스트 `cd next && npm test`(node --test, DOM 없음). 지금 155개 통과.
- `lib/engine/layoutengine.js`는 고치지 않음.
- 압축은 이미 쓰는 `jszip`(hwpx·docx 내보내기). 새 의존성 추가 없음.
- 그림은 Supabase Storage `figure-images` 버킷에서 서명 URL로 받음(조판 화면이 이미 하는 방식).
- DB·스토리지·Edge Function 변경 없음(필요해지면 사용자 승인).
- EPUBCheck는 Java가 필요. 이 컴퓨터엔 Java 없음 → **Java(무료 JRE)와 epubcheck 설치는 사용자 승인 뒤**.

## 4. 접근 방법
| | 방법 | 장단점 |
|---|---|---|
| **A (선택)** | 조판 화면(브라우저)에서 jszip으로 만듦 | 이미 있는 패키지·테마·그림 URL을 그대로 씀. 서버·배포 없음. 원고가 서버에 새로 저장되지 않음 |
| B | Supabase Edge Function에서 만듦 | 배포 승인·키 관리 필요, 그림을 서버로 다시 받아야 함 |
| C | 파일럿의 파이썬 render.py 고쳐 씀 | 플랫폼 밖이라 다른 책·팀원이 못 씀 |
A를 고른 이유: 플랫폼 안에서 누구나 쓸 수 있고, 지금 출력 기능과 같은 자리·같은 재료를 씀. (사용자가 방법은 맡김 → 내 판단)

## 5. 설계
### 5.1 재료
- 패키지(`book_packages.package`): `chapters[]`(id, kind: 'part'|'front'|null, title, label, header HTML, blocks[{tag, html, fig}]), `figure_files[]`, `css`.
- 테마: `themePkg(pkg, theme, accent, keys)`로 입힌 CSS/HTML(`lib/output.ts`). Paged.js 전용 규칙(`@page`, `.pagedjs_*`, `break-*`, named page)은 EPUB CSS에서 뺌.
- 책 정보: `BookInfo`(title, subtitle, author_line, imprint, isbn, colophon, lang) + `CoverInfo`(accent, imageUrl).
- 중요 장: 조판 설정 `key_chapters`(`matchKeyChapters`).

### 5.2 만드는 파일 (순수 함수 `buildEpub` → 경로→내용 맵)
```
mimetype                      (맨 앞, 무압축)
META-INF/container.xml
OEBPS/package.opf             (metadata, manifest, spine)
OEBPS/nav.xhtml               (차례: 부 > 장 2단, landmarks)
OEBPS/toc.ncx                 (EPUB2 기기 호환)
OEBPS/cover.xhtml + images/cover.jpg
OEBPS/front.xhtml             (속표지·판권면: 제목, 저자, 출판사, ISBN 있으면)
OEBPS/text/c<번호>.xhtml       (부 쪽·장마다 하나. 앞부분 F0는 front-fig.xhtml)
OEBPS/css/book.css
OEBPS/images/<figure_files>
```
- 장 XHTML: `<section epub:type="chapter" role="doc-chapter">`, 부는 `epub:type="part"`. 장 header + blocks HTML을 XHTML로 정규화해 넣음.
- **HTML→XHTML 정규화**: 브라우저의 `DOMParser`('text/html') + `XMLSerializer`로 함(빈 요소 닫기, 엔티티 처리). 순수 함수는 정규화 함수를 인자로 받고, 테스트에서는 간단한 대체 함수를 넣음.
- 그림: `<img data-file="x.png" src="">` → `src="../images/x.png"`. 대체 글(alt)은 이미 들어 있는 '그림 n 설명'을 씀. 비어 있으면 자체 점검에서 경고.
- 중요 장: 장 제목 위에 `<p class="key-mark">★ 꼭 먼저 읽을 장 · <띠 글></p>`.
- 메타데이터: dc:identifier(ISBN 있으면 `urn:isbn:…`, 없으면 책 id로 만든 고정 `urn:uuid:…`), dc:title, dc:creator(author_line), dc:publisher(imprint), dc:language(ko), dcterms:modified(만든 시각, UTC 초 단위), 표지 `cover-image` 속성, 접근성(accessMode, accessModeSufficient, accessibilityFeature, accessibilityHazard none, accessibilitySummary, dcterms:conformsTo EPUB Accessibility 1.1 WCAG 2.1 AA).
- 파일 이름에 한글이 들어간 그림은 EPUB 안에서 ASCII 이름(`f001.png` 등)으로 바꾸고 본문 src도 맞춤(일부 서점 뷰어가 한글 경로를 못 읽음).

### 5.3 표지 그림
- 책에 표지 이미지(imageUrl)가 있어도 없어도, 브라우저 canvas로 **1600×2400 JPEG**를 그림: 표지 색 바탕 + (있으면) 이미지 + 제목·부제·저자·출판사. e-book 앞표지(`ebookCoverHtml`)와 같은 배치를 따름.
- 서점 권장(가로 1400px 이상, 1:1.5 안팎)에 맞춤.

### 5.4 화면
- 조판 화면 출력 종류 선택에 `<option value="epub">EPUB 전자책(서점용)</option>`.
- 'EPUB 만들기' 누르면: 그림 받기(진행 표시) → 파일 만들기 → 자체 점검 → 결과 표 + 내려받기. 오류가 있으면 표에 빨갛게, 그래도 내려받을 수는 있음(시험용).
- 미리보기(Paged.js)를 먼저 돌릴 필요 없음. 패키지만 있으면 됨.

### 5.5 자체 점검(앱 안)
mimetype 첫 파일·무압축 / (추가: 그림 형식·원격 자원·중복 id·저자 정보) / 모든 XHTML·OPF가 올바른 XML / manifest에 있는 파일이 다 있고 없는 참조 없음 / 차례 있음 / 언어 ko / 표지 있음 / 그림 대체 글 / 제목 단계 건너뜀 없음 / 접근성 메타데이터 6종 / 빠진 그림 파일.

### 5.6 EPUBCheck(앱 밖)
- 파일럿 저장소 `4단계_조판/EPUB검사.ps1 -In <파일.epub>`: Java와 epubcheck jar를 찾아 돌리고 오류·경고 수와 내용을 한국어로 요약. (`인쇄소용PDF.ps1`과 같은 방식)
- 설치는 사용자 승인 뒤. 대시보드의 `/print-setup` 안내 쪽에 EPUBCheck 설치 절을 덧붙임.
- 『뇌졸중』 EPUB이 ERROR 0으로 통과해야 완료.

## 6. 빌더에게 맡김
- 파일 나누는 위치(`lib/epub.ts` 순수 부분, `lib/epubBrowser.ts` 정규화·canvas·내려받기 등) 세부.
- CSS에서 Paged.js 규칙을 걸러내는 방법.
- 진행 표시 문구.

## 7. 검증
- 단위 테스트: buildEpub 결과(파일 목록, mimetype 순서, opf 메타데이터, nav 구조, 그림 src 바꾸기, 중요 장 표시, ISBN 유무).
- 운영 화면에서 『뇌졸중』 EPUB 만들기 → 자체 점검 통과 → EPUBCheck ERROR 0 → 읽기 프로그램(예: 브라우저 EPUB 뷰어)에서 표지·차례·그림 페이지 몇 곳 확인.

## 8. 빌더 확인에서 정한 것 (내 판단, 12-21)
1. **웹 글꼴:** EPUB에서는 `font_link`(Google Fonts)와 CSS의 `@import`·`@font-face`를 모두 뺌. 원격 자원은 EPUBCheck 오류(RSC-006)이고 오프라인에서 안 됨. 글꼴은 `serif`/`sans-serif` 일반 이름으로 지정(대화 글꼴은 sans-serif로 구분).
2. **장 사이 링크:** 『뇌졸중』 패키지 블록에 `href`가 0개(운영 DB 확인). 그래도 `href="#id"`가 있으면 그 id가 있는 파일로 바꿔 `cN.xhtml#id`로 씀. 대상이 없으면 링크만 풀고 글자는 남김.
3. **앞부분 그림(F0)과 제목 단계:** 파일마다 제목이 `h1` 하나로 시작(부 쪽은 부 제목 h1, 장은 장 제목 h1, 앞부분 그림 파일은 눈에 안 보이는 h1 '한눈에 보는 이 책'). 차례(nav)에는 '한눈에 보는 이 책'으로 넣고, 부 아래에 장을 들여 넣음. 장 안의 절은 원래대로 h2.
4. **표지 그림:** 표지 이미지(imageUrl)는 `fetch` → Blob → `createImageBitmap`으로 그려 canvas 오염을 피함. 실패하면 글자만 있는 표지로 그리고 화면에 알림(만들기는 계속). canvas 글자는 시스템 한글 글꼴(`"Malgun Gothic","Apple SD Gothic Neo","Noto Sans KR",sans-serif`).
5. **그림 형식·크기:** 지금 패키지는 jpg·png만(운영 DB 확인). manifest 형식은 확장자로(jpg/jpeg→image/jpeg, png→image/png, gif, svg→image/svg+xml + `svg` 속성 없이 img로만). 그 밖(webp 등)은 자체 점검 오류. 크기는 줄이지 않음. 전체가 100MB를 넘으면 자체 점검 경고(국내 서점 업로드 한도를 고려한 보수적 기준).
6. **메타데이터:** 언어는 `BookInfo.lang`. `dc:creator`가 비면 생략하고 자체 점검 경고. identifier는 책 id(조판 화면에서 책을 골라야 만들기 버튼이 켜짐)로 만든 고정 UUID(v5 형식 흉내, SHA-1로 만듦). 접근성 메타데이터는 사실만 적음(accessMode textual·visual, accessModeSufficient textual, accessibilityFeature: tableOfContents·readingOrder·alternativeText·structuralNavigation, hazard none, 한국어 summary). **검사받지 않은 WCAG 적합 주장(dcterms:conformsTo)은 넣지 않음.**
7. **EPUBCheck 도구와 승인:** `EPUB검사.ps1`(파일럿 저장소, 커밋하지 않는 다른 파일들과 함께 둠)과 `/print-setup`의 설치 안내 절은 이 계획의 마지막 작업. Java·epubcheck 설치는 그 작업에서 사용자 승인을 받은 뒤. 승인 전까지는 앱 자체 점검만으로 확인하고, ERROR 0 확인은 설치 뒤로 미룸.
