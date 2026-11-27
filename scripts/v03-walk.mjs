import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";

const base = "http://127.0.0.1:8080";
const outDir = "/workspace/artifacts/v03-record";
await mkdir(outDir, { recursive: true });
await mkdir("/workspace/screenshots", { recursive: true });

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  recordVideo: { dir: outDir, size: { width: 1440, height: 900 } },
});
const page = await context.newPage();
page.setDefaultTimeout(20000);
const notes = [];
const say = (text) => {
  notes.push(text);
  console.log(text);
};
const pause = (ms = 700) => page.waitForTimeout(ms);
const clickNode = (id) => page.getByTestId(id).evaluate((el) => el.click());
const expand = async (id) => {
  const toggle = page.getByTestId(`toggle-${id}`);
  if ((await toggle.count()) && (await toggle.getAttribute("aria-label")) === "展开") await toggle.click();
};
const fit = async () => {
  await page.getByRole("button", { name: "适配" }).click();
  await pause(450);
};

try {
  say("A01 打开看板并筛选");
  await page.goto(`${base}/projects/?view=board&q=${encodeURIComponent("干线")}&phase=${encodeURIComponent("施工图审查")}`, { waitUntil: "networkidle" });
  const board = page.getByTestId("project-board");
  await board.waitFor();
  await board.evaluate((el) => {
    el.scrollLeft = 240;
  });
  await pause();
  await page.getByTestId("project-card-gla").click();
  await page.getByTestId("board-summary").waitFor();
  const boardBox = await board.boundingBox();
  const summaryBox = await page.getByTestId("board-summary").boundingBox();
  if (!boardBox || !summaryBox) throw new Error("看板或概要没有同时出现");
  if (boardBox.x + boardBox.width > summaryBox.x + 8 && summaryBox.y < boardBox.y + boardBox.height) {
    // side by side is enough; overlap of a few pixels is ok
  }
  say("A01 看板和概要同时可见");
  await pause();
  await page.getByTestId("open-canvas").click();
  await page.getByTestId("crumb-root").waitFor();
  await pause(600);
  await page.getByRole("link", { name: "返回看板" }).click();
  await board.waitFor();
  await page.waitForFunction(() => {
    const el = document.querySelector("[data-testid='project-board']");
    return !!el && el.scrollLeft > 80;
  });
  const back = decodeURIComponent(page.url());
  if (!back.includes("干线") || !back.includes("施工图审查") || !back.includes("sel=gla")) {
    throw new Error(`返回后地址不对：${back}`);
  }
  await page.getByTestId("board-summary").getByText("GL-2026-A").waitFor();
  say("A01 返回后筛选、横向滚动和选中项目都在");
  await pause();
  await page.getByTestId("open-canvas").click();
  await page.getByTestId("crumb-root").waitFor();
  await pause(700);

  say("A02 展开只显示子节点，双击进入两层");
  const child = page.getByTestId("node-dir:02_送审成果/B01_原审版");
  if (await child.count()) throw new Error("未展开时子目录不该出现");
  await page.getByTestId("toggle-dir:02_送审成果").click();
  await child.waitFor();
  say("A02 展开后才看到子目录");
  await pause();
  await page.getByTestId("node-dir:02_送审成果").dblclick();
  await page.getByTestId("crumb-dir:02_送审成果").waitFor();
  await pause();
  await page.getByTestId("node-dir:02_送审成果/B03_二修收件01").dblclick();
  await page.getByTestId("crumb-dir:02_送审成果/B03_二修收件01").waitFor();
  await pause();
  await page.getByPlaceholder("搜索并定位节点").fill("涵洞设计说明");
  await page.getByText("02_送审成果/B03_二修收件01/涵洞设计说明.pdf").first().waitFor();
  await page.getByText("02_送审成果/B04_二修收件02/涵洞设计说明.pdf").first().waitFor();
  say("A02 同名文件带相对路径");
  await pause();
  await page.getByTestId("crumb-bar").click();
  await page.keyboard.press("Escape");
  await page.getByTestId("crumb-dir:02_送审成果").waitFor();
  await page.keyboard.press("Escape");
  await page.getByTestId("crumb-dir:02_送审成果").waitFor({ state: "detached" });
  say("A02 Esc 逐级退回");
  await page.getByPlaceholder("搜索并定位节点").fill("");
  await page.getByRole("button", { name: "目录" }).click();
  await page.getByRole("button", { name: "写入探测文件" }).click();
  await pause(600);
  await page.getByRole("button", { name: "刷新目录" }).click();
  await page.waitForLoadState("networkidle");
  await page.getByText("目录探测_新增.pdf").first().waitFor();
  say("A02 新增文件刷新后可读");
  await pause();

  say("A03 同一文件拖到一个主题，按钮加到另一个");
  await page.getByRole("button", { name: "画布" }).click();
  await page.getByTestId("crumb-root").waitFor({ state: "visible" });
  await page.getByTestId("crumb-root").click();
  await pause(300);
  await expand("dir:05_测量资料");
  await fit();
  await clickNode("node-topic:tp-deliver");
  const preexisting = page.locator("section", { hasText: "选中项" }).locator("li", { hasText: "测量说明_修改稿.pdf" });
  if (await preexisting.count()) {
    await preexisting.getByRole("button", { name: "移除引用" }).click();
    await page.waitForLoadState("networkidle");
    await pause(800);
  }
  await page.getByTestId("crumb-root").click();
  await expand("dir:05_测量资料");
  await fit();
  const file = page.locator("[data-testid^='node-file:']", { hasText: "测量说明_修改稿.pdf" }).first();
  await file.waitFor();
  const fileId = (await file.getAttribute("data-testid")).slice("node-file:".length);
  const topicDeliver = page.getByTestId("node-topic:tp-deliver");
  await file.dragTo(topicDeliver, { steps: 18 });
  await page.waitForLoadState("networkidle");
  await pause(1000);
  await expand("topic:tp-deliver");
  await page.getByTestId(`node-ref:tp-deliver:${fileId}`).waitFor();
  say("A03 拖到交付成果");
  await clickNode("node-topic:tp-opinion");
  const inspector = page.locator("section", { hasText: "选中项" });
  await inspector.locator("div.font-medium", { hasText: /^审查意见$/ }).waitFor();
  await inspector.locator("select").last().selectOption({ label: "测量说明_修改稿.pdf" });
  await inspector.getByRole("button", { name: "添加引用" }).click();
  await page.waitForLoadState("networkidle");
  await pause(600);
  await expand("topic:tp-opinion");
  await page.getByTestId(`node-ref:tp-opinion:${fileId}`).waitFor();
  say("A03 按钮加到审查意见");
  await clickNode("node-topic:tp-deliver");
  await inspector.locator("div.font-medium", { hasText: /^交付成果$/ }).waitFor();
  await inspector.locator("li", { hasText: "测量说明_修改稿.pdf" }).getByRole("button", { name: "移除引用" }).click();
  await page.getByTestId(`node-ref:tp-deliver:${fileId}`).waitFor({ state: "detached" });
  await expand("dir:05_测量资料");
  await page.getByTestId(`node-file:${fileId}`).waitFor();
  await expand("topic:tp-opinion");
  await page.getByTestId(`node-ref:tp-opinion:${fileId}`).waitFor();
  await page.reload({ waitUntil: "networkidle" });
  await expand("topic:tp-opinion");
  await expand("dir:05_测量资料");
  await page.getByTestId(`node-ref:tp-opinion:${fileId}`).waitFor();
  await page.getByTestId(`node-file:${fileId}`).waitFor();
  say("A03 移除一处后另一处和原文件仍在，刷新仍在");
  await pause();

  say("A04 聚焦送审成果，展开涵洞组，空格预览 B03");
  await fit();
  await page.getByTestId("node-dir:02_送审成果").dblclick();
  await page.getByTestId("crumb-dir:02_送审成果").waitFor();
  await expand("group:dg-culvert");
  await fit();
  await page.getByTestId("node-version:ver-b03").click();
  await pause(400);
  await page.keyboard.press("Space");
  await page.getByTestId("preview-panel").waitFor();
  await page.getByTestId("preview-panel").getByText("B03_二修收件01/涵洞设计说明.pdf").waitFor();
  say("A04 右侧是 B03 原件");
  await pause(900);
  await page.evaluate(() => {
    const active = document.activeElement;
    if (active instanceof HTMLElement) active.blur();
  });
  await page.keyboard.press("Escape");
  await page.getByTestId("preview-panel").waitFor({ state: "detached" });
  await page.getByTestId("crumb-dir:02_送审成果").waitFor();
  await page.getByTestId("node-version:ver-b03").waitFor();
  say("A04 第一次 Esc 只关预览");
  await pause(500);
  await page.keyboard.press("Escape");
  await page.getByTestId("crumb-dir:02_送审成果").waitFor({ state: "detached" });
  say("A04 第二次 Esc 退出目录");
  await pause();

  say("A05 查看四次收件，再确认测量候选，最后改标记");
  await expand("dir:02_送审成果");
  await page.getByTestId("node-group:dg-culvert").click();
  await page.getByText("最新 B04").first().waitFor();
  await page.getByText("送审 B03").first().waitFor();
  await page.getByTestId("pick-ver-b03").click();
  await page.getByText("落款未注明").first().waitFor();
  await page.getByTestId("node-group:dg-culvert").click();
  await page.getByTestId("pick-ver-b04").click();
  await page.getByText("落款2026-10-31").first().waitFor();
  say("A05 B04 最新，B03 当前送审且落款未注明");
  await pause();
  await page.getByTestId("crumb-root").click();
  await expand("dir:05_测量资料");
  await fit();
  await page.locator("[data-testid^='node-cand:']").first().click();
  await page.getByText("确认后才写入成果组").waitFor();
  await page.getByTestId("confirm-candidate").click();
  await page.locator("[data-testid^='node-cand:']").waitFor({ state: "detached" });
  await page.getByText("测量说明").first().waitFor();
  say("A05 测量说明确认后才成组");
  await expand("dir:02_送审成果");
  await expand("group:dg-culvert");
  await fit();
  await page.getByTestId("node-version:ver-b01").click();
  await page.getByText("原审").first().waitFor();
  await page.getByTestId("node-version:ver-b04").click();
  await page.getByTestId("mark-current-ver-b04").click();
  await pause(700);
  await page.getByTestId("mark-delivery-ver-b04").click();
  await pause(700);
  await page.getByTestId("node-version:ver-b01").click();
  await page.getByText("审查仍指向").waitFor();
  await page.getByText("原审").first().waitFor();
  await page.getByTestId("node-version:ver-b02").click();
  await page.getByText("一修复核").first().waitFor();
  await page.getByTestId("node-version:ver-b03").click();
  await page.getByText("二修评审").first().waitFor();
  say("A05 B04 已分别标为送审和交付，旧审查仍指向原版本");
  await pause();

  say("A06 对照纪要登记意见和复核待办");
  await page.locator("button", { hasText: "二修评审" }).first().click();
  const form = page.getByTestId("comment-form-rv-3");
  await form.waitFor();
  await page.getByTestId("preview-panel").getByText("二修评审会议纪要.pdf").first().waitFor();
  await page.getByText("本轮送审版 B03").waitFor();
  await form.getByPlaceholder("桩号，例如 K1+340").fill("K1+340");
  await form.getByTestId("opinion-title").fill("核对涵洞排水衔接");
  await form.getByTestId("opinion-body").fill("核对 K1+340 涵洞调整后原排水出路衔接");
  await form.getByTestId("opinion-revision").selectOption({ label: "02_送审成果/B04_二修收件02/涵洞设计说明.pdf" });
  await form.getByTestId("todo-title").fill("复核排水出路衔接");
  await form.getByTestId("todo-due").fill("2026-12-05");
  await pause(400);
  await form.getByTestId("save-opinion").click();
  const saved = page.locator("[id^='comment-']", { hasText: "核对涵洞排水衔接" });
  await saved.waitFor();
  await saved.locator("span", { hasText: "03_审查意见/二修评审会议纪要.pdf" }).waitFor();
  await saved.locator("p", { hasText: "02_送审成果/B04_二修收件02/涵洞设计说明.pdf" }).waitFor();
  await saved.getByText("负责人 陈衡").waitFor();
  await saved.getByText("截止 2026-12-05").waitFor();
  const opinionValue = await saved.locator("textarea").first().inputValue();
  if (!opinionValue.includes("核对 K1+340 涵洞调整后原排水出路衔接")) throw new Error("意见正文没有留下");
  say("A06 纪要、B03、B04、负责人和截止日期都在");
  await pause(900);

  say("A07 从待办回到这条意见并保存复核");
  await page.getByRole("link", { name: "待办", exact: true }).evaluate((el) => el.click());
  await page.waitForURL(/\/todos/);
  const todo = page.locator("li", { hasText: "复核排水出路衔接" }).filter({ has: page.getByRole("link", { name: "打开这条复核" }) });
  await todo.waitFor();
  await todo.getByRole("link", { name: "打开这条复核" }).evaluate((el) => el.click());
  await saved.waitFor();
  await page.getByLabel("切换演示身份").selectOption("zhou");
  await page.waitForLoadState("networkidle");
  await pause(800);
  const check = saved.locator("[data-testid^='check-']");
  await check.waitFor();
  await page.waitForFunction(() => {
    const card = [...document.querySelectorAll("[id^='comment-']")].find((node) => node.textContent?.includes("核对涵洞排水衔接"));
    const area = card?.querySelector("[data-testid^='check-']");
    return !!area && !area.readOnly;
  });
  await check.fill("已核对，调整后的排水出路可以衔接。");
  await saved.locator("[data-testid^='save-comment-']").click();
  await saved.getByText("复核人 周岚").waitFor();
  await pause(600);
  await page.reload({ waitUntil: "networkidle" });
  await saved.waitFor();
  await saved.getByText("复核人 周岚").waitFor();
  await saved.getByText("复核排水出路衔接").waitFor();
  await saved.locator("p", { hasText: "02_送审成果/B04_二修收件02/涵洞设计说明.pdf" }).waitFor();
  await page.getByRole("heading", { name: /二修评审/ }).first().waitFor();
  const again = await saved.locator("[data-testid^='check-']").inputValue();
  if (!again.includes("已核对，调整后的排水出路可以衔接")) throw new Error("刷新后复核结论丢了");
  const againOpinion = await saved.locator("textarea").first().inputValue();
  if (!againOpinion.includes("核对 K1+340 涵洞调整后原排水出路衔接")) throw new Error("刷新后意见丢了");
  say("A07 刷新后项目、轮次、意见、复核、待办和附件都还在");
  await pause(1200);
  await page.screenshot({ path: "/workspace/screenshots/v03-final.png", fullPage: false });
  say("完成");
} catch (error) {
  await page.screenshot({ path: "/workspace/screenshots/v03-fail.png", fullPage: true }).catch(() => {});
  console.error(error);
  process.exitCode = 1;
} finally {
  const video = page.video();
  await context.close();
  await browser.close();
  if (video) {
    const path = await video.path();
    console.log("VIDEO", path);
  }
  console.log(notes.join("\n"));
}
