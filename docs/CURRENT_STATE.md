# 项目当前状态快照（CURRENT_STATE）

> **给下一次接手的 GPT / AI**：先读 `AGENTS.md`，再读本文件，即可掌握 100% 当前项目状态并无缝继续。
> **最后更新时间**：2026-12-22

---

## 一、各环境版本对照

| 环境 / 分支 | 当前版本 | 最新状态 | 说明 |
|---|---|---|---|
| **开发分支 `feat/v138-independent-ledger`** | **`v138`** | 已完成构建、全量校验与双端 E2E 实测，已提 PR 待合并 | 路线二 M2-上：独立松耦合设备台账、4 大核心流水、单条强绑凭证、5 卡数量 KPI、月份筛选与对账 CSV 导出 |
| **GitHub `main`（当前线上）** | `v137` | `0ecc171`（GitHub Pages 已构建上线） | 路线二 M1 模块化架构已上线；待合并 `v138` PR 后自动升级为 `v138` |
| **WorkBuddy 静态入口** | 旧于 `v137` | 待同步 `v138` 的 `go/index.html` | `v138` 合并并在 GitHub 验证后，将同一份 `go/index.html` 同步更新至 WorkBuddy |
| **历史基线仓 `pm-tracker`** | `v102-dev.9` | `b30cc5b` | 仅作历史归档参考，不再作为开发源，统一以 `pm-tracker-web` 为准 |

---

## 二、当前架构状态（v137+ 模块化架构 + v138 独立台账）

- **纯净公开源码 (`src/app/`)**：
  - 6 份 CSS 模块（`src/app/styles/01..06-*.css`，含 `06-v138-ledger.css`）+ 7 份 JS 模块（`src/app/scripts/01..07-*.js`）+ `src/app/index.html`。
  - 零运行时字符串补丁；外层壳（`src/shell/index.template.html`）仅保留双域校验、登录/30 天免登、`/access123`、`/sync` 传输层与访客 iframe；成品 `go/index.html` 约 `939 KB`。
- **隐私数据加密隔离 (`src/vault/private-vault.enc.b64`)**：
  - `token`、250 张加密图目录（`ids`/`thumbs`/`catalog`）与 4 块历史底数均以 AES-256-GCM 加密态隔离保存；构建时通过未入库的 `PM-121.key` 在内存中自动拼装并封包。
- **独立设备台账 (`v138`)**：
  - 4 大核心流水（`进货/入库`、`正常出货`、`返修收货`、`维修出货`）+ `lgKindGroup()` 向下兼容历史所有旧类型名。
  - 默认独立建单（`projectUnlinked: '1'`），「关联项目」折叠为纯选填项；单条流水通过 `pkey = 'lg:' + id`、`kind = 'equip'` 强绑单据凭证，无缝接入既有云端 `pm_img_v102_*` 增量同步与访客只读视图。
- **双域同步已打通**：
  - `src/app/scripts/05-export-and-sync.js` 中的 `cloudHostOK()` 同时放行 `https://xudongcn97-alt.github.io` 与 `https://pm-tracker-09297.app.workbuddy.host`。

---

## 三、路线二里程碑进度

- [x] **M0 · 协作与版本规范体系**：建立 `AGENTS.md`、`CHANGELOG.md`、`docs/CURRENT_STATE.md`、`docs/releases/TEMPLATE.md`。
- [x] **M1 · `v137` 无损脱壳、模块化拆分与双域同步**：已合并至 `main`（`0ecc171`）并部署上线 GitHub Pages。
- [x] **M2-上 · `v138` 独立松耦合的「设备台账」升级**：已完成开发、7 项自动化校验与编辑/访客双端 Headless Chrome E2E 实测，已提交 PR 待合并上线并同步 WorkBuddy。
- [ ] **M2-下 · `v139` 「自动识别 + 流程自动流转」升级（下一步）**：
  - 项目侧：粘贴微信消息或单据 → 自动匹配项目与节点，弹窗确认一键推进并强绑凭证至具体节点（凭证与节点强绑定，不加多人录入标识）；
  - 台账侧：粘贴发货/维修消息或快递截图 → 自动拆出流水类型、型号、数量、快递单号、往来方与日期，核对一眼入账（保持独立松耦合，不强绑项目）；
  - 同步更新 `src/guest/visitor.html`（如有展示层增量）。
- [ ] **M3 · `v140` 移动端现场体验与细节收口**。

---

## 四、接手注意事项（给下一位 AI / GPT）

1. 开发 `v139` 前确认 `v138` PR 是否已合并进 `main`；合并后从最新 `main` 切特性分支开发 `v139`。
2. 改完代码务必运行 `node scripts/verify.mjs`（若本地有 `PM-121.key`，请用 `node scripts/build.mjs --key <路径> --out go/index.html` 和 `node scripts/verify.mjs --key <路径>` 完成封包与深度零泄露校验）。
3. 严禁修改 WorkBuddy `/access123`、`/sync` 协议、`LS_KEY`、`pm_data.json`、`pm_img_v102_*` 与既有 `RC414_` 核心字段；新增自动识别/流转字段必须向后兼容。
4. 每次更新完成后必须按 `AGENTS.md` 第四节补齐 `docs/releases/vXXX.md`，并同步刷新 `CHANGELOG.md` 与本文件。
