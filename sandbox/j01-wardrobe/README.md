# 林工试衣间

本地入口 [林工试衣间](http://127.0.0.1:5296/) 默认直接读取仓库公开的 `public/assets/characters/j01.glb` 与 `j01-locomotion.glb`。它使用正式 J01 的皮肤修整、游戏服装和原尺寸，站、走、跑按当前动作元数据选择；动作文件与人物的 `fitBind` 必须一致。缺少动作或绑定不匹配会报错，不会退回旧 clip、旧站姿或缓存人物。

默认页面可拖转、用方向键旋转、选择正面/斜侧/侧面/背面、局部查看，以及站走跑、抬臂和屈膝。未启用候选样衣时，页面明确显示「样衣候选未启用」，隐藏整套样衣、染色、做工、挂件和体型前后对照控件。公开人物不依赖 `.cache` 文件。

[词条试穿](http://127.0.0.1:5296/?affix=1) 可在正式服装上回放现有十三个词条例子。「默认游玩」和「拉近游玩」沿用游戏镜头参数；触发在本地场景回放，月光、日光与精简动效可单独检查。这些候选视觉效果不修改游戏库存、人物装备或存档。

## 打开正式人物

从项目根目录启动，只监听回环地址：

```sh
node node_modules/vite/bin/vite.js --config sandbox/j01-wardrobe/vite.config.mts --configLoader runner
```

默认人物与动作均来自公开资产；不读取 `.cache/j01-player` 或 `.cache/j01-gait-review`，也没有本地人物覆盖开关。正式人物加载失败时页面直接显示失败原因；不会借其他模型继续完成验收。

## 显式审阅样衣候选

三套八槽位样衣仍是独立的制版候选：林场工装、镇上便服和林地巡游。候选包不随当前正式人物自动启用，也不作为默认页面的前置。需要审阅样衣时，先从**当前公开人物**重建并读回：

```sh
blender --background --factory-startup --python-exit-code 1 --python sandbox/j01-wardrobe/authoring/build.py -- public/assets/characters/j01.glb sandbox/j01-wardrobe/.cache
blender --background --factory-startup --python-exit-code 1 --python sandbox/j01-wardrobe/authoring/readback.py -- public/assets/characters/j01.glb sandbox/j01-wardrobe/.cache
```

`wearables.glb` 记录源人物 SHA-256 与 `fitBind`；浏览器要求候选与当前正式 J01 的绑定签名一致。旧缓存包没有签名或来自其他绑定时必须重建，不能仅改标签。Blender 的 `J01-wardrobe.blend` 用绑定姿态制版；当前站走跑验收在浏览器中读取匹配的公开 locomotion，不使用模型内的参考 clip 代替。

明确配置候选包，再打开 [样衣候选入口](http://127.0.0.1:5296/?candidate=1)：

```sh
J01_WARDROBE_PACK=sandbox/j01-wardrobe/.cache/wearables.glb node node_modules/vite/bin/vite.js --config sandbox/j01-wardrobe/vite.config.mts --configLoader runner
```

Windows PowerShell 可先设置 `$env:J01_WARDROBE_PACK="sandbox/j01-wardrobe/.cache/wearables.glb"`，再运行同一 Vite 命令。路径相对项目根目录，也可传绝对路径。显式候选未配置、文件不存在、缺件或绑定不匹配时，候选页面会明确报错，并提供「打开正式人物预览」链接；不会把缺失候选当作通过，也不会让默认人物页面失效。

候选模式保留原来的整套与单件混搭、染色、做工/挂件及底衣对照。体型前后审阅还须显式配置 `J01_WARDROBE_BEFORE_PACK`，且前后两包都必须由同一正式人物绑定生成；`?candidate=1&verify=1&fit=before` 选择前包。历史旧人物上的 24 样衣与体型修整证据不代表当前正式人物已重验。

## 审阅命令

```sh
# 默认：公开人物的双端布局、四机位、实际站走跑和自定义姿态
node sandbox/j01-wardrobe/review.mjs
# 默认：公开人物与正式衣物上的词条效果
node sandbox/j01-wardrobe/review-affixes.mjs
# 候选：服务已明确提供匹配的样衣包
J01_WARDROBE_REVIEW_CANDIDATE=1 node sandbox/j01-wardrobe/review.mjs
node sandbox/j01-wardrobe/review-headwear.mjs
# 需要前后两份显式候选包
node sandbox/j01-wardrobe/review-body.mjs
```

可用 Vite `--port` 与 `J01_WARDROBE_REVIEW_URL` 选择独立端口。默认人物审阅也支持 `J01_WARDROBE_EVIDENCE_DIR` 指定产物目录，以及 `HOW_BROWSER_EXECUTABLE` 指定当前环境的 Chromium。各脚本先校验实际场景的正式人物身份、当前动作名、绑定签名、50 骨与游戏尺寸，再进行对应检查。样衣脚本缺少候选时明确失败；不会把正式服装预览算成 24 件候选检查成功。

## 装配与边界

- 每件候选保留 `kitSlot`、`kitStyle`、`kitLayer`；精制和挂件可独立显示，挂件带 `kitAnchor`。三个款式的八槽位、染色与挂件完整性检查保留。
- 帽口按当前 J01 头部截面定尺，帽子和帽下发型同绑 `head`；背带、腰带和领巾按 `kitFit` 匹配上衣。上胸、外肩和领口的候选修形来自 `authoring/torso.py`，仍保持真实骨段长度与原权重。
- 灯光消费共享 `interior` 配置；人物使用游戏的外层 `CHARACTER.worldScale` 和正式 J01 内层倍率。脚下阴影来自实际鞋靴、脚骨和 `ball` 趾骨，`?uiGrid=1` 打开共享对齐辅助线。
- 构建、模型、纹理、截图和报告留在本目录 `.cache` 忽略目录。当前代码/Node/构建通过不代表新提交的浏览器截图已经审阅；新图片以实际 CI 或本地浏览器产物为准。

候选包的后续接线仍以[样衣范围](../../docs/scopes/j01-wardrobe-samples.md)和[词条视觉审阅](../../docs/scopes/j01-affix-visual-review.md)为准；其中历史结果保留原资产与提交的范围。
