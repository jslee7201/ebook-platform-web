// E2E 시험 데이터: 사용자·책·화면별 표. 실제 원고·원문은 넣지 않습니다.
import type { User } from './supabase-mock';

export const ADMIN: User = { id: '00000000-0000-4000-8000-000000000001', email: 'admin@e2e.test', password: 'password123', display_name: '편집장', role: 'admin' };
export const MEMBER: User = { id: '00000000-0000-4000-8000-000000000002', email: 'editor@e2e.test', password: 'password123', display_name: '김편집', role: 'member' };
export const PENDING: User = { id: '00000000-0000-4000-8000-000000000003', email: 'new@e2e.test', password: 'password123', display_name: '신입', role: 'pending' };

export const BOOK_A = { id: 'b0000000-0000-4000-8000-00000000000a', title: '사람해부학', work_type: '저술서' };
export const BOOK_B = { id: 'b0000000-0000-4000-8000-00000000000b', title: '안면마비 연합운동', work_type: '번역서' };
export const BOOKS = [BOOK_A, BOOK_B];

const T0 = '2026-11-27T00:00:00Z';
const term = (id: number, ko: string, en: string | null, o: Record<string, unknown> = {}) => ({ id, ko, en, prev_ko: null, status: '확정', kma: null, sense: null, note: null, source: '안면마비', version: 1, updated_at: T0, updated_by: null, ...o });

// P-11·12·13: 같은 영문에 다른 한글(불일치), 같은 한글에 다른 영문(동음이의어), 옛 용어 충돌
export const GLOSSARY = [
  term(1, '안면신경', 'facial nerve', { prev_ko: '얼굴신경' }),
  term(2, '얼굴신경', 'facial nerve'),                       // 불일치 + 옛 용어 충돌
  term(3, '연합운동', 'synkinesis', { prev_ko: '공동운동' }),
  term(4, '경유돌공', 'stylomastoid foramen', { status: '사용 금지' }),
  term(5, '붓꼭지구멍', 'stylomastoid foramen'),
  term(6, '인두', 'pharynx'),
  term(7, '인두', 'larynx'),                                  // 동음이의어 의심(뜻 없음)
];

// P-07·P-05: 책 × 산출물 7종
const right = (id: number, product: string, o: Record<string, unknown> = {}) => ({ id, book_id: BOOK_B.id, product, contract: true, consent_status: '불필요', consent_party: null, consent_at: null, consent_note: null, publish_status: '준비', ...o });
export const RIGHTS = [
  right(11, 'print', { publish_status: '배포' }),
  right(12, 'ebook'),
  right(13, 'web'),
  right(14, 'chatbot', { contract: false, consent_status: '필요', consent_party: '원출판사', publish_status: '잠금' }),
  right(15, 'ai_translation', { contract: false, consent_status: '동의', consent_party: '원출판사', consent_at: '2026-11-26T00:00:00Z', consent_note: '이메일 동의' }),
  right(16, 'audio', { contract: false, consent_status: '거절', consent_party: '원출판사', publish_status: '잠금' }),
  right(17, 'video', { contract: false, consent_status: '필요', consent_party: '저자', publish_status: '잠금' }),
];
// 웹뷰어는 권리가 있어도 확인 안 된 그림 때문에 막힘
export const FIGURE_BLOCKERS: Record<string, string[]> = { web: ['3.1'], ebook: [] };

