# AGENTS.md — PM Tracker（项目跟踪终端）AI / GPT 协作与发版强制规范

> **适用对象**：所有接手本仓库进行开发、重构、修复或发版的 AI 助手（GPT / Codex / Antigravity / WorkBuddy AI 等）。
> **接手必读顺序**：每次开始任何任务前，必须先依次阅读：
> 1. 本文件 `AGENTS.md`（不可违背的红线与流程）
> 2. `docs/CURRENT_STATE.md`（当前线上与本地最新进度、已完成内容、待办规划）
> 3. `docs/releases/` 下最新一份版本说明文档（了解上一版具体改了什么）

---

## 一、项目背景与核心定位

- **产品**：PM Tracker（项目跟踪终端）—— 纯前端静态工程交付与设备台账管理工具。
- **真实使用角色**：
  - **编辑端**：仅 1 位负责人（项目所有者）更新项目进度与台账。**禁止添加多人协同、录入人署名、复杂权限审批等冗余元素**。
  - **查看端**：另 1 位同事通过免密只读模式查看最新数据，不编辑数据。
- **核心业务双主线（松耦合）**：
  1. **项目进度主线**：跟踪工程项目全流程节点，**凭证（物流单/施工照/验收单/维修照）与具体节点强绑定**。
  2. **设备台账主线**：独立记录设备的**进货/入库、正常出货、返修收货、维修出货**流水，**不与项目强挂钩**（「关联项目」为纯选填项）。
- **双域名与双通道发布要求（测试/正式隔离 + 网络容灾）**：
  - **正式链接（GitHub Pages）**：`https://xudongcn97-alt.github.io/pm-tracker-web/go/`（对应产物 `go/index.html`）
  - **测试链接（GitHub Pages）**：`https://xudongcn97-alt.github.io/pm-tracker-web/test/`（对应产物 `test/index.html`）
  - **正式链接（WorkBuddy 托管与后端）**：`https://pm-tracker-09297.app.workbuddy.host`
  - **硬性发版流程**：每次新版本必须先构建发布到 `test/index.html`（测试链接）供用户在线实测；**只有用户明确验收确认“上线正式版”后**，才将同一份成品晋升覆盖至 `go/index.html`（正式链接）并同步更新至 WorkBuddy。前端代码必须**同时放行 GitHub Pages 与 WorkBuddy 双域**进行云端同步与资源读取。

---

## 二、绝对红线（严禁触碰）

1. **严禁泄露隐私与密钥**：
   - 本仓库为 **公开仓库**。
   - 绝对禁止在任何提交、文档、注释或对话中写入：`PM-121.key`、WorkBuddy 同步令牌（`bundle.token`）、真实客户/项目明细数据（`RAW` / `RAW_EXTRA` / `seedData` / `__ASSETS` 明文）。
   - 隐私底数与同步令牌必须始终以 AES-256-GCM 加密态保存在加密封装包内，仅在本地构建时通过未入库的 `PM-121.key` 在内存中参与封包。
2. **严禁破坏云端与本地数据兼容性**：
   - 严禁修改 WorkBuddy 后端接口路径与协议：`/access123`、`/sync`。
   - 严禁修改既有数据存储键（`LS_KEY`）、云端文件名规范（`pm_data.json`、`pm_img_v102_*`、`pm_backup_*`）、版本号前缀（`RC414_`）及既有核心字段结构。
   - 新增业务字段（如新版独立台账字段、自动流转标记）必须做到**向后兼容（仅追加、不删改老字段、老数据读取自动兜底）**。
3. **编辑端与免密访客端必须同步**：
   - 任何涉及展示结构、样式变量或数据解析的更新，必须同时保证编辑模式与只读访客模式（`visitor`）一致，不得只改一端。
4. **严禁直接强推覆盖生产主分支**：
   - 所有改动必须在特性分支开发、通过校验脚本并留存备份后再合并上线；禁止基于过旧提交覆盖 `main` 上的新提交。

---

## 三、UI 与体验约束

- 以 v136 界面为固定基线，沿用原有页面、导航、表单与布局。新功能优先融入已有操作，未经用户明确要求不新增识别入口、速记窗口或底部快捷导航，不重画界面。
- 样式优化遵循 4px/8px 对齐网格与清晰层级，同行控件保持同高对齐、无半像素坐标、无孤立折行。

### 开发、构建与校验命令（v137+ 模块化架构）

详见 `src/README.md`：

```bash
# 1. 构建测试版线上产物 test/index.html（先发测试链接验收，不动正式版 go/index.html）
node scripts/build.mjs --key /path/to/PM-121.key --out test/index.html
node scripts/verify.mjs --target test/index.html --key /path/to/PM-121.key

# 2. 用户验收通过后，构建/晋升正式线上产物 go/index.html（GitHub Pages 与 WorkBuddy 双域通用）
node scripts/build.mjs --key /path/to/PM-121.key --out go/index.html
node scripts/verify.mjs --target go/index.html --key /path/to/PM-121.key

# 3. 无密钥基础校验（无密钥环境必跑：模块语法、双域校验、访客端与外壳一致性）
node scripts/verify.mjs --target test/index.html

# 4. 无密钥空底数本地预览（仅用于本地浏览器 UI/交互调试，绝不替代正式封包）
node scripts/build.mjs --preview-empty dist/preview.html
```

---

## 四、每次版本更新的强制交付物（GPT 与所有 AI 必须严格执行）

**每次完成一个版本的更新（无论大重构还是小修复），在宣布完成前，必须按顺序完成以下 4 项动作，缺一不可：**

1. **编写本版本专属说明文档**：
   - 复制 `docs/releases/TEMPLATE.md`，新建 `docs/releases/v<版本号>.md`。
   - 必须如实写清：版本号与日期、核心改动清单、涉及文件/模块、数据结构与云端兼容性说明、双端（编辑/访客）与双域（GitHub/WorkBuddy）校验结果、**GitHub → WorkBuddy 同步发布步骤**、回滚基准提交。
2. **更新 `CHANGELOG.md`**：
   - 在顶部追加本版本的简明条目，并链接到 `docs/releases/v<版本号>.md`。
3. **更新 `docs/CURRENT_STATE.md`**：
   - 更新「当前最新版本」「GitHub 与 WorkBuddy 同步状态」「已完成里程碑」「下一步待办与交接注意事项」，确保下一次接手的 AI/GPT **只读这一份文件就能无缝接着干**。
4. **运行自动化校验并在交付回复中汇报**：
   - 明确向用户汇报：校验结果、是否修改了数据结构、需要同步到 WorkBuddy 的具体产物路径（如 `go/index.html`）以及本次遗留/未测项。

---

## 五、给用户的 GPT 快捷开场指令

每次切换给 GPT 更新项目时，只需把下面这句话发给 GPT：

> 请先阅读仓库根目录的 `AGENTS.md`、`docs/CURRENT_STATE.md` 以及 `docs/releases/` 下最新的版本说明文档，严格按照规范执行本次更新，并在更新完成后按 `AGENTS.md` 第四节要求补齐本版本说明文档、更新 `CHANGELOG.md` 和 `docs/CURRENT_STATE.md`。
