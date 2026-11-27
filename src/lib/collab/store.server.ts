import { createHash, randomUUID } from "node:crypto";
import { existsSync, readFileSync, renameSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { dbSource, getPglite, getSql, type Sql } from "@/lib/db";
import type {
  Actor,
  AgendaItem,
  Candidate,
  Caps,
  Comment,
  Contact,
  FileRow,
  Group,
  LibraryItem,
  Person,
  Project,
  ProjectBundle,
  ProjectCard,
  ProjectMeta,
  KnowledgeNote,
  Review,
  Session,
  Todo,
  Topic,
  Version,
  Workbench,
} from "@/lib/collab/types";
import {
  ensureDemoFiles,
  fileAbs,
  listFiles,
  writeProbeFile,
} from "../../../scripts/demo-pdf.mjs";

const SNAPSHOT = join(process.cwd(), "data", "collab-snapshot.json");

export const ACTORS: Actor[] = [
  { id: "chen", name: "陈衡", role: "member", title: "项目负责人" },
  { id: "zhou", name: "周岚", role: "reviewer", title: "审查工程师" },
  { id: "guest", name: "赵访", role: "guest", title: "未分配人员" },
  { id: "lin", name: "林管", role: "admin", title: "系统管理员" },
];

type Query = (text: string, params?: unknown[]) => Promise<Record<string, unknown>[]>;

type Access = "member" | "reviewer" | "admin";

const TABLES = [
  "projects",
  "project_access",
  "todos",
  "todo_links",
  "files",
  "topics",
  "topic_files",
  "deliverable_groups",
  "versions",
  "version_files",
  "reviews",
  "review_comments",
  "settings",
  "library_items",
  "project_library",
  "contacts",
  "project_contacts",
  "project_meta",
  "knowledge_notes",
  "review_stages",
  "topic_flags",
  "review_meta",
] as const;

const COLUMNS: Record<(typeof TABLES)[number], string[]> = {
  projects: ["id", "code", "name", "phase", "owner_name", "root_key", "ledger_id", "revision", "dir_note", "updated_at"],
  project_access: ["project_id", "actor_id", "access"],
  todos: ["id", "project_id", "title", "owner_name", "due_on", "status", "review_id", "created_at"],
  todo_links: ["todo_id", "comment_id"],
  files: ["id", "project_id", "rel_path", "name", "ext", "size_bytes", "mtime", "available"],
  topics: ["id", "project_id", "parent_id", "name", "sort_order", "note"],
  topic_files: ["topic_id", "file_id"],
  deliverable_groups: ["id", "project_id", "discipline", "name", "current_version_id", "delivery_version_id", "revision"],
  versions: ["id", "group_id", "label", "title", "received_on", "signed_on", "note", "sort_order"],
  version_files: ["version_id", "file_id"],
  reviews: ["id", "project_id", "kind", "held_on", "conclusion", "version_id", "people"],
  review_comments: [
    "id", "review_id", "discipline", "stake", "title", "opinion", "source_note", "source_file_id",
    "reply", "revision_version_id", "revision_file_id", "check_result", "check_on", "checker",
    "updated_by", "updated_at", "revision",
  ],
  settings: ["key", "value"],
  library_items: ["id", "kind", "code", "title", "status", "replaced_by", "note"],
  project_library: ["project_id", "item_id"],
  contacts: ["id", "name", "org", "phone"],
  project_contacts: ["project_id", "contact_id", "role"],
  project_meta: ["project_id", "progress", "negotiate", "deadline", "place", "pinned", "parent_id", "color", "client_name", "started_on"],
  knowledge_notes: ["id", "project_id", "title", "body", "revision", "updated_at"],
  review_stages: ["id", "name", "sort_order"],
  topic_flags: ["topic_id", "is_public"],
  review_meta: ["review_id", "place"],
};

function actorById(id: string | undefined): Actor {
  return ACTORS.find((actor) => actor.id === id) ?? ACTORS[0]!;
}

export function fileIdFor(projectId: string, rel: string): string {
  return `f_${createHash("sha1").update(`${projectId}\0${rel}`).digest("hex").slice(0, 12)}`;
}

function nowIso(): string {
  return new Date().toISOString();
}

function text(value: unknown): string {
  return typeof value === "string" ? value : value == null ? "" : String(value);
}

function textOrNull(value: unknown): string | null {
  if (value == null) return null;
  const s = String(value);
  return s.length ? s : null;
}

function flag(value: unknown): boolean {
  return value === true || value === "t" || value === "true" || value === 1;
}

function num(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}

async function query<T extends Record<string, unknown>>(textSql: string, params: unknown[] = []): Promise<T[]> {
  const sql: Sql = await getSql();
  return sql.query<T>(textSql, params);
}

async function tx<T>(fn: (run: Query) => Promise<T>): Promise<T> {
  if (dbSource === "pglite") {
    const pg = await getPglite();
    return pg.transaction(async (client) => {
      const run: Query = async (sqlText, params = []) => {
        const res = await client.query<Record<string, unknown>>(sqlText, params);
        return res.rows;
      };
      return fn(run);
    });
  }
  const sql = await getSql();
  return fn((sqlText, params = []) => sql.query(sqlText, params));
}

let bootPromise: Promise<void> | null = null;

export function ready(): Promise<void> {
  bootPromise ??= boot().catch((err: unknown) => {
    bootPromise = null;
    throw err;
  });
  return bootPromise;
}

async function boot(): Promise<void> {
  await getSql();
  await ensureDemoFiles();
  const count = await query<{ n: number }>("select count(*)::int as n from projects");
  if (num(count[0]?.n) === 0) {
    const snap = await readSnapshot();
    if (snap) await restore(snap);
    const again = await query<{ n: number }>("select count(*)::int as n from projects");
    if (num(again[0]?.n) === 0) {
      await seed();
      await dump();
    }
  }
  await ensureExtras();
}

async function currentActor(): Promise<Actor> {
  const { getCookie, setCookie } = await import("@tanstack/react-start/server");
  let id = getCookie("lq_actor");
  if (!id || !ACTORS.some((actor) => actor.id === id)) {
    id = "chen";
    setCookie("lq_actor", id, cookieOptions());
  }
  return actorById(id);
}

function cookieOptions() {
  return { path: "/", sameSite: "lax" as const, httpOnly: true, maxAge: 60 * 60 * 24 * 30 };
}

export async function getSession(): Promise<Session> {
  await ready();
  const actor = await currentActor();
  return { actor, actors: ACTORS };
}

export async function setSession(actorId: string): Promise<Session> {
  await ready();
  if (!ACTORS.some((actor) => actor.id === actorId)) throw new Error("未知演示身份");
  const { setCookie } = await import("@tanstack/react-start/server");
  setCookie("lq_actor", actorId, cookieOptions());
  return { actor: actorById(actorId), actors: ACTORS };
}

export function actorFromCookieHeader(header: string | null): Actor {
  if (!header) return actorById("chen");
  const parts = header.split(/;\s*/);
  for (const part of parts) {
    const eq = part.indexOf("=");
    if (eq > 0 && part.slice(0, eq) === "lq_actor") {
      return actorById(decodeURIComponent(part.slice(eq + 1)));
    }
  }
  return actorById("chen");
}

async function isOffline(): Promise<boolean> {
  const rows = await query<{ value: string }>("select value from settings where key = 'nas_offline'");
  return rows[0]?.value === "1";
}

async function accessFor(actor: Actor, projectId: string): Promise<Access | null> {
  if (actor.role === "guest") return null;
  if (actor.role === "admin") return "admin";
  const rows = await query<{ access: string }>(
    "select access from project_access where project_id = $1 and actor_id = $2",
    [projectId, actor.id],
  );
  const access = rows[0]?.access;
  if (access === "member" || access === "reviewer" || access === "admin") return access;
  return null;
}

function capsFor(access: Access | null): Caps {
  return {
    editMaterials: access === "member" || access === "admin",
    review: access === "reviewer" || access === "admin",
    mark: access === "member" || access === "admin",
    admin: access === "admin",
  };
}

function deny(actor: Actor, message: string): ProjectBundle {
  return {
    denied: true,
    message,
    actor,
    caps: capsFor(null),
    project: null,
    files: [],
    topics: [],
    links: [],
    groups: [],
    versions: [],
    versionFiles: [],
    reviews: [],
    comments: [],
    todos: [],
    people: [],
    candidates: [],
    library: [],
    contacts: [],
    meta: emptyMeta(),
    children: [],
    sharedTopics: [],
    stages: [],
    nasOffline: false,
  };
}

function mapProject(row: Record<string, unknown>): Project {
  return {
    id: text(row.id),
    code: text(row.code),
    name: text(row.name),
    phase: text(row.phase),
    ownerName: text(row.owner_name),
    rootKey: text(row.root_key),
    ledgerId: text(row.ledger_id),
    revision: num(row.revision),
    dirNote: text(row.dir_note),
    updatedAt: text(row.updated_at),
  };
}

function mapFile(row: Record<string, unknown>): FileRow {
  return {
    id: text(row.id),
    projectId: text(row.project_id),
    relPath: text(row.rel_path),
    name: text(row.name),
    ext: text(row.ext),
    sizeBytes: num(row.size_bytes),
    mtime: text(row.mtime),
    available: flag(row.available),
  };
}

function mapTopic(row: Record<string, unknown>): Topic {
  return {
    id: text(row.id),
    projectId: text(row.project_id),
    parentId: textOrNull(row.parent_id),
    name: text(row.name),
    sortOrder: num(row.sort_order),
    note: text(row.note),
    isPublic: flag(row.is_public),
  };
}

function mapGroup(row: Record<string, unknown>, versions: Version[]): Group {
  const mine = versions.filter((version) => version.groupId === text(row.id));
  return {
    id: text(row.id),
    projectId: text(row.project_id),
    discipline: text(row.discipline),
    name: text(row.name),
    currentVersionId: textOrNull(row.current_version_id),
    deliveryVersionId: textOrNull(row.delivery_version_id),
    latestVersionId: latestVersionId(mine),
    revision: num(row.revision),
  };
}

function mapVersion(row: Record<string, unknown>): Version {
  return {
    id: text(row.id),
    groupId: text(row.group_id),
    label: text(row.label),
    title: text(row.title),
    receivedOn: text(row.received_on),
    signedOn: textOrNull(row.signed_on),
    note: text(row.note),
    sortOrder: num(row.sort_order),
  };
}

function mapReview(row: Record<string, unknown>): Review {
  return {
    id: text(row.id),
    projectId: text(row.project_id),
    kind: text(row.kind),
    heldOn: text(row.held_on),
    conclusion: text(row.conclusion),
    versionId: textOrNull(row.version_id),
    people: text(row.people),
    place: text(row.place),
  };
}

function mapComment(row: Record<string, unknown>): Comment {
  return {
    id: text(row.id),
    reviewId: text(row.review_id),
    discipline: text(row.discipline),
    stake: text(row.stake),
    title: text(row.title),
    opinion: text(row.opinion),
    sourceNote: text(row.source_note),
    sourceFileId: textOrNull(row.source_file_id),
    reply: text(row.reply),
    revisionVersionId: textOrNull(row.revision_version_id),
    revisionFileId: textOrNull(row.revision_file_id),
    checkResult: text(row.check_result),
    checkOn: textOrNull(row.check_on),
    checker: text(row.checker),
    updatedBy: text(row.updated_by),
    updatedAt: text(row.updated_at),
    revision: num(row.revision),
  };
}

function mapTodo(row: Record<string, unknown>): Todo {
  const status = text(row.status) === "done" ? "done" : "open";
  return {
    id: text(row.id),
    projectId: text(row.project_id),
    title: text(row.title),
    ownerName: text(row.owner_name),
    dueOn: text(row.due_on),
    status,
    reviewId: text(row.review_id),
    commentId: text(row.comment_id),
    createdAt: text(row.created_at),
  };
}

function latestVersionId(versions: Version[]): string | null {
  if (!versions.length) return null;
  const sorted = [...versions].sort((a, b) => {
    if (a.receivedOn !== b.receivedOn) return a.receivedOn < b.receivedOn ? 1 : -1;
    return b.sortOrder - a.sortOrder;
  });
  return sorted[0]?.id ?? null;
}

async function projectIdsFor(actor: Actor): Promise<string[] | "all"> {
  if (actor.role === "guest") return [];
  if (actor.role === "admin") return "all";
  const rows = await query<{ project_id: string }>(
    "select project_id from project_access where actor_id = $1",
    [actor.id],
  );
  return rows.map((row) => row.project_id);
}

function peopleFor(projectId: string, accessRows: Record<string, unknown>[]): Person[] {
  return accessRows
    .filter((row) => text(row.project_id) === projectId)
    .map((row) => {
      const actor = actorById(text(row.actor_id));
      const access = text(row.access);
      const title = access === "reviewer" ? "审查人员" : access === "admin" ? "管理员" : actor.title;
      return { name: actor.name, title, access };
    });
}

export async function getProject(projectId: string): Promise<ProjectBundle> {
  await ready();
  const actor = await currentActor();
  const access = await accessFor(actor, projectId);
  if (!access) return deny(actor, "当前身份无权查看该项目");
  const projects = await query("select * from projects where id = $1", [projectId]);
  const projectRow = projects[0];
  if (!projectRow) return deny(actor, "项目不存在或无权查看");
  const [files, topics, links, groupRows, versionRows, versionFiles, reviews, comments, todos, accessRows, libraryRows, contactRows] =
    await Promise.all([
      query("select * from files where project_id = $1 order by rel_path", [projectId]),
      query(
        `select t.*, coalesce(f.is_public, 0) as is_public
         from topics t
         left join topic_flags f on f.topic_id = t.id
         where t.project_id = $1
         order by t.sort_order, t.name`,
        [projectId],
      ),
      query(
        `select tf.topic_id, tf.file_id
         from topic_files tf
         join topics t on t.id = tf.topic_id
         where t.project_id = $1`,
        [projectId],
      ),
      query("select * from deliverable_groups where project_id = $1 order by discipline, name", [projectId]),
      query(
        `select v.* from versions v
         join deliverable_groups g on g.id = v.group_id
         where g.project_id = $1
         order by v.sort_order`,
        [projectId],
      ),
      query(
        `select vf.version_id, vf.file_id
         from version_files vf
         join versions v on v.id = vf.version_id
         join deliverable_groups g on g.id = v.group_id
         where g.project_id = $1`,
        [projectId],
      ),
      query(
        `select r.*, coalesce(m.place, '') as place
         from reviews r
         left join review_meta m on m.review_id = r.id
         where r.project_id = $1
         order by r.held_on`,
        [projectId],
      ),
      query(
        `select c.* from review_comments c
         join reviews r on r.id = c.review_id
         where r.project_id = $1
         order by c.stake`,
        [projectId],
      ),
      query(
        `select t.*, coalesce(l.comment_id, '') as comment_id
         from todos t
         left join todo_links l on l.todo_id = t.id
         where t.project_id = $1
         order by t.due_on`,
        [projectId],
      ),
      query("select * from project_access where project_id = $1", [projectId]),
      query(
        `select i.*, case when pl.item_id is null then false else true end as cited
         from library_items i
         left join project_library pl on pl.item_id = i.id and pl.project_id = $1
         order by i.kind, i.code`,
        [projectId],
      ),
      query(
        `select c.*, pc.role
         from project_contacts pc
         join contacts c on c.id = pc.contact_id
         where pc.project_id = $1
         order by c.name`,
        [projectId],
      ),
    ]);
  const versions = versionRows.map(mapVersion);
  const fileDtos = files.map(mapFile);
  const meta = await loadMeta(projectId);
  const children = await query(
    `select p.id, p.name, p.phase from projects p
     join project_meta m on m.project_id = p.id
     where m.parent_id = $1 order by p.code`,
    [projectId],
  );
  const sharedTopics = meta.parentId
    ? await query(
        `select t.name, t.note
         from topics t
         join topic_flags f on f.topic_id = t.id and f.is_public = 1
         where t.project_id = $1
         order by t.sort_order, t.name`,
        [meta.parentId],
      )
    : [];
  const stageRows = await query("select name from review_stages order by sort_order, name");
  return {
    denied: false,
    message: "",
    actor,
    caps: capsFor(access),
    project: mapProject(projectRow),
    files: fileDtos,
    topics: topics.map(mapTopic),
    links: links.map((row) => ({ topicId: text(row.topic_id), fileId: text(row.file_id) })),
    groups: groupRows.map((row) => mapGroup(row, versions)),
    versions,
    versionFiles: versionFiles.map((row) => ({ versionId: text(row.version_id), fileId: text(row.file_id) })),
    reviews: reviews.map(mapReview),
    comments: comments.map(mapComment),
    todos: todos.map(mapTodo),
    people: peopleFor(projectId, accessRows),
    candidates: candidatesFor(fileDtos, versionFiles.map((row) => text(row.file_id))),
    library: libraryRows.map(mapLibrary),
    contacts: contactRows.map((row) => ({ ...mapContact(row), role: text(row.role) })),
    meta,
    children: children.map((row) => ({ id: text(row.id), name: text(row.name), phase: text(row.phase) })),
    sharedTopics: sharedTopics.map((row) => ({ name: text(row.name), note: text(row.note) })),
    stages: stageRows.map((row) => text(row.name)),
    nasOffline: await isOffline(),
  };
}

function candidatesFor(files: FileRow[], groupedFileIds: string[]): Candidate[] {
  const used = new Set(groupedFileIds);
  const free = files.filter((file) => file.available && !used.has(file.id));
  const buckets = new Map<string, { name: string; discipline: string; fileIds: string[] }>();
  for (const file of free) {
    const stem = file.name.replace(/\.[^.]+$/, "").replace(/_(初稿|修改稿|送审稿|正式稿)$/, "");
    if (!stem || stem === file.name) continue;
    const discipline = file.relPath.includes("测量") ? "测量" : file.relPath.includes("桥") ? "桥涵" : "综合";
    const key = `${discipline}:${stem}`;
    const bucket = buckets.get(key) ?? { name: stem, discipline, fileIds: [] };
    bucket.fileIds.push(file.id);
    buckets.set(key, bucket);
  }
  return [...buckets.entries()]
    .filter(([, bucket]) => bucket.fileIds.length >= 2)
    .map(([key, bucket]) => ({ key, ...bucket }));
}

async function cardsFor(actor: Actor): Promise<ProjectCard[]> {
  const scope = await projectIdsFor(actor);
  if (Array.isArray(scope) && scope.length === 0) return [];
  const projects = await query("select * from projects order by code");
  const todos = await query("select * from todos where status = 'open' order by due_on");
  const reviews = await query("select * from reviews order by held_on desc");
  const metas = await query("select * from project_meta");
  const visible = projects.filter((row) => scope === "all" || scope.includes(text(row.id)));
  return visible
    .map((row) => {
      const id = text(row.id);
      const meta = metas.find((item) => text(item.project_id) === id);
      const parent = projects.find((item) => text(item.id) === text(meta?.parent_id));
      const next = todos.map(mapTodo).find((todo) => todo.projectId === id);
      const review = reviews.map(mapReview).find((item) => item.projectId === id);
      return {
        id,
        code: text(row.code),
        name: text(row.name),
        phase: text(row.phase),
        ownerName: text(row.owner_name),
        nextNode: next?.title ?? "未排节点",
        nextDate: next?.dueOn ?? "",
        reviewRound: review ? `${review.kind} · ${review.conclusion}` : "尚无审查",
        progress: text(meta?.progress),
        deadline: text(meta?.deadline),
        place: text(meta?.place),
        pinned: flag(meta?.pinned),
        parentName: parent ? text(parent.name) : "",
        color: text(meta?.color),
        client: text(meta?.client_name),
        negotiate: text(meta?.negotiate),
        startedOn: text(meta?.started_on),
      };
    })
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.code.localeCompare(b.code));
}

