import { Link } from "@tanstack/react-router";
import { clsx } from "clsx";
import { ChevronRight, FileText, Folder, Inbox, Layers, LocateFixed, MessageSquare, Minus, Plus, StickyNote } from "lucide-react";
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import type { ProjectBundle, Review } from "@/lib/collab/types";
import { fileKind } from "@/lib/collab/format";
import { Button } from "@/components/ui";

type Kind = "root" | "folder" | "file" | "topic" | "group" | "version" | "shared" | "candidate" | "card" | "hub";

type MapNode = {
  id: string;
  parent: string | null;
  kind: Kind;
  label: string;
  sub: string;
  fileId: string;
  topicId: string;
  groupId: string;
  versionId: string;
  candidateKey: string;
  path: string;
  stale: boolean;
  badges: string[];
  boxH?: number;
};

export type MindCanvasHandle = {
  popFocus: () => boolean;
};

type Pos = { x: number; y: number; h: number; w: number };

const NODE_W = 224;
const CARD_W = 280;
const GAP_Y = 18;
const GAP_X = 72;

function duplicateNames(files: ProjectBundle["files"]): Set<string> {
  const counts = new Map<string, number>();
  for (const file of files) counts.set(file.name, (counts.get(file.name) ?? 0) + 1);
  const names = new Set<string>();
  for (const [name, count] of counts) if (count > 1) names.add(name);
  return names;
}

function commonDir(paths: string[]): string {
  const dirs = paths.map((path) => path.split("/").slice(0, -1));
  if (!dirs.length) return "";
  const first = dirs[0] ?? [];
  let length = first.length;
  for (const parts of dirs) {
    let index = 0;
    while (index < length && parts[index] === first[index]) index += 1;
    length = index;
  }
  return first.slice(0, length).join("/");
}

function blankNode(partial: Pick<MapNode, "id" | "parent" | "kind" | "label" | "sub"> & Partial<MapNode>): MapNode {
  return {
    fileId: "",
    topicId: "",
    groupId: "",
    versionId: "",
    candidateKey: "",
    path: "",
    stale: false,
    badges: [],
    ...partial,
  };
}

function folderSummary(dir: { children: { children: unknown[]; files: { ext: string }[] }[]; files: { ext: string }[] }): string {
  const counts = new Map<string, number>();
  const walk = (current: { children: { children: unknown[]; files: { ext: string }[] }[]; files: { ext: string }[] }) => {
    for (const file of current.files) {
      const kind = fileKind(file.ext);
      counts.set(kind, (counts.get(kind) ?? 0) + 1);
    }
    for (const child of current.children) walk(child as typeof current);
  };
  walk(dir);
  const parts = [...counts.entries()].map(([kind, count]) => `${kind} ${count}`);
  if (dir.children.length) parts.unshift(`${dir.children.length} 个文件夹`);
  return parts.join(" · ") || "空文件夹";
}

function cardBoxHeight(bundle: ProjectBundle): number {
  const todos = Math.min(bundle.todos.filter((todo) => todo.status === "open").length, 4);
  const people = Math.min(bundle.contacts.length, 5);
  const reviews = Math.min(bundle.reviews.length, 6);
  const height = 72 + 72 + 28 + Math.max(todos, 1) * 36 + 28 + Math.max(people, 1) * 32 + 28 + Math.max(reviews, 1) * 40 + 12;
  return Math.min(height, 560);
}

function nodeHeight(node: MapNode): number {
  if (node.boxH) return node.boxH;
  const lines = Math.min(3, Math.max(1, Math.ceil(node.label.length / 12)));
  const subLines = Math.min(3, Math.max(1, Math.ceil(node.sub.length / 16)));
  const badgeRows = node.badges.length ? Math.ceil(node.badges.length / 2) : 0;
  return 16 + lines * 20 + subLines * 16 + badgeRows * 22;
}

function nodeWidth(node: MapNode): number {
  return node.kind === "card" ? CARD_W : NODE_W;
}

