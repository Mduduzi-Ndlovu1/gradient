param(
  [string]$FacilityDir = "C:\Program Files\Epic Games\DefinitelyNotFriedChpP6vn\DNFC_Data\StreamingAssets\FacilityData",
  [string]$WorldFilter = ""
)
$files = Get-ChildItem -Path $FacilityDir -Filter "*.bytes" | Sort-Object LastWriteTime -Descending
if ($WorldFilter -ne "") {
  $files = $files | Where-Object {
    $b = $_.BaseName
    try { ([System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String($b)) -like "$WorldFilter*") } catch { $false }
  }
}
if (-not $files) { Write-Host "No saves found."; exit 1 }
$latest = $files[0]
$name = $latest.BaseName
try { $decoded = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String($name)) } catch { $decoded = $name }
Write-Host ("Latest: {0} ({1}) {2} MB" -f $latest.Name, $decoded, ([math]::Round($latest.Length / 1MB, 1)))
$backupDir = Join-Path $FacilityDir "manual-backup"
New-Item -ItemType Directory -Force -Path $backupDir | Out-Null
$stamp = Get-Date -Format "yyyyMMdd_HHmmss"
$dest = Join-Path $backupDir ($latest.BaseName + "_backup_" + $stamp + ".bytes")
Copy-Item $latest.FullName $dest
Write-Host ("Backed up to: {0}" -f $dest)
Write-Host ""
Write-Host "In game: Employee Manager -> dead slot -> Re-hire button. Clones equipment, room group, schedule, tasks."
Write-Host "To pre-clone a living worker: select worker -> Duplicate button."
Write-Host "If Re-hire missing: update DNFC, dead slots before that patch cannot be revived; hire manually and press Duplicate."
