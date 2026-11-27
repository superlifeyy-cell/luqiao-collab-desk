export type ActorRole = "member" | "reviewer" | "guest" | "admin";

export type Actor = {
  id: string;
  name: string;
  role: ActorRole;
  title: string;
};

export type Session = {
  actor: Actor;
  actors: Actor[];
};

export type Caps = {
  editMaterials: boolean;
  review: boolean;
  mark: boolean;
  admin: boolean;
};

export type Project = {
  id: string;
  code: string;
  name: string;
  phase: string;
  ownerName: string;
  rootKey: string;
  ledgerId: string;
  revision: number;
  dirNote: string;
  updatedAt: string;
};

export type FileRow = {
  id: string;
  projectId: string;
  relPath: string;
  name: string;
  ext: string;
  sizeBytes: number;
  mtime: string;
  available: boolean;
};

export type Topic = {
  id: string;
  projectId: string;
  parentId: string | null;
  name: string;
  sortOrder: number;
  note: string;
  isPublic: boolean;
};

export type TopicLink = { topicId: string; fileId: string };

export type Group = {
  id: string;
  projectId: string;
  discipline: string;
  name: string;
  currentVersionId: string | null;
  deliveryVersionId: string | null;
  latestVersionId: string | null;
  revision: number;
};

export type Version = {
  id: string;
  groupId: string;
  label: string;
  title: string;
  receivedOn: string;
  signedOn: string | null;
  note: string;
  sortOrder: number;
};

export type VersionFile = { versionId: string; fileId: string };

export type Review = {
  id: string;
  projectId: string;
  kind: string;
  heldOn: string;
  conclusion: string;
  versionId: string | null;
  people: string;
  place: string;
};

export type Comment = {
  id: string;
  reviewId: string;
  discipline: string;
  stake: string;
  title: string;
  opinion: string;
  sourceNote: string;
  sourceFileId: string | null;
  reply: string;
  revisionVersionId: string | null;
  revisionFileId: string | null;
  checkResult: string;
  checkOn: string | null;
  checker: string;
  updatedBy: string;
  updatedAt: string;
  revision: number;
};

export type Todo = {
  id: string;
  projectId: string;
  title: string;
  ownerName: string;
  dueOn: string;
  status: "open" | "done";
  reviewId: string;
  commentId: string;
  createdAt: string;
};

export type Candidate = {
  key: string;
  name: string;
  discipline: string;
  fileIds: string[];
};

export type Person = { name: string; title: string; access: string };

export type ProjectBundle = {
  denied: boolean;
  message: string;
  actor: Actor;
  caps: Caps;
  project: Project | null;
  files: FileRow[];
  topics: Topic[];
  links: TopicLink[];
  groups: Group[];
  versions: Version[];
  versionFiles: VersionFile[];
  reviews: Review[];
  comments: Comment[];
  todos: Todo[];
  people: Person[];
  candidates: Candidate[];
  library: LibraryRef[];
  contacts: ProjectContact[];
  meta: ProjectMeta;
  children: ChildProject[];
  sharedTopics: SharedTopic[];
  stages: string[];
  nasOffline: boolean;
};

export type ProjectMeta = {
  progress: string;
  negotiate: string;
  deadline: string;
  place: string;
  pinned: boolean;
  parentId: string;
  parentName: string;
  color: string;
  client: string;
  startedOn: string;
};

export type ChildProject = { id: string; name: string; phase: string };

export type SharedTopic = { name: string; note: string };

export type LibraryItem = {
  id: string;
  kind: string;
  code: string;
  title: string;
  status: string;
  replacedBy: string;
  note: string;
};

export type LibraryRef = LibraryItem & { cited: boolean };

export type Contact = {
  id: string;
  name: string;
  org: string;
  phone: string;
};

export type ProjectContact = Contact & { role: string };

export type ProjectCard = {
  id: string;
  code: string;
  name: string;
  phase: string;
  ownerName: string;
  nextNode: string;
  nextDate: string;
  reviewRound: string;
  progress: string;
  deadline: string;
  place: string;
  pinned: boolean;
  parentName: string;
  color: string;
  client: string;
  negotiate: string;
  startedOn: string;
};

export type AgendaItem = {
  id: string;
  date: string;
  kind: "todo" | "review" | "deadline";
  title: string;
  projectId: string;
  projectName: string;
  reviewId: string;
  todoId: string;
  commentId: string;
  done: boolean;
};

export type KnowledgeNote = {
  id: string;
  projectId: string;
  projectName: string;
  title: string;
  body: string;
  revision: number;
  updatedAt: string;
};

export type Workbench = {
  actor: Actor;
  caps: Caps;
  projects: ProjectCard[];
  todos: Array<Todo & { projectName: string }>;
  pendingComments: Array<Comment & { projectId: string; projectName: string; reviewKind: string }>;
  agenda: AgendaItem[];
  nasOffline: boolean;
};