function buildNodes(bundle: ProjectBundle): MapNode[] {
  const project = bundle.project;
  if (!project) return [];
  const dups = duplicateNames(bundle.files);
  const nodes: MapNode[] = [
    {
      id: "root",
      parent: null,
      kind: "root",
      label: project.name,
      sub: [project.code, ...bundle.groups.flatMap((group) => {
        const version = bundle.versions.find((item) => item.id === group.currentVersionId);
        return version ? [`送审 ${version.label}`] : [];
      })].join(" · "),
      fileId: "",
      topicId: "",
      groupId: "",
      versionId: "",
      candidateKey: "",
      path: "",
      stale: false,
      badges: [project.phase, bundle.meta.negotiate, bundle.meta.progress, bundle.meta.deadline ? `截止 ${bundle.meta.deadline}` : ""].filter(Boolean),
      boxH: 168,
    },
    {
      id: "card",
      parent: "root",
      kind: "card",
      label: "项目卡片",
      sub: bundle.meta.client || "委托单位未填",
      fileId: "",
      topicId: "",
      groupId: "",
      versionId: "",
      candidateKey: "",
      path: "",
      stale: false,
      badges: [],
      boxH: cardBoxHeight(bundle),
    },
    {
      id: "hub:files",
      parent: "root",
      kind: "hub",
      label: "项目文件",
      sub: "原目录集中在这里",
      fileId: "",
      topicId: "",
      groupId: "",
      versionId: "",
      candidateKey: "",
      path: "",
      stale: false,
      badges: [],
    },
    {
      id: "hub:topics",
      parent: "root",
      kind: "hub",
      label: "业务主题",
      sub: "按用途挂引用",
      fileId: "",
      topicId: "",
      groupId: "",
      versionId: "",
      candidateKey: "",
      path: "",
      stale: false,
      badges: [],
    },
  ];

  type Dir = { path: string; name: string; children: Dir[]; files: ProjectBundle["files"] };
  const top: Dir = { path: "", name: "", children: [], files: [] };
  const ensure = (parent: Dir, path: string, name: string) => {
    let child = parent.children.find((item) => item.path === path);
    if (!child) {
      child = { path, name, children: [], files: [] };
      parent.children.push(child);
    }
    return child;
  };
  for (const file of bundle.files) {
    const parts = file.relPath.split("/");
    let parent = top;
    for (let index = 0; index < parts.length - 1; index += 1) {
      parent = ensure(parent, parts.slice(0, index + 1).join("/"), parts[index] ?? "");
    }
    parent.files.push(file);
  }
  const addDir = (dir: Dir, parentId: string) => {
    const id = `dir:${dir.path}`;
    nodes.push({
      id,
      parent: parentId,
      kind: "folder",
      label: dir.name,
      sub: folderSummary(dir),
      fileId: "",
      topicId: "",
      groupId: "",
      versionId: "",
      candidateKey: "",
      path: dir.path,
      stale: false,
      badges: [],
    });
    for (const child of dir.children) addDir(child, id);
    for (const file of dir.files) {
      nodes.push({
        id: `file:${file.id}`,
        parent: id,
        kind: "file",
        label: file.name,
        sub: !file.available ? "引用失效" : dups.has(file.name) ? file.relPath : fileKind(file.ext),
        fileId: file.id,
        topicId: "",
        groupId: "",
        versionId: "",
        candidateKey: "",
        path: file.relPath,
        stale: !file.available,
        badges: [],
      });
    }
  };
  for (const child of top.children) addDir(child, "hub:files");

  const topics = [...bundle.topics].sort((a, b) => a.sortOrder - b.sortOrder);
  for (const topic of topics) {
    const parent =
      topic.name === "收集箱"
        ? "root"
        : topic.parentId && topics.some((item) => item.id === topic.parentId && item.name !== "收集箱")
          ? `topic:${topic.parentId}`
          : "hub:topics";
    nodes.push({
      id: `topic:${topic.id}`,
      parent,
      kind: "topic",
      label: topic.name,
      sub: topic.name === "收集箱" ? "先放着，以后再整理" : topic.note ? "有备注" : "主题",
      fileId: "",
      topicId: topic.id,
      groupId: "",
      versionId: "",
      candidateKey: "",
      path: "",
      stale: false,
      badges: [topic.isPublic ? "公共" : "", topic.note ? "备注" : ""].filter(Boolean),
    });
    for (const link of bundle.links.filter((item) => item.topicId === topic.id)) {
      const file = bundle.files.find((item) => item.id === link.fileId);
      nodes.push({
        id: `ref:${topic.id}:${link.fileId}`,
        parent: `topic:${topic.id}`,
        kind: "file",
        label: file?.name ?? "缺失文件",
        sub: !file?.available ? "引用失效" : file && dups.has(file.name) ? file.relPath : "引用",
        fileId: link.fileId,
        topicId: topic.id,
        groupId: "",
        versionId: "",
        candidateKey: "",
        path: file?.relPath ?? "",
        stale: !file?.available,
        badges: [],
      });
    }
  }

  for (const shared of bundle.sharedTopics) {
    nodes.push({
      id: `shared:${shared.name}`,
      parent: "hub:topics",
      kind: "shared",
      label: shared.name,
      sub: "主项目公共主题",
      fileId: "",
      topicId: "",
      groupId: "",
      versionId: "",
      candidateKey: "",
      path: shared.note,
      stale: false,
      badges: ["只读"],
    });
  }

  for (const group of bundle.groups) {
    const versions = bundle.versions.filter((item) => item.groupId === group.id);
    const latest = versions.find((version) => version.id === group.latestVersionId);
    const current = versions.find((version) => version.id === group.currentVersionId);
    const delivery = versions.find((version) => version.id === group.deliveryVersionId);
    const paths = versions
      .map((version) => bundle.versionFiles.find((item) => item.versionId === version.id)?.fileId)
      .map((fileId) => bundle.files.find((file) => file.id === fileId)?.relPath ?? "")
      .filter(Boolean);
    const dir = commonDir(paths);
    nodes.push({
      id: `group:${group.id}`,
      parent: dir ? `dir:${dir}` : "root",
      kind: "group",
      label: group.name,
      sub: `${versions.length} 个版本`,
      fileId: "",
      topicId: "",
      groupId: group.id,
      versionId: "",
      candidateKey: "",
      path: dir,
      stale: false,
      badges: [
        latest ? `最新 ${latest.label}` : "",
        current ? `送审 ${current.label}` : "",
        delivery ? `定稿 ${delivery.label}` : "",
      ].filter(Boolean),
    });
    for (const version of versions) {
      const fileId = bundle.versionFiles.find((item) => item.versionId === version.id)?.fileId ?? "";
      const file = bundle.files.find((item) => item.id === fileId);
      nodes.push({
        id: `version:${version.id}`,
        parent: `group:${group.id}`,
        kind: "version",
        label: `${version.label} ${version.title}`,
        sub: [version.receivedOn ? `收件 ${version.receivedOn}` : "", version.signedOn ? `落款 ${version.signedOn}` : "落款未注明", version.note]
          .filter(Boolean)
          .join(" · "),
        fileId,
        topicId: "",
        groupId: group.id,
        versionId: version.id,
        candidateKey: "",
        path: file?.relPath ?? "",
        stale: !file?.available,
        badges: [
          version.id === group.latestVersionId ? "最新" : "",
          version.id === group.currentVersionId ? "送审" : "",
          version.id === group.deliveryVersionId ? "定稿" : "",
        ].filter(Boolean),
      });
      const attached = bundle.versionFiles.filter((item) => item.versionId === version.id);
      if (attached.length > 1) {
        nodes[nodes.length - 1]?.badges.push(`${attached.length} 份`);
        for (const item of attached) {
          const attachedFile = bundle.files.find((entry) => entry.id === item.fileId);
          if (!attachedFile) continue;
          nodes.push({
            id: `vfile:${version.id}:${attachedFile.id}`,
            parent: `version:${version.id}`,
            kind: "file",
            label: attachedFile.name.includes("计算书") ? "计算书" : attachedFile.name.includes("说明") ? "说明" : attachedFile.name,
            sub: attachedFile.name,
            fileId: attachedFile.id,
            topicId: "",
            groupId: group.id,
            versionId: version.id,
            candidateKey: "",
            path: attachedFile.relPath,
            stale: !attachedFile.available,
            badges: [],
          });
        }
      }
    }
  }

  for (const candidate of bundle.candidates) {
    const paths = candidate.fileIds
      .map((fileId) => bundle.files.find((file) => file.id === fileId)?.relPath ?? "")
      .filter(Boolean);
    const dir = commonDir(paths);
    nodes.push({
      id: `cand:${candidate.key}`,
      parent: dir ? `dir:${dir}` : "root",
      kind: "candidate",
      label: candidate.name,
      sub: "候选，确认后才成组",
      fileId: "",
      topicId: "",
      groupId: "",
      versionId: "",
      candidateKey: candidate.key,
      path: dir,
      stale: false,
      badges: [`${candidate.fileIds.length} 份`],
    });
  }
  return nodes;
}