export async function listProjects(): Promise<{ actor: Actor; projects: ProjectCard[]; nasOffline: boolean }> {
  await ready();
  const actor = await currentActor();
  return { actor, projects: await cardsFor(actor), nasOffline: await isOffline() };
}

export async function getWorkbench(): Promise<Workbench> {
  await ready();
  const actor = await currentActor();
  const projects = await cardsFor(actor);
  const ids = projects.map((project) => project.id);
  if (!ids.length) {
    return {
      actor,
      caps: capsFor(actor.role === "admin" ? "admin" : null),
      projects: [],
      todos: [],
      pendingComments: [],
      agenda: [],
      nasOffline: await isOffline(),
    };
  }
  const todos = await query(
    `select t.*, p.name as project_name, coalesce(l.comment_id, '') as comment_id
     from todos t
     join projects p on p.id = t.project_id
     left join todo_links l on l.todo_id = t.id
     where t.project_id in (${ids.map((_, index) => `$${index + 1}`).join(",")})
     order by t.due_on`,
    ids,
  );
  const comments = await query(
    `select c.*, r.project_id, r.kind as review_kind, p.name as project_name
     from review_comments c
     join reviews r on r.id = c.review_id
     join projects p on p.id = r.project_id
     where r.project_id in (${ids.map((_, index) => `$${index + 1}`).join(",")}) and c.check_result = ''
     order by r.held_on`,
    ids,
  );
  const reviews = await query(
    `select r.*, p.name as project_name
     from reviews r join projects p on p.id = r.project_id
     where r.project_id in (${ids.map((_, index) => `$${index + 1}`).join(",")})
     order by r.held_on`,
    ids,
  );
  const agenda: AgendaItem[] = [
    ...todos.map((row) => ({
      id: `todo-${text(row.id)}`,
      date: text(row.due_on),
      kind: "todo" as const,
      title: text(row.title),
      projectId: text(row.project_id),
      projectName: text(row.project_name),
      reviewId: text(row.review_id),
      todoId: text(row.id),
      commentId: text(row.comment_id),
      done: text(row.status) === "done",
    })),
    ...reviews.map((row) => ({
      id: `review-${text(row.id)}`,
      date: text(row.held_on),
      kind: "review" as const,
      title: `${text(row.kind)} · ${text(row.conclusion)}`,
      projectId: text(row.project_id),
      projectName: text(row.project_name),
      reviewId: text(row.id),
      todoId: "",
      commentId: "",
      done: false,
    })),
    ...projects
      .filter((project) => project.deadline)
      .map((project) => ({
        id: `deadline-${project.id}`,
        date: project.deadline,
        kind: "deadline" as const,
        title: `项目截止 · ${project.name}`,
        projectId: project.id,
        projectName: project.name,
        reviewId: "",
        todoId: "",
        commentId: "",
        done: false,
      })),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title, "zh"));
  return {
    actor,
    caps: capsFor(actor.role === "admin" ? "admin" : actor.role === "reviewer" ? "reviewer" : actor.role === "member" ? "member" : null),
    projects,
    todos: todos.map((row) => ({ ...mapTodo(row), projectName: text(row.project_name) })),
    pendingComments: comments.map((row) => ({
      ...mapComment(row),
      projectId: text(row.project_id),
      projectName: text(row.project_name),
      reviewKind: text(row.review_kind),
    })),
    agenda,
    nasOffline: await isOffline(),
  };
}

