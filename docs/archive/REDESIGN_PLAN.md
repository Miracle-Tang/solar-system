# SOLARIS · 星际领航员：当前实现说明

> 本文记录仓库当前代码实现，不再保留早期重做计划中的待办项或旧目录审核。玩法、关卡、存档和交互说明以源码为准；用户操作指南见 [README.md](README.md)。

## 1. 项目概况

SOLARIS（Orbital Odyssey）是一个基于 **Three.js + Vite** 的浏览器 3D 太阳系飞行闯关游戏。玩家驾驶飞船完成分阶段任务、收集星尘、扫描信标和隐藏探测器，并逐步解锁「深空档案」。游戏包含 **3 个章节、12 个关卡、36 颗可获得星星**，档案共 **30 项：18 个天体和 12 个历史探测器**。

行星表面、云层、星环和多数视觉效果由程序生成；游戏不依赖外部图片或音频文件。项目提供 Vite 开发/构建流程和可直接打开的单文件离线版 [`play.html`](play.html)。

## 2. 章节与关卡

实际关卡名称、区域、目标、推荐用时、奖励和危险区定义在 [`src/game/levels.js`](src/game/levels.js)。

| 章节 | 关卡 |
| --- | --- |
| I · 内太阳系启航 | 01 地月启航；02 水星炽焰轨道；03 金星黄金风暴；04 火星中继航道 |
| II · 气态巨星航道 | 05 主带星海穿越；06 木星引力弹弓；07 土星光环舞步；08 泰坦迷雾降轨 |
| III · 深空冰原终章 | 09 天王星倾角迷宫；10 海王星超音速风暴；11 冥王星心形边疆；12 帕克日冕与彗星终章 |

关卡由阶段目标组成，具体包含扫描、收集、停泊、穿越航道等目标；不同关卡组合使用天体引力、热浪、风暴、碎石和能量管理等机制。关卡完成后记录成绩并解锁后续进度；设置中可开启探索模式解锁全部关卡。

### 星级规则

实际结算规则位于 [`src/game/gameSession.js`](src/game/gameSession.js)：

- 完成关卡获得 1 星。
- 在关卡推荐用时内完成，获得至少 2 星。
- 在推荐用时内完成，并且全程未受伤，或收集至少 80% 星尘且找到本关隐藏探测器，获得 3 星。

每关推荐时间及隐藏探测器配置以 `levels.js` 为准。

## 3. 操作与界面

键盘映射和游戏状态流转由 [`src/main.js`](src/main.js) 管理；HUD 和触屏操作由 [`src/ui/hud.js`](src/ui/hud.js) 管理。

| 按键 | 功能 |
| --- | --- |
| `W` / `↑` | 推进 |
| `A`、`D` / `←`、`→` | 转向 |
| `S` / `↓` | 惯性制动 |
| `Shift` | 曲速冲刺 |
| `Space` | 扫描信标、采样点或隐藏探测器 |
| `V` | 切换追踪 / 战术视角 |
| `C` | 打开或关闭深空档案 |
| `R` | 重开当前关卡 |
| `P` / `Esc` | 暂停或打开暂停菜单 |

主要界面包括标题页、星图、任务简报、游戏 HUD、暂停/设置、结算和深空档案。星图支持章节筛选、键盘导航和悬停关卡预览；页面同时提供触屏飞行控制。

## 4. 代码结构

应用入口是 [`src/main.js`](src/main.js)，主要模块如下：

