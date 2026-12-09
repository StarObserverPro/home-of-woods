# 文档与断言主线预清理

本页保留先行 PR #83 在 `main@ced2bfd` 上的范围与结果；其中角色和在途状态均指预清理当时。本批后续功能与验证以 [PR 协调记录](forest-pr-coordination.md) 和 [本批集成验证](../../VERIFICATION.md#2026-12-09本批集成验证) 为准。

日期：2026-12-09。起点为 `main@ced2bfdcf33318de1a50aa80e46c49371c3163e4`，先独立开 PR 合入 main，供后续功能 PR 同步使用。本次分支不以 #77 为父提交；#72–#77 的相机、渲染及角色实现继续在各自 PR 交付。

## 后续补清理（2026-12-09）

先行清理没有覆盖换角色后仍在使用旧玩家的浏览器测量、材质、坐姿与持物 fixture；#77 合入正式 J01 后，这部分残余仍会产生错误验收。本次按用户要求将当前玩家入口和检查统一为正式资源，并按真实可见皮肤修复接触问题。对应现行规则见 [当前人物合同](online-worker-integration.md#current-player-contract)，新结果单列在 [工程验证](../../VERIFICATION.md)，不改写 #83 原有 25 项成绩。

## 原批目标与范围

清理当前入口文档中混用的历史状态、计划与实际实现，并修复五份现有测试中过时的前提。范围只有 Markdown 和测试；产品源码、正式资产、参数、依赖及 workflow 不变。当前阶段与参数入口由 [MILESTONES](../MILESTONES.md)、[PARAMETERS](../../PARAMETERS.md) 维护，断言分类见 [文档治理](../DOCUMENTATION_GOVERNANCE.md#assertion-maintenance)。

该截面的 main 默认生产角色为 KayKit，J01 由本地开发入口载入；八槽新手穿戴已有接线，候选旅行装备按计划管理。正式线上 J01、近身平视镜头及树冠 LOD 当时尚未进入 main，因此没有计入本次预清理范围。

## 五份测试的替代覆盖

| 测试 | 修正的前提与保留的约束 |
| --- | --- |
| `camp-exit.test.ts` | 路径直线简化后单段可长于旧 100 步 fixture 的覆盖范围；按实际长度分步，检查整段可走、逐步合法移动与原有终点精度。 |
| `environment.test.ts` | 水花数量来自有效发射器；检查实际实例数、发射器数与正式容量一致，保留几何、反射资源和唯一释放约束。 |
| `forest-intake.test.ts` | 草根按实际根顶点贴坡；沿用 main 既有接地容差与埋入深度，并核对共享地表覆盖，保留几何和提交预算。 |
| `scene-integration.test.ts` | 当前回归使用固定树位名册、修正表、确定性构建及完整存读保真；封闭地表按真实三角与原高程容差检查，不再依赖已归档的 R5 附件或旧碎面计数。 |
| `world-save.test.ts` | 先按真实导航完成接近，再进入动作计时；保留原时长、进度、暂停、奖励与重复读取不增发约束。 |

上述五份原测试在 main 与 #77 预清理前完全相同；相关接口、草根贴坡和存档行为均已在当前 main 实现，修正不依赖未合并的产品代码。没有跳过测试、提高预算或放宽接触容差。

## 验收与交付

在当前 main 产品代码上，五个文件的 25 项定向检查全部通过，0 失败、0 跳过；本地 Node 24.22.3，耗时 6.36 秒。命令与验证范围见 [VERIFICATION](../../VERIFICATION.md)。现有 Prototype Check 按 `.nvmrc` 的 Node 22.23.5 执行资产、构建和核心回归，实际 CI 与合并状态以所属 PR 为准。这五份定向测试不在 `test:prototype` 列表内，本地记录单独保留，不将 CI 核心子集写成全套测试通过。

文档核对相对链接、锚点及 main 中的文件存在性；检查 diff 不引入产品代码。没有改变画面或交互，本次不复跑浏览器视觉专题。回退可通过撤回本次独立 PR 的文档及测试差异完成。

## 后续 PR 接续

预清理时 [#72](https://github.com/StarObserverPro/home-of-woods/pull/72) 至 [#77](https://github.com/StarObserverPro/home-of-woods/pull/77) 为在途整合链；第四层专题 [#78](https://github.com/StarObserverPro/home-of-woods/pull/78)、[#79](https://github.com/StarObserverPro/home-of-woods/pull/79)、[#80](https://github.com/StarObserverPro/home-of-woods/pull/80)、[#81](https://github.com/StarObserverPro/home-of-woods/pull/81)、[#82](https://github.com/StarObserverPro/home-of-woods/pull/82) 以 #77 为起点。接续规则是先同步包含本次清理的 main，再按各自实现及验收范围合入。

`forest-crown-lod.test.ts` 及其配置 owner 当时不在 main，本次没有新增空测试或未合并模块依赖。对应功能接入时，阈值检查应读取正式配置并覆盖两侧边界与迟滞，同时保留独立的几何容量、资源生命周期和实际提交量约束。任何专题的真实预算失败、操作超时或取消仍在所属版本处理，本次文档/fixture 通过不替代它们的检查。
