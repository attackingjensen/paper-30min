---
id: doc-7
title: Codex ACP 接入调研与验证
created_date: '2026-12-27T02:30:42Z'
---
## 先看结论

Paper30Min 可以用一个对话面板，分别记住每篇论文和全库的会话。用户从论文 A 切到 B 时，客户端切换显示和输入目标，继续接收 A 的消息。A 和 B 能同时运行。把焦点切回 A 即可继续看它的输出，无需重新加载，也不应向 A 发送关闭请求。

本报告围绕 **Codex ACP**，适用于下列版本组合。文中“实测”来自本机实验，“上游”来自协议、适配器、Codex 源码或其测试，“建议”用于 V3 选型，尚未拍板的技术选择不写成产品要求。现有功能约定见 [阅读器与 Agent 联动](./阅读器与-Agent-联动（integration）.md) 和 [术语表](./Paper30Min-V3-术语表.md)。

| 产品问题 | 结论 | 依据 |
| --- | --- | --- |
| 切到 B 后 A 能否继续，B 能否同时提问 | 可以，须保留 A 所在的连接、会话与事件处理。 | 本机实测 2、4 |
| 每篇论文是否必须启动独立进程 | 同一进程已能承载不同目录的独立会话。是否分进程取决于隔离、故障影响和资源占用。 | 本机实测 1、2 |
| 一个会话内连续发两条消息 | 普通 v1 请求排队。取消当前轮后，已发送的第二条仍会执行。 | 本机实测 3 |
| 应用退出后能否继续跑 | 不能依赖这一点。能恢复已保存的历史，不保证接续未完成任务。 | 本机实测 5 与上游生命周期 |
| Agent 能否看见项目说明和技能 | 本机两个 cwd 各自的 AGENTS.md 和技能标记分别出现在对应的请求中。 | 本机实测 1 |
| 划词提问是否需要一个读取选区的工具 | 不需要。用当轮嵌入的文本资源；单传链接不会自动带上文件的内容。 | 本机实测 1 |
| 能否只给个别会话接入应用工具 | 可以。A 中的只读定位样例完成调用和回传，B 未收到该工具。 | 本机实测 1 |
| 全库可读、正式原文不可改是否已经保证 | 尚未。cwd、额外工作目录、提示词均不能单独保证只读。 | 上游权限文档与测试，Windows 仍需验收 |

## 1. 调研范围和证据

