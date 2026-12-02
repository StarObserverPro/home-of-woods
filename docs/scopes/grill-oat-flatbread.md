# P3 烤网与燕麦烤饼

2026-11-28。承接 [食与生活四阶段规划](../FOOD_LIFE_PHASES.md) 与 [住类阶段二](../HOUSING_AFFIXES_THREE_STAGE_PLAN.md)。本轮把现有火塘烤网接到一条普通烤食路线。

- 目标。工作台可学习现有烤网图纸。依火塘的石圈、锅架、烤网顺序施工，用行商燕麦烤出一张正餐，入库后能从火塘食用。
- 宿主。烤网沿用火塘固定升级和上部互斥槽，五金沿用行商货单，木料沿用正常采运和库存。摆上燕麦饼后锁定烤网，烤好再换回吊钩。锅煮与烤食共享原烹饪任务、世界时间、进食资格和保存。
- 可见验收。沿新档的材料与图纸路线到达烤网，复核摆饼、烤好、吃掉与次日资格。另核对停钟烤食、失败下料、换件拒绝、重载单次结算和桌面、手机视口。
- 后续范围。独立铜壶、燃料和热度设施、粮袋供给平衡与 F73 奇趣按各自原计划继续。

## 施工顺序

1. 首访从行商的原货单购一套五金，并拆开混合粮袋。工作台「餐厨」可学习双柱横梁锅架和可收起的烧烤网。学习只添加图纸知识。
2. 到火塘重垒已有散石，用一根已收运原木和两份枝杈建锅架，再用一套五金挂烤网。施工按世界时间推进，傍晚停钟时先从沙漏继续时间。四根斜吊杆连接现有横梁与网框，饼的底面落在真实烤网杆上。
3. 从火塘「烤食」点「烤一张」。一份燕麦在 8 游戏秒后变成一张燕麦烤饼，进入同一库存。停钟时只走到烤好，手动停下后可点「等烤饼做好」。
4. 「用餐」可选实际存量的燕麦烤饼。角色从火塘安全座位拿饼吃，原用餐规则记入下一次日出的重活资格。以后有吊钩和汤锅时，烤网与吊钩在同一上部槽位切换。

烤饼让燕麦有一条普通烤食路线，每份燕麦仍只产生一餐。P3 的后续供给验证要看有限粮袋、菌源与实际经营节奏。若接下来做铜壶热饮或使用余温，再在「住」补对应的热源、器具取得及挂放关系。

## 图标来源

使用内置 ImageGen 生成单枚透明图标。工具返回 1254×1254，按施工前确定的像素上限缩为 1024×1024 后输出 64×64 和 128×128 两档 RGBA PNG。文件及哈希见 [图标清单](../../public/assets/ui-r3/manifest.json)。

```text
Create one square transparent PNG, exactly 1024 by 1024 pixels, for a small inventory icon in a cozy low-poly woodland game. The subject is one plain round oat flatbread, slightly uneven at the edge, thin like a little griddle oatcake about one sixth as thick as its diameter. Depict it from a three-quarter tabletop view so the full golden top and the toasted thin edge are visible. Make a clear warm golden silhouette, three or four expressive dark golden toasted patches and a few visibly distinct cream oat flakes baked into the top. Match the readable volumes and softly shaded, lightly faceted, handcrafted toy-like appearance of cozy game inventory objects. One object, centered, about 82 percent of canvas width, margins on every side, completely transparent around it. Make it immediately legible after downsampling to 64 pixels. No plate, napkin, utensils, loose oats, floor shadow, stroke, lettering, frame, wedge cut, toppings or additional objects.
```

## 本轮验证

- 46 项食物、火塘、工作台学习、日夜和角色接触检查通过。生产构建、资产和 Timber UI 契约通过。浏览器实际近景和 J01 持饼接触另经场景专项检查。
- 普通新档实际向行商付 85 铜币买一套五金，拆见面粮袋得到两份燕麦。枝杈和原木分别收运，工作台学会锅架与烤网后，用原火塘施工扣除一根原木、两份枝杈和一套五金。用游戏自身的保存分段接续。林业站位末步通过实际键盘输入校准，重选目标使用已有诊断入口。
- 从该真实安装结果继续夜烤，世界时间由 228.55 走到 236.55，暂停、读档后续烤原任务。燕麦从 2 减到 1，只产出一张饼，沙漏回到停钟。人物双手持饼吃完，记录一顿正餐，重载后成品仍为零、挂件仍在、动作没有重播。
- D3D11 主游戏的预装烤网档从 18:00 开始烤饼。挂件施工与收起均受烹饪约束，进度保存后继续同一张饼，到 208 游戏秒（界面 18:09）精确停钟。燕麦消耗一份，成品入库一张，完成后可收起烤网。
- 390×844 和 844×390 触屏模拟的「等烤饼做好」均为 84×44 CSS px，进度行与目录左右同轨。两种视口无横向溢出，在触屏上续烤一张后按原截止时间停钟。浏览器报告没有页面、请求或着色错误。
