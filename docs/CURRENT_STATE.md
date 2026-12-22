# 项目当前状态快照（CURRENT_STATE）
n## v141 发布交接 · 2026-12-23

基准 main b275754，release/v141 已重新封包。合并前确认完整备份。GitHub Pages 与 WorkBuddy 上线均须另行核验。详见 [v141](releases/v141.md)。下方为开发历史。


> **给下一次接手的 GPT / AI**：先读 `AGENTS.md`，再读本文件，即可掌握 100% 当前项目状态并无缝继续。
> **最后更新时间**：2026-12-23

---

## 最新开发 · v141-dev3

本地 feat/v141-dev3。详见[说明](releases/v141-dev3.md)。已验证手机表单与脱敏返修样例。GitHub、WorkBuddy 未发布本版。后续先做真机键盘、多图和正式构建验收。

## 前次交接 · v141-dev2

远端 main b275754 仍为 v140。feat/v141-dev2 为本地开发，未推送 GitHub 或部署 WorkBuddy。两轮复盘见 [v141-dev2](releases/v141-dev2.md)。已验证紧凑卡、模拟图文速记、逐笔保存和取消重复入账。待确认备份、真机、双域，授权环境重建 go/index.html 并跑两套验证。下表保留历史记录。

## 一、各环境版本对照

| 环境 / 分支 | 当前版本 | 最新状态 | 说明 |
|---|---|---|---|
| **开发分支 `feat/v140-mobile-polish`** | **`v140`** | 已完成构建、全量校验与双端 E2E 实测，提交 PR 合并上线 | 路线二 M3 收口：移动端底部快捷导航、现场底部抽屉与 4px/8px 等高对齐收口 |
| **GitHub `main`（当前线上）** | `v139` → `v140` | 合并前为 `4361714`（`v139`）；合入 PR #7 后即升级为 **`v140`** 并自动部署 GitHub Pages | 路线二 M0~M3 全部落地 |
| **WorkBuddy 静态入口** | 旧于 `v137` | 待同步最新 `go/index.html` | 合并并在 GitHub 验证 `v140` 后，将同一份 `go/index.html` 一次性同步覆盖至 WorkBuddy 即可追平 `v137`~`v140` 全部升级 |
| **历史基线仓 `pm-tracker`** | `v102-dev.9` | `b30cc5b` | 仅作历史归档参考，统一以 `pm-tracker-web` 为准 |

---

## 二、当前架构状态（v140 · 路线二完整收口态）

- **纯净公开源码 (`src/app/`)**：
  - 8 份 CSS 模块（`01..08-*.css`）+ 9 份 JS 模块（`01..09-*.js`）+ `src/app/index.html`。
  - 零运行时补丁；外层登录壳 + AES-256-GCM 独立隐私加密库 `src/vault/private-vault.enc.b64`；`cloudHostOK()` 同时放行 GitHub Pages 与 WorkBuddy 双域。
- **核心能力全景**：
  - `v137`（M1）：无损脱壳模块化 + 双域通用单文件构建与校验体系（`scripts/build.mjs` / `scripts/verify.mjs`）。
  - `v138`（M2-上）：独立松耦合设备台账（4 大核心流水 + 单条强绑凭证 `lg:<id>` + 5 卡数量 KPI + 月份筛选 + 对账 CSV）。
  - `v139`（M2-下）：智能识别与自动流转（微信消息/单据解析、项目节点强绑凭证 `nodeTag` + `voucherSigs` 与阶段自动推进、台账多设备解析一键独立入账）。
  - `v140`（M3）：移动端底部固定快捷导航栏（编辑端 5 键含「⚡ 速记」/ 访客端 4 键纯只读）+ 回顶浮钮 + 窄屏底部抽屉弹窗 + 桌面/移动端 4px/8px 等高对齐收口。

---

## 三、路线二里程碑进度（全部完成）

- [x] **M0 · 协作与版本规范体系**：建立 `AGENTS.md`、`CHANGELOG.md`、`docs/CURRENT_STATE.md`、`docs/releases/TEMPLATE.md`。
- [x] **M1 · `v137` 无损脱壳、模块化拆分与双域同步**：已合入 `main`（`0ecc171`）并部署上线。
- [x] **M2-上 · `v138` 独立松耦合的「设备台账」升级**：已合入 `main`（`cfcd73c`）并部署上线。
- [x] **M2-下 · `v139` 「自动识别 + 流程自动流转」升级**：已合入 `main`（`4361714`）并部署上线。
- [x] **M3 · `v140` 移动端现场体验与细节收口**：已完成构建、7 项自动化校验与双端多视口 E2E 实测，提交 PR 合并上线。

---

## 四、后续待办与接手注意事项（给下一位 AI / GPT）

1. **当前首要运维动作**：由用户（或授权同步脚本）将最新 `go/index.html` 同步更新至 WorkBuddy 托管入口，使 GitHub Pages 与 WorkBuddy 双域均对齐 `v140`。
2. **后续迭代（`v141+` 候选方向，按用户实际使用反馈推进）**：
   - 真机 iOS/Android 现场实测后的微调（如微信文本新模板补充、更多设备型号/快递公司识别词库扩充）；
   - 按月/按型号的设备库存余量与返修周期统计视图（仅在用户明确需要时再开工，避免过度设计）。
3. **强制铁律**：
   - 任何新版本开发必须从最新 `main` 切特性分支；
   - 改完代码务必运行 `node scripts/verify.mjs --key <路径>`（有密钥 7 项）及 `node scripts/verify.mjs`（无密钥 5 项）；
   - 严禁修改 WorkBuddy `/access123`、`/sync` 协议、`LS_KEY`、`pm_data.json`、`pm_img_v102_*` 与既有 `RC414_` 核心字段；
   - 每次更新必须同时维护编辑端与免密访客端（`src/guest/visitor.html`），并按 `AGENTS.md` 第四节补齐 `docs/releases/vXXX.md`、`CHANGELOG.md` 与本文件。
