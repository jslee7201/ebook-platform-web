/* 단계별 공통 메뉴: 제작 5단계(대주제)와 단계마다의 기능(서브)을 한곳에서 정의합니다.
   ported=false인 화면은 아직 Next.js로 옮기기 전이라 기존 사이트로 연결합니다
   (주소가 달라 기존 사이트에서는 한 번 더 로그인해야 합니다). */
export const LEGACY = 'https://jslee7201.github.io/ebook-platform-web/';

export type StageItem = { slug: string; name: string; desc: string; ported?: boolean };
export type Stage = { no: number; key: string; title: string; sub: string; items: StageItem[] };

export const STAGES: Stage[] = [
  { no: 1, key: 'intake', title: '원고 접수', sub: '원고를 받아 구조화합니다', items: [
    { slug: 'books', name: '책 정보', desc: '책 종류·학문 분야·판권·POD·도수(1·2·4도) 설정', ported: true },
    { slug: 'manuscripts', name: '원고 입력', desc: 'PDF·HWPX 보관, 글자 없는 쪽만 OCR', ported: true },
    { slug: 'convert', name: '변환 확인', desc: 'PDF를 블록으로 바꾸고 쪽마다 확인', ported: true },
    { slug: 'structure', name: '원고 구조 확인', desc: 'HWPX·DOCX 제목 체계 추정·사람 확인', ported: true },
    { slug: 'notes', name: '편집 지시문', desc: '원고 속 편집자용 메모를 본문에서 분리', ported: true }] },
  { no: 2, key: 'edit', title: '편집', sub: '기준을 잠그고 용어·표를 다듬습니다', items: [
    { slug: 'guides', name: '스타일 가이드', desc: '작업 전 가이드 잠금, 규칙 자동 검사', ported: true },
    { slug: 'glossary', name: '공용 용어집', desc: '실시간 공유, 불일치·옛 용어 경고', ported: true },
    { slug: 'kma', name: 'KMA 대조', desc: '의학용어집과 용어별 대조 기록', ported: true },
    { slug: 'tables', name: '표 편집기', desc: '풀린 셀 병합 복원, 칸 밀림 점검', ported: true }] },
  { no: 3, key: 'review', title: '검수', sub: '원서·그림의 오류를 사람이 판정합니다', items: [
    { slug: 'queries', name: '원서 의문점', desc: '감수 판정, 원출판사 전달 목록', ported: true },
    { slug: 'figreview', name: '그림 원본 검수', desc: '원본 해상도로 확대해야 판정 가능', ported: true }] },
  { no: 4, key: 'layout', title: '조판', sub: '쪽 배치를 정하고 PDF로 냅니다', items: [
    { slug: 'layout', name: '학습서 조판', desc: '메모 칸, 그림 같은 쪽 배치, 수동 조정, 도수 미리보기', ported: true },
    { slug: 'proof', name: '확인본 넘겨 보기', desc: '조판 PDF를 판으로 고정해 저자·팀이 넘겨 봄', ported: true }] },
  { no: 5, key: 'publish', title: '출간·2차 산출물', sub: '권리를 확인하고 배포·확장합니다', items: [
    { slug: 'rights', name: '권리 게이트', desc: '산출물별 계약·동의·배포 상태', ported: true },
    { slug: 'figures', name: '그림 대장', desc: '그림 출처·허락 범위·인물 동의', ported: true },
    { slug: 'chatbot', name: '챗봇 거절 관리', desc: '거절 사유 4가지, 판정 평가', ported: true },
    { slug: 'tts', name: 'TTS 비교', desc: '음성 비교·청취 평가·발음 사전', ported: true },
    { slug: 'videos', name: '영상 QR', desc: '본문 QR과 실제 영상 주소 연결', ported: true }] }
];

export const NUM = ['', '①', '②', '③', '④', '⑤'];

export const hrefOf = (i: StageItem) => (i.ported ? `/${i.slug}` : `${LEGACY}${i.slug}.html`);
export const stageOfSlug = (slug: string) => STAGES.find(s => s.items.some(i => i.slug === slug));

/** 다른 화면으로 가는 주소(쿼리 포함). 안 옮긴 화면이면 기존 사이트 주소 */
export function pageHref(slug: string, query = '') {
  const item = STAGES.flatMap(s => s.items).find(i => i.slug === slug);
  const base = item?.ported ? `/${slug}` : `${LEGACY}${slug}.html`;
  return query ? `${base}?${query}` : base;
}
