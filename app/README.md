# Paper30Min v2 桌面客户端

## 开发与验证

Windows 使用 Node.js 24 和 npm。本地凭据检查需要在 PATH 中提供 gitleaks 8.30.1。

```powershell
cd app
npm ci
npm run dev
```

修改主进程或共享契约后重启开发窗口。使用 `npm run build` 和 `npm start` 验证生产运行目录，安装包另按[发布流程](../docs/release-workflow.md)验收。

以下命令在 `app/` 中运行。完整定义见 [package.json](package.json)，标准见[质量约束](../CONSTRAINTS.md)。

| 目标                 | 命令                                          |
| -------------------- | --------------------------------------------- |
| 编辑期间检查         | `npm run check:fast`                          |
| 工程、文档与导入契约 | `npm run check:task`                          |
| 单项回归             | `npx playwright test -g '用例名称'`           |
| 非桌面或桌面回归     | `npm run test:fast` 或 `npm run test:desktop` |
| 构建及全套回归       | `npm test`                                    |
| 完整质量检查及回归   | `npm run check:full`                          |
| 只查格式             | `npm run format:check`                        |

按[模块规格](../docs/spec/capability-map.md)补跑相关专项。构建后可用 `npm run test:electron` 复跑桌面用例。默认使用临时配置和受控服务。失败追踪、截图和分层耗时报告见 `test-results/`。[CI](../.github/workflows/ci.yml) 的 Linux 检查不能代替 Windows 桌面验收。

退役功能时除静态检查外，还要核对旧协议、进程通道和入口。桌面用例按领域归档，通过 `tests/desktop-fixture.ts` 的 `registerDesktopFixture()` 复用隔离和清理逻辑。

## R0 运行时基线

在 Windows 的 `app/` 中先运行 `npm run build`。两条命令均使用临时工程和本地模型服务，分开执行，避免审计负载干扰性能采样。

### 重放行为

`npm run audit:runtime -- --repeat-each=2` 重放[运行时规格](../docs/spec/SPEC-application-runtime.md)中的六组场景及对照。可追加文件名筛选，如 `npm run audit:runtime -- translation-run`。检查 `test-results/runtime-audit/report.json` 中每个用例的断言与耗时。已知缺陷仍让命令以非零状态退出，启动失败或对照失败不能算复现。

常规回归包含正向对照。修复缺陷的 PR 应将对应审计用例移入常规回归，去掉注册条件或迁入对应的 `*.spec.ts`，并保留审计入口对该用例的匹配。

### 复核工程通知

构建后运行 `npx playwright test project-changes translation-electron -g '工程通知|工程变更|工程目录暂不可用|project-changes|工程刷新与切换中文重叠'`。用例会延迟一次笔记读取、丢弃一批通知，并检查下一批到达后能否读回漏掉的内容。

查看 `project-changes-sample` 输出。每次操作分别记录查询名、查询和通知的 UTF-8 JSON 估算字节、React 提交次数、原正文节点是否保留、滚动位置和选中文字。编辑未打开的笔记、添加批注、更新一段译文都应保留选区。外部推进 current 后应显示新正文。字节数只包括主进程与窗口间的工程查询和变更通知，不含命令、传输协议开销或主进程与工程进程间的消息。

### 采集 Windows 样本

`npm run baseline:runtime` 串行交替运行普通工程与追加 80 段的长文各五次。固定隐藏窗口为 1440 × 960，缩放系数为 1。冷启动使用新配置，暖启动重启应用并复用配置，系统文件缓存不清空。启动计时到打开按钮可操作，正文计时到摘要和公式可见，两者均再等待两帧。输入延迟包含 Playwright 操作和两帧等待。

本地服务分 100 段返回对话，在翻译请求等待期间输入并滚动。首次中文耗时 `translationWithHoldMs` 含人为等待。`firstAfterReleaseMs` 从本地服务放行到检测到摘要译文，包含传输、落盘和界面更新，不代表纯渲染耗时。`cachedMs` 记录切回已有译文到摘要可读并等待两帧的耗时，要求零新增请求。

