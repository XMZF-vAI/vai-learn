// vAI LEARN · 评审演示种子题目
//
// 用途：仅在 DEMO_MODE=1 的部署（go.learn.xmzf.space）生效。
// 种子题目由一个固定的虚拟属主 demo_seed 持有，评审访客只读；
// 访客自己拍题/提问产生的数据写入各自的访客 uid，互不可见、互不影响生产库。
//
// 正文严格遵循 AGENT_PROMPT 约定的受限 HTML 片段格式：
//   va-read / va-plan / va-solve / va-fig / va-ans / va-warn / va-check
// SVG 约束：viewBox 0 0 480 320，width 100%，线宽≥2，字号≥13，配色仅用五色。

export const SEED_OWNER = 'demo_seed';

const svgPythagoras = [
  '<svg viewBox="0 0 480 320" width="100%" role="img">',
  '<polygon points="100,270 100,110 310,270" fill="none" stroke="#4f6cf7" stroke-width="2.5"/>',
  '<path d="M100 242 L126 242 L126 268" fill="none" stroke="#6b7280" stroke-width="2"/>',
  '<circle cx="100" cy="110" r="4" fill="#4f6cf7"/>',
  '<circle cx="310" cy="270" r="4" fill="#4f6cf7"/>',
  '<circle cx="100" cy="270" r="4" fill="#4f6cf7"/>',
  '<text x="88" y="104" font-size="14" fill="#6b7280" text-anchor="end">A</text>',
  '<text x="320" y="276" font-size="14" fill="#6b7280">B</text>',
  '<text x="88" y="286" font-size="14" fill="#6b7280" text-anchor="end">C</text>',
  '<text x="82" y="212" font-size="13" fill="#f59f00" text-anchor="end">3</text>',
  '<text x="204" y="262" font-size="13" fill="#f59f00">4</text>',
  '<text x="176" y="196" font-size="14" fill="#e8663c">AB = ?</text>',
  '</svg>',
].join('');

const svgParabola = [
  '<svg viewBox="0 0 480 320" width="100%" role="img">',
  '<path d="M40 270 L440 270" fill="none" stroke="#6b7280" stroke-width="2"/>',
  '<path d="M240 300 L240 40" fill="none" stroke="#6b7280" stroke-width="2"/>',
  '<path d="M240 20 L240 32 M240 260 L240 272 M100 270 L100 282 M380 270 L380 282" fill="none" stroke="#6b7280" stroke-width="2"/>',
  '<text x="444" y="276" font-size="13" fill="#6b7280">x</text>',
  '<text x="248" y="32" font-size="13" fill="#6b7280">y</text>',
  '<text x="96" y="296" font-size="13" fill="#6b7280" text-anchor="middle">-2</text>',
  '<text x="236" y="296" font-size="13" fill="#6b7280" text-anchor="middle">0</text>',
  '<text x="376" y="296" font-size="13" fill="#6b7280" text-anchor="middle">2</text>',
  '<path d="M100 240 Q240 300 380 240" fill="none" stroke="#e8663c" stroke-width="2.5"/>',
  '<circle cx="240" cy="270" r="4" fill="#31a24c"/>',
  '<path d="M240 270 L240 300" fill="none" stroke="#31a24c" stroke-width="2" stroke-dasharray="4 4"/>',
  '<text x="250" y="284" font-size="13" fill="#31a24c">顶点 (2, -1)</text>',
  '</svg>',
].join('');

const svgSimilar = [
  '<svg viewBox="0 0 480 320" width="100%" role="img">',
  '<polygon points="60,270 60,170 200,270" fill="none" stroke="#4f6cf7" stroke-width="2.5"/>',
  '<polygon points="260,270 260,110 460,270" fill="none" stroke="#4f6cf7" stroke-width="2.5"/>',
  '<text x="52" y="164" font-size="13" fill="#6b7280" text-anchor="end">A</text>',
  '<text x="204" y="276" font-size="13" fill="#6b7280">B</text>',
  '<text x="52" y="286" font-size="13" fill="#6b7280" text-anchor="end">C</text>',
  '<text x="252" y="104" font-size="13" fill="#6b7280" text-anchor="end">D</text>',
  '<text x="464" y="276" font-size="13" fill="#6b7280">E</text>',
  '<text x="252" y="286" font-size="13" fill="#6b7280" text-anchor="end">F</text>',
  '<text x="112" y="238" font-size="13" fill="#f59f00">3</text>',
  '<text x="122" y="196" font-size="13" fill="#f59f00">4</text>',
  '<text x="336" y="238" font-size="13" fill="#f59f00">6</text>',
  '<text x="352" y="182" font-size="13" fill="#f59f00">8</text>',
  '<text x="196" y="120" font-size="13" fill="#e8663c">△ABC ∽ △DEF</text>',
  '</svg>',
].join('');

