# 项目当前状态快照（CURRENT_STATE）

> **给下一次接手的 GPT / AI**：先读 `AGENTS.md`，再读本文件，即可掌握 100% 当前项目状态并无缝继续。
> **最后更新时间**：2026-12-25

---

## 一、各环境版本对照（已统一以现有正式版为基线）

| 环境 / 分支 | 当前版本 | 最新状态 | 说明 |
|---|---|---|---|
| **正式链接 `go/index.html`** | **`v148`**（`2026-12-25`） | 线上基线 `https://xudongcn97-alt.github.io/pm-tracker-web/go/`（SHA-256 `8c1e886b…`） | 经用户确认作为唯一主线基线；零改动保留原文件 |
| **仓库源码 `src/`（编辑端 + 访客端）** | **`v148`**（`2026-12-25`） | 已从正式版 `go/index.html`（`9906794`）完整反拆回填并对齐 | 含瑞士物流联单台账（`lgSlip150`）、深色适配、项目概览增强（`ov150*`）、版本日志（`openVersionLog146`）与返修逐行余额引擎（`computeRepairBalances149`） |
| **测试链接 `test/index.html`** | **`v148`**（`2026-12-25`） | 已从统一后的 `src/` 重新构建并校验（`https://xudongcn97-alt.github.io/pm-tracker-web/test/`） | 与正式版 `go/index.html` 同源同基线，供后续迭代起步 |
| **WorkBuddy 国内入口** | 旧版（上次实查 `v130`） | 待同步最新 `go/index.html`（容器内 403 不可达） | 需在可访问环境将 `go/index.html` 同步覆盖 |

---

## 二、当前架构状态

- **纯净公开源码 (`src/app/`)**：
  - 6 份 CSS 模块（`01..06-*.css`，其中 `06-voucher-only.css` 含瑞士物流联单 `lgSlip150` 与深色模式样式）+ 8 份 JS 模块（`01..08-*.js`）+ `src/app/index.html` + 免密访客端 `src/guest/visitor.html` + 外层登录壳 `src/shell/index.template.html`。
  - 隐私底稿与同步令牌仍完全隔离在 AES-256-GCM 加密库 `src/vault/private-vault.enc.b64` 中，公开文件 37 文件 15 探针零泄露。
- **关键风险备忘**：
  - `go/` 与 `test/` 同源（`https://xudongcn97-alt.github.io`），共享 `LS_KEY` 与 WorkBuddy `/sync` 目标；在线测试请使用无痕窗口避免混用本机缓存。
  - `tests/v146-ux-streamline.mjs`、`tests/v148-followup-repair.mjs`、`tests/v149-linkage-board.mjs` 属于已废止的旧 `v146–v149` 实验分支断言，与当前正式版基线不匹配（核心 `v143` / `v144` / `v145` 及 `verify.mjs` 7/7 全部通过）。

---

## 三、接手注意事项（给下一位 AI / GPT）

1. 后续所有新开发均以当前统一后的 `main`（`src/` = 现有正式版 `v148` `9906794`）为唯一起点，切特性分支开发，先发 `test/index.html` 验收后再晋升 `go/index.html`。
2. 严禁修改 WorkBuddy `/access123`、`/sync` 协议、`LS_KEY`、`pm_data.json`、`pm_img_v102_*`、`pm_backup_*` 与既有 `RC414_` 核心字段。
3. 每次更新必须同时维护编辑端与免密访客端（`src/guest/visitor.html`），运行 `node scripts/verify.mjs --target test/index.html --key <PM-121.key>`（7/7 含零泄露扫描），并更新本文件与 `CHANGELOG.md`。
