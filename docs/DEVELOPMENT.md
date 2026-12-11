# 开发环境与 Node 维护

本项目使用 **Node.js 24 LTS + npm 11**。本机开发、根项目、独立沙盒与 GitHub Actions 使用同一条版本线；精确的 Node 版本由根目录 [`.nvmrc`](../.nvmrc) 维护，npm 参考版本由 [package.json](../package.json) 的 `packageManager` 声明。依赖的具体版本、下载地址与完整性由各自 `package-lock.json` 固定。

## 为什么选 24

2026-12-09 核查时，Node 24 处于 Maintenance LTS，官方计划维护到 2028-04-30；Node 26 已是 Active LTS，计划维护到 2029-04-30。此次以既有项目兼容和工具链统一为目标：现有 Vite、Rolldown、TypeScript、Playwright 与独立木作的 esbuild 均接受 Node 24，部分既有检查也已在 24 上运行。完整支持日程以 [Node Release Working Group](https://github.com/nodejs/Release/blob/main/schedule.json) 为准。

本次采用官方发布的 [24.24.0 安全版本](https://nodejs.org/en/blog/release/v24.24.0/)，其随附 npm 可查 [Node 官方归档](https://nodejs.org/en/download/archive/v24.24.0)。迁移保留原有依赖图，不顺带升级 Three.js、React、Vite 或 Playwright。其他仓库各自核查、单独迁移；本页不代表它们已经完成统一。

## 首次安装或切换版本

在仓库根目录操作。使用 macOS/Linux 的 nvm 时：

```sh
nvm install
nvm use
node --version
npm --version
npm ci
npm run dev
```

未使用版本管理器时，按 `.nvmrc` 安装对应的官方 Node 发行版并重新打开终端。保留该发行版随附的 npm；`packageManager` 是版本声明，裸 `npm` 命令不会据此自动安装或切换 npm。

Windows PowerShell 若已安装 nvm-windows，可显式读取版本文件：

```powershell
$HowNodeVersion = (Get-Content .nvmrc -Raw).Trim()
nvm install $HowNodeVersion
nvm use $HowNodeVersion
node --version
npm.cmd --version
npm.cmd ci
npm.cmd run dev
```

根项目 [`.npmrc`](../.npmrc) 启用 `engine-strict`，不在 `engines` 支持范围内的 Node/npm 会在安装时明确失败。若出现 `EBADENGINE`，先检查当前终端的版本与路径：Unix 用 `command -v node`，Windows 用 `Get-Command node`。切换后重新执行 `npm ci`，让原生平台依赖按锁文件安装；不要把另一个 Node 版本或操作系统的 `node_modules` 直接搬过来。正常迁移不需要删除锁文件或运行 `npm update`。

开发服务器固定为 `http://127.0.0.1:5286/`，端口被占用时会退出。生产预览先运行 `npm run build`，再运行 `npm run preview`，以终端打印的地址为准。

### Windows 常驻入口

[`打开森林之家.cmd`](../打开森林之家.cmd) 优先启动本机已有的 `HomeOfWoods-Local-5286` 任务；未注册时通过 [`run-local.vbs`](../tools/run-local.vbs) 启动 [`serve-local.ps1`](../tools/serve-local.ps1)。仓库脚本本身不注册任务计划，也不自动安装 Node 或依赖。

常驻脚本在每次启动 Vite 前核对 `.nvmrc` 的准确版本，日志记录实际 `node.exe` 路径和版本。不匹配时写入错误并退出，不继续循环重试。日志在仓库 `.cache/local-server/server.log`，超过 5 MB 时轮换为 `server.previous.log`；正常 Vite 退出后仍按原方式等待 10 秒重启。

迁移一台已经运行的机器时，先终止该任务或对应的整个 PowerShell 宿主进程，切换 Node 并执行 `npm.cmd ci` 后再启动。只关闭 Vite 子进程会被旧宿主重新拉起，已经运行的 PowerShell 也不会自动重读新版脚本；新终端选对版本不代表旧常驻进程已经切换。

## 常用检查与独立入口

```sh
npm run verify:assets
npm run verify:ui
npm run build
npm run test:prototype
```

这些命令覆盖登记资产、共享 UI 接入、类型检查与生产打包，以及当前核心玩法。源码测试使用 Node 24 已默认启用的 TypeScript 类型擦除；`node --test` 本身不做类型检查，构建中的 `tsc` 继续承担该责任。支持的语法与限制见 [Node 24 TypeScript 文档](https://nodejs.org/docs/latest-v24.x/api/typescript.html)。

木作有独立锁文件，需要单独安装：

```sh
npm ci --prefix sandbox/woodworking
npm --prefix sandbox/woodworking test
npm --prefix sandbox/woodworking run build
```

`--prefix` 包有自己的 npm 配置范围，不继承根项目的 `engine-strict`。先在根目录选择正确版本，再运行上述命令；需要该次独立安装也严格拒绝不匹配版本时，可使用 `npm ci --prefix sandbox/woodworking --engine-strict`。

其余活跃入口及归档沙盒见 [沙盒索引](../sandbox/README.md)。归档目录中的工具链声明使用当前 Node 版本线，原来的验收结果仍属于记录中的历史环境。恢复维护时先核对该入口的状态，不把旧沙盒的通过记录当作主游戏结果。

浏览器检查、专题选择、截图输出与历史审计由 [VERIFICATION](../VERIFICATION.md#日常-ci-与本机专题) 维护。`npm test` 和 `npm run check` 的全套范围按任务需要选择，不将历史回放变成每项功能的附加门槛。

## CI 与后续版本更新

所有 `actions/setup-node` 都使用 `node-version-file`。普通检出读 `.nvmrc`；在 `w/`、`candidate/` 或 `source/` 下检出的工作流读对应路径。对照工作流以候选版本选择运行环境，保留各专题原有的依赖安装方式：帐篷等分别按两个检出的锁文件安装，地表专题沿用共享候选 `node_modules` 的方式。本次四份锁文件的依赖图没有变化；以后涉及依赖升级时须重新核对共享安装是否适合该对照。

维护 Node 时同步检查：

1. 更新根 `.nvmrc`；若提高最低支持版本，同步六份 `package.json` 的 `engines` 和四份锁文件的根元数据。
2. 若随附 npm 的参考版本改变，同步各包的 `packageManager`。Node 限定在 24，npm 限定在 11；跨主版本另做兼容性验证。
3. 从干净安装验证根项目与独立木作，运行资产、类型构建和受影响行为检查；核对多检出工作流的版本文件路径。
4. 检查锁文件差异，确认依赖版本、`resolved`、`integrity` 没有被无关重解析；按实际提交记录验证结果。

本次范围与回退见 [迁移记录](scopes/node24-and-documentation.md)。回退时成组还原版本声明、CI 选择与执行命令，再用原版本 `npm ci`；文档事实修正可以保留。历史验证记录中的 Node 22 和早期 Node 24 版本只说明当时环境，不随当前版本更新改写。
