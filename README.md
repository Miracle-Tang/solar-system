# SOLARIS · 太阳系漫游

原生 Canvas 2D 交互式太阳系。保留整个项目目录，双击 `index.html` 即可离线漫游，页面无需运行时依赖或构建。

[在线试玩（GitHub Pages）](https://miracle-tang.github.io/solar-system/) · [English](README.en.md) · [MIT License](LICENSE)

![太阳系全景预览](screenshots/overview.png)

## 漫游功能

- **俯视和 2.5D 斜视**。探索太阳、八大行星、冥王星、示意彗星，以及月球和木星的四颗伽利略卫星。支持点击天体、滚轮或捏合缩放、拖拽漫游，也可以通过档案在母行星与卫星之间切换。
- **模拟时间轴**。点日期展开时间轴，输入 1900–2200 年间的日期或前后拖动。支持 −1 年、+1 年、+10 年、回到今天和 0–10× 流速。手动选日或拖动时会暂停播放。
- **档案和对比**。档案展示天体资料、探测史与参考来源。对比可选择任意两个天体并交换左右顺序。
- **主题导览**。从「地球与月球」或「木星的四颗大卫星」出发，逐步切换观察目标，随时退出。
- **场景分享**。链接可恢复模拟时刻、目标、俯视或斜视角、缩放以及自由镜头位置。通过 Web 地址打开时，链接可跨设备使用。载入分享场景后会暂停，便于观察指定时刻。
- **显示和音效**。设置可切换轨道、标签、全合成 Web Audio 音效和帧率显示。页面会记住设置，并在后台静音。系统开启减弱动效时，镜头直接切换并关闭曲速线等特效。

## 操作

- **观察**。点击天体或导航按钮；`←` / `→` 切换当前目标；`V` 切换 2.5D。
- **缩放和平移**。使用滚轮、双指捏合、`+` / `−` 或界面按钮缩放；拖拽画布解除跟随并平移。
- **时间和返回**。`Space` 暂停或继续；`Esc` 关闭当前弹窗、退出导览或返回全景；`?` / `H` 打开操作说明。

## 本地运行与检查

双击 `index.html`，或从项目目录启动静态服务。

```bash
python3 -m http.server 8000
```

浏览器打开 [本地预览](http://127.0.0.1:8000/)。使用 Node.js 运行逻辑回归测试。

```bash
node --test tests/solaris.test.cjs
```

浏览器回归需要可选的 Playwright 开发工具。

```bash
npm install --no-save --package-lock=false playwright
npx playwright install chromium
node --test tests/browser.test.cjs
```

如果已有 Chrome，也可以用 `SOLARIS_CHROME_CHANNEL=chrome node --test tests/browser.test.cjs` 运行浏览器回归。

## 代码结构

- `index.html` 和 `css/solaris.css` 分别提供页面结构和响应式样式。
- `js/catalog.js` 保存天体和导览资料，`js/simulation.js` 负责时钟、日期和轨道求值。
- `js/camera.js` 和 `js/input.js` 负责投影、跟随和手势，`js/render.js` 负责场景绘制，`js/body-art.js` 绘制天体表面和光照。
- `js/ui.js`、`js/audio.js`、`js/scene-link.js` 分别处理控件、音效和分享，`js/app.js` 连接各模块和渲染循环。

轨道路径在相同投影下复用，画面外的部分绘制会被跳过。模拟和镜头均静止时，画面在有交互时才重绘。

## 数据说明

天体资料参考 [NASA JPL 行星物理参数](https://ssd.jpl.nasa.gov/planets/phys_par.html) 和 [NASA JPL 卫星物理参数](https://ssd.jpl.nasa.gov/sats/phys_par/)。轨道尺度、天体大小、初始相位和表面纹理均为示意，卫星的演示公转速度有意放慢。模拟日期可重复定位到同一演示场景，适合观察运行关系。

[MIT](LICENSE) © Miracle-Tang
