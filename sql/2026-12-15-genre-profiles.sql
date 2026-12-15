-- 분야 프로필(1단계): 학문 분야 표 추가 + books 열 추가 + 기존 세 권 값 채움.
-- 추가만 한다(기존 표·열 삭제 없음). 다시 실행해도 안전하다
-- (if not exists / on conflict do nothing / 값이 비어 있는 곳만 채움).
begin;

create table if not exists subject_fields (
  id text primary key,
  name text not null,
  medical_terms boolean not null default false,
  sort int not null default 0,
  active boolean not null default true
);

alter table subject_fields enable row level security;

drop policy if exists sf_read on subject_fields;
create policy sf_read on subject_fields for select using (is_member());
drop policy if exists sf_admin_insert on subject_fields;
create policy sf_admin_insert on subject_fields for insert with check (is_admin());
drop policy if exists sf_admin_update on subject_fields;
create policy sf_admin_update on subject_fields for update using (is_admin()) with check (is_admin());
-- DELETE 정책은 만들지 않는다.

grant select, insert, update on subject_fields to authenticated;

insert into subject_fields (id, name, medical_terms, sort) values
  ('medicine', '의학', true, 10),
  ('health', '보건', true, 20),
  ('nursing', '간호', true, 30),
  ('natural_science', '자연과학', false, 40),
  ('animal_health', '동물보건', false, 50),
  ('veterinary', '수의학', false, 60),
  ('emergency_rescue', '응급구조학', true, 70),
  ('physical_therapy', '물리치료', true, 80),
  ('occupational_therapy', '작업치료', true, 90),
  ('clinical_pathology', '임상병리', true, 100),
  ('dental_hygiene', '치위생', true, 110)
on conflict (id) do nothing;

alter table books add column if not exists book_kind text;
alter table books add column if not exists subject_field text references subject_fields(id);
alter table books add column if not exists language text not null default 'ko';
alter table books add column if not exists author_line text;
alter table books add column if not exists isbn text;
alter table books add column if not exists pod jsonb not null
  default '{"paper_mm":0.1,"bleed_mm":3,"color":"mono","binding":"perfect","pad_unit":2}'::jsonb;
alter table books add column if not exists cover jsonb not null default '{}'::jsonb;
alter table books add column if not exists colophon jsonb not null default '{}'::jsonb;

alter table books drop constraint if exists books_book_kind_check;
alter table books add constraint books_book_kind_check
  check (book_kind is null or book_kind in ('professional','textbook','essay','general','practical'));
alter table books drop constraint if exists books_language_check;
alter table books add constraint books_language_check
  check (language in ('ko','en'));

-- 기존 세 권: 종류가 비어 있는 경우에만 채운다(이후 수정값을 덮어쓰지 않음).
update books set book_kind = 'professional', subject_field = 'medicine', language = 'ko'
  where book_kind is null and title like '안면마비%';
update books set book_kind = 'textbook', subject_field = 'medicine', language = 'ko'
  where book_kind is null and title = '사람해부학';
update books set book_kind = 'general', subject_field = 'medicine', language = 'en'
  where book_kind is null and title like 'Passing the Torch%';

commit;
