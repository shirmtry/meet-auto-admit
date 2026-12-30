$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$archivePath = Join-Path (Split-Path -Parent $projectRoot) 'MeetAutoAdmit.zip'
$runtimeNames = @('manifest.json', 'core.js', 'background.js', 'admission.js', 'content.js', 'popup.html', 'popup.css', 'popup.js', 'icons', 'README.md')
$runtimePaths = foreach ($name in $runtimeNames) {
    $candidate = Join-Path $projectRoot $name
    if (-not (Test-Path -LiteralPath $candidate)) { throw "Missing runtime file: $name" }
    $candidate
}
Compress-Archive -LiteralPath $runtimePaths -DestinationPath $archivePath -Force
Get-Item -LiteralPath $archivePath | Select-Object FullName, Length
