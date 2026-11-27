-- 待办可以挂到某一条审查意见上。侧表，避免改动已有待办行。

create table if not exists todo_links (
  todo_id text primary key,
  comment_id text not null default ''
);
