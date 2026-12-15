// 조판 엔진(lib/engine/layoutengine.js)이 만든 HTML에 출력용 장식을 덧붙임 (순수 함수, 테스트 대상)
// 엔진은 고치지 않음: 에세이 테마 CSS는 엔진 결과 문자열의 </style> 앞에 넣거나(decorate),
// 엔진 안에서 buildHtml을 다시 부르는 optimize에는 pkg.css 뒤에 붙여서(essayPkg) 넘김.
// 두 자리가 달라도 결과가 같도록, 모든 규칙을 html[data-theme=essay]로 시작해
// 엔진 CSS(:root 변수, .book:not(.memo) 규칙)보다 항상 구체성이 높게 씀 → 순서와 무관하게 이김.

const E = 'html[data-theme=essay]';

// 의학·건강 에세이: 본문·제목 명조, 줄 간격 1.75, 장 시작은 본문 높이의 1/3 아래에 큰 제목,
// 머리글 없음(쪽 번호만 아래 가운데 — 엔진 기본), 포인트 색 하나(--accent), 그림은 본문 폭 안
export const ESSAY_CSS =
  `${E}{--accent:#8a5a44;--accent2:#8a5a44;--quote-bg:#f7f3ef;--rule-style:1px solid;--body-font:"Noto Serif KR","Nanum Myeongjo",serif;--head-font:"Noto Serif KR","Nanum Myeongjo",serif}` +
  `${E} .book{--base:10pt;--lh:1.75}` +
  `${E} .book p{text-align:justify;text-indent:1em}` +
  `${E} .book .chap-open{border-bottom:0;padding:calc((var(--ph, 225mm) - var(--mt, 20mm) - var(--mb, 20mm)) / 3) 0 0;margin:0 0 3em}` +
  `${E} .book .chap-no{color:var(--accent);font-weight:400;font-size:.8em;letter-spacing:.3em}` +
  `${E} .book .chap-open h1{font-size:2em;line-height:1.4;font-weight:700;color:var(--ink);margin:.6em 0 0}` +
  `${E} .book .chap-open h1::after{content:'';display:block;width:12mm;height:.6pt;background:var(--accent);margin-top:6mm}` +
  `${E} .book h2{border:0;border-radius:0;background:none;color:var(--accent);padding:0;font-size:1.15em;margin:2em 0 .8em}` +
  `${E} .book h3{color:var(--ink2);font-size:1em}` +
  `${E} .book figure{margin:1.4em 0;padding:0;background:none;border:0;border-radius:0;max-width:100%}` +
  `${E} .book figure img{max-width:100%;height:auto}` +
  `${E} .book figcaption{font-size:.8em;color:var(--ink2)}` +
  `${E} .book aside.box,${E} .book blockquote{background:var(--quote-bg);border:0;border-radius:0;border-left:2px solid var(--accent)}` +
  `${E} .cover{border-bottom:1px solid var(--accent)}`;

/** 테마가 essay면 </style> 앞에 ESSAY_CSS를 넣고, 아니면 입력을 그대로 돌려줌 */
export function decorate(html: string, o: { theme: string }): string {
  if (o.theme !== 'essay') return html;
  const i = html.indexOf('</style>');
  if (i < 0) return html;
  return html.slice(0, i) + ESSAY_CSS + html.slice(i);
}

/** optimize(엔진 안에서 buildHtml을 부름)용: essay면 pkg.css 뒤에 ESSAY_CSS를 붙인 사본, 아니면 같은 pkg 그대로 */
export function essayPkg<T extends { css: string }>(pkg: T, theme: string): T {
  return theme === 'essay' ? { ...pkg, css: pkg.css + ESSAY_CSS } : pkg;
}
