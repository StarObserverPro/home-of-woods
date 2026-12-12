# 林冠互遮与歇脚动作

以 d2d730e 为对照。保持营地、外林和林地的树位、形状、通行规则与歇脚选路。把跨树冠的遮挡烘入静态外林，保留实时日照和天气。对同一机位检查密林内部、林窗、山脊、林缘，在远近两档检查顶点和负担。动作逐段检查实际 J01 落座、握杯、放杯、等待和取消时的接触。饮水不写入库存或时间规则。

## 树冠如何共同受光

上一版每棵树有一个天空可见度值，可调节整体叶色，但区分不了同一棵树的向阳梢、被邻树遮住的侧枝和下层枝叶。这一版保留树位和轮廓，让 99 块外林在同一世界坐标里计算遮挡。

1. [烘焙器](../../src/scene/stand-horizon.ts)把始终可见的枝面投到临时高度图上。近区格距 1 u，远区 4 u，400 至 490 u 之间交叠。只在特定细节档出现的枝叶可以接受遮挡，不能投下永久阴影。
2. 每个顶点向八方各看六个距离，估算天空被遮住的比例。日光和月光各取中间及两侧三条射线，估计邻树的遮挡角。三个量各用 5 位，共用一个 16 位数。在顶点阶段解包，之后再插值。
3. 林冠低处的法线适当向天空开阔的一侧偏。共享的室外光照按当前光源高度决定直射衰减，遮挡较强的一项优先。间接光仍受环境光下限约束。营地近树与角色继续用原有规则。
4. 主谷构建时写入林分文件。两处歇脚点按目标林地各有一份光照文件。坐下时并行获取林地模块、目标光照和需要的路网，候选地形按原预算准备。选回营地、起身或取消会放弃未用数据。林地按种子、顶点顺序及固定面索引核对。晚到、出错或不匹配时，林地在原队列分步计算，主谷在建场时计算。没有歇脚直达入口的斑荫横岭沿用现场算法。

外林仍用原有的简化几何和远坡色面。高度图只保存最上层，不能精确还原叶隙透光、树下的多层空腔或动态倒树。没有增加逐树阴影图、实时投影几何或全屏通道。顶点数据、解码和照明运算仍有成本。日、月方位按[共享天空](../../src/scene/lighting/sky-light.ts)拟合。若两个光源的方位规则变更，需要同步更新采样方向。

## 落座和喝水

[歇脚动作](../../src/scene/trail-rest-presentation.ts)在坐定后才伸手。右手握把，提杯离开膝盖后左手托杯。放下时反向走同一条弧线，取消也先还杯。[J01 的握姿](../../src/scene/j01-trail-cup.ts)按手腕到掌心的实际长度、掌面方向和手指弯曲求解。落座接触和腿部支撑先处理，之后再转动上身，避免抬杯时整个人离座。备用角色沿用自身的手部定位点，按相同阶段收手。

正常速度下，坐稳到放好杯子约 2.84 秒。此时即可选路，后面的呼吸、侧头、挪手都不增加操作等待。暂停冻结动作，减少动态效果时关闭这些闲坐动作。喝水只用于表现。

## 复现

使用 Node 24，在仓库根目录运行。手部检查可以把另一份可信工作树路径作为第一个参数。测试用真实模型和衣物，每次走 170 帧，第 141 帧开始起身。检查杯子局部半径小于 0.079 且高度绝对值小于 0.093 的内区，以及倒木坐面下的木料。它可以发现手部顶点侵入，不能排除所有三角面接触。

```sh
node tools/verification/trail-hand-contact.mjs
node tools/verification/trail-preparation.mjs
HOW_BAKE_STANDS=1 npm run dev -- --host 127.0.0.1 --port 5286
```

开发服务运行后在另一个终端取样。动作序列按固定模拟时间步写出 12 帧/秒的游戏画面。每次检查另设仓库外的输出目录。

```sh
LANDSCAPE_CHECK=aerial LANDSCAPE_VIEWS=edge,rocksCamp,overview,rocksDetail LANDSCAPE_SIZES=desktop,phone LANDSCAPE_LIGHTS=1 EVIDENCE_DIR=/tmp/woods-light node tools/verification/forest-landscape-review.mjs
REST_MOTION=1 REST_STOP=pass EVIDENCE_DIR=/tmp/woods-drink node tools/verification/trail-rest-review.mjs
REST_CHECK_BAKE=1 REST_STOP=downstream REST_SIZE=phone REST_CHOICE=forest EVIDENCE_DIR=/tmp/woods-creek node tools/verification/trail-rest-review.mjs
```
