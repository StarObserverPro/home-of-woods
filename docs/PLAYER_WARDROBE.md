# 玩家衣柜基础：模型、穿戴与候选版型

本批以 2026-12-09 的 J01 接入为基准。主营地与林地默认使用正式 J01 林工，模型 `j01.glb` 与匹配的 `j01-locomotion.glb` 一并随生产构建分发；普通开发读取同一正式资产。候选模型通过显式 `VITE_J01_LOCAL_OVERRIDE=1` 开发开关覆盖，正式加载失败沿用错误与重试反馈。接入和资源证据见 [线上林工](scopes/online-worker-integration.md)，早期本地来源保留在 [角色接入记录](scopes/np120-character-intake.md)。

本文件维护穿戴物品、槽位和候选版型库；角色检视选项与装配范围见 [人物衣装](CHARACTER_EQUIPMENT.md)。原基础合同建立于 2026-11-04 的 `feat/starter-wardrobe-foundation`，已落地主线的后续实现按下文更新；实际美术验证仍按角色、版本与具体范围读取。

## 目标与美术边界

服装是《森林之家》的生活装备，不是战斗职业装。优先森林劳作、休闲、旅行、轻猎装、隐匿感较弱的游侠装；保留短披肩、风衣、小型挎包、工作围裙。排除板甲、巨型肩甲、法师长袍、尖锐魔幻装备和全身硬质盔甲。稀有度属于物品本身，和词条数无关，不靠臃肿外形表现高级；单件同类词条至多一个。巡游外套可同时有一条配色和一条粒子效果。

## 日常衣柜分支（2026-12-11）

「物品 → 穿戴」可换四套共 32 件和单独的田野衬衣。原八件照常开局发放，新衣箱按首次选择提供另外 25 件，整套和混搭共用同一批实例。衣物颜色、织纹、挂件与特效设置随实例保存。三套制版按正式人物和动作重新装配。具体款式、做工、天气与特效条件见[日常衣柜](scopes/field-wardrobe.md)。原始 78 款设计清单仍保留为灵感库，与实际物品不按数量相加。

## 当前穿戴合同

- 默认玩家 J01 使用自己的 50 骨拟合骨架与相同 fitBind 的正式动作。KayKit Adventurers 2.0 Rogue 修整版继续服务既有动作驱动与 NPC；当前玩家 fixture 使用同一正式 J01。衣装按目标角色的实际骨权重、挂点与接触规则处理，KayKit 的 23 骨和单网格结构不作为所有角色的通用限制。各角色继续消费既有时钟、库存与资源所有者。
- 8 个独立槽位：`player:top` 上衣、`player:legs` 裤装、`player:feet` 鞋靴、`player:head` 帽子、`player:back` 背负、`player:hands` 手套、`player:waist` 腰带、`player:neck` 领巾。可留空；发型和胡须属于下一阶段外观自定义，不作为发放装备的掉落槽。
- `player` 是既有 attachment 注册中的 `fixture` host；所有新手物品是 `inventory.instances` 中唯一的 owned item，通过 `location.kind='mounted'` 挂到 `hostId='player'`。不会在 `player.equipment` 再保存副本；这样沿用同一套库存 revision、保存校验、物品品级和词条扩展字段。
- `changeWardrobe` 从背包穿上、卸下、先退下旧件再装备新件，重用现成 `mountIndependentItem / unmountIndependentItem`；无材料成本、无动画耗时、无战斗数值。一次换装只形成最终库存更新，失败不修改原库存。随身/仓库现有入口新增「穿戴」页，可在其中查看 8 槽及可用替换物。
- 在运行时真正创建新世界时由 `createStarterState` 初始化 8 件 `common`、空词条的新手装。它们是开局赠予，`blueprint.starter-outfit` 只是来源标识，**没有对应可制作的合成配方，也没有出售或刷新的入口**。现阶段仅保证新游戏可穿戴；旧存档若不适配可直接重开，无需另设补发与跨版本迁移。
- 新手背包采用已登记的 Quaternius CC0 模型与重新拟合的肩带，领巾采用原创闭合薄布片；两者通过共享工厂挂到各角色自己的锚点。当前 J01 使用自身帽发部件，手套消费原手部蒙皮的配色覆盖。卸装由同一库存状态控制；几何与材质归现有 `Resources`，不再把全部四件统称为占位几何。模型、挂接和验证范围见 [背包与领巾](scopes/character-equipment.md)、[人物衣料](scopes/character-cloth-surfaces.md)。
- 八槽物品记录、角色已有网格和可用检视选项分别处理。新手上衣、裤装、鞋和腰带的卸装不等于自动提供裸身或任意新版型。J01 已有工衫、裤装、靴面及帽发部件，但其检视 UI 只开放两档工衫和戴帽／不戴帽。现有能力不构成完整三维自由换装。

