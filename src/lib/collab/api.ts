import { createServerFn } from "@tanstack/react-start";

function str(data: unknown, key: string): string {
  if (!data || typeof data !== "object" || !(key in data)) throw new Error("缺少参数");
  const value = (data as Record<string, unknown>)[key];
  if (typeof value !== "string") throw new Error("参数不正确");
  return value;
}

function opt(data: unknown, key: string): string {
  if (!data || typeof data !== "object" || !(key in data)) return "";
  const value = (data as Record<string, unknown>)[key];
  if (value == null || value === "") return "";
  if (typeof value !== "string") throw new Error("参数不正确");
  return value;
}

function obj(data: unknown): Record<string, unknown> {
  if (!data || typeof data !== "object") throw new Error("缺少参数");
  return data as Record<string, unknown>;
}

async function store() {
  return import("./store.server");
}

export const getSession = createServerFn({ method: "GET" }).handler(async () => {
  const s = await store();
  return s.getSession();
});

export const setSession = createServerFn({ method: "POST" })
  .validator((data: unknown) => ({ actorId: str(data, "actorId") }))
  .handler(async ({ data }) => {
    const s = await store();
    return s.setSession(data.actorId);
  });

export const getWorkbench = createServerFn({ method: "GET" }).handler(async () => {
  const s = await store();
  return s.getWorkbench();
});

export const listProjects = createServerFn({ method: "GET" }).handler(async () => {
  const s = await store();
  return s.listProjects();
});

export const getAgenda = createServerFn({ method: "GET" }).handler(async () => {
  const s = await store();
  return s.getAgenda();
});

export const getProject = createServerFn({ method: "GET" })
  .validator((data: unknown) => ({ projectId: str(data, "projectId") }))
  .handler(async ({ data }) => {
    const s = await store();
    return s.getProject(data.projectId);
  });

export const refreshDirectory = createServerFn({ method: "POST" })
  .validator((data: unknown) => ({ projectId: str(data, "projectId") }))
  .handler(async ({ data }) => {
    const s = await store();
    return s.refreshDirectory(data.projectId);
  });

export const addTopic = createServerFn({ method: "POST" })
  .validator((data: unknown) => ({ projectId: str(data, "projectId"), name: str(data, "name") }))
  .handler(async ({ data }) => {
    const s = await store();
    await s.addTopic(data.projectId, data.name);
    return { ok: true };
  });

export const saveTopicNote = createServerFn({ method: "POST" })
  .validator((data: unknown) => ({ topicId: str(data, "topicId"), note: str(data, "note") }))
  .handler(async ({ data }) => {
    const s = await store();
    await s.saveTopicNote(data.topicId, data.note);
    return { ok: true };
  });

export const addRef = createServerFn({ method: "POST" })
  .validator((data: unknown) => ({ topicId: str(data, "topicId"), fileId: str(data, "fileId") }))
  .handler(async ({ data }) => {
    const s = await store();
    const message = await s.addRef(data.topicId, data.fileId);
    return { message };
  });

export const removeRef = createServerFn({ method: "POST" })
  .validator((data: unknown) => ({ topicId: str(data, "topicId"), fileId: str(data, "fileId") }))
  .handler(async ({ data }) => {
    const s = await store();
    await s.removeRef(data.topicId, data.fileId);
    return { ok: true };
  });

export const rebindFile = createServerFn({ method: "POST" })
  .validator((data: unknown) => {
    const raw = str(data, "scope");
    const scope: "one" | "all" = raw === "all" ? "all" : "one";
    if (raw !== "one" && raw !== "all") throw new Error("关联范围不正确");
    return {
      fromFileId: str(data, "fromFileId"),
      toFileId: str(data, "toFileId"),
      topicId: str(data, "topicId"),
      scope,
    };
  })
  .handler(async ({ data }) => {
    const s = await store();
    await s.rebind(data.fromFileId, data.toFileId, data.topicId, data.scope);
    return { ok: true };
  });

