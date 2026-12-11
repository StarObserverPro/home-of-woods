# 工程验证与历史记录

## 2026-12-11　路缘与林下覆盖

基于 `144181c` 从施工分支提取[路缘与林下覆盖](docs/scopes/road-verge.md)，仅接入地表及其检查。Node 24.24.0 下，66 项地表、通行和探索林地定向测试通过，79 项核心玩法检查通过，两组有重叠。`npm run build`、`npm run verify:assets` 和 `npm run verify:ui` 通过。构建仍有大分块提示。

世界种子 104729、晴天 14 时，桌面固定两处机位（1100×760），模拟竖屏固定一处（390×844）。分别关闭和启用草斑偏色，三组路缘覆盖图逐像素一致，地表固有色的差异只出现在含草的像素。绘制调用和三角形数量一致。

用 Chromium 软件 WebGL 运行三片正式探索林地，检查路缘和最终画面，未见 WebGL 错误。卸载后地表材质和纹理计数归零。没有测量真机帧率。

## 2026-12-09：Node 24 迁移与文档核查

起点为 `main@ae527b7`，工作范围见 [迁移记录](docs/scopes/node24-and-documentation.md)，现行安装方法见 [开发环境](docs/DEVELOPMENT.md)。本次使用官方 Node **24.24.0** 的 Linux x64 发行包及其随附 npm **11.21.3**；解压前核对官方 `SHASUMS256.txt`。检查与下方早期批次各自独立记录。

| 本轮检查 | 实际结果 |
| --- | --- |
| 根项目、独立木作、Scene R5、Action Lab 的干净锁定安装 | 四处 `npm ci` 均通过；后两者只验证安装，没有重做归档沙盒的画面验收 |
| 根项目生产构建与类型检查 | `npm run build` 通过，四个入口、490 个模块；原有大 chunk 提示保留 |
| 当前资产与 UI 合同 | 21 个登记 GLB、地表及 227 张 UI PNG 通过；6 个活跃入口的共享 UI 合同通过 |
| 当前 Prototype 核心行为 | `npm run test:prototype` **79/79 通过，0 失败、0 跳过**；用不带实验标志的 Node 24 执行 |
| 独立木作 | **30/30 测试通过**；独立类型检查、宿主适配检查与打包通过 |
| 开发与生产 HTTP 入口 | Node 24 启动 Vite 开发服务器及生产 preview；四个页面均可读取，开发 TypeScript 转换与生产脚本资源响应通过 |
| 工具链声明与锁文件 | 六份包声明一致，21 份工作流中的 27 个 Node setup 均读取对应 `.nvmrc`；四份锁文件除根 `engines` 外完全相同，依赖版本、下载地址和完整性值未变 |
| 安装版本保护 | 在原宿主 Node 24.22.3 上执行根项目安装 dry-run，按预期以 `EBADENGINE` 拒绝；独立 `--prefix` 包的配置边界见开发环境说明 |
| 工作流与脚本静态检查 | actionlint 1.7.12、浏览器检查调度脚本语法和 `git diff --check` 通过 |
| 文档 | 核查当前合同、历史归属、相对文件链接和标题锚点；修复失效入口，保留旧版本、设备范围和失败记录 |

Windows 常驻启动脚本新增 `.nvmrc` 版本核对和诊断日志，已静态复核启动／退出路径；本轮没有 Windows/PowerShell 实机执行结果。HTTP 检查验证服务与构建资源可读，没有据此宣称浏览器 WebGL、真实手机性能或新一轮视觉验收通过。GitHub Actions 结果按所属 PR 的精确提交和 run 另记。

### 同一提交的 CI 追查与浏览器执行修订

`303e9d8` 的 18 个工作流最终为 13 成功、2 失败、3 取消，全部使用 Ubuntu runner；Node 24 安装、Prototype、木作、正式人物、东岸、溪水、岩石、地表、帐篷、共享阴影和 Rainier 等检查通过。其余五项的实际停止点如下，不将部分画面或内部通过状态记作整个 job 成功。