```text
src/
├── main.js                 # 应用状态、输入、动画循环与界面协调
├── core/
│   ├── math.js             # 数学辅助与确定性随机数
│   ├── codexData.js        # 18 个天体与 12 个探测器档案
│   └── save.js             # localStorage 存档、设置与旧版存档迁移
├── game/
│   ├── orbits.js           # 天体轨道与位置计算
│   ├── levels.js           # 3 章 12 关的任务和环境配置
│   ├── physics.js          # 飞船运动、引力、碰撞、护盾与轨迹预测
│   └── gameSession.js      # 单局状态、阶段目标、扫描、计分和结算
├── render/
│   ├── sceneManager.js     # Three.js 渲染器、相机和场景管理
│   ├── textures.js         # 程序生成的天体、云层和星环贴图
│   ├── shaders.js          # 太阳、地球夜面和土星环等自定义着色器
│   ├── solarObjects.js     # 太阳系场景与批量天体对象
│   ├── shipMesh.js         # 飞船模型与导航/轨迹视觉
│   └── vfx.js              # 扫描、护盾、星尘和推进等视觉效果
├── audio/
│   └── soundEngine.js      # Web Audio 合成音效
├── ui/
│   ├── menus.js            # 标题、星图、简报和结算界面
│   ├── hud.js              # HUD、雷达与触屏控制
│   └── codexModal.js       # 深空档案、设置与操作指南
└── styles/
    └── main.css            # 页面样式与响应式布局
```

关卡成绩、图鉴解锁和用户设置保存在浏览器 `localStorage`，存档键定义在 [`src/core/save.js`](src/core/save.js)。应用会迁移可识别的旧版成绩；旧存档原件会留在浏览器中。

## 5. 渲染、音频与设备行为

- 天体表面与云层使用程序生成贴图；太阳、地球昼夜灯光和土星环阴影等效果使用自定义 GLSL 着色器，具体实现分别见 [`src/render/textures.js`](src/render/textures.js) 和 [`src/render/shaders.js`](src/render/shaders.js)。
- 小行星带、土星环碎冰等重复对象使用 `InstancedMesh`；动态粒子和飞行特效由 [`src/render/vfx.js`](src/render/vfx.js) 管理。
- 音效由 [`src/audio/soundEngine.js`](src/audio/soundEngine.js) 使用 Web Audio 合成，无需下载音频素材。
- 设置支持高画质/标准画质、音量和减少动态效果；页面切到后台时暂停动画循环并挂起音频上下文。若浏览器不支持 WebGL，页面会显示回退提示。
- README 提供的天体参数参考 NASA JPL 资料；为适应游戏视野，游戏中的天体大小、轨道间距和时间尺度经过示意性缩放。

## 6. 本地运行、构建与自动化验证

依赖和命令定义在 [`package.json`](package.json)，静态构建配置见 [`vite.config.js`](vite.config.js)：

```bash
npm ci
npm run dev
```

常用命令：

| 命令 | 用途 |
| --- | --- |
| `npm run dev` | 启动 Vite 开发服务器 |
| `npm run build` | 构建静态站点至 `dist/` |
| `npm run preview` | 本地预览生产构建 |
| `npm run build:offline` | 生成根目录单文件 `play.html` |
| `npm test` | 运行 Node 原生逻辑测试 |
| `npm run test:e2e` | 构建并运行 Playwright 浏览器测试 |

仓库包含 `tests/game.test.mjs` 和 `tests/browser.e2e.mjs`。GitHub Actions 工作流 [`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml) 在推送 `main` 或手动触发时安装依赖、运行逻辑测试和浏览器测试、构建站点并部署 GitHub Pages。此处记录的是工作流配置，不代表本次更新时实际运行过这些测试。

## 7. 维护约定

- 关卡名称、章节范围、目标与推荐时间：以 `src/game/levels.js` 为准。
- 输入、快捷键和状态切换：以 `src/main.js` 与 `src/ui/` 为准。
- 飞行物理与结算星级：以 `src/game/physics.js` 和 `src/game/gameSession.js` 为准。
- 天体/探测器数量及档案内容：以 `src/core/codexData.js` 为准。
- 命令、用户运行方式和在线试玩入口：以 `package.json` 与 `README.md` 为准。

早期文档中的 8 关设计、旧版文件清单和其他机器的绝对路径均已过时，不再作为当前实现说明。