export async function getAgenda(): Promise<{ actor: Actor; projects: ProjectCard[]; agenda: AgendaItem[]; nasOffline: boolean }> {
  const board = await getWorkbench();
  return { actor: board.actor, projects: board.projects, agenda: board.agenda, nasOffline: board.nasOffline };
}

async function mustSee(actor: Actor, projectId: string): Promise<Access> {
  const access = await accessFor(actor, projectId);
  if (!access) throw new Error("当前身份无权查看该项目");
  return access;
}

async function mustEdit(actor: Actor, projectId: string): Promise<void> {
  const access = await mustSee(actor, projectId);
  if (access !== "member" && access !== "admin") throw new Error("当前身份不能修改项目资料");
}

async function mustMark(actor: Actor, projectId: string): Promise<void> {
  const access = await mustSee(actor, projectId);
  if (access !== "member" && access !== "admin") throw new Error("只有项目负责人可以指定送审版或交付版");
}

export async function refreshDirectory(projectId: string): Promise<{ ok: boolean; message: string }> {
  await ready();
  const actor = await currentActor();
  await mustSee(actor, projectId);
  const projects = await query("select * from projects where id = $1", [projectId]);
  const project = projects[0];
  if (!project) throw new Error("项目不存在");
  const offline = await isOffline();
  if (offline) {
    const message = "共享目录暂时无法访问，已保留原有索引。";
    await query("update projects set dir_note = $1, updated_at = $2 where id = $3", [message, nowIso(), projectId]);
    await dump();
    return { ok: false, message };
  }
  let entries: ReturnType<typeof listFiles>;
  try {
    entries = listFiles(text(project.root_key));
  } catch {
    const message = "本次刷新失败，已保留原有索引。";
    await query("update projects set dir_note = $1, updated_at = $2 where id = $3", [message, nowIso(), projectId]);
    await dump();
    return { ok: false, message };
  }
  const existing = await query("select * from files where project_id = $1", [projectId]);
  const seen = new Set<string>();
  await tx(async (run) => {
    for (const ent of entries) {
      seen.add(ent.rel);
      const id = fileIdFor(projectId, ent.rel);
      const prev = existing.find((row) => text(row.rel_path) === ent.rel);
      if (!prev) {
        await run(
          `insert into files (id, project_id, rel_path, name, ext, size_bytes, mtime, available)
           values ($1,$2,$3,$4,$5,$6,$7,true)
           on conflict (project_id, rel_path) do update
           set name = excluded.name, ext = excluded.ext, size_bytes = excluded.size_bytes,
               mtime = excluded.mtime, available = true`,
          [id, projectId, ent.rel, ent.name, ent.ext, ent.size, ent.mtime],
        );
      } else {
        await run(
          `update files set name = $1, ext = $2, size_bytes = $3, mtime = $4, available = true where id = $5`,
          [ent.name, ent.ext, ent.size, ent.mtime, text(prev.id)],
        );
      }
    }
    for (const prev of existing) {
      if (!seen.has(text(prev.rel_path)) && flag(prev.available)) {
        await run("update files set available = false where id = $1", [text(prev.id)]);
      }
    }
    await run("update projects set dir_note = '', updated_at = $1 where id = $2", [nowIso(), projectId]);
  });
  await dump();
  return { ok: true, message: `已刷新，读到 ${entries.length} 个文件。` };
}

export async function addTopic(projectId: string, name: string): Promise<void> {
  await ready();
  const actor = await currentActor();
  await mustEdit(actor, projectId);
  const trimmed = name.trim();
  if (!trimmed) throw new Error("请填写主题名称");
  const sortRows = await query<{ n: number }>("select coalesce(max(sort_order), 0)::int as n from topics where project_id = $1", [projectId]);
  await query(
    `insert into topics (id, project_id, parent_id, name, sort_order, note) values ($1,$2,null,$3,$4,'')`,
    [`tp_${randomUUID().slice(0, 8)}`, projectId, trimmed, num(sortRows[0]?.n) + 1],
  );
  await dump();
}

export async function saveTopicNote(topicId: string, note: string): Promise<void> {
  await ready();
  const actor = await currentActor();
  const topics = await query("select * from topics where id = $1", [topicId]);
  const topic = topics[0];
  if (!topic) throw new Error("主题不存在");
  await mustEdit(actor, text(topic.project_id));
  await query("update topics set note = $1 where id = $2", [note.slice(0, 500), topicId]);
  await dump();
}

export async function addRef(topicId: string, fileId: string): Promise<string> {
  await ready();
  const actor = await currentActor();
  const topics = await query("select * from topics where id = $1", [topicId]);
  const topic = topics[0];
  if (!topic) throw new Error("主题不存在");
  await mustEdit(actor, text(topic.project_id));
  const files = await query("select * from files where id = $1", [fileId]);
  const file = files[0];
  if (!file || text(file.project_id) !== text(topic.project_id)) throw new Error("文件不属于该项目");
  if (!flag(file.available)) throw new Error("该引用已失效，请先重新关联到现存文件");
  const inserted = await query(
    `insert into topic_files (topic_id, file_id) values ($1,$2)
     on conflict do nothing
     returning topic_id`,
    [topicId, fileId],
  );
  await dump();
  return inserted.length ? "已建立引用" : "该主题已引用此文件";
}

export async function removeRef(topicId: string, fileId: string): Promise<void> {
  await ready();
  const actor = await currentActor();
  const topics = await query("select * from topics where id = $1", [topicId]);
  const topic = topics[0];
  if (!topic) throw new Error("主题不存在");
  await mustEdit(actor, text(topic.project_id));
  await query("delete from topic_files where topic_id = $1 and file_id = $2", [topicId, fileId]);
  await dump();
}

