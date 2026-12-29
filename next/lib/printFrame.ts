// iframe 문서를 인쇄 창으로 보냄. 저장 창의 기본 파일 이름은 문서 제목을 따르므로 인쇄하는 동안만 name으로 바꾸고,
// 화면용 펼침면 모양(#__spread)은 잠시 뺌. 인쇄가 실패해도 모두 되돌림.
type Doc = { title: string; getElementById?(id: string): { textContent: string | null } | null };
type Frame = { contentDocument?: Doc | null; contentWindow?: { print(): void } | null } | null;

export function printFrame(fr: Frame, name: string, top: { title: string }): void {
  const d = fr?.contentDocument, s = d?.getElementById?.('__spread');
  const keep = s?.textContent, topTitle = top.title, inner = d?.title ?? '';
  if (s) s.textContent = '';
  top.title = name; if (d) d.title = name;
  try { fr?.contentWindow?.print(); }
  finally { top.title = topTitle; if (d) d.title = inner; if (s) s.textContent = keep ?? ''; }
}
