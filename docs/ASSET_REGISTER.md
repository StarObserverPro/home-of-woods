# 资产登记与批准记录

## 营地晚饭、门前通信与檐下物件（2026-12-12）

本轮在既有营地里新增的网格、材质、动画、皮影和本地短文均由项目代码或项目内撰写的内容生成。继续使用项目引入的 Three.js 与已登记的人物、木屋、帐篷、木材和图标。原模型的许可、来源和哈希保持不变。本轮没有新增下载模型、贴图、字体、音频或在线生成服务。

| 运行入口 | 资产的构成与复用 | 命中、开销与释放 |
| --- | --- | --- |
| [屋檐](../src/scene/cabin/eaves.ts)与[木制构件](../src/scene/cabin/eaves-geometry.ts) | 木栓端纹、墙苔、暖窗、木鸡、雨槽、串盏和盆水依附原木屋。窗光取室内壁灯状态 | 共享木屋的交互与碰撞。水珠按实例合批，水波共用一个圆环。距离决定近景细节，移除时拆除挂点 |
| [苔绿帐篷](../src/scene/tent/exterior.ts) | 原布面依照顶点权重舒展，沿用风动更新与已有风铃 | 不替换帐篷主体或入口，不另建布料模拟 |
| [纸条箱](../src/scene/camp-post.ts)与[独立挂件](../src/scene/housing-presentation.ts) | 沿用营地板材与木纹。箱体有真实投信口，信封、旗杆与螺旋壳蜗牛按可动部分合批，菜单沿用已有纸条箱图标 | 绑定原实例 ID，使用门左专属挂位和接近点。箱子由木屋碰撞范围承载。普通箱最多四个网格，带蜗牛时最多五个，只有箱体投影。拆回即注销命中，重新安装复用缓存 |
| [灶具](../src/scene/kitchen-whimsy.ts)与[备餐桌](../src/scene/supported-surface-presentation.ts) | 木盖双扇各自绕轴，翻饼弹片托起原烤饼。云团使用一个着色器平面，雨点复用一组水花。桌勺在原桌局部坐标内动作 | 固定部件沿用火塘操作入口。借用桌勺后恢复原变换，不创建可取走的勺子或第二张饼 |
| [用餐](../src/scene/meal-whimsy.ts)、[烤饼](../src/scene/oat-flatbread.ts)与[邻居持物](../src/scene/neighbour-hands.ts) | 菌伞与脚边热气按需创建并共用动态网格。饼沿原面团网格开合。阿榆的碗、食物和蒲扇挂在已有角色上 | 复用原人物姿态和脚底接触结果。道具随动作收起，客人自带的器具不进入玩家库存 |
| [皮影幕](../src/scene/shadow-stage.ts)与[十则剪影](../src/scene/shadow-plays.ts) | 依现有森林读物编排场景，卷轴合批。剪影用固定容量的顶点色网格绘制 | 首次开演时创建幕面，同一幕的短动作结束后停止更新顶点。没有第二台摄影机、实时投影贴图或额外阴影贴图 |
| [栏边萤火](../src/scene/rail-fireflies.ts) | 木料堆既有围栏提供位置，着色器处理明暗、飞行和玩家接近 | 一批绘制，完整档至多十二点，轻量或减少动态至多五点。无逐虫灯光、拾取和碰撞 |

以上物件由原场景的 `Resources` 管理几何、材质与动态缓冲，使用同一渲染循环。拆装只改变可见对象、挂点和命中，场景释放时由资源所有者统一回收。互动和存档边界见[营地生活接入](CAMP_LIFE_INTEGRATION.md)与[固定外装](CAMP_EXTERIORS.md)。

## 林下菌簇与果枝

`forage-mushrooms.ts`、`forage-fruit.ts`、`forage-litter.ts` 及 `expedition-goods-shapes.ts` 在场景建立时按项目参数生成菌柄、菌盖、木生菌、果串和叶片。菌圈在营地由 `camp-mushrooms.ts` 合批，三片林地通过分支挂点和采集物模板挂接。几何与材质由各场景的 Resources 回收。旧 Kenney 菌簇 GLB 保留作登记和后备资源。以下历史批次的资产来源、许可和哈希不变。这批程序几何没有引入新外部模型或贴图。

