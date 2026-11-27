import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/guide")({
  component: GuidePage,
});

const ROWS = [
  ["工作台", "工作台", "近期项目、待复核、待办", "已实现"],
  ["项目列表 / 看板 / 卡片", "项目", "三种视图进入同一项目，筛选留在地址", "已实现"],
  ["资料导图", "项目 · 资料导图", "目录成图、缩放、聚焦、拖到主题、空格预览", "已实现"],
  ["项目目录", "项目 · 项目目录", "搜索、刷新、列表和缩略图、复制路径", "已实现"],
  ["成果版本", "项目 · 成果版本", "最新收件、当前送审、正式交付分开标定", "已实现"],
  ["审查记录", "项目 · 审查记录", "原意见、出处、回复、修编文件、复核结论", "已实现"],
  ["日历待办", "待办", "月历、近期安排、完成待办、打开审查轮次", "已实现"],
  ["演示身份", "设置", "成员、审查、无权、管理员", "样机会话，不是院内账号"],
  ["资料库", "资料库", "规范、模板、案例；废止条目写明替代版本", "演示条目"],
  ["通讯录", "通讯录", "联系人及在项目中的角色", "演示联系人"],
  ["台账导出", "项目 · 导出台账", "项目、审查、联系人三张表", "CSV，Excel 可打开"],
  ["示例线路", "线路", "桩号示意，点回对应审查", "不是天地图"],
  ["资源管理器定位", "—", "仅复制路径", "需内网 Windows，未做"],
  ["知识库", "知识库", "项目笔记，保存时版本号加一", "演示笔记，不是全文版本库"],
  ["子项目 / 公共主题", "项目", "专项挂在主项目下，公共主题在子项目导图只读显示", "已实现"],
  ["审查阶段", "设置 / 项目 · 审查", "阶段名称可增，可登记一轮审查和逐条意见", "已实现"],
  ["Office / DWG / 天地图 / AI", "—", "浏览器样机做不到原程序那些能力", "未做"],
];

function GuidePage() {
  return (
    <main className="h-full overflow-auto">
      <div className="mx-auto flex max-w-4xl flex-col gap-4 px-4 py-6">
        <h1 className="font-serif text-3xl">页面对照</h1>
        <p className="text-sm text-pretty text-muted">
          对照案序公开的工作台、项目、导图和审查组织方式。界面、颜色和节点是本平台自己的，没有使用案序安装包里的代码。
        </p>
        <div className="overflow-x-auto rounded-xl border border-line bg-surface">
          <table className="w-full min-w-[40rem] text-left text-sm">
            <thead className="border-b border-line text-muted">
              <tr>
                {["案序能力", "本平台入口", "操作", "状态"].map((head) => (
                  <th key={head} className="px-3 py-3 font-medium">
                    {head}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ROWS.map((row) => (
                <tr key={row[0]} className="border-b border-line last:border-0">
                  {row.map((cell, index) => (
                    <td key={`${row[0]}-${index}`} className="px-3 py-3 align-top">
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </main>
  );
}