export async function rebind(fromFileId: string, toFileId: string, topicId: string, scope: "one" | "all"): Promise<void> {
  await ready();
  const actor = await currentActor();
  const files = await query("select * from files where id = $1 or id = $2", [fromFileId, toFileId]);
  const from = files.find((row) => text(row.id) === fromFileId);
  const to = files.find((row) => text(row.id) === toFileId);
  if (!from || !to) throw new Error("文件不存在");
  if (text(from.project_id) !== text(to.project_id)) throw new Error("只能关联到同一项目的文件");
  if (!flag(to.available)) throw new Error("目标文件不可用");
  const projectId = text(from.project_id);
  await mustEdit(actor, projectId);
  await tx(async (run) => {
    if (scope === "one") {
      if (!topicId) throw new Error("请选择主题");
      await run("delete from topic_files where topic_id = $1 and file_id = $2", [topicId, fromFileId]);
      await run(
        "insert into topic_files (topic_id, file_id) values ($1,$2) on conflict do nothing",
        [topicId, toFileId],
      );
    } else {
      const topicHits = await run(
        `select tf.topic_id from topic_files tf
         join topics t on t.id = tf.topic_id
         where tf.file_id = $1 and t.project_id = $2`,
        [fromFileId, projectId],
      );
      for (const hit of topicHits) {
        await run("delete from topic_files where topic_id = $1 and file_id = $2", [text(hit.topic_id), fromFileId]);
        await run(
          "insert into topic_files (topic_id, file_id) values ($1,$2) on conflict do nothing",
          [text(hit.topic_id), toFileId],
        );
      }
      await run(
        `update version_files vf set file_id = $1
         where vf.file_id = $2
           and exists (
             select 1 from versions v
             join deliverable_groups g on g.id = v.group_id
             where v.id = vf.version_id and g.project_id = $3
           )`,
        [toFileId, fromFileId, projectId],
      );
      await run(
        `update review_comments c set source_file_id = $1
         where c.source_file_id = $2
           and exists (select 1 from reviews r where r.id = c.review_id and r.project_id = $3)`,
        [toFileId, fromFileId, projectId],
      );
      await run(
        `update review_comments c set revision_file_id = $1
         where c.revision_file_id = $2
           and exists (select 1 from reviews r where r.id = c.review_id and r.project_id = $3)`,
        [toFileId, fromFileId, projectId],
      );
    }
  });
  await dump();
}

