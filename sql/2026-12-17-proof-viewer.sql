-- 확인본 넘겨 보기: 표 proofs·proof_links, 비공개 저장소 proof-pages, 판 번호 트리거.
-- 운영 적용: controller가 사용자 승인 후 apply_migration(이름 `proof_viewer`).
-- 추가만 한다(기존 표·열 삭제 없음). anon(익명)에게는 표·저장소 권한을 주지 않는다.
begin;

create table if not exists public.proofs (
  id bigint generated always as identity primary key,
  book_id uuid not null references public.books(id) on delete cascade,
  version int not null,
  label text not null,
  kind text not null check (kind in ('인쇄용','e-book','기타')),
  status text not null default '만드는 중' check (status in ('만드는 중','완료')),
  pages int check (pages is null or pages > 0),
  page_w int,
  page_h int,
  bytes bigint,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (book_id, version)
);

create table if not exists public.proof_links (
  id bigint generated always as identity primary key,
  proof_id bigint not null references public.proofs(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  note text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);

-- 판 번호는 DB가 매긴다(클라이언트가 넣은 version은 무시). 같은 책의 동시 삽입은 잠금으로 줄 세운다.
-- 만든 사람은 항상 지금 로그인한 사람. 고친 뒤에도 책·판 번호·만든 사람·만든 때는 바뀌지 않고,
-- 완료된 확인본은 '만드는 중'으로 되돌릴 수 없다(관리자도 예외 없음).
create or replace function public.proofs_guard() returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    perform pg_advisory_xact_lock(hashtext(new.book_id::text));
    select coalesce(max(version), 0) + 1 into new.version
      from public.proofs where book_id = new.book_id;
    new.created_by := auth.uid();
  else
    new.book_id := old.book_id;
    new.version := old.version;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    if old.status = '완료' and new.status = '만드는 중' then
      raise exception '완료된 확인본은 만드는 중으로 되돌릴 수 없습니다.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists proofs_set_version on public.proofs;
drop trigger if exists proofs_guard on public.proofs;
create trigger proofs_guard before insert or update on public.proofs
  for each row execute function public.proofs_guard();
drop function if exists public.proofs_set_version();

-- 링크: proof_id·token_hash·만든 사람·만든 때·기한은 고정. 거둠은 되돌릴 수 없고 메모만 바꿀 수 있다.
create or replace function public.proof_links_guard() returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
  else
    new.proof_id := old.proof_id;
    new.token_hash := old.token_hash;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    new.expires_at := old.expires_at;
    if old.revoked_at is not null then
      new.revoked_at := old.revoked_at;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists proof_links_guard on public.proof_links;
create trigger proof_links_guard before insert or update on public.proof_links
  for each row execute function public.proof_links_guard();

alter table public.proofs enable row level security;
alter table public.proof_links enable row level security;

drop policy if exists proofs_read on public.proofs;
create policy proofs_read on public.proofs for select using (is_member());
drop policy if exists proofs_ins on public.proofs;
create policy proofs_ins on public.proofs for insert with check (is_member());
drop policy if exists proofs_upd on public.proofs;
create policy proofs_upd on public.proofs for update using (is_member()) with check (is_member());
drop policy if exists proofs_del on public.proofs;
create policy proofs_del on public.proofs for delete
  using (is_admin() or (status = '만드는 중' and created_by = auth.uid()));

drop policy if exists proof_links_read on public.proof_links;
create policy proof_links_read on public.proof_links for select using (is_member());
drop policy if exists proof_links_ins on public.proof_links;
create policy proof_links_ins on public.proof_links for insert with check (is_member());
drop policy if exists proof_links_upd on public.proof_links;
create policy proof_links_upd on public.proof_links for update using (is_member()) with check (is_member());
drop policy if exists proof_links_del on public.proof_links;
create policy proof_links_del on public.proof_links for delete using (is_admin());

grant select, insert, update, delete on public.proofs to authenticated;
grant select, insert, update, delete on public.proof_links to authenticated;
revoke all on public.proofs, public.proof_links from anon;

-- 비공개 저장소: 사진(JPEG) 한 장 10MB까지.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('proof-pages', 'proof-pages', false, 10485760, array['image/jpeg'])
on conflict (id) do nothing;

drop policy if exists proof_pages_read on storage.objects;
create policy proof_pages_read on storage.objects for select
  using (bucket_id = 'proof-pages' and is_member());
drop policy if exists proof_pages_ins on storage.objects;
create policy proof_pages_ins on storage.objects for insert
  with check (bucket_id = 'proof-pages' and is_member());
drop policy if exists proof_pages_upd on storage.objects;
create policy proof_pages_upd on storage.objects for update
  using (bucket_id = 'proof-pages' and is_member())
  with check (bucket_id = 'proof-pages' and is_member());
drop policy if exists proof_pages_del on storage.objects;
create policy proof_pages_del on storage.objects for delete
  using (bucket_id = 'proof-pages' and (is_admin() or owner = auth.uid()));

commit;
