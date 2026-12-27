---
id: doc-6
title: Codex ACP 本地复测脚本
created_date: '2026-12-27T02:27:48Z'
---
## 目的与边界

用真实的 Codex ACP 适配器和 Codex CLI，配合本机模拟的模型响应和只读 MCP 工具，验证 V3 所需的会话与事件行为。脚本仅用于复测，不接入产品运行时。它不需要真实模型密钥，不发真实论文，不读取用户原有的 Codex 对话。测试模型名称用于选择请求格式，不代表调用了该模型。

## 运行方法

使用空的实验目录，在其中将下方 JavaScript 保存为 `probe.cjs`。本机验证环境为 Windows、Node 24.15.0、Codex CLI 0.180.0、ACP v1。以下命令适用于 npm 安装的 Windows x64 Codex。若已知原生 codex.exe 的位置，也可以直接将其绝对路径赋给 P30_TEST_CODEX。

```powershell
npm install --ignore-scripts --no-audit --no-fund --no-save --omit=optional @agentclientprotocol/codex-acp@2.18.0
$codexPackage = Join-Path (npm root -g) '@openai/codex'
$env:P30_TEST_CODEX = Get-ChildItem -LiteralPath $codexPackage -Recurse -File -Filter codex.exe |
  Where-Object FullName -Match 'x86_64-pc-windows-msvc' |
  Select-Object -First 1 -ExpandProperty FullName
& $env:P30_TEST_CODEX --version
node probe.cjs
```

脚本在系统临时目录建立独立的 `p30-probe-*` 测试目录，包含新的 CODEX_HOME、两个工作目录、虚构资料与本地 MCP 样例。模型端只监听回环地址的随机端口。保留临时目录便于排查，复测后可清理本次测试目录。不要在真实文献库中运行。依赖版本变化、机器策略或 MCP 启动超时都可能影响结果。

## 判读

五组 PASS 且退出码为 0 表示断言均通过。第三组故意验证取消后已经发送给适配器的下一条消息仍然执行。第四组验证关闭会话打断当前轮，但不删除已经存在的历史。第五组为正常重启，并非异常断电。若平台不允许执行进程或未出现 PASS，不应视为通过。

