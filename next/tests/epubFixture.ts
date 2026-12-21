// EPUB 테스트용 가짜 책(가짜 문장만). Task 1·2 테스트가 함께 씀. 이름이 .test.ts로 끝나지 않아 테스트로 돌지 않음
import type { EpubInput, EpubChapter } from '../lib/epub.ts';

const png = (n: number) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, n]);
const jpg = (n: number) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, n]);

/** 2부 3장 + 앞부분 그림(F0) + 그림 파일 3개(같은 그림이 두 블록에 나옴) */
export function epubFixture(over: Partial<EpubInput> = {}): { input: EpubInput; images: Map<string, Uint8Array> } {
  const chapters: EpubChapter[] = [
    { id: 'F0', kind: 'front', title: '', label: '', header: '<header class="chap-open front-open" id="F0"></header>',
      blocks: [{ html: '<figure class="fullpage" id="front-1"><img data-file="앞 1.png" src="" alt="앞부분 그림 1"/></figure>' }] },
    { id: 'P1', kind: 'part', title: '원인', label: '', header: '<header class="chap-open part-open" id="P1"><div class="chap-no">1부</div><h1>원인</h1></header>', blocks: [] },
    { id: 'S1', kind: null, title: '첫 장', label: '', header: '<header class="chap-open" id="S1" data-label="1장"><div class="chap-no">1장</div><h1>첫 장</h1></header>',
      blocks: [
        { html: '<p>가짜 문장입니다. <a href="#fig-S2-F1">그림 2-1</a>을 보세요. <a href="#nowhere">없는 곳</a>도 있습니다.</p>' },
        { html: '<figure id="fig-S1-F1" class="wide"><img data-file="그림 1.png" src="" alt="그림 1-1 가짜 설명"/><figcaption><b>그림 1-1</b> 가짜 설명</figcaption></figure>' },
        { html: '<h2>가짜 절</h2>' },
      ] },
    { id: 'S2', kind: null, title: '둘째 장', label: '', header: '<header class="chap-open" id="S2" data-label="2장"><div class="chap-no">2장</div><h1>둘째 장</h1></header>',
      blocks: [
        { html: '<figure id="fig-S2-F1" class="wide"><img data-file="그림 1.png" src="" alt="그림 2-1 같은 그림"/><img data-file="photo B.JPG" src="" alt="그림 2-1 사진"/><figcaption><b>그림 2-1</b> 같은 그림</figcaption></figure>' },
        { html: '<p>또 다른 가짜 문장입니다.</p>' },
      ] },
    { id: 'P2', kind: 'part', title: '회복', label: '', header: '<header class="chap-open part-open" id="P2"><div class="chap-no">2부</div><h1>회복</h1></header>', blocks: [] },
    { id: 'S5', kind: null, title: '응급', label: '', header: '<header class="chap-open" id="S5" data-label="3장"><div class="chap-no">3장</div><h1>응급</h1></header>',
      blocks: [{ html: '<p>세 번째 가짜 문장입니다.</p>' }] },
  ];
  const input: EpubInput = {
    book: { title: '가짜 책', subtitle: '시험용 부제', author_line: '홍길동 지음', imprint: '가짜출판', isbn: '978-89-1234-567-8', lang: 'ko' },
    bookId: '00000000-aaaa-bbbb-cccc-123456789abc',
    chapters,
    css: 'body{color:#222}h1{color:red}',
    theme: 'medical',
    keyHits: [{ id: 'S5', band: '3S 그리고 119' }],
    figureFiles: ['앞 1.png', '그림 1.png', 'photo B.JPG'],
    cover: jpg(1),
    modified: '2026-12-21T09:30:00Z',
    toXhtml: (h: string) => h,
    ...over,
  };
  const images = new Map<string, Uint8Array>([['앞 1.png', png(1)], ['그림 1.png', png(2)], ['photo B.JPG', jpg(3)]]);
  return { input, images };
}
