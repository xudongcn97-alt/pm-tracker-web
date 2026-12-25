# PM Tracker（项目跟踪终端）

一套面向商业显示、LED 屏幕工程交付与设备往来管理的纯前端静态管理系统，采用「单人维护 + 免密访客只读 + AES-256-GCM 隐私封包 + 双域云同步容灾」架构。

> **协作与发版必读顺序**：接手开发前请依次阅读 [AGENTS.md](AGENTS.md) → [docs/CURRENT_STATE.md](docs/CURRENT_STATE.md) → `docs/releases/` 最新版本说明。

---

## 一、目录结构

| 路径 | 职责说明 |
|---|---|
| `src/app/` | 编辑端纯净模块化源码（`index.html` + `styles/01..06-*.css` + `scripts/01..08-*.js`） |
| `src/guest/visitor.html` | 免密访客只读端源码（与编辑端双端同步） |
| `src/shell/index.template.html` | 零补丁外层登录壳模板（双域校验与加密载荷解包） |
| `src/vault/private-vault.enc.b64` | AES-256-GCM 加密封装的隐私底稿与配置（需本地未入库密钥解包） |
| `scripts/` | 封包构建脚本 `build.mjs` 与全量校验/零泄露扫描脚本 `verify.mjs` |
| `go/` | **正式发布入口**（`go/index.html` 与历史静态加密资源；未经明确验收禁止覆盖） |
| `test/` | **测试发布入口**（`test/index.html`，所有新版本先发测试通道验收） |
| `docs/` | 当前状态快照 [docs/CURRENT_STATE.md](docs/CURRENT_STATE.md) 与各版本说明 `docs/releases/` |
| `tests/` | 自动化回归测试脚本 |
| [CHANGELOG.md](CHANGELOG.md) | 正式版主线与当前测试版单一编号更新日志 |

---

## 二、常用开发与校验命令

```bash
# 1. 构建测试版线上产物（先发测试通道验收，不触碰正式版 go/index.html）
node scripts/build.mjs --key /path/to/PM-121.key --out test/index.html
node scripts/verify.mjs --target test/index.html --key /path/to/PM-121.key

# 2. 验收确认后，构建/晋升正式版产物（GitHub Pages 与 WorkBuddy 双域通用）
node scripts/build.mjs --key /path/to/PM-121.key --out go/index.html
node scripts/verify.mjs --target go/index.html --key /path/to/PM-121.key

# 3. 无密钥基础校验（语法、双域校验、访客端与外层壳一致性）
node scripts/verify.mjs --target test/index.html

# 4. 本地脱敏空底数预览（输出到已忽略的 dist/，绝不替代正式封包）
node scripts/build.mjs --preview-empty dist/preview.html
```

---

## 三、核心安全与协作红线

1. **公开仓库零泄露**：严禁提交密钥文件、云端同步令牌或真实客户/项目明文数据。
2. **数据与协议向后兼容**：严禁破坏既有 `LS_KEY`、`/access123`、`/sync` 与云端文件命名规范；同步核心 `05-export-and-sync.js` 与登录壳 `src/shell/index.template.html` 保持非必要零改动。
3. **测试/正式严格隔离**：先在特性分支开发并发布到 `test/index.html`，用户验收确认后再晋升 `go/index.html` 并同步至 WorkBuddy。
4. **双端一致**：任何界面、样式或展示逻辑调整须同步更新编辑端与 `src/guest/visitor.html`。