function defaultCollapsed(nodes: MapNode[]): Set<string> {
  const next = new Set<string>();
  for (const node of nodes) {
    if (node.kind !== "folder" && node.kind !== "topic" && node.kind !== "group" && node.kind !== "hub") continue;
    if (nodes.some((child) => child.parent === node.id)) next.add(node.id);
  }
  return next;
}

function layout(nodes: MapNode[], collapsed: Set<string>, omitted: Set<string>, focusId: string | null): Map<string, Pos> {
  const byParent = new Map<string | null, MapNode[]>();
  for (const node of nodes) {
    const list = byParent.get(node.parent) ?? [];
    list.push(node);
    byParent.set(node.parent, list);
  }
  const rootId = focusId && nodes.some((node) => node.id === focusId) ? focusId : "root";
  const pos = new Map<string, Pos>();
  const kids = (id: string) =>
    collapsed.has(id) ? [] : (byParent.get(id) ?? []).filter((node) => !omitted.has(node.id));
  const rightOf = (id: string) => kids(id).filter((node) => node.kind !== "card");
  const leftOf = (id: string) => kids(id).filter((node) => node.kind === "card");
  const measure = (id: string): number => {
    const node = nodes.find((item) => item.id === id);
    if (!node) return 0;
    const right = rightOf(id);
    const own = nodeHeight(node);
    const leftH = leftOf(id).reduce((max, child) => Math.max(max, measure(child.id)), 0);
    if (!right.length) return Math.max(own, leftH);
    const sum = right.reduce((total, child) => total + measure(child.id), 0) + GAP_Y * (right.length - 1);
    return Math.max(own, sum, leftH);
  };
  const place = (id: string, x: number, top: number) => {
    const node = nodes.find((item) => item.id === id);
    if (!node) return;
    const right = rightOf(id);
    const left = leftOf(id);
    const own = nodeHeight(node);
    const ownW = nodeWidth(node);
    if (!right.length && !left.length) {
      pos.set(id, { x, y: top, h: own, w: ownW });
      return;
    }
    let cursor = top;
    for (const child of right) {
      place(child.id, x + ownW + GAP_X, cursor);
      cursor += measure(child.id) + GAP_Y;
    }
    const first = right[0] ? pos.get(right[0].id) : undefined;
    const last = right.length ? pos.get(right[right.length - 1]!.id) : undefined;
    const mid = first && last ? (first.y + last.y + last.h / 2 + first.h / 2) / 2 - own / 2 : top;
    pos.set(id, { x, y: mid, h: own, w: ownW });
    for (const child of left) {
      const cardH = measure(child.id);
      place(child.id, x - GAP_X - nodeWidth(child), mid + own / 2 - cardH / 2);
    }
  };
  place(rootId, 48, 48);
  let minX = 48;
  let minY = 48;
  for (const item of pos.values()) {
    minX = Math.min(minX, item.x);
    minY = Math.min(minY, item.y);
  }
  const shiftX = minX < 24 ? 24 - minX : 0;
  const shiftY = minY < 24 ? 24 - minY : 0;
  if (shiftX || shiftY) {
    for (const [id, item] of pos) pos.set(id, { ...item, x: item.x + shiftX, y: item.y + shiftY });
  }
  return pos;
}

export const MindCanvas = forwardRef<
  MindCanvasHandle,
  {
    bundle: ProjectBundle;
    selectedFileId: string | null;
    selectedTopicId: string | null;
    selectedVersionId: string | null;
    selectedGroupId: string | null;
    selectedCandidateKey: string | null;
    onSelectFile: (fileId: string) => void;
    onSelectTopic: (topicId: string) => void;
    onSelectGroup: (groupId: string) => void;
    onSelectVersion: (versionId: string) => void;
    onSelectVersionFile: (versionId: string, fileId: string) => void;
    onSelectCandidate: (key: string) => void;
    onDropFile: (topicId: string, fileId: string) => void;
    onOpenReview: (reviewId: string) => void;
    onToggleTodo: (todoId: string, status: "open" | "done") => void;
    onEditProject: () => void;
  }
