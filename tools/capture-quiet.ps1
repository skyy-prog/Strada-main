# Run the remaining shot list in order, waiting for GPU headroom between shots.
# Run from the project root. Supply the same candidate and script revisions for the whole reel.
param(
  [string]$Reel='treMotori',
  [ValidateRange(1,24)][int]$Samples=24,
  [string[]]$Shots=@('fari','verde','radica','porto','via','fuga','curva','orologio','cascata','fondo','acqua','sbandata',
                     'falco','dieci','uscita','innesto','neve','sfreccia','rossa','punta','stella')
)
$ErrorActionPreference='Stop'
if ($Reel -notmatch '^[a-zA-Z0-9_-]+$') { throw 'Invalid reel name' }
$env:CANDIDATE='1'
$env:REEL=$Reel
$env:FILM_SAMPLES="$Samples"
$env:FRAME_REST='0.404'
$base='temp/film/'+$Reel
$hash=(Get-FileHash -LiteralPath 'temp/candidate/Strada.html').Hash
$stamp=$null
foreach ($shot in $Shots){
  if ($shot -notmatch '^[a-z]+$'){throw 'Invalid camera name'}
  $entry=Get-ChildItem -LiteralPath $base -Filter "??-$shot.json" -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($entry){
    $meta=Get-Content -LiteralPath $entry.FullName -Raw | ConvertFrom-Json
    if ($meta.revision -ne $hash -or $meta.samples -ne $Samples -or $meta.mode -ne 'render' -or
       -not (Test-Path -LiteralPath ([IO.Path]::ChangeExtension($entry.FullName,'mkv')))) {
       throw "Unexpected source in $shot"
    }
    if ($stamp -and $stamp -ne $meta.scripts) {throw 'Script revision changed'}
    $stamp=$meta.scripts
    Write-Output "Keeping $shot"
    continue
  }
  $check=0
  do {
    $gpu=(Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine -Filter "UtilizationPercentage>1" |
      Where-Object { $_.Name -match '_engtype_3D$' } | Measure-Object -Sum -Property UtilizationPercentage).Sum
    $free=(Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory/1MB
    $busy=($gpu -gt 43 -or $free -lt 12 -or (Test-Path -LiteralPath "$base/hold"))
    if ($busy) {
      if ($check % 5 -eq 0){Write-Output "$(Get-Date -Format 'HH:mm:ss') Holding $shot (GPU $gpu%, free memory $([math]::Round($free,1)) GiB)"}
      $check++
      Start-Sleep -Seconds 20
    }
  } while ($busy)
  if ((Get-FileHash -LiteralPath 'temp/candidate/Strada.html').Hash -ne $hash){throw 'Game revision changed'}
  Write-Output "$(Get-Date -Format 'HH:mm:ss') Starting $shot"
  node tools/trailer.mjs render $shot
  if ($LASTEXITCODE -ne 0){ throw "Capture failed at $shot" }
}
Write-Output 'Reel complete'
