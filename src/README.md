# PM Tracker 源码目录说明（v137+ 模块化架构）

自 `v137`（路线二 M1）起，本仓库已完成无损脱壳，**彻底移除旧版 80 条运行时字符串补丁机制**，采用「公开模块化纯净源码 + 隐私数据独立 AES-256-GCM 加密库 + 零补丁登录壳」结构。

## 目录结构

```text
src/
├── app/                              # 100% 公开纯净应用源码（严禁放密钥与真实业务底数）
│   ├── index.html                    # 主应用 HTML 骨架与占位符
│   ├── styles/                       # 按层叠顺序拆分的 5 份样式模块
│   │   ├── 01-base-core.css          # 基础变量、布局骨架与深色模式
│   │   ├── 02-workbench-detail.css   # 工作台、项目列表与详情视图样式
│   │   ├── 03-ledger-config.css      # 业务台账、工单卡片与设备配置样式
│   │   ├── 04-mobile-sync.css        # 移动端响应式、focus109 与云同步弹窗
│   │   └── 05-v130-v136-features.css # 交付流转、OCR/粘贴识别、概览合并与筛选对齐
│   └── scripts/                      # 按顶层逻辑边界拆分的 7 份 JS 模块
│       ├── 01-data-and-config.js     # 底数占位、版本常量、阶段规范、设备配置引擎
│       ├── 02-store-and-filters.js   # 数据构建 rebuild、筛选、排序与工作台统计
│       ├── 03-render-and-ledger.js   # 列表/看板/工作台渲染与设备台账 UI
│       ├── 04-drawer-and-editor.js   # 拖拽上传、画廊、项目详情抽屉、编辑与新建弹窗
│       ├── 05-export-and-sync.js     # 导出/备份、WorkBuddy 云同步、双域 cloudHostOK、冲突合并
│       ├── 06-init-and-flow130.js    # 初始化、链式交付与维修流转（v130+）、返回定位
│       └── 07-mobile-ocr-enhancements.js # 移动端 adapt109、粘贴解析 extract135、本地表格 OCR
├── guest/
│   └── visitor.html                  # 免密只读访客端完整源码（保留 SNAPSHOT_123 占位符）
├── shell/
│   └── index.template.html           # 零补丁外层登录壳（支持 GitHub Pages & WorkBuddy 双域）
└── vault/
    └── private-vault.enc.b64         # AES-256-GCM 加密的隐私数据包（仅含 token / 250图目录 / 4块底数）
```

## 构建与校验命令

```bash
# 1. 构建到 dist/index.html（预览，不改线上文件）
node scripts/build.mjs --key /path/to/PM-121.key

# 2. 构建正式线上产物 go/index.html（GitHub Pages 与 WorkBuddy 通用）
node scripts/build.mjs --key /path/to/PM-121.key --out go/index.html

# 3. 运行全量校验（带密钥会额外执行 AES-GCM 回读与公开仓零泄露扫描）
node scripts/verify.mjs --key /path/to/PM-121.key

# 4. 无密钥环境下的基础语法与结构校验（适用于 CI 或未提供密钥的 AI 会话）
node scripts/verify.mjs
```
