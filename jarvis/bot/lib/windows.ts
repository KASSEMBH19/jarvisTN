import { spawn } from "node:child_process";

const TIMEOUT_MS = 20_000;

type CommandResult = { code: number; stdout: string; stderr: string };

const INPUT_SCRIPT = `
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class JarvisInput {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint flags, uint dx, uint dy, uint data, int extra);
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, int extra);
  [DllImport("user32.dll", SetLastError = true)] public static extern uint SendInput(uint count, INPUT[] inputs, int size);
  public const uint KEYUP = 2;
  public const uint UNICODE = 4;
  [StructLayout(LayoutKind.Sequential)]
  public struct KEYBDINPUT {
    public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo;
  }
  [StructLayout(LayoutKind.Sequential)]
  public struct MOUSEINPUT {
    public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo;
  }
  [StructLayout(LayoutKind.Explicit)]
  public struct INPUTUNION {
    [FieldOffset(0)] public MOUSEINPUT mi;
    [FieldOffset(0)] public KEYBDINPUT ki;
  }
  [StructLayout(LayoutKind.Sequential)]
  public struct INPUT { public uint type; public INPUTUNION u; }
  public static void Click(int x, int y) {
    SetCursorPos(x, y);
    mouse_event(2, 0, 0, 0, 0);
    mouse_event(4, 0, 0, 0, 0);
  }
  public static void Chord(byte[] keys) {
    foreach (byte vk in keys) keybd_event(vk, 0, 0, 0);
    for (int i = keys.Length - 1; i >= 0; i--) keybd_event(keys[i], 0, KEYUP, 0);
  }
  public static void Type(string text) {
    INPUT[] inputs = new INPUT[text.Length * 2];
    for (int i = 0; i < text.Length; i++) {
      ushort scan = text[i];
      inputs[i * 2].type = 1;
      inputs[i * 2].u.ki.wScan = scan;
      inputs[i * 2].u.ki.dwFlags = UNICODE;
      inputs[i * 2 + 1].type = 1;
      inputs[i * 2 + 1].u.ki.wScan = scan;
      inputs[i * 2 + 1].u.ki.dwFlags = UNICODE | KEYUP;
    }
    if (inputs.Length > 0) SendInput((uint)inputs.Length, inputs, Marshal.SizeOf(typeof(INPUT)));
  }
}
"@
`.trim();

const POWERSHELL_PREAMBLE = `$ProgressPreference = 'SilentlyContinue'\n$ErrorActionPreference = 'Stop'\n`;

export function runPowerShell(script: string, extraEnv: Record<string, string> = {}): Promise<CommandResult> {
  const encoded = Buffer.from(`${POWERSHELL_PREAMBLE}${script}`, "utf16le").toString("base64");
  return new Promise((resolve, reject) => {
    const child = spawn(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded],
      { windowsHide: true, env: { ...process.env, ...extraEnv } },
    );
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error("PowerShell a dépassé le délai"));
    }, TIMEOUT_MS);
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? 1, stdout: stdout.trim(), stderr: stderr.trim() });
    });
    child.stdin.end();
  });
}

async function runChecked(script: string, extraEnv: Record<string, string> = {}): Promise<string> {
  const result = await runPowerShell(script, extraEnv);
  if (result.code !== 0) {
    throw new Error(result.stderr || result.stdout || `PowerShell s'est terminé avec le code ${result.code}`);
  }
  return result.stdout;
}

export async function sessionLocked(): Promise<boolean | null> {
  if (process.platform !== "win32") return null;
  try {
    const stdout = await runChecked(`
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class JarvisLock {
  [DllImport("user32.dll", SetLastError = true)]
  public static extern IntPtr OpenInputDesktop(uint flags, bool inherit, uint access);
  [DllImport("user32.dll", SetLastError = true)]
  public static extern bool CloseDesktop(IntPtr handle);
  public static bool IsLocked() {
    IntPtr handle = OpenInputDesktop(0, false, 1);
    if (handle == IntPtr.Zero) return true;
    CloseDesktop(handle);
    return false;
  }
}
"@
if ([JarvisLock]::IsLocked()) { 'locked' } else { 'unlocked' }
`);
    const line = stdout.split(/\r?\n/).map((part) => part.trim()).filter(Boolean).at(-1);
    if (line === "unlocked") return false;
    if (line === "locked") return true;
    return null;
  } catch {
    return null;
  }
}

