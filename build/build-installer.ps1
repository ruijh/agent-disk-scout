$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$rootDir = Split-Path -Parent $PSScriptRoot
$stageDir = Join-Path $rootDir 'dist\stage'
$distDir  = Join-Path $rootDir 'dist'

Write-Host "=== 1. Generating Google-style multi-resolution icon ==="
powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $rootDir 'build\make-icon.ps1')

Write-Host "`n=== 2. Compiling native silent launcher (AgentDiskScout.exe) ==="
$csc = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path $csc)) { throw "C# compiler not found at $csc" }
$launcherOut = Join-Path $rootDir 'AgentDiskScout.exe'
& $csc /nologo /target:winexe /optimize+ "/win32icon:$rootDir\assets\app.ico" "/out:$launcherOut" /reference:System.Windows.Forms.dll (Join-Path $rootDir 'build\Launcher.cs')
if ($LASTEXITCODE -ne 0) { throw "csc.exe failed with exit code $LASTEXITCODE" }

Write-Host "`n=== 3. Preparing clean staging directory ($stageDir) ==="
if (Test-Path $stageDir) { Remove-Item -LiteralPath $stageDir -Recurse -Force }
New-Item -ItemType Directory -Path $stageDir -Force | Out-Null
New-Item -ItemType Directory -Path (Join-Path $stageDir 'runtime') -Force | Out-Null

Copy-Item -Path $launcherOut -Destination $stageDir
Copy-Item -Path (Join-Path $rootDir 'package.json') -Destination $stageDir
Copy-Item -Path (Join-Path $rootDir 'README.md') -Destination $stageDir
Copy-Item -Path (Join-Path $rootDir 'assets') -Destination $stageDir -Recurse
Copy-Item -Path (Join-Path $rootDir 'src') -Destination $stageDir -Recurse
Copy-Item -Path (Join-Path $rootDir 'public') -Destination $stageDir -Recurse

# Bundle Node.js runtime so target machines don't need Node.js installed
$nodeSrc = (Get-Command node -ErrorAction Stop).Source
Write-Host "Bundling portable Node.js runtime from: $nodeSrc"
Copy-Item -Path $nodeSrc -Destination (Join-Path $stageDir 'runtime\node.exe')

Write-Host "`n=== 4. Locating Inno Setup Compiler (ISCC.exe) ==="
$isccCandidates = @(
    "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe",
    'C:\Program Files (x86)\Inno Setup 6\ISCC.exe',
    'C:\Program Files\Inno Setup 6\ISCC.exe'
)
$iscc = $isccCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $iscc) {
    $cmd = Get-Command iscc -ErrorAction SilentlyContinue
    if ($cmd) { $iscc = $cmd.Source }
}
if (-not $iscc) {
    throw "Inno Setup 6 (ISCC.exe) not found. Install via: winget install -e --id JRSoftware.InnoSetup --scope user"
}
Write-Host "Using ISCC: $iscc"

Write-Host "`n=== 5. Building Setup Installer (.exe) ==="
$issPath = Join-Path $rootDir 'installer\AgentDiskScout.iss'
& $iscc $issPath
if ($LASTEXITCODE -ne 0) { throw "ISCC.exe failed with exit code $LASTEXITCODE" }

Write-Host "`n=== 6. Build Output Verification ==="
$setupFile = Get-ChildItem -Path $distDir -Filter 'AgentDiskScout-Setup-*.exe' | Sort-Object LastWriteTime -Descending | Select-Object -First 1
if ($setupFile) {
    $sha = (Get-FileHash -Algorithm SHA256 -Path $setupFile.FullName).Hash
    $sizeMB = [math]::Round($setupFile.Length / 1MB, 2)
    Write-Host "SUCCESS: $($setupFile.FullName)"
    Write-Host "Size:    $sizeMB MB ($($setupFile.Length) bytes)"
    Write-Host "SHA256:  $sha"
} else {
    throw "Installer executable was not produced."
}
