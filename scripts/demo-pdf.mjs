// @ts-check
/**
 * 演示目录与 PDF 样例。中文使用按本页文字子集化的 Noto Sans SC（SIL OFL），
 * 只在服务端生成文件时嵌入，页面不加载字体文件。
 */
import { access, mkdir, readFile, utimes, writeFile } from "node:fs/promises";
import { existsSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { PDFDocument, rgb } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";

export const DATA_ROOT = join(process.cwd(), "data", "demo-projects");

const SUBSET_FONT = join(process.cwd(), "assets", "fonts", "noto-sc-demo.ttf");
const FONT_UA = "Mozilla/5.0 (Linux; U; Android 2.2; en-us) AppleWebKit/533.1 (KHTML, like Gecko)";

function corpus() {
  const extra =
    "路桥工程协作台演示资料本页只用于展示操作不作为设计审查或交付依据目录探测新增文件手动刷新后导图应能读到本页缺失文件计算书同一版本不是说明结构只作·，。：、（）-—";
  let all = extra + "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
  for (const file of DEMO_FILES) all += file.title + file.rel + file.lines.join("");
  return [...new Set(all)].join("");
}

async function fontBytes() {
  if (!existsSync(SUBSET_FONT)) {
    const css = await fetch(`https://fonts.googleapis.com/css2?family=Noto+Sans+SC&text=${encodeURIComponent(corpus())}`, {
      headers: { "User-Agent": FONT_UA },
    }).then((res) => {
      if (!res.ok) throw new Error("下载演示字体失败");
      return res.text();
    });
    const match = css.match(/url\(([^)]+)\)/);
    if (!match?.[1]) throw new Error("演示字体地址无法解析");
    const fontResponse = await fetch(match[1]);
    const fontBuffer = await fontResponse.arrayBuffer();
    const bytes = new Uint8Array(fontBuffer);
    await mkdir(dirname(SUBSET_FONT), { recursive: true });
    await writeFile(SUBSET_FONT, bytes);
  }
  return readFile(SUBSET_FONT);
}

/**
 * @typedef {{ project: string, rel: string, title: string, lines: string[], mtime: string }} DemoFile
 */

