-- 资料库、通讯录。对标案序公开的分类和项目角色，不是其数据。

create table if not exists library_items (
  id text primary key,
  kind text not null,
  code text not null default '',
  title text not null,
  status text not null,
  replaced_by text not null default '',
  note text not null default ''
);

create table if not exists project_library (
  project_id text not null,
  item_id text not null,
  primary key (project_id, item_id)
);

create table if not exists contacts (
  id text primary key,
  name text not null,
  org text not null,
  phone text not null default ''
);

create table if not exists project_contacts (
  project_id text not null,
  contact_id text not null,
  role text not null,
  primary key (project_id, contact_id, role)
);