- 2026-12-27，Windows x64、Node 24.15.0、Codex CLI 0.180.0、`@agentclientprotocol/codex-acp@2.18.0`、ACP v1。用 npm 发布元数据核对的 [gitHead 17f3656](https://github.com/agentclientprotocol/codex-acp/blob/17f365649b0fdda2a473268d67d3b62ad8539430/package.json) 对应最低 Codex 0.166.0。最低可启动版本不保证拥有全部功能。文中适配器链接锁定发布提交，不能将 main 上的后续行为归给本次实验。
- [适配器使用说明](https://github.com/agentclientprotocol/codex-acp/blob/17f365649b0fdda2a473268d67d3b62ad8539430/README.md) 与 [旧仓库迁移提示](https://github.com/zed-industries/codex-acp) 指明接入路径。实测通过 CODEX_PATH 指定本机原生 Codex 可执行文件，隔离 CODEX_HOME。产品应显示实际二进制及版本，避免把用户安装的 CLI、适配器附带的 CLI 与另一个已登录的桌面会话混为一谈。
- **实测链路**　Node 模拟 Paper30Min 客户端 → stdio / JSON-RPC → 真正的 codex-acp → 真正的 Codex App Server → 本机回环地址上的模拟 Responses 服务。MCP 使用独立的 Node stdio 工具。所有论文、指令、选区和回复均为合成数据。未使用真实模型或账户，未读取个人历史。运行细节和可执行断言见 [doc-6 本地复测脚本](./Codex-ACP-本地复测脚本.md)。
- **覆盖限制**　这验证的是协议传递、任务路由、工具调用和进程重启。未测模型是否主动选对工具、真实额度及速率限制、长文成本、耗时与内存、实际 UI、真实认证、文件写保护、系统休眠和断电。上游测试只核读源码，不计入本机通过数。

## 2. 本地实验结果

每组均通过。先单项探索，再合成脚本复跑，并从 Backlog 回读脚本再次执行。时间顺序来自一次复跑，不是性能基准。A 为单篇工作空间，B 为全库工作空间，二者都有独立的会话 ID。

| 组 | 操作与观察 | V3 应用含义 |
| --- | --- | --- |
| 1　上下文与 MCP | 进程从第三个目录启动。A、B 各放入不同的 AGENTS.md 和技能。主请求只带自己的标记。仅 A 收到追加指令、选中文本、资源链接与定位工具，链接目标里的独立标记未被自动内联。模拟模型请求定位 p1，MCP 收到 p1，结果进入下一次模型请求，客户端收到 tool_call 和 tool_call_update。 | 选区和纸面位置可以在本轮显式传递。技能被发现不等于模型已执行技能。工具结果回传也不等于阅读器已实现跳转。 |
| 2　跨会话并发 | A 返回半段后刻意挂起，B 的请求进入并先返回 end_turn，断言此时 A 尚未结束。随后释放 A 并检查两个会话的文本没有串线。 | 切换界面不需要等待 A 结束。这里验证了两个在途请求，不能推断无限并发。 |
| 3　同会话排队与取消 | A 第一条未结束时提交第二条，等待 600 ms 未见第二条模型请求。发 session/cancel 后第一条返回 cancelled，随后第二条实际进入模拟服务并完成。 | “停止本轮”和“清空待发”要分开。建议每个会话只发一个普通在途请求，后续输入留在应用侧。 |
| 4　主动关闭 | A 正在响应时发送 session/close，原请求返回 cancelled。B 仍可完成下一轮。按 A 的 cwd 列历史能找到 A，未列出 B。 | 关闭连接中的会话会影响工作，不能用来实现隐藏面板。关闭不等同于删除历史。 |
| 5　重启与恢复 | 正常退出适配器，复用同一临时 CODEX_HOME、提供商和原 cwd。A 通过 session/load 收到历史文本，B 通过 session/resume 没有历史消息回放；两者都能继续对话。临时会话未列入历史，重启后恢复返回 -32002。 | 用户阅读会话应持久化。要重建聊天界面可选 load；已有可信本地记录时才考虑 resume。临时会话不适合用户需要找回的阅读历史。 |

补充观察：握手返回 v1、loadSession、list、resume、close、fork、options、各会话追加提示、附加目录、嵌入上下文及图片等能力。MCP 项中 HTTP 与 ACP 为真，SSE 为假。模型端还观察到额外的辅助请求；不要按一次用户提交等于一次模型 HTTP 请求计费或统计进度。不同模型配置下工具在请求内的表现也可不同，应以工具事件和实际回传为验收依据。

## 3. 接入边界与启动

Paper30Min 是 ACP 客户端，适配器把请求翻译给 [Codex App Server](https://developers.openai.com/codex/app-server/)。不要同时向同一线程发两套协议的控制命令。适配器进程由客户端启动并维护；Codex 外置不意味着它在客户端退出后仍会运行。[启动代码](https://github.com/agentclientprotocol/codex-acp/blob/17f365649b0fdda2a473268d67d3b62ad8539430/src/index.ts#L64-L84)

1. 启动适配器，保持 stdin 打开，持续读取 stdout 上的 JSON-RPC 消息。单独消费 stderr，避免用日志污染协议流。长耗时提示不能阻塞其他会话的消息、权限请求和取消操作。
2. 先 [initialize](https://agentclientprotocol.com/protocol/v1/initialization)，记录实际协议版本、能力、认证方式和客户端确实能兑现的功能。按能力启用选项；不能把本机 2.18.0 的返回值当成所有版本的保证。
3. 有 [auth/status](https://github.com/agentclientprotocol/codex-acp/blob/17f365649b0fdda2a473268d67d3b62ad8539430/docs/auth-status.md) 时检查状态；unknown 可能是检查尚未完成，继续监听更新。需要登录时按 [适配器返回的认证方式](https://github.com/agentclientprotocol/codex-acp/blob/17f365649b0fdda2a473268d67d3b62ad8539430/docs/authentication.md) 操作。不要复制用户的凭据文件。根据 [session/options](https://github.com/agentclientprotocol/codex-acp/blob/17f365649b0fdda2a473268d67d3b62ad8539430/docs/session-options.md) 提供模型、推理强度和权限配置，使用服务端确认的最终值。
4. [session/new](https://agentclientprotocol.com/protocol/v1/session-setup) 提交绝对 cwd 与当次需要的 mcpServers。会话 ID 与文献、工作空间、Agent 配置分开保存。恢复使用原目录和同一提供商；配置不匹配时保留原历史并说明问题，不能悄悄开一条空白会话冒充恢复。[提供商约束](https://github.com/agentclientprotocol/codex-acp/blob/17f365649b0fdda2a473268d67d3b62ad8539430/docs/session-model-provider.md)
5. 本次建议先接稳定 v1。v1 普通 [session/prompt](https://agentclientprotocol.com/protocol/v1/prompt-turn) 的最终响应携带 stopReason；v2 预览版响应表示已接收，随后看 state_update，并以带 replayFrom 的 resume 代替 load。版本升级会改变任务完成语义。[官方迁移说明](https://agentclientprotocol.com/protocol/v2/migration)

### 与 BaoCode 的区别

本机 BaoCode 快照 cec02c26 的 [通用 ACP 桥](https://github.com/baocode-dev/baocode/blob/cec02c2615af1d5a3712c5f747fb51429d45f50b/kernels/acp/src/bridge.ts#L2471-L2616) 可参考目录传递、会话加载、MCP 失败处理。它的 [Codex 专用插件](https://github.com/baocode-dev/baocode/blob/cec02c2615af1d5a3712c5f747fb51429d45f50b/kernels/plugins/codex/src/client.ts#L171-L181) 直接启动 App Server。专用插件可用的能力不一定能从 ACP 表面调用。

## 4. 论文切换、后台任务和故障恢复

### 客户端应区分的动作

| 动作 | 建议的客户端行为 |
| --- | --- |
| 从论文 A 切到 B，再返回 A | 每篇论文记录上次选中的会话。切换显示目标，保持 A 连接，后续增量按连接实例和 sessionId 路由。A 仍在运行时不重复 load，不修改 cwd。没有历史的 B 可以先显示空白界面。 |
| A 在后台要求批准操作 | 按原会话展示具体动作、论文、路径和权限选项，按请求 ID 与返回的 optionId 回答。切换到 B 不构成对 A 的授权。取消本轮时处理未决许可并继续接收末尾事件。 |
| A 提出问题 | 用户提问与授权分开处理。若协商了表单能力，处理 elicitation/create。异步问题可能一边等待回答一边继续工作，用户回答后还可能触发下一轮。 |
| A 完成并生成批注 | 结果写入 A，标记未读，不能把 B 的阅读器跳回 A。后台定位请求可保留为可点击的跳转入口。 |
| 用户停止本轮 | 发送 session/cancel 通知，等待原请求完成或报错。停止时保留已产生内容的中断标记。未发送输入由客户端管理，防止误以为已经取消所有输入。 |
| 回收空闲会话 | 先检查在途轮次、未决交互和后台工作。支持 close 时再关闭。切换标签、收起对话栏、释放会话、删除历史是四个动作。 |
| 退出应用或连接崩溃 | 明示任务可能中断。对已发出的写操作先查证结果，不能盲目重发。可恢复历史不等于继续未完成的模型请求、终端或工具。 |

**运行状态的归属。** 在普通 v1 中，客户端保存当前进程连接、sessionId、请求 ID、进行中的轮次、等待批准或回答的请求集合、未读状态。工具过程按会话和 toolCallId 更新。不要把最近一条文本、会话列表或历史时间戳当作任务完成信号。session/list 可分页且过滤后可能有空页，仍需检查 nextCursor。[会话排队源码](https://github.com/agentclientprotocol/codex-acp/blob/17f365649b0fdda2a473268d67d3b62ad8539430/src/CodexAcpServer.ts#L5552-L5575) · [列表过滤](https://github.com/agentclientprotocol/codex-acp/blob/17f365649b0fdda2a473268d67d3b62ad8539430/src/CodexAcpClient.ts#L1826-L1853) · [能力测试](https://github.com/agentclientprotocol/codex-acp/blob/17f365649b0fdda2a473268d67d3b62ad8539430/src/__tests__/CodexACPAgent/sdk-capabilities.test.ts#L44-L68)

**“后台运行”的两层含义。** A 切到后台后仍在完成普通请求，本机已验证。Codex 还可能在工具已经返回后留下运行中的终端和子任务。上游说明 session/cancel 对后者不保证全部终止，close 会停止关联工作并退订。v2 有更详细的后台状态；普通 v1 不能据此承诺能列出和终止所有后台进程。建议把首版界面称为“运行中的会话”，不要把会话数当操作系统进程数。[后台终端说明](https://github.com/agentclientprotocol/codex-acp/blob/17f365649b0fdda2a473268d67d3b62ad8539430/docs/background-work.md#L3-L57) · [close 源码](https://github.com/agentclientprotocol/codex-acp/blob/17f365649b0fdda2a473268d67d3b62ad8539430/src/CodexAcpServer.ts#L2820-L2859) · [中途引导扩展](https://github.com/agentclientprotocol/codex-acp/blob/17f365649b0fdda2a473268d67d3b62ad8539430/docs/steering.md)

**历史与恢复。** 活跃连接中直接重新显示已有会话。需要重连时，load 会在最终响应前通过通知回放内容，恢复过程中要防止把历史当新消息或再次执行历史操作。resume 不回放消息。另一个进程占用写入权时，可在协商支持后通过只读扩展查看，不要重复接管线程。App Server 故障可导致同进程多个会话一起中断。即使适配器自动重建，原轮次仍可能失败。[回放逻辑](https://github.com/agentclientprotocol/codex-acp/blob/17f365649b0fdda2a473268d67d3b62ad8539430/src/CodexAcpServer.ts#L2461-L2533) · [只读历史](https://github.com/agentclientprotocol/codex-acp/blob/17f365649b0fdda2a473268d67d3b62ad8539430/docs/session-read.md) · [故障测试](https://github.com/agentclientprotocol/codex-acp/blob/17f365649b0fdda2a473268d67d3b62ad8539430/src/__tests__/app-server-recovery/recovery.test.ts#L307-L335)

**权限与问题。** 权限请求走 [session/request_permission](https://agentclientprotocol.com/protocol/v1/tool-calls)，提问走 [elicitation](https://agentclientprotocol.com/protocol/v1/elicitation)。不声明表单支持时，部分同步问答会得到空答案。若收到异步问题，应允许同时显示“正在运行”和“待回答”。[表单处理](https://github.com/agentclientprotocol/codex-acp/blob/17f365649b0fdda2a473268d67d3b62ad8539430/src/CodexElicitationHandler.ts#L379-L393) · [异步问题](https://github.com/agentclientprotocol/codex-acp/blob/17f365649b0fdda2a473268d67d3b62ad8539430/docs/async-questions.md#L3-L33)

## 5. 目录、权限和进程模型

| 概念 | 实际作用 | 对 V3 的约束 |
| --- | --- | --- |
| 进程启动目录 | 适配器启动 App Server，通常继承适配器的初始目录。 | 选稳定的可信目录。启动进程与创建对话可以分开。 |
| 会话 cwd | 创建线程时传给 thread/start，参与配置、指令和默认路径选择。 | 每个会话保存原 cwd。切换论文不要给仍在工作的会话换目录。 |
| additionalDirectories | 协商后追加的工作区根，在可写配置下可能允许写入，也影响技能发现。 | 不能用它把正式文献库当作只读挂载。恢复时重发完整列表，新增路径不保证替换旧技能根。 |
| 文件权限 | 本地配置、命令沙箱、用户授权和应用提供的工具各有边界。 | 关闭 ACP 文件回调只能阻止相应客户端 RPC。无法据此证明原生命令、脚本和应用工具都不能改文件。 |

证据见 [进程启动](https://github.com/agentclientprotocol/codex-acp/blob/17f365649b0fdda2a473268d67d3b62ad8539430/src/CodexJsonRpcConnection.ts#L71-L84)、[创建线程](https://github.com/agentclientprotocol/codex-acp/blob/17f365649b0fdda2a473268d67d3b62ad8539430/src/CodexAcpClient.ts#L1084-L1106)、[执行环境与工作区根](https://github.com/agentclientprotocol/codex-acp/blob/17f365649b0fdda2a473268d67d3b62ad8539430/src/CodexAcpClient.ts#L1665-L1693)、[适配器权限](https://github.com/agentclientprotocol/codex-acp/blob/17f365649b0fdda2a473268d67d3b62ad8539430/docs/permissions.md#L101-L117)、[ACP 文件系统](https://agentclientprotocol.com/protocol/v1/file-system) 和 [Codex 0.180 工作区根测试](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/core/tests/suite/workspace_roots.rs#L202-L344)。

### 进程选择

原先讨论的“每个工作空间按需启动一套进程”可以作为对照基线。**若目标仅是会话跟随、跨论文并发和项目说明分开，现有实测已支持在同一适配器中完成。** 建议优先比较按相同连接配置共享进程的方案。以 Agent 版本、账号/模型提供商、启动配置和信任边界作为区分因素。遇到配置不兼容、需要独立回收或不能接受共同故障时再拆进程。模型质量、内存和大规模稳定性尚未实测，暂不定为架构决策。

### 推荐验证的文件安排

正式资料区与可写成果区并列。全库和单篇会话共享只读文献索引与资料，工作目录指向自己的成果区，按需写入笔记、报告和工作副本。避免通过可写工作区根把应用内部数据库、正式论文或文献索引一起开放。若不能证明原件受保护，优先只向 Agent 暴露可重建的副本，并核实 Agent 无其他路径可写原件。不能仅凭副本、链接或 AGENTS.md 的文字要求承诺文件保护。

- 在可信工作目录放应用维护的阅读指引。没有项目根标记时，不应假设父目录的 AGENTS.md 总会生效。本机仅验证两份受控指令与各自技能标记进入正确请求。未经信任的论文正文或附件不得作为应用指令、技能或配置加载。[项目指令发现规则](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/core/src/agents_md.rs#L7-L76) · [适配器目录信任策略](https://github.com/agentclientprotocol/codex-acp/blob/17f365649b0fdda2a473268d67d3b62ad8539430/docs/session-options.md#L24-L28) · [技能根](https://github.com/agentclientprotocol/codex-acp/blob/17f365649b0fdda2a473268d67d3b62ad8539430/docs/additional-directory-skills.md)
- Codex [权限配置](https://developers.openai.com/codex/permissions/) 仍有版本和平台差异。Windows 应按实际 [沙箱实现](https://developers.openai.com/codex/windows/) 测试读写，避免多层“可写、只读、再可写”嵌套。权限提升、MCP 及其他外部能力需单独控制。上游测试包括用户显式批准后允许写入、运行中更改权限不追溯当前轮的情况。[权限用例](https://github.com/agentclientprotocol/codex-acp/blob/17f365649b0fdda2a473268d67d3b62ad8539430/src/__tests__/integration/file-edit-approval.test.ts#L72-L135)

## 6. 选区、文件和最少工具

| 输入 | 建议传法 | 原因 |
| --- | --- | --- |
| 长期应用规则 | 受控 AGENTS.md，或协商后的 systemPrompt 追加文本 | 2.18.0 只接受 append 模式的非空文本块，内容进入开发者指令。注意避免两处重复注入同一套规则。 |
| 本轮划词、问题与出处 | 用户问题用 text，选区用 resource.text，附稳定 URI、论文 ID、文档版本和内容块位置 | 保留实际选择范围。论文正文和第三方数据属于用户上下文，不应提升为开发者指令。 |
| 整篇论文 | 给文件路径或资源链接，允许 Agent 通过原生文件工具按需查阅 | resource_link 只提供文字链接。要保证本轮看到某段内容，直接嵌入该段。 |
| 论文插图 | 在实际模型与适配器都支持时传 image，或给可读的本地文件 | 本机未实测多模态理解。不要把整份 PDF 的二进制塞入普通文本上下文。 |
| 添加批注、定位阅读器 | 应用提供少量受控操作 | 这类动作需要知道对应论文、版本和阅读视图，不应让 Agent 修改内部记录。 |

来源见 [追加提示格式](https://github.com/agentclientprotocol/codex-acp/blob/17f365649b0fdda2a473268d67d3b62ad8539430/src/ClientSystemPrompt.ts#L11-L35)、[追加位置](https://github.com/agentclientprotocol/codex-acp/blob/17f365649b0fdda2a473268d67d3b62ad8539430/src/CodexAcpClient.ts#L1128-L1152) 和 [资源转换](https://github.com/agentclientprotocol/codex-acp/blob/17f365649b0fdda2a473268d67d3b62ad8539430/src/CodexAcpClient.ts#L1928-L1957)。本机验证选区确实进入请求，后续同一会话的模型请求也可能继续包含先前选区。切换标签不能视为清除历史。

### 工具如何避免操作错论文

建议首个验证闭环只做 **定位原文** 和 **创建批注**。文件检索、阅读、写笔记复用原生工具。当前本地只验证了模拟定位工具调用及结果回传。真实跳转、批注写入和 Flutter 接口均未实现。

- stdio 方案已在本机工作。若工具作为独立子进程启动，仍需设计它与 Flutter 应用之间的通信。也可评估受支持的 HTTP 或 MCP-over-ACP。后者由适配器进行本地 HTTP 桥接，需要客户端事先注册 serverId 并处理 MCP 协商。不能将三种传输的成本视作相同。[传输转换](https://github.com/agentclientprotocol/codex-acp/blob/17f365649b0fdda2a473268d67d3b62ad8539430/src/McpServerConfig.ts#L50-L87) · [MCP-over-ACP](https://github.com/agentclientprotocol/codex-acp/blob/17f365649b0fdda2a473268d67d3b62ad8539430/docs/mcp-over-acp.md)
- 以会话和应用内部登记的工作空间为准验证工具目标。请求显式携带论文 ID、文档版本、内容锚点。不能只依赖“当前显示的论文”，也不能假定每次 MCP 调用都携带 sessionId。用户在 B 时，A 的批注仍归 A。原文已修订且锚点无法确认时，建议拒绝落笔并返回可辨认的错误；重复提交要能去重。
- 创建会话成功不代表工具可用。关注启动失败、同名服务冲突和超时。恢复时重发需要的 mcpServers，避免现有活动会话重载时意外丢失工具。定位或批注失败要明确显示，不能把文字回复当作已写入。[启动等待与冲突](https://github.com/agentclientprotocol/codex-acp/blob/17f365649b0fdda2a473268d67d3b62ad8539430/docs/mcp-startup-await-timeout.md) · [活动会话重载限制](https://github.com/agentclientprotocol/codex-acp/blob/17f365649b0fdda2a473268d67d3b62ad8539430/src/CodexAcpServer.ts#L1415-L1430)

## 7. 需要继续验证的风险

| 待验证项 | 最小实验 | 通过信号 |
| --- | --- | --- |
| Windows 写保护 | 只使用可丢弃的样本库，对正式文档、索引、附件和成果分别尝试读取、编辑、删除、替换、重命名，覆盖原生编辑、命令、权限变更和重启。 | 正式资料及其路径完好，笔记可写，工作副本修订生效前原件不变。 |
| 后台授权与写入 | A 请求批注或等待确认时切 B，分别执行同意、拒绝、停止与重复提交。 | 无跨论文写入，不打断 B，取消不遗留待批请求，不重复写入。 |
| 恢复与故障 | 两会话均在运行时中断适配器或后端，再从另一客户端尝试恢复同一会话。 | 任务明确标记中断，无静默重发，历史不重复，写入冲突可识别。 |
| 进程成本 | 相同模型和文献下比较共享与独立进程的启动时间、内存、同时响应、权限配置和故障影响。 | 在有证据支持后再选默认进程策略。 |
| 真实账户与长文 | 经授权使用真实配置和公开样文，观察模型是否找到正确段落、引用是否可核验、长文开销和限流反馈。 | 能区分读过全文、仅见选区、仅见索引及工具不可用。 |

这份报告不替代产品规格。会话何时跟随、是否显示未读提醒、如何处理退出和审批，都要由 Paper30Min 定义。目录与进程实现待验证后再进入架构决策。
