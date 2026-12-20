$ErrorActionPreference = 'Stop'

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$binDir = Join-Path $scriptDir 'bin'
$outExe = Join-Path $binDir 'nook-bridge.exe'

$csc = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path $csc)) {
    Write-Error "C# compiler not found at $csc"
    exit 1
}

if (-not (Test-Path $binDir)) {
    New-Item -ItemType Directory -Path $binDir -Force | Out-Null
}

$winRuntimeDll = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\System.Runtime.WindowsRuntime.dll'
$winRuntimeInteropDll = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\System.Runtime.InteropServices.WindowsRuntime.dll'
$runtimeFacadeDll = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\System.Runtime.dll'
$winmdDir = 'C:\Windows\System32\WinMetadata'

$winmds = @(
    (Join-Path $winmdDir 'Windows.Media.winmd'),
    (Join-Path $winmdDir 'Windows.Foundation.winmd'),
    (Join-Path $winmdDir 'Windows.Storage.winmd')
)

foreach ($dep in ($winmds + @($winRuntimeDll, $winRuntimeInteropDll, $runtimeFacadeDll))) {
    if (-not (Test-Path $dep)) {
        Write-Error "Required assembly/metadata not found: $dep"
        exit 1
    }
}

$sources = Get-ChildItem -Path $scriptDir -Filter '*.cs' | Sort-Object Name | Select-Object -ExpandProperty FullName
if (-not $sources -or $sources.Count -eq 0) {
    Write-Error "No .cs source files found in $scriptDir"
    exit 1
}

$argsList = @(
    '/nologo',
    '/target:exe',
    '/optimize+',
    '/platform:x64',
    "/out:$outExe",
    '/reference:System.dll',
    '/reference:System.Core.dll',
    '/reference:System.Drawing.dll',
    '/reference:System.Windows.Forms.dll',
    '/reference:System.Web.Extensions.dll',
    "/reference:$winRuntimeDll",
    "/reference:$winRuntimeInteropDll",
    "/reference:$runtimeFacadeDll"
)

foreach ($w in $winmds) {
    $argsList += "/reference:$w"
}

foreach ($src in $sources) {
    $argsList += $src
}

Write-Host "Building nook-bridge.exe from $($sources.Count) C# files..."
& $csc @argsList
$code = $LASTEXITCODE
if ($code -ne 0) {
    Write-Error "csc.exe failed with exit code $code"
    exit $code
}

if (-not (Test-Path $outExe)) {
    Write-Error "Build succeeded but output binary was not found at $outExe"
    exit 1
}

$info = Get-Item $outExe
Write-Host "Built $outExe ($([Math]::Round($info.Length / 1KB, 1)) KB)"
exit 0