| 工作流 | 首轮实际结果与修订范围 |
| --- | --- |
| [Clay Forest 48465819142](https://github.com/StarObserverPro/home-of-woods/actions/runs/48465819142) | 只有候选手机分支失败：20 帧已留存，最后音频卸载重入按钮等待 60 秒超时，旧音频 owner 尚未销毁。后续修订只缩小已完成截图之后的纯音频／生命周期运行视口，保留真实点击、旧 owner 关闭、节点与声源归零及新 owner 恢复检查。 |
| [Cabin Interior 48465819118](https://github.com/StarObserverPro/home-of-woods/actions/runs/48465819118) | Portal 通过；audit 完成 19 帧，横屏拖镜头后未在 30 秒内取得连续六帧低于 `1e-7` 的相机变化。修订采用 240 个真实帧采样及独立 120 秒看门狗，保留原稳定阈值与连续帧数，并记录实际收敛过程；桌面、竖屏、横屏拆分运行，分别保留原 20 分钟 job 预算和完整操作。 |
| [Navigation 48465819109](https://github.com/StarObserverPro/home-of-woods/actions/runs/48465819109) | 脚本已记录通过和 8 帧，随后在收尾触及 25 分钟 job 上限。两次镜头准备的逐按钮等待合计约 11 分钟；改为一次任务中逐个触发可见、可用的原按钮，真实鼠标／触屏路由输入及最终状态断言保留。 |
| [Camera Controls 48465819108](https://github.com/StarObserverPro/home-of-woods/actions/runs/48465819108) | 其余五组通过；桌面 housing 在正常全景回落期间触及 25 分钟上限。输入仍从原尺寸发起，仅在回落等待时复用同纵横比紧凑视口，恢复原尺寸后截图；相机、输入及 `groundReady` 前禁止移动的检查保留。 |
| [Frame Budget 48465819139](https://github.com/StarObserverPro/home-of-woods/actions/runs/48465819139) | 四个近景对照通过；主审计完成桌面三帧、手机两帧后触及共享 35 分钟上限。桌面／手机拆为两个独立 job，各保留原 35 分钟预算、完整分辨率、样本与断言，分别上传报告。 |

这些修订只调整验证脚本和工作流的执行组织，不改游戏源码或运行时预算。紧凑视口中的过渡可能使用不同 optics／LOD，不能作为全尺寸过渡性能证据；全尺寸截图与帧预算审计仍保持原规格。修订后的完整浏览器结论以 [PR #86 checks](https://github.com/StarObserverPro/home-of-woods/pull/86/checks) 对应新提交的运行记录为准，以上失败记录保留。

定向检查使用仓库实际 `OrbitControls`（阻尼 `.1`）驱动修改后的相机观察器：相同初始残差在模拟 60 fps 与 2 fps 下均于 162 帧收敛，分别为 2.7 秒、81 秒，末次最大分量差均为 `5.7066e-8`。持续运动在 240 帧失败，无 RAF 在 120 秒失败，NaN 立即失败，五种情形均清理观察任务。这是观察器逻辑验证，不是浏览器实机结果。

下方按原日期与提交保留先前的检查。“当前”“本次”和当时的环境、PR 状态均属于相应历史截面。

## 2026-12-09：正式人物与遗漏断言接续

用户要求当前玩家全部统一为新人物。本次接续 `main@b26c74c`，修正旧清理遗漏的正式人物入口、测量、玩家 fixture 与现行说明；具体来源规则见 [当前人物合同](docs/scopes/online-worker-integration.md#current-player-contract)。原批 12 个正常合并与 #64 吸收关闭的关系见 [PR 协调](docs/scopes/forest-pr-coordination.md)。

发现依据：[最终溪水检查 48329377739](https://github.com/StarObserverPro/home-of-woods/actions/runs/48329377739) 两视口均在留帧前拒绝了 `actual J01 林工 / expected KayKit R3`；当时页面错误和失败请求为空，不能将该 run 记为画面通过。原地表检查虽通过，却使用旧 `player.glb` 的身高；其旧尺度参照不再作为正式 J01 的几何证据。

本次范围包括正式模型与匹配动作来源、实际可见蒙皮及衣装测量、独立材质与共享阴影、坐姿与持物、营地和林地玩家 fixture、木屋展台及试衣间。地表比较读取实际 PR 基线，当前基线为已含正式 J01 的 `b26c74c`，不再固定到没有正式人物的 `dcc1135`。历史角色证据保留原身份；NPC 与动作驱动的专用检查按各自用途维护。

最终整合树在 Node 24.22.3 上执行 40 份相关测试文件：**195/195 通过，0 失败、0 跳过，92.12 秒**。范围合并了当前 Character 合同、Prototype 核心玩法、正式脚底接触及木屋入口测试，重复文件只运行一次；不是全仓历史回放。生产构建、试衣间 TypeScript、21 GLB／227 PNG 正式资产核验均通过；木屋另外用真实 J01 检查四个朝向的坐、卧、起身，共 12 组，原接触容差、骨段位置和缩放不变。

实际人物接触结果：64 组座椅配置的最大座面残差为 `0.0040053447`，最小鞋底余量为 `0.0299999838`，均为游戏单位。测量只消费实际绘制的可见索引顶点；正常坐姿帧最多采 3130 个顶点，最终残差在请求诊断时另测。坐下和起身走真实流程，几何断言覆盖坐稳及恢复站立端点，不宣称逐帧过渡均已验收。原五类书本／食物、正常与减少动态设置及原相位检查通过，送食位置按实际头部与道具轮廓调整。

伐木检查还修正了旧入口前提：过去省略生产必传的 `blockers`，误将倒树通道受阻的站位当作可启动姿态。现在调用真实 `startPlayerChop`；本轮 14 个获准站位执行全部八个原相位，34 个拒绝站位逐一验证完整状态不变。这两个数量是本轮观测，不固化为以后规格。取得完成后的可见 J01 双手最大间隙为 `0.0021905048`，保留原 `< 0.02` 要求；运行时只为获准场景保留沿实际肩腕方向的小幅补偿，原腿臂长度、脚髋支撑、树木与斧刃规则保持。

本机没有可启动的 Chromium。浏览器证据由本 PR 同一提交的 Character（含正式试衣间）、Creek、Ground、Cabin 和 Shared Shadow 等既有工作流生成，最终 head、run、图像审查和限制记录在 PR 说明中；上述 Node 几何和构建结果不替代新浏览器画面。试衣间候选样衣仍需显式配置；本次没有运行 Blender 或重做历史 24 套候选样衣。

首轮线上 [Prototype 48345929252](https://github.com/StarObserverPro/home-of-woods/actions/runs/48345929252) 在同树合并提交 `308216d` 完成 79/79 核心检查、正式资产核验与构建。[木屋 portal](https://github.com/StarObserverPro/home-of-woods/actions/runs/48345929335/job/148452882945) 则分配到 `ubuntu26/20261207.23`，在 Playwright 系统依赖安装阶段无法找到多项字体包，尚未进入游戏。为固定此安装前提，本次实际触发、使用 `playwright install --with-deps` 的八个浏览器工作流改用 `ubuntu-24.04`；保留原测试命令、全部用例和证据上传。该环境失败不计作人物或画面失败，也不改写为验收通过。

首轮 [Shared Shadow 48345929454](https://github.com/StarObserverPro/home-of-woods/actions/runs/48345929454) 在刷新后的林地恢复步骤超时，报告无页面错误。脚本原先把重新加载的预热／倒计时也放进 45 秒的携带物恢复等待；现在先分别等待正常入场和林地运行时就绪，并对加载、shader 和保存错误立即失败，再保留原 45 秒携带物检查、完整往返与阴影断言。失败报告补充实际入场阶段及林地快照。此修正与镜像固定均只涉及验证入口，人物、玩法和测试源码未再改变。

接续头 `901a38e` 的 [Character 48347911854](https://github.com/StarObserverPro/home-of-woods/actions/runs/48347911854) 全部通过，包括六个浏览器套件；[Cabin 48347911954](https://github.com/StarObserverPro/home-of-woods/actions/runs/48347911954) 的生产 audit 和 [Cabin Detail 48347912056](https://github.com/StarObserverPro/home-of-woods/actions/runs/48347912056) 双对照通过。该头 [Shared Shadow 48347912015](https://github.com/StarObserverPro/home-of-woods/actions/runs/48347912015) 已产出完整 `passed-automated` 报告：14 帧条目（含两次不落盘的重复对照）、6 组像素对照、19 项检查，错误和警告为空，资源释放归零；随后 workflow 结论为 `cancelled`，取消时间与 12 分钟总预算吻合，不能记为整个 job 成功。最终配置将总预算设为 15 分钟，仅给安装及收尾留余量，内部等待和断言不变。

同一头的木屋 portal 已越过安装阶段，但真实 RAF 走路在 90 秒墙钟内仅推进约 1.8 秒模拟，人物仍在正常路线上。该功能检查因此改用已有 DEV 诊断入口，对真实 UI 生成的路线最多推进 24 个一秒步长；禁止注入位置、路线或速度，继续检查实际到达、进出门、相机、正式 J01 和保存。报告明确该项是开发入口的固定步长功能证据；木屋 audit 保持生产 preview，正式生产人物及资产另由 Character production 检查。最终运行结果按 PR 说明中的精确 head／run 记录，不混称为生产帧率验收。

## 2026-12-09：本批集成验证

本批以 #77 `3839b77` 接续 #72–#76，保留 #83 的断言维护，再组合 #78–#82 与已迁移到 #77 的 #69。各 PR 的检查仍归属于表中具体提交或运行；合并关系与实现范围见 [PR 协调](docs/scopes/forest-pr-coordination.md)。

| 范围 | 实际证据与结果 |
| --- | --- |
| #77 基础链、正式 J01、相机与通行 | `3839b77` 的 [Navigation](https://github.com/StarObserverPro/home-of-woods/actions/runs/48231538986)、[Characters](https://github.com/StarObserverPro/home-of-woods/actions/runs/48231538425)、[Camera](https://github.com/StarObserverPro/home-of-woods/actions/runs/48231538207)、[Clay](https://github.com/StarObserverPro/home-of-woods/actions/runs/48231538432)、[East Bank](https://github.com/StarObserverPro/home-of-woods/actions/runs/48231538227)、[Rocks](https://github.com/StarObserverPro/home-of-woods/actions/runs/48231538312)、[Ground](https://github.com/StarObserverPro/home-of-woods/actions/runs/48231538296)、[Fox](https://github.com/StarObserverPro/home-of-woods/actions/runs/48231538288) 和 [Cabin Close](https://github.com/StarObserverPro/home-of-woods/actions/runs/48231538284) 均成功。生产四入口的实际 J01 请求、hash、动作与衣装证据另见 [线上林工记录](docs/scopes/online-worker-integration.md)。 |
| #73–#76 的共享接口复核 | 本地 25/25 定向检查通过，0 跳过，覆盖入场预热、树木影图范围、林下提交、树冠 LOD 与泡沫形状／流动；核对了实际视野、切档重绑、原始实例索引和共享时钟。 |
| #82 外围岩石预算 | `6a8ba05` 的 [Rainier](https://github.com/StarObserverPro/home-of-woods/actions/runs/48236746515) 四个 job 和 [Close Terrain Rocks](https://github.com/StarObserverPro/home-of-woods/actions/runs/48236746510) 桌面／手机均成功。179 块外围石每块减少 80 三角，景观几何由 110,442 降为 96,122，38 块近岸石保留原细节；Rainier 两视口各 23 帧，页面错误、失败请求和流程失败均为 0。 |
| #80 实际渲染通道计数 | `80a034a` 的 [Frame Budget](https://github.com/StarObserverPro/home-of-woods/actions/runs/48236121559) 四个 close-view job 成功。主 frame-budget job 在 35 分钟上限取消前，留下桌面营地／overlook／lookout 与手机营地／overlook 五个全尺寸帧，颜色、镜像、树木木质阴影等通道加总与实际总提交的残差均为 0。它验证计数闭合，不是 GPU 帧时结论。该分支的 [Shared Shadow](https://github.com/StarObserverPro/home-of-woods/actions/runs/48236121505) 成功，补充相同产品阴影路径的检查。 |
| #81 冠叶透光与谷地空气 | `32663e6` 的 [Clay](https://github.com/StarObserverPro/home-of-woods/actions/runs/48236387251) 桌面对照 20/20 通过。手机已取得 20 帧，逐帧复核世界、人物、天况、相机一致，draw／triangle 差量均为 0，页面错误、警告和失败请求为空；默认近景、林缘和手机远景已审看。手机 job 的末端音频卸载重入点击超时，未记为整个 job 成功。 |
| #79 动物通行与反应 | `db605f3` 的 [Fox](https://github.com/StarObserverPro/home-of-woods/actions/runs/48235525095) 成功，31 帧与真实时钟眨眼报告的错误、警告和失败请求均为空。本地动物、狐狸与导航 29/29 通过，包含按真实移动步进的地形／碰撞路径；抽样姿势图按其自身范围记录。详见 [野生动物](docs/WILDLIFE_GUIDE.md)。 |
| #78 连续环境声音色 | `76b712c` 的 [Clay](https://github.com/StarObserverPro/home-of-woods/actions/runs/48235354114) 桌面／手机均成功，本地音色与空间声场 16/16 通过。两视口实际验证解锁、音量、视线声像、暂停、开关及卸载重入；手机旧 context 关闭后声源／节点／缓存归零。四段同图 WAV 无削波或 100 ms 静音窗，未把数值分析写成主观审听。详见 [环境声](docs/scopes/forest-p1-audio.md)。 |
| #69 岩石净增量 | 最终 `aa3bee2` 与 [岩石检查 48329378320](https://github.com/StarObserverPro/home-of-woods/actions/runs/48329378320) 的 CI 合并提交 `32ca39e` 同树 `751daeff71abff39abc7745948576ff4047a05ed`。第二次运行的两视口均成功。本地岩石／地表／阴影／实例 48/48、正式 J01 核心 18/18、build 与 21 GLB／227 PNG 检查通过。桌面／手机均成功，各 14 帧／14 holds，正式 J01 入场，页面与 shader 错误、警告和失败请求均为 0；接触开关和 mask 同世界同相机，关键近景与溪岸图已审看。五张 atlas 共 696,576 B，主岩石 377 个实例中 375 个按原精度规则启用、2 个安全拒绝；最大接触误差 0.0181346，低于原 0.02 上限。 |
| 全批本地组合 | 预合 #77、先行 #83/#72、#69、#82、#80、#81、#79、#78 的组合树 `e99c30533b8158353c7ebed20e78cd487ff64f22`，`src` 树 `d2b6506567dd93347bb13b8c6a53e35d63c64333`：111/111 定向检查通过，0 失败、0 跳过，耗时 17.74 秒；生产构建 490 模块与 21 GLB／227 PNG 校验通过。组合测试修正 atlas 自有 disposer 的计数方式，继续逐项要求资源恰好释放一次，产品实现不变。 |

本次主合并候选另外在 Node 24.22.3 通过 79/79 核心行为检查、生产构建和 21 GLB／227 PNG 资产核验；`src`、`tests`、`public` 子树与上述 111 项预合候选一致。两组检查按各自范围记录，不累加为独立用例总数。

实际剩余边界：#77 [Cabin Portal](https://github.com/StarObserverPro/home-of-woods/actions/runs/48231538410) 在原 90 秒真实行走步骤超时，audit 已通过；#78/#79 的 East Bank 手机搬运长流程各在 15 分钟上限超时，规则、构建及桌面对应操作已通过（[#78](https://github.com/StarObserverPro/home-of-woods/actions/runs/48235354148)、[#79](https://github.com/StarObserverPro/home-of-woods/actions/runs/48235525179)）。#69 同树的 [Shared Shadow](https://github.com/StarObserverPro/home-of-woods/actions/runs/48327075379) 在刷新后启动倒数尚未完成时触发 45 秒恢复等待超时，固定阴影夹具尚未运行；其报告没有页面错误，也未发生 atlas 断言失败。#80、#81 的局部限时结果如上；#78 的独立音频生命周期已经完整通过，#81 的该次超时状态仍保留。上述手机结果来自浏览器触屏视口／软件 WebGL；实体手机 GPU 性能与连续实机体验尚未验收。

最终 #69 已正常合入 `main@b26c74c`；该主线的 [Prototype Check 48334293529](https://github.com/StarObserverPro/home-of-woods/actions/runs/48334293529) 成功。本次文档同步检查相对链接、当前合同、历史日期和补丁格式；没有据此另增运行时测试。各组合或分支结果不合并成一次全套浏览器通过声明。

## 2026-12-09：先行 #83 文档与断言预清理记录

基线为 `main@ced2bfd`。本次只更新文档与五份既有测试，校正过时 fixture、旧路径采样假设、历史树名册快照、旧草根落地方式及水花固定数量；保留真实通行、地表一致性、当前树身份、存档往返与资源预算检查。范围与后续 PR 接续见 [本轮 scope](docs/scopes/docs-assertion-precleanup.md)，维护判准见 [断言维护](docs/DOCUMENTATION_GOVERNANCE.md#assertion-maintenance)。

实际执行：

```sh
node --experimental-strip-types --test --test-reporter=spec --test-concurrency=4 tests/camp-exit.test.ts tests/environment.test.ts tests/forest-intake.test.ts tests/scene-integration.test.ts tests/world-save.test.ts
```

本地 Node 24.22.3：**25/25 通过，0 跳过，耗时 6.36 秒**。这是五份受影响测试的结果，不是全套源码、浏览器画面或发布验收。CI 继续按 `.nvmrc` 的 Node 22.23.5 执行，实际结果另按所属 PR 记录；本地版本的通过不冒充该环境结果。

预清理时 [#72–#77](https://github.com/StarObserverPro/home-of-woods/pull/77) 仍在各自分支，其正式 J01、默认平视和森林分档未包含在上述 25 项测试中。该限制只界定 #83 的历史结果；本批功能的检查另见本页上方集成验证。

## 2026-12-08：森林后续批次原记录

2026-12-08 森林后续批次：倒木承托、泡沫团簇与景观树冠档位的独立实现已进入 draft PR #76。组合后 57 项定向检查与生产构建通过。`forest-next-review.mjs` 复用真实主游戏与同状态配对，覆盖三组实际倒木、原林窗/全景、最大合法远景及实际转镜、双向缩放和跨档回降；河水继续使用 `creek-browser.mjs` 的相邻时间片。被测提交、实际看图范围与 CI 原图状态统一见[本批胶囊](docs/scopes/forest-next-capsules.md)，本节不把原 P1 的通过记录当成本次验收。

## 日常 CI 与本机专题

[Prototype Check](.github/workflows/verify.yml) 是 PR 与 main 的自动入口。PR 用基线和实际检出提交的差异选择专题，删除和改名的旧路径也参与。纯文档检查补丁格式，常规代码跑登记资产、核心玩法、类型与生产构建。命中的专题把额外源码测试并入同一组，每个文件执行一次。main 推送保留核心检查。最终 `prototype` 要求所有已选任务成功，任一失败、取消或意外跳过都会保留在结论中。

| 执行位置 | 覆盖范围 |
| --- | --- |
| GitHub 托管 Ubuntu | 生成变更清单、选择执行主机、汇总结果。相机、木屋/帐篷细节、林地配对、帧预算、地表、Rainier、木作等 8 个专用流程按改动调用，继续使用各自的基线、构建和比较工具。 |
| 托管 Windows 与 Ubuntu | 默认用 Windows Server 2025 执行源码检查和生产构建，Ubuntu 24.04 并行执行命中的浏览器场景。木屋室内、人物、溪水、东岸、狐狸、光照、导航、散石、共享阴影、帐篷、Timber 集成、木色共 12 个常规专题按需下载同一次构建。 |
| 本机直接运行 | 开 PR 前在可信的开发检出执行 `node tools/ci/local.mjs`。共用同一套分诊、源码和浏览器脚本。每个专题的浏览器场景依次运行，手机视口为本机模拟。 |

本机预检从当前分支与 `origin/main` 的共同祖先开始，合并已提交、已暂存、未暂存和未被忽略的新文件。先更新远端跟踪分支，首次使用时按下文安装依赖。纯文档变更检查补丁格式。常规代码运行一次源码检查和构建，再运行命中的浏览器场景。8 个专用流程由 GitHub 执行，本机列出名称。工作目录有未提交修改时，预检结果描述当时的工作目录。

```sh
git fetch origin main
node tools/ci/local.mjs
```

指定基线并追加专题可运行 `node tools/ci/local.mjs origin/main tent/material`。仅查看已提交差异的计划可用 `node tools/ci/plan.mjs <base>`。单独复跑帐篷材质时，先运行 `node tools/ci/source.mjs tent` 和 `npm run build`，再运行 `node tools/ci/browser.mjs tent material`。

GitHub 直接使用托管执行器。本机预检由开发者或本地 Codex 发起。**Prototype Check → Run workflow** 的 `auto` 使用上表的默认分工，`hosted-windows` 与 `hosted-linux` 可指定常规检查的操作系统。主分支采用 PR 合入，检查名为 `prototype`。

[专题与路径](tools/ci/reviews.json) 是自动分诊清单，[浏览器场景](tools/ci/portable-reviews.mjs) 记录实际运行参数。PR 描述可用独立一行 `CI-Review: tent/material, wood-tone` 追加验收；开 PR 和推送新提交时读取，也可在手动入口的 `reviews` 指定。自动命中的范围取并集。东岸继续区分纯表现的实际过桥冒烟与业务、混合或未知改动的 travel、haul、mobile 三组。完整源码、历史回放及发行验收仍按任务选用。

源检查和分诊结果写入 Actions 摘要。生产包只在有下游消费时保留 3 天，同次运行重试沿用原包。视觉专题默认保留原图与测量 7 天；导航和东岸的常规功能检查只留日志，显式追加专题时留图。失败的浏览器诊断保留 3 天；需要支持录制的场景保留连续录像时，在手动入口勾选 `recordings`。8 个专用流程仍按其对照消费者保留原有证据。

`npm run verify:evidence` 是可选的历史审计：脚本在固定旧提交 `5911ac2fdf3ca25615a8292180207ef3ead9f758` 的隔离工作树中核对原回执，需要该段 Git 历史，不校验当前 main 的运行效果。`npm run freeze:runtime` 仍写旧 `HOW-CHARACTERS-1` 冻结格式与历史目录，不用于本轮预清理或新功能的默认交付。当前代码与历史材料的归属遵循 [文档治理](docs/DOCUMENTATION_GOVERNANCE.md)。

本机与全部 CI Node setup 的运行环境以 [`.nvmrc`](.nvmrc) 为准，使用该 Node 发行版自带的 npm；多检出路径和独立包说明见 [开发环境](docs/DEVELOPMENT.md)。项目依赖用 `npm ci`，Chromium 用本仓库锁定的 Playwright 安装。Windows PowerShell 将下列命令的 `npm` 写成 `npm.cmd`。

```sh
npm ci
npm exec -- playwright install chromium
npm run verify:browser -- wood-tone lighting
npm run verify:browser -- timber-desktop timber-mobile
npm ci --prefix sandbox/woodworking
npm run verify:browser -- timber-modules
npm run verify:browser -- timber-baseline
```

按改动选一个或多个专题。一次命令合并重复的源码测试并共用生产构建。Timber 的桌面、手机、独立模块可分别执行。历史基线对照单独选择，使用已固定的历史提交以及与该提交一致的锁文件。首次运行 Timber 的独立模块时安装上面的木作依赖。Linux 可用 `npm exec -- playwright install --with-deps chromium` 安装系统依赖。

截图、日志与 JSON 报告写到命令打印的系统临时目录。可设置 `HOW_REVIEW_EVIDENCE_DIR` 指定输出根目录，每个选中的专题使用自己的子目录。默认使用 Playwright 配套 Chromium。需要重现某个已知浏览器环境时，可用 `CHROMIUM_EXECUTABLE` 指定可执行文件并记录版本。桌面和模拟手机的功能结果按报告记录，实体设备性能单独测。

本机复现新入口的例子：

```sh
npm ci
node tools/ci/source.mjs tent
npm run build
node node_modules/playwright/cli.js install chromium
node tools/ci/browser.mjs tent material
```

各专题原有的 **Run workflow** 仍可用于精确复现旧流程。Timber 的 desktop、mobile、modules、baseline 等手动范围保留在 [Timber UI](.github/workflows/timber-ui.yml)。

## 历史验证截面

以下按原日期、分支和提交保留已经发生的检查。“当前”“本轮”、当时的命令行为、测试数量、未完成项及合并／部署状态均属于对应历史截面；不构成今天全量复测的成绩或新的执行门槛。当前命令入口以上节为准，已归档的原始媒体与日志从 [证据索引](evidence/README.md) 追溯，不要求恢复到当前文件树。

### 本机迁移验证（2026-11-24）

基于 `b1173ee` 的独立工作树，使用 Windows、Node 22.23.5、npm 10.9.9、Playwright 1.65.0 和 Chromium 158.0.8127.18。锁定安装、公共资产、生产构建、37 项 Prototype 测试、45 项专题源码测试和 15 项独立木作测试通过。另用临时 Git 仓库核对了纯文档、混合改动和基线缺失的路由，以及 UI 契约对 Git 忽略目录的处理。工作流通过 actionlint。

木色和光照分别通过 10 帧和 37 帧。Timber 手机通过 8 帧和 15 条流程，独立模块通过 23 帧和 25 条流程，历史对照取得 3 张图。Timber 桌面首轮通过 12 组画面及故事阅读操作，最终目标卡清理触发指针超时。改用同一关闭控件的键盘操作后，独立复跑验证了真实故事阅读、翻页、焦点返回和目标卡收起。GitHub 执行结果见所属 PR 的 Actions 记录。

### 2026-11-28 常规采集物的实物链与接入规格

本机生产构建、Timber UI 契约和资产校验通过。资产校验覆盖 17 个登记 GLB、地形和 227 张 PNG。106 项定向源码测试覆盖三片林地布局、实物接触、库存、营地搬运、行商及口粮相关事务。本机使用 Node 22.14.0 和 Chromium 158.0.8127.18。

主游戏从林地小径分段实采，完成四个补给工位、地面拾回和长材入架。返营后重载保留实际货物，实采的树脂和种源经仓库和行商卖出，读档保留 14 铜的逐项收据。主营地新档验证低枝、落枝、碎柴、取消后重捡和原木搬运。390×844 的触屏模拟验证果筛加工和果干拾回。两套角色骨架的接触测量、超过复核目标的样本及完整的证据范围见本批记录。[实物链范围与验证](docs/scopes/forest-gathering-completion.md) · [新增采集物规格](docs/GATHERABLE_INTAKE.md)

### 2026-11-28 六月莓与白桦的实物加工

从主游戏新档实采六月莓与白桦树液，换林地、加工、放下并重新拾起两种成品。正常返营和重载保住两份果干与一瓶糖浆，林地补给架保留回收的空罐。用 J01 及 KayKit 的实际骨架核对枝梗、挂罐、晾筛和低石台的握点。固定近景检查宿主木表、四脚承托、锅和瓶之间的液流，触屏模拟复核糖浆的实际拾回及两枚新增菜肴图标。[操作路径与证据边界](docs/scopes/forest-berry-sap-work.md)

### 2026-11-28 林产采集与加工表现审计

三片林地的 41 个实际锚点通过站立和寻路复核，29 个非菌点以正式接口逐点沿寻路结果推进并结算。Three.js 的当前几何与 J01 骨架探针复测挂果、树脂、枝根接合、定额倒木支撑、摘果和拾柴。隔离 D3D11 使用预存材料，从三片林地的补给架实做四种非菌加工。资产检查通过，15 个非菌物品 ID 的图标按两个实际尺寸核对。[林产采集、加工与成品表现审计](docs/scopes/forest-produce-presentation-audit.md)

### 2026-11-28 第 15 天补给与林产回收

114 项定向数据检查、生产构建和 Timber UI 契约通过。默认种子用真实昼夜、库存与烹饪规则吃满前 14 天，按登记寻路与负重估算横岭行程，并完成第 15 天购粮。首访欠 185 铜币的真实档副本用枝杈做两只暖木墩，同单结清旧账并购粮，读档保留 135 铜币新欠款。另以真实林地点位验证采菌、补给架加工、回营入仓、混单和世界存档。测试覆盖同组额度、预算、车格和旧货单重按。此栏为数据层验证。[第 15 天补给](docs/scopes/p3-second-visit.md) · [林产来源与报价](docs/FOREST_PRODUCE_ECONOMY.md)

### 2026-11-28 一轮补给与烤鲜菌

113 项食物、交易、林地库存、火塘及持用定向检查、生产构建、资产与 UI 契约通过。桌面 Chrome/D3D11 从实际施工档验证用尽燕麦、西岸采菌、停钟烤制、食用及存读。横岭菌圈实采、存读、恢复和回营烤食通过，林地计时用现有固定步诊断加速。手机模拟横竖屏完成触屏续烤和用餐。行商首访售罄、隔离复制档中的第二次到站补货与旧账保留也已核对。[一轮补给与烤鲜菌](docs/scopes/p3-food-supply.md)

### 2026-11-28 烤网与燕麦烤饼

46 项定向检查、生产构建、资产及 UI 契约通过。桌面 Chrome D3D11 从真实新档分段验证行商买五金、枝杈和原木收运、工作台学图、火塘施工、夜烤、用餐和重载。用游戏自己的存档接续，烤制期间保护挂件，读档恢复原任务，成品只入库一次。手机横竖视口以预装烤网档验证触屏续烤、停钟和布局。材料、尺寸与验证边界见 [P3 烤网与燕麦烤饼](docs/scopes/grill-oat-flatbread.md)。

### 2026-11-28 晚饭与停钟

基于 `ac7d314` 的本地游戏工作区。48 项食物、时钟与存档专项、8 项火塘场景检查、生产构建、资产及 UI 契约通过。Chrome D3D11 实际操作验证停钟烹饪、暂停存读、18:00 中途停靠、触屏等待、锅口蒸气及用餐时收起菜单。烹饪和用餐专项的锅具与食物起点使用隔离档。手机结果来自触屏视口模拟。范围、事务与几何测量见 [P2 晚饭与停钟](docs/scopes/evening-cooking.md)。

另从游戏新档取得行商粮袋，走完有正餐和跳过正餐的两晚，第二晚从实际首次日出存档接续。两次正常休息到 06:00，同一株经营树的重活按钮随用餐资格切换，第三天从蘑菇圈实际采到两份鲜菌。林业接近时的验证方式记录在同一 scope。

### 2026-11-28 旧化薄木 UI

基于 `ac7d314` 的主线候选。Windows Node 22.14.0 按锁文件安装，生产构建、公共资产校验、5 个活跃入口的 UI 契约、4 项材质检查和 37 项 Prototype 检查通过。木作单文件独立构建，主题素材内联到包内。

此前本地实际试玩覆盖营地 HUD、旧木屋、物品、天气和暂停，以及 390×844、320×720、844×390 三种触屏仿真。320px 下实际点击镜头左转，七个按钮均进入视口并保留 44×44 CSS px 命中区。隔离候选的 Windows Edge D3D11 检查取得 45 帧、60 条流程，交互断言与布局矩形均通过。展台和独立林地入口显式加载项目已有的小屋图标。主题检视支持横纹、竖纹、纯色回退和强制颜色。素材、流程和可见验收见 [旧化薄木界面](docs/scopes/weathered-timber-ui.md)。

窗口复核基于远端主线 `afd72ad`。Windows Edge D3D11 的 1280×800 桌面与三种触屏仿真共通过 64 帧、70 条流程，包含仓库六个页签、工具与说明、目标窗、行商、暂停及存档、故事阅读、木屋、林地和离线木作台。内容边线和控件比较容差为 1 CSS px。林地长列表验证了末项滚动、聚焦及点击；衣橱另用本地角色与样衣验证桌面和 320px 的衣柜、词条试穿两个页签。保留同状态的干净图与网格辅助线图。生产构建、独立木作构建、素材与六入口 UI 契约检查通过，另有 38 项原型测试和 4 项 Timber 表面测试通过。

### OpenAI API 接入草稿（2026-11-19）

基于 main `81a01f8`。新增本机服务端 Responses 接入与原行商窗口的短故事入口；配置、限制与发布边界见 [OpenAI 接入](docs/OPENAI_API.md)。没有密钥入库、存档格式变化、合并或部署。

- `npm run test:ai`：10/10 通过；模拟上游覆盖成功、拒绝/未完成/格式错误、请求来源与大小限制、错误脱敏、缓存/限额/并发/超时、客户端回退与取消。
- `tests/merchant.test.ts` 与 `tests/merchant-order-preview.test.ts`：12/12 通过，交易结算与货单保持原规则。
- `npm run build`、`npm run verify:assets`、`npm run verify:ui` 与 `git diff --check` 通过。构建保留既有大 chunk 提示。构建时注入非真实测试标记，并逐文件扫描 dist，确认该标记没有进入产物。
- 同进程启动真实 Vite 开发和 preview 服务，分别通过 HTTP 检查无密钥503与错误 Origin 的403；没有把静态 HTML 回退当成 API 成功。
- 当前环境没有可用真实密钥，未进行真实 OpenAI 调用、费用或模型文风实测。用户选择复用既有 key；代码从服务端环境读取，未创建新 key。
- Playwright 默认浏览器未安装；系统 Chromium 随后因 UNIX socket `Operation not permitted` 无法启动。因此新增行商入口的桌面/手机布局、点击与关闭取消尚无浏览器实测，构建和协议测试不替代该项验收。

当前仍为草稿实现。远端 CI 以 PR 实际结果为准。GPT Sites / Vercel 静态 dist 不包含运行中的服务端；联网发布适配与人物长期记忆/遗忘仍未实现。

> 2026-11-14 归档说明：历史原始录屏、构建包、日志和快照已从 main 清理；[只读旧版证据索引](evidence/README.md)可按旧提交追溯。PR #35 的独立证据未动。历史结论不等于当前主线验收。

### 2026-11-19：共享阴影规则与人物接触

基于 main `81a01f8`，主场景采用共享实体影、冠影场与真实脚底接触；新林地通过独立适配器接入相同模块。旧沙盒只新增后续必须调用正式规则的开发约定，没有逐个改造。室内家具、转场、剖墙和屋顶仍另立专题；木作规定一次入场光照快照，尚未建设外景持续依赖。

本地 TypeScript/Vite 构建与43项共享阴影、人物接触、真实角色脚底、局部遮蔽检查通过。首次冠影建立后使用有界Worker队列，同一帧提交冠影场与太阳方向；测试覆盖旧版本丢弃、销毁和无Worker降频回退。真实树形CPU热身构建的样本约31～40毫秒，发生在后台；这不是GPU帧时间或实体手机性能。

新增 `Shared Shadow Rules Review` 自动检查共享小场景、正式主游戏及存在时的新林地入口，生成截图/逐层差异/着色器诊断。首轮远端工作流44670901815和44671124038均通过，实际页面/shader错误为0，主场景、林地及角色近景已经目视检查。随后按画面证据追加上部木质投影渐淡，以及浏览器实际Worker往返检查；后续结果按对应提交工作流记录。实现、边界与后续记录见 [本轮范围](docs/scopes/shared-shadow-rules.md) 和 [统一规则](docs/SHADOW_RULES.md)。

### 2026-11-06：景观、交互与天气合批候选

以远端 main `ffcf093`（PR27 合并后）建立独立候选，纳入当日已获准接回的生产代码与正式资源，以及木料取放/晾晒、菜单关闭和批量取放修复；保留 main 原有营地生活规划与交付记录。源试玩目录保持原样，独立设计沙盒、交付 zip、临时截图和存档不进入本批。

候选实际执行 `npm ci`、`npm run verify:assets`、`npm run build`，通过 15 个登记 GLB/地表及 159 张 UI PNG 检查、TypeScript 与 Vite 生产构建。`node --experimental-strip-types --test --test-concurrency=4 tests/*.test.ts` **426/426 通过**。两项旧场景断言已按获批 R2 更新为仅两棵造景树改位、碎岩 120 组，其他身份和位置仍完整比对。

候选在隔离 Edge / seed 104729 下复测 1280×900 晴天、20%/100% 雨雪、真实露天/棚下木料和保存刷新，以及 390×844 天气面板。强降雨后木料湿度约为 78%/19%；手机面板无横向溢出，页面错误和 shaderErrors 均为 0。六张截图已目视检查，原始 report.json 与图片位于项目外 qa-pr-bundle。其他模块的操作与画面实测分别见下列当日记录。

真实手机触控、GPU 帧耗时和长时间游玩未实测。构建保留既有大 chunk 提示。远端推送、PR、CI 与合并/部署各以实际状态为准；本次授权仅覆盖提交、推送与开 PR。范围与回退见 [合批 scope](docs/scopes/daily-gameplay-weather-pr.md)。

### 天气与湿度主体回接

主体构建与资产检查通过。领域相关 69 项与另组 38 项检查均通过，两组存在重复项。主游戏隔离 Edge 实测了四天气入口、20%／100% 雨雪密度、真实露天与棚下木料、保存刷新、390×844 天气面板，页面和 shader 错误为零。独立密度样本验证低强度覆盖全部 16 个空间分箱，雨丝端点共享阈值。原始主体图片及 report.json 归 qa-main-weather，详见 [本轮记录](docs/scopes/running-selection-weather.md)。真实手机性能待实测。

### 2026-11-06 跑动、选字、道具拖动与独立天气

本地主体构建、资源校验及 19 项移动／道具事务／库存／营地出口／角色专项通过。隔离 Edge 实际检查了 1.6 倍移动、点地终点、道具从仓库拖出及重摆／取消／收回、书页选字和手机走／跑切换。手机按钮按下后的定位冲突经截图发现并修正，390×844 视口重测按钮可见、与摇杆无重叠。页面、着色器与资源请求错误为零。

项目外天气沙盒通过 5 项领域测试及桌面／手机视口操作，包含四天气、露天与棚下差异、搬运、精细加工工时、一次出货与刷新恢复。天气与湿度由独立沙盒运行，独立存储键及原始检查记录归属见 [本轮 scope](docs/scopes/running-selection-weather.md)。真实手机触控及 GPU 帧耗时等待设备试玩。

### 2026-11-06：山谷景观 R2

主体构建、资产检查和 21 项相关测试通过；桌面、手机横竖视口、昼夜、路线行走、刷新恢复及重入画面已核验。浏览器重入后的 GPU 归零回执及真实手机性能未取得。完整口径见 [山谷景观接入](docs/VALLEY_HORIZON_INTEGRATION.md)。

### 2026-11-05：木料投放入口与晾晒检查

本地主体修复随身材料缺少木料区投放入口、碎柴被排除，以及待落下队列阻断下一次投放；原木可逐项入架，目标卡可直接入库。围框 32 件与原木架 18 根陈列上限分别说明。晾晒新增与命令一致的原因提示和加工说明。

实际专项：`node --experimental-strip-types --test --test-reporter=spec --test-concurrency=3 tests/carrying.test.ts tests/woodcraft.test.ts tests/inventory-interactions.test.ts tests/food-foundation.test.ts tests/food-sunrise.test.ts tests/material-storage-drying.test.ts`，**59/59 通过**。`npm.cmd run verify:assets`（15 GLB/地表与许可、159 UI PNG）及 `npm.cmd run build` 通过，既有大 chunk 提示保留。

Edge 156 隔离 fixture 已在 1100×850 实际投放随身碎柴、原木入架和启动晾晒；390×844 确认投放按钮、晾晒说明与加工状态可见、无横向溢出，四张截图已目视检查。晾晒已实际通过暂停菜单保存→刷新→继续，恢复原加工任务，无页面异常。加工暂停、开局材料搭架、到期单次结算及中途存档恢复另有上述领域专项覆盖。实际手机与 GPU 性能未测；完整范围和资源归属见 [本轮 scope](docs/scopes/material-storage-drying-fix.md)。本轮未推送或部署。

### 2026-11-05：GitHub 合批候选验收截面

本合批分支基于 main `e2e04a594014f9e2b37b93f080d7ba796f3b617c`，通过标准 merge 保留 PR25/26 固定 head 的祖先关系，再接入营地生活代表实现、沙漏恢复、现有菜单依赖与正式图标，以及完整规划、推进映射和治理配置。独立工作树中的 289 个代码/测试/CI 文件与已通过实机检查的源逐一一致；原工作区文件和暂存区不作替换。

隔离候选实际执行：按锁文件 `npm ci`；资产检查通过 15 个 GLB/地表与 159 张准入 UI PNG；`node --experimental-strip-types --test --test-concurrency=4 tests/*.test.ts` **392/392 通过**；`npm run build` 的 TypeScript 与 Vite 构建通过。首次默认并发运行有 391 项通过、1 项模型失败/重试测试触发原 5 秒超时；该项单独复测通过，限并发后全套通过，断言与超时未修改。远端 CI 与合并结果以所属 GitHub PR/main 的实际记录为准，候选记录不提前填写已合并或已部署。

下文按日期保留本地验收与更早的历史截面。其中“未开 PR”“未推送”“远端 open”描述对应的开工/验收时点；之后的交付状态见 GitHub 记录及[推进映射](docs/CAMP_LIFE_PROGRESS.md#规划来源与交付状态)。沙盒仅保留[轻量历史记录](docs/history/camp-life-sandbox-2026-11-05/README.md)，不随本合批交付整套沙盒、交付 zip、临时 fixture、存档或截图。实际物理手机与完整阶段/词条库仍不在本批完成结论内。

### 2026-11-05：沙漏恢复、规划与治理同步

当前本地主体新增明确的“时间”速度入口，停钟时直接显示“继续时间”，保留停/1×/4×/12×与键盘操作。时刻由同一世界日历显示真实 HH:mm；仓库、阅读和游戏暂停分别显示原因，并保留原来选择的速度。原沙漏 summary 实测能够展开，本轮修复的是入口不显眼、停钟缺少直接恢复、分钟硬写 00，以及仓库期间按钮看似可用却不执行的问题。上轮隔离验证存档的 0× 会按原保存规则保留。

另补齐速度切换的自动保存：`clock.speed` 纳入现有检查点，即使世界时间和库存均不改变，0→1→4→0 的每次选择仍能由唯一保存器写入并重新读取。对应回归在修复前读回旧速度，修复后通过；未增加第二时钟、保存器或存档版本。

实际执行 `npm.cmd run check`：**392/392 测试、15 个登记 GLB/地表与许可检查、159 张准入 UI PNG 检查、TypeScript 和 Vite 构建均通过**。现有 CI 保留原核心测试，追加真实时钟、餐次、F100、座位蒙皮、住房装配、保存与扫帚专项，取消条件缺失时整步静默跳过；四组命令已在本地验证可执行，当前完整检查包含其全部用例。远端 Actions 没有在本轮运行。

浏览器实际操作已验证：鼠标与键盘恢复、四档选择、18:00 自然停靠及继续，390×844 与 844×390 视口按钮操作。1× 整理物品时世界时间保持在 403.5166666666，关闭后保留 1×；坐读时 4× 选择保留、显示固定在 20:40，合书后恢复推进。竖屏菜单还修正了与开发检查入口的遮挡，四档触控框均至少 44×44。停钟在世界时间 513.2499999999 自动保存，重载仍为相同时间和 0×；明确继续后保存为 1×，正常入口再载入仍为 1×。最终页面无暂停/阅读对话框，真实时刻从 00:17 继续到 00:18，控制台无错误；手机结论限于上述浏览器视口。截图和运行快照只保留在临时目录。

PR25/26 的两份完整规划已按固定 head 引入，[阶段推进](docs/CAMP_LIFE_PROGRESS.md) 区分普通本体、代表词条和未做前置；[文档治理](docs/DOCUMENTATION_GOVERNANCE.md)、AGENTS、PR 模板及现有 workflow 同步。核对时远端 main 仍为 `e2e04a594014f9e2b37b93f080d7ba796f3b617c`，原 PR25/26 均 open / unmerged。本节记录本地主线代码、文档与治理更新，未将其标成远端合并或部署。

### 2026-11-05：PR25 / PR26 营地生活主体回接

本轮已获准接回本地主体，具体范围与状态见 [营地生活回接](docs/CAMP_LIFE_INTEGRATION.md) 和 [本轮 scope](docs/scopes/camp-life-mainline-integration.md)。下文旧版本的冻结、截图与测试总数保留历史归属。本轮未开 PR、推送、合并远端或部署。

`npm.cmd run check` 实际通过：15 个登记 GLB/地表与来源许可检查、385 项测试、TypeScript 和 Vite 构建。检查后并行菜单与图标继续更新，营地功能接线已逐项复核，当前组合再次通过生产构建；坐姿、饮食及其领域模块在本轮浏览器复核后保持原字节。真实蒙皮测试覆盖 64 组长凳尺寸/方向与原工作服，以及木墩、座面、靠背、立柱、支撑、持书/端碗和起身恢复；有关物品和食物的扣取、取消及重复事件也有针对性测试。

本轮浏览器操作运行在主体开发入口，使用独立测试 origin 和主体 `home-of-woods-save-v2`，由明确标为“测试存档”的可见按钮创建四组场景。未知旧档禁止替换，提交经过主体序列化、完整读取和 CAS；没有在浏览器中直接改运行时。此受控状态用于姿态与交互验证，材料取得链路由本轮行为测试与原沙盒记录分别说明。

| 主体实际操作 | 结果 |
| --- | --- |
| 火边使用同一只普通自有木碗吃粥 | 粥 2→1，用餐次数 0→1；3.6 秒表现结束后恢复站立、收起碗，玩家保持原安全站位。 |
| 端碗期间打开物品→家具→长凳→摆放 | 在表现经过 2.7145 秒时取消用餐表现并恢复站姿，随后出现合法摆放预览；粥仍为 1，用餐次数仍为 1，原碗实例不变。 |
| 宽凳 2.4×0.9、高 0.85、三支撑、旋转 π/2 | 实际坐读时身体、腿部、书本与座面/靠背保持净空；合书后原位站立、阅读表现关闭。 |
| 窄凳 1.6×0.55、高 0.65、两支撑、旋转 π，玩家从侧方操作 | 首次点击仅走向前方空位；自然行走到位后第二次点击才坐读。合书回到实际到达位置，角色 idle，读书镜头释放。 |
| 真实边桌挡住宽凳前方起身位置 | 拒绝入座并提示挪开前方物品或移动家具；玩家原位、路线为空、无阅读/用餐表现，用餐次数为 0。 |
| 桌面、390×844 竖屏、844×390 横屏 | 实际查看坐读和端碗，检查人物、家具、手持物和操作面板；横竖屏按钮可操作。 |
| 用餐结束后重新加载主体 | 剩粥仍为 1、用餐次数仍为 1，原碗与长凳各一个实例，表现不重播，保存状态正常。 |

末次主体运行保持 580 棵树，着色器错误为 0，无上下文丢失，浏览器控制台错误列表为空。截图与只读运行快照保存于临时验证目录，没有加入游戏资源或历史证据树；临时测试 HTML 已移出仓库。保留主体宽凳坐读页供复看。实体手机性能与触控手势尚未实测，本轮手机结论限于上述浏览器视口。

当前另追加 **HOW-SCENE-R5D-1** 场景回接，见 [本轮实现和证据](evidence/scene-r5/README.md)。下文角色、仓库、采集与 R4 记录保持历史归属；主体组合根的改动通过 scene-r5/capture-bridge 连接旧角色指纹与当前源和检查，不把旧截图作为新组合的实机证据。未开新 PR、合并或部署。

### 2026-10-30：R4、角色与采集回接原记录

当前组合版为 **HOW-CHARACTERS-1**，在本地仓库/树种物产版本上追加 KayKit 玩家、访客与双手持斧止点。本轮已测源、构建、真实 UI 操作、手机视口和重复卸载记录见 [角色回接证据](evidence/characters/README.md)。下文 R4 与仓库版本均为历史记录；原仓库 `verified-source.zip` 的只读审计仍运行，角色 source-freeze 绑定完整归档并复核工作区角色入口；随后并行的库存兼容改动不在本轮 41 项/生产截图结论中。`freeze:runtime` 只写 `evidence/characters/source-freeze.json`，不会覆盖旧回执。当前版本未开新 PR、合并或部署。

当前另有本地采集支线 HOW-GATHERING-1：落枝堆、蘑菇簇、最小库存和动作/恢复契约，完整状态与本轮证据以 [evidence/gathering/README](evidence/gathering/README.md) 为准。下文为 PR #3 的历史 R4/回接记录；旧截图、录像和回执保持原字节，校验源码时绑定 `4ed0c0f`，不再将工作区新增功能冒称为旧冻结版本。`verify:evidence` 同时运行历史与当前采集审计；`freeze:runtime` 只写当前采集冻结，不覆盖旧回执。

对应 HOW-BASELINE-1.0。原候选 HOW-M0-SANDBOX-20261030-r4 的完整清单在 evidence/r4/source-freeze.json，指纹为 `00cd10ce44cbc567ad24b854c52867ec1ba27c5215e92d01401e65a4ba50dd42`。回接源码另以 evidence/integration/source-freeze.json 冻结，capture-bridge.json 逐文件列出差异；两者不冒称为同一次录制。

PR #2 已合并为 d22ac56b641ceaf3deb0d220084af63a5e600b0d。2026-10-30 已获准将选定 R4 接入主体并准备实现 PR，当前代码和资产位于实现分支；实现 PR 合并和发布另行记录。早期 R3 和 R4 首检材料保留为历史，不代替最终材料。

### 检查与实际操作

`npm.cmd run check` 包含五个生产 GLB/地表来源及 hash 检查、行为/几何/资源测试、TypeScript 和 Vite 生产构建；当前执行结果单独保存于 evidence/integration/check.log。`npm.cmd run verify:evidence` 只读校验当前冻结源、回接差异及原 R4 的13类实机证据，不改写任何旧回执。原 R4 的19项测试、解码结果及性能样本保留在 evidence/r4/check.log、evidence-audit.json、media.json。

| 条件 | 当前实现与证据 |
| --- | --- |
| M0-01 山间家园、谷底、后山边界 | 家园高程 21.5，河岸约 1.6；宅后小路升到约 38 的望台，Z=-75.8 木栏与路牌提示未开放深山。desktop-home.png、desktop-valley.png、desktop-lookout.png 与两处 arrival.json。 |
| M0-02 连续行走、落地与碰撞 | 同一地表三角形插值驱动渲染、坡度、角色与树木落地。建筑/两类树干实际 GLB 占地、水岸与边界检查通过；四处路径可达且不斜穿碰撞。walk-and-camera.webm 展示实际行走，非预制镜头动画。 |
| M0-03 镜头、选择与输入隔离 | 真实画布拾取巨木显示保护卡；拖动、按钮缩放和复位改变镜头而不改变玩家坐标或建立路线。手机摇杆、镜头按钮、帮助与 Esc 暂停/恢复另有 DOM 量测。production-pick.txt、desktop-selection.png、input-and-camera.json、mobile-*-input.json、keyboard-pause.json。 |
| M0-04 身份和可复现性 | seed 104729，580 个树实体：151 经营树、1 受保护巨木、428 远景树。槽位、代次与个体 ID 分开，固定布局已导出到 resolved-layout.json。重入保留同一会话，不刷新已用额度或重复发木材。 |
| M0-05 资产、比例与材质 | 五个定制 GLB 统一低多边形玩具比例和非金属材质；R3 MJ 局部编辑及 Atlas RGBD 的来源、清理边界、失败分支和 Blender 源均有登记。R4 增加林下/草甸数字色块、亮白雪峰/浅蓝冰沟、Sky Porch 启发的白昼天光与原河面流纹。最终审美方向交用户审查；不沿用旧图的认可作为整版实机认可。 |
| M0-06 唯一循环与生命周期 | 五次实际卸载重入，旧 RAF 终止、旧缓存清零、上下文释放，新实例资源计数收敛；木材 5、已用 5、可用 19 全程一致。lifecycle-cycles.json 保留每轮完整快照，资源与性能分开判断。 |
| M0-07 当前实机材料 | 家园、溪谷、望台、角色近景、普通场景选择、390×844 竖屏、844×390 横屏；另有约20秒漫步/镜头与约20秒采伐录像。全部是本游戏实际运行画面，录像只捕捉 canvas，React HUD 由截图单独展示。 |

### 本轮追加的真实采伐

用户要求把砍树和倒树做出来，因此在 M0 候选上增加一条有限林业链路：选择成熟经营树→走近斜侧安全站位→明确开始→四次挥斧→一次同步结算→1.7秒倾倒→成桩。倒伏树体再躺地保留1.8模拟秒，落地散屑复用固定池；源树不继续参与拾取，树桩可选。

实际取消检查：挥斧中暂停，木材仍为0、预留5点；恢复后取消，额度回到24、预留清零。实际完成检查：原树保留原槽位，变成树桩，木材5、已用5、可用19。巨木始终无砍伐入口。证据为 chop-paused.json、chop-cancelled.json、forestry-result.json、protected-landmark.json 和 forestry.webm。

生产 GLB 测试另覆盖动作不写业务状态、倒伏/停留/隐藏边界、共享资源不随帧增长、重复到期不重复结算、原位幼树换代与未成材禁伐。150秒补生、300秒成材是候选模拟参数；完整等待后的成熟行为由确定性测试验证，未把本轮短录像声称为完整生长周期实录。完整年度经济、制作、修屋和持久存档仍属后续阶段。

### 看图修整与性能边界

首检交叉审查指出：雪峰偏蓝灰，倒树沿视线不清楚。最终轮按实际表面分类提供亮白雪面/浅蓝冰沟的漫反射底限，下移主峰雪线；采伐首选站位偏向相机前侧45°并增加短暂倒地停留。几何和地面天光预算保持不变。新图与新录像重新绑定最终冻结版本；evidence/r4-first-pass/ 不进入审查包。

山天模块实际10,260三角、7个Mesh、2材质；河水只替换原有河面的材质，新增几何/贴图为0。完整场景的 draw calls/三角形含阴影及实例化，随视角变化；采样原值在各 JSON，不用模块三角数冒充整场景成本。

设备样本为 Windows、Ryzen 7 7730U / AMD Radeon 集显，ANGLE D3D11。最终复查使用独立浏览器页1528×686，其他游戏预览暂停。记录原始 RAF 间隔，逻辑 dt 的100ms限制不作为性能成绩；加载与初始着色器编译的抖动保留在快照中。当前材料不宣称锁定60fps，真实移动设备性能、双指手势和强制上下文恢复没有本轮设备证据。桌面视口仿真证明布局和相应输入可用，不能替代实机手机验收。

最终五轮样本的原始 RAF p50 为16.70ms，p95 为32.95–33.40ms；每次新实例为48个 GPU 几何、8个纹理，缓存33几何/9材质/169附属资源。旧实例缓存和 GPU 几何归零、循环终止；驱动统计保留1个内部纹理计数且不增长，不把它写成纹理数为0。完整值及采样帧数随 lifecycle-cycles.json 交付。

### 回接修复与当前验证

主体已完成 `npm.cmd ci`（0个依赖审计问题）和 `npm.cmd run check`：23项测试全部通过，TypeScript与Vite生产构建成功。当前运行时指纹为 `e956ca630f5bf91078f7f8147643dbceb844374cbb0eec24a4cdab14032b0e78`；`npm.cmd run verify:evidence` 通过，并保持旧回执不变。回接后的生产操作与释放快照保存在 [integration证据](evidence/integration/)。

当前主体生产包已实测：走近、挥斧、暂停恢复、倾倒与成桩，木材0→5、可用额度24→19；普通运行无控制台错误，开发录像POST接口在生产中返回404且没有保存按钮。五次重入均保持缓存33几何/9材质/169附属资源，当前有树桩的场景GPU为50几何/8纹理；旧owner清零、旧循环停止、上下文释放，余额不刷新。390×844视口的实际摇杆、镜头按钮、布局溢出和44px触控框检查见 mobile-input.json；当前截图为 [主体全景](https://raw.githubusercontent.com/StarObserverPro/home-of-woods/79f4375ec2ddd3a4528eab0c6a9f34c4c203502e/evidence/integration/desktop-home.png)、[采伐后树桩](https://raw.githubusercontent.com/StarObserverPro/home-of-woods/79f4375ec2ddd3a4528eab0c6a9f34c4c203502e/evidence/integration/desktop-stump.png)、[手机视口](https://raw.githubusercontent.com/StarObserverPro/home-of-woods/79f4375ec2ddd3a4528eab0c6a9f34c4c203502e/evidence/integration/mobile.png)。完整JSON见 production-smoke.json 和 lifecycle-cycles.json。

回接审查补齐两项实际失败场景：幼树成长时扩大碰撞，可能将旁边的人物包进树干；现在只允许从既有圆形重叠中单调退离，不移动树位、缩小碰撞或绕过水岸/建筑/坡度。另一个场景是单个GLB先失败，其他请求迟到后向已销毁owner登记资源；现在终端owner立即且仅一次释放迟到资源，失败加载不能重新填入模型模板。对应生产GLB/实际成长状态回归测试随源码提交。

其余回接差异是诊断标签、资产登记状态、独立MIT通知、开发录像写入目录与跨平台LF规范化。R4录像、截图和解码回执保持原字节；当前生产构建、碰撞与生命周期复核另存 evidence/integration，不把旧录像当作新增修复的证明。

### 交付与复核

回接采用已审查包的白名单，原始清单保留在 evidence/r4/REVIEW_MANIFEST.json，实际接入清单在 evidence/integration/intake.json。未复制账号回执、签名下载地址、原始 Sky Porch JS、整景 SPZ、旧草稿、node_modules 或其他项目资料。第三方MIT通知随 public/third-party-notices.txt 分发。

主体根目录按 README 安装和运行。此次回接授权已经取得，无需再次询问；当前目标是完成可审查实现PR，合并该实现PR和部署分别遵守后续授权。GitHub Verify 在PR与main提交上执行依赖安装、工程检查和证据校验。

### 当前仓库与树木物产版本

当前实现已进一步修改仓库、宿主和实例绘制；[gathering v1](evidence/gathering/README.md)保持历史回执。当前源码冻结与实际验证移至 [warehouse-tree-resources](evidence/warehouse-tree-resources/README.md)。旧采集源码当时未提交或另存完整归档，其指纹只作为历史标识；当前源文件校验绑定本轮新冻结，旧回执不充当当前版本证明。

### 物品身份与品质兼容追加

完整世界存档现已进一步接入，参见 [world-save](evidence/world-save/README.md)。其校验覆盖库存、额度、树木、资源池和动作；实机中断挥斧读档、重复刷新、真实 IndexedDB 并发/回滚和损坏保护分别记录。本节后面的物品阶段描述及归档仍绑定当时版本。

本轮将原木、枝杈和蘑菇统一到按物品/品质堆叠的库存，实现库存切片 JSON 兼容加载、未知目录保留和旧会话整笔适配。实际检查、桌面/手机截图及本轮源码指纹见 [物品兼容证据](evidence/item-stack-compatibility/README.md)。前述 R4、采集、仓库与角色冻结回执仍绑定各自源码，不替代本轮验证。完整世界持久化和加工执行尚未实现。
