# 独立入口与历史样区

`sandbox/` 同时容纳正在维护的正式模块入口、组件检视页和历史样区，不能按目录名整体排除。活跃 UI 登记以 [tools/ui-contract.json](../tools/ui-contract.json) 为准；根构建入口以 [vite.config.ts](../vite.config.ts) 为准。以下清单核对于 2026-12-09。

## 正在维护的入口

先在仓库根使用 [.nvmrc](../.nvmrc) 指定的 Node 与配套 npm，运行 `npm ci`。五个模块都使用共享 Timber UI；主游戏是同一登记表中的第六个活跃 UI owner。

| 模块 | 用途与启动方式 | 构建归属 |
| --- | --- | --- |
| [木屋内装](cabin-interior/README.md) | `npm run dev:cabin`；独立陈设、家具与人物接触检视，主游戏复用围护和遮蔽规则 | 根 `npm run build` 包含其类型检查及 HTML |
| [林地](forest-expedition/README.md) | `npm run dev:forest`；三片林地的独立检视入口，主游戏已有小径往返与保存接线 | 根构建包含 HTML；独立入口使用自己的保存记录 |
| [Timber UI](timber-ui/README.md) | `npm run dev` 后打开 `/sandbox/timber-ui/`；共享主题、状态和对齐检查 | 根构建包含 HTML |
| [木作台](woodworking/README.md) | 根安装后，`npm --prefix sandbox/woodworking ci`；按模块 README 构建和试玩 | 独立 package/锁文件，构建组件 ESM、类型与离线 HTML；不在根 HTML 列表 |
| [正式人物与样衣检视](j01-wardrobe/README.md) | 以模块的 `vite.config.mts` 启动，默认读取正式公开 J01；样衣候选需显式提供匹配包 | 复用根依赖，使用独立 Vite 配置；不在根生产 HTML 列表 |

根生产构建还包含正式游戏 `index.html`。是否进入根构建与是否为活跃模块是两件事：木作台和试衣间仍须维护共享 UI、正式人物及适用的光照约定。具体行为与验证命令以各模块 README 和[工程验证](../VERIFICATION.md)为准。

## 归档样区

| 目录 | 已采用的后续成果 | 保留用途 |
| --- | --- | --- |
| [action-lab-r1](action-lab-r1/README.md) | [PR #5](https://github.com/StarObserverPro/home-of-woods/pull/5) 接入五种动作和木料用途 | R1–R3 动作、树干局部替代及离线审看历史 |
| [scene-r5](scene-r5/README.md) | [PR #4](https://github.com/StarObserverPro/home-of-woods/pull/4) 接入选定 R5 场景模块 | R5a–R5c 溪流、营火、地形与祭坛实验 |
| [tree-variation](tree-variation/README.md) | [PR #6](https://github.com/StarObserverPro/home-of-woods/pull/6) 接入选定树形 | 树形和枝冠方向对照 |
| [understory](understory/README.md) | 同一 PR #6 接入选定林下规则 | 蕨、草、落叶和朽木造型对照 |

这四个目录不参加根生产构建；旧截图、当时 Node 版本、参数和通过/失败记录保留其原提交范围。重新运行只产生新的复现结果，不能覆盖旧记录。恢复维护或用于当前验收时，先更新范围与活跃登记，再接入共享 UI 和适用的光照规则；已有生产代码不从历史页面整包覆盖。

历史大文件已移出当前树时，从 README 的固定提交链接读取。根 [evidence 索引](../evidence/README.md)及[任务范围索引](../docs/scopes/README.md)负责说明证据与后续接续关系。
