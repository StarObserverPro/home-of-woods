# 文档导航

本页按用途索引文档，不另复制实现状态或验证数字。主游戏入口与当前可玩范围见根 [README](../README.md)，阶段缺口见 [MILESTONES](MILESTONES.md)，已执行的检查见 [VERIFICATION](../VERIFICATION.md)。文档里的日期、提交和入口共同限定结论范围。

## 开发与共有规则

| 需要了解的内容 | 入口 |
| --- | --- |
| 安装、Node/npm、CI、Windows 和独立包 | [DEVELOPMENT](DEVELOPMENT.md) |
| 任务范围、并行施工和交付 | [AGENTS](../AGENTS.md)、[文档治理](DOCUMENTATION_GOVERNANCE.md) |
| 游戏定位、世界与长期需求 | [GAME_DESIGN](GAME_DESIGN.md)、[M0–M2 阶段](MILESTONES.md) |
| 数据、地表、场景和资源所有者 | [RENDERING](RENDERING.md)、[当前参数来源](../PARAMETERS.md) |
| 美术风格、共享界面、操作路径 | [ART_HUD](ART_HUD.md)、[DESIGN](../DESIGN.md)、[HUD_INTERACTION](HUD_INTERACTION.md) |
| 资源来源、许可与实际准入 | [ASSET_PIPELINE](ASSET_PIPELINE.md)、[ASSET_REGISTER](ASSET_REGISTER.md) |

## 当前玩法与数据合同

| 模块 | 规则与实现说明 |
| --- | --- |
| 世界与存档 | [WORLD_SAVE](WORLD_SAVE.md)、[自然天气](scopes/seasonal-weather.md)、[地图与东岸](WORLD_EXPANSION.md)、[有限林业](forestry-r4.md) |
| 采集、林地与运输 | [营地采集](GATHERING_GUIDE.md)、[新增采集物准入](GATHERABLE_INTAKE.md)、[三片林地](FOREST_EXPEDITIONS.md)、[林产与加工经济](FOREST_PRODUCE_ECONOMY.md)、[搬运](CARRYING.md) |
| 库存、物品与宿主 | [物品字段演进](ITEM_DATA_EVOLUTION.md)、[道具去向与宿主](ITEM_DESTINATIONS.md)、[行类道具与动态前置](ITEM_BEHAVIORS.md) |
| 营地与家居 | [营地交互](CAMP_INTERACTIONS.md)、[营地生活合同](CAMP_LIFE_INTEGRATION.md)、[营地外观升级](CAMP_EXTERIORS.md)、[工坊](WORKSHOP.md)、[参数家具](PARAMETRIC_CRAFTING.md) |
| 木料与木作 | [局部木料物理](WOODCRAFT.md)、[木作手工目标](WOODWORKING_HANDWORK.md)、[木作工具](WOODWORKING_TOOLS.md)、[独立木作组件](../sandbox/woodworking/README.md) |
| 餐食与生活日 | [食物基础](FOOD_FOUNDATION.md)、[晚间节律](EVENING_RHYTHM.md)、[住/食推进映射](CAMP_LIFE_PROGRESS.md) |
| 行商与邻居 | [MERCHANT](MERCHANT.md)、[NPC_VISITORS](NPC_VISITORS.md)；可选开发服务见 [OPENAI_API](OPENAI_API.md) |
| 玩家与穿戴 | [正式 J01 合同](scopes/online-worker-integration.md#current-player-contract)、[玩家衣柜](PLAYER_WARDROBE.md)、[人物装备](CHARACTER_EQUIPMENT.md) |
| 野生动物与词条 | [WILDLIFE_GUIDE](WILDLIFE_GUIDE.md)、[词条表现基础](AFFIX_VFX_FOUNDATION.md)、[稀有特效 R2](RARITY_VFX_R2.md)、[稀有特效 R3](RARITY_VFX_R3.md) |

## 画面、空间与专项入口

| 专题 | 说明与入口 |
| --- | --- |
| Rainier 地域与光学 | [生态参考](RAINIER_ECOLOGY.md)、[渲染实现](RAINIER_RENDERING.md)、[共享光照与阴影](SHADOW_RULES.md) |
| 森林、树干与谷地 | [森林回接](FOREST_INTEGRATION.md)、[Blender 模型记录](FOREST_BLENDER_NOTES.md)、[树表面审查](TREE_SURFACE_AUDIT.md)、[山谷景观](VALLEY_HORIZON_INTEGRATION.md)、[俯瞰林冠、雪山与歇脚转场](scopes/aerial-forest-and-trail-rest.md)、[鸟瞰移轴](scopes/aerial-tilt.md) |
| 木屋与林地检视 | [木屋工作经验](CABIN_WORKFLOW_LESSONS.md)、[室内展台](../sandbox/cabin-interior/README.md)、[独立林地](../sandbox/forest-expedition/README.md) |
| UI 与人物检视 | [UI 参考](UI_DESIGN_REFERENCES.md)、[Timber UI 样板](../sandbox/timber-ui/README.md)、[J01 试衣间](../sandbox/j01-wardrobe/README.md) |
| 远景树图集 | [导出工具说明](../tools/impostors/README.md) |

具体检视命令以 [VERIFICATION](../VERIFICATION.md#日常-ci-与本机专题) 和各入口 README 为准。`tools/ui-contract.json` 的 [活跃入口登记](../tools/ui-contract.json) 区分当前模块与历史沙盒；目录名含 `sandbox` 不代表功能尚未接入主游戏。

## 完整规划与历史记录

[住类三阶段](HOUSING_AFFIXES_THREE_STAGE_PLAN.md) 和 [食与生活四阶段](FOOD_LIFE_PHASES.md) 保留 2026-11-05 的完整目标与评审；已接受方向、普通本体、代表词条和完整阶段的推进由 [CAMP_LIFE_PROGRESS](CAMP_LIFE_PROGRESS.md) 对照。其它文档中明确列出的后续目标，按所属模块的真实前置推进。

| 历史材料 | 用途 |
| --- | --- |
| [任务范围](scopes/) | 追溯某次授权、依赖、工作范围和当时交付；最新任务状态仍以对应 PR 为准 |
| [原 README 逐批记录](history/readme-through-2026-12-09.md) | 保留截至 2026-12-09 的入口演变、批次说明与原版本信息 |
| [历史证据索引](../evidence/README.md) | 按固定提交查找旧截图、录像与冻结材料 |
| [营地生活沙盒](history/camp-life-sandbox-2026-11-05/README.md)、[早期 UI 检视](history/ui-art-r1-2026-11-05/VERIFICATION.md) | 保留独立入口的当时验证，范围与主体证据分开 |
| [R4 范围](SCOPE-R4.md)、[R4 HUD](hud-r4.md)、[五动作回接](ACTION_WOOD_INTEGRATION.md)、[2026-11-05 交付](RELEASE_2026-11-05.md) | 原阶段与早期接口的来源记录 |
| [早期工坊验证](WORKSHOP_VERIFICATION.md)、[木料验证](WOODCRAFT_VERIFICATION.md)、[稀有度验证](ITEM_RARITY_VERIFICATION.md) | 对应日期、提交、环境和入口的测量与检查 |

历史记录中的 Node 版本、角色名、测试数量、在途 PR 和“当前／尚未实现”保留其当时含义。重新维护一个模块时，先从上方当前合同与源码定位，再选取相关历史记录比较。