export async function confirmGroup(projectId: string, name: string, discipline: string, fileIds: string[]): Promise<void> {
  await ready();
  const actor = await currentActor();
  await mustEdit(actor, projectId);
  const trimmed = name.trim();
  const disc = discipline.trim();
  if (!trimmed || !disc) throw new Error("请填写成果组名称和专业");
  if (fileIds.length < 2) throw new Error("至少选择两份文件");
  const files = await query("select * from files where project_id = $1", [projectId]);
  const chosen = fileIds.map((id) => files.find((row) => text(row.id) === id));
  if (chosen.some((row) => !row || !flag(row.available))) throw new Error("候选文件不可用");
  const grouped = await query(
    `select vf.file_id from version_files vf
     join versions v on v.id = vf.version_id
     join deliverable_groups g on g.id = v.group_id
     where g.project_id = $1`,
    [projectId],
  );
  const used = new Set(grouped.map((row) => text(row.file_id)));
  if (fileIds.some((id) => used.has(id))) throw new Error("所选文件已在其他成果组中");
  const ordered = chosen.filter((row): row is Record<string, unknown> => !!row).sort((a, b) => text(a.name).localeCompare(text(b.name), "zh"));
  const groupId = `dg_${randomUUID().slice(0, 8)}`;
  await tx(async (run) => {
    await run(
      `insert into deliverable_groups (id, project_id, discipline, name, current_version_id, delivery_version_id, revision)
       values ($1,$2,$3,$4,null,null,1)`,
      [groupId, projectId, disc, trimmed],
    );
    for (let index = 0; index < ordered.length; index += 1) {
      const file = ordered[index]!;
      const versionId = `ver_${randomUUID().slice(0, 8)}`;
      const dates = datesFor(text(file.name), text(file.mtime));
      await run(
        `insert into versions (id, group_id, label, title, received_on, signed_on, note, sort_order)
         values ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [versionId, groupId, `V${index + 1}`, text(file.name).replace(/\.pdf$/i, ""), dates.received, dates.signed, "由文件名候选确认后保存", index + 1],
      );
      await run("insert into version_files (version_id, file_id) values ($1,$2)", [versionId, text(file.id)]);
    }
  });
  await dump();
}

function datesFor(name: string, mtime: string): { received: string; signed: string } {
  if (name.includes("初稿")) return { received: "2026-10-12", signed: "2026-10-12" };
  if (name.includes("修改稿")) return { received: "2026-10-18", signed: "2026-10-18" };
  const day = mtime.slice(0, 10);
  return { received: day || nowIso().slice(0, 10), signed: day || nowIso().slice(0, 10) };
}

export async function setMark(groupId: string, versionId: string, kind: "current" | "delivery", baseRevision: number): Promise<void> {
  await ready();
  const actor = await currentActor();
  const groups = await query("select * from deliverable_groups where id = $1", [groupId]);
  const group = groups[0];
  if (!group) throw new Error("成果组不存在");
  await mustMark(actor, text(group.project_id));
  if (num(group.revision) !== baseRevision) throw new Error("成果组已被他人更新，请刷新后重试");
  const versions = await query("select id from versions where id = $1 and group_id = $2", [versionId, groupId]);
  if (!versions.length) throw new Error("版本不属于该成果组");
  const column = kind === "current" ? "current_version_id" : "delivery_version_id";
  const updated = await query(
    `update deliverable_groups set ${column} = $1, revision = revision + 1 where id = $2 and revision = $3 returning id`,
    [versionId, groupId, baseRevision],
  );
  if (!updated.length) throw new Error("成果组已被他人更新，请刷新后重试");
  await dump();
}

export async function saveComment(input: {
  commentId: string;
  reply: string;
  revisionFileId: string;
  opinion: string;
  checkResult: string;
  checkOn: string;
  baseRevision: number;
}): Promise<void> {
  await ready();
  const actor = await currentActor();
  const comments = await query("select * from review_comments where id = $1", [input.commentId]);
  const comment = comments[0];
  if (!comment) throw new Error("审查意见不存在");
  const reviews = await query("select * from reviews where id = $1", [text(comment.review_id)]);
  const review = reviews[0];
  if (!review) throw new Error("审查轮次不存在");
  const access = await mustSee(actor, text(review.project_id));
  if (num(comment.revision) !== input.baseRevision) throw new Error("记录已被他人更新，请刷新后重试");
  const canEdit = access === "member" || access === "admin";
  const canReview = access === "reviewer" || access === "admin";
  if (!canEdit && !canReview) throw new Error("当前身份不能修改这条审查记录");
  let revisionFileId = textOrNull(comment.revision_file_id);
  let revisionVersionId = textOrNull(comment.revision_version_id);
  let reply = text(comment.reply);
  let opinion = text(comment.opinion);
  let checkResult = text(comment.check_result);
  let checkOn = textOrNull(comment.check_on);
  let checker = text(comment.checker);
  if (canEdit) {
    reply = input.reply.slice(0, 2000);
    revisionFileId = input.revisionFileId || null;
    if (revisionFileId) {
      const owned = await query("select id from files where id = $1 and project_id = $2", [revisionFileId, text(review.project_id)]);
      if (!owned.length) throw new Error("修编文件不属于该项目");
      const versionHit = await query(
        `select v.id from versions v
         join version_files vf on vf.version_id = v.id
         join deliverable_groups g on g.id = v.group_id
         where vf.file_id = $1 and g.project_id = $2
         limit 1`,
        [revisionFileId, text(review.project_id)],
      );
      revisionVersionId = versionHit[0] ? text(versionHit[0].id) : null;
    } else {
      revisionVersionId = null;
    }
  }
  if (canReview) {
    opinion = input.opinion.slice(0, 2000);
    checkResult = input.checkResult.slice(0, 1000);
    checkOn = input.checkOn || nowIso().slice(0, 10);
    checker = actor.name;
  }
  const updated = await query(
    `update review_comments
     set reply = $1, revision_file_id = $2, revision_version_id = $3,
         opinion = $4, check_result = $5, check_on = $6, checker = $7,
         updated_by = $8, updated_at = $9, revision = revision + 1
     where id = $10 and revision = $11
     returning id`,
    [reply, revisionFileId, revisionVersionId, opinion, checkResult, checkOn, checker, actor.name, nowIso(), input.commentId, input.baseRevision],
  );
  if (!updated.length) throw new Error("记录已被他人更新，请刷新后重试");
  await dump();
}

export async function createTodo(projectId: string, title: string, dueOn: string, reviewId = "", commentId = ""): Promise<string> {
  await ready();
  const actor = await currentActor();
  await mustSee(actor, projectId);
  const trimmed = title.trim();
  if (!trimmed) throw new Error("请填写待办标题");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dueOn)) throw new Error("请选择计划完成日期");
  if (reviewId) {
    const reviews = await query("select id from reviews where id = $1 and project_id = $2", [reviewId, projectId]);
    if (!reviews.length) throw new Error("审查不属于该项目");
  }
  if (commentId) {
    const comments = await query(
      `select c.id from review_comments c
       join reviews r on r.id = c.review_id
       where c.id = $1 and r.project_id = $2`,
      [commentId, projectId],
    );
    if (!comments.length) throw new Error("意见不属于该项目");
  }
  const id = `td_${randomUUID().slice(0, 8)}`;
  await query(
    `insert into todos (id, project_id, title, owner_name, due_on, status, review_id, created_at)
     values ($1,$2,$3,$4,$5,'open',$6,$7)`,
    [id, projectId, trimmed, actor.name, dueOn, reviewId, nowIso()],
  );
  if (commentId) {
    await query(
      `insert into todo_links (todo_id, comment_id) values ($1,$2)
       on conflict (todo_id) do update set comment_id = excluded.comment_id`,
      [id, commentId],
    );
  }
  await dump();
  return id;
}

export async function setTodoStatus(todoId: string, status: "open" | "done"): Promise<void> {
  await ready();
  const actor = await currentActor();
  const todos = await query("select * from todos where id = $1", [todoId]);
  const todo = todos[0];
  if (!todo) throw new Error("待办不存在");
  await mustSee(actor, text(todo.project_id));
  await query("update todos set status = $1 where id = $2", [status, todoId]);
  await dump();
}

export async function setNas(offline: boolean): Promise<void> {
  await ready();
  const actor = await currentActor();
  if (actor.role !== "admin") throw new Error("只有管理员可以切换目录连通状态");
  await query(
    `insert into settings (key, value) values ('nas_offline', $1)
     on conflict (key) do update set value = excluded.value`,
    [offline ? "1" : "0"],
  );
  await dump();
}

const PHASES = ["立项", "初测", "施工图审查", "修编", "交付"];
const CONCLUSIONS = ["待审", "通过", "修改后通过", "未通过"];

export async function setPhase(projectId: string, phase: string): Promise<void> {
  await ready();
  const actor = await currentActor();
  await mustEdit(actor, projectId);
  if (!PHASES.includes(phase)) throw new Error("阶段不在可选范围内");
  await query("update projects set phase = $1, updated_at = $2, revision = revision + 1 where id = $3", [phase, nowIso(), projectId]);
  await dump();
}

export async function setConclusion(reviewId: string, conclusion: string): Promise<void> {
  await ready();
  const actor = await currentActor();
  if (!CONCLUSIONS.includes(conclusion)) throw new Error("结论不在可选范围内");
  const reviews = await query("select * from reviews where id = $1", [reviewId]);
  const review = reviews[0];
  if (!review) throw new Error("审查不存在");
  const access = await accessFor(actor, text(review.project_id));
  if (access !== "reviewer" && access !== "admin" && access !== "member") throw new Error("无权修改审查结论");
  await query("update reviews set conclusion = $1 where id = $2", [conclusion, reviewId]);
  await dump();
}

function mapLibrary(row: Record<string, unknown>): LibraryItem & { cited: boolean } {
  return {
    id: text(row.id),
    kind: text(row.kind),
    code: text(row.code),
    title: text(row.title),
    status: text(row.status),
    replacedBy: text(row.replaced_by),
    note: text(row.note),
    cited: flag(row.cited),
  };
}

function mapContact(row: Record<string, unknown>): Contact {
  return { id: text(row.id), name: text(row.name), org: text(row.org), phone: text(row.phone) };
}

export async function getLibrary(): Promise<LibraryItem[]> {
  await ready();
  await currentActor();
  const rows = await query("select *, false as cited from library_items order by kind, code");
  return rows.map(mapLibrary);
}

export async function getContacts(): Promise<Array<Contact & { roles: string[] }>> {
  await ready();
  await currentActor();
  const people = await query("select * from contacts order by name");
  const roles = await query(
    `select pc.contact_id, p.name as project_name, pc.role
     from project_contacts pc join projects p on p.id = pc.project_id
     order by p.code`,
  );
  return people.map((row) => {
    const id = text(row.id);
    return {
      ...mapContact(row),
      roles: roles.filter((item) => text(item.contact_id) === id).map((item) => `${text(item.project_name)} · ${text(item.role)}`),
    };
  });
}

export async function ledgerCsv(): Promise<string> {
  await ready();
  const actor = await currentActor();
  const cards = await cardsFor(actor);
  const ids = cards.map((card) => card.id);
  const lines: string[] = [];
  const cell = (value: string) => (/[",\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value);
  const row = (values: string[]) => lines.push(values.map(cell).join(","));
  row(["项目台账"]);
  row(["编号", "名称", "阶段", "负责人", "进度", "洽谈", "截止日期", "地点", "委托单位", "下一节点", "日期", "最近审查"]);
  for (const card of cards) {
    row([
      card.code,
      card.name,
      card.phase,
      card.ownerName,
      card.progress,
      card.negotiate,
      card.deadline,
      card.place,
      card.client,
      card.nextNode,
      card.nextDate,
      card.reviewRound,
    ]);
  }
  lines.push("");
  row(["审查记录"]);
  row(["项目", "类型", "日期", "地点", "结论", "采用版本", "参会人"]);
  if (ids.length) {
    const reviews = await query(
      `select r.*, p.name as project_name, v.label as version_label, coalesce(m.place, '') as place
       from reviews r
       join projects p on p.id = r.project_id
       left join versions v on v.id = r.version_id
       left join review_meta m on m.review_id = r.id
       order by r.held_on`,
    );
    for (const item of reviews.filter((entry) => ids.includes(text(entry.project_id)))) {
      row([
        text(item.project_name),
        text(item.kind),
        text(item.held_on),
        text(item.place),
        text(item.conclusion),
        text(item.version_label),
        text(item.people),
      ]);
    }
    lines.push("");
    row(["项目联系人"]);
    row(["项目", "姓名", "单位", "电话", "角色"]);
    const contacts = await query(
      `select p.name as project_name, c.name, c.org, c.phone, pc.role
       from project_contacts pc
       join projects p on p.id = pc.project_id
       join contacts c on c.id = pc.contact_id
       order by p.code, c.name`,
    );
    for (const item of contacts.filter((entry) => cards.some((card) => card.name === text(entry.project_name)))) {
      row([text(item.project_name), text(item.name), text(item.org), text(item.phone), text(item.role)]);
    }
  }
  return lines.join("\n");
}

function emptyMeta(): ProjectMeta {
  return {
    progress: "",
    negotiate: "",
    deadline: "",
    place: "",
    pinned: false,
    parentId: "",
    parentName: "",
    color: "",
    client: "",
    startedOn: "",
  };
}

async function loadMeta(projectId: string): Promise<ProjectMeta> {
  const rows = await query("select * from project_meta where project_id = $1", [projectId]);
  const row = rows[0];
  const parentId = text(row?.parent_id);
  const parents = parentId ? await query("select name from projects where id = $1", [parentId]) : [];
  return {
    progress: text(row?.progress),
    negotiate: text(row?.negotiate),
    deadline: text(row?.deadline),
    place: text(row?.place),
    pinned: flag(row?.pinned),
    parentId,
    parentName: text(parents[0]?.name),
    color: text(row?.color),
    client: text(row?.client_name),
    startedOn: text(row?.started_on),
  };
}

const PROGRESS = ["", "未开始", "进行中", "暂停", "已完成"];
const NEGOTIATE = ["", "洽谈中", "已签订", "未签订"];
const COLORS = ["", "navy", "brass", "pine", "clay"];

export async function saveMeta(
  projectId: string,
  input: {
    progress: string;
    negotiate: string;
    deadline: string;
    place: string;
    pinned: boolean;
    color: string;
    client: string;
    startedOn: string;
  },
): Promise<void> {
  await ready();
  const actor = await currentActor();
  await mustEdit(actor, projectId);
  if (!PROGRESS.includes(input.progress)) throw new Error("进度不在可选范围内");
  if (!NEGOTIATE.includes(input.negotiate)) throw new Error("洽谈状态不在可选范围内");
  if (!COLORS.includes(input.color)) throw new Error("标色不在可选范围内");
  if (input.deadline && !/^\d{4}-\d{2}-\d{2}$/.test(input.deadline)) throw new Error("截止日期格式不正确");
  if (input.startedOn && !/^\d{4}-\d{2}-\d{2}$/.test(input.startedOn)) throw new Error("开始日期格式不正确");
  await query(
    `insert into project_meta (project_id, progress, negotiate, deadline, place, pinned, parent_id, color, client_name, started_on)
     values ($1,$2,$3,$4,$5,$6,'',$7,$8,$9)
     on conflict (project_id) do update set
       progress = excluded.progress,
       negotiate = excluded.negotiate,
       deadline = excluded.deadline,
       place = excluded.place,
       pinned = excluded.pinned,
       color = excluded.color,
       client_name = excluded.client_name,
       started_on = excluded.started_on`,
    [
      projectId,
      input.progress,
      input.negotiate,
      input.deadline,
      input.place.slice(0, 80),
      input.pinned ? 1 : 0,
      input.color,
      input.client.slice(0, 80),
      input.startedOn,
    ],
  );
  await dump();
}

export async function createChild(parentId: string, name: string): Promise<string> {
  await ready();
  const actor = await currentActor();
  await mustEdit(actor, parentId);
  const trimmed = name.trim();
  if (!trimmed) throw new Error("请填写子项目名称");
  if (trimmed.length > 40) throw new Error("名称请控制在 40 字以内");
  const parents = await query("select * from projects where id = $1", [parentId]);
  const parent = parents[0];
  if (!parent) throw new Error("项目不存在");
  const meta = await loadMeta(parentId);
  if (meta.parentId) throw new Error("子项目下面不再挂专项");
  const id = `p${randomUUID().slice(0, 8)}`;
  const rootKey = `sub${id}`;
  await mkdir(join(process.cwd(), "data", "demo-projects", rootKey), { recursive: true });
  const stamp = nowIso();
  await tx(async (run) => {
    await run(
      `insert into projects (id, code, name, phase, owner_name, root_key, ledger_id, revision, dir_note, updated_at)
       values ($1,$2,$3,'初测',$4,$5,$6,1,'',$7)`,
      [id, `${text(parent.code)}-${id.slice(-4).toUpperCase()}`, trimmed, text(parent.owner_name), rootKey, `ledger-${id}`, stamp],
    );
    const access = await run("select actor_id, access from project_access where project_id = $1", [parentId]);
    for (const row of access) {
      await run("insert into project_access (project_id, actor_id, access) values ($1,$2,$3)", [id, text(row.actor_id), text(row.access)]);
    }
    await run(
      `insert into project_meta (project_id, progress, negotiate, deadline, place, pinned, parent_id, color, client_name, started_on)
       values ($1,'进行中',$2,'',$3,0,$4,$5,$6,'')`,
      [id, meta.negotiate, meta.place, parentId, meta.color, meta.client],
    );
    const contacts = await run("select contact_id, role from project_contacts where project_id = $1", [parentId]);
    for (const row of contacts) {
      await run(
        "insert into project_contacts (project_id, contact_id, role) values ($1,$2,$3)",
        [id, text(row.contact_id), text(row.role)],
      );
    }
    await run(
      `insert into topics (id, project_id, parent_id, name, sort_order, note) values ($1,$2,null,'收集箱',0,'先放这里，再拖到正式主题')`,
      [`tp_inbox_${id}`, id],
    );
  });
  await dump();
  return id;
}

export async function setTopicPublic(topicId: string, isPublic: boolean): Promise<void> {
  await ready();
  const actor = await currentActor();
  const topics = await query("select * from topics where id = $1", [topicId]);
  const topic = topics[0];
  if (!topic) throw new Error("主题不存在");
  await mustEdit(actor, text(topic.project_id));
  await query(
    `insert into topic_flags (topic_id, is_public) values ($1,$2)
     on conflict (topic_id) do update set is_public = excluded.is_public`,
    [topicId, isPublic ? 1 : 0],
  );
  await dump();
}

export async function createReview(projectId: string, kind: string, heldOn: string, place: string, people: string): Promise<string> {
  await ready();
  const actor = await currentActor();
  const access = await mustSee(actor, projectId);
  if (access !== "member" && access !== "reviewer" && access !== "admin") throw new Error("无权登记审查");
  const stages = await query("select name from review_stages where name = $1", [kind]);
  if (!stages.length) throw new Error("审查阶段不在单位清单里");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(heldOn)) throw new Error("请填写审查日期");
  const id = `rv_${randomUUID().slice(0, 8)}`;
  const names = people.trim() || actor.name;
  await query(
    `insert into reviews (id, project_id, kind, held_on, conclusion, version_id, people) values ($1,$2,$3,$4,'待审',null,$5)`,
    [id, projectId, kind, heldOn, names.slice(0, 80)],
  );
  await query(`insert into review_meta (review_id, place) values ($1,$2)`, [id, place.trim().slice(0, 80)]);
  await dump();
  return id;
}

export async function addComment(
  reviewId: string,
  discipline: string,
  stake: string,
  title: string,
  opinion: string,
  sourceFileId = "",
  revisionFileId = "",
): Promise<string> {
  await ready();
  const actor = await currentActor();
  const reviews = await query("select * from reviews where id = $1", [reviewId]);
  const review = reviews[0];
  if (!review) throw new Error("审查不存在");
  const projectId = text(review.project_id);
  const access = await mustSee(actor, projectId);
  if (access !== "member" && access !== "reviewer" && access !== "admin") throw new Error("无权登记意见");
  const trimmed = title.trim();
  if (!trimmed) throw new Error("请填写意见标题");
  const disciplines = ["道路", "桥涵", "测量", "综合"];
  if (!disciplines.includes(discipline)) throw new Error("专业不在可选范围内");
  let source: string | null = sourceFileId || null;
  let sourceNote = "";
  if (source) {
    const owned = await query("select id, name from files where id = $1 and project_id = $2", [source, projectId]);
    if (!owned.length) throw new Error("出处文件不属于该项目");
    sourceNote = text(owned[0]?.name);
  }
  let revision: string | null = revisionFileId || null;
  let revisionVersionId: string | null = null;
  if (revision) {
    const owned = await query("select id from files where id = $1 and project_id = $2", [revision, projectId]);
    if (!owned.length) throw new Error("修编文件不属于该项目");
    const versionHit = await query(
      `select v.id from versions v
       join version_files vf on vf.version_id = v.id
       join deliverable_groups g on g.id = v.group_id
       where vf.file_id = $1 and g.project_id = $2
       limit 1`,
      [revision, projectId],
    );
    revisionVersionId = versionHit[0] ? text(versionHit[0].id) : null;
  }
  const id = `cm_${randomUUID().slice(0, 8)}`;
  await query(
    `insert into review_comments (
       id, review_id, discipline, stake, title, opinion, source_note, source_file_id,
       reply, revision_version_id, revision_file_id, check_result, check_on, checker,
       updated_by, updated_at, revision
     ) values ($1,$2,$3,$4,$5,$6,$7,$8,'',$9,$10,'',null,'',$11,$12,1)`,
    [
      id,
      reviewId,
      discipline,
      stake.trim().slice(0, 40),
      trimmed.slice(0, 80),
      opinion.trim().slice(0, 1000),
      sourceNote.slice(0, 200),
      source,
      revisionVersionId,
      revision,
      actor.name,
      nowIso(),
    ],
  );
  await dump();
  return id;
}

export async function addStage(name: string): Promise<void> {
  await ready();
  const actor = await currentActor();
  if (actor.role !== "admin") throw new Error("只有管理员可以增加审查阶段");
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > 20) throw new Error("阶段名称请控制在 20 字以内");
  const exists = await query("select id from review_stages where name = $1", [trimmed]);
  if (exists.length) throw new Error("已有同名阶段");
  const rows = await query<{ n: number }>("select coalesce(max(sort_order), 0)::int as n from review_stages");
  await query(`insert into review_stages (id, name, sort_order) values ($1,$2,$3)`, [
    `st_${randomUUID().slice(0, 8)}`,
    trimmed,
    num(rows[0]?.n) + 1,
  ]);
  await dump();
}

export async function listStages(): Promise<string[]> {
  await ready();
  await currentActor();
  const rows = await query("select name from review_stages order by sort_order, name");
  return rows.map((row) => text(row.name));
}

export async function listKnowledge(): Promise<KnowledgeNote[]> {
  await ready();
  const actor = await currentActor();
  const scope = await projectIdsFor(actor);
  if (Array.isArray(scope) && scope.length === 0) return [];
  const rows = await query(
    `select n.*, p.name as project_name
     from knowledge_notes n
     join projects p on p.id = n.project_id
     order by n.updated_at desc`,
  );
  return rows
    .filter((row) => scope === "all" || scope.includes(text(row.project_id)))
    .map((row) => ({
      id: text(row.id),
      projectId: text(row.project_id),
      projectName: text(row.project_name),
      title: text(row.title),
      body: text(row.body),
      revision: num(row.revision),
      updatedAt: text(row.updated_at),
    }));
}

export async function saveKnowledge(id: string, projectId: string, title: string, body: string): Promise<void> {
  await ready();
  const actor = await currentActor();
  const trimmed = title.trim();
  const textBody = body.trim();
  if (!trimmed) throw new Error("请填写笔记标题");
  if (trimmed.length > 80) throw new Error("标题请控制在 80 字以内");
  if (textBody.length > 4000) throw new Error("正文请控制在 4000 字以内");
  await mustEdit(actor, projectId);
  const stamp = nowIso();
  if (id) {
    const rows = await query("select * from knowledge_notes where id = $1", [id]);
    const note = rows[0];
    if (!note) throw new Error("笔记不存在");
    if (text(note.project_id) !== projectId) throw new Error("不能改到别的项目");
    await query(`update knowledge_notes set title = $1, body = $2, revision = revision + 1, updated_at = $3 where id = $4`, [
      trimmed,
      textBody,
      stamp,
      id,
    ]);
  } else {
    await query(`insert into knowledge_notes (id, project_id, title, body, revision, updated_at) values ($1,$2,$3,$4,1,$5)`, [
      `kn_${randomUUID().slice(0, 8)}`,
      projectId,
      trimmed,
      textBody,
      stamp,
    ]);
  }
  await dump();
}

export async function applyTemplate(itemId: string, projectId: string): Promise<string> {
  await ready();
  const actor = await currentActor();
  await mustEdit(actor, projectId);
  const items = await query("select * from library_items where id = $1", [itemId]);
  const item = items[0];
  if (!item) throw new Error("资料不存在");
  if (text(item.kind) !== "模板") throw new Error("只有模板可以新建到项目");
  const projects = await query("select name from projects where id = $1", [projectId]);
  const projectName = text(projects[0]?.name);
  if (!projectName) throw new Error("项目不存在");
  const title = text(item.title).replaceAll("〔项目名称〕", projectName);
  const note = text(item.note).replaceAll("〔项目名称〕", projectName);
  const sortRows = await query<{ n: number }>("select coalesce(max(sort_order), 0)::int as n from topics where project_id = $1", [projectId]);
  const topicId = `tp_${randomUUID().slice(0, 8)}`;
  await query(`insert into topics (id, project_id, parent_id, name, sort_order, note) values ($1,$2,null,$3,$4,$5)`, [
    topicId,
    projectId,
    title.slice(0, 40),
    num(sortRows[0]?.n) + 1,
    note.slice(0, 500),
  ]);
  await query(
    `insert into project_library (project_id, item_id) values ($1,$2) on conflict do nothing`,
    [projectId, itemId],
  );
  await dump();
  return `已在项目里建立主题「${title}」`;
}

async function seedWorkflow(): Promise<boolean> {
  let changed = false;
  const glaMeta = await query("select project_id from project_meta where project_id = 'gla'");
  if (!glaMeta.length) {
    await query(
      `insert into project_meta (project_id, progress, negotiate, deadline, place, pinned, parent_id, color, client_name, started_on) values
       ('gla','进行中','已签订','2026-12-15','演示线路',1,'','brass','演示委托单位','2026-08-01'),
       ('glb','进行中','洽谈中','2026-12-02','演示支线',0,'','navy','演示委托单位','2026-10-01')
       on conflict (project_id) do nothing`,
    );
    changed = true;
  }
  const child = await query("select id from projects where id = 'gla-hp'");
  if (!child.length) {
    await mkdir(join(process.cwd(), "data", "demo-projects", "GL-A-HP"), { recursive: true });
    const stamp = nowIso();
    await query(
      `insert into projects (id, code, name, phase, owner_name, root_key, ledger_id, revision, dir_note, updated_at)
       values ('gla-hp','GL-2026-A-HP','干线连接线洪评专项','初测','陈衡','GL-A-HP','ledger-gla-hp',1,'',$1)`,
      [stamp],
    );
    await query(
      `insert into project_access (project_id, actor_id, access) values
       ('gla-hp','chen','member'),
       ('gla-hp','zhou','reviewer'),
       ('gla-hp','lin','admin')`,
    );
    await query(
      `insert into project_meta (project_id, progress, negotiate, deadline, place, pinned, parent_id, color, client_name, started_on)
       values ('gla-hp','进行中','已签订','2026-12-20','演示线路',0,'gla','pine','演示委托单位','2026-09-01')`,
    );
    await query(
      `insert into project_contacts (project_id, contact_id, role)
       select 'gla-hp', contact_id, role from project_contacts where project_id = 'gla'
       on conflict do nothing`,
    );
    await query(
      `insert into topics (id, project_id, parent_id, name, sort_order, note)
       values ('tp_inbox_gla-hp','gla-hp',null,'收集箱',0,'先放这里，再拖到正式主题')
       on conflict do nothing`,
    );
    changed = true;
  }
  const stageCount = await query<{ n: number }>("select count(*)::int as n from review_stages");
  if (num(stageCount[0]?.n) === 0) {
    await query(
      `insert into review_stages (id, name, sort_order) values
       ('st-1','原审',1),
       ('st-2','一修复核',2),
       ('st-3','局审',3),
       ('st-4','市审',4),
       ('st-5','专家评审',5)`,
    );
    changed = true;
  }
  const noteCount = await query<{ n: number }>("select count(*)::int as n from knowledge_notes");
  if (num(noteCount[0]?.n) === 0) {
    await query(
      `insert into knowledge_notes (id, project_id, title, body, revision, updated_at) values
       ('kn-culvert','gla','涵洞排水出路','K1+340 一带原排水出路需与修编版对照。这条笔记挂在干线连接线工程上，保存一次版本号加一。',1,$1)`,
      [nowIso()],
    );
    changed = true;
  }
  const flagged = await query(
    `insert into topic_flags (topic_id, is_public) values ('tp-base', 1)
     on conflict (topic_id) do nothing
     returning topic_id`,
  );
  if (flagged.length) changed = true;
  const culvert = await query("select note from library_items where id = 'lib-culvert'");
  if (culvert[0] && !text(culvert[0].note).includes("〔项目名称〕")) {
    await query(`update library_items set note = $1 where id = 'lib-culvert'`, [
      "章节模板。新建到项目时把〔项目名称〕换成项目名。",
    ]);
    changed = true;
  }
  return changed;
}

async function alignV03(): Promise<boolean> {
  let changed = false;
  const stage = await query("select id from review_stages where name = $1", ["二修评审"]);
  if (!stage.length) {
    const rows = await query<{ n: number }>("select coalesce(max(sort_order), 0)::int as n from review_stages");
    await query(`insert into review_stages (id, name, sort_order) values ('st-2nd','二修评审',$1)`, [num(rows[0]?.n) + 1]);
    changed = true;
  }
  const contact = await query("select id from contacts where id = 'ct-qian'");
  if (!contact.length) {
    await query(`insert into contacts (id, name, org, phone) values ('ct-qian','钱审','演示专家组','13800001088')`);
    changed = true;
  }
  const role = await query(
    "select contact_id from project_contacts where project_id = 'gla' and contact_id = 'ct-qian' and role = '评审专家'",
  );
  if (!role.length) {
    await query(`insert into project_contacts (project_id, contact_id, role) values ('gla','ct-qian','评审专家')`);
    changed = true;
  }
  const review = await query("select id from reviews where id = 'rv-3'");
  if (!review.length) {
    await query(
      `insert into reviews (id, project_id, kind, held_on, conclusion, version_id, people)
       values ('rv-3','gla','二修评审','2026-11-20','待审','ver-b03','周岚、钱审')`,
    );
    await query(
      `insert into review_meta (review_id, place) values ('rv-3','演示线路')
       on conflict (review_id) do nothing`,
    );
    changed = true;
  }
  const rel = "03_审查意见/二修评审会议纪要.pdf";
  const minutesId = fileIdFor("gla", rel);
  const existingFile = await query("select id from files where id = $1", [minutesId]);
  if (!existingFile.length) {
    try {
      const hit = listFiles("GL-A").find((item) => item.rel === rel);
      if (hit) {
        await query(
          `insert into files (id, project_id, rel_path, name, ext, size_bytes, mtime, available)
           values ($1,'gla',$2,$3,$4,$5,$6,true)`,
          [minutesId, hit.rel, hit.name, hit.ext, hit.size, hit.mtime],
        );
        changed = true;
      }
    } catch {
      // 目录暂时读不到时保留已有索引，下次启动再补。
    }
  }
  const flag = await query<{ value: string }>("select value from settings where key = 'v03_align'");
  if (flag[0]?.value === "1") return changed;
  await query(
    `update deliverable_groups
     set current_version_id = 'ver-b03', delivery_version_id = null, revision = revision + 1
     where id = 'dg-culvert'`,
  );
  const measure = await query(
    `select id from deliverable_groups
     where project_id = 'gla' and id <> 'dg-culvert' and (discipline = '测量' or name like '%测量%')`,
  );
  for (const group of measure) {
    const groupId = text(group.id);
    const versions = await query("select id from versions where group_id = $1", [groupId]);
    for (const version of versions) {
      const versionId = text(version.id);
      await query("delete from version_files where version_id = $1", [versionId]);
      await query("delete from versions where id = $1", [versionId]);
    }
    await query("delete from deliverable_groups where id = $1", [groupId]);
  }
  await query(
    `insert into settings (key, value) values ('v03_align','1')
     on conflict (key) do update set value = excluded.value`,
  );
  return true;
}

async function indexDiskFiles(projectId: string, rootKey: string): Promise<boolean> {
  let changed = false;
  let entries: ReturnType<typeof listFiles>;
  try {
    entries = listFiles(rootKey);
  } catch {
    return false;
  }
  for (const ent of entries) {
    const id = fileIdFor(projectId, ent.rel);
    const existing = await query("select id from files where id = $1", [id]);
    if (existing.length) continue;
    await query(
      `insert into files (id, project_id, rel_path, name, ext, size_bytes, mtime, available)
       values ($1,$2,$3,$4,$5,$6,$7,true)`,
      [id, projectId, ent.rel, ent.name, ent.ext, ent.size, ent.mtime],
    );
    changed = true;
  }
  if (projectId === "gla") {
    const calcId = fileIdFor("gla", "02_送审成果/B03_二修收件01/涵洞计算书.pdf");
    const calc = await query("select id from files where id = $1", [calcId]);
    const linked = await query("select file_id from version_files where version_id = 'ver-b03' and file_id = $1", [calcId]);
    if (calc.length && !linked.length) {
      await query("insert into version_files (version_id, file_id) values ('ver-b03', $1)", [calcId]);
      changed = true;
    }
    const missingRel = "02_送审成果/B03_二修收件01/缺失的附图.pdf";
    const missingId = fileIdFor("gla", missingRel);
    const missing = await query("select id from files where id = $1", [missingId]);
    if (!missing.length) {
      await query(
        `insert into files (id, project_id, rel_path, name, ext, size_bytes, mtime, available)
         values ($1,'gla',$2,'缺失的附图.pdf','pdf',0,$3,false)`,
        [missingId, missingRel, nowIso()],
      );
      changed = true;
    }
  }
  return changed;
}

async function ensureExtras(): Promise<void> {
  let changed = false;
  const projects = await query("select id from projects");
  for (const project of projects) {
    const projectId = text(project.id);
    const inbox = await query("select id from topics where project_id = $1 and name = '收集箱'", [projectId]);
    if (!inbox.length) {
      await query(
        `insert into topics (id, project_id, parent_id, name, sort_order, note) values ($1,$2,null,'收集箱',0,'先放这里，再拖到正式主题')`,
        [`tp_inbox_${projectId}`, projectId],
      );
      changed = true;
    }
  }
  const libraryCount = await query<{ n: number }>("select count(*)::int as n from library_items");
  if (num(libraryCount[0]?.n) === 0) {
    await query(
      `insert into library_items (id, kind, code, title, status, replaced_by, note) values
       ('lib-d60','规范','JTG D60-2015','公路桥涵设计通用规范','现行','','现行版本，演示条目'),
       ('lib-d60-old','规范','JTG D60-2004','公路桥涵设计通用规范','废止','JTG D60-2015','已被 2015 版替代'),
       ('lib-culvert','模板','','涵洞设计说明模板','现行','','章节模板。新建到项目时把〔项目名称〕换成项目名。'),
       ('lib-case','案例','','同类连接线涵洞改移','现行','','只作对照，不是本项目结论')`,
    );
    await query(
      `insert into project_library (project_id, item_id) values ('gla','lib-d60'), ('gla','lib-d60-old')`,
    );
    changed = true;
  }
  const contactCount = await query<{ n: number }>("select count(*)::int as n from contacts");
  if (num(contactCount[0]?.n) === 0) {
    await query(
      `insert into contacts (id, name, org, phone) values
       ('ct-chen','陈衡','本院道路所','13800001001'),
       ('ct-zhou','周岚','本院审查组','13800001002'),
       ('ct-zhao','赵工','市审查中心','13800001003')`,
    );
    await query(
      `insert into project_contacts (project_id, contact_id, role) values
       ('gla','ct-chen','项目负责人'),
       ('gla','ct-zhou','审查工程师'),
       ('gla','ct-zhao','评审专家')`,
    );
    changed = true;
  }
  changed = (await seedWorkflow()) || changed;
  changed = (await alignV03()) || changed;
  changed = (await indexDiskFiles("gla", "GL-A")) || changed;
  changed = (await indexDiskFiles("glb", "GL-B")) || changed;
  if (changed) await dump();
}

export async function probeFile(projectId: string): Promise<string> {
  await ready();
  const actor = await currentActor();
  await mustEdit(actor, projectId);
  const projects = await query("select root_key from projects where id = $1", [projectId]);
  const rootKey = text(projects[0]?.root_key);
  if (!rootKey) throw new Error("项目不存在");
  if (await isOffline()) throw new Error("目录当前不可访问，未能写入");
  const rel = await writeProbeFile(rootKey);
  return `已写入 ${rel}。请手动刷新目录。`;
}

export async function renameDemo(fileId: string): Promise<string> {
  await ready();
  const actor = await currentActor();
  const files = await query("select * from files where id = $1", [fileId]);
  const file = files[0];
  if (!file) throw new Error("文件不存在");
  await mustEdit(actor, text(file.project_id));
  if (!flag(file.available)) throw new Error("文件已经不在原路径");
  const projects = await query("select root_key from projects where id = $1", [text(file.project_id)]);
  const rootKey = text(projects[0]?.root_key);
  const rel = text(file.rel_path);
  const nextRel = rel.replace(/(\.[^.]+)$/, "_已改名$1");
  if (nextRel === rel) throw new Error("无法改名");
  if (await isOffline()) throw new Error("目录当前不可访问");
  const from = fileAbs(rootKey, rel);
  const to = fileAbs(rootKey, nextRel);
  if (!existsSync(from)) throw new Error("原件已不在目录中");
  if (existsSync(to)) throw new Error("目标文件名已存在");
  renameSync(from, to);
  return "已在样例目录改名。请手动刷新，旧引用会标记为失效。";
}

export async function readPreview(fileId: string, cookieHeader: string | null): Promise<
  | { ok: true; bytes: Uint8Array; mime: string; name: string }
  | { ok: false; status: number; message: string }
> {
  await ready();
  const actor = actorFromCookieHeader(cookieHeader);
  const files = await query("select * from files where id = $1", [fileId]);
  const file = files[0];
  if (!file) return { ok: false, status: 404, message: "文件不存在" };
  const access = await accessFor(actor, text(file.project_id));
  if (!access) return { ok: false, status: 403, message: "无权读取该文件" };
  if (!flag(file.available)) return { ok: false, status: 410, message: "引用已失效" };
  const projects = await query("select root_key from projects where id = $1", [text(file.project_id)]);
  const rootKey = text(projects[0]?.root_key);
  if (!rootKey) return { ok: false, status: 404, message: "项目不存在" };
  if (await isOffline()) return { ok: false, status: 503, message: "共享目录暂时无法访问" };
  let abs: string;
  try {
    abs = fileAbs(rootKey, text(file.rel_path));
  } catch {
    return { ok: false, status: 400, message: "非法路径" };
  }
  if (!existsSync(abs)) return { ok: false, status: 410, message: "原件暂时无法打开" };
  const bytes = readFileSync(abs);
  const ext = text(file.ext);
  const mime = ext === "pdf" ? "application/pdf" : ext === "png" ? "image/png" : ext === "jpg" || ext === "jpeg" ? "image/jpeg" : "application/octet-stream";
  return { ok: true, bytes, mime, name: text(file.name) };
}

async function seed(): Promise<void> {
  const gla = listFiles("GL-A");
  const glb = listFiles("GL-B");
  const stamp = "2026-11-25T02:00:00.000Z";
  await tx(async (run) => {
    await run(
      `insert into projects (id, code, name, phase, owner_name, root_key, ledger_id, revision, dir_note, updated_at)
       values
       ('gla','GL-2026-A','干线连接线工程 A（演示）','施工图审查','陈衡','GL-A','ledger-gla',1,'',$1),
       ('glb','GL-2026-B','支线立交工程 B（演示）','初测','林管','GL-B','ledger-glb',1,'',$1)`,
      [stamp],
    );
    await run(
      `insert into project_access (project_id, actor_id, access) values
       ('gla','chen','member'),
       ('gla','zhou','reviewer'),
       ('gla','lin','admin'),
       ('glb','lin','admin')`,
    );
    await run(
      `insert into settings (key, value) values ('nas_offline','0')`,
    );
    const insertFile = async (projectId: string, ent: { rel: string; name: string; ext: string; size: number; mtime: string }) => {
      await run(
        `insert into files (id, project_id, rel_path, name, ext, size_bytes, mtime, available)
         values ($1,$2,$3,$4,$5,$6,$7,true)`,
        [fileIdFor(projectId, ent.rel), projectId, ent.rel, ent.name, ent.ext, ent.size, ent.mtime],
      );
    };
    for (const ent of gla) await insertFile("gla", ent);
    for (const ent of glb) await insertFile("glb", ent);
    const topics: Array<[string, string, number]> = [
      ["tp-base", "基础资料", 1],
      ["tp-submit", "送审成果", 2],
      ["tp-opinion", "审查意见", 3],
      ["tp-reply", "修编回复", 4],
      ["tp-deliver", "交付成果", 5],
    ];
    for (const [id, name, sort] of topics) {
      await run(
        `insert into topics (id, project_id, parent_id, name, sort_order, note) values ($1,'gla',null,$2,$3,'')`,
        [id, name, sort],
      );
    }
    const preset: Array<[string, string]> = [
      ["tp-base", "01_基础资料/项目基本资料.pdf"],
      ["tp-submit", "02_送审成果/B03_二修收件01/涵洞设计说明.pdf"],
      ["tp-opinion", "03_审查意见/原审意见.pdf"],
      ["tp-reply", "04_修编回复/二修回复说明.pdf"],
    ];
    for (const [topicId, rel] of preset) {
      await run("insert into topic_files (topic_id, file_id) values ($1,$2)", [topicId, fileIdFor("gla", rel)]);
    }
    await run(
      `insert into deliverable_groups (id, project_id, discipline, name, current_version_id, delivery_version_id, revision)
       values ('dg-culvert','gla','桥涵','涵洞设计说明','ver-b03',null,1)`,
    );
    const versionSeed: Array<[string, string, string, string, string | null, string, number]> = [
      ["ver-b01", "B01", "原审版", "2026-09-28", "2026-09-28", "关联第一轮原审", 1],
      ["ver-b02", "B02", "一修版", "2026-10-23", "2026-10-23", "关联第一轮复核", 2],
      ["ver-b03", "B03", "二修收件 01", "2026-10-28", null, "初始化为当前送审版", 3],
      ["ver-b04", "B04", "二修收件 02", "2026-10-31", "2026-10-31", "初始化为最新收件，待确认", 4],
    ];
    for (const [id, label, title, received, signed, note, sort] of versionSeed) {
      await run(
        `insert into versions (id, group_id, label, title, received_on, signed_on, note, sort_order)
         values ($1,'dg-culvert',$2,$3,$4,$5,$6,$7)`,
        [id, label, title, received, signed, note, sort],
      );
    }
    const versionPaths: Array<[string, string]> = [
      ["ver-b01", "02_送审成果/B01_原审版/涵洞设计说明.pdf"],
      ["ver-b02", "02_送审成果/B02_一修版/涵洞设计说明.pdf"],
      ["ver-b03", "02_送审成果/B03_二修收件01/涵洞设计说明.pdf"],
      ["ver-b04", "02_送审成果/B04_二修收件02/涵洞设计说明.pdf"],
    ];
    for (const [versionId, rel] of versionPaths) {
      await run("insert into version_files (version_id, file_id) values ($1,$2)", [versionId, fileIdFor("gla", rel)]);
    }
    await run(
      `insert into reviews (id, project_id, kind, held_on, conclusion, version_id, people) values
       ('rv-1','gla','原审','2026-09-30','原则通过，按意见修编','ver-b01','周岚、陈衡'),
       ('rv-2','gla','一修复核','2026-10-24','待复核','ver-b02','周岚')`,
    );
    await run(
      `insert into review_comments (
         id, review_id, discipline, stake, title, opinion, source_note, source_file_id,
         reply, revision_version_id, revision_file_id, check_result, check_on, checker,
         updated_by, updated_at, revision
       ) values (
         'cm-1','rv-1','桥涵','K1+340','K1+340 涵洞调整复核',
         '请复核涵洞设置及原排水出路','原审意见.pdf · 桥涵专业',$1,
         '修编版调整了该处涵洞及排水安排，详见二修回复说明','ver-b04',$2,
         '', null, '', '', '', 1
       )`,
      [fileIdFor("gla", "03_审查意见/原审意见.pdf"), fileIdFor("gla", "02_送审成果/B04_二修收件02/涵洞设计说明.pdf")],
    );
    await run(
      `insert into todos (id, project_id, title, owner_name, due_on, status, review_id, created_at) values
       ('td-1','gla','补齐二修回复签章','陈衡','2026-11-28','open','rv-2',$1),
       ('td-2','gla','确认测量说明成组','陈衡','2026-11-26','open','',$1),
       ('td-3','glb','完成初测外业核对','林管','2026-12-02','open','',$1)`,
      [stamp],
    );
  });
}

async function dump(): Promise<void> {
  if (dbSource !== "pglite") return;
  const data: Record<string, Record<string, unknown>[]> = {};
  for (const table of TABLES) {
    data[table] = await query(`select * from ${table}`);
  }
  await mkdir(dirname(SNAPSHOT), { recursive: true });
  const payload = JSON.stringify({ v: 1, data });
  const tmp = `${SNAPSHOT}.tmp`;
  await writeFile(tmp, payload);
  await rename(tmp, SNAPSHOT);
}

async function readSnapshot(): Promise<Record<string, Record<string, unknown>[]> | null> {
  if (!existsSync(SNAPSHOT)) return null;
  try {
    const raw = JSON.parse(await readFile(SNAPSHOT, "utf8")) as { v?: number; data?: Record<string, Record<string, unknown>[]> };
    if (raw.v !== 1 || !raw.data) return null;
    return raw.data;
  } catch {
    return null;
  }
}

async function restore(data: Record<string, Record<string, unknown>[]>): Promise<void> {
  await tx(async (run) => {
    for (const table of [...TABLES].reverse()) {
      await run(`delete from ${table}`);
    }
    for (const table of TABLES) {
      const columns = COLUMNS[table];
      for (const row of data[table] ?? []) {
        const values = columns.map((column) => (column in row ? row[column] : null));
        const marks = columns.map((_, index) => `$${index + 1}`).join(",");
        await run(`insert into ${table} (${columns.join(",")}) values (${marks})`, values);
      }
    }
  });
}

