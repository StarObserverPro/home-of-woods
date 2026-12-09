# 现有 PR 协调与第四层交接

本轮用户要求沿已有成果继续推进，并保留已安排的第四层任务。盘点基于 main@ced2bfd、#64@60f4d18、#69@75aabd1 和 #77@97ac4c7；执行后续工作前须读取实时 head 与检查状态。

## 整合关系

| PR | 已确认关系 | 后续处理 |
| --- | --- | --- |
| [#64](https://github.com/StarObserverPro/home-of-woods/pull/64) | 人物肩手、步态、蒙皮、坐姿和携木核心已通过 f0845bf 吸收进 #77，并适配当前衣装、装备和拆分靴面 | 作为来源保留；运行时代码由 #77 接续，不再整枝合并。线上原件验收集中在 #77 |
| [#69](https://github.com/StarObserverPro/home-of-woods/pull/69) | seatTerrainRock 全函数与 #77 相同，面内/下支撑带承托已通过 2d5bbd2 吸收 | 保留剩余接触材质、投影和独立林地接入；按最新 #77 迁移净增量，再决定调整 base |
| [#72](https://github.com/StarObserverPro/home-of-woods/pull/72) → [#73](https://github.com/StarObserverPro/home-of-woods/pull/73) | #73 的代码祖先是 #72 的 78daaf0，未包含最终 45639d5；后者只修相机验收读取时序 | #77 的 97ac4c7 已用同步 inspect pose / 旧基线帧等待覆盖该功能；不重复 cherry-pick 或强推历史分支 |
| #73 → [#74](https://github.com/StarObserverPro/home-of-woods/pull/74) → [#75](https://github.com/StarObserverPro/home-of-woods/pull/75) → [#76](https://github.com/StarObserverPro/home-of-woods/pull/76) → [#77](https://github.com/StarObserverPro/home-of-woods/pull/77) | 后续每一条边有实际 Git 祖先关系，PR base 顺序正确 | 保持顺序，#77 接续本批新改动；这些 PR 不是可任意平行合到 main 的独立补丁 |

只读 merge-tree 模拟中，#64 再并到 #77 有 8 处重复适配冲突，#69 有 ground-surface.ts、understory.js、rocks-review.mjs 三处冲突。#69 对 main 显示可合并不代表它能无冲突进入当前整合链。避免为整理关系重写旧分支历史或扩大当前实现范围。

## 第二、三层已完成的内容

#77 已接回 #69 面内承托、#64 人物姿态与逐手接触，并回收远冠重复中间几何。后者去重 CPU 几何缓存由 52,386,064 B 降至 49,427,680 B，减少 2,958,384 B；最终 LOD 提交规则不变。这个结果不是 GPU 帧率结论。坐姿背包与椅背干涉、相机暂停取证的异步快照也分别由 5dff17e、97ac4c7 修复。

新上传林工的生产接线与验收见 [线上人物 scope](online-worker-integration.md)。后续不再派发重复的“吸收 #64”任务；资源接入结果和新 head 的验证须以该记录为准。

## #69 剩余子胶囊

1. **接触材质层**：迁移 rock-contact.ts / rock-contact-surface.ts 的接触高度 atlas、颜色与粗糙度混合、每实例属性及释放。保留当前实例压紧、原始索引、组裁剪和灌木 morph；不要用旧整文件覆盖。
2. **局部投影层**：独立核对小石、激流石 caster 和共享地面 shadow bias。保留当前木质前缀和切档重绑，量化实际新增影图提交，验低太阳长影与坡面自阴影。
3. **独立林地接入**：在前两项明确后接到原森林场景，继续共享地形与 Resources owner。

每项保留独立提交和范围，依赖先满足后组合验证。现阶段只协调剩余范围，没有将这些内容写成已实现。

## CI 基线与后续条件

#77 的 97ac4c7 检查中，Prototype、Close Rocks、Fox、Tent、East Bank、Shared Shadow、Clay Forest、Cabin Close Detail 已成功。Character Equipment 在 Node 坐姿脚底余量断言处失败，生产 build/browser 尚未执行；本轮已修正并通过原 64 组矩阵及 12 项坐姿/座椅检查，新的浏览器验收仍需读取新 head 的结果。Rainier 的 valley-horizon 总几何 <100000 门槛失败，同一 run 的桌面、手机和 mass-fallback 浏览器任务成功。旧“Shared Shadow 超时”记录不再代表这次 head。

Navigation、Cabin Interior、Camera、Frame Budget 在盘点时仍运行；不要把曾经通过或正在运行写成当前 head 已全绿。后续执行先刷新 CI，保留仍存在的失败与影响边界，不为通过检查扩大预算阈值。

## 本轮整合后补齐的验证关系

用户指定的正式林工已取得 production 四入口 8 帧和 DEV 动作/装备 21 帧，两个步骤通过，证据及整个 workflow 后续限时取消的边界见 [线上人物记录](online-worker-integration.md)。这些结果不写成未执行的材质诊断也已通过。

换角色后，Clay 四个截图 job 都成功，但配对因 baseline KayKit / candidate J01 不相同而拒绝。Clay 与 Frame Budget 的 close-views 现在显式使用同一已登记模型和动作；旧 baseline 仅通过原本地入口接收临时输入，后续已有正式资产的 baseline 用正式路径。实际请求 hash、人物、步态、世界与相机合同全部保留，不为了配对而覆盖 baseline 产品代码。由于人物实现仍有 #64 增量，报告注明这是相同资产的整合对照，不能把全帧差异全当森林收益。

Navigation 的精确终点检查揭示原路径粗采样漏过窄陡坡，林工真实步速触发了旧停滞保护。共享地表三角交边补检已修，53 项规则回归通过，0.9 坡度及角色速度保持。后续先读取新 head 的原浏览器到达结果，再扩展动物路径或相关通行任务；不要再次重复实现这项已提交修正。

## 保留的第四层任务

已安排任务“森林之家第四层推进”，原定 2026-12-09 00:14:48 America/New_York（05:14:48 UTC）。保留原时刻，不因本轮新人物接入删除、重复创建或顺延任务。

执行时先读本文件、线上人物 scope、#76 的 forest-next-capsules.md 和最新 #77 head/CI。已完成的第二、三层不重复施工。#69 剩余范围作为独立接触/投影子胶囊并行候选；其余原第四层计划继续有效：

- 先量化颜色、镜像和木质阴影各通道贡献，再决定分开提交。
- 沿现有冠层/天光数据调整局部透光与空气层次，保留近景软陶风格与明确分辨率预算。
- 盘点既有动物的路径、停留、脚底和玩家反应，形成可验收的小闭环。
- 沿已有环境声音色与同图 WAV 改进，保留四源 owner、开关和暂停语义；未实际审听不得写主观听感通过。
- 只有当前实测瓶颈需要时，再推进更细 LOD 或遮挡；不承诺全系统改造。

前置尚在运行时，选择不冲突的独立模块开工。允许在现有 PR 继续提交或建立必要 draft PR；完成真实实现、定向验证并汇报，不只发提醒。当前授权不自动合并或部署。