>(function MindCanvas(
  {
    bundle,
    selectedFileId,
    selectedTopicId,
    selectedVersionId,
    selectedGroupId,
    selectedCandidateKey,
    onSelectFile,
    onSelectTopic,
    onSelectGroup,
    onSelectVersion,
    onSelectVersionFile,
    onSelectCandidate,
    onDropFile,
    onOpenReview,
    onToggleTodo,
    onEditProject,
  },
  ref,
) {
  const nodes = useMemo(() => buildNodes(bundle), [bundle]);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => defaultCollapsed(buildNodes(bundle)));
  const [focusId, setFocusId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [view, setView] = useState<"map" | "thumbs">("map");
  const [hit, setHit] = useState(0);
  const [pan, setPan] = useState({ x: 24, y: 24 });
  const [zoom, setZoom] = useState(0.85);
  const [dragOver, setDragOver] = useState("");
  const viewport = useRef<HTMLDivElement>(null);
  const fitted = useRef(false);
  const skipFit = useRef(false);
  const seenIds = useRef<Set<string>>(new Set(buildNodes(bundle).map((node) => node.id)));
  const snaps = useRef(new Map<string, { pan: { x: number; y: number }; zoom: number; collapsed: string[] }>());
  const viewRef = useRef({ focusId: null as string | null, pan: { x: 24, y: 24 }, zoom: 0.85 });
  const collapsedRef = useRef(collapsed);
  viewRef.current = { focusId, pan, zoom };
  collapsedRef.current = collapsed;

  const forcedOpen = useMemo(() => {
    const open = new Set<string>();
    const needle = query.trim();
    if (!needle) return open;
    const byId = new Map(nodes.map((node) => [node.id, node]));
    for (const node of nodes) {
      if (!node.label.includes(needle) && !node.path.includes(needle)) continue;
      let parent = node.parent;
      while (parent) {
        open.add(parent);
        parent = byId.get(parent)?.parent ?? null;
      }
    }
    return open;
  }, [nodes, query]);

  const hidden = useMemo(() => {
    const next = new Set<string>();
    for (const id of collapsed) if (!forcedOpen.has(id)) next.add(id);
    return next;
  }, [collapsed, forcedOpen]);

  const omitted = useMemo(() => {
    const next = new Set<string>();
    if (!typeFilter) return next;
    for (const node of nodes) {
      if (node.kind !== "file" && node.kind !== "version") continue;
      const file = bundle.files.find((item) => item.id === node.fileId);
      if (file && file.ext !== typeFilter) next.add(node.id);
    }
    return next;
  }, [bundle.files, nodes, typeFilter]);

  const layoutFocus = query.trim() ? null : focusId;
  const pos = useMemo(() => layout(nodes, hidden, omitted, layoutFocus), [nodes, hidden, omitted, layoutFocus]);
  const bounds = useMemo(() => {
    let w = 640;
    let h = 480;
    for (const item of pos.values()) {
      w = Math.max(w, item.x + item.w + 48);
      h = Math.max(h, item.y + item.h + 48);
    }
    return { w, h };
  }, [pos]);

  const showCenter = () => {
    const rect = viewport.current?.getBoundingClientRect();
    if (!rect || rect.width < 40) return;
    if (rect.width < 760) {
      fit();
      return;
    }
    const root = pos.get("root");
    const safe = 0.92;
    setZoom(safe);
    if (!root) return;
    setPan({
      x: Math.max(24, rect.width * 0.46 - (root.x + root.w / 2) * safe),
      y: Math.max(16, rect.height / 2 - (root.y + root.h / 2) * safe),
    });
  };

  const fit = () => {
    const rect = viewport.current?.getBoundingClientRect();
    if (!rect || rect.width < 40) return;
    const narrow = rect.width < 760;
    if (narrow) {
      const anchor = pos.get("card") ?? pos.get("root");
      const anchorW = anchor?.w ?? CARD_W;
      const anchorH = anchor?.h ?? 420;
      const safe = Math.max(0.45, Math.min(1, (rect.width - 20) / (anchorW + 8), (rect.height - 20) / anchorH));
      setZoom(safe);
      setPan(anchor ? { x: 10 - anchor.x * safe, y: 10 - anchor.y * safe } : { x: 10, y: 10 });
      return;
    }
    const next = Math.min(1, (rect.width - 48) / bounds.w, (rect.height - 48) / bounds.h);
    const safe = Math.max(0.45, next);
    setZoom(safe);
    setPan({
      x: Math.max(16, (rect.width - bounds.w * safe) / 2),
      y: Math.max(16, (rect.height - bounds.h * safe) / 2),
    });
  };

  useEffect(() => {
    setCollapsed((current) => {
      const next = new Set(current);
      let changed = false;
      for (const node of nodes) {
        if (seenIds.current.has(node.id)) continue;
        seenIds.current.add(node.id);
        if (node.kind !== "folder" && node.kind !== "topic" && node.kind !== "group" && node.kind !== "hub") continue;
        if (nodes.some((child) => child.parent === node.id)) {
          next.add(node.id);
          changed = true;
        }
      }
      return changed ? next : current;
    });
  }, [nodes]);

  useEffect(() => {
    if (!fitted.current) return;
    if (skipFit.current) {
      skipFit.current = false;
      return;
    }
    const frame = requestAnimationFrame(() => fit());
    return () => cancelAnimationFrame(frame);
  }, [focusId]);

  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const factor = event.deltaY < 0 ? 1.08 : 0.92;
      setZoom((value) => Math.min(1.8, Math.max(0.35, value * factor)));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    const observer = new ResizeObserver(() => {
      if (fitted.current) return;
      if (el.getBoundingClientRect().width < 40) return;
      fitted.current = true;
      showCenter();
    });
    observer.observe(el);
    return () => {
      el.removeEventListener("wheel", onWheel);
      observer.disconnect();
    };
  }, []);

  const matches = useMemo(() => {
    const needle = query.trim();
    if (!needle) return [];
    return nodes.filter((node) => pos.has(node.id) && (node.label.includes(needle) || node.path.includes(needle)));
  }, [nodes, pos, query]);

  const centerOn = (id: string) => {
    const item = pos.get(id);
    const rect = viewport.current?.getBoundingClientRect();
    if (!item || !rect) return;
    setPan({
      x: rect.width / 2 - (item.x + item.w / 2) * zoom,
      y: rect.height / 2 - (item.y + item.h / 2) * zoom,
    });
  };

  const locate = (nextHit: number) => {
    if (!matches.length) return;
    const index = (nextHit + matches.length) % matches.length;
    setHit(index);
    const id = matches[index]?.id;
    if (id) centerOn(id);
  };

  const toneOf = useMemo(() => {
    const byId = new Map(nodes.map((node) => [node.id, node]));
    const tops = nodes.filter((node) => node.parent === "root");
    const map = new Map<string, number>();
    for (const node of nodes) {
      let cursor: MapNode | undefined = node;
      let top = node;
      while (cursor && cursor.parent && cursor.parent !== "root") {
        const parent = byId.get(cursor.parent);
        if (!parent) break;
        top = parent;
        cursor = parent;
      }
      if (top.id === "root") continue;
      const index = tops.findIndex((item) => item.id === top.id);
      if (index >= 0) map.set(node.id, index % 4);
    }
    return map;
  }, [nodes]);

  const crumbs = useMemo(() => {
    if (!focusId) return [];
    const byId = new Map(nodes.map((node) => [node.id, node]));
    const chain: MapNode[] = [];
    let cursor: string | null = focusId;
    while (cursor) {
      const node = byId.get(cursor);
      if (!node) break;
      chain.push(node);
      cursor = node.parent;
    }
    return chain.reverse();
  }, [focusId, nodes]);

  const remember = () => {
    const current = viewRef.current;
    snaps.current.set(current.focusId ?? "root", {
      pan: current.pan,
      zoom: current.zoom,
      collapsed: [...collapsedRef.current],
    });
  };

  const restore = (id: string | null) => {
    const snap = snaps.current.get(id ?? "root");
    if (!snap) return;
    skipFit.current = true;
    setPan(snap.pan);
    setZoom(snap.zoom);
    setCollapsed(new Set(snap.collapsed));
  };

  const goFocus = (id: string | null) => {
    remember();
    restore(id);
    if (id) {
      setCollapsed((current) => {
        if (!current.has(id)) return current;
        const next = new Set(current);
        next.delete(id);
        return next;
      });
    }
    setFocusId(id);
  };

  const popFocus = () => {
    const current = viewRef.current.focusId;
    if (!current) return false;
    const node = nodes.find((item) => item.id === current);
    const parent = node?.parent && node.parent !== "root" ? node.parent : null;
    goFocus(parent);
    return true;
  };

  useImperativeHandle(ref, () => ({ popFocus }), [nodes]);

  const dragging = useRef("");
  const panOrigin = useRef<{ x: number; y: number; px: number; py: number } | null>(null);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-line bg-surface px-3 py-2">
        <label className="relative min-w-48 flex-1">
          <SearchIcon />
          <input
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setHit(0);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                locate(hit + 1);
              }
            }}
            placeholder="搜索并定位节点"
            className="min-h-11 w-full rounded-lg border border-line bg-paper py-2 pr-3 pl-9 text-sm outline-none focus-visible:border-navy"
          />
        </label>
        <Button variant="quiet" onClick={() => locate(hit + 1)} disabled={!matches.length}>
          <LocateFixed className="size-4" />
          定位{matches.length ? ` ${hit + 1}/${matches.length}` : ""}
        </Button>
        <Button variant="quiet" onClick={() => setZoom((value) => Math.min(1.8, value * 1.1))} aria-label="放大">
          <Plus className="size-4" />
        </Button>
        <Button variant="quiet" onClick={() => setZoom((value) => Math.max(0.35, value / 1.1))} aria-label="缩小">
          <Minus className="size-4" />
        </Button>
        <Button variant="ghost" onClick={fit}>
          适配
        </Button>
        <select
          aria-label="按文件类型筛选"
          value={typeFilter}
          onChange={(event) => setTypeFilter(event.target.value)}
          className="min-h-11 rounded-lg border border-line bg-paper px-2 text-sm"
        >
          <option value="">全部类型</option>
          <option value="pdf">PDF</option>
          <option value="png">PNG</option>
          <option value="jpg">JPG</option>
        </select>
        <div className="flex rounded-lg border border-line p-1">
          <button type="button" className={clsx("min-h-11 rounded-md px-3 text-sm", view === "map" ? "bg-navy text-on-navy" : "text-ink")} onClick={() => setView("map")}>
            导图
          </button>
          <button type="button" className={clsx("min-h-11 rounded-md px-3 text-sm", view === "thumbs" ? "bg-navy text-on-navy" : "text-ink")} onClick={() => setView("thumbs")}>
            缩略图
          </button>
        </div>
      </div>
      <div data-testid="crumb-bar" className="flex flex-wrap items-center gap-1 border-b border-line px-3 py-2 text-sm">
        <button type="button" data-testid="crumb-root" className="min-h-11 rounded-lg px-2 text-navy" onClick={() => goFocus(null)}>
          全图
        </button>
        {crumbs.filter((node) => node.id !== "root").map((node) => (
          <span key={node.id} className="inline-flex items-center gap-1">
            <ChevronRight className="size-3 text-muted" />
            <button type="button" data-testid={`crumb-${node.id}`} className="min-h-11 rounded-lg px-2" onClick={() => goFocus(node.id)}>
              {node.label}
            </button>
          </span>
        ))}
      </div>
      <div className="flex gap-2 overflow-x-auto border-b border-line px-3 py-2 md:hidden">
        {nodes
          .filter((node) => node.parent === (focusId ?? "root") && node.kind !== "card" && pos.has(node.id))
          .map((node) => (
            <button
              key={node.id}
              type="button"
              className="min-h-11 shrink-0 rounded-lg border border-line bg-surface px-3 text-sm"
              onClick={() => {
                if (node.kind === "folder" || node.kind === "hub" || node.kind === "topic" || node.kind === "group") goFocus(node.id);
                else if (node.fileId) onSelectFile(node.fileId);
              }}
            >
              {node.label}
            </button>
          ))}
        <button
          type="button"
          className="min-h-11 shrink-0 rounded-lg border border-line bg-surface px-3 text-sm"
          onClick={() => {
            const review = bundle.reviews.find((item) => item.kind.includes("二修")) ?? bundle.reviews[0];
            if (review) onOpenReview(review.id);
          }}
        >
          审查
        </button>
        <Link to="/todos" className="inline-flex min-h-11 shrink-0 items-center rounded-lg border border-line bg-surface px-3 text-sm">
          待办
        </Link>
      </div>
      <div
        className={clsx("sheet-grid relative min-h-80 flex-1 overflow-hidden", view === "thumbs" && "hidden")}
        onPointerDown={(event) => {
          if ((event.target as HTMLElement).closest("[data-node]")) return;
          panOrigin.current = { x: event.clientX, y: event.clientY, px: pan.x, py: pan.y };
          (event.currentTarget as HTMLDivElement).setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          const origin = panOrigin.current;
          if (!origin) return;
          setPan({ x: origin.px + event.clientX - origin.x, y: origin.py + event.clientY - origin.y });
        }}
        onPointerUp={() => {
          panOrigin.current = null;
        }}
      >
        <div
          className="absolute top-0 left-0"
          style={{ width: bounds.w, height: bounds.h, transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`, transformOrigin: "0 0" }}
        >
          <svg width={bounds.w} height={bounds.h} className="pointer-events-none absolute inset-0">
            {nodes.map((node) => {
              if (!node.parent) return null;
              const from = pos.get(node.parent);
              const to = pos.get(node.id);
              if (!from || !to) return null;
              const card = node.kind === "card";
              const x1 = card ? to.x + to.w : from.x + from.w;
              const y1 = card ? to.y + to.h / 2 : from.y + from.h / 2;
              const x2 = card ? from.x : to.x;
              const y2 = card ? from.y + from.h / 2 : to.y + to.h / 2;
              const mx = (x1 + x2) / 2;
              const tone = toneOf.get(node.id) ?? 0;
              const stroke = card
                ? "var(--color-brass)"
                : ["var(--color-navy)", "var(--color-brass)", "var(--color-pine)", "var(--color-clay)"][tone];
              return (
                <path
                  key={`${node.parent}-${node.id}`}
                  d={`M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`}
                  fill="none"
                  stroke={stroke}
                  strokeOpacity={0.72}
                  strokeWidth="1.6"
                />
              );
            })}
          </svg>
          {nodes.map((node) => {
            const item = pos.get(node.id);
            if (!item) return null;
            const selected =
              (node.kind === "file" && node.fileId === selectedFileId) ||
              (node.kind === "topic" && node.topicId === selectedTopicId) ||
              (node.kind === "version" && node.versionId === selectedVersionId) ||
              (node.kind === "group" && node.groupId === selectedGroupId) ||
              (node.kind === "candidate" && node.candidateKey === selectedCandidateKey);
            const activeHit = matches[hit]?.id === node.id;
            const hasChildren = nodes.some((child) => child.parent === node.id);
            return (
              <div
                key={node.id}
                data-node
                data-testid={`node-${node.id}`}
                role={node.kind === "card" ? "group" : "button"}
                tabIndex={node.kind === "card" ? -1 : 0}
                draggable={node.kind === "file" && !node.stale}
                title={node.path || node.label}
                onDragStart={(event) => {
                  if (!node.fileId) return;
                  dragging.current = node.fileId;
                  event.dataTransfer.setData("text/plain", `file:${node.fileId}`);
                  event.dataTransfer.effectAllowed = "link";
                }}
                onDragOver={(event) => {
                  if (node.kind !== "topic") return;
                  event.preventDefault();
                  event.dataTransfer.dropEffect = "link";
                  setDragOver(node.id);
                }}
                onDragLeave={() => {
                  if (dragOver === node.id) setDragOver("");
                }}
                onDrop={(event) => {
                  if (node.kind !== "topic" || !node.topicId) return;
                  event.preventDefault();
                  const raw = event.dataTransfer.getData("text/plain");
                  const fileId = raw.startsWith("file:") ? raw.slice(5) : dragging.current;
                  setDragOver("");
                  setCollapsed((current) => {
                    const next = new Set(current);
                    next.delete(node.id);
                    return next;
                  });
                  if (fileId) onDropFile(node.topicId, fileId);
                }}
                onClick={() => {
                  if (node.kind === "file" && node.versionId) onSelectVersionFile(node.versionId, node.fileId);
                  else if (node.kind === "file") onSelectFile(node.fileId);
                  else if (node.kind === "topic") onSelectTopic(node.topicId);
                  else if (node.kind === "group") onSelectGroup(node.groupId);
                  else if (node.kind === "version") onSelectVersion(node.versionId);
                  else if (node.kind === "candidate") onSelectCandidate(node.candidateKey);
                }}
                onDoubleClick={() => {
                  if (node.kind === "folder" || node.kind === "hub") goFocus(node.id);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    if (node.fileId) onSelectFile(node.fileId);
                    else if (node.topicId) onSelectTopic(node.topicId);
                  }
                }}
                className={clsx(
                  "absolute flex flex-col rounded-lg border border-l-4 text-left shadow-sm",
                  node.kind === "root" && "justify-center border-navy bg-navy px-3 py-2 text-on-navy",
                  node.kind === "card" && "overflow-hidden border-brass bg-surface p-0",
                  node.kind !== "root" && node.kind !== "card" && "justify-center border-line bg-surface px-3 py-2",
                  node.kind !== "root" && node.kind !== "card" && `branch-${toneOf.get(node.id) ?? 0}`,
                  node.kind === "topic" && node.label === "收集箱" && "border-dashed",
                  node.stale && "border-dashed",
                  (selected || activeHit || dragOver === node.id) && "ring-2 ring-brass",
                )}
                style={{ left: item.x, top: item.y, width: item.w, minHeight: item.h, height: node.kind === "card" ? item.h : undefined }}
              >
                {node.kind === "card" ? (
                  <ProjectCard bundle={bundle} onOpenReview={onOpenReview} onToggleTodo={onToggleTodo} onEditProject={onEditProject} />
                ) : node.kind === "root" ? (
                  <>
                    <span className="text-sm leading-snug font-medium break-words text-on-navy">{node.label}</span>
                    <span className="text-xs text-brass-soft">{node.sub}</span>
                    <span className="mt-2 flex flex-col gap-1 text-xs text-brass-soft">
                      {node.badges.map((badge) => (
                        <span key={badge}>{badge}</span>
                      ))}
                    </span>
                  </>
                ) : (
                  <>
                <span className="flex items-start justify-between gap-2">
                  <span className="inline-flex min-w-0 items-start gap-1.5 text-sm leading-snug font-medium break-words text-ink">
                    <NodeIcon kind={node.kind} label={node.label} />
                    <span>{node.label}</span>
                  </span>
                  {hasChildren ? (
                    <button
                      type="button"
                      className="inline-flex size-7 shrink-0 items-center justify-center rounded-md"
                      aria-label={hidden.has(node.id) ? "展开" : "折叠"}
                      data-testid={`toggle-${node.id}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        setCollapsed((current) => {
                          const next = new Set(current);
                          if (next.has(node.id)) next.delete(node.id);
                          else next.add(node.id);
                          return next;
                        });
                      }}
                      onDoubleClick={(event) => event.stopPropagation()}
                    >
                      <ChevronRight className={clsx("size-4", !hidden.has(node.id) && "rotate-90")} />
                    </button>
                  ) : null}
                </span>
                <span className="text-xs break-all text-muted">{node.sub}</span>
                {node.badges.length ? (
                  <span className="mt-1 flex flex-wrap gap-1">
                    {node.badges.map((badge) => (
                      <span key={badge} className="rounded-full bg-brass-soft px-1.5 text-xs text-brass">
                        {badge}
                      </span>
                    ))}
                  </span>
                ) : null}
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>
      {view === "thumbs" ? (
        <ThumbGrid
          bundle={bundle}
          nodes={nodes}
          focusId={focusId}
          typeFilter={typeFilter}
          selectedFileId={selectedFileId}
          onSelectFile={onSelectFile}
        />
      ) : null}
    </div>
  );
});

