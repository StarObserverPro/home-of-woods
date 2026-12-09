# 散石接地与近处投影

当前整合状态：PR #69 已正常合并为 `main@b26c74c62438e7ba5f54441b93b605ca88ff3124`。最终产品 head `aa3bee2` 与 CI 合并提交 `32ca39e` 同树 `751daeff71abff39abc7745948576ff4047a05ed`；[岩石检查 48329378320](https://github.com/StarObserverPro/home-of-woods/actions/runs/48329378320) 第二次运行的桌面／手机均成功，各 14 帧／14 holds，实际人物为正式 J01。页面与 shader 错误、警告及失败请求均为空；[合入后 Prototype](https://github.com/StarObserverPro/home-of-woods/actions/runs/48334293529) 成功。人物尺寸及当前玩家断言的后续清理见 [当前人物合同](online-worker-integration.md#current-player-contract)。本任务未执行部署。

原接地续作的 17 帧主游戏与 1 帧林地验收对应生产提交 `b94cf7adae5c4e8682ec7abc95347e183e5a1414`、实际捕获提交 `71467ae5e3eab10a1ac1bab569ca9250f9987115`，两者树均为 `05015ce0dea06e246344daa2c28e54911c61ac52`。下列原 A/B 证据与预算保留这一版本身份，不改标为后续整合结果。

## 目标与范围

承接 [近景散石](terrain-aware-close-rocks.md) 的形体与布局，处理石头与地面相交处过整齐的边线，以及野外小石遗漏或脱开的投影。集成基线为 `9e01b9598d9e5d11c90fe2c5f3fc71a8d4731daa`，已包含地表 PR #61、河岸 PR #67 和帐篷 PR #68 的结果；本轮续作位于 #69，没有改写 #67 分支。

范围覆盖主游戏散石、路肩碎石、溪谷石、林下小石、激流石及独立林地天然石。它们继续消费各自已有的权威地形、水位和水坡；独立林地保留原布局、色板与地图差异。本轮新增 CPU 生成的接触高度纹理，历史文档的“没有新增纹理”“不含独立林地”只适用于上一批。

相机行为、玩法碰撞、资源身份、太阳方向及河水造型不在本轮改动范围；不引入全屏 AO、额外阴影贴片、第二套灯光、render target 或主循环。

## 已实现

- **真实支撑与露地上限。** `seatTerrainRock` 检查三角面内及下部支撑带边界，在跨地形网格或沟槽时自适应细分，并留 .005 单位的保守余量。几何采样缓存按共享形体复用；原有障碍大石 ID、水平碰撞中心和半径不变。
- **随地形变化的材质接触。** R16F atlas 保存石头足迹内的相对地面高度；shader 用世界坐标计算接触带，以不规则表面细节打散边缘，渐变到当地土、草、落叶或矿物色。接触同时影响粗糙度与局部法线强度，不改变透明度或几何轮廓。较远处按像素覆盖尺度退出，atlas 关闭 mipmaps 以避免图块混色。
- **共享投影。** 45 颗林下石和 9 颗激流石补齐 `castShadow`。仅共享地表材质的接收端将主光 normal/depth bias 缩至原值的 .32；树木的 bias、2048 阴影图、128 单位覆盖范围及太阳方向保留，避免以全局减小 bias 引入树叶自阴影问题。
- **独立林地接入。** 天然石改用共享 320 三角形体、足迹接地和接触材质；接触色与林地地表复用岸距、坡度、裸岩、碎砾及开阔度判定，避免在裸岩与砾滩上染出草圈。
- **资源与流式重排。** atlas、实例属性与几何副本由 `Resources` 管理；林下区块压缩提交时，bounds、tile、tint 跟随原始实例索引一起重排。缓存程序可复用，不同材质仍持有各自的 atlas uniform。

## 定向验证

原接地续作验收树的 49 项相关测试全部通过，覆盖石形与布局、面内接地、接触高度采样、重排/资源释放、移动/地形和共享阴影。该树的 `npm run build` 通过，包含 TypeScript 检查及 453 个模块构建；资产检查通过。构建仍有既有的 chunk 超过 500 kB 提示。

377 颗主散石的密采样复核中，先前发现的 21 个下部支撑带露边与 9 个露地上限超限均归零，377 颗仍保有可见表面。165 颗需要降低位置；全体 377 颗的中位改变量为 0，90% 的石头下移不超过 .00766 单位。最陡坡个例下移 .46818，仍露地 2.35644 单位；营地主石仅下移 .005。浅嵌石的最终最高露地量为 .215，下部支撑带最高离地量约为 −.023。

