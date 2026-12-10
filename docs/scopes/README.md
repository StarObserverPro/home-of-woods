# 施工范围与接续索引

本目录保存各批次的目标、边界、验证和交接。它是可追溯的施工记录；当前产品规则由上级专题文档维护，执行入口见 [README](../../README.md)，本轮验证见 [VERIFICATION](../../VERIFICATION.md)。下列状态核对至 2026-12-09 的 `main@ae527b7`。

## 当前维护入口

| 主题 | 当前规则与状态 | 对应施工记录 |
| --- | --- | --- |
| 开发与验证 | [开发约定](../../AGENTS.md)、[文档治理](../DOCUMENTATION_GOVERNANCE.md)、[工程验证](../../VERIFICATION.md) | [文档与断言预清理](docs-assertion-precleanup.md)、[东岸检查整理](east-bank-verification.md) |
| 人物 | [正式 J01 合同](online-worker-integration.md#current-player-contract) | [人物接入](online-worker-integration.md)；旧本地 J01、KayKit 与私有缓存记录保留原批次身份 |
| 近景、森林与岩石 | [渲染](../RENDERING.md)、[阴影](../SHADOW_RULES.md)、[本批 PR 协调](forest-pr-coordination.md) | [软陶 P0](clay-forest-near-detail.md)、[下一批胶囊](forest-next-capsules.md)、[第二三层](forest-layer-2-3.md)、[散石接地](rock-ground-contact.md) |
| 营地生活与林产 | [营地生活进度](../CAMP_LIFE_PROGRESS.md)、[林地说明](../FOREST_EXPEDITIONS.md) | [餐食与林产](forest-produce-presentation-audit.md)、[采集交接](forest-gathering-completion.md) |
| UI 与独立入口 | [DESIGN](../../DESIGN.md)、[入口及归档清单](../../sandbox/README.md) | [共享 Timber UI](timber-ui-system.md)、[木屋展台](cabin-interior-audit.md)、[木作台](woodworking-game-stage.md) |

## 已完成的接续关系

- 山谷 R4 由 [PR #3](https://github.com/StarObserverPro/home-of-woods/pull/3) 合入，R5 及早期人物、采集、库存、存档合批由 [PR #4](https://github.com/StarObserverPro/home-of-woods/pull/4) 接续，动作由 [PR #5](https://github.com/StarObserverPro/home-of-woods/pull/5) 接入，树形与林下样区由 [PR #6](https://github.com/StarObserverPro/home-of-woods/pull/6) 接入。对应历史 scope 中的“未回接”是初始沙盒阶段。
- 木屋展台 #32、木色与遮蔽 #33 等通过 [PR #34](https://github.com/StarObserverPro/home-of-woods/pull/34) 整合。共享 Timber UI 的 [PR #36](https://github.com/StarObserverPro/home-of-woods/pull/36) 已合入。
- 木作 [PR #35](https://github.com/StarObserverPro/home-of-woods/pull/35) 已关闭，由已合并的 [PR #38](https://github.com/StarObserverPro/home-of-woods/pull/38) 接替；无需继续等待旧分支审查。木作组件与练习宿主仍按独立入口维护，正式营地的材料供应与完整进出接线须按当前模块说明判定。
- 林地 #39 和共享阴影 #41 已合入，主营地已有林地往返；原林地照明施工记录中的“只改独立模块”限定的是当批变更范围。
- 相机 #63/#72、衣装 #62/#65、帐篷 #68 及森林 #73–#82、岩石 #69 已合入。#64 的人物工作由 #77 吸收后关闭，关系与剩余验收见[协调记录](forest-pr-coordination.md)。正式人物验收 #84 和东岸检查 #85 是其后的主线修整。

合并说明只确认源码进入主线，不扩大原证据的验证范围。旧 scope 里的测试计数、Node 22 记录、截图身份、GPU/设备边界和失败结果继续绑定原日期与提交；后续成功结果在对应的新记录中追加。开工前按当前源码、专题文档和实际 PR 状态判断后续工作，不从一段旧“待审/未合并”文字恢复已经完成的任务。
