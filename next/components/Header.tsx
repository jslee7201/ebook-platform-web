'use client';
// 상단 바: 홈 + 단계 5개(누르면 그 단계 기능 목록이 펼쳐짐) + 사용자 이름·로그아웃.
// 상단 아래: 지금 화면이 속한 단계의 진행 막대와 기능 탭. 기존 nav.js 역할.
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { NUM, STAGES, hrefOf, stageOfSlug, type StageItem } from '@/lib/stages';
import { useAuth } from './AuthProvider';

function ItemLink({ item, cur, ...rest }: { item: StageItem; cur: boolean } & React.AnchorHTMLAttributes<HTMLAnchorElement>) {
  const props = { ...rest, 'aria-current': cur ? ('page' as const) : rest['aria-current'] };
  return item.ported ? <Link href={hrefOf(item)} {...props} /> : <a href={hrefOf(item)} {...props} />;
}

export function Header() {
  const path = usePathname();
  const slug = path.replace(/^\/|\/$/g, '');
  const cur = stageOfSlug(slug);
  const { session, profile, isMember, signOut } = useAuth();
  const navRef = useRef<HTMLElement>(null);

  // 메뉴는 하나만 열리게, 바깥을 누르거나 Esc면 닫힘
  useEffect(() => {
    const nav = navRef.current; if (!nav) return;
    const all = () => Array.from(nav.querySelectorAll('details'));
    const closeAll = () => all().forEach(d => (d.open = false));
    const onToggle = (e: Event) => { const d = e.target as HTMLDetailsElement; if (d.open) all().forEach(o => o !== d && (o.open = false)); };
    const onClick = (e: MouseEvent) => { if (!(e.target as Element).closest('.stagemenu')) closeAll(); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closeAll(); };
    nav.addEventListener('toggle', onToggle, true);
    document.addEventListener('click', onClick);
    document.addEventListener('keydown', onKey);
    return () => { nav.removeEventListener('toggle', onToggle, true); document.removeEventListener('click', onClick); document.removeEventListener('keydown', onKey); };
  }, [isMember]);

  // 화면을 옮기면 열린 메뉴를 닫음
  useEffect(() => { navRef.current?.querySelectorAll('details').forEach(d => (d.open = false)); }, [path]);

  if (path.startsWith('/proof/view')) return null; // 저자용 링크 화면은 머리글 없음

  return (
    <>
      <header className="top">
        <Link className="brand" href="/">e-book 제작 플랫폼</Link>
        {isMember && (
          <nav ref={navRef} className="stagenav" aria-label="제작 단계">
            <Link href="/" className="home" aria-current={slug === '' ? 'page' : undefined}>홈</Link>
            {STAGES.map(s => (
              <details key={s.no} className={'stagemenu' + (s === cur ? ' cur' : '')}>
                <summary><span className="no">{NUM[s.no]}</span>{s.title}</summary>
                <div className="panel" role="menu">
                  <p className="psub">{s.sub}</p>
                  {s.items.map(i => (
                    <ItemLink key={i.slug} item={i} cur={i.slug === slug} role="menuitem"><b>{i.name}</b><span>{i.desc}</span></ItemLink>
                  ))}
                </div>
              </details>
            ))}
          </nav>
        )}
        <span className="sp" />
        {session && <span id="who">{(profile?.display_name || session.user.email) + (profile?.role === 'admin' ? ' · 관리자' : '')}</span>}
        {session && <button className="btn ghost" type="button" onClick={signOut}>로그아웃</button>}
      </header>
      {isMember && cur && (
        <div className="stagebar">
          <ol className="steps" aria-label="제작 단계">
            {STAGES.map(s => (
              <li key={s.no} className={s === cur ? 'cur' : s.no < cur.no ? 'past' : ''}>
                <ItemLink item={s.items[0]} cur={false} aria-current={s === cur ? 'step' : undefined}>
                  <span className="no">{s.no}</span><span className="t">{s.title}</span>
                </ItemLink>
              </li>
            ))}
          </ol>
          <div className="subtabs" role="tablist" aria-label={`${cur.title} 기능`}>
            {cur.items.map(i => (
              <ItemLink key={i.slug} item={i} cur={i.slug === slug} role="tab" aria-selected={i.slug === slug}>{i.name}</ItemLink>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
