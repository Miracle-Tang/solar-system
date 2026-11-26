# SOLARIS · 星际领航员（Orbital Odyssey）

基于 **Three.js + Vite** 打造的真 3D 太阳系键盘操控关卡制星际航行网页游戏。零外部图片与音频依赖，纯程序化 3D 星球纹理、GLSL 自定义着色器、Web Audio 动态合成音效与 **3 大章节 12 大星域**阶段冒险；同时将真实 NASA / ESA 太阳系科普与探测史重构为**通关/扫描解锁的「深空档案」30 条目彩蛋图鉴**。

[在线试玩（GitHub Pages）](https://miracle-tang.github.io/solar-system/) · [离线双击游玩（`play.html`）](play.html) · [English](README.en.md) · [MIT License](LICENSE)

![SOLARIS 主界面 3D 太阳系全景](screenshots/title.png)

## 核心特性

- **真 3D 电影级太阳系渲染**：程序化离屏高精贴图（Albedo / Bump / Roughness / 云层 / 夜景）结合自定义 GLSL 着色器——动态沸腾太阳与 3D 磁环日珥、地球昼夜晨昏城市灯网、木星流体云带与大红斑、土星环真实球体影锥与卡西尼环缝、土卫六橙金甲烷霾大气与土卫二南极虎纹冰喷泉、天王星 98° 倾角侧躺细环、冥王星汤博区心形冰原、双色离子/尘埃彗尾，以及 `InstancedMesh` 批量渲染的主小行星带、土星环碎冰与柯伊伯带。
- **丝滑易上手的键盘飞行手感与细节反馈**：XZ 主黄道平面锁轴飞行配合 3D 机身侧倾（Roll Banking）、双引擎发光流光尾带、前向逆推制动喷口、3D 空间全息导航罗盘箭头、**`S` / `↓` 主动惯性制动**（约 0.4s 稳速急刹）、柔化天体引力场与自然引力弹弓加速、3 格自动回充离子护盾、`Shift` 曲速冲刺、`V` 双视角切换与 3D→2D 浮动得分/状态提示。
- **3 大章节 · 12 大星域多阶段关卡（36 星评）**：
  - **I · 内太阳系启航**：`01 地月启航` → `02 水星炽焰轨道` → `03 金星黄金风暴` → `04 火星中继航道`
  - **II · 气态巨星航道**：`05 主带星海穿越` → `06 木星引力弹弓` → `07 土星光环舞步` → `08 泰坦迷雾降轨`
  - **III · 深空冰原终章**：`09 天王星倾角迷宫` → `10 海王星深空风暴` → `11 冥王星心形边疆` → `12 帕克日冕与彗星终章`
  - 星域选关星图支持分章筛选、方向键导航与**悬停实时 3D 行星镜头预览**，设置面板提供一键「探索模式：解锁全部 12 关」。
- **「深空档案」彩蛋图鉴（30 条目）**：通关解锁 18 颗太阳系天体（含土卫二、土卫六泰坦）的 NASA JPL 物理参数与探测史；每关偏航处潜伏 1 枚真实历史探测器残影（阿波罗 11 号、贝皮可伦坡号、麦哲伦号、机智号、黎明号、朱诺号、卡西尼–惠更斯号、惠更斯号着陆器、旅行者 2 号、旅行者 1 号、新视野号、帕克太阳探测器），飞近按 `Space` 扫描即可解密专属彩蛋。
- **零外链 Web Audio 合成与温控护栏**：深空氛围垫、速度联动离子引擎推力音、雷达锁定提示、停泊脉冲、护盾充能与五声音阶星尘连击；页面切后台自动暂停 `requestAnimationFrame` 并挂起 `AudioContext`，支持「高画质含辉光 / 标准低功耗」与 `prefers-reduced-motion`。

## 键位操控

| 按键 | 功能 |
| --- | --- |
| `W` / `↑` | 离子主推加速 |
| `A` `D` / `←` `→` | 左右转向（伴随 3D 机身侧倾） |
| `S` / `↓` | 主动惯性制动（快速稳速刹停） |
| `Shift` | 曲速冲刺（短时无敌穿透热浪与碎石边缘） |
| `Space` | 深空扫描脉冲（激活信标、采样点与隐藏历史探测器） |
| `V` | 切换「近距追踪 / 高空战术」视角 |
| `C` | 打开 / 关闭「深空档案」彩蛋图鉴（游戏内自动暂停） |
| `R` | 快速重开当前关卡 |
| `P` / `Esc` | 暂停菜单 / 关闭弹窗 |

## 本地运行、构建与测试

### 方式一：双击离线直接玩（推荐）

直接双击项目根目录的 [`play.html`](play.html) 即可在浏览器中以 `file://` 协议完整运行全部 3D 画面、音效与 12 关游戏（已将 Three.js、样式与全部模块打包为单文件，无需开终端或服务器）。

### 方式二：开发者本地服务、构建与 GitHub Pages 部署

```bash
# 安装依赖
npm install

# 启动本地开发服务器
npm run dev

# 重新生成单文件离线版 play.html
npm run build:offline

# 构建静态站点产物至 dist/（相对路径 base: './'，可直接部署静态托管或 GitHub Pages）
npm run build

# 预览生产构建产物
npm run preview

# 运行 Node 原生单元测试（轨道、物理、12 关流程、存档与 30 条目图鉴解锁）
npm test

# 安装 Playwright Chromium（已安装 Chrome 的 macOS 可跳过），验证生产构建
npx playwright install chromium
npm run test:e2e
```

首次启动会迁移可识别的旧关卡成绩，保留已解锁档案和设置。旧存档原件会留在浏览器中，无法可靠归属或已重做的关卡成绩保留在原件中。

> **GitHub Pages 自动部署**：仓库已内置 `.github/workflows/deploy-pages.yml`。只需在 GitHub 仓库 `Settings → Pages → Build and deployment → Source` 选择 **GitHub Actions**，每次推送 `main` 分支即会自动测试并发布 `dist/`。

## 项目架构

```text
src/
├── main.js               # 应用状态机、键盘输入、动画循环、浮动提示与后台温控暂停
├── core/
│   ├── math.js           # 插值、阻尼、确定性 PRNG 与 2D FBM 噪声
│   ├── codexData.js      # 18 天体（NASA JPL 数据）+ 12 历史探测器彩蛋档案库（30 条目）
│   └── save.js           # localStorage 存档管理（星级、最佳耗时、图鉴与设置）
├── game/
│   ├── orbits.js         # 开普勒椭圆轨道与 3D 位置求值
│   ├── levels.js         # 3 章 12 大星域关卡与多阶段目标/危险区配置
│   ├── physics.js        # 飞船推进、惯性制动、柔化引力弹弓、护盾回充与轨迹预测
│   └── gameSession.js    # 单局状态机、扫描脉冲、雷达锁定、磁吸计分与 3 星判定
├── render/
│   ├── sceneManager.js   # Three.js Renderer、UnrealBloomPass 与全景/预览/简报/追踪/战术相机
│   ├── textures.js       # 离屏程序化 18 天体/云层/星环/虎纹冰缝贴图缓存
│   ├── shaders.js        # 太阳沸腾、地球晨昏城市灯、土星环真实影锥与大气散射着色器
│   ├── solarObjects.js   # 3D 太阳系、InstancedMesh 主带/土星环/柯伊伯带与全息光柱道具
│   ├── shipMesh.js       # 3D 领航艇模型、引擎流光带、逆推喷口、空间罗盘箭头与预测线
│   └── vfx.js            # 零分配 GPU 粒子池、双色彗尾、扫描波、弹弓/回充特效与震屏
├── audio/
│   └── soundEngine.js    # 纯 Web Audio 零外链动态合成音效
├── ui/
│   ├── menus.js          # 主标题、3 章 12 关星图（悬停 3D 预览）、简报与结算弹窗
│   ├── hud.js            # 极简飞行 HUD、112×112 局部雷达、连击衰减条与 3D→2D 浮动提示
│   └── codexModal.js     # 30 条目深空档案浏览器、系统设置与键位指南弹窗
└── styles/
    └── main.css          # 深空天文台玻璃拟态设计系统与桌面/移动响应式样式
```

## 数据来源说明

天体物理参数参考 [NASA JPL 行星物理参数](https://ssd.jpl.nasa.gov/planets/phys_par.html) 与 [NASA JPL 卫星物理参数](https://ssd.jpl.nasa.gov/sats/phys_par/)，探测任务参考 NASA / ESA 官方任务页面。为兼顾 3D 游戏视野与畅快手感，天体尺寸、轨道间距与公转时间尺度做了艺术化示意缩放。

[MIT](LICENSE) © Miracle-Tang
