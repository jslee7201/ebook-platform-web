'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { clampPage, spreadOf, spreads, type ViewMode } from '@/lib/proof';
import s from './proof.module.css';

const NARROW = '(max-width: 767px)';
const subNarrow = (cb: () => void) => {
  const m = window.matchMedia(NARROW);
  m.addEventListener('change', cb);
  return () => m.removeEventListener('change', cb);
};
const getNarrow = () => window.matchMedia(NARROW).matches;
const getNarrowServer = () => false;

type Props = {
  urls: string[];
  startPage?: number;
  onPage?: (page: number) => void;
  onImageError?: () => void;
};

export function Flipbook({ urls, startPage, onPage, onImageError }: Props) {
  const n = urls.length;
  const narrow = useSyncExternalStore(subNarrow, getNarrow, getNarrowServer);
  const [userMode, setMode] = useState<ViewMode | null>(null);
  const mode: ViewMode = userMode ?? (narrow ? 'single' : 'spread');
  const [rawPage, setRawPage] = useState(() => clampPage(startPage ?? 1, n));
  const [gridOpen, setGridOpen] = useState(false);
  const [zoom, setZoom] = useState<number | null>(null);
  const [input, setInput] = useState('');

  const page = clampPage(rawPage, n);
  const groups = useMemo(() => spreads(n, mode), [n, mode]);
  const idx = n > 0 ? spreadOf(page, n, mode) : 0;
  const group = groups[idx] ?? [];
  const first = group[0] ?? 1;

  // 최신 콜백을 ref로 들고 있어 effect 의존성을 줄인다
  const onPageRef = useRef(onPage);
  const onErrRef = useRef(onImageError);
  useEffect(() => {
    onPageRef.current = onPage;
    onErrRef.current = onImageError;
  });

  // 시작 쪽이 마운트 뒤에 바뀌면 그 쪽으로
  const prevStart = useRef(startPage);
  useEffect(() => {
    if (prevStart.current !== startPage) {
      prevStart.current = startPage;
      setRawPage(clampPage(startPage ?? 1, n));
    }
  }, [startPage, n]);

  // 쪽이 바뀔 때 알림
  useEffect(() => {
    if (n > 0) onPageRef.current?.(first);
  }, [first, n]);

  // 사진 주소 배열이 새로 오면 오류 알림 1회 보호 장치를 되돌린다
  const errSent = useRef(false);
  useEffect(() => {
    errSent.current = false;
  }, [urls]);
  const imgError = useCallback(() => {
    if (errSent.current) return;
    errSent.current = true;
    onErrRef.current?.();
  }, []);

  const goIdx = useCallback(
    (i: number) => {
      const g = groups[Math.min(Math.max(i, 0), groups.length - 1)];
      if (g) setRawPage(g[0]);
    },
    [groups],
  );
  const prev = () => goIdx(idx - 1);
  const next = () => goIdx(idx + 1);

  const changeMode = (m: ViewMode) => {
    setMode(m);
    setRawPage(first); // 지금 첫 쪽 유지
  };

  const submitGo = () => {
    if (input.trim() === '') return;
    setRawPage(clampPage(input, n));
    setInput('');
  };

  // 키보드
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      if (e.key === 'Escape') {
        if (zoom !== null) setZoom(null);
        else if (gridOpen) setGridOpen(false);
        return;
      }
      if (zoom !== null || gridOpen) return;
      if (e.key === 'ArrowLeft') goIdx(idx - 1);
      else if (e.key === 'ArrowRight') goIdx(idx + 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [idx, goIdx, zoom, gridOpen]);

  // 터치 밀기
  const touchX = useRef<number | null>(null);
  const onTouchStart = (e: React.TouchEvent) => {
    touchX.current = e.touches[0]?.clientX ?? null;
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    if (touchX.current === null) return;
    const dx = (e.changedTouches[0]?.clientX ?? touchX.current) - touchX.current;
    touchX.current = null;
    if (Math.abs(dx) >= 50) (dx < 0 ? next : prev)();
  };

  if (n === 0) return <p className={s.empty}>쪽 사진이 없습니다.</p>;

  const last = group[group.length - 1] ?? 1;
  const label = group.length > 1 ? `${first}–${last} / ${n}` : `${first} / ${n}`;
  const pct = n > 1 ? ((last - 1) / (n - 1)) * 100 : 100;

  // 펼침면: 왼쪽 짝수, 오른쪽 홀수. 첫 쪽은 오른쪽에 혼자.
  const renderGroup = (g: number[]) => {
    if (mode === 'single') return [pageImg(g[0])];
    const left = g.find((p) => p % 2 === 0);
    const right = g.find((p) => p % 2 === 1);
    return [
      left ? pageImg(left) : <div key="l" className={s.blank} />,
      right ? pageImg(right) : <div key="r" className={s.blank} />,
    ];
  };

  const pageImg = (no: number) => {
    const url = urls[no - 1];
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img key={no} src={url} alt={`${no}쪽`} className={s.page} onError={imgError} onClick={() => setZoom(no)} />
    );
  }

  return (
    <div className={s.wrap}>
      <div className={s.bar}>
        <div className={s.seg} role="group" aria-label="보기 방식">
          <button type="button" aria-pressed={mode === 'spread'} onClick={() => changeMode('spread')}>펼침면</button>
          <button type="button" aria-pressed={mode === 'single'} onClick={() => changeMode('single')}>한 쪽씩</button>
        </div>
        <button type="button" className={s.btn} onClick={() => setGridOpen(true)}>전체보기</button>
        <form className={s.go} onSubmit={(e) => { e.preventDefault(); submitGo(); }}>
          <input
            type="text"
            inputMode="numeric"
            aria-label="쪽 번호"
            placeholder="쪽"
            value={input}
            onChange={(e) => setInput(e.target.value)}
          />
          <button type="submit" className={s.btn}>가기</button>
        </form>
      </div>

      <div className={s.stage} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
        <button type="button" className={s.arrow} aria-label="이전" disabled={idx <= 0} onClick={prev}>‹</button>
        <div className={s.books}>
          {groups.map((g, i) =>
            Math.abs(i - idx) <= 2 ? (
              <div key={`${mode}-${i}`} className={s.spread} hidden={i !== idx}>
                {renderGroup(g)}
              </div>
            ) : null,
          )}
        </div>
        <button type="button" className={s.arrow} aria-label="다음" disabled={idx >= groups.length - 1} onClick={next}>›</button>
      </div>

      <div className={s.status}>{label}</div>
      <div className={s.progress} aria-hidden="true"><div style={{ width: `${pct}%` }} /></div>

      {gridOpen && (
        <div className={s.overlay} role="dialog" aria-label="전체보기">
          <div className={s.overlayHead}>
            <strong>전체 {n}쪽</strong>
            <button type="button" className={s.btn} onClick={() => setGridOpen(false)}>닫기 (Esc)</button>
          </div>
          <div className={s.grid}>
            {urls.map((u, i) => (
              <button
                key={i}
                type="button"
                className={s.thumb}
                aria-current={i + 1 >= first && i + 1 <= last}
                onClick={() => { setRawPage(i + 1); setGridOpen(false); }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={u} alt={`${i + 1}쪽`} loading="lazy" onError={imgError} />
                <span>{i + 1}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {zoom !== null && urls[zoom - 1] && (
        <div className={s.zoom} role="dialog" aria-label="크게 보기" onClick={() => setZoom(null)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={urls[zoom - 1]} alt={`${zoom}쪽 크게`} onError={imgError} />
        </div>
      )}
    </div>
  );
}
