# 采集物注册与接入

2026-11-28，主营地两岸的八处枝料源有两处低枝可攀取，六处从原宿主的落枝区拾取。沿用同一来源和树位，地面碎柴仍有独立存量。现行登记和接触规格见 [新增采集物接入规格](GATHERABLE_INTAKE.md)，林地源点、交接及加工见 [林地采集物全流程](scopes/forest-gathering-completion.md)。以下记录营地各批接入的起点与历史验证。

2026-12-09 按主线核对。本页维护主营地两岸的注册、动作、恢复和加工接线；三片外出林地有自己的资源目录与恢复规则，见 [林地产物](FOREST_PRODUCE_ECONOMY.md)。最初的 2026-10-30 v1.0 实施基于 PR #3 的 `4ed0c0f`，当时的 `main@d22ac56`、零秒动作和未持久化状态仅属于 [原始 scope](scopes/gathering-sources.md) 与 [历史证据](../evidence/gathering/README.md)。

## 选中一簇蘑菇

同一宿主周围的菌簇共享存量。点哪一簇，角色就走到那一簇旁边。选择只在当前界面保留，开始采集时把该簇的地表坐标写入动作已有的 `targetAnchor`。读档时只接受该来源登记过的坐标。站位沿菌圈检查道路和障碍，原有宿主、来源编号、恢复规则和每圈份数保持不变。

角色蹲下，一手扶膝，一手扣住菌盖。提起时只把手上的这一簇从地面批次撤下。取消会恢复它，完成后由原有采集事务一次结算整圈。站位、握点、地面实例和手中模型分别读取同一地表、簇的姿态与种类。林地样区的菌圈仍逐簇采收，详见[三类林地代表样区](FOREST_EXPEDITIONS.md)。

## 同一套注册与采集流程

| 层 / 文件 | 已实现责任 |
| --- | --- |
| content/items、gatherables、assets | 稳定物品/来源定义、产物、资产引用、动作标签、恢复类型与候选数值 |
| world/gathering-layout | 西岸五个、东岸三个宿主，各登记枝料、菌圈和独立碎柴池；hostRef 登记树木宿主与树位，挂点和操作站位读取统一地表 |
| domain/gathering-registry | 重复 ID、引用、数值、恢复策略、动作、锚点及可达性校验 |
| domain/gathering、inventory、gathering-view | 来源数量/版本/恢复状态、动作、最小库存与候选；向 UI 提供纯数据快照 |
| app/player-actions、runtime | 采集/采伐互斥，合法寻路、同一游戏时间与同步整笔提交 |
| scene/gathering-presentation、interaction-registry | 模型、非阻挡命中代理、稳定来源映射、显隐和注销；不写业务资源 |
| ui/App | 展示名称/原因/产物/数量/动作列表，按钮或 E 发送同一种明确采集意图 |

低枝使用 `branch` / `forage.branch-pile`（保留定义 ID）/ `gather.climb`；落枝改用 `forage.fallen-branch` / `gather.pickup`；蘑菇簇使用 `mushroom` / `forage.mushroom-cluster` / `gather.pluck`。地面碎柴以 `scrap-fuel` 和独立池登记。它们共用上述流程，同一蘑菇圈的多个簇共用一个来源池。主营地正式季度恢复调度尚未启用。

## 状态与一次结算

点选只查看；明确发起后，远处先寻找合法站位和路径，到达后复核目标、来源版本、动作占用、距离及整段地表/碰撞。不能隔建筑或河道采集。移动、取消、切换目标和场景销毁终止未提交动作。暂停和隐藏冻结同一游戏时间。

候选生成不变更资源；app 同步重新校验，再一次写入来源扣减、随身库存增加、完成动作和结算记录。负重容量在开工和结算时复核，旧候选、旧目标、重复提交和表现重读不发物品。`GameState.inventory` 统一登记物产与原木，实际堆叠键还包含材料规格、位置和来源等属性，不能只按 `itemId + qualityId` 合并。林业账本只管额度，没有轻料转结构料的规则。库存字段见 [物品数据演进](ITEM_DATA_EVOLUTION.md)，随身、地面和营地的唯一归属见 [搬运合同](CARRYING.md)。