独立的 atlas 随机面内审计覆盖主散石、路肩和溪谷共 1,079 颗石头，其中 1,077 颗启用接触；984,565 个有效样本的最大高度误差为 .0162625 单位，没有石头超过 .02。主散石 377 颗中有 2 颗因精度限值停用接触染色，保留正常石材、几何与投影；不将拒绝项计作插值通过。合成地形测试另覆盖急折沟槽，避免验证点与建图采样偶合。

真实林下 45 颗石头经过 6 组区块切换，检查了 126 个提交行的接地属性；空闲更新不重复上传。重复释放时几何副本只销毁一次，接触纹理诊断计数返回基线。两份材质共用程序键但使用不同 atlas 的验证也通过。

## 实景验收与开销

主游戏从正常存档入口加载固定 seed `104729`、14:00、晴天、DPR 1；使用实际 renderer、地表与共享灯光。桌面为 1100×760，竖屏为 390×844。桌面完成 12 帧和 12 次 capture hold，涵盖营地、近景大石、溪岸、无后处理、接触开关/遮罩及相邻转镜，并通过“结束检视 → W 键移动 → 暂停”。竖屏完成 5 帧和 5 次 hold，包含默认跟随、近景、无后处理及接触开关/遮罩。

最终近景复核中，接触过渡局限在底边，石头受光面的体积仍可辨认，没有发现新增黑圈或大范围涂土。桌面营地、近景、溪岸和竖屏近景共 4 组主要对照与各自基线的 camera 对象、world hash 相同；默认跟随帧仅作运行观察，不记作严格同机位对照。17 帧主游戏的 shader error、WebGL error 均为 0，contextLost 均为 false，报告的 errors 与 failedRequests 为空。桌面有 2 条、竖屏有 1 条 SwiftShader `queueSerial` 性能警告，不能写成零 warning。

正式林地入口 `/sandbox/forest-expedition/?inspect=1` 使用实际 runtime、scene、共享光照和暂停 UI；`upper` 地图 seed `734921`，模拟时间停在 5 秒，1100×760、DPR 1，完成 1 张近景。145 颗天然石全部为 320 三角，3 个批次、46,400 个原始三角；atlas 接受 145/145，54,784 字节。整帧 309 次绘制、387,754 个三角。共享冠影为 110 个来源、1 张阴影图，pending/inflight 均为 0，revision/committedRevision 均为 1；GL、shader、console、请求错误和 warnings 均为 0。

| 指标 | 最终记录与口径 |
| --- | --- |
| 主散石几何 | 377 实例、18 批次、87,840 原始三角；不是同屏可见数或整帧提交量 |
| 主场景接触 atlas | 5 张、696,576 字节，即 680.25 KiB；不含原有共享 detail texture 或阴影资源 |
| 主散石 atlas 构建 | 浏览器内一次约 1.33 秒；仅该 377 颗 terrain family，不代表所有 atlas 的总建图时间 |
| 石材片元采样 | 启用接触的路径由 6 次增至 8 次：高度 atlas 加 1 次，接触细节场加 1 次；atlas 诊断中的 `textureFetchesPerFragment: 1` 仅统计前者 |
| atlas 额外绘制 | 接触材质本身新增 0 draw call、0 render pass |
| 同机位整帧增量 | 4 组主要对照相对集成基线各增加 2 次绘制、26,760 个提交三角，增幅 0.974%–1.179%；桌面无后处理和相邻转镜的绝对增量相同。包含阴影等重复绘制 |
| 最终竖屏近景 | 整帧 656 次绘制、2,297,052 个三角；包含阴影等重复绘制 |

## 主线后续整合

main `68634e64` 新增 #66 木屋细节及 #62/#65 人物装备、布料。本次整合仅手工解决 `docs/ASSET_REGISTER.md`、`docs/RENDERING.md` 的文档冲突，自动合并木屋检视入口和人物装配；石头布局、接地、接触 shader、权威地形及共享室外阴影核心没有变化。远端整合提交 `22f7ed39` 与实际捕获提交 `0fe6809e3a8dd7a18f3453ff018382deafbb5f50` 同树，均为 `67a0c126bb7a4ff9fea67c84de5b4ecda76d1b52`。

整合树重新通过 49 项定向测试、含 TypeScript 的生产构建（464 个模块）及资产检查（19 个 GLB、227 张 PNG）。该提交的 **Prototype Check** 已成功；记录时 **Close Terrain Rocks** 等其余 CI 仍在运行，不计作已经通过。

针对新的模型加载和材质装配，另完成桌面 3 帧、3 次 hold 及正式林地 1 帧运行复核，errors、warnings、failedRequests 均为空，shader/WebGL 错误为 0，没有 context loss。桌面近景与无后处理近景的 camera、world hash 及 PNG SHA256 都与原 `71467` 对应画面一致；林地画面可见新背包，石头与阴影未见新问题。最新桌面近景整帧为 731 次绘制、2,469,267 个三角，含主线新增木屋和角色提交，不能算作接地改动增量。原 17+1 套对照及上表预算保持原样，不重复归因。

