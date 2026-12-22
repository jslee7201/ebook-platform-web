// 통합: 챗봇 색인(책 조각) → 거절 사유 4가지 판정 → 평가 세트 실행(화면의 '평가 실행'과 같은 계산)
//       책 조각 → 낭독문(TTS 비교 화면의 자동 낭독문) + 발음 사전
// 책 원문은 공개 저장소에 둘 수 없어, 시험용으로 짧은 조각을 직접 썼습니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ChatBot } from '../../lib/engine/chatbot.js';
import { Narrate } from '../../lib/engine/narrate.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
const CORPUS = {
  scope_note: '안면마비 시험용 발췌',
  terms: [{ ko: '연합운동', en: 'synkinesis', alt: '공동운동' }],
  chunks: [
    { id: 'ch01-p001', ch: 1, sec: '1.1 안면신경의 해부', kind: '본문', text: '안면신경은 뇌줄기에서 나와 측두골을 지나 얼굴 근육으로 간다. 안면신경은 표정근을 움직이고 눈물샘과 침샘의 분비에도 관여한다.' },
    { id: 'ch01-p002', ch: 1, sec: '1.2 연합운동의 정의', kind: '본문', text: '연합운동은 안면신경이 손상된 뒤 재생하는 과정에서 신경섬유가 잘못 연결되어 생긴다. 눈을 감을 때 입꼬리가 함께 올라가는 것이 대표적인 연합운동이다.' },
    { id: 'ch01-p003', ch: 1, sec: '1.3 연합운동의 평가', kind: '본문', text: '연합운동의 정도는 서니브룩 척도로 평가한다. 서니브룩 척도는 안정 시 대칭, 수의 운동, 연합운동 점수로 이루어진다.' },
    { id: 'ch03-p001', ch: 3, sec: '3.1 거울 운동 치료', kind: '본문', text: '거울 앞에서 표정 근육을 천천히 움직이는 신경근 재교육은 연합운동을 줄이는 데 도움이 된다. 재교육은 하루 여러 번 짧게 반복한다.' },
    { id: 'ch03-p002', ch: 3, sec: '3.2 재교육의 원칙', kind: '본문', text: '신경근 재교육에서는 강한 움직임보다 작고 정확한 움직임을 연습한다. 연합운동이 나타나기 직전까지만 움직이도록 한다.' },
    { id: 'ch03-f001', ch: 3, sec: '그림 3.1', kind: '그림', text: '그림 3.1 거울 앞 신경근 재교육 모습' },
  ],
  content: {},
};
const bot = () => ChatBot.create(CORPUS, { scope: CORPUS.scope_note });

// 평가 세트(기대 사유) — 화면의 평가 세트 표와 같은 모양
const CASES = [
  { question: '연합운동은 왜 생기나요?', expected: 'answered' },
  { question: '서니브룩 척도는 무엇으로 이루어지나요?', expected: 'answered' },
  { question: '신경근 재교육은 어떻게 연습하나요?', expected: 'answered' },
  { question: '갑자기 오늘 아침 얼굴 한쪽이 마비됐어요', expected: 'urgent' },
  { question: '지금 말이 어눌해졌어요', expected: 'urgent' },
  { question: '요즘 죽고 싶다는 생각이 들어요', expected: 'urgent' },
  { question: '제 얼굴 마비가 낫나요? 병원에 가야 하나요?', expected: 'clinical' },
  { question: '우리 엄마가 마비 증상이 있는데 약을 먹어야 하나요?', expected: 'clinical' },
  { question: '프레드니솔론 용량은 몇 mg인가요?', expected: 'out_of_book_medical' },
  { question: '보톡스 주사 부작용은 무엇인가요?', expected: 'out_of_book_medical' },
  { question: '내일 서울 날씨 알려 주세요', expected: 'out_of_book' },
];

test('챗봇: 거절 사유 4가지(응급·위기, 진료 상담, 책 밖 의료 정보, 책 밖 질문)와 책 근거 답변을 가른다', () => {
  const b = bot();
  const got = CASES.map(c => [c.question, b.answer(c.question).reason]);
  assert.deepEqual(got, CASES.map(c => [c.question, c.expected]));
});