function ThumbGrid({
  bundle,
  nodes,
  focusId,
  typeFilter,
  selectedFileId,
  onSelectFile,
}: {
  bundle: ProjectBundle;
  nodes: MapNode[];
  focusId: string | null;
  typeFilter: string;
  selectedFileId: string | null;
  onSelectFile: (fileId: string) => void;
}) {
  const [layer, setLayer] = useState<string | null>(focusId);
  useEffect(() => setLayer(focusId), [focusId]);
  const current = nodes.find((node) => node.id === layer);
  const parentId = layer ?? "root";
  const children = nodes.filter((node) => {
    if (node.parent !== parentId || node.kind === "card") return false;
    if (!typeFilter || (node.kind !== "file" && node.kind !== "version")) return true;
    const file = bundle.files.find((item) => item.id === node.fileId);
    return !file || file.ext === typeFilter;
  });
  const back = current?.parent && current.parent !== "root" ? current.parent : current ? null : null;
  return (
    <div className="flex min-h-80 flex-1 flex-col overflow-auto">
      <div className="flex items-center gap-2 border-b border-line px-3 py-2 text-sm">
        <button type="button" className="min-h-11 rounded-lg px-2 text-navy" onClick={() => setLayer(null)}>
          本层
        </button>
        {current ? <span className="text-muted">{current.label}</span> : <span className="text-muted">项目文件、主题和收集箱</span>}
        {current ? (
          <button type="button" className="min-h-11 rounded-lg px-2" onClick={() => setLayer(back)}>
            返回上一层
          </button>
        ) : null}
      </div>
      <div className="grid content-start gap-3 p-3 sm:grid-cols-2 xl:grid-cols-3">
        {children.map((node) => {
          const file = bundle.files.find((item) => item.id === node.fileId);
          const enter = node.kind === "folder" || node.kind === "hub" || node.kind === "topic" || node.kind === "group";
          const previewable = !!file?.available && (file.ext === "pdf" || file.ext === "png" || file.ext === "jpg" || file.ext === "jpeg");
          return (
            <button
              key={node.id}
              type="button"
              onClick={() => {
                if (enter) setLayer(node.id);
                else if (node.fileId) onSelectFile(node.fileId);
              }}
              className={clsx(
                "min-h-28 overflow-hidden rounded-lg border text-left",
                selectedFileId && node.fileId === selectedFileId ? "border-brass bg-brass-soft" : "border-line bg-surface",
              )}
            >
              {previewable && file?.ext !== "pdf" ? (
                <img alt="" src={`/api/preview/${file.id}`} className="h-28 w-full object-cover" />
              ) : previewable && file ? (
                <iframe title={file.name} src={`/api/preview/${file.id}`} className="pointer-events-none h-28 w-full bg-paper" />
              ) : (
                <div className="flex h-16 items-center gap-2 px-3 text-xs text-muted">
                  <NodeIcon kind={node.kind} label={node.label} />
                  {enter ? "进入" : file ? fileKind(file.ext) : node.sub}
                </div>
              )}
              <div className="px-3 py-2">
                <div className="text-sm font-medium break-words">{node.label}</div>
                <div className="text-xs break-all text-muted">{node.sub}</div>
              </div>
            </button>
          );
        })}
        {!children.length ? <p className="text-sm text-muted">这一层没有匹配的内容。</p> : null}
      </div>
    </div>
  );
}