帧间隔来自动画帧回调。通知字节按 Agent 状态和翻译事件的 UTF-8 JSON 估算。每隔约 250 毫秒采集 Electron 进程工作集与 CPU，内存峰值为各采样点工作集之和的最大值，共享页可能重复计入。返回所有工程后等待 500 毫秒取样，另计应用退出耗时。

`test-results/runtime-perf/` 保存每轮 `sample.json`，全部通过后生成 `summary.json`。五轮的 p95 即最大值。复跑前另存报告，保持机器、构建与显示设置一致。另按发布流程记录安装包和安装占用。回退线经评审确认后才能用于阻断合入。

### 测量同一构建的自然波动

运行 `npm run calibrate:runtime`。每轮依次测普通工程和长文，共十轮。按从零开始的轮号交替分到 A、B 两组，每组每种工程各五次。两组使用同一份生产构建。复跑前另存 `test-results/runtime-calibration/`，其中包含原始样本和汇总。

按工程类型逐项查看 `summary.json` 中的 `calibration`。每项的 `a`、`b` 分别记录样本数、最小值、中位数、p95 和最大值。帧间隔每组汇总 120 个值，其他指标各 5 个值。CPU 用百分比，CPU 差值用百分点，其他单位见指标名。

1. 比较 A 组极差、B 组极差和两组中位数差的绝对值。取最大值作为本次观测的波动幅度 `noise`。
2. 将较高的中位数加上 `noise`，得到建议复核线 `reviewAbove`。这条线对离群值敏感。评审时核对原始记录，尤其是尾延迟和后台负载。
3. 在相同条件下运行 `npm run baseline:runtime`，用同一工程、同一指标的中位数与已登记的线比较。超过时复测并核对请求数、帧间隔和进程时间线。不要用待测版本重新校准自己的回退线。

这条命令只生成评审材料。样本不完整或回退线未经评审时，不得据此阻断合入。差异落在观测波动内时，不判定提速。

## 验证产物

切到 PR 分支后，在 `app/` 执行 `npm run validation -- init R6`，每个 PR 用唯一代号，续做沿用已有目录。命令按当前分支和 package.json 的目标版本登记仓库根目录下的 `tmp/validation/R6/`，不会接管已有目录。自定义脚本、输出重定向及下载的 CI 报告放在这里，禁止写入 `.git`。套件固定输出仍由工具管理，复跑可能覆盖，需保留的内容先复制到对应层。

| 位置                            | 内容                               | 清理时间                                                       |
| ------------------------------- | ---------------------------------- | -------------------------------------------------------------- |
| `scratch/`                      | 可再生成的构建副本、实验脚本和快照 | 验证结束运行 `npm run validation -- finish R6`，合并时也会清理 |
| `evidence/`                     | 日志、失败追踪、截图、原始样本     | 合并满 7 天                                                    |
| `summary/` 和 `decisions.tsv`   | 阶段报告、性能摘要和决策记录       | 目标正式版发布满 30 天                                         |
| PR、Beads、测试、正式基线和 ADR | 复验命令、结论、限制和长期契约     | 长期保留，不参加清理                                           |

合并后运行 `npm run validation -- merged R6 209`（替换为实际代号与 PR 号）。正式发布后运行 `npm run validation -- released v2.0.0`。这两步使用已登录的 GitHub CLI 核对上游事件并立即清理到期项，查询失败可重试。其他机器有对应资料时也需登记。未合并、未正式发布或未登记事件的资料不会按文件年龄过期。

`npm run check:fast`（含 task、full）和 `npm test` 开始前离线回收。可用 `npm run validation -- preview` 预览，`npm run validation -- gc` 立即执行。清理范围仅限登记目录内表中约定的位置，不要在其中存放其他资料、凭据、链接或 Git 工作树。独立工作树验证结束后用 `git worktree remove` 移除。远端 CI 产物仍保留 14 天。

## 测试窗口与配置隔离

默认隐藏窗口。仅在需要人工查看或验证原生焦点时显示指定用例，不以可见模式跑全套。复制操作可能改写系统剪贴板。使用 `PAPER30MIN_PROFILE` 指定独立配置目录。

