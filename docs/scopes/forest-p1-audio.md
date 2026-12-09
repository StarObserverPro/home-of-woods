# 森林 P1：空间环境声

## 范围与可听目标

本批承接[森林 P1 范围](forest-p1-life.md)：主游戏增加克制的轻风、叶声与溪流声，靠近水岸时水声增强，镜头转向时左右声像变化，进入帐篷和木屋后降低音量与高频。用户每次进入场景都从安静状态开始，在既有 Timber 暂停菜单的“声音”页主动开启；只记住音量。普通松果门铃保持原有独立行为。

没有第三方录音或音频资产，没有新增资源、存档、季节或业务规则。音色由项目原创的确定性 PCM 合成生成，保持柔和连续的背景，不增加音乐、鸟叫或尖锐拟真瞬态。本轮不为新林地独立入口接入另一套音频系统；离开营地进入该入口时，营地声音挂起。

## 实现

- `environment-audio-field.ts` 从现有角色世界位置和活动镜头的水平朝向计算距离与左右声像。溪流投影消费 `RIVER_KNOTS`，候选必须经过 `sampleRiverBed` 的真实地表三角形湿区验证；不会为声音再画一条河。近处树冠来自现有树位和尺寸，采伐状态仍消费 forestry，倒伏、树桩和幼树不会残留成熟树冠叶声。树位索引只建一次，河流位置在角色移动后重新取样。
- `environment-audio-synth.ts` 用固定种子的低频气流、柔和叶片频段和稀疏水流共振生成 12 秒循环。实时与离线试听使用同一个 Web Audio 合成图。固定 4 个 `AudioBufferSourceNode`、14 个音频节点、5,760,000 字节 PCM 缓冲；不随走动、转向、开关次数增生声源。
- `environment-audio.ts` 拥有唯一可选环境音 `AudioContext`。未点击开启时不创建 context；按钮事件内直接调用 `resume()` 解锁，暂停菜单内仍维持静音。增益、声像和室内低通平滑变化；暂停/隐藏先同步清零总增益，再异步 `suspend()`。快速暂停/恢复和待完成的解锁不得逆转最新开关状态，销毁停止和断开所有源并关闭 context。
- Context 的 `statechange` 监听由同一 owner 注册和清理。浏览器/设备额外挂起时，按当前开关、音量和阻塞状态恢复；暂停时设备自行恢复仍会被静音和挂起。重复事件和未真正恢复的设备不触发连续重试。关闭环境声时，主循环只缓存最新角色/镜头 pose，开启手势内再计算最新声音场；独立离线试听仍使用最新 pose。
- `create-scene.ts` 在既有主循环内更新空间状态，帐篷/木屋提前返回分支也消费相同环境声模块。室外听觉位置在角色耳部，方位随镜头；缩远镜头不把听觉位置带到空中。室内坐标按既有门口坐标系转回世界空间。
- `runtime.ts` 在停止主循环前直接同步音频阻塞状态，覆盖暂停、检视、捕获保持、库存/阅读、文档隐藏、图形上下文丢失、林地转场、`pagehide` 和销毁。没有独立 RAF、interval 或世界时钟。
- `EnvironmentAudioControls.tsx` 复用 Timber 按钮、原生滑块和现有暂停窗口焦点所有者，最小控件目标 44 CSS px。音量是浏览器展示偏好，不写入世界存档。

空间衰减是面向本作小山谷的有界艺术参数，不是声传播仿真。当前以水平等功率立体声表现方位，未使用 HRTF、反射声、遮挡射线或房间混响。帐篷/木屋分别把同一室外声音乘以 0.36/0.12，并将总低通从 4200 Hz 降到 1550/720 Hz。现有门铃不受“环境声”开关控制。

