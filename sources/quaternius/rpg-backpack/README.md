# Quaternius RPG 背包源模型

本目录保留 Quaternius **Ultimate RPG Pack** 中 `Backpack` 的原始 GLB 转换文件，供游戏装备构建使用。文件从固定版本的公开镜像取得，未修改其网格、节点或材质。

## 来源与许可

| 项目 | 记录 |
| --- | --- |
| 作者 | Quaternius |
| 套件 | Ultimate RPG Pack，原作者页面标注 August 2019 |
| 原作者页面 | <https://quaternius.com/packs/ultimaterpg.html> |
| 许可 | CC0 1.0 Universal；2026-12-07 核对原作者套件页的 License 栏及其 CC0 链接 |
| 镜像仓库 | <https://github.com/trebeljahr/quaternius-showcase> |
| 固定镜像提交 | `e47a86cdc6a7c57ea8c8e515602953da2e24c50e` |
| 镜像文件路径 | `public/glb/rpg_items_pack/Backpack.glb` |
| 固定下载地址 | <https://raw.githubusercontent.com/trebeljahr/quaternius-showcase/e47a86cdc6a7c57ea8c8e515602953da2e24c50e/public/glb/rpg_items_pack/Backpack.glb> |
| 镜像许可记录 | <https://github.com/trebeljahr/quaternius-showcase/blob/e47a86cdc6a7c57ea8c8e515602953da2e24c50e/LICENSES.md> |
| 本地原件 | [backpack.glb](backpack.glb) |
| 源文件 SHA-256 | `404af15a4bc0a955d9d8133d16de7a4b900663f3a11f5364624ab8e7e9b6f68a` |
| 许可全文 | [Quaternius-RPG-Pack-CC0-1.0.txt](../../../public/assets/licenses/Quaternius-RPG-Pack-CC0-1.0.txt) |

CC0 依据针对这一具体套件。镜像仓库的 MIT 许可适用于展示网站代码，不是本模型的许可依据；也不将 Quaternius 其他套件的许可外推至本文件。采用的 CC0 条款支持修改、游戏使用和公开仓库分发。

## 原始规格与导入注意

- GLB 2.0，217,084 字节，3,960 个三角形。
- 一个 mesh，三个 material primitives：`DarkBrown`、`Brown`、`Gold`。
- 顶点包含 `POSITION` 与 `NORMAL`；无 UV、纹理、骨骼、动画或扩展依赖。
- 应用原始节点变换后，包围盒约为 X `1.067215` × Y `0.950589` × Z `0.803731`；Y 向上，前袋朝 +Z，肩带位于 -Z。
- mesh 节点已有 X 轴约 −90° 旋转和 `100` 倍统一缩放。导入时使用加载后的实际尺寸归一化，避免重复应用轴向修正。
- 原始 FBX 转换材质均含 `metallicFactor = 0.4`、`roughnessFactor ≈ 0.415`。运行时修整应区分皮革与金属扣具；皮革不应继承该金属度。无 UV 的原件也不应直接套用需要 UV 的重复贴图。

## 采用理由与验证边界

该模型已经建出双肩带、提手、包盖、左右侧袋及厚度转折。相比单一盒体，这些几何结构能在背面、侧面和斜视角说明背包的用途及穿戴方式，且文件体量适合单个近景角色装备。

源文件已解析并从三个视角检查，确认肩带、侧袋和包盖存在。这个检查只验证源模型结构；装到角色后的比例、衣服间隙、活动范围与游戏镜头可读性由本次装备接入另行验证。运行时产物及修改记录统一维护在 [ASSET_REGISTER](../../../docs/ASSET_REGISTER.md)。
