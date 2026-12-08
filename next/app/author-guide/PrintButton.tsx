'use client';
// 인쇄·PDF 버튼(브라우저 인쇄 창을 엶). 인쇄할 때는 숨김.
import css from './author-guide.module.css';

export function PrintButton() {
  return <button className={'btn ghost ' + css.printBtn} type="button" onClick={() => window.print()}>인쇄·PDF</button>;
}
