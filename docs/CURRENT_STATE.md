# 项目当前状态快照（CURRENT_STATE）

> **给下一次接手的 GPT / AI**：先读 `AGENTS.md`，再读本文件，即可掌握 100% 当前项目状态并无缝继续。
> **最后更新时间**：2026-12-23

---

## 一、各环境版本对照

| 环境 / 分支 | 当前版本 | 最新状态 | 说明 |
|---|---|---|---|
| **候选分支 `feat/v149-repair-balance`** | **`v149`（返修余额候选）** | 已构建并校验 `test/index.html`（SHA-256 `a027010b…`） | 返修逐行余额与分批回件、冲销撤销、双端 `eventId` 并集合并、访客只读同步；停在隔离候选态待验收 |
| **测试链接 `test/index.html`（`main`）** | **`v149`（联动版 `563348c`）** | `https://xudongcn97-alt.github.io/pm-tracker-web/test/`（SHA-256 `0d2976cd…`） | 待合并候选 PR 后升级至返修余额版 |
| **正式链接 `go/index.html`** | **`v145`** | 稳定线上 `https://xudongcn97-alt.github.io/pm-tracker-web/go/`（SHA-256 `42a6425a…`） | 沿用原永久地址零改动；未经用户明确验收绝不覆盖 |
| **WorkBuddy 国内入口** | 旧版（上次实查 `v130`） | 待正式版确认后同步（容器内实测 403 不可达） | 严禁宣称双端已完成 |
| **历史基线仓 `pm-tracker`** | `v102-dev.9` | `b30cc5b` | 仅作历史归档参考，统一以 `pm-tracker-web` 为准 |

---

## 二、当前架构状态（模块化封包 + `v143`–`v149` 演进）

- **纯净公开源码 (`src/app/`)**：
  - 6 份 CSS 模块（`01..05` 原始基线 + `06-voucher-only.css` 增量局部样式）+ 8 份 JS 模块（`01..08-*.js`）+ `src/app/index.html` + 免密访客端 `src/guest/visitor.html`。
  - 外层登录壳 + AES-256-GCM 独立隐私加密库 `src/vault/private-vault.enc.b64`；`cloudHostOK()` 同时放行 GitHub Pages 与 WorkBuddy 双域。
- **关键风险备忘**：
  - `go/` 与 `test/` 同源（`https://xudongcn97-alt.github.io`），共享 `LS_KEY`（`pm_track_terminal_rc413_rc2_external_v1`）、IndexedDB 与 WorkBuddy `/sync` 目标，仅靠路径不能隔离本机与云端存储。

---

## 三、已完成里程碑与下一步演进规划（v149–v158 路线）

- [x] **`v143`–`v146`**：回归 v136 基线、IndexedDB 同步减负与防假冲突、删图提速、界面瘦身与就地抽屉。
- [x] **`v147`–`v148`**：工作台去冗余、侧栏底栏修复、进展快捷跟进日、等通知静音停滞、内置版本日志。
- [x] **`v149`（候选 `feat/v149-repair-balance`）**：
  - 恢复干净工作台并增加紧凑返修余额卡片；
  - 台账选项目自动带入地址/联系人/配置、验收单轻提示结案、在途交付看板；
  - **返修逐行余额与分批回件引擎**（修复 R01 串单消警、R02 填寄回单号误闭环、R03 否定句误报，支持在途/待检/异常/合格/核销、冲销撤销、混单位隔离、并发并集合并与访客只读同步）。
- [ ] **下一步优先级待办**：
  1. **用户验收 `v149` 返修余额候选版**（含实机 iPhone Safari 与真实云端核验）；
  2. **`v150` 返修对账总览与供应商催办视图**：按供应商/门店/型号/等待天数/异常类型筛选与逐级下钻，生成人工复核催办草稿，并复盘 v149–v150；
  3. **`v151`–`v158`**：工作台排期、项目与设备联动深化、统一视觉系统、手机专项、智能录入、数据架构试点、组件复用与稳定性验收；
  4. **正式发布与 WorkBuddy 同步**：待用户明确确认后，再按 `go/index.html` 正式封包并同步至 WorkBuddy。

---

## 四、接手注意事项（给下一位 AI / GPT）

1. 任何新功能开发必须从最新 `main` 切特性分支，严禁强推覆盖 `main` 或未经验收改动 `go/index.html`。
2. 改完代码务必运行 `for suite in tests/*.mjs; do node "$suite"; done`、`node scripts/verify.mjs --target test/index.html`（无密钥）及 `--key`（有密钥）全量校验。
3. 严禁修改 WorkBuddy `/access123`、`/sync` 协议、`LS_KEY`、`pm_data.json`、`pm_img_v102_*`、`pm_backup_*` 与既有 `RC414_` 核心字段。
4. 每次更新必须同时维护编辑端与免密访客端（`src/guest/visitor.html`），并按 `AGENTS.md` 第四节更新 `docs/releases/vXXX.md`、`CHANGELOG.md` 与本文件。
