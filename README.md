# SOLARIS · 星际领航员（Orbital Odyssey）

基于 **Three.js + Vite** 打造的真 3D 太阳系键盘操控关卡制星际航行网页游戏。零外部图片与音频依赖，纯程序化 3D 星球纹理、GLSL 自定义着色器、Web Audio 动态合成音效与 8 大星域阶段冒险；同时将真实 NASA / ESA 太阳系科普与探测史重构为**通关/扫描解锁的「深空档案」彩蛋图鉴**。

[在线试玩（GitHub Pages）](https://miracle-tang.github.io/solar-system/) · [English](README.en.md) · [MIT License](LICENSE)

![SOLARIS 主界面 3D 太阳系全景](screenshots/title.png)

## 核心特性

- **真 3D 电影级太阳系渲染**：程序化离屏高精贴图（Albedo / Bump / Roughness / 云层 / 夜景）结合自定义 GLSL 着色器——动态沸腾太阳与 3D 磁环日珥、地球昼夜晨昏城市灯网、木星流体云带与大红斑、土星环真实球体影锥与卡西尼环缝、天王星 98° 倾角侧躺自转、双色离子/尘埃彗尾，以及 `InstancedMesh` 批量渲染的小行星带与星环碎冰。
- **丝滑易上手的键盘飞行手感**：XZ 主黄道平面锁轴飞行配合 3D 机身侧倾（Roll Banking），支持 **`S` / `↓` 主动惯性制动**（约 0.4s 稳速急刹）、柔化天体引力场与 1.8 秒预测弧线、3 格自动回充离子护盾、`Shift` 曲速冲刺与 `Tab` 近距追踪 / 高空战术双视角切换。
- **8 大星域多阶段关卡**：地月启航 → 金星黄金风暴 → 火星中继航道 → 主带星海穿越 → 木星引力弹弓 → 土星光环舞步 → 冰巨星深空跃迁 → 哈雷彗星追击战，每关包含 2–3 个递进阶段与 3 星评价（支持设置内一键开启「探索模式：解锁全部 8 关」）。
- **「深空档案」彩蛋图鉴（24 条目）**：通关解锁 16 颗太阳系天体的 NASA JPL 物理参数与探测史；每关偏航处潜伏 1 枚真实历史探测器残影（阿波罗 11 号、麦哲伦号、机智号、贝皮可伦坡号、朱诺号、卡西尼–惠更斯号、旅行者 2 号、帕克太阳探测器），飞近按 `Space` 扫描即可解密专属彩蛋。
- **零外链 Web Audio 合成与温控护栏**：深空氛围垫、速度联动离子引擎推力音、五声音阶星尘连击与双音彩蛋扫描回响；页面切后台自动暂停 `requestAnimationFrame` 并挂起 `AudioContext`，画质支持「高画质含辉光 / 标准低功耗」与 `prefers-reduced-motion`。

## 键位操控

| 按键 | 功能 |
| --- | --- |
| `W` / `↑` | 离子主推加速 |
| `A` `D` / `←` `→` | 左右转向（伴随 3D 机身侧倾） |
| `S` / `↓` | 主动惯性制动（快速稳速刹停） |
| `Shift` | 曲速冲刺（短时无敌穿透热浪与碎石边缘） |
| `Space` | 深空扫描脉冲（激活信标、采样点与隐藏历史探测器） |
| `Tab` | 切换「近距追踪 / 高空战术」视角 |
| `C` | 打开 / 关闭「深空档案」彩蛋图鉴（游戏内自动暂停） |
| `R` | 快速重开当前关卡 |
| `P` / `Esc` | 暂停菜单 / 关闭弹窗 |

## 本地运行、构建与测试

```bash
# 安装依赖
npm install

# 启动本地开发服务器
npm run dev

# 构建静态站点产物至 dist/（相对路径 base: './'，可直接部署静态托管或 GitHub Pages）
npm run build

# 预览生产构建产物
npm run preview

# 运行 Node 原生单元测试（轨道、物理、8 关流程、存档与彩蛋解锁）
npm test
```

## 项目架构

```text
src/
├── main.js               # 应用状态机、键盘输入、动画循环与后台温控暂停
├── core/
│   ├── math.js           # 插值、阻尼、确定性 PRNG 与 2D FBM 噪声
│   ├── codexData.js      # 16 天体（NASA JPL 数据）+ 8 历史探测器彩蛋档案库
│   └── save.js           # localStorage 存档管理（星级、最佳耗时、图鉴与设置）
├── game/
│   ├── orbits.js         # 开普勒椭圆轨道与 3D 位置求值
│   ├── levels.js         # 8 大星域关卡与多阶段目标/危险区配置
│   ├── physics.js        # 飞船推进、惯性制动、柔化引力、护盾与轨迹预测
│   └── gameSession.js    # 单局状态机、扫描脉冲、磁吸计分与 3 星判定
├── render/
│   ├── sceneManager.js   # Three.js Renderer、UnrealBloomPass 与双视角相机
│   ├── textures.js       # 离屏程序化行星/云层/星环/陨石坑贴图缓存
│   ├── shaders.js        # 太阳沸腾、地球晨昏城市灯、土星环真实影锥着色器
│   ├── solarObjects.js   # 3D 太阳系、InstancedMesh 小行星带与关卡交互道具
│   ├── shipMesh.js       # 3D 星际领航艇模型、尾焰、能量护盾与预测轨迹线
│   └── vfx.js            # 零分配 GPU 粒子池、双色彗尾、扫描波与震屏控制
├── audio/
│   └── soundEngine.js    # 纯 Web Audio 零外链动态合成音效
├── ui/
│   ├── menus.js          # 主标题、星域选关图、任务简报与 3 星结算弹窗
│   ├── hud.js            # 极简飞行 HUD、112×112 局部雷达与边缘目标指示箭
│   └── codexModal.js     # 深空档案图鉴浏览器、系统设置与键位指南弹窗
└── styles/
    └── main.css          # 深空天文台玻璃拟态设计系统与响应式样式
```

## 数据来源说明

天体物理参数参考 [NASA JPL 行星物理参数](https://ssd.jpl.nasa.gov/planets/phys_par.html) 与 [NASA JPL 卫星物理参数](https://ssd.jpl.nasa.gov/sats/phys_par/)，探测任务参考 NASA / ESA 官方任务页面。为兼顾 3D 游戏视野与畅快手感，天体尺寸、轨道间距与公转时间尺度做了艺术化示意缩放。

[MIT](LICENSE) © Miracle-Tang
