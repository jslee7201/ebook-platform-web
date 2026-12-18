-- 중요 장 가장자리 색띠 설정. 운영 적용: controller가 사용자 승인 후 apply_migration(이름 key_chapters).
alter table public.book_layouts add column if not exists key_chapters jsonb not null default '[]'::jsonb;
