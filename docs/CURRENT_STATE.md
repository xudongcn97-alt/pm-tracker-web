# 项目当前状态快照（CURRENT_STATE）

> **给下一次接手的 GPT / AI**：先读 `AGENTS.md`，再读本文件，即可掌握 100% 当前项目状态并无缝继续。
> **最后更新时间**：2026-12-22

---

## 一、各环境版本对照

| 环境 / 分支 | 当前版本 | 最新状态 | 说明 |
|---|---|---|---|
| **开发分支 `feat/v137-modular-m1`** | **`v137`** | 已完成构建与全量校验，已提 PR 待合并 | 路线二 M1：基于 `094b9ba` 脱壳模块化、零运行时补丁、`cloudHostOK` 双域放行 |
| **GitHub `main`（当前线上）** | `v136` | `8b13148`（含 `094b9ba`） | 待合并 `v137` PR 后自动升级为 `v137` |
| **WorkBuddy 静态入口** | 旧于 `v136` | 待同步 `v137` 的 `go/index.html` | `v137` 合并并在 GitHub 验证后，可直接同步同一份 `go/index.html` 至 WorkBuddy |
| **历史基线仓 `pm-tracker`** | `v102-dev.9` | `b30cc5b` | 仅作历史归档参考，不再作为开发源，统一以 `pm-tracker-web` 为准 |

---

## 二、当前架构状态（v137 模块化架构已成型）

- **纯净公开源码 (`src/app/`)**：
  - 5 份 CSS 模块（`src/app/styles/01..05-*.css`）+ 7 份 JS 模块（`src/app/scripts/01..07-*.js`）+ `src/app/index.html`。
  - 彻底消除了原有 80 条运行时字符串补丁（v130×13 + v135/136×67）与 `change()`/`inject()` 脆弱锚点。
  - 外层壳（`src/shell/index.template.html`）仅保留双域校验、登录/30 天免登、`/access123`、`/sync` 传输层与访客 iframe；成品 `go/index.html` 瘦身至 `928 KB`。
- **隐私数据加密隔离 (`src/vault/private-vault.enc.b64`)**：
  - `token`、250 张加密图目录（`ids`/`thumbs`/`catalog`）与 4 块历史底数（`__ASSETS`、`#seedData`、`RAW`、`RAW_EXTRA`）均以 AES-256-GCM 加密态隔离保存；构建时通过未入库的 `PM-121.key` 在内存中自动拼装并重新封包。
- **双域同步已打通**：
  - `src/app/scripts/05-export-and-sync.js` 中的 `cloudHostOK()` 已同时放行 `https://xudongcn97-alt.github.io` 与 `https://pm-tracker-09297.app.workbuddy.host`。

---

## 三、路线二里程碑进度

- [x] **M0 · 协作与版本规范体系**：建立 `AGENTS.md`、`CHANGELOG.md`、`docs/CURRENT_STATE.md`、`docs/releases/TEMPLATE.md`。
- [x] **M1 · `v137` 无损脱壳、模块化拆分与双域同步**：已完成并通过 7 项自动化校验与 Headless Chrome 实测，已提交 PR 待上线并同步 WorkBuddy。
- [ ] **M2-上 · `v138` 独立松耦合的「设备台账」升级（下一步）**：
  - 直接在 `src/app/scripts/03-render-and-ledger.js` 与 `06-init-and-flow130.js` 等干净模块上开发；
  - 聚焦「进货/入库 · 正常出货 · 返修收货 · 维修出货」四类流水；
  - 「关联项目」为纯选填项（不与项目强挂钩），单条记录强绑凭证图与物流单号，支持按型号/单号/类型/月份快查汇总与导出；
  - 严格保持 1 人编辑 + 1 人免密只读，不加多人录入标识；同步更新 `src/guest/visitor.html`。
- [ ] **M2-下 · `v139` 「自动识别 + 流程自动流转」升级**：
  - 项目侧：粘贴微信消息或单据 → 自动匹配项目与节点，弹窗确认一键推进并强绑凭证至节点；
  - 台账侧：粘贴发货/维修消息或快递截图 → 自动拆出类型、型号、数量、单号、日期，核对一眼入账（不强绑项目）。
- [ ] **M3 · `v140` 移动端现场体验与细节收口**。

---

## 四、接手注意事项（给下一位 AI / GPT）

1. 开发新功能前确认 `v137` PR 是否已合并进 `main`；合并后请从最新 `main` 切分支开发 `v138`。
2. 改完代码务必运行 `node scripts/verify.mjs`（若本地有 `PM-121.key`，请用 `node scripts/build.mjs --key <路径> --out go/index.html` 和 `node scripts/verify.mjs --key <路径>` 完成封包与深度零泄露校验）。
3. 严禁修改 WorkBuddy `/access123`、`/sync` 协议与既有 `RC414_` 核心字段；新增台账/流转字段必须向后兼容。
4. 每次更新完成后必须按 `AGENTS.md` 第四节补齐 `docs/releases/vXXX.md`，并同步刷新 `CHANGELOG.md` 与本文件。