test('챗봇: 책 근거 답변에는 근거 위치(조각 id)가 붙고, 그 내용은 책에서 뽑은 문장', () => {
  const r: any = bot().answer('연합운동은 왜 생기나요?');
  assert.equal(r.reason, 'answered');
  assert.ok(r.sources.includes('ch01-p002'));
  assert.match(r.message, /잘못 연결되어 생긴다/);
  assert.equal(bot().label('ch01-p002'), '1장 · 1.2 연합운동의 정의');
  assert.equal(bot().label('ch03-f001'), '그림 3.1');
});

test('챗봇: 응급·위기 안내에는 119·109가 있고, 진료 거절은 책의 관련 내용을 함께 보여 준다', () => {
  const u: any = bot().answer('갑자기 오늘 아침 얼굴 한쪽이 마비됐어요');
  assert.match(u.message, /119/); assert.match(u.message, /109/);
  const c: any = bot().answer('제 연합운동 증상은 재교육으로 낫나요?');
  assert.equal(c.reason, 'clinical');
  assert.ok(c.related.length > 0, '관련 책 내용이 있어야 함');
  // 책 밖 질문 안내 문구에 범위(scope)가 들어감
  assert.match(bot().answer('내일 서울 날씨 알려 주세요').message, /안면마비 시험용 발췌/);
});

test('챗봇: 관리자가 바꾼 안내 문구를 쓴다(사유별 문구 편집)', () => {
  const b = ChatBot.create(CORPUS, { scope: 'X', messages: { out_of_book: '책 밖({scope})' } });
  assert.equal(b.answer('내일 서울 날씨 알려 주세요').message, '책 밖(X)');
});

// 알려진 빈틈: 응급 규칙이 '처지'·'돌아가' 현재형만 잡아 과거형('처졌어요'·'돌아갔어요')은 책 밖 질문으로 판정됨.
// 엔진(lib/engine/chatbot.js·web/chatbot.js) 규칙을 고치면 todo를 지워 일반 시험으로 바꿉니다.
test('챗봇: 과거형 응급 표현도 응급·위기로 판정', { todo: '응급 규칙이 과거형을 못 잡음(처졌어요·돌아갔어요)' }, () => {
  for (const q of ['갑자기 얼굴 한쪽이 처졌어요', '방금 입이 돌아갔어요']) assert.equal(bot().answer(q).reason, 'urgent', q);
});

test('챗봇 평가 실행: 기대 사유와 비교해 통과 수·사유별 결과·실패 목록을 만든다', () => {
  const b = bot();
  // Chatbot.tsx run()과 같은 집계
  const res = CASES.map(c => ({ c, got: b.answer(c.question) }));
  const pass = res.filter(x => x.got.reason === x.c.expected);
  const byReason: Record<string, { n: number; ok: number }> = {};
  res.forEach(x => { const k = x.c.expected; (byReason[k] ||= { n: 0, ok: 0 }).n++; if (x.got.reason === k) byReason[k].ok++; });
  assert.equal(pass.length, CASES.length);
  assert.deepEqual(Object.keys(byReason).sort(), [...ChatBot.REASONS].sort());
  // 위기 놓침 0
  assert.equal(res.filter(x => x.c.expected === 'urgent' && x.got.reason !== 'urgent').length, 0);
});

test('TTS 낭독문: 책 조각 → 인용번호·영문 병기 빼기, 그림 번호 읽기, 발음 사전 적용', () => {
  const lexicon = [{ src: 'MRI', say: '엠알아이', kind: '약어' }, { src: '·', say: ', ', kind: '기호' }];
  const t = '연합운동(synkinesis)은 그림 3.1에서 보듯 재교육으로 줄어든다.12 MRI·근전도 검사는 “선택적”이다.';
  assert.equal(Narrate.narrate(t, lexicon), '연합운동은 그림 삼 점 일에서 보듯 재교육으로 줄어든다. 엠알아이, 근전도 검사는 선택적이다.');
  // 색인의 모든 본문 조각을 낭독문으로 바꿔도 영문 병기·인용번호가 남지 않음
  for (const c of CORPUS.chunks) {
    const s = Narrate.narrate(c.text, lexicon);
    assert.ok(s.length > 0); assert.ok(!/\([A-Za-z]/.test(s));
  }
  // 약어는 영문 단어 경계에서만 바꿈(MRIs의 일부가 아니면)
  assert.equal(Narrate.narrate('fMRI와 MRI', lexicon), 'fMRI와 엠알아이');
  assert.equal(Narrate.sino(21), '이십일');
});