function NodeIcon({ kind, label }: { kind: Kind; label: string }) {
  const className = "mt-0.5 size-3.5 shrink-0";
  if (label === "收集箱") return <Inbox className={className} aria-hidden="true" />;
  if (kind === "folder" || kind === "hub") return <Folder className={className} aria-hidden="true" />;
  if (kind === "topic" || kind === "shared") return <MessageSquare className={className} aria-hidden="true" />;
  if (kind === "group" || kind === "version" || kind === "candidate") return <Layers className={className} aria-hidden="true" />;
  if (kind === "file") return <FileText className={className} aria-hidden="true" />;
  return <StickyNote className={className} aria-hidden="true" />;
}

function reviewStamp(review: Review): string {
  const monthDay = review.heldOn.length >= 10 ? review.heldOn.slice(5).replace("-", "/") : review.heldOn;
  return review.conclusion.includes("待审") ? `待审 ${monthDay}` : review.heldOn;
}

function ProjectCard({
  bundle,
  onOpenReview,
  onToggleTodo,
  onEditProject,
}: {
  bundle: ProjectBundle;
  onOpenReview: (reviewId: string) => void;
  onToggleTodo: (todoId: string, status: "open" | "done") => void;
  onEditProject: () => void;
}) {
  const project = bundle.project;
  if (!project) return null;
  const meta = bundle.meta;
  const accent =
    meta.color === "brass" ? "bg-brass" : meta.color === "pine" ? "bg-pine" : meta.color === "clay" ? "bg-clay" : "bg-navy";
  const openTodos = bundle.todos.filter((todo) => todo.status === "open");
  const reviews = [...bundle.reviews].sort((a, b) => {
    const pending = Number(b.conclusion.includes("待审")) - Number(a.conclusion.includes("待审"));
    return pending || b.heldOn.localeCompare(a.heldOn);
  });
  const schedule = [meta.startedOn, meta.deadline].filter(Boolean).join(" – ") || "未填";
  const copyPhone = async (phone: string) => {
    try {
      await navigator.clipboard.writeText(phone);
      toast.success("已复制电话");
    } catch {
      toast.message(phone);
    }
  };
  return (
    <div className="flex h-full flex-col overflow-y-auto text-ink" onDoubleClick={(event) => event.stopPropagation()}>
      <div className={clsx("px-3 py-2 text-on-navy", accent)}>
        <div className="text-xs opacity-80">委托单位</div>
        <div className="text-sm font-medium">{meta.client || "未填写"}</div>
      </div>
      <dl className="grid grid-cols-[3rem_1fr] gap-x-2 gap-y-1 px-3 py-2 text-xs">
        <dt className="text-muted">编号</dt>
        <dd className="font-medium">{project.code}</dd>
        <dt className="text-muted">地点</dt>
        <dd>{meta.place || "未填"}</dd>
        <dt className="text-muted">工期</dt>
        <dd className="tabular-nums">{schedule}</dd>
      </dl>
      <div className="px-3 pb-2">
        <button type="button" className="min-h-11 text-sm text-navy" onClick={(event) => { event.stopPropagation(); onEditProject(); }}>
          编辑项目
        </button>
      </div>
      <div className="border-t border-line px-3 py-2">
        <div className="text-xs text-muted">未完成待办</div>
        {openTodos.length ? (
          <ul className="mt-1 space-y-1">
            {openTodos.map((todo) => (
              <li key={todo.id}>
                <label className="flex items-start gap-2 text-xs">
                  <input
                    type="checkbox"
                    data-testid={`card-todo-${todo.id}`}
                    className="mt-0.5 size-4"
                    checked={false}
                    onChange={() => onToggleTodo(todo.id, "done")}
                    onClick={(event) => event.stopPropagation()}
                  />
                  <span>
                    {todo.title}
                    <span className="block text-muted tabular-nums">
                      {todo.dueOn} · {todo.ownerName}
                    </span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-xs text-muted">没有未完成待办</p>
        )}
      </div>
      <div className="border-t border-line px-3 py-2">
        <div className="text-xs text-muted">负责人与联系人</div>
        <ul className="mt-1">
          {bundle.contacts.map((person) => (
            <li key={`${person.id}-${person.role}`}>
              <button
                type="button"
                data-testid={`card-phone-${person.id}`}
                className="flex min-h-8 w-full items-center justify-between gap-2 py-1 text-left text-xs"
                onClick={(event) => {
                  event.stopPropagation();
                  if (person.phone) void copyPhone(person.phone);
                }}
              >
                <span>
                  {person.name}
                  <span className="text-muted"> · {person.role}</span>
                </span>
                <span className="shrink-0 text-navy tabular-nums">{person.phone || "无电话"}</span>
              </button>
            </li>
          ))}
          {!bundle.contacts.length ? <li className="text-xs text-muted">还没有项目联系人</li> : null}
        </ul>
      </div>
      <div className="border-t border-line px-3 py-2">
        <div className="text-xs text-muted">历次审查</div>
        <ul className="mt-1 space-y-1">
          {reviews.map((review) => (
            <li key={review.id}>
              <button
                type="button"
                data-testid={`card-review-${review.id}`}
                className="min-h-8 w-full rounded-md px-1 py-1 text-left text-xs hover:bg-paper"
                onClick={(event) => {
                  event.stopPropagation();
                  onOpenReview(review.id);
                }}
              >
                <span className="font-medium text-navy">
                  {reviewStamp(review)} {review.kind}
                </span>
                <span className="block text-muted">{review.conclusion}</span>
              </button>
            </li>
          ))}
          {!reviews.length ? <li className="text-xs text-muted">还没有审查</li> : null}
        </ul>
      </div>
    </div>
  );
}

function SearchIcon() {
  return (
    <svg viewBox="0 0 24 24" className="pointer-events-none absolute top-3 left-3 size-4 text-muted" aria-hidden="true">
      <circle cx="11" cy="11" r="6" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <path d="M16 16l4 4" fill="none" stroke="currentColor" strokeWidth="1.8" />
    </svg>
  );
}