当前玩家、测试和活跃人物检视统一使用下方登记的正式 J01 与匹配动作，见 [当前人物合同](scopes/online-worker-integration.md#current-player-contract)。各日期批次保留原文件、hash、许可和当时测量；旧 `player.glb` 的玩家身份、旧私有缓存与回退说法属于历史记录，现仅保留动作驱动／NPC 所需资源。

## 人物衣料表面与做工（2026-12-07）

`src/scene/character-surfaces.ts` 的小型织物/皮革贴图由项目代码生成，颜色、法线与粗糙度消费同一结构场，不引入外部图库。KayKit、NP120 及背包装备保留各自已有来源和许可；这次表面适配不改变原资产权属。`character-garment-details.ts` 为既有程序衣装补充门襟、袋口、扣子和宽褶。主游戏沿现有 Models/Resources 加载与回收，未修改已登记 GLB 的字节或 hash。

正式 J01 的帽冠、帽圈、散发和帽下收发在载入时由 [帽发修整](../src/scene/j01-head-surface.ts) 调整顶点与法线，沿用原来的面连接和头骨权重。帽圈沿鬓角斜戴，帽冠向低侧偏垂，帽下发束随帽圈收拢。帽冠中部有不对称的塌陷和两道深浅不同的软褶，褶皱在帽圈上方收平。帽圈与帽冠在原 UV 上共用衣料系统的粗呢贴图，各自调整纹理强度。发束由顶点明暗分层，辅以从原发图缩小并压低反差得到的灰度纹理。营地、林地和正式试衣间共用这套处理，资产清单和发布文件的校验值保持原值。

J01 试衣间沿用原 24 件样衣的制版、蒙皮、独立染色和分层；导出材质增加 `clothSurface` 标记，运行时提供同一套表面。旧版色图织纹的兼容处理、用户提供运行件的实际核验及公开 CI 的覆盖范围见[人物衣料与细节](scopes/character-cloth-surfaces.md)。这不表示 24 件样衣已进入主游戏衣柜。

## 主角背包与亚麻领巾（2026-12-07）

背包实际采用 **Quaternius Ultimate RPG Pack / Backpack**。原作者[套件页](https://quaternius.com/packs/ultimaterpg.html)明确标注 CC0；本次使用固定 Git 提交中的 FBX 转换 GLB，[来源记录与原件](../sources/quaternius/rpg-backpack/README.md)以及[完整许可](../public/assets/licenses/Quaternius-RPG-Pack-CC0-1.0.txt)随仓库保留。未采用其他来源不明的角色资源。

[处理脚本](../tools/prepare-field-pack.mjs)烘焙源模型的旋转和缩放，统一到 +Y 向上、角色 +Z 向前的坐标。原包体、包盖、左右侧袋、提手及扣具的 3,576 个三角面保持形状；原本过浅的两条肩带改为绕肩、贴胸并从下侧回接的薄带，每条沿用 192 个三角面的预算，总计仍为 3,960 面。肩带按已准入 KayKit 站姿衣服表面适配，旅行包另收紧肩带深度。帆布、皮带与扣具改为与场景一致的哑光配色，全部非金属，不引入纹理依赖。两套装备与两种角色使用同一模板，尺寸、深度和前后朝向由[装配参数](../src/content/character-equipment.ts)与[装配模块](../src/scene/character-equipment.ts)控制，实例不改共享几何或材质。

领巾为[本项目原创网格](../tools/build-field-scarf.mjs)，没有找到形态合适的独立开放领巾后按胸部尺寸制作；它不标为第三方 CC0。围颈布带、两条不等长折叠布尾和搭接折布共 940 三角面、4 个闭合薄壳、1 个顶点色材质；布厚 0.006 胸骨局部单位。生成脚本使用已准入的 `player.glb` 与 `motions.glb`，按 KayKit 的 `Idle_A` 0.01 秒站姿衣服表面裁剪布尾与围领，保留向外的布厚与折起余量，平滑跨过原衣领凹槽。旧多面球与圆锥占位物已移除。

运行件为 `public/assets/characters/field-pack.glb` 和 `field-scarf.glb`，逐文件字节数、SHA-256 与源件校验值以 [manifest](../public/assets/manifest.json) 为准。营地通过 Models 加载；林地通过自己的同源 GLTFLoader 加载并交由同一场景 Resources 管理。穿戴只跟随既有胸骨挂点，不新增骨架、碰撞、命中体或库存物品；卸下与退出只拆实例，GPU 资源由所属 Resources 统一释放。

本轮同时修正两包重叠、旅行包前后朝向与林地漏装装备。该批公开 KayKit、当时本地 J01 挂点协议及实机画面按[原批范围与验证](scopes/character-equipment.md)保留。当前正式 J01 已进入主线，玩家验收统一消费登记原件，见[当前人物合同](scopes/online-worker-integration.md#current-player-contract)。

## 木屋原木、踏步与石基（2026-12-07）

本批在项目原有原创 `public/assets/m0/cabin.glb` 的构件、体量和锚点上生成近景版本。新程序几何和材质位于 `src/scene/cabin/{exterior,geometry,surface}.ts`，参数位于 `src/content/cabin-{detail,surfaces}.ts`。Three.js 的几何、标准材质、合批工具与既有 MIT 软件通知继续沿用；无新增第三方模型、扫描纹理、生成图像或下载依赖。

形态参照 [NPS Longmire 历史建筑](https://www.nps.gov/mora/learn/historyculture/historic-longmire-area.htm) 及 [Longmire Service Station](https://www.nps.gov/places/longmire-service-station.htm) 的原木、半剖木与当地石材构造。外部照片与文本不作为运行时资产分发。程序表面基于构件局部方向和尺寸生成，主体克隆、首阶段修缮和内景屋顶投影从同一模板借用资源。

原 GLB 字节保留，运行时在 Models 注册环节编译新模板；门窗与修缮构件名称沿用。新材质及几何由营地和内景各自的 Resources 缓存与释放，不引入新的资源写入者。参数、主游戏取证入口及实测成本见 [本批范围](scopes/cabin-close-detail.md)。

2026-12-08 继续使用同一原创生成器为踏板、屋面板增加上表面磨损和少量端角损失，保持底部承托。外景的 34 块室内拼板及底板合为 12 面封闭板，独立室内的地板仍由 room 构建；外景模板由 17,656 降至 14,948 三角形，无新增资产或依赖。

## 近景散石（当前分支）

`src/scene/rock-geometry.ts` 为本项目原创程序几何，复用仓库已有的 polygon mesh 工具、Three.js 球面拓扑和角度限制法线。三类形体分别表现林地风化块石、坡脚断片和溪谷圆磨石，每类三个变体；主石 320 三角，小碎石和外围远石 120 三角。没有新增第三方模型、照片或扫描贴图，沿用既有 Three.js MIT 软件通知。

固定 seed 布局由 `src/world/rock-layout.ts` 生成；`src/scene/terrain-rocks.ts` 使用实际地表为石块下半部接地，以共享几何和材质实例绘制。59 个既有大石的身份和碰撞定义保持，新增可跨越的嵌石与不可通行溪岸/陡坡块石分别控制。外围河岸、林下小石及急流石复用形体；溪流波纹、水花和结构石构件由原专题继续维护。Resources 释放几何、材质及实例缓冲。范围、实测数量和截图状态见[近景散石](scopes/terrain-aware-close-rocks.md)。

接地跟进将独立林地的自然散石接入同族320三角形体，保留其地图种子、位置、水位与色板；小路肩碎石使用120三角档。新增 R16F 局部高程图集由本项目地形函数生成，只辅助贴地材质过渡，没有引入照片或外部贴图。图集、实例属性和克隆几何随场景资源所有者释放；原图像与软件许可不变。当前范围与证据见[散石接地与投影](scopes/rock-ground-contact.md)。

## 森林开场画（2026-11-26）

三幅开场画为本次任务使用 OpenAI ImageGen 生成的原创输出。内容为晨光营地、雨后溪谷、金色山脊，使用特纳式雾光、调色刀厚涂和简化的低多边形轮廓。生成输入为文字，参照本项目的林相、地形与帐篷开局设定。输出权利与适用条件见 [OpenAI 使用条款](https://openai.com/policies/terms-of-use/#content)。

每幅源画为 1672×941。桌面版统一裁切缩放为 1536×864，手机版按每幅画的主体独立裁切为 576×960。六个运行时文件保存在 [开场画目录](../public/assets/entry/)，由主页面的入场层加载。入场结束后释放画面节点。变体大小如下，单位为字节。

| 画面 | 文件名主体 | 桌面 | 手机 |
| --- | --- | ---: | ---: |
| 晨光营地 | `morning-clearing` | 266020 | 113934 |
| 雨后溪谷 | `after-rain` | 171284 | 77396 |
| 金色山脊 | `golden-ridge` | 117346 | 55962 |

## 曲面毡布帐篷（2026-11-24）

帐篷本体、重复几何纹带、纤维场与三件陈设均为本轮项目原创程序资产，源文件为 `src/scene/tent/{geometry,material,exterior,props}.ts`，参数位于 `src/content/tent.ts`。运行时替换主营地旧帐篷表现；原 `tent.glb` 保留为历史资产，未修改其字节及来源登记。未增加第三方模型、图案扫描或外部纹理下载。Three.js 几何工具和物理材质沿用原 MIT 软件通知。

纹带采用赭红、靛蓝、暖白、赭黄的阶梯菱形二方连续构成；这是原创纺织品设计，不对应特定部族的传统图案。纹带两种配色各一张 512² RGBA8；纤维高度与粗糙度各一张 256² RGBA8，共 2.5 MiB 原始像素、约 3.33 MiB 含完整 mip 链。两张配色图切换不复制几何。单套外观 8,075 三角形、21 个 Mesh（包含透明门命中面）；两片双层曲布共更新 1,140 个顶点。下沿固定角之间局部内收 0.11、上提 0.08，包边与布面共用曲线；主面下垂参数为局部 0.22，仍保留原支点和入口尺寸。正式渲染还会有已有阴影与室内围护投影的绘制，不能把 Mesh 数当成整帧 draw call。

室外 Resources 和惰性创建的帐内 Resources 分别拥有各自的一套资产，反复进出复用已创建的室内。睡袋、鼓、钵共用同一尺寸与摆放配置，不创建库存物品。三处 `tent:entry-*` 挂点是稳定的局部坐标，可供后续装饰安装。具体检查及限制见 [帐篷 scope](scopes/tent-felt-subspace.md)。

## 林地产物与 HUD 图标 R3

使用内置 ImageGen，以项目已登记的 R1 图标为风格参考生成四张透明母版。由 [裁切工具](../tools/prepare-ui-art-r3.py) 按分格截取、清理浅色半透明边缘、留边并输出 31 个语义图标的 64／128 px PNG。逐文件来源、尺寸、字节和 SHA-256 见 [R3 清单](../public/assets/ui-r3/manifest.json)。R3 为本项目生成式美术，沿用 R1 的工具与显示组件。地图路线、摇杆和原有 Timber UI 的适应性材质继续由其各自逻辑绘制。[范围与制作记录](scopes/ui-art-r3.md)

## 林产实物与补给工位（2026-11-28）

本批采集物、晾筛、压具和木砧为仓库内程序化网格。营地碎柴复用已登记的造型，配方卡复用 R1/R3 的 64／128 px PNG。同属 `branch` 的直枝和弯枝共用枝料图标，来源模型、手中形态和批次尺寸分别保留。未引入第三方下载资产。[林地实物工厂](../src/scene/expedition-goods.ts) · [加工工位](../src/scene/expedition-processing.ts) · [PNG 清单](../public/assets/ui-r3/manifest.json)

三图新增模型组共 38 处、102 份可单独采走的物件。可采几何共 31,912 三角形，计入独立固定果枝和根盘等支撑物共 36,784 三角形；每份可采模型最多 552 三角形。此处统计源头模型，工位、角色、手持实例与阴影绘制按各自场景计算。切图、支撑容差和生产入口见 [本批范围与验证](scopes/forest-gathering-completion.md)。

## 营地近景资产

- 行商车厢使用 [Codels Covered Wagon v1](https://codels.download/models/wagon) 的 CC0 GLB，运行件经 [加工脚本](../tools/prepare-merchant-wagon.mjs) 去除闲置 UV，按原车身和四个独立轮轴合批、焊接重复顶点并调整哑光配色。四轮维持原车轴和接地位置。驴和牵具为项目原创几何，随现有行商事件移动。
- 晾菌架下层摆放 [Codels 瓶子](https://codels.download/models/potion)、[Quaternius 陶罐](https://poly.pizza/m/jhvntkgHU3) 和 [Codels 茶壶](https://codels.download/models/tea-pot) 三件 CC0 陈设。由 [加工脚本](../tools/prepare-camp-vessels.mjs) 去掉发光液、标签、圆点与贴图，合并表面并按架面尺寸和范围校验，共 2,128 三角形、63,404 字节。三件货品只作陈设，随建成晾菌架出现。
- 桥、路牌、储木架与晾菌架的网格为项目原创。桥面同一高程，路牌共用板、木钉和字面，储木架与晾菌架沿用原有锚点、交互与木材湿度规则。

源文件及运行件 SHA-256、许可文件和修改说明统一写入 [运行时资产清单](../public/assets/manifest.json)。模型随场景 Models 加载，重复出现复用模板及共享 GPU 资源。行商继续采用原角色模型，后续风格参照见 [本批记录](scopes/ui-art-r3.md#行商角色)。

## Rainier 地域与远林图集（2026-11-23）

本批采用项目既有程序几何及本轮原创代码。生态资料仅作为汇总事实与形态参考，没有导入第三方树模型、照片、DEM 或逐树样方坐标；来源与数据访问边界见 [生态原型](RAINIER_ECOLOGY.md)。项目原创资产不改标第三方 CC0，Three.js 沿用已登记的 MIT 软件通知。

| 资产 / 状态 | 来源、加工与输出 | 接入与所有权 |
| --- | --- | --- |
| Rainier 树型预设 / 本轮实现 | NPS Rainier 群落与树种说明、Wind River 论文汇总统计；`src/content/rainier-ecology.ts` 中原创配色、比例、权重与确定性密度场 | 外围沿用五个 mesh kind，近景沿用既有经营树；不新增资源、碰撞或持久身份 |
| `rainier-conifer-cluster` / 已交付当前分支，CI 导出及独立 WebGL 校验通过，主营地组合待完成 | `tools/impostors/source.ts` 组合项目自有 `distantTreeGeometry`，源簇 74 三角形；25 视角，默认每帧 128²，输出 1024×512 albedo/alpha 与资产空间 normal 两张 RGBA8 图集。无 mipmap 时合计 4 MiB 是纹理存储估算，非 PNG 下载大小 | 正式文件位于 `public/assets/forest-impostors/`，来自 `rainier-generated-impostor-assets` artifact；JSON 记录尺寸、包围盒、视图、源三角形及源码/图集 hash。`src/scene/impostors/runtime.ts` 加载；默认 `stands` 不加载图集，`farForest=impostor` 比较；批次与图集分别释放 |
| 空气透视 LUT / 本轮运行时生成 | `src/scene/atmosphere-rules.ts` 根据当前量化天气生成 128×2 RGBA16F 消光表，2 KiB；不下载外部天空纹理或预计算数据 | `src/scene/atmosphere-lite.ts` 独占 LUT，接入共享天光和太阳，销毁控制器时释放；不加入资产下载包 |

2026-11-23（America/New_York）核对 [CI run 45303052228](https://github.com/StarObserverPro/home-of-woods/actions/runs/45303052228)，提交 `f3c200ef81e325aeb2a8027e2fbc5703dbf02e25`：`baker/report.json` 为 `passed`，重复烘焙一致，25 帧边缘 alpha 为 0，PNG 保留透明像素 RGB 和部分覆盖的全部 RGBA 字节；albedo/normal 各 35,557 个扩边 texel 在运行时重新加载后仍存在。21 次视角/模式渲染无 shader 错误，释放后回到 0 geometries / 1 texture 的预热基线，保留的一张 `DFG_LUT` 归 renderer 共享 Standard 缓存所有。此为 Chromium / SwiftShader 的实际 WebGL 校验，不是硬件帧率测量。

正式文件从该轮 artifact `14880945916` 原样纳入当前分支：[albedo PNG](../public/assets/forest-impostors/rainier-conifer-cluster-albedo.png) **30,865 B**、[normal PNG](../public/assets/forest-impostors/rainier-conifer-cluster-normal.png) **69,161 B**、[manifest](../public/assets/forest-impostors/rainier-conifer-cluster.json) **8,020 B**。manifest 的 9 份源文件 SHA-256 与两张 PNG 的 SHA-256 已核对；这些是正式游戏资产，独立于临时验收截图。当前分支交付不代表已合并或部署。

烘焙命令、输入限制、透明边缘与线性数据约定见 [工具说明](../tools/impostors/README.md)。本轮主营地步骤尚未完成，当前登记不表示主游戏画面、全气候、手机性能或发布已验收；组合验证及实际限制统一见 [Rainier 渲染实现](RAINIER_RENDERING.md#验证状态)。

## 用户指定的线上林工（2026-12-08）

用户本轮上传“林工.glb”并明确要求线上人物使用它。正式资源为 `public/assets/characters/j01.glb`，保留上传原件的全部字节：3,901,592 B，SHA-256 `03e7d38547888a2361e82e346052687c001d47fa4afd17cf839d06452aeb9e37`。50 骨、`j01.fit/3` 衣装与 19 张内嵌图片沿用原件；运行时表面、靴面拆分、手肩与动作接触继续由已有 J01/Models/Resources 管理。项目使用授权及来源记在 [随构建通知](../public/assets/licenses/J01-User-Supplied.txt)，不改标 CC0。下节四个村民仍保留原开发审阅范围。

已审阅的站、走、跑动作按原字节复制至 `public/assets/characters/j01-locomotion.glb`，236,988 B，SHA-256 `c8561604ad93f8d863e070695b200c16afd9617fdc275ab3fb9d60b0f4f65f9b`。模型与动作绑定签名完全相同；动作数据与 CMU 来源、使用条件见 [动作通知](../public/assets/licenses/J01-CMU-Locomotion.txt)，完整映射和来源保留在 [清单](../public/assets/manifest.json)。正式构建同时包含模型和动作，主营地、林地及当前玩家验收共用这组原件；接线、实际验证及 PR 状态见 [线上林工 scope](scopes/online-worker-integration.md#current-player-contract)。历史本地文件和 KayKit 测量结果不替代正式模型、姿势与尺寸核验。

## NP120 林工与村民本地外观（2026-11-22）

本地林工的动作包 `sources/np120/j01-locomotion.glb` 收录适配 J01 的站立、步行与跑步，仅包含关节轨道及鞋底接触参数。走、跑分别改编自 Carnegie Mellon University Graphics Lab Motion Capture Database 的 02_02 和 09_01 记录，由 NSF EIA-0196217 支持。库方允许在商业产品中使用，禁止直接转售动捕数据或其转换件。开发入口按绑定签名装配动作与本机模型。[CMU 数据库与使用条件](https://mocap.cs.cmu.edu/) · [动作采样、改编与验收](scopes/j01-locomotion-review.md)

林工来自用户提供的 NP120 J01、经审阅的 50 骨净体与版型、两档工衫及新步态。村民为原包四套整模，J01 按独立材料分区调整发色和肤色，J01_02 按 UV 遮罩为露出的皮肤补色。四个村民的 GLB 收录在 `sources/np120/villagers/`，用于开发审阅。爱给网条目 A125449800 标记「原创」，公开分发许可未核实。这段为原本地准入记录；本轮用户上传并指定线上使用的林工另按上节登记，村民仍仅用于开发审阅。 [来源条目](https://www.aigei.com/item/han_you_gransag_22.html) [入场、导出与验证](scopes/np120-character-intake.md)

天气回接采用本项目独立沙盒中已审阅的原创程序雨丝、雪花、局部镜头雨滴、水坑涟漪与材质覆雪。新储木架棚顶和立柱为原木纹、共享几何与材质组成的原创模型，既有 GLB 字节与第三方许可沿用原登记。生产入口为 scene/weather-presentation.ts、weather-particle-seeds.js、environment.ts 与 camp-props.ts，资源归原 Resources owner。强度随机样本与空间坐标独立。当前范围和实机检查见 [天气回接记录](scopes/running-selection-weather.md)。

## 营地邻居资源复用（2026-11-19）

阿榆 `ridge-neighbour` 在 `src/scene/neighbour.ts` 复用当前已准入的 KayKit `visitor.glb`、`motions.glb` 与项目既有 `character-wardrobe.ts` 程序衣帽/背包，不新增第三方模型、动画、贴图或下载素材，原 GLB 字节和 CC0 许可保持原登记；每个角色克隆独立骨架，附件仅替换本实例的材质引用，资源继续由 Models/Resources 管理。实际离线检查及尚未完成的实机画面验收见 [邻居来访 scope](scopes/neighbour-visitors.md)。

## 跑步动作追加（2026-11-06）

现有 HOW-CHARACTERS-1 的免费 KayKit Character Animations 1.1 已准入源件 MovementBasic.glb 增选 Running_A，沿用 public/assets/licenses/KayKit-Animations-1.1-CC0.txt。采用脚本 prepare-character-assets.mjs 重新打包，仅保留实际消费的七段动作。运行时 public/assets/characters/motions.glb 为 203,564 字节，SHA-256 为 2dd813b43abf0203f4fdad58c8721d19f59fc2e2db950293b2f4b737a5168e36。源件 SHA-256 为 11422afd50abf7e8c92ea107e2e0bc94abd38023d6d15f55ad580347efbfa29e。manifest 与角色子清单同步，Models/Resources 沿用原加载和骨架资源所有权。实际步频消费移动位移，采伐止点继续使用原动作。当前运行及验证见 [本轮记录](scopes/running-selection-weather.md)。

## 山谷景观程序资产（2026-11-06）

本项目 R1/R2 沙盒原创程序几何与着色器：四组山体、外坡、河道延伸、五种外景树冠、岸石和路牌。无新增外部网格、贴图、字体下载或采购，不标为第三方 CC0；Three.js 沿用已登记 MIT 许可。主体入口为 `scene/horizon.ts`、`mountain-geometry.js`、`outer-forest.js`、`trail-material.js`、`landscape-props.js`。地形与实例按原世界轴向和比例构建；只作装饰，无新增碰撞、命中或资源身份。修整前后、预算与所有权见 [接入记录](VALLEY_HORIZON_INTEGRATION.md)。

## 营地生活程序资产回接（2026-11-05）

以下代表表现已获用户授权接入本地主体；没有新增下载模型、贴图、字体或许可包，也没有修改原 GLB 字节。本地集成与主线验证分开记录，当前结果见 [CAMP_LIFE_INTEGRATION](CAMP_LIFE_INTEGRATION.md)。

| 对象 | 来源、运行入口与适配 | 资源/状态边界 |
| --- | --- | --- |
| 松果门铃 | 项目原创程序几何及 WebAudio 短木音；`scene/housing-presentation.ts`、`bell-audio.ts`，挂在原木屋真实锚点 | 同一实例装卸；手动响铃解锁声音，卸载关闭 AudioContext |
| 长凳/边桌与工坊引导 | 项目原创 `supported-surface-presentation.ts`、`workshop-assembly-presentation.ts`；共用几何 parts、尺寸缓存与材质，边桌为空碗/板/勺陈设 | 长凳3/边桌4个基础网格批次，实际尺寸入模型；固定陈设不发食物/库存 |
| 书、碗、面包与坐姿 | 原创程序道具；`life-presentation.ts`、`seated-pose.ts`、`characters.ts` 经既有动作驱动适配正式 J01 的真实皮肤和手掌挂点 | 保持正式骨长与资源来源，当前可见皮肤／衣装接触单独验证；不新增人体或动作 GLB |
| 枝扫帚与有限落叶 | 原创 `broom-study.ts` / `broom-presentation.ts`；本体3网格/244三角形、可选叶形线段印记；36叶片为3个实例批次/72三角形 | 共享缓存5种几何；三处有限叶堆不增生资源，原物神谕不复制实例 |
| F100 短谢幕 | 复用原持碗、已建且挂载的汤锅/吊钩、真实附近边桌木勺 | 不召唤缺席器具；有限表现后恢复原 transform，无新增网格/经济结算 |

共享 GPU 资源仍归 Resources/Models；实例装卸撤销模型和命中。稀有度光效与阴影可能增加实际绘制次数，上表是本批基础几何预算。主体原模型许可与通知保持；上述项目原创程序几何不改标第三方 CC0。

2026-11-03 行商 PR #16：NPC 继续采用已经登记并保存 CC0 许可证的 KayKit `visitor.glb` / `motions.glb`，现阶段带篷驴车是 `src/scene/merchant-wagon.ts` 的本地原创程序几何，不包含新增下载资产、贴图或模型；外观参考 [Codels Covered Wagon](https://codels.download/models/wagon)，但没有采用其 GLB，因此不能把参考模型冒称为本项目已集成资源。临时进出运动只消费游戏时钟，不参与物品所有权和交易结算；详见 [行商契约](MERCHANT.md)。

2026-11-02 木屋第一阶段修缮复用下表已有的原创 `cabin.glb`：`scene/cabin-repair.ts` 克隆两块屋顶板和两根门边支撑，保留原几何、材质、倒角及比例。源 GLB 字节不变，不新增第三方下载；共享资源仍由 Models 所有者释放。`scene/selection-marker.ts` 是原创四段细线提示，无贴图；篝火仅修改既有锚点。准入及实机范围见 [营地交互](CAMP_INTERACTIONS.md)。

对应 HOW-BASELINE-1.0；准入规则见 [ASSET_PIPELINE](ASSET_PIPELINE.md)，工作清单见 [ART_HUD](ART_HUD.md)。

**R4 / HOW-CHARACTERS-1 当时记录：基础场景、两项采集及角色已接入本地实现分支，当时 10 个运行模型、manifest 登记 11 个 GLB，原 ranger 归档。当前资产集合以运行时 manifest 和后续各批登记为准。** PR合并和发布另行记录；旧PR #1资产不因历史存在而准入。

## R5d 场景回接（2026-10-30）

沿用用户审看通过的 R5 程序网格/着色器与自绘神谕纹理，新增焦木端头、灰环和不规则碎面；均为本项目原创，不冒称第三方 CC0。没有新增下载、生成服务或付费资产。倒影使用已锁定 Three.js 0.186.1 的 MIT Reflector，通知继续随 public 分发；现有十个运行模型及许可不变。

运行入口为 scene/creek、camp-props、fire、altar、stone-foundation，以及 world 的闭合网格、切边和碎面。倒影单目标 512²/256²，每 3/4 帧有界更新，不重复阴影；火焰 2,808 三角形，祭坛上部 2,910 三角形、一张 512×640 状态文字纹理。文字使用系统字体，不分发字体文件。地形 19,896 三角形、166 个碎面插点，崖顶边固定，背面实际封闭。道具有稳定身份、拾取与碰撞，资源归原 owner。准入指纹、旧合成存档、修整和验证见 [场景记录](../evidence/scene-r5/README.md)。

## 条目格式

后续每个实际采用的资源填写以下字段；同一资源包可共用授权信息，但每个运行时产物必须可定位。首次实际接入同步建立机器可读 manifest，字段语义与本表一致。

| 字段 | 内容 |
| --- | --- |
| asset_id / batch_id | 稳定 ID、所属可见功能批次与 M0/M1/M2 |
| role / status | 设计参考或运行时；candidate / licensed / adapted / integrated / verified / rejected |
| source | 作者/供应方、具体资源页、包名、版本、取得日期、原文件校验值 |
| license | 具体许可名称/版本、证据文件、修改/公开入库/发布条件、所需署名与通知 |
| generated | 若适用：工具/模型版本、输入来源、简要生成信息、适用输出条件与核验日期；不写账号/密钥 |
| source_parts | 使用的模型、纹理、动画；未使用部分不打包 |
| adaptation | 比例/轴向/枢轴、轮廓/材质/色板、UV、动画/碰撞/LOD等修改摘要 |
| export | 工具版本/设置、产物格式、路径、校验值与可复现步骤 |
| integration | content ID、加载/缓存入口、实体/状态映射、碰撞/命中与释放责任 |
| evidence | 审查提交、固定场景截图、操作/性能/释放结果和实际未测项 |

状态规则：许可未明不得标 licensed；仅有截图不得标 integrated；未测性能不能标性能通过。设计稿的通过状态只针对设计参考，不升级为运行时资产验收。

## HOW-CHARACTERS-1（2026-10-30）

用户授权修正止点后回接；本地实现分支已接入，未开新 PR、合并或部署。来自 Kay Lousberg 官方免费包 [Adventurers 2.0](https://kaylousberg.itch.io/kaykit-adventurers) 的 Rogue 及 [Character Animations 1.1](https://kaylousberg.itch.io/kaykit-character-animations)。两个包随附 CC0，具体许可分别保存于 `public/assets/licenses/KayKit-Adventurers-2.0-CC0.txt`、`KayKit-Animations-1.1-CC0.txt`，允许修改、游戏使用和公开再分发；保留作者及修改记录。免费包已核验，不包含付费扩展或工具账号输出。

| 资产 | 原件、修整与规格 | 运行入口 |
| --- | --- | --- |
| how-character-player / visitor | 同一 Rogue 源，移除披风、黑发黑眉，眉眼/高光小幅重绘；玩家苔绿、访客赭红。每个 6,418 顶点、7,574 三角、23 骨、1 蒙皮网格/材质；GLB 447,308 / 447,476 字节 | public/assets/characters/player.glb、visitor.glb；前者保留为动作驱动与历史来源，后者用于 NPC；当前玩家另用正式 J01 |
| how-character-motions | General、MovementBasic、CombatMelee、Simulation 中选用 Idle_A、Walking_A、Running_A、PickUp、Waving、Melee_2H_Attack_Slice / Chop，移除演示人体网格；203,564 字节 | public/assets/characters/motions.glb；消费唯一应用时钟，访客仅抽取头/手臂轨道 |
| how-character-axe | 本项目 Blender 原创单刃斧，11,400 字节，非金属风格材质；不同于第三方模型，未标 CC0 | public/assets/characters/axe.glb；两掌挂点约束刚性柄，实际刃面接触检测 |

采用的源文件限于 `sources/kaykit/adventurers/` 和 `sources/kaykit/animations/`，原文件与产物 hash、取得版本、修改、入口在 manifest；未复制整套免费包。`tools/build-characters.py`、`build-character-axe.py` 在独立 Blender 5.2.3 后台进程生成 `art/characters/*.blend` 和 GLB，`prepare-character-assets.mjs` 组装六段动作，`register-character-assets.mjs` 登记规范字节。原 Rogue 图与重绘图保留在编辑源，工程打包图像且移除外部绝对图像路径。

树干接触读取现有真实几何；竖劈承托桩为原创诊断几何。Models/Resources 统一拥有共享几何、材质、图像纹理及克隆后的独立 skeleton；每实例骨纹理一并释放。旧 `m0/ranger.glb` 仅作历史归档，运行角色引用已替换。本轮来源、实际采伐、手机视口与释放结果见 [角色证据](../evidence/characters/README.md)，不沿用旧人物结论。

## R4 原始资产批次

R4 于 2026-10-30 获准回接；下述记录来自当时待审查的实现分支，后续已随 PR #3/#4 合入主线。该批五个 HOW-M0-R3 原创运行 GLB 共 704,240 字节，规范字节与原来源保持；原回接差异与检查见 `evidence/integration/` 的历史记录。当前资产范围与来源由本页其他日期批次和 `public/assets/manifest.json` 接续，不将 R4 的发布状态沿用至今。

## R4 新增表现与参考

| 内容 | 实际来源、输入与运行入口 | 权利与分发边界 |
| --- | --- | --- |
| 林下 / 草甸规划色块 | 本轮原创分区与色板；src/content/biomes.ts、src/scene/ground-material.ts。5 个林下区、3 个清空区，程序方格色块结合原路径、河道与法线；无新增图像纹理 | 项目原创代码和参数，不冒标 CC0；分区不是实时树木状态或现实生态数据 |
| PNW 风格雪山 | 当前 R2 由 src/scene/mountain-geometry.js 与 horizon.ts 生成四组固定山体，保留冰斗/刃脊及岩雪面色，替换原 R5d 六组轮廓；形态知识参考 [NPS 冰川说明](https://www.nps.gov/mora/learn/nature/mount-rainier-glaciers.htm)、[NPS 地质说明](https://www.nps.gov/mora/learn/nature/geologicformations.htm) 和 [USGS 冰川地形说明](https://www.usgs.gov/volcanoes/mount-rainier/science/glaciers-help-shape-mount-rainier) | PNW 为美术方向，没有下载/分发网页图像、真实山岳 DEM 或摄影纹理，不声称具名实景复原；远山不承担可玩地表或碰撞事实 |
| 程序河水 | src/scene/environment.ts 中 createRiverAppearance，替换原河面材质，加入深浅/岸沫/流纹/法线变化；无新增水面网格或纹理 | 本轮原创 shader；保留 R3 world 河道和水面高程，不把颜色变化当作水深或水文模拟 |
| 斧头 / 树桩 / 木屑 | src/scene/forestry-presentation.ts 中原创七边柄、倒角斧头、树桩/年轮和固定池 18 片木屑；倒树与幼树复用既有原创 GLB | 运行时生成的共享几何与非金属材质，由 Resources 所有者释放；表现只消费 domain 状态，不结算奖励。稳定树位保留，后代身份在 state 中登记 |
| 透明 HUD | src/ui/App.tsx、src/ui/style.css；本轮整理现有 UI、SVG 符号、文字阴影、透明地图和工具组，无新增字体或图标包 | 项目代码内的原生 DOM/CSS/SVG；不包含 Sky Porch UI 或业务逻辑 |
| Sky 天空 / PMREM | 已锁定的 Three.js 0.186.1：three/addons/objects/Sky.js 与 PMREMGenerator；动态云和固定白昼天空、一次生成的 128 尺寸环境图 | Three.js 为 MIT，版权与条件见依赖 LICENSE，并由锁文件约束版本；属于软件依赖，不是 CC0 美术资源。发布时保留依赖版权与许可要求 |
| Sky Porch 天光 / 薄雾参考 | 用户明确指认的自有站 [Sky Porch](https://sky-porch.starobserverpro.chatgpt.site)；本轮以 Sites 核对 owner、v35。公开源为 atmosphere.js?v=20261018-sunset2、evening-sky.js?v=20261018-sunset2、app.js?v=20261018-enrich4。当前仅按本山谷改写白昼天光及高度衰减近地薄雾方法 | 未发现站点许可声明，不写成 CC0、公共领域或第三方授权。原始 JS 只读抓取在 art/reference/sky-porch/，不进入候选包；站点业务、其他资产和私有资料不迁移。Three Sky 的 MIT 与该参考站的来源边界分别登记 |

新增程序参数集中在 content；R4 从 public/assets/m0/ 读取原五个 GLB，采集支线另加载 public/assets/gathering/ 的两个 GLB。Sky Porch 抓取与 R3 API 回执同属本地参考材料，不是运行依赖，也不是白名单回接资产。天空云相位、水流与林业表现消费唯一 app 循环；共享资源释放、真实浏览器 shader 和最终场景成本应在当前组合版本检查，不能引用 R3 成绩宣称 R4 通过。

## 延用的 R3 模型与地表追踪

本节为原 R3 五模型的历史登记。采集批次新增如下两项，不改变原模型来源。

| 资产 | 来源、权利与修整 | 运行入口 |
| --- | --- | --- |
| how-gathering-branches（9,536 字节） | Kenney Nature Kit 2.1 / campfire_logs.glb；CC0，允许修改、游戏使用和公开分发；居中落地，1.9×0.32×1.25，暖木色、粗糙度 .68、金属度 0、保留拓扑 | public/assets/gathering/branches.glb；gathering-presentation / interaction-registry |
| how-gathering-mushrooms（15,272 字节） | 同包 mushroom_tanGroup.glb；同一 CC0，居中落地，1.5×0.95×1.25，奶油柄/赭色菌盖、粗糙度 .68、金属度 0、保留拓扑 | public/assets/gathering/mushrooms.glb；同一加载和命中流程 |

2026-10-30 重新核对[官方资产页](https://kenney.nl/assets/nature-kit)与随包 [CC0 许可](../public/assets/licenses/Kenney-Nature-Kit-CC0.txt)；原包 SHA-256 为 fa7974a0d342bfe63c38664ba9f8ec1a4aab8ea25f099bdc56870e33588c4d9d，只把采用的两个部件保存在 sources/kenney。加工脚本 tools/build-gathering-assets.mjs 使用锁定 Three.js 的 glTF 解析、bounds 和线性色彩变换，不修改既有 Blender 工程，不将第三方网格改标项目原创。前后尺寸/hash 在 [asset-normalization](https://github.com/StarObserverPro/home-of-woods/blob/5911ac2fdf3ca25615a8292180207ef3ead9f758/evidence/gathering/asset-normalization.json)，完整来源和加载/释放入口沿用 manifest。默认不阻挡行走，独立命中，共享资源由 Models/Resources 释放。本批实现/验证边界见[采集证据](../evidence/gathering/README.md)。

以下保留原批次来源、修改和规范字节。五个 GLB 均为 R3 定制模型；项目没有因此取得第三方资源的额外权利，也没有将生成稿或定制模型标为 CC0。

| 资产 | 本版修整 | 文件 / 字节 | 许可与输入 |
| --- | --- | --- | --- |
| 针叶树 | 三层八边圆润树冠、短粗干、非金属暖绿；远景同轮廓简化 | public/assets/m0/pine.glb / 86,536 | 本轮原创网格；MJ R3 作为视觉指导，无图片像素或第三方网格嵌入 |
| 阔叶树 / 巨木 | 六团圆润树冠、粗分枝；巨木保持独立地标身份 | public/assets/m0/broadleaf.glb / 56,516 | 本轮原创网格；MJ R3 作为视觉指导 |
| 破屋 | 厚木墙、凹入门窗、缺失屋板与外露粗屋架；独立占地 | public/assets/m0/cabin.glb / 360,284 | 本轮原创；按 R3 更新色板、屋顶与显示比例 |
| 帐篷 | 厚 A 型布面、支架、地垫；独立根与占地 | public/assets/m0/tent.glb / 78,128 | 本轮原创；按需求及 R3 统一比例、奶油色材料 |
| 基础人物 | 大头短肢、背包、围巾；四个独立肢体轴供步行动作 | public/assets/m0/ranger.glb / 122,776 | 按项目需求原创，无第三方模型或角色参考输入 |

完整 SHA-256、加工入口、输入类型、运行入口在 public/assets/manifest.json。src/content/valley-r3.json 另登记为 worldSource：154,825 字节，SHA-256 9c273840effff74647f950e3ef914a1f46129bafe42fe1b9f8979fa67ee3913f。它是原创生成参考的地面标注加人工地形修整，未冒称现实测量或 CC0 数据。

## 选型与源文件

曾下载并试用 Kenney Nature Kit 2.1 中 tree_pineRoundC、tree_oak，具体包 License.txt 为 CC0。几何轮廓与本轮确认的圆润成团方向不符，R3 改为针对性定制；原候选位于 sources/kenney/，旧适配结果位于 archive-technical-r1/。这两棵候选没有进入本版运行时。原包与CC0许可只留在设计归档，不作为本PR运行资产复制。

Blender 5.2.3 LTS，独立 factory-startup 后台进程。tools/build-assets.py 导出 Y-up GLB，使用嵌入资源、不透明非金属材质；art/woodland-m0.blend 仅写本沙盒场景，五个模型在编辑源中分列放置。源场景只包含本项目对象。

重新导出可产生等价三角形的索引顺序差异和约 5.96e-8 的浮点尾数差异。已比较顶点属性、JSON 与有向三角形集合；本分支保留已审查的规范 GLB 字节，运行产物始终按 manifest 核对。地表数据重建则已验证字节级 hash 一致。

## 运行与验证入口

模型读取 / 合批：src/scene/models.ts。初始位置和碰撞：src/world/layout.ts；林业状态与成长后的碰撞：src/domain/forestry.ts。统一地表：src/world/surface.ts。组合、拾取与遮挡：src/scene/create-scene.ts。共享资源：src/scene/resources.ts。app/runtime-loop 是唯一帧调度者，app/runtime 持有唯一状态。R4 场景表现入口见上表，合同见 [docs/forestry-r4.md](forestry-r4.md)、[docs/hud-r4.md](hud-r4.md)。

verify:assets 检查实际 GLB hash、大小、嵌入资源、非金属材质和人物肢体轴，同时检查地表 hash、完整网格及有限高程。世界行为测试检查固定树位、落地插值、可达路径、建筑 / 树干 / 水岸 / 边界碰撞。R4 的 forestry / forestry-presentation 测试覆盖保护、距离、额度、单次结算、换代、真实 GLB 倾倒与树桩拾取；environment 测试覆盖实际几何预算、确定性、模块资源释放和河面事实保留。测试不代替浏览器最终视觉与性能，实机范围见 ../VERIFICATION.md。

R3概念方向得到认可，R4已获明确回接与准备实现PR的授权；代码和资产现位于实现分支。回接授权不替代后续视觉审查、PR合并或部署批准。

## 输出权利与软件通知核验（2026-10-30）

Midjourney母版来自本任务原创提示词和局部编辑，没有使用他人放大图或私人参考。核对[官方条款第4节](https://docs.midjourney.com/hc/en-us/articles/32083055291277-Terms-of-Service)（生效日2026-05-27）：生成者的输出权利仍受第三方权利与条款条件约束；年收入超过100万美元的公司或其员工须满足Pro/Mega条件。本登记不把生成稿写成CC0，也不公开账号或订阅标识。五个GLB是独立制作的项目网格，没有嵌入概念图像素。

地表输入来自本任务通过官方Atlas CLI/API产生的配对RGBD，再作人工标注和玩法修整。核对[World Labs条款3.3节](https://www.worldlabs.ai/terms-of-service)（更新日2026-01-21）：付费输出与API输出权利分别见3.3(b)/(d)，免费网页账户输出受3.3(a)限制，不混作同一授权。本批记录的工具链为官方API链路，不包含原始整景输出、账号回执或服务代码；来源署名保留为World Labs Atlas。

Three、React、ReactDOM、Scheduler的完整MIT版权与许可文字随[公开构建通知](../public/third-party-notices.txt)分发。Sky Porch仅参考用户自有站的天光/薄雾方法，未复制源站JS或业务，未声明其为CC0。

## 仓库与树种物产的表现复用

本轮继续使用 how-gathering-branches / how-gathering-mushrooms 原始规范字节及已核验许可，未新增第三方素材。树种配置只改变按宿主的地面位置、圈半径、簇数、缩放和朝向；10 个资源池通过 38 个挂点、4 个实例绘制批次呈现。批次借用缓存几何/材质，由同一 Resources owner 释放。仓库图标由 ui/Warehouse.tsx 内原生 SVG 绘制，不含新字体、图标包或生成图片。来源变化、命中、卸载和画面证据见 [本轮验证](../evidence/warehouse-tree-resources/README.md)。

## 五动作接入

继续使用已登记 KayKit、项目树、枝束与蘑菇原始 GLB，未新增第三方素材。src/scene/actions 从已接受沙盒抽取原创程序动作和下部树干/断面网格，不标为 CC0。主资源 SHA 不变；中等树静态合批与动态断口共用构造，原始共享资产不被修改或由动作适配器释放。来源详情见原登记；本轮行为与画面见 [集成证据](../evidence/action-wood/README.md)。

## 树形与林下生产资产
本批为项目原创程序网格，来源为本仓库树形/林下沙盒的已认可版本，不标记为第三方 CC0。生产入口 `scene/forest-shapes.js`、`scene/understory-geometry.js`、`scene/understory.js`；适配包含枝干合并、低段裁切、远景细分、共享缓存、地表与遮罩筛选。无外部下载或新增贴图。树实例身份仍为 world 固定树位，地被为不可采集装饰。几何/材质/实例释放归 Resources；动作临时对象归既有 forestry owner。旧 GLB 留作历史许可与验证材料，新树入口不消费其轮廓。预算与证据见 [回接记录](FOREST_INTEGRATION.md)。

## 最终动物素材

四种运行模型及来源统一见 [最终动物接入](WILDLIFE_GUIDE.md) 与 `public/assets/manifest.json`：Gobkit CC0 松鼠、Vuena / Popyca CC0 小狐狸、Quaternius CC0 雄鹿、项目原创 1908 三角形／21 关节北美山羊。小狐狸在 2026-11-24 替换原 Gobkit 野兔，继续使用已避开 Woodcraft 碰撞区的营地和步道锚点；松鼠、雄鹿与山羊的运行 GLB 字节不变。旧野兔的来源原件与许可保留供追溯，`public/assets/wildlife/hare.glb` 不再分发；Gobkit 重建脚本只生成松鼠。


2026-11-03「家宅平安」第一批外部装配件由 `src/scene/camp-exteriors.ts` 使用本仓库原创低多边形几何生成（帐篷布面局部复用已登记 `tent.glb` 网格）；不接入外部资产、下载或贴图，不冒标 CC0。新建几何和材质均由 `Resources` 释放，只有顶层 12 个部件状态属于既有营地设施，来源/装配范围见 [家宅平安](CAMP_EXTERIORS.md)。

## HOW-WARDROBE-1（2026-11-04，基础实现候选）

本分支未下载、复制或重贴图库外服装资产；`src/scene/wardrobe-visual.ts` 为新编写的基础程序几何（软檐帽、背包、手套、领巾），依附现有 KayKit 23 骨 `head/chest/handslotl/handslotr`，共享几何材质由 `Resources` 回收。`src/content/wardrobe.ts` 的 78 条为设计版型清单（`design-only`、`meshAssetId=null`），**不是 78 个已可使用的源 GLB**。现有单蒙皮角色的衣裤鞋及腰带尚未独立换网格；不能将该阶段列为整套换装美术验收。后续来源、适配和准入见 [玩家衣柜基础](PLAYER_WARDROBE.md)。

## HOW-UI-ART-R1（2026-11-05，用户批准采用）

来源是本轮内置 imagegen 生成的森林生活图标及界面母版；后续母版只以第一张生成图作风格参考，无外部参考图片、图标包或字体输入。生成图不标为 CC0。用户审阅风格后要求增加细分，随后明确要求将这些图标用于现有菜单。

采用 79 个语义图标的 64／128 px PNG 和 1 张空白物品格，共 159 个 PNG，约 2.35 MiB；逐文件路径、字节数、SHA256 与母版批次记录在 `public/assets/ui-r1/manifest.json`。母版、实际提示词、透明修订及裁切元数据保留在本地独立设计沙盒 `sandbox/ui-art-r1/`，不随本生产合批提供；当时的预览检查保留为[历史记录](history/ui-art-r1-2026-11-05/VERIFICATION.md)。加工包括透明底噪清理、按透明间隙校正裁切、留边及尺寸重采样，无第三方许可证改写。

接入入口为 `src/ui/GameIcon.tsx`、`art-icons.ts` 和 `menu-art.css`，用于常驻工具、仓库、随身、行商、图纸、衣柜、木作与营地日用品。等级色仍由既有物品规则控制，图标本身不新增物品、树种材料账本或等级规则。只采用小尺寸图标和空格皮肤，母版、512px 插值图及整套候选不进入生产目录。图片由浏览器按菜单实际出现加载，无 Three.js 几何／纹理缓存或场景命中对象；关闭菜单后 DOM 释放，原图缓存由浏览器管理。

[tools/prepare-ui-art.mjs](../tools/prepare-ui-art.mjs) 是可选的本地取用工具，需要另有本地设计母版所派生的 `sandbox/ui-art-r1/manifest.json` 和对应 PNG 导出物；这些输入不在本生产包内。构建和 CI 直接使用已提交的正式 PNG 与 manifest，不依赖或自动运行该工具。`verify:assets` 已增加 UI 文件的路径、哈希、PNG 头和尺寸校验。实际游戏菜单操作与手机视口结果见 [接入 scope](scopes/menu-clarity-art-r1.md)。

## 木料区碎柴代理（2026-11-05）

碎柴投放复用 `scene/woodcraft-presentation.ts` 的项目原创九边形圆柱几何和木色共享材质，`domain/woodcraft.woodShape` 将其限制为长 0.4、半径 0.07 的玩具比例短料。Rapier 读取同一尺寸生成凸包，不复制第三方模型或贴图，不改燃料物品身份；几何/材质由既有 Resources 释放，刚体由局部物理岛 owner 释放。每岛仍限 32 件、碎柴每件一个凸包；专项验证及实际画面范围见 [取放与晾晒 scope](scopes/material-storage-drying-fix.md)。

## HOW-UI-RUSTIC-R2（2026-11-06）

`public/assets/ui-r2/wood-bark.svg`、`wood-bark-horizontal.svg`、`wood-split.svg`：本项目本轮自绘 SVG，来自用户已确认的独立 UI 样稿，允许随本项目源代码修改、分发；不标注为第三方 CC0。无外部字体、下载链接或第三方图像嵌入。仅用于 UI 边框、标题与按钮背景，无碰撞、动画、场景资源或物品身份。图标仍使用 R1 已登记资产。

## 2026-11-06 碎柴与可采枝杈程序表现

- 来源：本项目新增程序几何；未下载新的第三方图片或模型，不将项目生成物标作 CC0。
- 碎柴：`src/content/scrap-shape.ts` 为可见/碰撞共用顶点；`src/scene/scrap-geometry.ts` 生成短断口、劈裂面和地面小堆。入口为 woodcraft / gathering / haul / characters 表现，几何与材质归 Resources 缓存释放。
- 枝杈：`src/scene/branch-attachment.ts` 生成渐细分叉枝，读取现有树模型枝段元数据并消费 action-tree 的实际变换；宿主树侧枝和可采枝条共享连接位置。旧 branches GLB 仍用于原有其他道具，不改变其来源/许可。
- 初期淡木纹预览的 256×256 原创颜色图集保留在项目外独立沙盒；正式游戏采用下节的函数木纹。所用 Three.js 库保留 MIT 许可。
- 本轮规格与实际验证：[范围记录](scopes/wood-materials-and-grain-preview.md)。

### 本地原创函数木纹（2026-11-06）

`src/scene/wood-grain.ts` / `src/content/wood-grain.ts` 为本项目原创程序化表面，由已批准 R2 独立试样公式接入；不包含第三方图片、生成式图片或新增下载资产，不标记为第三方 CC0。原木树皮/切面、加工木件顺纹共享材质与坐标约定， Resources 统一释放。接入、预算和视觉验证见 [记录](scopes/woodgrain-mainline.md)。

## HOW-CABIN-INTERIOR-1 · 独立内装审计（2026-11-12）

本批用于 [木屋内装展台](scopes/cabin-interior-audit.md)，正常游戏不自动获得家具。采用作者 Kay Lousberg 的 [官方 Furniture Bits 1.0 仓库](https://github.com/KayKit-Game-Assets/KayKit-Furniture-Bits-1.0)，固定提交 `96d5930a8dbdb363409bbc2d3341718b00e17c9c`；[作者资产页](https://kaylousberg.itch.io/furniture-bits)与随包许可均明确为 CC0。只取公开免费版本，不含付费 Extra/Source 部件。确切原件和许可见 [来源记录](../sources/kaykit/furniture-bits/README.md)，运行时许可随 `public/assets/cabin-interior/KayKit-Furniture-Bits-1.0-CC0.txt` 分发。

| 运行时文件 | 采用源件 | 三角形 / 字节 | 修整与用途 |
| --- | --- | --- | --- |
| `bed.glb` | `bed_single_B` | 534 / 26,796 | 床以底面中心落地，实际枕头/毯子接触高度独立于床头高度 |
| `table.glb` | `table_medium` | 168 / 10,736 | 按物品目录缩放，桌面 Y=1.02；提灯与碗是独立支撑子件 |
| `stool.glb` | `chair_stool_wood` | 216 / 12,320 | 凳面 Y=0.58，坐姿与安全接近点由空间目录定义 |
| `wall-shelf.glb` | `shelf_B_large` | 212 / 11,588 | 三层采用源架板，配项目原创立柱；上层可用面 Y=1.75、背唇最高1.9 |
| `rug.glb` | `rug_rectangle_stripes_A` | 68 / 4,136 | 编织条纹外观；薄层地面装饰，不阻挡导航 |

五件网格合计1,198三角形，配一张未修改的1024²渐变图集 `furniture-atlas.png`（15,605字节），运行文件合计81,181字节（不含清单/许可）。图集 SHA-256：`de62db37a80d1801c3d9eb674890ae04b04469e0c149481a51fa250562c628dc`。逐原件/产物 SHA-256、尺寸、字节数和改动摘要在 [资源清单](../public/assets/cabin-interior/manifest.json)。[重建脚本](../tools/prepare-cabin-assets.mjs)只无损重打包GLB并共享本地纹理；源顶点、法线、UV和PNG保持原始字节。运行时材质将蓝布区域映射为森林绿并轻调木色，不修改原作者图集，也不把改色产物冒称原创或改变原许可。

木箱、铁炉、提灯、厚壁木碗与盆栽为本项目程序几何，入口为 `sandbox/cabin-interior/src/scene/furniture.ts`，不标CC0。木箱有真实内腔与独立箱盖；炉体有真实炉膛、厚门框和空心烟管；提灯只消费点亮状态、不私自创建光源；木碗连续旋转截面包含内壁；盆栽叶片明确为双面薄植物表面。木箱/架框/木碗复用已登记的原项目函数木纹。本家具模块采用 Three.js 的 MIT 库模块与项目原创拼装逻辑，未复制第三方 skills 的实现文件。

`loadFurnitureAssets(Resources)`一次载入五件模板，一张图集被共享；实例移除不释放共用几何和材质，全部资源由展台的 Resources 所有者卸载时释放。纹理释放之外，加载器产生的 ImageBitmap 按对象身份去重，随同一资源 owner 调用 `close()`，不提前关闭仍在使用的共享图像。内容、支撑面、摆放/开合状态由展台 domain 唯一管理；场景不烘焙独立提灯、碗或绿植的副本。

[独立资产检查](../tools/verify-cabin-assets.mjs)校验五件原始 glTF/二进制、运行时 GLB、未修改的 PNG 以及来源/分发两份完整 CC0 通知的 SHA-256，并检查 GLB 结构、共享本地图集、原始网格二进制与 accessor 不变；许可 SHA 同存 manifest。该命令已在本轮资产上执行通过。构建、实机画面与连续交互的真实结果见本轮 scope；资产完整性检查本身不构成视觉通过声明。

围护采用 Scott Sun 的 [Threejs-Awesome-Graphics-Agent-Skills](https://github.com/scottstts/Threejs-Awesome-Graphics-Agent-Skills) 中 `threejs-procedural-geometry` 附带的完整 `geometry-quality-kit`（6 个 JS 模块，MIT，Copyright 2026 Scott Sun），来自 2026-11-12 的已安装 skill 快照。工具文件与许可保存在[共享几何目录](../src/scene/cabin/geometry-quality-kit/README.md)。本项目用 `panelWithHoles` / `cleanMesh` / `toGeometry` 生成有实际门窗洞的厚墙，并运行 `auditMeshData` 检查闭合拓扑。营地内景和展台共用围护生成器，各自提供墙面与开口数据。营地壁灯为原创程序几何，屋顶遮光沿用原屋 GLB 和修缮板。

## 程序树皮与可采树杈（PR23/28/33 整合）

采用 PR23 原创 `scene/bark-surface.ts` 的固定周期颜色/法线生成（2×128²），由 Models/Resources 统一拥有；静态近树与动作树借用同一对贴图，树冠由显式 `barkWeight` 排除，远景景观树继续不挂图。采集枝杈保留 PR28 的真实 composed 木质接点和渐细分叉形体，`harvest-branches.ts` 仅提供共享树皮材质，拾取直接复用可见几何与变换。PR23 较早的固定低树干挂点及五段叉枝被该单一接点方案取代；地面碎柴保留 PR28 函数木纹和 PR33 深浅色阶，不恢复旧柴堆模型。无新第三方素材，不标 CC0。此前独立 PR23 的审计数字仍属历史版本，组合状态以本次集成验证为准。

## 东岸林地与跨溪木桥（2026-11-05）

| 内容 | 来源与修改 | 运行时与所有者 |
| --- | --- | --- |
| 跨溪木桥 | 项目原创程序几何；木梁、铺板、栏杆和桥头牌沿既有玩具木色绘制，无外部资源下载，不改标 CC0。桥板顶面消费同一桥面高程；静态梁按材质合并为两批。 | src/scene/creek-bridge.ts；建成主体 3 批绘制，桥头牌和未建桩另计。几何/材质/牌面纹理由 Resources 统一释放，点击注册由适配器撤销。 |
| 东岸林相与采集 | 复用已准入地形、8 类树形、林下与 Kenney 采集物产；从既有固定景观树位开放东岸经营，不重抽原身份或坐标。桥头保留 R2 原两处树位调整；按实际桥廊仅额外隐藏 1 棵造景树（tree-slot-17-19），身份不重抽，不保留隐藏碰撞或命中注册。 | 原 Models / Resources 缓存；source、slot、individual 分开，区块卸载不改资源池或库存。 |
| 林区远近表现 | 原创区块管理，近处 Mesh、远处共享实例；按可见数量压缩批次，保留受保护巨木作地标。 | src/scene/streamed-forest.ts；原 scene 主循环驱动，反复往返不重复缓存共享形态。 |

实际构建、图像、手机布局与绘制量记录归 [WORLD_EXPANSION](WORLD_EXPANSION.md)。截图存临时验证目录，不入当前源码树。


## Timber UI 1（2026-11-13）

`src/ui/timber/surface.ts` 为本项目独立编写的程序化SVG表面：纵剖、横截、树皮、刨花和凹槽。输入为语义、尺寸和seed，无摄影贴图、外部图片、字体或第三方生成代码。生成器和运行时缓存负责派生资源，不产生需要逐张登记的图片文件；正式交付为源码。保留原R1图标授权与来源不变。旧R2木纹资源保留历史引用，当前活跃UI不再拉伸它们。外部设计研究仅借方法，来源与Saltline镜像许可边界见 [研究记录](UI_DESIGN_REFERENCES.md)。

## 旧化薄木界面（2026-11-28）

内置 ImageGen 参照本项目已审阅的营地 HUD 试稿，生成一张灰褐横纹母版。叶片按小尺寸界面标记单独生成，保留透明底。生成与修整均用于本项目，素材按项目生成式美术登记。

| 素材 | 修整与规格 | 用途 |
| --- | --- | --- |
| [横向木纹](../src/ui/timber/materials/grain-horizontal.jpg) | 从 1536×1024 母版截取 1536×256 木纹带，JPEG 41,731 字节 | 按钮与当前页签 |
| [纵向木纹](../src/ui/timber/materials/grain-vertical.jpg) | 同一纹理旋转 90 度，256×1536，JPEG 39,686 字节 | 窄竖件 |
| [选中叶片](../src/ui/timber/materials/selected-leaf.png) | 从 1254×1254 母版沿透明区裁切并缩为 40×40，PNG 2,428 字节 | 13 CSS px 视觉标记 |

[共享主题](../src/ui/timber/theme.css) 引用三项素材，浏览器按实际使用加载。木作单文件把纹理和叶片随同主题内联。相关画面与验收见 [旧化薄木范围](scopes/weathered-timber-ui.md)。

## 三类林地代表样区（2026-11-19）

本轮新增内容为项目原创程序几何与林地布局，复用部分继续保留上文既有来源及许可；没有新增外部模型包、摄影纹理或许可证声明。入口与实现边界见 [林地说明](FOREST_EXPEDITIONS.md)。

| 内容 | 来源、修整与用途 | 运行入口与所有者 |
| --- | --- | --- |
| 十六种树/灌木形态 | 红杉式巨木、铁杉、云杉、冷杉、松、侧柏式针叶树、栎、枫、山毛榉、桦、杨、榆、白蜡、榛丛、果丛与唐棣；本项目程序几何。松、云杉、冷杉、栎、桦、杨、榆借用既有 `forest-shapes.js` 的冠形与枝级，其余形态补充同一块面、枝干和色板语言；没有逐片树叶或外部叶卡。 | `scene/expedition-vegetation.ts`、`expedition-vegetation-geometry.ts`；固定变体、干根与冠层分离、实例批次和冠层遮挡权重由植被所有者管理；原点在树干落地点，+Y 向上，世界高度来自布局。 |
| 八种林下地物 | 倒木、育苗倒木、翻起根盘、横枝苔帘、蕨、苔石、灌丛、旧树桩；本项目程序生成。倒木端面、幼苗根与承托枝为可见几何，奖励仍由独立资源来源管理。 | `scene/expedition-vegetation-features.ts`；尺寸与稳定变体由调用者传入，共享几何/材质通过植被及场景 `Resources` 释放。 |
| 林果与木生菌 | 唐棣果、红莓、蓝果、带苞坚果、平菇、硫磺菌与木耳使用本仓库程序网格，参考出处见林地说明。 | `scene/expedition-produce.ts`，单点果菌合为一份网格，统一材质与场景生命周期。 |
| 当前玩家与动作 | 正式 `public/assets/characters/j01.glb`、`j01-locomotion.glb`；来源与授权见上方线上林工登记。旧 `player.glb`、`motions.glb` 继续承担动作重定向驱动，保留原 CC0 通知。 | `scene/expedition-actor.ts`；实际正式 owner 决定模型变换，待机、行走、跑步与拾取由宿主时钟驱动，骨架与资源归场景 owner。 |
| 菌簇与枝料复用 | 沿用已登记 `public/assets/gathering/mushrooms.glb`、`branches.glb`，源为 Kenney Nature Kit 2.1 的既有修整产物；只在样区按用途缩放/摆放，不把第三方网格改标为原创。 | `expedition-actor.ts` 加载模板，`forest-expedition-scene.ts` 克隆并与稳定来源 ID 关联；原资源与许可文件不变。 |
| 树皮与界面复用 | 沿用项目原创 `bark-surface.ts` 的共享颜色/法线纹理及 `ui/timber/` 的程序木质表面。树干与树冠材质分开，不增加按树生成的外部贴图组。 | 植被所有者释放树皮资源；`sandbox/forest-expedition/main.tsx` 唯一挂载、卸载 Timber 主题，React 窗口只消费共用原语。 |

来源参考只涉及生态知识：[NPS Olympic · Temperate Rain Forests](https://www.nps.gov/olym/learn/nature/temperate-rain-forests.htm) 与 [NPS Acadia · Forests](https://www.nps.gov/acad/learn/nature/forests.htm)。三张图是混合虚构生态，不是具名国家公园的完整复刻；未采纳或分发这些网页的照片、地图和其他资产。新增源码不统称为 CC0，既有第三方资产的许可边界不变。

巨木根盘、横枝老枫及育苗倒木的替换尺寸、分件、材质和碰撞要求见 [Blender 精修备忘](FOREST_BLENDER_NOTES.md)。本批构建与几何/行为定向测试通过；当前环境未提供可用 WebGL，尚无真实 3D 画面、着色器或实体手机性能验收结论，最终记录归本轮 scope。

## HOW-WILDLIFE-FOX（2026-11-24）

采用 [Vuena / Popyca 免费 Cute Pets & Wildlife 样本](https://vuena.itch.io/blocky-pets-free)中的狐狸，原件来自[作者公开仓库的锁定提交](https://github.com/Vuena/free-low-poly-animals-cc0/tree/a3944e5e54eb7e1ab2c24744b88a1ae6617e4534)。`sources/vuena/cute-pets/animal_fox.glb`、`LICENSE` 和 `LICENSE.txt` 保留未经修改的源文件与许可；作者的 CC0 范围声明涵盖该免费样本的模型、动画、贴图及修改与再分发，未引入付费完整版。许可原文随 `public/assets/licenses/vuena-cute-pets-CC0.txt` 分发，具体来源和加工契约见[源文件说明](../sources/vuena/cute-pets/README.md)。

| 运行资产 | 规格 |
| --- | --- |
| ID / 文件 | `how-wildlife-fox` / `public/assets/wildlife/fox.glb` |
| 大小 / SHA-256 | 641,856 bytes / `b6e924d63eed35b972720bbd1919c767745ed91205d66ffd7bda6333bc8aaf9d` |
| 几何 / 骨架 | 1 mesh、1 primitive、1 material；4,286 顶点、7,300 三角形、19 关节 |
| 动画 | `idle`、`walk`、`run`，各 56 通道；均无 `Lids.translation` |
| 尺度 / 方向 | `idle` 首帧总高 1.10；共同根居中落地；`+Y` 向上、`+Z` 朝前；场景 `visualScale` 为 1 |
| 离线重建 | `node tools/prepare-fox-asset.mjs`，只使用本地已校验源文件 |

加工只保留原始 LOD0 并移除 LOD1 及不再引用的数据，保留原始蒙皮、粗糙度、两张嵌入纹理和三段所需动作；仅显式设置材质 `metallicFactor=0`，与源 ORM 贴图蓝通道全零时的原非金属外观等效。在共同根节点归一尺度与落地位置。`Lids` 负责原作眼皮覆盖片，三段动画中的位置通道已移除以交由项目表情控制器驱动，其余骨骼通道保留。眼部本身是头部贴图，没有独立眼球或眼球骨骼；视线变化属于项目表现层加工，不作为原作者模型自带功能登记。

内容身份为 `wildlife.fox`／小狐狸，沿用原普通动物的数量上限、草地边缘栖息点、行走和逃离速度，不新增狩猎、喂食或物品产出。加载、表现与回收仍经 `src/scene/models.ts`、`src/scene/wildlife-presentation.ts` 和 `src/scene/resources.ts`。`verify:assets` 独立验证本批文件哈希、来源、嵌入资源、19 关节、单一 mesh、7,300 三角形、三段动画及眼皮位置通道所有权；实际眼部表现、游戏内画面与性能范围见[本轮 scope](scopes/expressive-camp-fox.md)。

## 木作台近景

独立木作台采用 Poly Haven 的 CC0 Handsaw Wood（Konrad Szałankiewicz，2,548 三角面）和 Wood Table（Dimitrios Savva）1k 素材。原始输入、CC0 全文、作者及修改说明见[木作素材来源](../sources/polyhaven/woodworking/README.md)。[规范化脚本](../sandbox/woodworking/tools/prepare-stage-assets.py)生成单文件试玩和 ESM 使用的模型与贴图。木料沿用实际切削几何和项目的木纹着色器，素材处理仅应用到呈现层。

## 烤网与燕麦烤饼（2026-11-28）

燕麦烤饼的网面和手持表现复用原创 `src/scene/oat-flatbread.ts` 的封闭薄饼网格，每个可见位置为一次绘制和 192 个三角形。锅架下的四根斜吊杆与原烤网共用挂载状态，吊杆合批为一次绘制和 96 个三角形，真实接触横梁与网框。饼底由两根网杆承托，吃饼复用坐姿和手部接触，几何与材质由场景 `Resources` 释放。

仓库与用餐目录共用一枚内置 ImageGen 生成图标，色彩与轮廓参考本项目现有餐食图标。生产文件为 `public/assets/ui-r3/icons/oat-flatbread-64.png` 和 `oat-flatbread-128.png`，由 `GameIcon` 加载。源图 SHA-256 为 `dece853255d280d9b7441c30fa2e8870ff00798e37c3b5a7bd01fe417ed64f74`。尺寸处理、生成提示词与实际验证见 [烤网 scope](scopes/grill-oat-flatbread.md)。

烤鲜菌的网面和手持表现共用原创 `src/scene/grilled-mushrooms.ts` 的封闭双菌帽，单个可见位置为一次绘制和 240 个三角形。菌帽底分别落在网杆上，烤色取样现有烹饪进度，持握沿用原有坐姿。几何及各位置的材质由场景 `Resources` 释放。[一轮补给与烤鲜菌](scopes/p3-food-supply.md)

谷物粥与烤鲜菌各有一枚内置 ImageGen 生成的专用图标，火塘的配方、用餐和仓库共用。厚粥用浅色稠面和谷粒辨认，烤鲜菌露出一枚菌帽的放射状菌褶。工具返回两张 1254×1254 透明 PNG，均先缩到 1024×1024，再按统一留边输出 64×64 与 128×128 RGBA PNG。谷物粥源图 SHA-256 为 `4ac38e01288bf2c764ed58317c10c5793db74306dda76a222206a0f4b9ffe11b`，烤鲜菌为 `0bfed152008cf3092dcdf6850352208eb39739e63864425e601f4ee54541b6f3`。[运行产物清单](../public/assets/ui-r3/manifest.json)

## 近身地表程序资产（2026-12-07）

`src/scene/ground-detail-texture.ts` 为本项目新增确定性土石结构数据纹理生成器；固定 seed、世界尺度和通道含义在 `src/content/ground-surfaces.ts`。纹理为程序生成的线性物性场，配色复用既有地景调色，无外部图像输入。`ground-rocks.ts` 的破碎散石和七叶折脊草簇为现有 Three.js 基础几何的程序修整。材质、生成器与最终世界接线见 [本批范围](scopes/close-ground-surfaces.md)；运行时缓存由 `Resources` 释放。

2026-12-11 的[路缘与林下覆盖](RENDERING.md)在同一张 256×256 数据纹理的 B 通道内生成成簇草斑，复用 A 通道的枯叶轮廓。没有新增外部素材、纹理对象或独立覆盖网格。


## 帐篷接地与木构细节（2026-12-07）

`scene/tent/grounding.ts`、`structure.ts`、`timber.ts`、`rigging.ts` 为本批原创代码。长杆和削尖木桩采用确定性截面放样，纹理延用已准入的 `scene/wood-grain.ts` 顺纹、端纹和稳定色阶，追加顶点色与有足迹过滤的木疤；不新增下载图片、第三方模型或纹理内存。每个完整杆／桩分别为 280／300 三角面，独立帐内采用每件 128 三角面的简化截面。

悬链线的数学推导参考 [Cornell Physics 3318, Lecture 14](https://uuuuuu.lassp.cornell.edu/sites/default/files/lec14.pdf)，只引用理论来源，未将讲义、图片或源代码复制入库。几何和材质由既有 `Resources` 所有者统一释放，升级物件沿用现有身份与制作事务。集成、数值检查和主游戏画面见 [本批范围](scopes/tent-grounded-joinery.md)。

## HOW-FIELD-WARDROBE-1 · 2026-12-11

[日常衣柜](scopes/field-wardrobe.md) 的正式资源为 `public/assets/characters/j01-wardrobe.glb`，5,774,692 字节，SHA-256 `b5e9216077579d98bd45f0ef12569942a050af5e224dc260cb736d239afe009a`。项目原有制版脚本以已登记的正式 J01 为基准，重新生成服装、配件及拟合层。原模型、发片和衍生部分沿用线上林工的使用范围。项目自制几何与程序织纹不另行声明 CC0。未新增第三方下载、字体或远程请求。

包内 121 个网格、129,985 个三角形含三种上衣的配套分版与隐藏的拟合参照，只有当前的裁片和对应做工层参与绘制。与正式人物共用皮肤骨架、不增加角色、动画、碰撞体或拾取区域。主场景 Models 和林地 expedition-actor 各用其 Resources 管理，染色副本按人物隔离，卸载移除衣架与特效根。原试衣间单独导出与上述随游戏分发的文件分开维护。
