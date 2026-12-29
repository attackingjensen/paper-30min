import path from "node:path";
import { execFile } from "node:child_process";
import { getPowerShellConfig } from "@earendil-works/pi-coding-agent";
import type { ProjectService, AgentProject } from "./project-service.js";

const inspectPowerShellAst = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
function Test-Script([string]$source, [switch]$child) {
  $errors = $null
  $tree = [Management.Automation.Language.Parser]::ParseInput($source, [ref]$null, [ref]$errors)
  if ($errors -or $tree.ScriptRequirements) { exit 1 }
  foreach ($node in $tree.FindAll({ $true }, $true)) {
    switch ($node.GetType().Name) {
      { $_ -in 'ScriptBlockAst','NamedBlockAst','PipelineAst','CommandExpressionAst','ConstantExpressionAst',
        'StringConstantExpressionAst','ExpandableStringExpressionAst','BinaryExpressionAst','ParenExpressionAst',
        'ArrayExpressionAst','ArrayLiteralAst','StatementBlockAst','ScriptBlockExpressionAst','CommandParameterAst',
        'ExitStatementAst','IndexExpressionAst','ConvertExpressionAst','ForEachStatementAst','IfStatementAst' } { break }
      'AssignmentStatementAst' {
        if ($node.Left.GetType().Name -ne 'VariableExpressionAst' -or !$node.Left.VariablePath.IsUnqualified) { exit 1 }
      }
      'VariableExpressionAst' { if ($node.Splatted -or $node.VariablePath.UserPath -notmatch '^(env:)?\w+$') { exit 1 } }
      'MemberExpressionAst' { if ($node.Static -or $node.Member.GetType().Name -ne 'StringConstantExpressionAst') { exit 1 } }
      'InvokeMemberExpressionAst' {
        if (!$node.Static -or $node.Extent.Text -notmatch '^\[(Console\]::Write(Line)?|Math\]::\w+)\(') { exit 1 }
      }
      'TypeExpressionAst' { if ($node.TypeName.FullName -notin 'Console','Math') { exit 1 } }
      'TypeConstraintAst' { if ($node.TypeName.FullName -notin 'int','long','double','decimal','string') { exit 1 } }
      'CommandAst' {
        $parts = $node.CommandElements
        $name = $node.GetCommandName()
        if ($node.InvocationOperator -ne 'Unknown' -or $parts[0].Extent.Text -ne $name) { exit 1 }
        switch ($name) {
          { $_ -in 'Write-Output','Measure-Object','Start-Sleep','ConvertFrom-Csv','ConvertTo-Csv','Sort-Object' } { break }
          { $_ -in 'ForEach-Object','Where-Object' } {
            if ($parts.Count -ne 2 -or $parts[1].GetType().Name -ne 'ScriptBlockExpressionAst') { exit 1 }
          }
          'Start-Process' {
            if ($child) { exit 1 }
            $options = @{}
            for ($i=1; $i -lt $parts.Count; $i++) {
              $key = $parts[$i].Extent.Text
              if ($parts[$i].GetType().Name -ne 'CommandParameterAst') { exit 1 }
              if ($key -in '-PassThru','-Wait') { continue }
              if ($key -notin '-FilePath','-WindowStyle','-ArgumentList' -or $options.ContainsKey($key)) { exit 1 }
              $options[$key] = $parts[++$i]
              if ($key -ne '-ArgumentList' -and $options[$key].GetType().Name -ne 'StringConstantExpressionAst') { exit 1 }
            }
            if ($options['-FilePath'].Value -ne 'powershell.exe' -or
                ($options.ContainsKey('-WindowStyle') -and $options['-WindowStyle'].Value -ne 'Hidden') -or
                $options['-ArgumentList'].GetType().Name -ne 'ArrayLiteralAst') { exit 1 }
            $argv = $options['-ArgumentList'].Elements
            foreach ($arg in $argv) { if ($arg.GetType().Name -ne 'StringConstantExpressionAst') { exit 1 } }
            if ($argv.Count -ne 3 -or $argv[0].Value -ne '-NoProfile' -or $argv[1].Value -ne '-Command') { exit 1 }
            Test-Script $argv[2].Value -Child
          }
          { $_ -in 'Set-Content','Get-Content','Import-Csv' } {
            if ($child) { exit 1 }
            $i = if ($parts[1].Extent.Text -in '-LiteralPath','-Path') { 2 } else { 1 }
            if ($parts[$i].GetType().Name -ne 'StringConstantExpressionAst') { exit 1 }
            $file = $parts[$i].Value
            if ($file -notmatch '\A(\.[\\/])?[\w(（][\w ()（）./\\-]*\z') { exit 1 }
            $i++
            if ($name -eq 'Set-Content') {
              if ($parts[$i].Extent.Text -eq '-Value') { $i++ }
              if ($i + 1 -ne $parts.Count -or $parts[$i].GetType().Name -eq 'CommandParameterAst') { exit 1 }
              "out $file"
            } else {
              if ($parts.Count -ne $i) { exit 1 }
              "in $file"
            }
          }
          default { exit 1 }
        }
      }
      default { exit 1 }
    }
  }
}
Test-Script ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd())))
`;

const hostCommands = (manifest: string) => String.raw`
function Resolve-ApprovedFile([string]$name, [switch]$outputFile) {
  $file = [IO.Path]::GetFullPath([IO.Path]::Combine((Get-Location).Path, $name))
  $records = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${manifest}')) | ConvertFrom-Json
  $record = $records | Where-Object { $_.file -eq $file } | Select-Object -First 1
  if (!$record -or $outputFile.IsPresent -ne ($null -eq $record.version)) { throw '文件不在本次授权范围。' }
  $parent = [IO.Directory]::GetParent($file)
  while ($parent) {
    if ($parent.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw '工程路径已变化。' }
    $parent = $parent.Parent
  }
  return $record
}
function Read-ApprovedText([string]$name) {
  $record = Resolve-ApprovedFile $name
  if ([IO.File]::GetAttributes($record.file) -band [IO.FileAttributes]::ReparsePoint) { throw '文件路径已变化。' }
  $stream = [IO.File]::OpenRead($record.file)
  try { $bytes = [IO.BinaryReader]::new($stream).ReadBytes(2MB + 1) } finally { $stream.Dispose() }
  $hash = [Security.Cryptography.SHA256]::Create().ComputeHash($bytes)
  if ([BitConverter]::ToString($hash).Replace('-', '') -ne $record.version) { throw '脚本或输入已改变，请重新确认。' }
  $text = [Text.Encoding]::UTF8.GetString($bytes)
  if ($text[0] -eq [char]0xfeff) { return $text.Substring(1) }
  return $text
}
function Get-Content {
  param([Alias('Path')][string]$LiteralPath)
  $reader = [IO.StringReader]::new((Read-ApprovedText $LiteralPath))
  while ($null -ne ($line = $reader.ReadLine())) { $line }
}
function Import-Csv {
  param([Alias('Path')][string]$LiteralPath)
  ConvertFrom-Csv -InputObject (Read-ApprovedText $LiteralPath)
}
function Start-Process {
  param($FilePath, $WindowStyle, [string[]]$ArgumentList, [switch]$PassThru, [switch]$Wait)
  $shell = [Diagnostics.Process]::GetCurrentProcess().MainModule.FileName
  $encoded = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($ArgumentList[2]))
  Microsoft.PowerShell.Management\Start-Process -FilePath $shell -NoNewWindow -ArgumentList '-NoProfile','-NonInteractive','-EncodedCommand',$encoded -PassThru:$PassThru -Wait:$Wait
}
function Set-Content {
  param([Alias('Path')][string]$LiteralPath, [string[]]$Value)
  $size = 0
  foreach ($line in $Value) {
    $size += [Text.Encoding]::UTF8.GetByteCount($line) + [Environment]::NewLine.Length
    if ($size -gt 2MB) { throw '单个文本文件上限为 2 MiB。' }
  }
  $record = Resolve-ApprovedFile $LiteralPath -OutputFile
  $stream = [IO.File]::Open($record.file, [IO.FileMode]::CreateNew)
  try {
    $writer = [IO.StreamWriter]::new($stream)
    foreach ($line in $Value) { $writer.WriteLine($line) }
    $writer.Dispose()
  } finally { $stream.Dispose() }
}
`;

export async function prepareShell(
  command: string,
  project: AgentProject,
  service: ProjectService,
  env: NodeJS.ProcessEnv,
  signal?: AbortSignal,
) {
  const { root, sessionId } = project;
  const script = /^\s*(?:&\s+)?(?:'([^']+\.ps1)'|"([^"]+\.ps1)"|([\p{L}\p{N}_./\\-]+\.ps1))\s*$/iu.exec(command);
  const inputs = new Map<string, string>();
  const outputs = new Set<string>();
  const read = async (file: string) => {
    const { bytes, version } = await service.readAgentFile(root, file, sessionId);
    inputs.set(file, version);
    return new TextDecoder("utf8", { fatal: true }).decode(bytes);
  };
  let preview = command;
  let code = command;
  let execution = command;
  if (script) {
    const file = path.resolve(root, script[1] ?? script[2] ?? script[3]);
    code = await read(file);
    preview += "\n\n" + path.relative(root, file).split(path.sep).join("/") + "\n" + code;
    const encodedPath = Buffer.from(file).toString("base64");
    execution = `& ([scriptblock]::Create((Read-ApprovedText ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${encodedPath}'))))))`;
  }
  const config = getPowerShellConfig();
  const paths = await new Promise<string>((resolve, reject) => {
    const child = execFile(
      config.shell,
      [...config.args, inspectPowerShellAst],
      { env, signal, windowsHide: true, timeout: 15000 },
      (error, stdout) => {
        if (error) reject(new Error("只允许运行本地计算和绘图命令。下载、云解析和翻译请使用专门界面。"));
        else resolve(stdout.trim());
      },
    );
    child.stdin!.on("error", reject).end(Buffer.from(code).toString("base64"));
  });
  const checkNew = async (file: string) => {
    if (await service.inspectAgentWrite(project, file, ""))
      throw new Error("Shell 只能新建文件。修改已有文件请先 read，再用 write 或 edit。");
  };
  for (const line of paths.split(/\r?\n/).filter(Boolean)) {
    const file = path.resolve(root, line.slice(line.indexOf(" ") + 1));
    if (line.startsWith("out ")) {
      await checkNew(file);
      outputs.add(file);
    } else if (!inputs.has(file)) await read(file);
  }
  const records = [
    ...Array.from(inputs, ([file, version]) => ({ file, version })),
    ...Array.from(outputs, (file) => ({ file, version: null })),
  ];
  const manifest = Buffer.from(JSON.stringify(records)).toString("base64");
  return {
    preview,
    code: hostCommands(manifest) + "\n" + execution,
    async recheck() {
      for (const [file, version] of inputs) {
        if ((await service.readAgentFile(root, file, sessionId)).version !== version)
          throw new Error("脚本或输入已改变，请重新确认。");
      }
      for (const file of outputs) await checkNew(file);
    },
  };
}