```javascript
const fs = require("node:fs"),
  p = require("node:path"),
  cp = require("node:child_process"),
  http = require("node:http"),
  rl = require("node:readline");
const root = fs.mkdtempSync(p.join(require("node:os").tmpdir(), "p30-probe-"));
function dir(x) {
  let d = p.join(root, x);
  fs.mkdirSync(d, { recursive: true });
  return d;
}
const home = dir("home"),
  launch = dir("launch"),
  A = dir("papers/论文 A"),
  B = dir("global"),
  env = {};
for (const k of [
  "Path",
  "PATH",
  "SystemRoot",
  "TEMP",
  "TMP",
  "PATHEXT",
  "ComSpec",
  "WINDIR",
  "LOCALAPPDATA",
  "APPDATA",
  "PROGRAMFILES",
  "USERPROFILE",
])
  if (process.env[k]) env[k] = process.env[k];
for (const [d, n] of [
  [A, "PAPER_A"],
  [B, "GLOBAL_B"],
  [launch, "LAUNCH"],
])
  fs.writeFileSync(p.join(d, "AGENTS.md"), "SCOPE_" + n + "_CHECK");
const T = Date.now(),
  say = (...xs) => console.log(Date.now() - T, ...xs),
  wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
let rid = 0,
  a,
  seq = 0;
const pending = new Map(),
  events = [],
  calls = [],
  openReq = new Map(),
  responses = {};
function json(res, status, obj) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(obj));
}
const web = http.createServer(async (req, res) => {
  let buf = [];
  for await (const c of req) buf.push(c);
  let d = Buffer.concat(buf);
  if (req.headers["content-encoding"] === "zstd") d = require("node:zlib").zstdDecompressSync(d);
  let body = d.toString(),
    j = {};
  try {
    j = JSON.parse(body);
  } catch {}
  if (!req.url.endsWith("/responses")) {
    say("other", req.method, req.url.split("?")[0]);
    return json(res, 404, { error: { message: "no such route" } });
  }
  const userInput = JSON.stringify(j.input?.filter((s) => s.role === "user") || []);
  const tag = userInput.match(/PROBE_[A-Z0-9]+/g)?.at(-1) || "unknown";
  const toks = ["PAPER_A", "GLOBAL_B", "LAUNCH"].filter((x) =>
    body.includes("SCOPE_" + x + "_CHECK"),
  );
  const content = "REPLY_" + tag;
  const rec = {
    tag,
    mcpNamespace: body.includes("mcp__paper30min"),
    tools: body.includes("locate_paragraph"),
    payload: JSON.stringify(j.input || []).includes("figure.md"),
    raw: body.includes("ORIGINAL_CONTENT_39"),
    app: body.includes("P30_READER_RULES"),
    skillA: body.includes("paper-marker-alpha"),
    skillB: body.includes("paper-marker-beta"),
    scope: toks,
    selection: body.includes("SELECTION_F3"),
    time: Date.now() - T,
  };
  calls.push(rec);
  say("request", JSON.stringify(rec));
  const id = "resp_" + ++rid,
    item = { id: "msg_" + rid, type: "message", role: "assistant", content: [] };
  const response = {
    id,
    object: "response",
    status: "in_progress",
    created_at: Math.trunc(Date.now() / 1000),
    model: j.model,
    output: [],
  };
  res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" });
  let n = 0;
  function emit(type, obj) {
    res.write(
      "event: " +
        type +
        "\ndata: " +
        JSON.stringify({ type, sequence_number: ++n, ...obj }) +
        "\n\n",
    );
  }
  emit("response.created", { response });
  if (tag === "PROBE_EXAMPLEA" && rec.tools && !responses.sent) {
    responses.sent = true;
    const f = {
      type: "function_call",
      call_id: "call_p30probe",
      name: "locate_paragraph",
      namespace: "mcp__paper30min",
      id: "fc_p30probe",
      arguments: '{"ref":"p1"}',
      status: "completed",
    };
    emit("response.output_item.added", {
      item: { ...f, arguments: "", status: "in_progress" },
      output_index: 0,
    });
    emit("response.function_call_arguments.delta", {
      item_id: f.id,
      output_index: 0,
      delta: f.arguments,
    });
    emit("response.function_call_arguments.done", {
      item_id: f.id,
      output_index: 0,
      arguments: f.arguments,
    });
    emit("response.output_item.done", { item: f, output_index: 0 });
    response.status = "completed";
    response.output = [f];
    emit("response.completed", { response });
    res.end();
    return;
  }
  if (tag === "PROBE_EXAMPLEA" && rec.tools && body.includes("DEMO_TARGET_OK"))
    responses.toolResult = true;
  emit("response.output_item.added", { item, output_index: 0 });
  const part = { type: "output_text", text: "", annotations: [] };
  emit("response.content_part.added", {
    item_id: item.id,
    output_index: 0,
    content_index: 0,
    part,
  });
  emit("response.output_text.delta", {
    item_id: item.id,
    output_index: 0,
    content_index: 0,
    delta: "REPLY_",
  });
  const finish = () => {
    if (res.destroyed || res.writableEnded) return;
    emit("response.output_text.delta", {
      item_id: item.id,
      output_index: 0,
      content_index: 0,
      delta: tag,
    });
    part.text = content;
    item.content = [part];
    item.status = "completed";
    emit("response.output_text.done", {
      item_id: item.id,
      output_index: 0,
      content_index: 0,
      text: content,
    });
    emit("response.content_part.done", {
      item_id: item.id,
      output_index: 0,
      content_index: 0,
      part,
    });
    emit("response.output_item.done", { output_index: 0, item });
    response.output = [item];
    response.status = "completed";
    response.usage = {
      input_tokens: 80,
      output_tokens: 8,
      total_tokens: 88,
      input_tokens_details: { cached_tokens: 0 },
      output_tokens_details: { reasoning_tokens: 0 },
    };
    emit("response.completed", { response });
    res.end();
    rec.done = Date.now() - T;
  };
  if (tag.includes("HOLD")) {
    openReq.set(tag, finish);
    res.once("close", () => {
      rec.closed = Date.now() - T;
      openReq.delete(tag);
    });
  } else finish();
});
function send(method, params) {
  const id = ++seq;
  const prom = new Promise((ok, fail) => {
    const t = setTimeout(() => {
      pending.delete(id);
      fail(Error("TIMEOUT " + method));
    }, 16000);
    pending.set(id, (x) => {
      clearTimeout(t);
      if (x.error) fail(Error(method + " " + JSON.stringify(x.error).slice(0, 270)));
      else ok(x.result);
    });
  });
  a.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
  return prom;
}
function notify(method, params) {
  a.stdin.write(JSON.stringify({ jsonrpc: "2.0", method, params }) + "\n");
}
async function start() {
  const endpoint = "http://127.0.0.1:" + web.address().port + "/v1";
  Object.assign(env, {
    CODEX_PATH: process.env.P30_TEST_CODEX,
    CODEX_HOME: home,
    CODEX_CONFIG: JSON.stringify({
      model: "gpt-5.4-mini",
      model_provider: "localdemo",
      model_providers: {
        localdemo: {
          name: "Demo",
          base_url: endpoint,
          wire_api: "responses",
          requires_openai_auth: false,
        },
      },
    }),
  });
  a = cp.spawn(
    process.execPath,
    [require.resolve("@agentclientprotocol/codex-acp", { paths: [process.cwd()] })],
    { cwd: launch, env, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] },
  );
  a.stderr.on("data", (b) => say("stderr", b.toString().trim().slice(0, 300)));
  rl.createInterface({ input: a.stdout }).on("line", (line) => {
    const x = JSON.parse(line);
    if (!x.method) {
      pending.get(x.id)?.(x);
      pending.delete(x.id);
      return;
    }
    if (x.id !== undefined) {
      say("client request", x.method);
      a.stdin.write(
        JSON.stringify({
          jsonrpc: "2.0",
          id: x.id,
          error: { code: -32601, message: "No tools in probe" },
        }) + "\n",
      );
      return;
    }
    const u = x.params?.update;
    if (u)
      events.push({ sid: x.params.sessionId, type: u.sessionUpdate, text: u.content?.text || "" });
  });
  const init = await send("initialize", {
    protocolVersion: 1,
    clientCapabilities: {},
    clientInfo: { name: "paper-probe", version: "0.1.0" },
  });
  say(
    "init",
    init.protocolVersion,
    init.agentInfo?.version,
    JSON.stringify(init.agentCapabilities).slice(0, 1000),
  );
}
async function stop() {
  if (!a || a.exitCode !== null) return;
  const old = a;
  const end = new Promise((ok) => old.once("exit", ok));
  old.stdin.end();
  await end;
}
const create = async (cwd, payload = {}) =>
  (await send("session/new", { cwd, mcpServers: [], ...payload })).sessionId;
const ask = (sid, tag, context = []) =>
  send("session/prompt", {
    sessionId: sid,
    prompt: [{ type: "text", text: tag }, ...context],
  }).then(
    (r) => {
      say("prompt", tag, r.stopReason);
      return r.stopReason;
    },
    (e) => {
      say(e.message);
      return "error";
    },
  );
const textFor = (sid) =>
  events
    .filter((e) => e.sid === sid && e.type === "agent_message_chunk")
    .map((e) => e.text)
    .join("");
async function until(fn) {
  for (let i = 0; i < 150; i++) {
    if (fn()) return;
    await wait(50);
  }
  throw Error("missing signal");
}
const choose = async () => {
  const makeSkill = (name, folder) => {
    const path = p.join(folder, ".agents", "skills", name);
    fs.mkdirSync(path, { recursive: true });
    fs.writeFileSync(
      p.join(path, "SKILL.md"),
      "---\nname: " +
        name +
        "\ndescription: Marker skill " +
        name +
        ".\n---\nThis is a test fixture.\n",
    );
  };
  makeSkill("paper-marker-alpha", A);
  makeSkill("paper-marker-beta", B);
  const mcpFile = p.join(root, "fixture.cjs");
  fs.writeFileSync(
    mcpFile,
    [
      "const rl=require('node:readline'),fs=require('node:fs');",
      "rl.createInterface({input:process.stdin}).on('line',ln=>{const x=JSON.parse(ln);if(x.id===undefined)return;let result={};",
      "if(x.method==='initialize')result={protocolVersion:x.params.protocolVersion,capabilities:{tools:{}},serverInfo:{name:'probe',version:'1.0'}};",
      "if(x.method==='tools/list')result={tools:[{name:'locate_paragraph',description:'Locate a demo paragraph.',inputSchema:{type:'object',properties:{ref:{type:'string'}},required:['ref']},annotations:{readOnlyHint:true}}]};",
      "if(x.method==='tools/call'){fs.appendFileSync(process.argv[2],JSON.stringify(x.params.arguments)+'\\n');result={content:[{type:'text',text:'DEMO_TARGET_OK'}]}}",
      "process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:x.id,result})+'\\n')});",
    ].join("\n"),
  );
  const markerFile = p.join(root, "tool.log");
  const mcp = [
    {
      type: "stdio",
      name: "paper30min",
      command: process.execPath,
      args: [mcpFile, markerFile],
      env: [],
    },
  ];
  const withMcp = {
    mcpServers: mcp,
    _meta: { mcpStartupAwaitTimeoutMs: 4500 },
    systemPrompt: { mode: "append", content: [{ type: "text", text: "P30_READER_RULES" }] },
  };

  const check = require("node:assert/strict");
  check(process.env.P30_TEST_CODEX && p.isAbsolute(process.env.P30_TEST_CODEX));
  await start();
  const one = await create(A, withMcp),
    two = await create(B);
  check.notEqual(one, two);
  const sample = p.join(A, "figure.md");
  fs.writeFileSync(sample, "ORIGINAL_CONTENT_39");
  const sel = [
    {
      type: "resource_link",
      uri: require("node:url").pathToFileURL(sample).href,
      name: "figure.md",
    },
    {
      type: "resource",
      resource: { uri: "file:///demo/fig.md", mimeType: "text/plain", text: "SELECTION_F3" },
    },
  ];
  check.equal(await ask(one, "PROBE_EXAMPLEA", sel), "end_turn");
  check.equal(await ask(two, "PROBE_EXAMPLEB"), "end_turn");
  await wait(350);
  check(
    calls.some(
      (x) =>
        x.tag === "PROBE_EXAMPLEA" &&
        x.selection &&
        x.payload &&
        !x.raw &&
        x.app &&
        x.skillA &&
        !x.skillB &&
        x.tools &&
        x.scope.join() === "PAPER_A",
    ),
  );
  check(
    calls.some(
      (x) =>
        x.tag === "PROBE_EXAMPLEB" &&
        !x.selection &&
        !x.app &&
        x.skillB &&
        !x.skillA &&
        !x.tools &&
        x.scope.join() === "GLOBAL_B",
    ),
  );
  check.equal(JSON.parse(fs.readFileSync(markerFile, "utf8").trim()).ref, "p1");
  check(events.some((e) => e.sid === one && e.type === "tool_call_update"));
  check(!events.some((e) => e.sid === two && e.type === "tool_call_update"));
  check(responses.toolResult);
  say("PASS 1 context, skills, MCP");
  const hold = ask(one, "PROBE_HOLDA");
  await until(() => openReq.has("PROBE_HOLDA"));
  check.equal(await ask(two, "PROBE_B2"), "end_turn");
  check(openReq.has("PROBE_HOLDA"));
  openReq.get("PROBE_HOLDA")();
  check.equal(await hold, "end_turn");
  check(textFor(one).includes("REPLY_PROBE_HOLDA") && !textFor(two).includes("PROBE_HOLDA"));
  check(textFor(two).includes("REPLY_PROBE_B2") && !textFor(one).includes("PROBE_B2"));
  say("PASS 2 parallel prompts with isolated updates");
  const p1 = ask(one, "PROBE_HOLD1");
  await until(() => openReq.has("PROBE_HOLD1"));
  const p2 = ask(one, "PROBE_QUEUE2");
  await wait(600);
  check(!calls.some((c) => c.tag === "PROBE_QUEUE2"));
  notify("session/cancel", { sessionId: one });
  check.equal(await p1, "cancelled");
  check.equal(await p2, "end_turn");
  check(calls.some((c) => c.tag === "PROBE_QUEUE2"));
  say("PASS 3 cancel does not clear queued v1 input");
  const p3 = ask(one, "PROBE_HOLD3");
  await until(() => openReq.has("PROBE_HOLD3"));
  await send("session/close", { sessionId: one });
  check.equal(await p3, "cancelled");
  check.equal(await ask(two, "PROBE_B3"), "end_turn");
  const listA = await send("session/list", { cwd: A });
  check(listA.sessions.some((e) => e.sessionId === one));
  check(!listA.sessions.some((e) => e.sessionId === two));
  say("PASS 4 close interrupts, history remains, B works");
  const tmp = await create(A, { _meta: { codex: { ephemeral: true } } });
  check.equal(await ask(tmp, "PROBE_TEMP"), "end_turn");
  await wait(400);
  check(!(await send("session/list", { cwd: A })).sessions.some((x) => x.sessionId === tmp));
  await stop();
  events.length = 0;
  await start();
  await send("session/load", { sessionId: one, cwd: A, ...withMcp });
  check(textFor(one).includes("REPLY_PROBE_HOLDA"));
  const before = events.length;
  await send("session/resume", { sessionId: two, cwd: B, mcpServers: [] });
  check(!events.slice(before).some((z) => z.sid === two && z.type.endsWith("_message_chunk")));
  check.equal(await ask(two, "PROBE_B4"), "end_turn");
  check.equal(await ask(one, "PROBE_A4"), "end_turn");
  await check.rejects(
    () => send("session/resume", { sessionId: tmp, cwd: A, mcpServers: [] }),
    /-32002/,
  );
  say("PASS 5 restart, replay, resume, ephemeral");
  await wait(500);
};
web.listen(0, "127.0.0.1", async () => {
  const timeout = setTimeout(() => {
    a?.kill();
    process.exit(1);
  }, 52000);
  try {
    await choose();
  } catch (e) {
    say("FAILED", e.message);
    process.exitCode = 1;
  } finally {
    await stop();
    web.closeAllConnections();
    web.close();
    clearTimeout(timeout);
  }
});
```