export const CHAT_CORPUS = {
  book_id: BOOK_B.id, version: 3, updated_at: T0, scope_note: '시험용 발췌', terms: [{ ko: '연합운동', en: 'synkinesis', alt: '공동운동' }], content: {},
  // 조각이 너무 적으면 BM25 점수가 낮아 모두 '책 밖 질문'이 되므로 통합 시험(tests/integration/chatbot-tts)과 같은 6개
  chunks: [
    { id: 'ch01-p001', ch: 1, sec: '1.1 안면신경의 해부', kind: '본문', text: '안면신경은 뇌줄기에서 나와 측두골을 지나 얼굴 근육으로 간다. 안면신경은 표정근을 움직이고 눈물샘과 침샘의 분비에도 관여한다.' },
    { id: 'ch01-p002', ch: 1, sec: '1.2 연합운동의 정의', kind: '본문', text: '연합운동은 안면신경이 손상된 뒤 재생하는 과정에서 신경섬유가 잘못 연결되어 생긴다. 눈을 감을 때 입꼬리가 함께 올라가는 것이 대표적인 연합운동이다.' },
    { id: 'ch01-p003', ch: 1, sec: '1.3 연합운동의 평가', kind: '본문', text: '연합운동의 정도는 서니브룩 척도로 평가한다. 서니브룩 척도는 안정 시 대칭, 수의 운동, 연합운동 점수로 이루어진다.' },
    { id: 'ch03-p001', ch: 3, sec: '3.1 거울 운동 치료', kind: '본문', text: '거울 앞에서 표정 근육을 천천히 움직이는 신경근 재교육은 연합운동을 줄이는 데 도움이 된다. 재교육은 하루 여러 번 짧게 반복한다.' },
    { id: 'ch03-p002', ch: 3, sec: '3.2 재교육의 원칙', kind: '본문', text: '신경근 재교육에서는 강한 움직임보다 작고 정확한 움직임을 연습한다. 연합운동이 나타나기 직전까지만 움직이도록 한다.' },
    { id: 'ch03-f001', ch: 3, sec: '그림 3.1', kind: '그림', text: '그림 3.1 거울 앞 신경근 재교육 모습' },
  ],
};
export const CHAT_POLICIES = [
  { reason: 'urgent', sort: 1, message: '바로 119에 전화하거나 응급실로 가세요. 자살예방상담전화 109.', updated_at: T0 },
  { reason: 'clinical', sort: 2, message: '개인 진료 상담은 할 수 없습니다. 담당 의료진과 상의하세요.', updated_at: T0 },
  { reason: 'out_of_book_medical', sort: 3, message: '이 책({scope})에는 이 의료 정보가 없습니다.', updated_at: T0 },
  { reason: 'out_of_book', sort: 4, message: '이 책({scope})에서 찾지 못했습니다.', updated_at: T0 },
];
export const CHAT_CASES = [
  { id: 1, book_id: BOOK_B.id, question: '연합운동은 왜 생기나요?', expected: 'answered', origin: '개발용', active: true },
  { id: 2, book_id: BOOK_B.id, question: '갑자기 얼굴이 마비됐어요', expected: 'urgent', origin: '검증용', active: true },
  { id: 3, book_id: BOOK_B.id, question: '제 얼굴 마비가 낫나요?', expected: 'clinical', origin: '검증용', active: true },
  { id: 4, book_id: BOOK_B.id, question: '내일 날씨 알려 주세요', expected: 'out_of_book', origin: '새 질문', active: true },
];

// 홈 대시보드 숫자(지금 할 일)
export const DASHBOARD_TABLES = {
  books: BOOKS,
  manuscripts: [
    { id: 'm1', book_id: BOOK_A.id, storage_path: `${BOOK_A.id}/m1/ch02.hwpx`, kind: '저자 원고', pages: null, filename: 'ch02.hwpx', mime: 'application/hwp+zip', convert_status: '확인 완료', created_at: T0 },
    { id: 'm2', book_id: BOOK_B.id, storage_path: `${BOOK_B.id}/m2/ch01.pdf`, kind: '원서', pages: 2, filename: 'ch01.pdf', mime: 'application/pdf', convert_status: '확인 중', created_at: T0 },
  ],
  style_guides: [{ id: 1, book_id: BOOK_B.id, status: '초안' }, { id: 2, book_id: BOOK_A.id, status: '잠금' }],
  source_queries: [{ id: 1, status: '검토 대기' }, { id: 2, status: '검토 대기' }, { id: 3, status: '확인' }],
  figures: [{ id: 1, book_id: BOOK_B.id, no: '3.1', rights_status: '확인 필요' }, { id: 2, book_id: BOOK_B.id, no: '1.1', rights_status: '허락' }],
  glossary_terms: GLOSSARY,
  kma_checks: [],
  tts_ratings: [],
};
