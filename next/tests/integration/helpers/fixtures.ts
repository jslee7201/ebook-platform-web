// 브라우저에서는 File을 넘기지만 Node의 JSZip은 Blob을 못 읽어 Uint8Array로 만듭니다(엔진은 JSZip 입력이면 무엇이든 받음).
// 시험용 원고 파일을 그 자리에서 만듭니다(공개 저장소라 실제 원고는 넣지 않음).
// HWPX: 한글 원고의 최소 구조(header.xml·content.hpf·section0.xml)
// DOCX: Word 원고의 최소 구조(document.xml·styles.xml·footnotes.xml)
import JSZip from 'jszip';

const HP = 'http://www.hancom.co.kr/hwpml/2011/paragraph';
const HH = 'http://www.hancom.co.kr/hwpml/2011/head';
const HC = 'http://www.hancom.co.kr/hwpml/2011/core';
const OPF = 'http://www.idpf.org/2007/opf/';

const x = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// ---------- HWPX ----------
// 글자 모양: 0 보통 10pt, 1 굵게 10pt, 2 보통 9pt(캡션용 작은 글씨)
export const CHAR = { normal: 0, bold: 1, small: 2 } as const;
// 문단 스타일: 0 바탕글, 2 개요 2
export const STYLE = { body: 0, outline2: 2 } as const;

type Run = { t: string; c?: number };
export type HwpxPara =
  | { kind: 'p'; runs: Run[]; style?: number }
  | { kind: 'tbl'; rows: string[][] };

export const p = (t: string, c: number = CHAR.normal, style?: number): HwpxPara => ({ kind: 'p', runs: [{ t, c }], style });
export const tbl = (rows: string[][]): HwpxPara => ({ kind: 'tbl', rows });

const runXml = (r: Run) => `<hp:run charPrIDRef="${r.c ?? 0}"><hp:t>${x(r.t)}</hp:t></hp:run>`;
const cellXml = (t: string) => `<hp:tc><hp:subList><hp:p paraPrIDRef="0" styleIDRef="0">${runXml({ t })}</hp:p></hp:subList></hp:tc>`;

function paraXml(para: HwpxPara): string {
  if (para.kind === 'tbl') {
    const rows = para.rows.map(r => `<hp:tr>${r.map(cellXml).join('')}</hp:tr>`).join('');
    return `<hp:p paraPrIDRef="0" styleIDRef="0"><hp:run charPrIDRef="0"><hp:tbl>${rows}</hp:tbl></hp:run></hp:p>`;
  }
  return `<hp:p paraPrIDRef="0" styleIDRef="${para.style ?? 0}">${para.runs.map(runXml).join('')}</hp:p>`;
}

export async function makeHwpx(paras: HwpxPara[]): Promise<Uint8Array> {
  const z = new JSZip();
  z.file('mimetype', 'application/hwp+zip');
  z.file('Contents/header.xml', `<?xml version="1.0" encoding="UTF-8"?>
<hh:head xmlns:hh="${HH}" xmlns:hc="${HC}"><hh:refList>
<hh:charProperties>
<hh:charPr id="0" height="1000"/>
<hh:charPr id="1" height="1000"><hh:bold/></hh:charPr>
<hh:charPr id="2" height="900"/>
</hh:charProperties>
<hh:styles>
<hh:style id="0" name="바탕글" engName="Normal"/>
<hh:style id="2" name="개요 2" engName="Outline 2"/>
</hh:styles>
</hh:refList></hh:head>`);
  z.file('Contents/content.hpf', `<?xml version="1.0" encoding="UTF-8"?><opf:package xmlns:opf="${OPF}"><opf:manifest></opf:manifest></opf:package>`);
  z.file('Contents/section0.xml', `<?xml version="1.0" encoding="UTF-8"?><hs:sec xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section" xmlns:hp="${HP}" xmlns:hc="${HC}">${paras.map(paraXml).join('')}</hs:sec>`);
  return z.generateAsync({ type: 'uint8array' });
}

// ---------- DOCX ----------
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

export type DocxPara =
  | { kind: 'p'; text: string; style?: string; bold?: boolean; footnote?: number; list?: boolean }
  | { kind: 'tbl'; rows: string[][] };

export const dp = (text: string, o: Omit<Extract<DocxPara, { kind: 'p' }>, 'kind' | 'text'> = {}): DocxPara => ({ kind: 'p', text, ...o });
export const dtbl = (rows: string[][]): DocxPara => ({ kind: 'tbl', rows });

function docxPara(para: DocxPara): string {
  if (para.kind === 'tbl') return `<w:tbl>${para.rows.map(r => `<w:tr>${r.map(c => `<w:tc><w:p><w:r><w:t>${x(c)}</w:t></w:r></w:p></w:tc>`).join('')}</w:tr>`).join('')}</w:tbl>`;
  const ppr = (para.style || para.list) ? `<w:pPr>${para.style ? `<w:pStyle w:val="${para.style}"/>` : ''}${para.list ? '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>' : ''}</w:pPr>` : '';
  const rpr = para.bold ? '<w:rPr><w:b/></w:rPr>' : '';
  const fn = para.footnote ? `<w:r><w:footnoteReference w:id="${para.footnote}"/></w:r>` : '';
  return `<w:p>${ppr}<w:r>${rpr}<w:t xml:space="preserve">${x(para.text)}</w:t></w:r>${fn}</w:p>`;
}

export async function makeDocx(paras: DocxPara[], footnotes: Record<number, string> = {}): Promise<Uint8Array> {
  const z = new JSZip();
  z.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>');
  z.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="${W}"><w:body>${paras.map(docxPara).join('')}</w:body></w:document>`);
  z.file('word/styles.xml', `<?xml version="1.0" encoding="UTF-8"?><w:styles xmlns:w="${W}">
<w:style w:type="paragraph" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/></w:style>
</w:styles>`);
  z.file('word/footnotes.xml', `<?xml version="1.0" encoding="UTF-8"?><w:footnotes xmlns:w="${W}">
<w:footnote w:id="0"><w:p><w:r><w:t></w:t></w:r></w:p></w:footnote>
${Object.entries(footnotes).map(([id, t]) => `<w:footnote w:id="${id}"><w:p><w:r><w:t>${x(t)}</w:t></w:r></w:p></w:footnote>`).join('')}
</w:footnotes>`);
  return z.generateAsync({ type: 'uint8array' });
}
