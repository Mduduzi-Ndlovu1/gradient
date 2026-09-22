param(
  [string]$FacilityDir = "C:\Program Files\Epic Games\DefinitelyNotFriedChpP6vn\DNFC_Data\StreamingAssets\FacilityData",
  [string]$WorldFilter = "oe_",
  [switch]$Once
)
Add-Type -AssemblyName System.Windows.Forms
$backupDir = Join-Path $FacilityDir "manual-backup"
New-Item -ItemType Directory -Force -Path $backupDir | Out-Null
function Invoke-Backup([string]$fullPath) {
  $f = Get-Item $fullPath
  $base = $f.BaseName
  try { $decoded = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String($base)) } catch { $decoded = $base }
  if ($WorldFilter -ne "" -and $decoded -notlike ("*" + $WorldFilter + "*") -and $base -ne $WorldFilter) { return }
  $stamp = Get-Date -Format "yyyyMMdd_HHmmss"
  $dest = Join-Path $backupDir ($base + "_auto_" + $stamp + ".bytes")
  Copy-Item $f.FullName $dest -Force
  [System.Media.SystemSounds]::Exclamation.Play()
  Write-Host ""
  Write-Host ("AUTOSAVE: {0} ({1})" -f $f.Name, $decoded)
  Write-Host ("Backup: {0}" -f $dest)
  Write-Host "Action: open Employee Manager -> dead slot -> Re-hire. It clones equipment, room group, schedule, tasks."
}
if ($Once) {
  $latest = Get-ChildItem -Path $FacilityDir -Filter "*.bytes" | Sort-Object LastWriteTime -Descending | Select-Object -First 1
  if ($latest) { Invoke-Backup $latest.FullName }
  return
}
Write-Host ("Watching {0} filter '{1}'. Press Ctrl+C to stop." -f $FacilityDir, $WorldFilter)
$fsw = New-Object System.IO.FileSystemWatcher $FacilityDir, "*.bytes"
$fsw.NotifyFilter = [System.IO.NotifyFilters]::FileName -bor [System.IO.NotifyFilters]::LastWrite
$fsw.EnableRaisingEvents = $true
$handler = Register-ObjectEvent $fsw Created -Action {
  Start-Sleep -Seconds 2
  Invoke-Backup $Event.SourceEventArgs.FullPath
}
try { while ($true) { Start-Sleep -Seconds 5 } } finally { Unregister-Event -SourceIdentifier $handler.Name; $fsw.Dispose() }