Web Audio 生命周期及离线合成依据：[AudioContext](https://www.w3.org/TR/webaudio/#AudioContext)、[OfflineAudioContext](https://www.w3.org/TR/webaudio/#OfflineAudioContext)、[StereoPannerNode](https://www.w3.org/TR/webaudio/#StereoPannerNode)。使用的均为基础 API；未依赖草案新增接口。

## 实际操作与试听入口

主游戏暂停 → “声音”：

| 操作 | 稳定入口 |
| --- | --- |
| 开启 / 关闭 | `#environment-audio-toggle`，`aria-pressed` 表示开关 |
| 音量 | `#environment-audio-volume`，0–100，步长 5，文字“环境声音量” |
| 立即状态 | DEV 且 `?inspect` 时的 `window.__HOW_AUDIO_REVIEW__.read()` |
| 同图离线 WAV | `window.__HOW_AUDIO_REVIEW__.render(options)` |

`render` 参数均可省略：`{seconds:8, volume:0.4, listener:{x:3,z:48}, forward:{x:0,z:-1}, space:'outdoor'}`。位置省略时使用当前真实空间和耳部位置；显式位置从共享地形取耳高。范围为 1–30 秒，音量 0–1；`space` 为 `outdoor`、`tent`、`cabin`。返回 `{wavBase64, metrics:{seconds,sampleRate,channels,rms,peak}, mix}`，48 kHz 双声道 16-bit PCM WAV。

离线试听创建独立 `OfflineAudioContext`，不解锁、不启停、不改写 live graph。`read()` 直接读取 owner，不依赖暂停后 React 是否再次发布；其中 `enabled/unlocked/blocked/audible/contextState/liveSources/liveNodes/bufferBytes/mix` 用来区分开关、权限、挂起和空间目标。销毁前保存该只读对象引用，可在主游戏“卸载并重入”后检查旧 owner 的 `disposed=true`、零声源和关闭 context；新 scene 再次默认关闭。

## 验证状态

### 第四层连续音色（2026-12-09）

PR #78 在原有四声源、增益、空间查询和生命周期上调整 PCM：叶声及水声降低上频段分量，溪水共振在各事件单元内错开起点，使用平滑包络，循环交叠改为升余弦。连续噪声床始终保留，12 秒缓冲和资源数量不变。

产品提交 `76b712c44f8bf149222840105011220ee854cda8` 的 [Clay Forest Review](https://github.com/StarObserverPro/home-of-woods/actions/runs/48235354114) 已完整通过。实际取证 merge `8cdc2d7b006783171f1ccbd3c87d84cdebf13699` 与产品 head 的 tree 同为 `61ed4b827c32ce4790016b2cfb1f78f6d91237f6`。

- 桌面和手机均完成真实声音菜单、手势解锁、30% 音量、暂停/恢复、相机转向、重复开关和卸载重入；旧 owner 释放到零声源、零节点，新场景默认关闭。桌面菜单画面已复核。
- 桌面 artifact 包含林间、溪岸正向、溪岸反向和同位置室内包络四个同图离线 WAV，均为 48 kHz 双声道、8 秒。左右转向交换声道能量，室内包络降低声音；这些文件来自同一个合成图，不是物理扬声器录音。
- 复核 WAV 的 1–7 秒活跃区，每个 100 ms 窗的 RMS 至少为该声道活跃区 RMS 的 0.768；没有静音窗或削波，四样本峰值介于 0.00934–0.09443。起止淡入淡出不计入持续背景窗。该结果证明已测波形持续有声，不替代主观音色评价。
- 本地重跑 `node --experimental-strip-types --test tests/environment-audio.test.ts tests/environment-audio-field.test.ts`，16/16 通过、0 跳过。五个完整生产 seed 的 PCM 连续性回归也已执行。

本轮浏览器无页面或失败资源请求；森林画面记录一条既有类型的 SwiftShader render-pass 性能 warning。双标签均保持 visible，真实 `document.hidden` 转换仍由 owner/runtime 测试覆盖。本轮 [East Bank Review](https://github.com/StarObserverPro/home-of-woods/actions/runs/48235354148) 的 travel、domain 和 build 通过，haul-mobile 在全套 15 分钟限额到期时尚未完成；该项保留为未完成，不记为音频功能通过或音频回归。下列 P1 记录保留早期排障经过，其待办状态由本节实际结果更新。

### P1 实现与历史排障

P1 原始实现本地完成：

- `node --experimental-strip-types --test tests/environment-audio*.test.ts tests/presentation-loop.test.ts`：17 项通过。覆盖真实水岸与营地距离差、湿区、镜头反向、海拔距离、室内衰减、树木采伐状态、未授权不建 context、暂停中解锁、同步静音、快速恢复、零音量、关闭/销毁竞态、外部挂起恢复、监听释放、资源释放、PCM 有界与 WAV、音量偏好和原单帧链。
- `npm run build`：通过。保留既有大型 bundle 提示。
- `npm run verify:ui` 与 `git diff --check`：通过。
- 空间查询的本地固定角色位置、连续旋转朝向 1,000 次测量约 0.024 ms/次，仅作该执行环境的 CPU 观察，不是设备性能保证。

自动化节点替身验证生命周期，不作为听感通过依据。真正浏览器菜单操作、左右声道离线 WAV、桌面/竖屏界面、隐藏页面和卸载重入由整合分支的主游戏浏览器验收补充，实际进展见下；尚未宣称整批浏览器操作或人工听感已经通过。音频与截图仅存临时目录或 CI artifact，不加入源码树。

第二轮手机实机检查已取得默认关闭、真实点击解锁且暂停中保持挂起的状态，以及 30% 音量和两个 334×44 CSS px 控件。菜单网格检查发现标题被旧 `.pause-dialog h2` 规则额外缩进 12 px，故后续音频检查未执行。已在环境音组件的布局规则内归零嵌套标题 margin；修正后的真实对齐、完整生命周期和 WAV 等待整合重跑，不将失败轮次记为完整验收。

第三轮标题对齐通过：桌面内容/标题/控件均为 294–806 px，手机均为 28–362 px，左右偏差为 0；手机清爽菜单与网格图已人工查看。手机继续取得音量 0.3、恢复 running、真实转镜头时声像变化、暂停 suspended、反复开关不增源的证据。其 headless 双标签均保持 visible，故真实隐藏事件未被观测。旧音频 owner 在卸载后已 closed、零声源/节点/缓冲，但原诊断按钮随后读取 `previous.stats()` 时，场景统计仍解引用已释放的 cabin 模板，导致 App 崩溃、无法重入。现已在加载时单独保留轻量 cabin 统计元数据，销毁后统计不再读取模板；音频 dispose 同时同步清掉转换诊断尾值。该修复的实际重入结果待整合重跑。桌面第三轮停在菜单截图超时，无音频运行错误记录；本轮尚未取得离线 WAV，仍不宣称听感通过。