export async function openApp(app: string): Promise<void> {
  await runChecked(`
$ErrorActionPreference = 'Stop'
Start-Process -FilePath $env:JARVIS_APP
`, { JARVIS_APP: app });
}

export async function captureScreen(outPath: string): Promise<{ width: number; height: number }> {
  const stdout = await runChecked(`
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$bmp = New-Object System.Drawing.Bitmap $bounds.Width, $bounds.Height
$graphics = [System.Drawing.Graphics]::FromImage($bmp)
$graphics.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)
$directory = Split-Path -Parent $env:JARVIS_OUT
if (-not (Test-Path -LiteralPath $directory)) { New-Item -ItemType Directory -Path $directory | Out-Null }
$bmp.Save($env:JARVIS_OUT, [System.Drawing.Imaging.ImageFormat]::Png)
$graphics.Dispose()
$bmp.Dispose()
Write-Output ("{0} {1}" -f $bounds.Width, $bounds.Height)
`, { JARVIS_OUT: outPath });
  const [width, height] = stdout.split(/\s+/).map((part) => Number(part));
  if (!Number.isInteger(width) || !Number.isInteger(height)) {
    throw new Error("La capture n'a pas renvoyé de dimensions");
  }
  return { width, height };
}

export async function clickAt(x: number, y: number): Promise<void> {
  await runChecked(`${INPUT_SCRIPT}
[JarvisInput]::Click([int]$env:JARVIS_X, [int]$env:JARVIS_Y)
`, { JARVIS_X: String(x), JARVIS_Y: String(y) });
}

export async function typeText(text: string): Promise<void> {
  await runChecked(`${INPUT_SCRIPT}
$text = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:JARVIS_TEXT_B64))
[JarvisInput]::Type($text)
`, { JARVIS_TEXT_B64: Buffer.from(text, "utf8").toString("base64") });
}

const NAMED_KEYS: Record<string, number> = {
  ctrl: 0x11,
  control: 0x11,
  alt: 0x12,
  shift: 0x10,
  win: 0x5b,
  meta: 0x5b,
  enter: 0x0d,
  return: 0x0d,
  escape: 0x1b,
  esc: 0x1b,
  tab: 0x09,
  backspace: 0x08,
  delete: 0x2e,
  space: 0x20,
  up: 0x26,
  down: 0x28,
  left: 0x25,
  right: 0x27,
  home: 0x24,
  end: 0x23,
  pageup: 0x21,
  pagedown: 0x22,
};

export function chordToVirtualKeys(chord: string): number[] {
  const parts = chord.toLowerCase().split("+").map((part) => part.trim()).filter(Boolean);
  if (parts.length === 0) throw new Error("Touche vide");
  return parts.map((part) => {
    const named = NAMED_KEYS[part];
    if (named !== undefined) return named;
    if (/^f([1-9]|1[0-2])$/.test(part)) return 0x70 + Number(part.slice(1)) - 1;
    if (/^[a-z]$/.test(part)) return part.toUpperCase().charCodeAt(0);
    if (/^[0-9]$/.test(part)) return part.charCodeAt(0);
    throw new Error(`Touche inconnue : ${part}`);
  });
}

export async function pressChord(chord: string): Promise<void> {
  const keys = chordToVirtualKeys(chord);
  await runChecked(`${INPUT_SCRIPT}
$keys = @($env:JARVIS_VKS.Split(',') | ForEach-Object { [byte]$_ })
[JarvisInput]::Chord($keys)
`, { JARVIS_VKS: keys.join(",") });
}