/** @type {DemoFile[]} */
export const DEMO_FILES = [
  {
    project: "GL-A",
    rel: "01_基础资料/项目基本资料.pdf",
    title: "项目基本资料",
    mtime: "2026-09-01T04:00:00.000Z",
    lines: [
      "项目名称：干线连接线工程 A（演示）",
      "项目编号：GL-2026-A",
      "阶段：施工图审查",
      "负责人：陈衡",
      "本文件为演示资料，用于核对目录、导图与预览。",
    ],
  },
  {
    project: "GL-A",
    rel: "02_送审成果/B01_原审版/涵洞设计说明.pdf",
    title: "涵洞设计说明 · B01 原审版",
    mtime: "2026-09-28T04:00:00.000Z",
    lines: [
      "收件批次：B01 原审",
      "收件日期：2026-09-28",
      "落款日期：2026-09-28",
      "说明：原审版。涵洞孔径与排水出路按初设保留。",
      "关联审查：第一轮原审。",
    ],
  },
  {
    project: "GL-A",
    rel: "02_送审成果/B02_一修版/涵洞设计说明.pdf",
    title: "涵洞设计说明 · B02 一修版",
    mtime: "2026-10-23T04:00:00.000Z",
    lines: [
      "收件批次：B02 一修",
      "收件日期：2026-10-23",
      "落款日期：2026-10-23",
      "说明：一修版。按原审意见调整了涵洞布置。",
      "关联审查：第一轮复核。",
    ],
  },
  {
    project: "GL-A",
    rel: "02_送审成果/B03_二修收件01/涵洞设计说明.pdf",
    title: "涵洞设计说明 · B03 二修收件 01",
    mtime: "2026-10-28T04:00:00.000Z",
    lines: [
      "收件批次：B03 二修收件 01",
      "收件日期：2026-10-28",
      "落款日期：未注明",
      "说明：初始化为当前送审版。",
      "新增收件不会自动替换这一标识。",
    ],
  },
  {
    project: "GL-A",
    rel: "02_送审成果/B04_二修收件02/涵洞设计说明.pdf",
    title: "涵洞设计说明 · B04 二修收件 02",
    mtime: "2026-10-31T04:00:00.000Z",
    lines: [
      "收件批次：B04 二修收件 02",
      "收件日期：2026-10-31",
      "落款日期：2026-10-31",
      "说明：初始化为最新收件，待确认是否改为当前送审。",
      "K1+340 涵洞及排水安排见二修回复说明。",
    ],
  },
  {
    project: "GL-A",
    rel: "02_送审成果/B03_二修收件01/涵洞计算书.pdf",
    title: "涵洞计算书 · B03 二修收件 01",
    mtime: "2026-10-28T05:00:00.000Z",
    lines: [
      "文件类型：计算书",
      "收件批次：B03 二修收件 01",
      "收件日期：2026-10-28",
      "本页是同一版本的计算书，不是设计说明。",
      "结构计算只作演示，不作为交付依据。",
    ],
  },
  {
    project: "GL-A",
    rel: "03_审查意见/原审意见.pdf",
    title: "原审意见",
    mtime: "2026-09-30T04:00:00.000Z",
    lines: [
      "审查类型：原审",
      "日期：2026-09-30",
      "桩号：K1+340",
      "原意见：请复核涵洞设置及原排水出路。",
      "本页是该条意见的出处原件。",
    ],
  },
  {
    project: "GL-A",
    rel: "03_审查意见/二修评审会议纪要.pdf",
    title: "二修评审会议纪要",
    mtime: "2026-11-20T04:00:00.000Z",
    lines: [
      "审查类型：二修评审",
      "日期：2026-11-20",
      "参会专家：周岚、钱审",
      "意见：核对 K1+340 涵洞调整后原排水出路衔接。",
      "本页是该条意见的出处原件。",
    ],
  },
  {
    project: "GL-A",
    rel: "04_修编回复/二修回复说明.pdf",
    title: "二修回复说明",
    mtime: "2026-10-31T06:00:00.000Z",
    lines: [
      "设计回复：修编版调整了该处涵洞及排水安排，详见本说明。",
      "对应桩号：K1+340",
      "本页为演示用修编回复，不作为正式成果。",
    ],
  },
  {
    project: "GL-A",
    rel: "05_测量资料/测量说明_初稿.pdf",
    title: "测量说明 · 初稿",
    mtime: "2026-10-12T04:00:00.000Z",
    lines: [
      "专业：测量",
      "状态：未成组，供候选成果组识别。",
      "收件日期：2026-10-12",
      "落款日期：2026-10-12",
    ],
  },
  {
    project: "GL-A",
    rel: "05_测量资料/测量说明_修改稿.pdf",
    title: "测量说明 · 修改稿",
    mtime: "2026-10-18T04:00:00.000Z",
    lines: [
      "专业：测量",
      "状态：未成组。确认候选后才写入成果组。",
      "收件日期：2026-10-18",
      "落款日期：2026-10-18",
    ],
  },
  {
    project: "GL-B",
    rel: "01_基础资料/项目基本资料.pdf",
    title: "支线立交工程 B · 基本资料",
    mtime: "2026-11-02T04:00:00.000Z",
    lines: [
      "项目名称：支线立交工程 B（演示）",
      "项目编号：GL-2026-B",
      "阶段：初测",
      "仅管理员可查看。用于核对无权访问。",
    ],
  },
];

/**
 * @param {string} projectKey
 */
export function projectAbs(projectKey) {
  if (!/^[A-Za-z0-9_-]+$/.test(projectKey)) {
    throw new Error("非法项目目录");
  }
  const abs = resolve(DATA_ROOT, projectKey);
  const root = resolve(DATA_ROOT);
  if (abs !== root && !abs.startsWith(root + sep)) {
    throw new Error("非法项目目录");
  }
  return abs;
}

/**
 * @param {string} projectKey
 * @param {string} rel
 */
export function fileAbs(projectKey, rel) {
  if (!rel || rel.includes("\0") || rel.split("/").some((part) => part === "" || part === "." || part === "..")) {
    throw new Error("非法相对路径");
  }
  const base = projectAbs(projectKey);
  const abs = resolve(base, rel);
  if (abs !== base && !abs.startsWith(base + sep)) {
    throw new Error("非法相对路径");
  }
  return abs;
}

