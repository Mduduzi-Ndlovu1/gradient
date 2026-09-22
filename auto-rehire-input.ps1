param(
  [string]$Mode = "Probe",
  [int]$Points = 1,
  [int]$DelayMs = 900
)
$sig = @"
using System;
using System.Runtime.InteropServices;
public static class WinIn {
 [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
 [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint dx, uint dy, uint d, uint e);
 [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
 [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
 public const uint LDown = 0x0002;
 public const uint LUp = 0x0004;
 [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L; public int T; public int R; public int B; }
}
"@
Add-Type -TypeDefinition $sig
Add-Type -AssemblyName System.Windows.Forms
$cfg = Join-Path $PSScriptRoot "rehire-points.json"
function ClickAt([int]$x, [int]$y) {
  [WinIn]::SetCursorPos($x, $y)
  Start-Sleep -Milliseconds 90
  [WinIn]::mouse_event([WinIn]::LDown, 0, 0, 0, 0)
  Start-Sleep -Milliseconds 70
  [WinIn]::mouse_event([WinIn]::LUp, 0, 0, 0, 0)
}
function GetDNFC {
  $p = Get-Process DNFC -ErrorAction SilentlyContinue
  if (-not $p) { return $null }
  $p[0]
}
if ($Mode -eq "Probe") {
  $p = GetDNFC
  if ($null -eq $p) { Write-Host "DNFC not running."; exit 1 }
  $h = $p.MainWindowHandle
  $r = New-Object WinIn+RECT
  [WinIn]::GetWindowRect($h, [ref]$r) | Out-Null
  $s = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
  Write-Host ("Title: {0}" -f $p.MainWindowTitle)
  Write-Host ("Handle: {0} Rect: {1},{2},{3},{4}" -f $h, $r.L, $r.T, $r.R, $r.B)
  Write-Host ("Screen: {0}x{1}" -f $s.Width, $s.Height)
  return
}
if ($Mode -eq "Capture") {
  $p = GetDNFC
  if ($null -eq $p) { Write-Host "Start the game first."; exit 1 }
  Write-Host "Open Employee Manager in game. Hover each Re-hire button when its countdown ends."
  $pts = @()
  for ($i = 1; $i -le $Points; $i++) {
    Write-Host ("Point {0}/{1}: hover the Re-hire button..." -f $i, $Points)
    for ($c = 5; $c -ge 1; $c--) { Write-Host ("{0}..." -f $c); Start-Sleep -Seconds 1 }
    $m = [System.Windows.Forms.Cursor]::Position
    Write-Host ("Captured: {0},{1}" -f $m.X, $m.Y)
    [System.Media.SystemSounds]::Beep.Play()
    $pts += @{ x = $m.X; y = $m.Y }
  }
  $pts | ConvertTo-Json | Set-Content $cfg
  Write-Host ("Saved {0} to {1}" -f $pts.Count, $cfg)
  return
}
if ($Mode -eq "Run") {
  $p = GetDNFC
  if ($null -eq $p) { Write-Host "Start the game first."; exit 1 }
  if (-not (Test-Path $cfg)) { Write-Host "No captures. Run Capture first."; exit 1 }
  $pts = Get-Content $cfg -Raw | ConvertFrom-Json
  [WinIn]::SetForegroundWindow($p.MainWindowHandle) | Out-Null
  Start-Sleep -Milliseconds 600
  foreach ($pt in $pts) {
    if ([WinIn]::GetForegroundWindow() -ne $p.MainWindowHandle) { Write-Host "Game lost focus. Stopped."; exit 2 }
    ClickAt $pt.x $pt.y
    Write-Host ("Clicked {0},{1}" -f $pt.x, $pt.y)
    Start-Sleep -Milliseconds $DelayMs
  }
  [System.Media.SystemSounds]::Exclamation.Play()
  Write-Host ("Done: {0} clicks." -f $pts.Count)
}