```powershell
$previous = $env:PAPER30MIN_TEST_WINDOW
try {
    $env:PAPER30MIN_TEST_WINDOW = 'visible'
    npx playwright test -g '需要检查的用例名称'
} finally {
    $env:PAPER30MIN_TEST_WINDOW = $previous
}
```

## 工程与兼容性

数据布局和迁移限制见[工程格式](../docs/project-format.md)。工程 PDF 只读，原生批注单独保存。旧解析批次保留原位，不从界面恢复或删除。历史审阅会话按普通会话保留。

## 百度解析配置

在「解析模型」设置中保存百度任务地址、`PaddleOCR-VL-1.6` 与 Token。Token 独立加密保存在本机 `parsing-settings.json`，代理复用 Agent 的代理设置；凭据只从主进程注入 PDF 云端命令，renderer 命令不携带 Token。

接口沿用 [百度官方异步任务服务](https://ai.baidu.com/ai-doc/AISTUDIO/Mml7n69e7)：向 `/api/v2/ocr/jobs` 提交 multipart PDF，收到 `data.jobId` 后查询 `data.state`，完成后下载 `data.resultUrl.jsonUrl`。上传/响应/资产预算见 CONSTRAINTS B7–B10；任务状态机、去敏与恢复契约见 [SPEC-pdf-import](../docs/spec/SPEC-pdf-import.md) 与工程契约。配额及服务端实际模型版本由百度账户和服务决定，请求模型名不等于服务端版本证据。OCR 位置是块区域信息；页面旋转、裁切、预处理或区域无效时明确降为页级，同尺寸页面的语义换位无法自动检出，公式和表格质量仍需对照原页核对。

真实百度验收须由用户明确授权、使用其凭据并单独记录实际任务号、模型、PDF 摘要与费用相关界面；默认回归使用受控百度服务与本地 fixtures，不访问真实云端。

## Agent 对话与模型

设置页可保存 Agent 协议、端点、模型名称和 token 预算，支持 OpenAI Chat Completions、OpenAI Responses 和 Anthropic Messages 的 Pi 适配器。OpenAI 端点填写 API 基地址（通常以 `/v1` 结尾）；Anthropic 填写服务根地址（例如 `https://api.anthropic.com`），SDK 自行添加 `/v1/messages`。API 密钥由 Electron `safeStorage` 加密，保存在本机 `agent-settings.json`，不返回界面、不写入工程。替换密钥需要重新输入，留空保留已保存密钥；也可明确移除。配置损坏或无法解密时，可在设置页重新填写配置和密钥，或移除旧密钥后保存。

代理可选直连、环境变量或自定义 HTTP/HTTPS 地址。环境变量模式使用启动进程的 `HTTP_PROXY`、`HTTPS_PROXY`、`NO_PROXY`，不读取 Windows 系统代理设置。修改模型或代理在下一次空闲发送时生效，当前回复及其补充消息继续使用原配置。

右侧 Agent 可发送消息、查看流式回复、补充下一条消息、停止和从已保存消息创建分支。会话自动保存为工程内 `.pi/sessions/*.jsonl`，重开或整体搬迁后可继续；设置往返保留当前会话和输入草稿。停止清空尚未执行的补充消息，保留已收到的内容及已完成文件修改。各会话可独立运行和停止。可通过 `@` 选择工程文档和产品 Skill；标签提供实际来源，Agent 按需读取，不自动加载当前文档，也不加载本机全局 Pi 扩展或技能。

普通对话即可根据用户请求读取、编辑成果、运行脚本与搜索网页，无需切换模式。思考过程和工具调用使用统一的可展开卡片；网络搜索密钥在「Agent 网络搜索」设置页独立配置。Pi 原生 read、write、edit、bash 已接入，工具卡片显示参数、过程、输出、失败、实际改动及新文件入口，历史重开仍保留工具调用与结果。read 当前支持 2 MiB 内 UTF-8 工程文本。

`read_pdf` 将工程内 PDF 的指定整页渲染为实际 PNG，不接受区域坐标或预期哈希参数，每次读取当前文件，无需打开 PDF 标签或等待解析，也不改变阅读位置。除图像外只返回路径、文档身份、文件版本、页码、总页数、尺寸（PDF 点单位）、实际缩放和来源信息；不提取文本层、不执行 OCR。正文阅读使用工程解析稿；模型指出原文位置时使用真实文件路径与页码，不猜链接或坐标。「支持视觉输入」须与服务实际能力一致；未启用时明确报错，不提供文本降级。每次调用独立释放 PDFium 与图像，不保留跨调用图像缓存。

在讨论中用 `@记忆卡片` 指定值得保留的原文或讨论，Agent 将其整理为 `memories/` 下的普通 Markdown，保留必要解释、适用条件、疑问与真实来源。卡片使用现有编辑和文件能力，不自动生成或安排复习。新版提示词位于 `app/skills/`，可在「设置 → 产品 Skill」修改，覆盖保存在本机配置目录；调用时会话记录实际提示词和版本。旧根目录 `skills/` 仅供旧版使用。

Windows 的 bash 工具实际执行 PowerShell。使用本机可用的 PowerShell，默认超时 120 秒，工具参数可指定其他期限。输出截断与非零退出码沿用 Pi；子进程置于 Windows Job Object 中，Shell 退出或被取消时清理整棵进程树。只传递运行所需的系统环境变量，不继承模型密钥、代理凭据或 Orca/Codex 会话变量；已知模型密钥在输出、工具结果和持久会话前脱敏。

Shell 是用户授权的受信任主机执行，**没有文件权限沙箱**。工程服务的只读保护强制应用于 write/edit 和界面保存；Shell 规则通过任务授权及模型指令约束，不能保证恶意脚本无法按绝对路径越界或覆盖保护文件，也不能保证拦截脚本自行上传内容。模型正常读取与发送工程上下文属于配置模型的授权；工程外访问、系统修改、上传和发布须符合用户明确任务。Windows Job Object 仅解决进程生命周期。

Viewer 的 WASM 使用本地资源，界面字体使用系统字体，不加载默认远端字体。

## 真实模型验证

先确认供应商、凭据、上传范围和费用授权。关闭 trace，不在产物中写凭据。以下示例仅运行视觉用例，需先配置下列 `PAPER30MIN_REAL_PROFILE` 或 `PAPER30MIN_REAL_CONFIG`。

```powershell
$previous = $env:PAPER30MIN_REAL_MODEL
try {
    $env:PAPER30MIN_REAL_MODEL = '1'
    npx playwright test -g 'read_pdf 真实视觉模型' --trace=off
} finally {
    $env:PAPER30MIN_REAL_MODEL = $previous
}
```

旧 Pi 用例读取旧客户端 SQLite，仅用于兼容验证。不要在未确认本机旧配置及费用授权时运行。

- `PAPER30MIN_REAL_PROFILE`：指定包含 Electron 加密配置 `agent-settings.json` 及配套 `Local State` 的本机目录，复制到隔离测试目录后使用，不修改原配置。记忆卡片验证用 `-g 'STE-99 真实模型' --trace=off`。
- `PAPER30MIN_REAL_CONFIG`：指定本机 JSON 文件（`baseUrl`、`model`、`apiKey`），视觉用例同时指定两种配置时优先使用此文件。明文凭据文件应放在仓库外，完成后删除。
- `PAPER30MIN_REAL_SCAN` + `-g 'read_pdf 真实视觉模型'`：真实视觉验证，使用 high 思考强度与视觉输入。
- `PAPER30MIN_REAL_SAVE_PROFILE`：显式指定时才把加密配置复制到该目录。

真实模型验证仅覆盖实际使用的供应商、模型与场景，不代表所有协议或图文、工具能力都已验证；公式文字仍需对照原页核验。当前检查不覆盖安装包、v1 升级或持续内存表现；触控板的实际手感需在设备上体验。旧客户端测试不构成新版验证证据，远端验证以对应提交的 `Electron CI` 实际结果为准。
