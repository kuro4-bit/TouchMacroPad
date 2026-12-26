import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const script = String.raw`
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$apps = [Collections.Generic.List[object]]::new()

function Add-Executable($name, $path) {
  if (!$path) { return }
  $path = [Environment]::ExpandEnvironmentVariables($path.Trim().Trim('"'))
  if ($path -notmatch '\.exe$' -or ![IO.File]::Exists($path)) { return }
  if (!$name) {
    $name = [Diagnostics.FileVersionInfo]::GetVersionInfo($path).FileDescription
    if (!$name) { $name = [IO.Path]::GetFileNameWithoutExtension($path) }
  }
  $apps.Add(@{ name = $name; type = 'open_app'; path = $path })
}

try {
  $shell = New-Object -ComObject WScript.Shell
  foreach ($folder in @([Environment]::GetFolderPath('Programs'), [Environment]::GetFolderPath('CommonPrograms'))) {
    if (!$folder) { continue }
    foreach ($link in Get-ChildItem -LiteralPath $folder -Filter '*.lnk' -File -Recurse -ErrorAction SilentlyContinue) {
      try {
        $shortcut = $shell.CreateShortcut($link.FullName)
        if (!$shortcut.Arguments) { Add-Executable $link.BaseName $shortcut.TargetPath }
      } catch { continue }
    }
  }
} catch {}

foreach ($root in @(
  'HKCU:\Software\Microsoft\Windows\CurrentVersion\App Paths',
  'HKLM:\Software\Microsoft\Windows\CurrentVersion\App Paths',
  'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\App Paths'
)) {
  foreach ($entry in Get-ChildItem -LiteralPath $root -ErrorAction SilentlyContinue) {
    try { Add-Executable $null $entry.GetValue('') } catch { continue }
  }
}

try {
  foreach ($app in Get-StartApps) {
    if ($app.AppID -match '^[a-z0-9._{}-]+![a-z0-9._!{}-]+$') {
      $apps.Add(@{ name = $app.Name; type = 'open_start_app'; appId = $app.AppID })
    }
  }
} catch {}
ConvertTo-Json -InputObject $apps.ToArray() -Compress
`;

export async function readInstalledApps() {
  const powershell = join(process.env.SystemRoot || "C:\\Windows",
    "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  const encoded = Buffer.from(script, "utf16le").toString("base64");
  const { stdout } = await run(powershell, ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded], {
    timeout: 12000,
    maxBuffer: 2 * 1024 * 1024,
    windowsHide: true,
  });
  const unique = new Map();
  for (const app of JSON.parse(stdout)) {
    if (!app.name?.trim()) continue;
    const id = (app.path || app.appId).toLowerCase();
    if (!unique.has(id)) unique.set(id, app);
  }
  return Array.from(unique.values()).sort((left, right) => left.name.localeCompare(right.name, "vi"));
}
