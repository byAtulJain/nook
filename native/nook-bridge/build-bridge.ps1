$ErrorActionPreference = 'Stop'

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$binDir = Join-Path $scriptDir 'bin'
$outExe = Join-Path $binDir 'nook-bridge.exe'
$tempExe = Join-Path $binDir ("nook-bridge.tmp.$PID.exe")

$csc = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path $csc)) {
    Write-Error "C# compiler not found at $csc"
    exit 1
}

if (-not (Test-Path $binDir)) {
    New-Item -ItemType Directory -Path $binDir -Force | Out-Null
}

# Best-effort cleanup of any previous locked binary backups
Get-ChildItem -Path $binDir -Filter 'nook-bridge.old.*.exe' -ErrorAction SilentlyContinue | ForEach-Object {
    try {
        Remove-Item -Path $_.FullName -Force -ErrorAction Stop
    } catch {
        # Still in use by an earlier running instance; ignore
    }
}
Get-ChildItem -Path $binDir -Filter 'nook-bridge.tmp.*.exe' -ErrorAction SilentlyContinue | ForEach-Object {
    try {
        Remove-Item -Path $_.FullName -Force -ErrorAction Stop
    } catch {
        # Ignore
    }
}

$winRuntimeDll = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\System.Runtime.WindowsRuntime.dll'
$winRuntimeInteropDll = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\System.Runtime.InteropServices.WindowsRuntime.dll'
$runtimeFacadeDll = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\System.Runtime.dll'
$winmdDir = 'C:\Windows\System32\WinMetadata'

$winmds = @(
    (Join-Path $winmdDir 'Windows.Media.winmd'),
    (Join-Path $winmdDir 'Windows.Foundation.winmd'),
    (Join-Path $winmdDir 'Windows.Storage.winmd'),
    (Join-Path $winmdDir 'Windows.Services.winmd')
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
    "/out:$tempExe",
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
    if (Test-Path $tempExe) {
        Remove-Item -Path $tempExe -Force -ErrorAction SilentlyContinue
    }
    Write-Error "csc.exe failed with exit code $code"
    exit $code
}

if (-not (Test-Path $tempExe)) {
    Write-Error "Build succeeded but temporary binary was not found at $tempExe"
    exit 1
}

try {
    Move-Item -Path $tempExe -Destination $outExe -Force -ErrorAction Stop
} catch {
    # Target executable is locked by a running Nook instance; Windows allows renaming an active .exe
    $oldExe = Join-Path $binDir ("nook-bridge.old.$PID.exe")
    if (Test-Path $outExe) {
        Move-Item -Path $outExe -Destination $oldExe -Force -ErrorAction Stop
    }
    Move-Item -Path $tempExe -Destination $outExe -Force -ErrorAction Stop
    Remove-Item -Path $oldExe -Force -ErrorAction SilentlyContinue
}

if (-not (Test-Path $outExe)) {
    Write-Error "Build succeeded but output binary was not found at $outExe"
    exit 1
}

$info = Get-Item $outExe
Write-Host "Built $outExe ($([Math]::Round($info.Length / 1KB, 1)) KB)"
exit 0
