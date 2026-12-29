// 저자 표기 한 줄('가 · 나 지음 / 다 · 라 공역')을 줄과 사람으로 나눔(순수 함수).
// 모든 토막이 역할 말로 끝날 때만 나누고, 아니면 적힌 그대로 한 줄·한 저자로 둠.

export type Person = { name: string; role: 'aut' | 'edt' | 'trl' | null };   // MARC 관계 부호

const ROLES: [RegExp, Exclude<Person['role'], null>][] = [
  [/\s+(?:지음|저|공저|글)$/, 'aut'],
  [/\s+(?:엮음|편저|편집)$/, 'edt'],
  [/\s+(?:옮김|공역|역|번역)$/, 'trl'],
];
const parts = (line: string) => line.trim().split(/\s+\/\s+/);
const roleOf = (s: string) => ROLES.find(([re]) => re.test(s));

/** 표지·속표지·판권면에 쓸 줄 */
export function authorLines(line: string): string[] {
  const p = parts(line);
  return p.length > 1 && p.every(roleOf) ? p : [line.trim()];
}

/** EPUB 메타데이터에 쓸 사람들 */
export function people(line: string): Person[] {
  const p = parts(line);
  if (!line.trim()) return [];
  if (!p.every(roleOf)) return [{ name: line.trim(), role: null }];
  return p.flatMap(s => { const [re, role] = roleOf(s)!; return s.replace(re, '').split(/\s*[·,]\s*/).filter(Boolean).map(name => ({ name, role })); });
}
