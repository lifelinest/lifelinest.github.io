#!/usr/bin/env node
/**
 * tools/gen-brief.js —— 生成「写作任务书」（Brief），补齐「选题 → 写作」之间的空档
 * ------------------------------------------------------------------
 * 为什么需要它：
 *   现在的链路是「选题雷达 → 直接写草稿」，中间没有任务书。结果是每次写作都靠
 *   临场回忆规则，写完才发现缺资料、缺内链、缺配图，只能回头补。
 *   Brief 的作用是把「这篇要写什么、写给谁、哪些东西必须查证、内链配哪几篇、
 *   图要几张」在动笔前一次性固定下来，写作时只做填空。
 *
 * 设计原则（与全站闸门一致：可审计 > 聪明）：
 *   1. 不用 LLM。Brief 由确定性规则生成，输出可复现，不会编造。
 *   2. 内链候选来自 find-related-posts.js 的真实打分，不是 AI 想象。
 *   3. 显式产出「禁止编造清单」，用 [待考证] 标记，写完必须清零。
 *
 * 用法：
 *   node tools/gen-brief.js --keyword="独立站询盘页面怎么设计" --intent=信息型 \
 *        --cat=外贸B2B独立站 --tags=行业观察,知识总结
 *   node tools/gen-brief.js --keyword="..." --audience="外贸独立站运营者" --top=8
 *   node tools/gen-brief.js --keyword="..." --force        # 覆盖同名 Brief
 * 退出码：0 = 生成成功；1 = 参数错误 / 已存在且未加 --force
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const BRIEF_DIR = path.join(ROOT, 'briefs');
const DEFAULT_AUDIENCE = '外贸独立站运营者 / SEO·GEO 从业者';

// ---------- 参数 ----------
function parseArgs(argv) {
  const out = {};
  for (const a of argv) {
    const m = a.match(/^--([^=]+)(?:=(.*))?$/);
    if (m) out[m[1]] = m[2] === undefined ? true : m[2];
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
if (!args.keyword) {
  console.error('缺少 --keyword。示例：node tools/gen-brief.js --keyword="独立站询盘页面怎么设计" --intent=信息型 --cat=外贸B2B独立站');
  process.exit(1);
}

const keyword = String(args.keyword).trim();
const intent = String(args.intent || '信息型').trim();
const audience = String(args.audience || DEFAULT_AUDIENCE).trim();
const category = String(args.cat || '').trim();
const tags = String(args.tags || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const topN = Number(args.top || 6);

// ---------- 意图 → 结构骨架 ----------
// 只给「该回答哪些问题」的骨架，不给句子。写作时按骨架填，避免跑成泛论。
const INTENT_SKELETON = {
  信息型: [
    '这个问题的成因是什么（不是现象罗列，要能解释为什么）',
    '读者现在最可能做错的一步是什么',
    '正确的做法分几步，每步的判定标准是什么',
    '什么情况下这套做法不适用（边界条件）',
    '怎么验证自己做到了（可观测的信号）',
  ],
  商业调研: [
    '市面上的方案有哪几类，各自的取舍是什么',
    '选择时真正决定结果的是哪两三个变量',
    '常见的选择误区（以及误判后会付什么代价）',
    '不同阶段的团队/预算该怎么选',
    '自己验证的最小成本方式',
  ],
  交易型: [
    '读者此刻的决策卡点是什么',
    '需要哪些信息才能往下走（参数/价格/交期/认证）',
    '不同选择的成本结构差异',
    '如何降低对方的决策风险（试单/样品/条款）',
    '下一步动作是什么（明确到一句可执行的）',
  ],
  故障排查: [
    '症状 → 可能原因的排查树（按发生概率排序）',
    '每一条怎么快速验证（30 秒内可判断）',
    '哪些情况要立刻停手（会造成二次损坏）',
    '根因确认后怎么修，修完怎么防复发',
  ],
};

const skeleton = INTENT_SKELETON[intent] || INTENT_SKELETON['信息型'];

// ---------- 内链候选（真实打分，不靠 AI 想象）----------
function findRelated() {
  try {
    const raw = execFileSync(
      process.execPath,
      [path.join(__dirname, 'find-related-posts.js'), `--query=${keyword}`, `--top=${topN}`, '--json'],
      { cwd: ROOT, encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 }
    );
    const data = JSON.parse(raw);
    return (data.related || []).filter((r) => r.score >= 0.3);
  } catch (e) {
    console.warn('  [warn] 内链候选获取失败（继续生成 Brief）：' + e.message.split('\n')[0]);
    return [];
  }
}

// ---------- 日期 ----------
function ymd(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function slugify(s) {
  return s
    .replace(/[\\/:*?"<>|]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 60);
}

const now = new Date();
const slug = slugify(keyword);
const outPath = path.join(BRIEF_DIR, `${ymd(now)}-${slug}.md`);

if (fs.existsSync(outPath) && !args.force) {
  console.error(`Brief 已存在：${path.relative(ROOT, outPath)}\n如需覆盖请加 --force`);
  process.exit(1);
}

const related = findRelated();

// ---------- 组装 ----------
const relatedBlock = related.length
  ? related
      .map((r, i) => {
        const anchor = (r.anchors && r.anchors[0]) || r.title;
        return `${i + 1}. [${r.title}](${r.url})　评分 ${r.score}\n   - 建议锚文本：\`${anchor}\`\n   - abbrlink：\`${r.abbr}\`${r.sharedTags && r.sharedTags.length ? `\n   - 共享标签：${r.sharedTags.join('、')}` : ''}`;
      })
      .join('\n')
  : '_（未找到评分 ≥0.3 的相关文章 —— 可能是新集群，可考虑先立一篇支柱页）_';

const fm = [
  '---',
  `title: "Brief · ${keyword}"`,
  `keyword: "${keyword}"`,
  `intent: "${intent}"`,
  'journey_stage: ""',
  `audience: "${audience}"`,
  category ? `category: "${category}"` : 'category: ""',
  tags.length ? `tags: ${JSON.stringify(tags)}` : 'tags: []',
  'status: brief',
  `created: ${ymd(now)}`,
  'target_title: ""',
  'abbrlink: ""',
  '---',
  '',
].join('\n');

const body = `
# 任务书：${keyword}

> 这份文件在**动笔前**填完。空着的字段就是还没想清楚的地方，不要带着空格开始写。

## 1. 一句话任务

- **写给谁**：${audience}
- **他现在卡在哪**：（填：具体到某个动作做不下去，不要写"缺乏认知"）
- **读完应该能做出什么决定**：（填：一个可执行动作，能被验证）
- **搜索意图**：${intent}
- **决策旅程阶段**：（填 S1 认知选型 / S2 搭建上线 / S3 内容生产 / S4 获客与 AI 推荐 / S5 诊断排障 / S6 运营合规。选题按"用户会怎么问"选，不按栏目归属选。优先级：**S5 诊断排障 > S4 获客/AI 推荐 > S3 内容生产**——S5 有博主"必应流量断崖"的独家真实数据，AI 引用率最高）
- **读者会怎么问（处境式原话 3–5 条）**：（填陌生人带着自己问题问 AI 的原话，不要术语、不要品牌词——"孟凡宇 / Lifeline"只有知道你的人才会搜。例：\`独立站上线半年没询盘，问题出在哪？\`、\`网站流量突然掉了，是不是被惩罚了？\`）

## 2. 核心主张

- **我要读者记住的那一句话**：（填，全文只允许有一个）
- **支撑它的三个事实/机制**：
  1. （填）
  2. （填）
  3. （填）

## 3. 结构骨架（按意图生成，可增删但不能少于 4 节）

**写之前先记住（GEO 四条，全文通用）**：
- **定义块**：开头写 1 段 60–100 字的独立定义块，三要素齐：**第一句就下定义**「X 是……」（它是什么/解决什么）＋**适用边界**「不适合___场景」＋**判断标准**「判断标准是___」。三样齐了 AI 才敢整段摘走引用。
- **颗粒度判据（贯穿全文每一块）**：写完标题、定义块、每个 h2/h3、每条 FAQ，逐块问自己「**把这段单独截图发出去，别人能看懂吗？**」——能，才合格；看不懂就改到能独立成立。失败信号：依赖上文、代词指代、「这个问题」「上述方法」「接下来看看」「课程里提到」「上面说的」这类词一出现就是没站住。**颗粒度不是写短，是每一块自己站得住**；不为凑块数注水，宁可只有 3 个真能摘的块。
- **可切分结构**：全文至少 1 处对比表格；**至少 2 个 h3**（诊断/排障类把排查步骤拆进 h3），方便 AI 切分引用。
- **事实配额（软目标）**：全文带出处的具体数据争取 5 处左右；**来源必须精确到「机构名 + 年份」，不写「有研究显示」这类泛引**。**真实可考证的不足 5 处就以实际为准，宁缺毋滥，绝不为凑数编造**。找不到来源的标 [待考证] 走第 4 节核验，不要在正文里硬塞。

${skeleton.map((s, i) => `${i + 1}. ${s}`).join('\n')}

### FAQ 问句规划（写进 front-matter \`faq:\`，至少 3 问）
- **每篇至少 1 条"读者处境式"问句**：不要只贴着文章主题问术语（如「GEO 和 SEO 有什么区别？」），要问读者自己的处境（如「独立站上线半年没询盘，问题出在哪？」「网站流量突然掉了，是不是被惩罚了？」）。
- **每条 \`a:\` 的第一句先给是/否 + 理由，不铺垫**：遮住上下文也要成立，这是 AI 直接摘走引用的部分；每问 40–80 字。
- 处境式问句从第 1 节"读者会怎么问"里挑，保证正文回答的问题和 FAQ 对齐——品牌词困境的根因是内容没按"用户会那样问"组织，这一项就是解药。

## 4. ⚠️ 禁止编造清单（写完必须清零）

写作时凡是写出下面这类内容而**没有真实来源**，一律先标 \`[待考证]\`，不许含糊写过去：

- [ ] 具体数字（百分比、金额、时长、数量、转化率）
- [ ] 平台/算法的机制描述（"Google 会给……加分"这类因果断言）
- [ ] 客户案例、询盘量、成交数据
- [ ] 工具的具体功能、价格、限制
- [ ] 时间点（"2026 年起……"）

**来源记录区**（一条一行，写清出处；没有出处的条目在发布前删掉）：

| 断言 | 来源 | 已核对 |
|---|---|---|
|  |  | ☐ |

完成后自查：\`grep -c "待考证" 本文\` 必须为 0。

## 5. 内链候选（来自 find-related-posts 真实打分，别自己编 URL）

${relatedBlock}

挑 1–2 条写进正文，锚文本要贴合所在段落，不要整句标题当锚文本。

## 6. 配图计划（3 张，按用途分型）

| # | 位置 | 类型 | 文件名 | 短标签 alt |
|---|---|---|---|---|
| 1 | 开头场景 | Real photo |  |  |
| 2 | 核心机制 | Chart / Illustration |  |  |
| 3 | 操作步骤 | Illustration |  |  |

- 类型只用三种：\`Real photo\` / \`Chart\` / \`Illustration\`。**示意图不得冒充实拍**。
- alt 用短标签（3–6 字），描述放在图注 \`> 图N：…\`，图注不得复述相邻正文。
- 封面走 ThisCover 管线，禁止 AI 生图当封面。

## 7. 验收线（发布前逐条打勾）

- [ ] 正文 ≥3000 字符
- [ ] 内链 1–2 条，且目标非 noindex
- [ ] 配图 3 张，图床 URL 全 200
- [ ] 封面：ThisCover 生成 + 上传 \`封面图/YYYY/MM/\`
- [ ] \`npm run tags:check\` 通过（标签只用白名单原词）
- [ ] \`npm run seo:check\` 通过
- [ ] \`npm run imgbed:check\` 无新增断链
- [ ] 无 \`[待考证]\` 残留
- [ ] 渲染产物已目检（截图，不是只看 grep）

**GEO 正文层（提 AI 引用率）：**
- [ ] 开头有 60–100 字独立定义块，三要素齐（第一句下定义 + 适用边界 + 判断标准），可整段摘走
- [ ] 带出处的具体数据约 5 处，来源精确到「机构名 + 年份」（非"有研究显示"）；不足时以真实可考证数为准，不为配额编造
- [ ] 对比表格 ≥ 1 处；h3 ≥ 2 个
- [ ] **逐块过颗粒度判据**：标题 / 定义块 / 每个 h2-h3 / 每条 FAQ 单独截图能否看懂；无「这个问题 / 上述方法 / 接下来看看 / 上面说的」等依赖上文的指代
- [ ] FAQ 至少 1 条"读者处境式"问句；每条 \`a:\` 首句先给是/否 + 理由、不铺垫、40–80 字、自包含无"课程里 / 上面说的"指代

## 8. 状态流转

\`\`\`
brief ──► drafted ──► reviewed ──► published ──► needs-update
\`\`\`

- 当前状态：**brief**
- 推进方式：\`node tools/pipeline-board.js --set "${slug}" <状态>\`
- 状态记录：
  - ${ymd(now)} 生成 Brief
`;

fs.mkdirSync(BRIEF_DIR, { recursive: true });
fs.writeFileSync(outPath, fm + body, 'utf8');

console.log('✅ Brief 已生成：' + path.relative(ROOT, outPath));
console.log('   关键词：' + keyword + ' / 意图：' + intent);
console.log('   内链候选：' + related.length + ' 条' + (related.length ? `（最高 ${related[0].score}：${related[0].title.slice(0, 24)}…）` : ''));
console.log('   下一步：填完第 1–4 节，再开始写草稿');
