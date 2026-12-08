# GitHub优质开源项目合集 · 更新状态台账
> 对应文章：source/_posts/GitHub优质开源项目合集.md（abbrlink: e0822f31，noindex: true）
> 本台账由「周更自动化」维护：每次增量更新后追加一条记录，并刷新全量统计，用于持续监控文章健康状况。

## 工具与方法（固化于 2026-10-16）
- **可复用插入脚本**：`D:/1/1/Blog/.internal/gh-collection-inject.py`（托管 Python 调用）。
  - 入参：`--article <md> --insertions <json>`，json 为 `[{ "category": "二、系统&桌面增强", "block": "### N. 项目名\n..." }]`。
  - 特性：归一化匹配标题（忽略空格与 `&`；标题里 `&` 实为转义 `\&`），按分类把 block 插到该分类最后 `### ` 之后、下一个 `## ` 之前；空分类也能插；首行去重，**幂等可重复跑**。
- **采集口径**：GitHub 搜索 API 未认证 60 次/小时常 403 → 改用 REST 单仓接口 `api.github.com/repos/<owner>/<repo>` 取真实 star/描述；WebSearch 周报做发现源。
- **红线**：只改 source + 台账，绝不自动部署/推送。

## 统计口径
- 累计项目数 = 文章中所有【开源地址】github.com 链接的去重计数
- 分类计数 = 10 大分类下各自的项目数
- 空分类 = 仅有标题、无实际项目的分类

## 基线盘点（2026-10-16，手动）
- 累计项目数：**4**
- 各分类计数：
  - 一、AI 智能生产力：2（Next AI Draw.io、DeepSeek Harness）
  - 二、系统&桌面增强：0（空）
  - 三、个人私有化部署：0（空）
  - 四、办公&学习提效：0（空）
  - 五、多媒体创作处理：1（VideoHub）
  - 六、网络&连接工具：0（空）
  - 七、数据&文件处理：0（空）
  - 八、开发&编程工具：0（空）
  - 九、安全&隐私防护：1（CipherTalk）
  - 十、趣味&实用黑科技：0（空）
- 空分类数：7
- 已知缺陷（非周更范围，待人工修）：第 75 行 DeepSeek Harness 外链为 `link.wtturl.cn` 中转链，应改为 `https://github.com/deepseek-ai/deepseek-harness`；正文另有不完整链接 `https://github.com/deepseek`

## 当前盘点（2026-12-08 手动增补后）
- 累计项目数：**35**（github.com 有效直链去重 34 + 1 条 DeepSeek Harness 存量 wtturl 中转链；较 12-07 +1，为手动增补 Unlimited-SVG。另有 1 条残缺 `https://github.com/deepseek` 不计入）
- 各分类计数：
  - 一、AI 智能生产力：3（Next AI Draw.io、DeepSeek Harness、openrig）
  - 二、系统&桌面增强：2（Pake、optimizerDuck）✅本次+1
  - 三、个人私有化部署：4（WeKnora、Coolify、LibreTranslate、Sure）
  - 四、办公&学习提效：3（AFFiNE、OpenWorker、Univer）
  - 五、多媒体创作处理：7（VideoHub、VoiceStudio、ComfyUI、FFmpeg Skill、AutoClip、Concat、Unlimited-SVG）✅12-08+1
  - 六、网络&连接工具：3（yoinks、Mister Download Manager、Ghost Downloader 3）
  - 七、数据&文件处理：3（liteparse、Graphify、MarkItDown）✅本次+1
  - 八、开发&编程工具：5（OpenCodeReview、OpenShell、CLI-Anything、Orca、Forma）✅本次+1
  - 九、安全&隐私防护：3（CipherTalk、Security Audit Skill、ARTEX）✅本次+1
  - 十、趣味&实用黑科技：2（God's Eye View、REA）
- 空分类数：**0**（10 大分类均已填充）
- 已知缺陷（存量，非周更范围，待人工修）：
  1. DeepSeek Harness 外链仍为 `link.wtturl.cn` 中转链，应改 `https://github.com/deepseek-ai/deepseek-harness`；正文另有不完整 `https://github.com/deepseek`。
  2. 插入脚本把新块放在分类内「最后一个 ### 标题」之后；部分老条目标题与正文分离（如 `### 2. Coolify`、`### 1. AFFiNE`、`### 3. ComfyUI` 为空标题），导致新块正文后仍跟着老条目正文，建议人工重排块顺序（本次沿用脚本既定行为，未手改源文件）。

## 更新记录
| 日期 | 新增数 | 归入分类 | 累计总数 | 异常 |
|------|--------|----------|----------|------|
| 2026-10-16 | 0（基线） | — | 4 | 坏链待修 |
| 2026-10-16 | 5 | 二/Pake、三/WeKnora、五/VoiceStudio、八/OpenCodeReview、十/God's Eye View | 9 | 无（坏链为存量缺陷，不在本次范围） |
| 2026-10-19 | 5 | 四/AFFiNE、六/yoinks、七/liteparse、一/openrig、八/OpenShell | 14 | 无（坏链为存量缺陷，不在本次范围）；达标充足 5 个 |
| 2026-10-26 | 5 | 三/Coolify、五/ComfyUI、七/Graphify、八/CLI-Anything、九/Security Audit Skill | 19（github.com 直链 18 + 1 存量 wtturl） | 无（坏链为存量缺陷，不在本次范围）；达标充足 5 个；覆盖五类不同分类 |
| 2026-11-16 | 5 | 三/LibreTranslate、四/OpenWorker、五/FFmpeg Skill、六/Mister Download Manager、十/REA | 24（github.com 有效直链 23 + 1 存量 wtturl） | 无新增异常；本周达标充足 5 个，覆盖五个不同分类；存量坏链与排版错位待人工 |
| 2026-11-30 | 5 | 三/Sure、四/Univer、五/AutoClip、六/Ghost Downloader 3、八/Orca | 29（github.com 有效直链 28 + 1 存量 wtturl） | 无新增异常；本周达标充足 5 个（窗口 11-23~11-30，全部 REST 核实 pushed_at 在窗口内），覆盖五个不同分类；存量坏链与排版错位待人工 |
| 2026-12-07 | 5 | 二/optimizerDuck、五/Concat、七/MarkItDown、八/Forma、九/ARTEX | 34（github.com 有效直链 33 + 1 存量 wtturl） | 无新增异常；本周达标充足 5 个（窗口 11-30~12-07，REST 核实 pushed_at 全在窗口内、非 archived、README 齐全、均不在存量链接中），覆盖五个不同分类；存量坏链与排版错位待人工 |
| 2026-12-08 | 1（手动增补，非周更） | 五/Unlimited-SVG | 35（github.com 有效直链 34 + 1 存量 wtturl） | 用户判定不值得单写、改并入合集；REST 核实 3859 star/291 fork/MIT/未 archived/11-25 建仓。⚠️ README 提「GPT-6.2 Astra」等无法核实模型名，故仅在正文写时效说明、不单独立文。插入脚本按既定行为把标题插标题区、正文落正文区开头致错位，已手动把整块（标题+正文）移到五分类正文末尾、标题紧挨自身正文；幂等复跑确认不重复。未 push/部署 |