## 复现证据与限制

主游戏复用 `tools/verification/rocks-review.mjs` 的接触检视，PNG 与 `report.json` 的捕获位置如下；不提交验证图片。基线与最终原始画面、报告、林地取帧脚本和数值审计已随本轮交付归档为 `rock-contact-evidence.zip`。

| 证据 | 原始位置 |
| --- | --- |
| 最终配对、版本与人工复核汇总 | `/tmp/how-rocks-contact-final-comparison.json` |
| 集成基线桌面 | `/tmp/how-rocks-contact-before-desktop/report.json`，同目录 PNG |
| 集成基线竖屏 | `/tmp/how-rocks-contact-before-phone/report.json`，同目录 PNG |
| 最终桌面 12 帧 | `/tmp/how-rocks-contact-final-desktop/report.json`，同目录 `desktop-rocksCamp-final.png`、`desktop-rocksCamp-contact-on.png`、`desktop-rocksCamp-contact-off.png`、近景/溪岸/遮罩/转镜 PNG |
| 最终竖屏 5 帧 | `/tmp/how-rocks-contact-final-phone/report.json`，同目录 `phone-rocksDetailPhone-final.png`、`phone-rocksDetailPhone-no-post.png`、接触关闭/遮罩 PNG |
| 正式林地 | `/tmp/how-rocks-contact-final-forest/report.json`、`forest-near-final.png`、`verification-script.mjs` |
| main 后续整合桌面 3 帧 | `/tmp/how-rocks-contact-integration-desktop/report.json`，同目录 PNG |
| main 后续整合林地 1 帧 | `/tmp/how-rocks-contact-integration-forest/report.json`，同目录 `forest-near-final.png` |
| 接地几何与改变量 | `/tmp/rock-contact-camp-final.json`、`/tmp/rock-seating-corrections-final.json` |
| 独立 atlas 随机审计 | `/tmp/rock-contact-independent-audit.json`；脚本 `/tmp/rock-contact-independent-audit.mjs` |

实景运行于软件 SwiftShader，证明当前 shader 可以编译、画面可呈现和交互可继续，不代表实体手机帧率；整帧提交量不能换算为 GPU 帧时。暂停状态的相邻转镜不构成连续运动闪烁测试。溪岸前景石部分浸水，仍可见水线，不能用这一帧证明干地接触边已消失。林地正式截图仅覆盖上游地图，其他地图由共享语义和数值检查覆盖，不称作三张地图均已完成同等实景验收。公开仓库本次实际加载的是随包 KayKit R3 回退角色。临时路径可能被清理；本次原始结果可查交付归档，复现时按报告和脚本重新生成。

回退应撤销本轮接地/阴影续作，保留已整合的地表、河岸与帐篷修改；本轮没有存档字段或数据迁移。

## 2026-12-09：接回森林整合链

本轮承接用户对开放 PR 梳理、修复并合入的授权。以 #77 的 `3839b77` 为组合基线合并 #69 的 `75aabd1`，保留两条分支祖先；实际远端合并状态另由 PR 记录。目标是接回尚未吸收的接触高度图集、地表颜色/粗糙度混合、小石实影及独立林地接入。

`seatTerrainRock` 的面内和下支撑带落位已在 #77，组合后不重复修改。三处冲突按功能合并：`ground-surface.ts` 保留当前地表响应并加入 contact 属性；`understory.js` 同时保留完整植物裁剪、灌木 morph、倒木承托和实例压紧，将接触 bounds/tile/tint 随原始实例身份一起重排；取证脚本同时等待当前视野资源及冠影提交稳定，保留正式林工、同步截图和接触开关检查。木质阴影前缀与切档重绑继续使用原实现。

本地 Node 24.22.3、锁定依赖下，岩石形体/承托/接触/地表/共享阴影/林地光照/林下实例等定向检查 **48/48 通过、0 跳过**。现有压紧回归增加接触属性与原实例对应、清空后恢复及空闲不上传检查，灌木姿态检查同时通过。TypeScript、生产构建、21 个 GLB 与 227 张 UI PNG 资产核验、取证脚本语法和 `git diff --check` 通过。正式林工肩/手/步态/靴壳/林地整合另跑 **18/18 通过、0 跳过**，用于确认 #64 已吸收实现仍有效。

组合树的首次本地浏览器尝试在 Chromium 启动前失败：系统启动脚本指向不存在的 `/usr/lib/chromium/chromium`，没有生成画面。上述旧版截图与预算仍只适用于各自记录的提交；当前组合画面须由后续真实浏览器结果补齐，不能把这次环境失败写成产品通过或产品失败。
