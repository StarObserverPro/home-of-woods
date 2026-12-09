# 本批 PR 依赖与集成范围

本批原 13 个开放 PR 已处理：#72–#77、#82、#80、#81、#79、#78、#69 共 12 个依次正常合并，主线为 `b26c74c62438e7ba5f54441b93b605ca88ff3124`；#64 全部产品范围由 #77 吸收后关闭，没有重复整枝合并。后续按用户要求清理遗漏的旧玩家断言、当前文档与活跃沙盒，统一正式 J01；见 [当前人物合同](online-worker-integration.md#current-player-contract)。

## 2026-12-09 本批集成范围

本批按用户授权梳理并合入已有实现。基础链以 #77 `3839b77` 为核对点，先行 #83 `b0f56b7` 的文档与五份断言清理继续保留；第四层已形成 #78–#82，原定任务的工作已经落实，不再重复派发。下表记录实现关系与采用的源码，具体 merge 状态以各 PR 的 GitHub 记录为准。

| PR 与核对提交 | 本批接续的实现 | 依赖与处理 |
| --- | --- | --- |
| [#72](https://github.com/StarObserverPro/home-of-woods/pull/72) → [#73](https://github.com/StarObserverPro/home-of-woods/pull/73) → [#74](https://github.com/StarObserverPro/home-of-woods/pull/74) → [#75](https://github.com/StarObserverPro/home-of-woods/pull/75) → [#76](https://github.com/StarObserverPro/home-of-woods/pull/76) → [#77](https://github.com/StarObserverPro/home-of-woods/pull/77) `3839b77` | 近身平视、按实际视野预热与分配、森林 P0/P1、树冠分档、木质阴影范围、林下实例压紧、倒木与泡沫，以及正式 J01、人物接触和窄坡导航修复 | 按链顺序进入主线。#73 起的后续边均有真实祖先关系；#72 最后的相机读帧修正由 #77 的同步相机状态读取接续。 |
| [#82](https://github.com/StarObserverPro/home-of-woods/pull/82) `6a8ba05` | 仅减少 179 块外围景观石的几何，保留 38 块近岸石的原细节；景观总三角数降至 96,122 | 在 #77 之后进入主线，修复原 Rainier 100,000 三角预算失败。 |
| [#80](https://github.com/StarObserverPro/home-of-woods/pull/80) `80a034a` | DEV 按实际 renderer 提交区分颜色、镜像、树木木质阴影及其他通道，记录总量残差；CPU 提交时间独立标识 | 继承 #77，接在外围预算收敛后，供同一组合观察真实成本。 |
| [#81](https://github.com/StarObserverPro/home-of-woods/pull/81) `32663e6` | 在既有阴影与冠层衰减后加入近处冠叶背光透射；谷地空气按高度积分，零混合近区跳过 LUT 采样 | 继承 #77，与通道统计组合时保留 `create-scene.ts` 两侧接线；复用现有材质和空气 owner。 |
| [#79](https://github.com/StarObserverPro/home-of-woods/pull/79) `db605f3` | 狐狸与雄鹿按共享地表和碰撞核验整段路径，受惊、观察、退让及回归带迟滞；山羊地标路线保留 | 继承 #77 的窄坡导航修复；[行为与证据](../WILDLIFE_GUIDE.md)。 |
| [#78](https://github.com/StarObserverPro/home-of-woods/pull/78) `76b712c` | 环境声降低高频尖峰、打散共振节拍并连续拼接；四声源、音量、暂停与释放语义保留 | 独立继承 #77；[声音范围与证据](forest-p1-audio.md)。 |
| [#69](https://github.com/StarObserverPro/home-of-woods/pull/69) `aa3bee2` | 剩余接触高度 atlas、材质混合、接收端偏移、小石／激流石投影和独立林地三型石已迁移；保留 #77 的植物裁剪、灌木 morph、倒木承托和实例压紧 | 已迁移到 #77，并在主链完成后以 main 为 base 完成最后组合与合并；每实例 bounds／tile／tint 随原始 ID 重排与恢复，已吸收的 `seatTerrainRock` 不重复改写。 |
| [#64](https://github.com/StarObserverPro/home-of-woods/pull/64) | 肩手、步态、蒙皮、坐姿、携木与逐手接触已由 #77 吸收并适配正式 J01、装备与靴面 | 已随 #77 进入 main，本 PR 已关闭并保留来源记录；产品范围全部接续，不再整枝重复合并。 |

采用的串行顺序为 #72–#77 → #82 → #80 → #81 → #79 → #78 → #69；前三个第四层专题涉及共享渲染接线，末尾岩石增量需要保住新树冠与林下规则。音频、动物、渲染与岩石审查可并行，远端合入按该顺序串行处理。#83 的历史 fixture 修正单独保留，不能用旧预清理截面覆盖正式人物或新的森林实现。

## 当前验证与剩余边界

#77 的人物、导航、相机、Clay、East Bank 和相关近景检查已成功。#82 的 Rainier 与岩石双端成功；#69 新组合树的岩石双端各 14 帧／14 holds 成功，接触开关、mask、正式人物与真实投影已经审看。#78 双端完整音频生命周期、#79 动物定向检查与 Fox 画面均已取得。具体提交、运行链接与 #80/#81 的抽样／完整范围统一见 [本批集成验证](../../VERIFICATION.md#2026-12-09本批集成验证)。

全批本地组合通过 111/111 定向检查、生产构建和 21 GLB／227 PNG 校验。剩余局部记录是木屋真实行走、手机搬运、#80 长预算流程、#81 末端音频重入和 #69 刷新恢复的超时／限时；各自已完成的步骤及影响范围留在验证页。手机浏览器模拟与软件 WebGL 已有证据，实体手机 GPU 性能尚未验收。

## 2026-12-08／09 原交接记录

以下保留第四层开工前的盘点，基于 `main@ced2bfd`、`#64@60f4d18`、`#69@75aabd1` 和 `#77@97ac4c7`。其中“剩余”“仍运行”“未实现”及当时的授权只描述该历史截面；本批实现与合入授权以上方更新为准。

### 原整合关系

| PR | 已确认关系 | 后续处理 |
| --- | --- | --- |
| [#64](https://github.com/StarObserverPro/home-of-woods/pull/64) | 人物肩手、步态、蒙皮、坐姿和携木核心已通过 f0845bf 吸收进 #77，并适配当前衣装、装备和拆分靴面 | 作为来源保留；运行时代码由 #77 接续，不再整枝合并。线上原件验收集中在 #77 |
| [#69](https://github.com/StarObserverPro/home-of-woods/pull/69) | seatTerrainRock 全函数与 #77 相同，面内/下支撑带承托已通过 2d5bbd2 吸收 | 保留剩余接触材质、投影和独立林地接入；按最新 #77 迁移净增量，再决定调整 base |
| [#72](https://github.com/StarObserverPro/home-of-woods/pull/72) → [#73](https://github.com/StarObserverPro/home-of-woods/pull/73) | #73 的代码祖先是 #72 的 78daaf0，未包含最终 45639d5；后者只修相机验收读取时序 | #77 的 97ac4c7 已用同步 inspect pose / 旧基线帧等待覆盖该功能；不重复 cherry-pick 或强推历史分支 |
| #73 → [#74](https://github.com/StarObserverPro/home-of-woods/pull/74) → [#75](https://github.com/StarObserverPro/home-of-woods/pull/75) → [#76](https://github.com/StarObserverPro/home-of-woods/pull/76) → [#77](https://github.com/StarObserverPro/home-of-woods/pull/77) | 后续每一条边有实际 Git 祖先关系，PR base 顺序正确 | 保持顺序，#77 接续本批新改动；这些 PR 不是可任意平行合到 main 的独立补丁 |

只读 merge-tree 模拟中，#64 再并到 #77 有 8 处重复适配冲突，#69 有 ground-surface.ts、understory.js、rocks-review.mjs 三处冲突。#69 对 main 显示可合并不代表它能无冲突进入当前整合链。避免为整理关系重写旧分支历史或扩大当前实现范围。

### 当时第二、三层已完成的内容

#77 已接回 #69 面内承托、#64 人物姿态与逐手接触，并回收远冠重复中间几何。后者去重 CPU 几何缓存由 52,386,064 B 降至 49,427,680 B，减少 2,958,384 B；最终 LOD 提交规则不变。这个结果不是 GPU 帧率结论。坐姿背包与椅背干涉、相机暂停取证的异步快照也分别由 5dff17e、97ac4c7 修复。

新上传林工的生产接线与验收见 [线上人物 scope](online-worker-integration.md)。后续不再派发重复的“吸收 #64”任务；资源接入结果和新 head 的验证须以该记录为准。

### 当时的 #69 剩余子胶囊

1. **接触材质层**：迁移 rock-contact.ts / rock-contact-surface.ts 的接触高度 atlas、颜色与粗糙度混合、每实例属性及释放。保留当前实例压紧、原始索引、组裁剪和灌木 morph；不要用旧整文件覆盖。
2. **局部投影层**：独立核对小石、激流石 caster 和共享地面 shadow bias。保留当前木质前缀和切档重绑，量化实际新增影图提交，验低太阳长影与坡面自阴影。
3. **独立林地接入**：在前两项明确后接到原森林场景，继续共享地形与 Resources owner。

每项保留独立提交和范围，依赖先满足后组合验证。现阶段只协调剩余范围，没有将这些内容写成已实现。

### 当时的 CI 基线与后续条件

#77 的 97ac4c7 检查中，Prototype、Close Rocks、Fox、Tent、East Bank、Shared Shadow、Clay Forest、Cabin Close Detail 已成功。Character Equipment 在 Node 坐姿脚底余量断言处失败，生产 build/browser 尚未执行；本轮已修正并通过原 64 组矩阵及 12 项坐姿/座椅检查，新的浏览器验收仍需读取新 head 的结果。Rainier 的 valley-horizon 总几何 <100000 门槛失败，同一 run 的桌面、手机和 mass-fallback 浏览器任务成功。旧“Shared Shadow 超时”记录不再代表这次 head。

Navigation、Cabin Interior、Camera、Frame Budget 在盘点时仍运行；不要把曾经通过或正在运行写成当前 head 已全绿。后续执行先刷新 CI，保留仍存在的失败与影响边界，不为通过检查扩大预算阈值。

### 当时整合后补齐的验证关系

用户指定的正式林工已取得 production 四入口 8 帧和 DEV 动作/装备 21 帧，两个步骤通过，证据及整个 workflow 后续限时取消的边界见 [线上人物记录](online-worker-integration.md)。这些结果不写成未执行的材质诊断也已通过。

换角色后，Clay 四个截图 job 都成功，但配对因 baseline KayKit / candidate J01 不相同而拒绝。Clay 与 Frame Budget 的 close-views 现在显式使用同一已登记模型和动作；旧 baseline 仅通过原本地入口接收临时输入，后续已有正式资产的 baseline 用正式路径。实际请求 hash、人物、步态、世界与相机合同全部保留，不为了配对而覆盖 baseline 产品代码。由于人物实现仍有 #64 增量，报告注明这是相同资产的整合对照，不能把全帧差异全当森林收益。

Navigation 的精确终点检查揭示原路径粗采样漏过窄陡坡，林工真实步速触发了旧停滞保护。共享地表三角交边补检已修，53 项规则回归通过，0.9 坡度及角色速度保持。后续先读取新 head 的原浏览器到达结果，再扩展动物路径或相关通行任务；不要再次重复实现这项已提交修正。

### 原第四层任务安排

已安排任务“森林之家第四层推进”，原定 2026-12-09 00:14:48 America/New_York（05:14:48 UTC）。保留原时刻，不因本轮新人物接入删除、重复创建或顺延任务。

执行时先读本文件、线上人物 scope、#76 的 forest-next-capsules.md 和最新 #77 head/CI。已完成的第二、三层不重复施工。#69 剩余范围作为独立接触/投影子胶囊并行候选；其余原第四层计划继续有效：

- 先量化颜色、镜像和木质阴影各通道贡献，再决定分开提交。
- 沿现有冠层/天光数据调整局部透光与空气层次，保留近景软陶风格与明确分辨率预算。
- 盘点既有动物的路径、停留、脚底和玩家反应，形成可验收的小闭环。
- 沿已有环境声音色与同图 WAV 改进，保留四源 owner、开关和暂停语义；未实际审听不得写主观听感通过。
- 只有当前实测瓶颈需要时，再推进更细 LOD 或遮挡；不承诺全系统改造。

前置尚在运行时，选择不冲突的独立模块开工。允许在现有 PR 继续提交或建立必要 draft PR；完成真实实现、定向验证并汇报，不只发提醒。当前授权不自动合并或部署。