/**
 * @param {string} projectKey
 * @returns {{ rel: string, name: string, ext: string, size: number, mtime: string }[]}
 */
export function listFiles(projectKey) {
  const base = projectAbs(projectKey);
  if (!existsSync(base)) {
    throw new Error("目录不可访问");
  }
  /** @type {{ rel: string, name: string, ext: string, size: number, mtime: string }[]} */
  const out = [];
  /** @param {string} dir @param {string} prefix */
  const walk = (dir, prefix) => {
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      const rel = prefix ? `${prefix}/${ent.name}` : ent.name;
      const abs = join(dir, ent.name);
      if (ent.isDirectory()) walk(abs, rel);
      else if (ent.isFile()) {
        const st = statSync(abs);
        const dot = ent.name.lastIndexOf(".");
        const ext = dot >= 0 ? ent.name.slice(dot + 1).toLowerCase() : "";
        out.push({ rel, name: ent.name, ext, size: st.size, mtime: st.mtime.toISOString() });
      }
    }
  };
  walk(base, "");
  out.sort((a, b) => a.rel.localeCompare(b.rel, "zh"));
  return out;
}

/**
 * @param {Uint8Array} fontBytes
 * @param {{ title: string, rel: string, lines: string[] }} file
 */
async function makePdf(fontBytes, file) {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const font = await doc.embedFont(fontBytes, { subset: false });
  const page = doc.addPage([595.28, 841.89]);
  const navy = rgb(0.055, 0.153, 0.267);
  const brass = rgb(0.55, 0.45, 0.22);
  const ink = rgb(0.11, 0.16, 0.21);
  const paper = rgb(0.97, 0.96, 0.93);
  page.drawRectangle({ x: 0, y: 0, width: 595.28, height: 841.89, color: paper });
  page.drawRectangle({ x: 0, y: 792, width: 595.28, height: 50, color: navy });
  page.drawText("路桥工程协作台    演示资料", {
    x: 40,
    y: 812,
    size: 13,
    font,
    color: rgb(0.96, 0.94, 0.88),
  });
  page.drawText(file.title, { x: 40, y: 740, size: 18, font, color: navy });
  page.drawText(file.rel, { x: 40, y: 714, size: 10, font, color: brass });
  page.drawRectangle({ x: 40, y: 700, width: 160, height: 2, color: brass });
  let y = 668;
  for (const line of file.lines) {
    page.drawText(line, { x: 40, y, size: 12, font, color: ink });
    y -= 26;
  }
  page.drawText("本页只用于展示操作，不作为设计、审查或交付依据。", {
    x: 40,
    y: 56,
    size: 10,
    font,
    color: brass,
  });
  doc.setTitle(file.title);
  doc.setAuthor("路桥工程协作台演示");
  return doc.save();
}

export async function ensureDemoFiles() {
  const font = await fontBytes();
  for (const file of DEMO_FILES) {
    const abs = fileAbs(file.project, file.rel);
    if (existsSync(abs)) continue;
    const bytes = await makePdf(font, file);
    await mkdir(dirname(abs), { recursive: true });
    await writeFile(abs, bytes);
    const when = new Date(file.mtime);
    await utimes(abs, when, when);
  }
}

/**
 * @param {string} projectKey
 */
export async function writeProbeFile(projectKey) {
  const rel = "01_基础资料/目录探测_新增.pdf";
  const abs = fileAbs(projectKey, rel);
  const font = await fontBytes();
  const bytes = await makePdf(font, {
    title: "目录探测 · 新增文件",
    rel,
    lines: [
      "这是刷新目录前写入样例目录的新文件。",
      "手动刷新后，目录和资料导图应能读到本页。",
      "本页为演示资料。",
    ],
  });
  await mkdir(dirname(abs), { recursive: true });
  await writeFile(abs, bytes);
  return rel;
}

const entry = process.argv[1] ?? "";
if (entry.endsWith("demo-pdf.mjs")) {
  await ensureDemoFiles();
  console.log("demo files ready:", DATA_ROOT);
}