export const confirmGroup = createServerFn({ method: "POST" })
  .validator((data: unknown) => {
    const raw = obj(data);
    const fileIds = raw.fileIds;
    if (!Array.isArray(fileIds) || fileIds.some((id) => typeof id !== "string")) throw new Error("候选文件不正确");
    return {
      projectId: str(data, "projectId"),
      name: str(data, "name"),
      discipline: str(data, "discipline"),
      fileIds,
    };
  })
  .handler(async ({ data }) => {
    const s = await store();
    await s.confirmGroup(data.projectId, data.name, data.discipline, data.fileIds);
    return { ok: true };
  });

export const setMark = createServerFn({ method: "POST" })
  .validator((data: unknown) => {
    const raw = str(data, "kind");
    const kind: "current" | "delivery" = raw === "delivery" ? "delivery" : "current";
    if (raw !== "current" && raw !== "delivery") throw new Error("标识不正确");
    const revision = obj(data).baseRevision;
    if (typeof revision !== "number") throw new Error("缺少修订号");
    return { groupId: str(data, "groupId"), versionId: str(data, "versionId"), kind, baseRevision: revision };
  })
  .handler(async ({ data }) => {
    const s = await store();
    await s.setMark(data.groupId, data.versionId, data.kind, data.baseRevision);
    return { ok: true };
  });

export const saveComment = createServerFn({ method: "POST" })
  .validator((data: unknown) => {
    const revision = obj(data).baseRevision;
    if (typeof revision !== "number") throw new Error("缺少修订号");
    return {
      commentId: str(data, "commentId"),
      reply: str(data, "reply"),
      revisionFileId: str(data, "revisionFileId"),
      opinion: str(data, "opinion"),
      checkResult: str(data, "checkResult"),
      checkOn: str(data, "checkOn"),
      baseRevision: revision,
    };
  })
  .handler(async ({ data }) => {
    const s = await store();
    await s.saveComment(data);
    return { ok: true };
  });

export const createTodo = createServerFn({ method: "POST" })
  .validator((data: unknown) => ({
    projectId: str(data, "projectId"),
    title: str(data, "title"),
    dueOn: str(data, "dueOn"),
    reviewId: opt(data, "reviewId"),
    commentId: opt(data, "commentId"),
  }))
  .handler(async ({ data }) => {
    const s = await store();
    const id = await s.createTodo(data.projectId, data.title, data.dueOn, data.reviewId, data.commentId);
    return { id };
  });

export const setTodoStatus = createServerFn({ method: "POST" })
  .validator((data: unknown) => {
    const raw = str(data, "status");
    const status: "open" | "done" = raw === "done" ? "done" : "open";
    if (raw !== "open" && raw !== "done") throw new Error("状态不正确");
    return { todoId: str(data, "todoId"), status };
  })
  .handler(async ({ data }) => {
    const s = await store();
    await s.setTodoStatus(data.todoId, data.status);
    return { ok: true };
  });

export const setNas = createServerFn({ method: "POST" })
  .validator((data: unknown) => {
    const offline = obj(data).offline;
    if (typeof offline !== "boolean") throw new Error("缺少目录状态");
    return { offline };
  })
  .handler(async ({ data }) => {
    const s = await store();
    await s.setNas(data.offline);
    return { ok: true };
  });

export const probeFile = createServerFn({ method: "POST" })
  .validator((data: unknown) => ({ projectId: str(data, "projectId") }))
  .handler(async ({ data }) => {
    const s = await store();
    const message = await s.probeFile(data.projectId);
    return { message };
  });

export const setPhase = createServerFn({ method: "POST" })
  .validator((data: unknown) => ({ projectId: str(data, "projectId"), phase: str(data, "phase") }))
  .handler(async ({ data }) => {
    const s = await store();
    await s.setPhase(data.projectId, data.phase);
    return { ok: true };
  });

export const setConclusion = createServerFn({ method: "POST" })
  .validator((data: unknown) => ({ reviewId: str(data, "reviewId"), conclusion: str(data, "conclusion") }))
  .handler(async ({ data }) => {
    const s = await store();
    await s.setConclusion(data.reviewId, data.conclusion);
    return { ok: true };
  });

export const getLibrary = createServerFn({ method: "GET" }).handler(async () => {
  const s = await store();
  return s.getLibrary();
});

export const getContacts = createServerFn({ method: "GET" }).handler(async () => {
  const s = await store();
  return s.getContacts();
});

