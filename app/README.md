# Paper30Min v2 桌面客户端

## 阅读核心切入

首页打开论文文件夹时只识别清单。新版显示论文名称、来源和位置。旧版显示只读提示，保留原文件，不启动工作台或自动迁移。此阶段尚未接入新版导入和正文阅读。模型、解析和提示词设置仍可使用。

## 开发与验证

Windows 使用 Node.js 24 和 npm。本地凭据检查需要在 PATH 中提供 gitleaks 8.30.1。

```powershell
cd app
npm ci
npm run dev
```

修改主进程或共享契约后重启开发窗口。使用 `npm run build` 和 `npm start` 验证生产运行目录，安装包另按[发布流程](https://github.com/attackingjensen/paper-30min/blob/backlog/docs/guides/版本发布流程.md)验收。

以下命令在 `app/` 中运行。完整定义见 [package.json](package.json)，标准见[质量约束](../CONSTRAINTS.md)。

| 目标               | 命令                                          |
| ------------------ | --------------------------------------------- |
| 编辑期间检查       | `npm run check:fast`                          |
| 论文清单与来源契约 | `npm run check:task`                          |
| 单项回归           | `npx playwright test -g '用例名称'`           |
| 非桌面或桌面回归   | `npm run test:fast` 或 `npm run test:desktop` |
| 构建及全套回归     | `npm test`                                    |
| 完整质量检查及回归 | `npm run check:full`                          |
| 只查格式           | `npm run format:check`                        |

按[模块规格](https://github.com/attackingjensen/paper-30min/blob/backlog/docs/spec/能力地图.md)补跑相关专项。构建后可用 `npm run test:electron` 复跑桌面用例。默认使用临时配置和受控服务。失败追踪、截图和分层耗时报告见 `test-results/`。[CI](../.github/workflows/ci.yml) 的 Linux 检查不能代替 Windows 桌面验收。

`@good` 标记曾复现产品缺陷或拦住回归的用例。构建后在 `app/` 运行 `node scripts/test.mjs --grep @good` 可单独复验。只有失败结果能与实际修复对应时才加标记。环境故障、夹具错误和单纯重跑通过均不算。

## 验证产物

所有自定义验证产物统一放在当前工作树根目录的 `tmp/validation/<PR 代号>/`。切到 PR 分支后，在 `app/` 执行 `npm run validation -- init my-change`。将 `my-change` 换成该 PR 的唯一代号，续做时沿用原目录。命令登记当前分支和目标版本，不会接管已有目录。

临时脚本、重定向日志、样例副本和下载的 CI 报告按下表归档。不要再建 `.local/` 或把文件散放在仓库根目录、源码目录和 `.git/`。套件固定输出仍由工具管理，例如 `app/test-results/`、`app/playwright-report/` 和 `app/tmp/constraints/`。复跑前将需要留存的结果复制到对应层。凭据、私人数据和唯一备份不得放入验证产物目录。

| 位置                           | 内容                               | 清理时间                                                              |
| ------------------------------ | ---------------------------------- | --------------------------------------------------------------------- |
| `scratch/`                     | 可再生成的构建副本、实验脚本和快照 | 验证结束运行 `npm run validation -- finish my-change`，合并时也会清理 |
| `evidence/`                    | 日志、失败追踪、截图、原始样本     | 合并满 7 天                                                           |
| `summary/` 和 `decisions.tsv`  | 阶段报告、性能摘要和决策记录       | 目标正式版发布满 30 天                                                |
| PR、任务、测试、正式基线和决策 | 复验命令、结论、限制和长期契约     | 长期保留，不参加清理                                                  |

合并后运行 `npm run validation -- merged my-change 209`（替换为实际代号与 PR 号）。正式发布后运行 `npm run validation -- released v2.0.0`。这两步使用已登录的 GitHub CLI 核对上游事件并立即清理到期项，查询失败可重试。其他机器有对应资料时也需登记。未合并、未正式发布或未登记事件的资料不会按文件年龄过期。

`npm run check:fast`（含 task、full）和 `npm test` 开始前离线回收。可用 `npm run validation -- preview` 预览，`npm run validation -- gc` 立即执行。清理范围仅限登记目录内表中约定的位置，不要在其中存放其他资料、凭据、链接或 Git 工作树。独立工作树验证结束后用 `git worktree remove` 移除。远端 CI 产物仍保留 14 天。

## 测试窗口与配置隔离

默认隐藏窗口，使用两个工作进程并行运行 Electron 回归。可见窗口和真实模型验证保持串行。仅在需要人工查看或验证原生焦点时显示指定用例，不以可见模式跑全套。复制操作可能改写系统剪贴板。使用 `PAPER30MIN_PROFILE` 指定独立配置目录。

```powershell
$previous = $env:PAPER30MIN_TEST_WINDOW
try {
    $env:PAPER30MIN_TEST_WINDOW = 'visible'
    npx playwright test -g '需要检查的用例名称'
} finally {
    $env:PAPER30MIN_TEST_WINDOW = $previous
}
```

## 专项验证

性能对照和故障复现见[运行时验证指南](https://github.com/attackingjensen/paper-30min/blob/backlog/docs/guides/运行时复现与性能测量.md)。真实模型或云端解析须先取得用户对供应商、凭据、上传范围和费用的明确授权，再按[真实服务验证](https://github.com/attackingjensen/paper-30min/blob/backlog/docs/guides/真实服务验证.md)操作。关闭追踪，不在产物中写凭据。

Windows 新会话可用以下命令查找本机授权。即使当前进程未继承环境变量，也能读取用户级目录设置。只查看授权说明，不打印配置文件。

```powershell
$profileDir = [Environment]::GetEnvironmentVariable('PAPER30MIN_REAL_PROFILE', 'User')
if ($profileDir) {
    Get-Content -LiteralPath (Join-Path $profileDir 'validation-scope.md') -Encoding utf8 -ErrorAction Stop
}
```

仅在本机授权有效、范围匹配且代码可信时，给单次测试进程设置 `PAPER30MIN_REAL_PROFILE` 和 `PAPER30MIN_REAL_MODEL=1`。不要全局启用付费请求。缺少授权或超出范围时先确认，缺少加密配置时不要回退到历史备份。

Windows 上的 Agent Shell 以当前用户权限运行 PowerShell，没有文件权限沙箱。验证脚本使用隔离工程，工程外访问、系统修改、上传与发布须有明确授权。
