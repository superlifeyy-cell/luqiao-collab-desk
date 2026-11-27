-- 路桥工程协作台首版。日期与时间用 text，避免驱动把 timestamptz 变成不可序列化的对象。

create table if not exists projects (
  id text primary key,
  code text not null,
  name text not null,
  phase text not null,
  owner_name text not null,
  root_key text not null,
  ledger_id text not null default '',
  revision integer not null default 1,
  dir_note text not null default '',
  updated_at text not null
);

create table if not exists project_access (
  project_id text not null,
  actor_id text not null,
  access text not null,
  primary key (project_id, actor_id)
);

create table if not exists todos (
  id text primary key,
  project_id text not null,
  title text not null,
  owner_name text not null,
  due_on text not null,
  status text not null,
  review_id text not null default '',
  created_at text not null
);

create table if not exists files (
  id text primary key,
  project_id text not null,
  rel_path text not null,
  name text not null,
  ext text not null,
  size_bytes integer not null,
  mtime text not null,
  available boolean not null default true,
  unique (project_id, rel_path)
);

create table if not exists topics (
  id text primary key,
  project_id text not null,
  parent_id text,
  name text not null,
  sort_order integer not null,
  note text not null default ''
);

create table if not exists topic_files (
  topic_id text not null,
  file_id text not null,
  primary key (topic_id, file_id)
);

create table if not exists deliverable_groups (
  id text primary key,
  project_id text not null,
  discipline text not null,
  name text not null,
  current_version_id text,
  delivery_version_id text,
  revision integer not null default 1
);

create table if not exists versions (
  id text primary key,
  group_id text not null,
  label text not null,
  title text not null,
  received_on text not null,
  signed_on text,
  note text not null default '',
  sort_order integer not null
);

create table if not exists version_files (
  version_id text not null,
  file_id text not null,
  primary key (version_id, file_id)
);

create table if not exists reviews (
  id text primary key,
  project_id text not null,
  kind text not null,
  held_on text not null,
  conclusion text not null,
  version_id text,
  people text not null default ''
);

create table if not exists review_comments (
  id text primary key,
  review_id text not null,
  discipline text not null,
  stake text not null,
  title text not null,
  opinion text not null,
  source_note text not null,
  source_file_id text,
  reply text not null default '',
  revision_version_id text,
  revision_file_id text,
  check_result text not null default '',
  check_on text,
  checker text not null default '',
  updated_by text not null default '',
  updated_at text not null default '',
  revision integer not null default 1
);

create table if not exists settings (
  key text primary key,
  value text not null
);

create index if not exists files_project_idx on files (project_id);
create index if not exists todos_project_idx on todos (project_id);
create index if not exists topics_project_idx on topics (project_id);
