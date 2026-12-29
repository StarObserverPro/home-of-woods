# 山谷手记 · 地图重绘

## 小地图网格

小地图外框对齐营地右侧工具的末三列，高度占两行。与顶栏相隔一个共享间距，沙漏停下、入夜增加按钮时保留原位。检查桌面、窄屏、手机横竖屏的实际边线与点击。沿用矮屏隐藏规则，保持地图等比投影、默认无文字和展开操作。范围限于 HUD 布局及其检查。

本次通过 `npm run verify:ui`、`npm run build` 和 `HOW_ATLAS_STAGES=starter` 的地图浏览器检查。1280×800、390×844、320×720 的小地图外框与上下末三列边线一致，844×390 保留底部地图入口。四种视口均核对开关辅助线前后的实际矩形。另用组件检查正常计时、暂停、傍晚三种状态。手机使用 Chromium 模拟触控。

## 点选显示

清理营地常驻界面与两幅地图。默认保留图画、标记和操作图标。点地标或目录图标才显示该处名称与操作，点问号才展开说明。点空白处收起当前地点。缩放、拖动、悬停和键盘移焦均不自动显示文字。初次入场、途经新地点、傍晚与来访不弹出说明，仍记录到访、暂停傍晚时钟并显示相应图标。保留键盘操作、读屏名称、必要的操作反馈和存档警告。范围限于营地 HUD 与山谷地图，不改动世界规则和独立林地。

## 范围

以 main 的 ca5cf1d 为起点，跟进本机 7c29255 的控件和玩家构建调整，在主游戏「路线」和右上角小地图重做山谷导览。玩家应能看懂自己在河的哪一边、路往哪里走、桥是否接通，在图和目录中选到同一处地点。保留营地查看、歇脚、林地出发与风景寻路。独立工作树用于隔离旧检出的场景改动，直接改主游戏模块。

- 从世界布局、地表、现有水面和通行状态取样，在 HUD 和展开图上共用北朝上的等比投影。标注随地点和显示尺寸排布，区分场景中的物体和可站立的导航点。
- 采用纸本林场地图的分层设色、等高线、林相和少量彩色插图，木质控件和焦点沿用 Timber。主要展开图约 480–670 CSS px，窄屏约 300 px。小地图与上下两排图标共用 [HUD 布局](../../src/ui/timber/game-layout.css) 的格宽和间距，桌面外框 184×120 CSS px，窄屏适配为 160×104 或 148×96 CSS px。单张图层最长边不超过 1536 设备像素。图例原图以一张透明图集分格复用，屏幕单个地标约 24–72 px。
- 验收覆盖固定世界种子、地形与地标对位、闭桥与通桥、缩放与选点、实际行走与改向、桌面及手机尺寸下的焦点、网格和读图。实机截图留在工作树外。
- 保持世界、存档和现有通行规则。三片外出林地使用各自局部坐标，山谷图只标实际入口和歇脚点。此次不更改山谷模型、扩建区域或发布。

## 已接入的功能

- 右上角小地图整块可点，下方「路线」打开同一窗口。指北针固定朝上，角色箭头随人物转向。地图、目录和详情共享选择。点地标可以切换目录页，反过来从目录选择也会点亮图上的位置。手势支持滚轮、双指缩放、放大后拖动、回到全图与定位。
- 站定后选择可步行的地点，显示直线距离及预览路线的长度，两种距离均按世界水平面计算。点击「前往」时游戏重新检查障碍和通路。行走中优先显示剩余路线，重新打开地图会翻到终点所在页，文字仍待点选后显示。选中营地设施沿用「查看」与原有场景操作。
- 桥未修好时地图只显示两岸的桥头和虚线。点东岸可以查看木桥，修好后再点东岸，路线经过桥面。行商未停靠时，选中后标记停靠处。树群插画表达疏密与林相，采集和单株砍伐仍以场景为准。

## 新增地点和区域

