param(
  [string]$FacilityDir = "C:\Program Files\Epic Games\DefinitelyNotFriedChpP6vn\DNFC_Data\StreamingAssets\FacilityData",
  [string]$WorldFilter = "oe_",
  [string]$SaveName = "",
  [switch]$Resurrect
)
function Read7Bit([byte[]]$b, [ref]$p) {
  $r = 0; $s = 0
  while ($true) {
    $c = $b[$p.Value]; $p.Value++
    $r = $r -bor (($c -band 0x7F) -shl $s); $s += 7
    if (($c -band 0x80) -eq 0) { break }
  }
  $r
}
function ReadLPS([byte[]]$b, [ref]$p) {
  $n = Read7Bit $b $p
  if ($p.Value + $n -gt $b.Length) { return $null }
  $s = [System.Text.Encoding]::UTF8.GetString($b, $p.Value, $n)
  $p.Value += $n
  $s
}
function FindBytes([byte[]]$b, [byte[]]$n, [int]$from) {
  for ($i = $from; $i -le $b.Length - $n.Length; $i++) {
    $hit = $true
    for ($j = 0; $j -lt $n.Length; $j++) {
      if ($b[$i + $j] -ne $n[$j]) { $hit = $false; break }
    }
    if ($hit) { return $i }
  }
  -1
}
$files = Get-ChildItem -Path $FacilityDir -Filter "*.bytes" | Sort-Object LastWriteTime -Descending
if ($SaveName -ne "") { $files = $files | Where-Object { $_.Name -eq $SaveName } }
else {
  $files = $files | Where-Object {
    $t = $_.BaseName
    try { [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String($t)) -like ("*" + $WorldFilter + "*") } catch { $false }
  }
}
if (-not $files) { Write-Host "No matching save."; exit 1 }
$target = $files[0]
$bytes = [System.IO.File]::ReadAllBytes($target.FullName)
$tag = [byte[]]@(0x13) + [System.Text.Encoding]::ASCII.GetBytes("CharacterCombatData")
$records = @()
$pos = 0
while (($pos = FindBytes $bytes $tag $pos) -ge 0) {
  $p = $pos + $tag.Length
  if ($p + 4 -gt $bytes.Length) { $pos++; continue }
  $count = [System.BitConverter]::ToUInt32($bytes, $p); $p += 4
  if ($count -ne 15) { $pos++; continue }
  $names = @(); $ok = $true
  for ($k = 0; $k -lt 15; $k++) {
    $s = ReadLPS $bytes ([ref]$p)
    if ($null -eq $s) { $ok = $false; break }
    $names += $s
  }
  if (-not $ok -or $names[0] -ne "IsDead") { $pos++; continue }
  if ($p + 15 -gt $bytes.Length) { $pos++; continue }
  $types = $bytes[$p..($p + 14)]; $p += 15
  $prims = @(); $extra = @()
  for ($k = 0; $k -lt 15; $k++) {
    $t = $types[$k]
    if ($t -eq 0) { $prims += $bytes[$p]; $extra += ""; $p++ }
    elseif ($t -eq 3) { $prims += -1; $extra += (ReadLPS $bytes ([ref]$p)) }
    elseif ($t -eq 4) { $prims += -1; $extra += (ReadLPS $bytes ([ref]$p)); $p += 4 }
    elseif ($t -eq 7) { $prims += $bytes[$p]; $extra += "arr"; $p++ }
    elseif ($t -eq 1 -or $t -eq 2 -or $t -eq 5 -or $t -eq 6) { $prims += -1; $extra += "" }
    else { $ok = $false; break }
  }
  if (-not $ok) { $pos++; continue }
  $records += [pscustomobject]@{ Offset = $pos; ValStart = $p; Names = $names; Types = $types; Prims = $prims }
  $pos++
}
Write-Host ("Save: {0} ({1} MB) combat-records={2}" -f $target.Name, ([math]::Round($target.Length / 1MB, 1)), $records.Count)
$primSize = @{ 0 = 1; 1 = 1; 2 = 1; 3 = 2; 4 = 2; 5 = 4; 6 = 4; 7 = 8; 8 = 8; 9 = 4; 10 = 8; 11 = 16; 12 = 8; 13 = 2 }
foreach ($r in $records) {
  $isDead = $bytes[$r.ValStart]
  $hex = ($bytes[$r.ValStart..($r.ValStart + 23)] | ForEach-Object { $_.ToString("X2") }) -join " "
  $tp = ($r.Types[0..5] | ForEach-Object { $_.ToString() }) -join ","
  $pp = ($r.Prims[0..5] | ForEach-Object { $_.ToString() }) -join ","
  Write-Host ("rec@{0} IsDead={1} types[{2}] prims[{3}] val={4}" -f $r.Offset, $isDead, $tp, $pp, $hex)
}
$dead = $records | Where-Object { $bytes[$_.ValStart] -eq 1 }
Write-Host ("Dead flags set: {0}" -f $dead.Count)
if ($Resurrect -and $dead.Count -gt 0) {
  $dest = Join-Path $FacilityDir ("manual-backup\" + $target.BaseName + "_preress_" + (Get-Date -Format "yyyyMMdd_HHmmss") + ".bytes")
  New-Item -ItemType Directory -Force -Path (Join-Path $FacilityDir "manual-backup") | Out-Null
  Copy-Item $target.FullName $dest -Force
  Write-Host ("Backup: {0}" -f $dest)
  foreach ($r in $dead) {
    $bytes[$r.ValStart] = 0
    for ($k = 1; $k -le 5; $k++) {
      if ($r.Types[$k] -eq 0 -and ($r.Prims[$k] -eq 0 -or $r.Prims[$k] -eq 1 -or $r.Prims[$k] -eq 2)) {
        $bytes[$r.ValStart + $k] = 0
      }
    }
    $dtIdx = [array]::IndexOf($r.Names, "CurrentDeathType")
    if ($dtIdx -ge 0 -and $r.Types[$dtIdx] -eq 0 -and $r.Prims[$dtIdx] -eq 5) {
      $off = $r.ValStart
      for ($k = 0; $k -lt $dtIdx; $k++) {
        if ($r.Types[$k] -eq 0) { $off += $primSize[$r.Prims[$k]] }
        else { $off = -1; break }
      }
      if ($off -gt 0) { for ($z = 0; $z -lt 4; $z++) { $bytes[$off + $z] = 0 } }
    }
  }
  [System.IO.File]::WriteAllBytes($target.FullName, $bytes)
  Write-Host "Patched. In game: Load -> most recent save (same name) BEFORE next autosave."
}
