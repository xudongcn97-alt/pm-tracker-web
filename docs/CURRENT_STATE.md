# 项目当前状态快照（CURRENT_STATE）

> **给下一次接手的 GPT / AI**：先读 `AGENTS.md`，再读本文件，即可掌握 100% 当前项目状态并无缝继续。
> **最后更新时间**：2026-12-25

---

## 一、各环境版本对照（以现有正式版主线为准）

| 环境 / 分支 | 当前版本 | 最新状态 | 说明 |
|---|---|---|---|
| **正式链接 `go/index.html`** | **`v148`**（`2026-12-25`） | 线上基线 `https://xudongcn97-alt.github.io/pm-tracker-web/go/?sharecode=SH5FFBISHJ`（SHA-256 `8c1e886b…`） | 唯一正式版基线，零改动保留；未获明确确认前严禁覆盖 |
| **测试链接 `test/index.html`** | **`v149`**（`2026-12-25`） | 待验收 `https://xudongcn97-alt.github.io/pm-tracker-web/test/?sharecode=SH5FFBISHJ` | 严格基于正式版 `v148` 增量叠加：设备配置空态 42px 单行收紧 + 移动端现场施工专项精调 + 一体紧贴表格列表 + 四档分辨率双栏 0px 齐平 + 设备清单 OCR 84 张真实样本训练提速（单表 ~45s→2.1s、成本表尺寸 72/72 全核验、配件 0→63 命中、`/test/` 自动回退 `../go/assets135/`） |
| **仓库源码 `src/`（编辑端 + 访客端）** | **`v149`**（`2026-12-25`） | 与 `test/index.html` 完全一致；`05-export-and-sync.js` 与 `src/shell/index.template.html` 相对正式版零改动 | `VERSION_LOG_146`、`CHANGELOG.md`、`docs/releases/v146–v149.md` 已全部收口对齐正式版主线，消除历史编号重叠 |
| **WorkBuddy 国内入口** | 旧版（上次实查 `v130`） | 待同步最新 `go/index.html`（容器内 403 不可达） | 正式版验收确认后将同一份 `go/index.html` 同步覆盖 |

---

## 二、当前架构与红线

- **纯净公开源码 (`src/app/`)**：
  - 6 份 CSS 模块（`01..06-*.css`，含瑞士物流联单 `.lgSlip150`、深色适配与 `v149` 现场施工移动端精调、一体紧贴列表及多分辨率双栏展开驾驶舱）+ 8 份 JS 模块（`01..08-*.js`）+ `src/app/index.html` + 免密访客端 `src/guest/visitor.html` + 零补丁外层登录壳 `src/shell/index.template.html`。
  - 隐私底稿与同步令牌独立加密在 `src/vault/private-vault.enc.b64` 中，公开文件 36 文件 15 探针零泄露。
- **核心约束与已知注意点**：
  - 线上访问地址务必保留 `?sharecode=SH5FFBISHJ`，否则外层壳会退回旧版单身份分支。
  - `go/` 与 `test/` 同源（`https://xudongcn97-alt.github.io`），共享 `LS_KEY` 与 WorkBuddy `/sync` 目标；测试链接请在无痕窗口验收。
  - `test/` 目录仅含 `index.html`（无静态资源复制），已在 `pmRead122` 与 `Screen135.script` 中自动回退读取同域 `../go/thumb122/`、`../go/media122/` 与 `../go/assets135/`（完整走 AES-256-GCM 解密与 SHA-256 校验），缩略图、原图与 OCR 识别均可在测试链接直接访问。

---

## 三、接手注意事项（给下一位 AI / GPT）

1. 后续所有改动均从最新 `main` 切特性分支开发，保持 `src/app/scripts/05-export-and-sync.js` 与 `src/shell/index.template.html` 零非必要改动；先构建并验收 `test/index.html`，确认后再晋升 `go/index.html`。
2. 严禁修改 WorkBuddy `/access123`、`/sync` 协议、`LS_KEY`、`pm_data.json`、`pm_img_v102_*`、`pm_backup_*` 与既有 `RC414_` 核心字段。
3. 每次更新必须同时维护编辑端与免密访客端（`src/guest/visitor.html`），同步应用内 `VERSION_LOG_146`，运行 `node scripts/verify.mjs --target test/index.html --key <PM-121.key>`（7/7 含零泄露扫描），并更新 `docs/releases/vXXX.md`、`CHANGELOG.md` 与本文件。