1. 同一山谷新增风景点时，在 [WAYPOINTS](../../src/content/world.ts) 提供稳定 ID、坐标、名称与说明。地图和目录会自动读取。新增歇脚处由 [TRAIL_RESTS](../../src/content/trail-rest.ts) 提供座位与站位。两者分别控制图上的物体位置与角色停下的位置。
2. 营地设施在 [places.ts](../../src/ui/atlas/places.ts) 引用实体的坐标和交互 ID。地物与落脚点分离时用 `mark` 标地物、`goal` 指向寻路终点，可参照守林巨木。普通营地设施只需要 `mark`。用 `legend` 标记概览级地标，密集处优先保留选中点，命中区为 44×44 CSS px。所有地点仍能通过目录访问。
3. 同一世界坐标下扩区时，[投影模块](../../src/ui/atlas/projection.ts) 从 [REGIONS 与 REGION_LINKS](../../src/content/regions.ts)、河道转折和地点推算图框。无需手写屏幕坐标。沿用现有两岸规则的地块可自动纳入图框。新通行条件和新的桥型仍须接入玩法和相应图层。独立林地若要绘制内部地图，应使用各自的场景数据与投影，不能把局部坐标直接落在主谷上。
4. [底图模块](../../src/ui/atlas/paper.ts) 从实际地表取样。等高线间隔 4 米，地形着色在打印尺度上平滑。主河道按场景裁切后的水面三角形填色，保留浅滩和干地。山路和景观道路沿用各自的路径数据。场景持有数值源，HUD 按场景弱引用复用一张底图。位置、通路、标注和导航路线单独更新。

## 插图记录

内置 ImageGen 生成一张 1254 × 1254 透明 PNG。用 sharp 等比缩成 576 × 576 的[透明 WebP 图集](../../public/assets/valley-atlas.webp)，质量 91，透明通道质量 95。九格各 192 × 192，文件 148,170 字节。图集只用于表达林木、地物和页边装饰，雪山为页饰。即使图集解码失败，地表、河道、桥、道路、地名和路线仍能绘制。

图集列入[玩家构建清单](../../tools/player-assets.ts)，[产物检查](../../tools/verify-player-build.mjs)确认正式目录包含它。

SHA-256 `2f09b2f40aa254a2cf1005f7ffd8aa9f62d22f27fbd5aae09c8d07ed807a4bf4`

<details>
<summary>ImageGen 生成提示词</summary>

```text
Create ONE square transparent PNG sprite atlas, 3 columns by 3 rows, nine perfectly separated hand-painted miniature map vignettes for an original Pacific Northwest forest ranger's illustrated trail map. Art direction: delightful vintage national park field notebook, block printed gouache and dry-brush watercolor, strong slightly broken dark pine-ink outer contours, graphic angular masses, sunny warm cream slivers of highlight and terracotta accents. Rich blue spruce shadows, sage and golden chartreuse. Charming and crisp silhouettes legible at 30 pixels. Illustrated in a gently elevated three-quarter view like little pictorial cartography stamps. No lettering at all.
Each of the nine objects must be centred on its own equally sized invisible square cell with generous clear alpha gutters (about 14 percent padding on each cell edge). Centres at 1/6, 1/2, 5/6 of width and height. No grid lines, no tiles, no medallions, no white stickers. Ground is a few expressive ink strokes immediately at the foot of each object. Each object is complete, isolated. Exactly this layout:
Top row, left: ONE tall, slightly crooked, rich blue-green Douglas fir. Middle: a small forest clump of THREE overlapping evergreen fir trees of different heights with yellow-green tips. Right: a small golden leafy grove of two round-topped light green and yellow birch trees with pale trunks.
Middle row, left: a broad snow-capped volcanic mountain in pale ivory and muted blue slate, with a stepped ridgeline of rocky foothills. Middle: one gigantic majestic old growth cedar, huge flared cinnamon-brown trunk, spreading irregular tiers of green canopy, a mossy root. Right: a low outcrop of a few slate grey boulders and a tuft of golden grass.
Bottom row, left: an inviting log cabin with a rusty red gabled roof, tiny stone chimney and lit window. Middle: a forked trail signpost made of warm ochre wood, two blank opposite pointing planks, tuft of grass at base. Right: an elegant, simple flat compass rose with four strong cardinal points in ink, the longest point facing straight up in vermilion, cream and gold inset, no letters, no words or numbers.
All backgrounds fully transparent. No shadows beyond object feet, no text, no labels, no borders.
```

</details>

## 验证与回退

`npm run test:prototype` 包含 [地图测试](../../tests/valley-atlas.test.ts)。`npm run verify:atlas` 使用本机 Playwright Chromium、固定种子和内存营地，截图默认写入临时目录，可设置 `HOW_ATLAS_OUT`。检查细节见[工程验证](../../VERIFICATION.md)。无需修改存档。回退时将本次界面、只读数据出口、图集、测试及文档一并还原。
