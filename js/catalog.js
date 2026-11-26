(() => {
"use strict";

/* ---------- 天体档案 ----------
   数据参考：NASA Planetary Fact Sheet（直径/公转周期/距日）
   轨道初相位采用示意值
   note:  目标音阶频率（切目标时播放） */
const BODIES = [
  { id:"mercury", name:"水星", en:"MERCURY", r:  78, size: 3.4, dia:"4,879 km", per:"88 天",  dist:"0.39 AU", type:"岩质行星", spin:"58.6 天", mcnt:"0",
    base:"#b8a798", dark:"#4a4038", glow:null, note: 440,
    marks:[[0.2,0.2,0.18,0.18,"#8a7f72",0.5],[0.65,-0.25,0.14,0.14,"#8a7f72",0.45],[0.45,-0.4,0.1,0.1,"#938879",0.4]],
    fun:"太阳系最小的行星。水星的一个太阳日约为 176 个地球日，相当于两个水星年。",
    hist:"水手 10 号 1974 年首次飞掠；信使号 2011–15 年环绕测绘；贝皮可伦坡号于 2026 年 11 月 21 日进入水星轨道。" },
  { id:"venus",   name:"金星", en:"VENUS",   r: 112, size: 5.6, dia:"12,104 km", per:"225 天", dist:"0.72 AU", type:"岩质行星", spin:"243 天（逆行）", mcnt:"0",
    base:"#f0d9a8", dark:"#7a5f3a", glow:"rgba(255,220,150,.16)", note: 494,
    marks:[[0.25,0,0.6,0.22,"#fff2cf",0.28],[0.7,0.3,0.5,0.2,"#e8c890",0.25]],
    fun:"温室效应失控的世界，表面 464°C，还是逆向自转。",
    hist:"金星 7 号 1970 年完成首次地外天体软着陆；麦哲伦号用雷达揭开浓云之下的地表。" },
  { id:"earth",   name:"地球", en:"EARTH",   r: 150, size: 6.0, dia:"12,742 km", per:"365 天", dist:"1.00 AU", type:"岩质行星", spin:"23.9 小时", mcnt:"1 · 月球",
    base:"#6fb7e8", dark:"#123a6e", glow:"rgba(120,190,255,.22)", note: 523,
    marks:[[0.15,0.1,0.55,0.5,"#3f8f4f",0.55],[0.55,-0.35,0.4,0.35,"#4a9a58",0.5],[0.82,0.35,0.45,0.4,"#3a8a4a",0.5]],
    clouds:[[0.08,-0.18,0.5,0.15,"#ffffff",0.42],[0.4,0.22,0.42,0.13,"#ffffff",0.36],[0.7,-0.32,0.34,0.11,"#ffffff",0.32],[0.92,0.05,0.3,0.1,"#ffffff",0.3]],
    cap:true, city:true,
    fun:"目前目前已知唯一存在生命的行星。",
    hist:"不必派探测器——我们就住在这里。1961 年加加林成为首位进入太空的人类。",
    moonIds:["moon"] },
  { id:"mars",    name:"火星", en:"MARS",    r: 192, size: 4.6, dia:"6,779 km", per:"687 天", dist:"1.52 AU", type:"岩质行星", spin:"24.6 小时", mcnt:"2 · 火卫一二",
    base:"#e8825a", dark:"#6e2c1a", glow:"rgba(255,140,100,.12)", note: 587,
    marks:[[0.3,0.15,0.5,0.3,"#8a3c22",0.4],[0.7,-0.3,0.35,0.25,"#7a3220",0.35]], cap:true,
    fun:"奥林帕斯山高约 22 km，是太阳系最高的山峰。",
    hist:"海盗 1 号 1976 年首次着陆；毅力号 2021 年抵达杰泽罗陨石坑；机智号直升机于 2024 年完成飞行任务。" },
  { id:"jupiter", name:"木星", en:"JUPITER", r: 268, size: 15,  dia:"139,820 km", per:"11.9 年", dist:"5.20 AU", type:"气态巨行星", spin:"9.9 小时", mcnt:"95",
    base:"#e8c39a", dark:"#7a4a2c", glow:null, note: 659,
    bands: true,
    marks:[[0.3,-0.45,0.3,0.12,"#f0e0c8",0.4],[0.75,0.4,0.25,0.1,"#e8d0b0",0.35],[0.67,0.3,0.22,0.13,"#c2523a",0.5]],
    fun:"大红斑是一场持续了至少 350 年的风暴，能装下整个地球。",
    hist:"旅行者号 1979 年拍下大红斑特写；伽利略号 1995–2003 年环绕；朱诺号至今仍在勘察。",
    moonIds:["io", "europa", "ganymede", "callisto"] },
  { id:"saturn",  name:"土星", en:"SATURN",  r: 340, size: 12.5,dia:"116,460 km", per:"29.5 年", dist:"9.58 AU", type:"气态巨行星", spin:"10.7 小时", mcnt:"146 · 含土卫六",
    base:"#eeddb2", dark:"#8a6f42", glow:null, note: 784,
    marks:[[0.3,0.1,0.55,0.16,"#d8c090",0.3],[0.75,-0.3,0.45,0.14,"#c8b080",0.25]],
    ring: true,
    fun:"平均密度比水还低——如果有足够大的浴缸，它能浮起来。",
    hist:"卡西尼号 2004–2017 年环绕十三年，最终冲入土星大气化作流星谢幕；惠更斯号则登陆了土卫六。" },
  { id:"uranus",  name:"天王星", en:"URANUS", r: 408, size: 9,  dia:"50,724 km", per:"84 年",  dist:"19.2 AU", type:"冰巨行星", spin:"17.2 小时（侧躺）", mcnt:"28",
    base:"#a8e6e2", dark:"#2c6a72", glow:"rgba(150,235,230,.14)", note: 880,
    ring: { rot: -1.32, thin: true },
    fun:"自转轴倾斜 98°，几乎是「躺着」绕太阳滚动。",
    hist:"1986 年旅行者 2 号迄今唯一一次到访——短短几小时飞掠，改写了我们对它的全部认知。" },
  { id:"neptune", name:"海王星", en:"NEPTUNE", r: 470, size: 8.6,dia:"49,244 km", per:"164.8 年", dist:"30.1 AU", type:"冰巨行星", spin:"16.1 小时", mcnt:"16",
    base:"#6f8fe8", dark:"#1c2a6e", glow:"rgba(120,150,255,.16)", note: 988,
    marks:[[0.35,0.05,0.3,0.18,"#2a3a9a",0.6]],
    fun:"风速可达 2,100 km/h，是太阳系最狂暴的大气。",
    hist:"1989 年旅行者 2 号飞掠，至今仍是唯一访客，它带回的特写仍是海王星最好的照片。" },
  { id:"pluto",   name:"冥王星", en:"PLUTO",  r: 530, size: 2.2, dia:"2,376 km", per:"248 年", dist:"39.5 AU", type:"矮行星", spin:"6.4 天", mcnt:"5 · 冥卫一等",
    base:"#cbb8a0", dark:"#5a4a3a", glow:null, note: 1046,
    marks:[[0.4,0.1,0.45,0.3,"#b09a80",0.4],[0.25,-0.3,0.2,0.2,"#e8dcc8",0.3]],
    fun:"2006 年被「降级」为矮行星，但心形冰原让它始终最受欢迎。",
    hist:"新视野号飞行 9 年半、跨越 48 亿公里，2015 年为心形冰原拍下第一张清晰定妆照。" },
];
const sun = { id:"sun", name:"太阳", en:"SOL", size: 30, dia:"1,392,700 km", per:"绕银心 ~2.3 亿年", dist:"0 AU · 万物基准",
  type:"G2V 黄矮星", spin:"~25 天（赤道）",
  viewZoom: 2.6, note: 220,
  fun:"占整个太阳系质量的 99.86%，每秒把 400 万吨物质变成光。",
  hist:"帕克探测器 2024 年 12 月以约 191 km/s 掠过太阳附近，创下人造物体速度纪录。" };

/* ---------- 彗星 ---------- */
const comet = {
  id:"comet", a:300, e:0.7, size:2.2, periodYears:76, phase:1.2,
  name:"示意彗星", en:"DEMO COMET", dia:"—", per:"76 年（示意）", dist:"随轨道变化",
  type:"冰尘天体", spin:"—",
  viewZoom: 3.2, note: 1175, omega: 2.0,
  fun:"冰与尘埃构成的「脏雪球」，逼近太阳时升华喷尾，离子尾大致背向太阳，尘埃尾通常弯曲。",
  hist:"2014 年罗塞塔号环绕 67P 彗星，菲莱着陆器完成人类首次彗星登陆。",
};

const { TAU, clamp } = Solaris;
const planetPeriods = [0.24085, 0.6152, 1, 1.8808, 11.862, 29.457, 84.017, 164.79, 247.94];
const planetPhases = [0.25, 0.98, 2.1, 3.7, 5.4, 0.8, 3.3, 5.8, 4.4];
for (const [i, planet] of BODIES.entries()) {
  planet.periodYears = planetPeriods[i];
  planet.phase = planetPhases[i];
  planet.viewZoom = clamp(95 / planet.size, 1.6, 6.2);
}

const satelliteSources = [
  ["NASA JPL · 卫星物理参数", "https://ssd.jpl.nasa.gov/sats/phys_par/"],
  ["NASA JPL · 卫星轨道参数", "https://ssd.jpl.nasa.gov/sats/elem/sep.html"],
];

const MOONS = [
  { id:"moon", name:"月球", en:"MOON", parentId:"earth", r:18, size:2.4, periodDays:27.32, orbitKm:384400,
    dia:"3,475 km", base:"#c9c9d4", dark:"#555560",
    fun:"月球与地球潮汐锁定，所以我们主要看到同一面。",
    hist:"1969 年，阿波罗 11 号完成首次载人登月。" },
  { id:"io", name:"伊奥", en:"IO", parentId:"jupiter", r:24, size:1.8, periodDays:1.77, orbitKm:421800,
    dia:"3,643 km", base:"#e8d9a0", dark:"#6a5a3a",
    fun:"木星和其他大卫星的引力使伊奥受到潮汐加热，它是太阳系火山活动最强的天体。",
    hist:"1979 年，旅行者 1 号发现了伊奥上的活动火山。" },
  { id:"europa", name:"欧罗巴", en:"EUROPA", parentId:"jupiter", r:33, size:1.7, periodDays:3.55, orbitKm:671100,
    dia:"3,122 km", base:"#d8e8e0", dark:"#5a6a62",
    fun:"冰壳下很可能存在全球性液态海洋。",
    hist:"伽利略号的磁场观测为冰下海洋提供了证据。" },
  { id:"ganymede", name:"盖尼米德", en:"GANYMEDE", parentId:"jupiter", r:44, size:2.7, periodDays:7.15, orbitKm:1070400,
    dia:"5,262 km", base:"#c8b890", dark:"#5a4a32",
    fun:"太阳系最大的卫星，比水星还大，也是已知唯一拥有自身磁场的卫星。",
    hist:"伽利略号探测到了它的内禀磁场。" },
  { id:"callisto", name:"卡里斯托", en:"CALLISTO", parentId:"jupiter", r:58, size:2.4, periodDays:16.69, orbitKm:1882700,
    dia:"4,821 km", base:"#b0a898", dark:"#4a4438",
    fun:"卡里斯托遍布撞击坑，是四颗伽利略卫星中离木星最远的一颗。",
    hist:"伽利略号多次飞掠卡里斯托，带回了表面地貌与磁场资料。" },
];
const PLANET_SOURCE = ["NASA JPL · 行星物理参数", "https://ssd.jpl.nasa.gov/planets/phys_par.html"];
const SOURCES = {
  sun:[["NASA · 帕克太阳探测器", "https://science.nasa.gov/mission/parker-solar-probe/"]],
  mercury:[["ESA · 贝皮可伦坡号入轨", "https://www.esa.int/articles/about-us/directorates/science/bepicolombo/latest-updates-bepicolombo-s-arrival-at-mercury"]],
  mars:[["NASA · 机智号任务", "https://science.nasa.gov/mission/mars-2020-perseverance/ingenuity-mars-helicopter/"]],
  comet:[["ESA · 罗塞塔任务", "https://www.esa.int/Science_Exploration/Space_Science/Rosetta"]],
};
const byId = new Map([sun, ...BODIES, comet, ...MOONS].map(body => [body.id, body]));

for (const [i, moon] of MOONS.entries()) {
  moon.type = "天然卫星";
  moon.parent = byId.get(moon.parentId);
  moon.phase = i * TAU / MOONS.length + 0.4;
  // 放慢卫星的示意公转，避免 1× 下每秒转数圈。
  moon.periodYears = moon.periodDays * 30 / 365.25;
  moon.per = `${moon.periodDays} 天`;
  moon.spin = "同步自转";
  moon.viewZoom = 9;
  moon.note = 680 + i * 43;
  moon.sources = satelliteSources;
}
for (const body of BODIES) body.sources = [PLANET_SOURCE, ...(SOURCES[body.id] || [])];
sun.sources = SOURCES.sun;
comet.sources = SOURCES.comet;
byId.get("mercury").checkedOn = "2026-11-26";
byId.get("mars").checkedOn = "2026-11-26";

const tours = [
  { id:"earth-moon", name:"地球与月球", steps:[
    { body:"earth", title:"从地球出发", text:"地球绕太阳公转，月球同时围绕地球运行。先观察地球附近的小圆轨道。" },
    { body:"moon", title:"看看潮汐锁定的月球", text:"月球每绕地球一周，自身也转一周，所以我们从地球上主要看到同一面。" },
    { body:"earth", title:"回到地月系统", text:"月球直径约为地球的四分之一。关闭导览后，可以在天体对比中查看两者的尺寸和周期。" },
  ] },
  { id:"galilean", name:"木星的四颗大卫星", steps:[
    { body:"jupiter", title:"木星和它的大卫星", text:"从内向外依次是伊奥、欧罗巴、盖尼米德和卡里斯托。" },
    { body:"io", title:"伊奥上的火山", text:"木星和其他卫星的引力不断改变伊奥所受的潮汐力，为它的火山活动提供热量。" },
    { body:"europa", title:"欧罗巴的冰下海洋", text:"冰壳下可能存在全球性液态海洋，探测器要寻找能说明海洋组成与状态的证据。" },
    { body:"ganymede", title:"盖尼米德的磁场", text:"太阳系最大的卫星拥有自身磁场，也会受到木星磁场的影响。" },
    { body:"callisto", title:"卡里斯托的撞击坑", text:"远离木星的卡里斯托表面遍布撞击坑，保留了漫长的撞击历史。" },
  ] },
];

Solaris.catalog = { sun, planets:BODIES, comet, moons:MOONS, primary:[sun, ...BODIES, comet], byId, tours };
})();