`GatherActionView` 包含 actionId / actorId / sourceId / motionTag / 世界坐标 targetAnchor / phase / progress。阶段为 approaching、performing、completed、cancelled。人物线消费这些语义并由正式 J01 的角色所有者表现动作，不写资源；业务接口不依赖骨骼名。动作时长由 [gatherables.ts](../src/content/gatherables.ts) 维护：低枝攀取、蘑菇采摘与地面拾取使用各自有限工时，已经不是初版的到达即完成。可见接触与动作范围见 [新增采集物规格](GATHERABLE_INTAKE.md) 和 [当前人物合同](scopes/online-worker-integration.md#current-player-contract)。

## 恢复契约与参数

当前完整世界存档会一起保存来源、宿主、库存和动作；开始采集时冻结产物与耗时，读档恢复进行中动作或已完成标记，不补满资源池、不再次发资源。类别、类型与通用去处通过目录登记，HUD 按类型汇总，具体内容和保护机制见 [世界存档与物品目录](WORLD_SAVE.md)。

- `period-refill`：输入单调周期索引，同周期和旧周期幂等，新周期补至配置容量，跨多周期不叠加。
- `after-depletion`：最后一份采空才记录游戏时间，各点独立；到期恢复容量并清除等待，部分采集不重置计时。
- `regenerationCandidate` 接受受控时间/周期和配置。主营地生产 `REGENERATION_CONFIG` 仍为空，也没有临时补货计时器；采空后保持耗尽，注册、加载、重入和换外观不补货。
- 初始容量、每次产量、交互范围和动作工时由 [gatherables.ts](../src/content/gatherables.ts) 维护。测试注入的恢复周期和等待值不作为正式参数；外出林地的有限恢复由 [林地合同](FOREST_EXPEDITIONS.md) 单独定义。

## 素材、生命周期和后续接线

初版采用的 Kenney Nature Kit 2.1 campfire_logs 与 mushroom_tanGroup 按各自随包 CC0 登记；`tools/build-gathering-assets.mjs` 保留可复现修整。当前可采枝料、碎柴和菌圈都采用程序几何；历史原件、hash 和实际入口由 [ASSET_REGISTER](ASSET_REGISTER.md) 维护，不能将旧枝束 GLB 当成当前所有采集物的可见模型。

同类实例共享几何/材质；耗尽隐藏模型，命中代理保留状态查询。卸载注销表现与命中，缓存 owner 释放资源，来源/库存保留在唯一 GameState。人物表现、完整世界存档、营地加工、修缮、行商交易和有限供奉已分别接线，当前用途见 [营地生活](CAMP_LIFE_INTEGRATION.md) 与 [林地产物](FOREST_PRODUCE_ECONOMY.md)。主营地自动补货和完整季节经济仍有独立前置，不用这些已实现切片宣称完整 M1/M2 完成。

## 仓库、树种物产与加工数据

仓库通过按钮或 B 打开，可按木料/林产分类，展示数量、来源与加工方向；Esc 关闭。domain/warehouse-view 从原木权威余额和 inventory 派生视图，UI 不另存一份仓库余额。面板使用同一运行时暂停/输入模式；打开后冻结游戏时间和移动，关闭后继续。

content/tree-resources 提供主营地虚构松/栎树的玩法与美术配置，菌圈半径和簇数随宿主规则生成，每个地面点消费共享高程。低枝与落枝按宿主配置选择不同表现和操作站位。主营地树脂仍只预留挂点；三片外出林地已提供真实树脂采集，二者不要混为同一完成状态。最初五宿主、十资源池的数量属于 2026-10-30 首批；加入独立碎柴和东岸后按下方登记范围维护。

普通来源保留稳定 sourceId 和 slotId，当前个体身份保存在来源状态。采伐倒伏使其关联物产失效；取消采伐不清空物产；树木换代清空旧代次资源并更新身份，幼树不会获得成熟树库存。正式恢复仍未启用，场景重建不补货。巨木资源绑定永久地标，保护状态不因采集改变。

content/processing 与 domain/processing 登记并查询加工方向；整理枝料仍为 `planned`，数量与耗时未配置。晾制蘑菇已经 `configured`，配比与工时由 `MUSHROOM_DRYING` 维护，实际开工、到期与库存结算交给 `domain/food.ts`，见 [食物基础](FOOD_FOUNDATION.md)。查询服务不另执行一份加工事务。注册仍拒绝重复/悬空物品、无效参数及小型木料直接生成结构木。

早期动作和木料规格的接入来源见 [五动作记录](ACTION_WOOD_INTEGRATION.md)；当前动作参数读源码，存档接受范围以 [世界存档](WORLD_SAVE.md) 为准，不重启旧迁移链。

## 2026-11-06 当前枝杈与碎柴表现

树上可采枝杈使用单根带分叉的程序几何。挂点来自 `forest-shapes` 的实际枝段，经过 `actions/tree` 的缩放、树干修整，再乘宿主树的朝向与比例；显示与命中共用矩阵。云杉/冷杉补有明确的侧枝连接段。采集 sourceId、宿主身份、站位、奖励与库存事务保持原样。
地面碎柴、放下的碎柴批次、木料堆碎柴与拾取手中碎柴使用独立的短劈裂块表现，不再复用枝束外观。该批木料改动当时保留了两批蘑菇 GLB。现在松林和阔叶林的菌簇各有近、中两档，共用树枝和碎柴各一批，整套最多六批。原木料改动见 [本轮记录](scopes/wood-materials-and-grain-preview.md)。

## 东岸登记与命中（2026-11-05）

当前注册为西岸原有 5 个宿主/15 个来源，加东岸 3 个宿主/9 个来源，共 24 个来源；早期冻结的 15 个来源记录仍只代表当时版本。东岸宿主按稳定 ID 和间距选择，与树木加载顺序无关。枝杈、蘑菇和碎柴复用原资源池、库存及动作协调；新来源的操作锚点先经过地表与碰撞检查。

通路未开放时仍保留来源身份和状态，采集资格解释需要先修桥，不在加载时生成或重置来源。细节区块卸载会撤销采集点击注册，重入后按同一 sourceId 恢复。枝杈的点击代理跟随可见挂点，地面操作锚点独立保留。区域和搬运规则见 [地图扩展](WORLD_EXPANSION.md)。
