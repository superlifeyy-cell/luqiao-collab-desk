-- 子项目、进度、知识笔记、审查阶段。字段放在侧表，避免改动已有项目行。

create table if not exists project_meta (
  project_id text primary key,
  progress text not null default '',
  negotiate text not null default '',
  deadline text not null default '',
  place text not null default '',
  pinned integer not null default 0,
  parent_id text not null default '',
  color text not null default '',
  client_name text not null default '',
  started_on text not null default ''
);

create table if not exists knowledge_notes (
  id text primary key,
  project_id text not null default '',
  title text not null,
  body text not null,
  revision integer not null default 1,
  updated_at text not null
);

create table if not exists review_stages (
  id text primary key,
  name text not null,
  sort_order integer not null
);

create table if not exists topic_flags (
  topic_id text primary key,
  is_public integer not null default 0
);

create table if not exists review_meta (
  review_id text primary key,
  place text not null default ''
);