export const SEED_TOPICS = [
  {
    id: '5e3a1c0d2f41',   // 十六进制：worker 路由正则仅接受 [a-f0-9]+
    imagePath: '/seed/seed-pythagoras.png',
    title: '勾股定理求斜边（示例）',
    category: '数学',
    snippet: '直角三角形 ABC 中，∠C = 90°，AC = 3，BC = 4，求 AB 的长。',
    image: 'seed-pythagoras.png',
    knowledge: ['勾股定理', '直角三角形', '勾股定理逆定理'],
    mastery: 92,
    question: '如图，在直角三角形 ABC 中，∠C = 90°，AC = 3，BC = 4，求 AB 的长。',
    answer: [
      '<section class="va-card va-read">题目理解：在直角三角形 ABC 中，∠C = 90°，已知两条直角边 AC = 3、BC = 4，求斜边 AB 的长度。</section>',
      '<section class="va-card va-plan">思路点拨：本题考查勾股定理的直接应用。识别出 ∠C = 90° 后，三角形 ABC 是直角三角形，斜边 AB 是最长的边，直接用 a² + b² = c² 求解即可。</section>',
      '<section class="va-card va-solve"><ol class="va-steps">',
      '<li class="va-step"><h4>写出勾股定理</h4><p>在直角三角形中，两直角边的平方和等于斜边的平方，即 a² + b² = c²。</p></li>',
      '<li class="va-step"><h4>对应三条边</h4><p>斜边是 AB（∠C = 90°，AB 为 AB 所对的角 C 的邻边）。两条直角边是 AC = 3 与 BC = 4。</p></li>',
      '<li class="va-step"><h4>代入计算</h4><p>AB² = AC² + BC² = 3² + 4² = 9 + 16 = 25。</p></li>',
      '<li class="va-step"><h4>开方求边长</h4><p>因为边长为正数，所以 AB = √25 = 5。</p></li>',
      '</ol></section>',
      `<section class="va-card va-fig">${svgPythagoras}<details class="va-draw"><summary>怎么画这张图</summary><ol><li>先画一条水平底边作为 BC，向左上方作垂线段作为 AC，垂足处标出直角符号。</li><li>连接 A 与 B，得到斜边 AB。</li><li>在 AC 旁标 3、BC 旁标 4，在 AB 上方写 AB = ?。</li></ol></details></section>`,
      '<div class="va-ans">AB = 5</div>',
      '<div class="va-warn">易错提醒：最容易错的是把斜边当成已知条件代入，或者算出 AB² = 25 后直接写成 AB = 25。记住边长要开方，且开方取正值。</div>',
      '<div class="va-check">检查理解：换一个直角三角形试试——如果 AC = 5、BC = 12，那么 AB 等于多少？请先在草稿纸上画个图再动笔算。</div>',
    ].join(''),
  },
  {
    id: '7b2d4e6f8a03',   // 十六进制：worker 路由正则仅接受 [a-f0-9]+
    imagePath: '/seed/seed-quadratic.png',
    title: '二次函数最值与图象（示例）',
    category: '数学',
    snippet: '已知二次函数 y = x² - 4x + 3，求最小值及取得最小值时 x 的值，并画出图象。',
    image: 'seed-quadratic.png',
    knowledge: ['二次函数最值', '配方法', '顶点坐标'],
    mastery: 74,
    question: '已知二次函数 y = x² - 4x + 3，求它的最小值，以及取得最小值时 x 的值，并画出它在平面直角坐标系中的大致图象。',
    answer: [
      '<section class="va-card va-read">题目理解：二次函数 y = x² - 4x + 3，需要求出它的最小值、取得最小值时 x 的值，并画出大致图象。</section>',
      '<section class="va-card va-plan">思路点拨：二次函数求最值有配方法和公式法两条路。配方法能把式子写成顶点式，直接看出顶点和最小值，也是画图象最方便的形式。二次项系数为正，开口向上，所以顶点就是最低点。</section>',
      '<section class="va-card va-solve"><ol class="va-steps">',
      '<li class="va-step"><h4>配方化成顶点式</h4><p>y = x² - 4x + 3 = (x² - 4x + 4) - 4 + 3 = (x - 2)² - 1。</p></li>',
      '<li class="va-step"><h4>读出顶点</h4><p>顶点式 y = (x - h)² + k 中，顶点为 (h, k)。这里 h = 2，k = -1，所以顶点是 (2, -1)。</p></li>',
      '<li class="va-step"><h4>确定最值</h4><p>(x - 2)² ≥ 0 恒成立，所以 y ≥ -1。当且仅当 x - 2 = 0 即 x = 2 时取到等号。</p></li>',
      '<li class="va-step"><h4>补充图象信息</h4><p>二次项系数为 1 > 0，开口向上；对称轴为直线 x = 2；与 y 轴交于 (0, 3)，与 x 轴交于 (1, 0) 和 (3, 0)。</p></li>',
      '</ol></section>',
      `<section class="va-card va-fig">${svgParabola}<details class="va-draw"><summary>怎么画这张图</summary><ol><li>画平面直角坐标系，标出 x 轴、y 轴与原点。</li><li>描出抛物线顶点在 (2, -1)，开口向上，用一条对称虚线 x = 2 标出对称轴。</li><li>再标出与坐标轴的交点 (0, 3)、(1, 0)、(3, 0)，用光滑曲线依次连起来。</li></ol></details></section>`,
      '<div class="va-ans">最小值为 -1，此时 x = 2；顶点为 (2, -1)，对称轴是直线 x = 2，开口向上。</div>',
      '<div class="va-warn">易错提醒：配方时 -4x 要拆成 -2x 和 -2x，加 4 就要减 4，别漏掉最后的 -1。另外顶点式 y = (x-h)² + k 的顶点是 (h, k)，不是 (k, h)。</div>',
      '<div class="va-check">检查理解：把 y = x² - 4x + 3 改成 y = (x-2)² - 1 之后，为什么说 y 不可能比 -1 更小？请用"平方项非负"这句话把理由讲完整。</div>',
    ].join(''),
  },
  {
    id: '9c1f3a5b7d26',   // 十六进制：worker 路由正则仅接受 [a-f0-9]+
    title: '相似三角形与相似比（示例）',
    category: '数学',
    snippet: '两个直角三角形对应角相等，求第三个直角三角形的边长。',
    knowledge: ['相似三角形', '相似比', '勾股定理'],
    mastery: 66,
    question: '如图，△ABC 与 △DEF 相似，∠C = ∠F = 90°，AC = 3，BC = 4，DE = 8，求 DF 的长。',
    answer: [
      '<section class="va-card va-read">题目理解：△ABC 与 △DEF 是相似三角形，两个直角对应 AC ↔ DE、BC ↔ DF。已知 AC = 3、BC = 4、DE = 8，求 DF。</section>',
      '<section class="va-card va-plan">思路点拨：相似三角形的一切对应边成比例。先写出对应关系定出相似比，再由比例式求未知边。如果最后还要求第三条边，再用一次勾股定理。</section>',
      '<section class="va-card va-solve"><ol class="va-steps">',
      '<li class="va-step"><h4>确定对应顺序</h4><p>由 ∠C = ∠F = 90° 且 △ABC ∽ △DEF，得 AC ↔ DE，BC ↔ DF，AB ↔ EF。</p></li>',
      '<li class="va-step"><h4>求相似比</h4><p>DE ÷ AC = 8 ÷ 3，即大三角形是小三角形的 8/3 倍。</p></li>',
      '<li class="va-step"><h4>列比例式求 DF</h4><p>DF ÷ BC = DE ÷ AC = 8/3，所以 DF = 4 × 8/3 = 32/3。</p></li>',
      '</ol></section>',
      `<section class="va-card va-fig">${svgSimilar}<details class="va-draw"><summary>怎么画这张图</summary><ol><li>左边画一个较小的直角三角形 AC = 3、BC = 4。</li><li>右边画一个按 8:3 放大的直角三角形 DE = 8、DF = 32/3。</li><li>在两个三角形旁分别标注顶点字母与已知边长，并写上相似符号。</li></ol></details></section>`,
      '<div class="va-ans">DF = 32/3</div>',
      '<div class="va-warn">易错提醒：相似比要对应着用。DE = 8 对应的是 AC = 3，不是 BC = 4。比例写反会得到完全错误的结果，写之前先把对应关系列清楚。</div>',
      '<div class="va-check">检查理解：按上面的比例，EF 应该是多少？请自己算一遍，再用 AB 与 EF 的比值验证一下比例是否一致。</div>',
    ].join(''),
  },
  {
    id: '2e8c4a6f9b14',   // 十六进制：worker 路由正则仅接受 [a-f0-9]+
    title: '行程问题列方程（示例）',
    category: '数学',
    snippet: '甲乙两地相距 240 千米，两车相向而行，求相遇所需时间。',
    knowledge: ['一元一次方程', '行程问题', '列方程解应用题'],
    mastery: 85,
    question: '甲、乙两地相距 240 千米。一辆汽车从甲地以 60 千米/时的速度开往乙地，同时另一辆汽车从乙地以 40 千米/时的速度开往甲地，两车相遇时距甲地多少千米？',
    answer: [
      '<section class="va-card va-read">题目理解：两车从相距 240 千米的两地同时相向开出，速度分别为 60 千米/时和 40 千米/时，求相遇点距甲地的距离。</section>',
      '<section class="va-card va-plan">思路点拨：行程问题的核心关系是"路程 = 速度 × 时间"。相遇时两车行驶的时间相同，设相遇时间为 t 小时，则总路程 = (60 + 40) × t = 240，先解出 t，再算相遇点距甲地的距离。</section>',
      '<section class="va-card va-solve"><ol class="va-steps">',
      '<li class="va-step"><h4>设未知数</h4><p>设两车相遇需要 t 小时。</p></li>',
      '<li class="va-step"><h4>列方程</h4><p>相遇时两车合起来正好走完全程：(60 + 40) × t = 240，即 100t = 240。</p></li>',
      '<li class="va-step"><h4>解方程</h4><p>t = 2.4 小时。</p></li>',
      '<li class="va-step"><h4>求所求</h4><p>相遇点距甲地 60 × 2.4 = 144 千米。</p></li>',
      '</ol></section>',
      '<div class="va-ans">相遇时距甲地 144 千米（用时 2.4 小时）。</div>',
      '<div class="va-warn">易错提醒：相遇问题里"速度和"是两人（车）速度之和，不是差。另外 240 ÷ 100 = 2.4，别写成 24 小时。</div>',
      '<div class="va-check">检查理解：算出的 144 千米合理吗？请用 240 - 144 = 96 千米验证一下另一辆车在这段时间里走的路程是不是 40 × 2.4。</div>',
    ].join(''),
  },
  {
    id: '4d7b1f3a5c68',   // 十六进制：worker 路由正则仅接受 [a-f0-9]+
    title: '欧姆定律与电阻计算（示例）',
    category: '物理',
    snippet: '已知电源电压与定值电阻阻值，求通过电路的电流与消耗的电功率。',
    knowledge: ['欧姆定律', '串联电路', '电功率'],
    mastery: 71,
    question: '一个定值电阻 R = 20 Ω 接在电压 U = 6 V 的电源两端。求通过电阻的电流 I，以及电阻消耗的电功率 P。',
    answer: [
      '<section class="va-card va-read">题目理解：定值电阻 R = 20 Ω 两端电压 U = 6 V，求电流 I 与电功率 P。</section>',
      '<section class="va-card va-plan">思路点拨：先由欧姆定律 I = U / R 求出电流，再由 P = UI 求电功率。注意电阻是纯电阻电路，电功率也可以用 P = I²R 或 P = U²/R，结果一致。</section>',
      '<section class="va-card va-solve"><ol class="va-steps">',
      '<li class="va-step"><h4>求电流</h4><p>I = U / R = 6 V ÷ 20 Ω = 0.3 A。</p></li>',
      '<li class="va-step"><h4>求电功率</h4><p>P = UI = 6 V × 0.3 A = 1.8 W。</p></li>',
      '<li class="va-step"><h4>用另一条公式验算</h4><p>P = I²R = (0.3 A)² × 20 Ω = 0.09 × 20 = 1.8 W，两种方法结果一致。</p></li>',
      '</ol></section>',
      '<div class="va-ans">I = 0.3 A，P = 1.8 W</div>',
      '<div class="va-warn">易错提醒：单位要带对。电流用安培（A），电阻用欧姆（Ω），电功率用瓦特（W）。代入公式前先把单位统一成国际单位。</div>',
      '<div class="va-check">检查理解：如果电源电压变成 12 V，电阻不变，电流和电功率各变成原来的几倍？请先想一想再算，看看和欧姆定律、串联电路的关系对不对得上。</div>',
    ].join(''),
  },
];
