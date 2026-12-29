# 森林之家 · Home of Woods

单人林场经营、自由造景与木作制作相结合的轻度 RPG。住在山间帐篷里，修复身旁的残破木屋；巡林采集、有限采伐、原位补生，再把家园慢慢扩建起来。

**这是可操纵角色的森林生活游戏。** 场景是主界面，采用 low-poly、圆润 Q 版和柔和的玩具材质。没有耕地、普通作物和每日浇水收菜循环。

## 当前代码与可玩范围

2026-12-09 以 `main@ae527b7` 核对：近景森林整合、正式 J01 林工、共享阴影与东岸检查修复已进入主线。以下列出当前入口；各项实际检查、设备范围和未完成的长流程统一见 [VERIFICATION](VERIFICATION.md)，完整 M0–M2 目标见 [MILESTONES](docs/MILESTONES.md)。

| 当前功能 | 使用入口与合同 |
| --- | --- |
| 主营地、修桥后可达的东岸，以及雾杉高林、斑荫横岭、白桦溪甸三片可往返林地 | 点右上角[小地图](docs/scopes/valley-atlas.md)或下方地图图标，点地标查看名称和路线。另见[地图扩展](docs/WORLD_EXPANSION.md)、[林地与搬运加工](docs/FOREST_EXPEDITIONS.md) |
| 正式 J01 林工、匹配站走跑动作、衣装与装备；模型和动作随生产构建分发 | [当前人物合同](docs/scopes/online-worker-integration.md#current-player-contract)、[玩家衣柜](docs/PLAYER_WARDROBE.md)、[人物装备](docs/CHARACTER_EQUIPMENT.md) |
| 采集、有限采伐、库存、木料搬运、营地制作和第一阶段木屋修缮 | 仓库、工作台及场景内操作；[营地交互](docs/CAMP_INTERACTIONS.md)、[物料搬运](docs/CARRYING.md)、[配料与开料](docs/WOOD_MILLING.md)、[世界存档](docs/WORLD_SAVE.md) |
| 烹饪、晾晒和林产加工、用餐与坐读、行商与本地规则驱动的邻居来访 | [营地生活](docs/CAMP_LIFE_INTEGRATION.md)、[林产与餐食](docs/FOREST_PRODUCE_ECONOMY.md)、[行商](docs/MERCHANT.md)、[邻居](docs/NPC_VISITORS.md) |
| 默认近身平视与主动全景；实际视野预热、树冠分档、共享阴影、近身地表/溪流/散石、动物和可选环境声 | [运行时与渲染](docs/RENDERING.md)、[光照规则](docs/SHADOW_RULES.md)、[野生动物](docs/WILDLIFE_GUIDE.md) |

现有代表功能与尚待完成的完整修屋、季节经营、种植及高阶词条分别维护在 [阶段表](docs/MILESTONES.md#当前阶段状态) 和 [营地生活推进](docs/CAMP_LIFE_PROGRESS.md)。历史批次的 PR 关系、旧角色与旧截图保留在对应记录中。

## 运行与检查

使用 **Node.js 24**，准确版本读取 [`.nvmrc`](.nvmrc)；npm、锁文件、CI、独立沙盒和 Windows 的配置方式见 [开发环境](docs/DEVELOPMENT.md)。依赖按已提交锁文件安装：

```sh
npm ci
npm run dev
```

开发入口固定为 [http://127.0.0.1:5286/](http://127.0.0.1:5286/)（strictPort）。生产预览先运行 `npm run build`，再运行 `npm run preview`，使用终端打印的预览地址。

日常核心检查：

```sh
npm run verify:assets
npm run build
npm run test:prototype
```

当前按私人单人原型开发，检查围绕本次核心行为、资源加载和构建。完整命令及适用范围见 [日常 CI 与本机专题](VERIFICATION.md#日常-ci-与本机专题)；历史证据回放、旧存档迁移与公开发行验收按具体任务需要安排。开发规则见 [AGENTS](AGENTS.md)。

### 操作与保存

在营地，点沙漏查看日期和时间，点地图上的地标查看地点和路线。打开物品窗口后，鼠标停在图标上或用 Tab 聚焦可看提示，点材料图标可核对存量和用量。点「?」展开用法，再点一次或按 Esc 收起，当前物品和页码不变。具体操作见 [HUD 与操作路径](docs/HUD_INTERACTION.md)。

WASD/方向键或点地面移动，拖动旋转、滚轮/按钮缩放，R/按钮复位；手机尺寸提供摇杆与镜头按钮。近景允许有限抬头和低头，普通转镜不打断行走；主动拉远后固定观察点，走动时先收回镜头，再继续原路线。点击目标只选择，走近后执行明确动作；经营树按资格挥斧，巨木受保护。Esc 暂停，操作面板可减少动态效果。相机接续与遮挡规则见 [运行时说明](docs/RENDERING.md#固定观察点与受控回收)。

世界状态自动保存到本地 IndexedDB，按浏览器地址隔离。刷新后读取序号最新的有效进度并先暂停，继续后推进游戏时间。暂停菜单可手动保存、重新读取、导出与恢复有效副本。主档和备份都无法通过校验时会开新世界，首次保存成功后替换不可用的记录。浏览器读取失败时仍禁止覆盖。详见[世界存档](docs/WORLD_SAVE.md)。

开发服务器加 `?inspect=1` 可打开诊断、手动天气、卸载重入和录像，加 `?uiGrid=1` 可检查对齐。生产包只保留主游戏入口，林地从「路线 → 风景 → 林地小径」进入。构建会核对入口、游戏资产与开发工具隔离情况，见 [本次范围](docs/scopes/player-ui.md)。

### Windows 固定本地入口

PowerShell 中可用 `npm.cmd` 执行上述 npm 命令。仓库提供 `打开森林之家.cmd`、`tools/run-local.vbs` 与 `tools/serve-local.ps1`，用于打开或守候本机 5286 入口；克隆仓库不会自动注册任务计划。若本机已经登记 `HomeOfWoods-Local-5286`，其注册、重启和停用属于该机器的设置。脚本与日志位置见 [开发环境](docs/DEVELOPMENT.md)，原注册经过留在 [历史记录](docs/history/readme-through-2026-12-09.md#windows-固定本地入口)。

## 专题检视入口

| 入口 | 用途 |
| --- | --- |
| `npm run dev:forest` | [独立林地检视](sandbox/forest-expedition/README.md)，主游戏可经「路线 → 风景 → 林地小径」正常往返 |
| `npm run dev:cabin` | [木屋室内展台](sandbox/cabin-interior/README.md)；主体木屋可进出，展台的家具布置不等于已经接入主体取得与保存 |
| `/sandbox/timber-ui/` | [共享木质 UI 样板](sandbox/timber-ui/README.md) |
| `/sandbox/j01-wardrobe/` | [J01 独立试衣间](sandbox/j01-wardrobe/README.md)，候选样衣按自身接入范围检查 |
| `sandbox/woodworking/` | [独立木作组件](sandbox/woodworking/README.md)，安装与构建使用其自己的锁文件 |

活跃入口与历史沙盒登记在 [UI 合同](tools/ui-contract.json)。主游戏、独立展台和历史样板的验证分别记录。

## 文档入口

[完整文档导航](docs/README.md) 按当前合同、产品规划和历史记录组织专题；以下是开工时的主要入口。

| 文档 | 维护内容 |
| --- | --- |
| [开发环境](docs/DEVELOPMENT.md) | Node、npm、安装、CI 与本机运行 |
| [游戏需求](docs/GAME_DESIGN.md) · [M0–M2](docs/MILESTONES.md) | 产品目标、全项目阶段和剩余边界 |
| [运行时](docs/RENDERING.md) · [参数入口](PARAMETERS.md) | 数据、地表、渲染和资源所有者，以及当前参数来源 |
| [视觉与 UI](docs/ART_HUD.md) · [DESIGN](DESIGN.md) | 美术规格、共享木质界面与模块接入 |
| [资产流程](docs/ASSET_PIPELINE.md) · [资产登记](docs/ASSET_REGISTER.md) | 来源许可、修整、运行入口和资源归属 |
| [营地生活推进](docs/CAMP_LIFE_PROGRESS.md) | 住/食完整规划与代表实现、验证及剩余前置的对应 |
| [文档治理](docs/DOCUMENTATION_GOVERNANCE.md) · [开发约定](AGENTS.md) | 文档归属、状态、任务范围与验证要求 |
| [工程与实机验证](VERIFICATION.md) | 按版本记录已经发生的检查、环境和结果 |

## 历史记录

原 README 的逐批实现说明保留在 [截至 2026-12-09 的归档](docs/history/readme-through-2026-12-09.md)。[任务范围记录](docs/scopes/) 保留各次授权、前置与交付截面；[旧版证据索引](evidence/README.md) 可追溯已移出的历史媒体。当前功能与工具版本从上方入口及对应源码读取。