export const exportLedger = createServerFn({ method: "GET" }).handler(async () => {
  const s = await store();
  return s.ledgerCsv();
});

export const renameDemo = createServerFn({ method: "POST" })
  .validator((data: unknown) => ({ fileId: str(data, "fileId") }))
  .handler(async ({ data }) => {
    const s = await store();
    const message = await s.renameDemo(data.fileId);
    return { message };
  });

function bool(data: unknown, key: string): boolean {
  const value = obj(data)[key];
  if (typeof value !== "boolean") throw new Error("参数不正确");
  return value;
}

export const saveMeta = createServerFn({ method: "POST" })
  .validator((data: unknown) => ({
    projectId: str(data, "projectId"),
    progress: str(data, "progress"),
    negotiate: str(data, "negotiate"),
    deadline: str(data, "deadline"),
    place: str(data, "place"),
    pinned: bool(data, "pinned"),
    color: str(data, "color"),
    client: str(data, "client"),
    startedOn: str(data, "startedOn"),
  }))
  .handler(async ({ data }) => {
    const s = await store();
    await s.saveMeta(data.projectId, data);
    return { ok: true };
  });

export const createChild = createServerFn({ method: "POST" })
  .validator((data: unknown) => ({ projectId: str(data, "projectId"), name: str(data, "name") }))
  .handler(async ({ data }) => {
    const s = await store();
    const id = await s.createChild(data.projectId, data.name);
    return { id };
  });

export const setTopicPublic = createServerFn({ method: "POST" })
  .validator((data: unknown) => ({ topicId: str(data, "topicId"), isPublic: bool(data, "isPublic") }))
  .handler(async ({ data }) => {
    const s = await store();
    await s.setTopicPublic(data.topicId, data.isPublic);
    return { ok: true };
  });

export const createReview = createServerFn({ method: "POST" })
  .validator((data: unknown) => ({
    projectId: str(data, "projectId"),
    kind: str(data, "kind"),
    heldOn: str(data, "heldOn"),
    place: str(data, "place"),
    people: str(data, "people"),
  }))
  .handler(async ({ data }) => {
    const s = await store();
    const id = await s.createReview(data.projectId, data.kind, data.heldOn, data.place, data.people);
    return { id };
  });

export const addComment = createServerFn({ method: "POST" })
  .validator((data: unknown) => ({
    reviewId: str(data, "reviewId"),
    discipline: str(data, "discipline"),
    stake: str(data, "stake"),
    title: str(data, "title"),
    opinion: str(data, "opinion"),
    sourceFileId: opt(data, "sourceFileId"),
    revisionFileId: opt(data, "revisionFileId"),
  }))
  .handler(async ({ data }) => {
    const s = await store();
    const id = await s.addComment(
      data.reviewId,
      data.discipline,
      data.stake,
      data.title,
      data.opinion,
      data.sourceFileId,
      data.revisionFileId,
    );
    return { id };
  });

export const addStage = createServerFn({ method: "POST" })
  .validator((data: unknown) => ({ name: str(data, "name") }))
  .handler(async ({ data }) => {
    const s = await store();
    await s.addStage(data.name);
    return { ok: true };
  });

export const listStages = createServerFn({ method: "GET" }).handler(async () => {
  const s = await store();
  return s.listStages();
});

export const listKnowledge = createServerFn({ method: "GET" }).handler(async () => {
  const s = await store();
  return s.listKnowledge();
});

export const saveKnowledge = createServerFn({ method: "POST" })
  .validator((data: unknown) => ({
    id: str(data, "id"),
    projectId: str(data, "projectId"),
    title: str(data, "title"),
    body: str(data, "body"),
  }))
  .handler(async ({ data }) => {
    const s = await store();
    await s.saveKnowledge(data.id, data.projectId, data.title, data.body);
    return { ok: true };
  });

export const applyTemplate = createServerFn({ method: "POST" })
  .validator((data: unknown) => ({ itemId: str(data, "itemId"), projectId: str(data, "projectId") }))
  .handler(async ({ data }) => {
    const s = await store();
    const message = await s.applyTemplate(data.itemId, data.projectId);
    return { message };
  });