## 设计版型库（待适配，不等于模型资产）

`src/content/wardrobe.ts` 统一登记 78 种目标造型：上衣 20、裤装 20、鞋靴 8、帽子 9、背负 6、手套 5、腰带 5、领巾 5。每条当前状态均为 `design-only`，`meshAssetId=null`；颜色替换不算新增版型，也没有伪造下载数量。

后续真正接入时，一件模型须有：原始素材/作者/具体许可证与随包文件/源链接/修改来源/hash/原格式/目标 GLB/骨架或骨权重适配/遮蔽身体区域/三角数/装备槽位/玩家动画检验，以及近景截图。素材库登记和可运行资产要分成 `design-only → source-confirmed → rigged → inspected → active` 五档，不能越级。

## 候选来源、可取部分与许可

| 来源 | 适合取用/学习的地方 | 接入结论 |
|---|---|---|
| [KayKit Adventurers 2.0](https://kaylousberg.itch.io/kaykit-adventurers) | 已用 Rogue 的比例、骨架、纹理与动作；配件风格统一 | 项目已持有免费包与 CC0 随附许可；既有动作驱动与 NPC 继续使用；早期玩家记录按历史范围保留 |
| [Quaternius Modular Character Outfits Fantasy](https://quaternius.com/packs/modularcharacteroutfitsfantasy.html) | 官方标 CC0，12 套/62 模块；只筛 peasant / ranger / 实用轻装部分 | 原角色与当前 J01 不同骨架；须 Blender 修改拓扑、重蒙皮、遮蔽基础身体，不能直接宣称可穿 |
| [Quaternius Ultimate Modular Characters](https://quaternius.com/packs/ultimatemodularcharacters.html) | 男性角色轻装/生活装参考 | 部件改型需骨架适配；未引入二进制素材 |
| [Quaternius Ultimate Modular Women](https://quaternius.com/packs/ultimatemodularwomen.html) | 女性角色轻装/生活装参考，为将来多样人物预留 | 同上 |
| [Kenney Mini Characters](https://kenney.nl/assets/mini-characters) | CC0，明亮的低多边形比例、头部配饰 | 不是当前 J01 的现成换装件 |
| [NoLimitNexus/game-models](https://github.com/NoLimitNexus/game-models) | KayKit Rig_Medium + 独立贴身 base body / 19 个 modular GLB / region hiding；展示了可行架构 | 仓库未声明自制模型的明确开源许可证，**只参考技术组织和代码设计思路，不复制其原创网格** |

上述版型候选不等于已经导入的服装模型。正式 J01、KayKit、背包与领巾分别按 [ASSET_REGISTER](ASSET_REGISTER.md) 登记来源与授权；J01 的原件及动作另有随构建分发的来源说明，不因与 CC0 配件共同使用而改标 CC0。后续素材继续按 [ASSET_PIPELINE](ASSET_PIPELINE.md) 准入。

## 后续版型模块化的待办范围

扩展服装时，先按目标角色检查已有底身、衣壳和可隐藏区域 `head/torso/upper-arms/lower-arms/upper-legs/lower-legs/feet/hands`，复用已适配部分；需要新网格时再在建模工具中处理。**不要简单整块隐藏上臂造成短袖下手臂缺失**。当前玩家附件按 J01 的实际拟合骨架及 fitBind 适配，保持原权重、比例、索引与动作接触；NPC 附件另按自身骨架处理。新衣可采用独立 SkinnedMesh 或分批导出，由目标角色的同一骨架驱动，装备 slot 仍只组合／隐藏部件。发型扩展还需处理帽子遮挡，染色不另算版型。

后续新款沿用本批服装导出、分层、染色与实例管理，验证 `idle/walk/gather/chop/pray`、近景旋转、玩家与 NPC 同屏、手机视口和载入／卸载，再按需要扩展候选库。已有的 J01 工衫、帽发与装备适配无需重新从 KayKit 底身开始。未来各等级的词条仍依附物品实例而不是模型或衣柜槽位。

## 验收与暂缓

当前开发检查覆盖八槽穿脱、不复制物品、模型显示和构建，入口包括 `tests/wardrobe.test.ts`、`tests/character-wardrobe.test.ts` 与 `tests/character-equipment.test.ts`；旧存档历史兼容与全量证据回放不阻挡此模块。正式 J01 模型与动作是必测资源，检查使用已登记原件，不因缺少私有模型跳过。生产营地／林地的桌面和手机视口加载、实际请求 hash、动作及衣装证据见 [线上林工](scopes/online-worker-integration.md) 与 [本批验证](../VERIFICATION.md#2026-12-09本批集成验证)。

仍未完成的是任意版型替换及全面防穿模、批量 78 个独立资产、发型自由切换、服装制作／交易与装备属性收益，以及实体手机 GPU 验证。现有模型接入和局部画面通过不代表这些后续能力完成。
