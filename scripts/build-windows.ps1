param(
    # Optional trusted x64 Tesseract distribution containing DLLs, notices and kor/eng data.
    [string]$TesseractRoot,
    [switch]$WithoutBundledOcr
)

$ErrorActionPreference = "Stop"
if ($env:OS -ne "Windows_NT" -or [Runtime.InteropServices.RuntimeInformation]::OSArchitecture -ne "X64") {
    throw "Run this script on a Windows x64 PC with native x64 Node.js."
}

$project = Split-Path -Parent $PSScriptRoot
$target = "x86_64-pc-windows-msvc"
$bundle = Join-Path $project "src-tauri/target/$target/release/bundle/nsis"
$previousTesseract = $env:VEILKIT_BUILD_TESSERACT_DIR

Push-Location $project
try {
    if ($WithoutBundledOcr -and $TesseractRoot) {
        throw "Choose either -TesseractRoot or -WithoutBundledOcr."
    }
    if ($WithoutBundledOcr) {
        Remove-Item Env:VEILKIT_BUILD_TESSERACT_DIR -ErrorAction SilentlyContinue
    } else {
        if (!$TesseractRoot) {
            $programFiles64 = if ($env:ProgramW6432) { $env:ProgramW6432 } else { $env:ProgramFiles }
            $TesseractRoot = Join-Path $programFiles64 "Tesseract-OCR"
        }
        if (!(Test-Path -LiteralPath $TesseractRoot -PathType Container)) {
            throw "Install x64 Tesseract with kor and eng data or pass -TesseractRoot. Use -WithoutBundledOcr to build without bundled Tesseract."
        }
        $env:VEILKIT_BUILD_TESSERACT_DIR = (Resolve-Path -LiteralPath $TesseractRoot).Path
    }
    npm.cmd ci
    if ($LASTEXITCODE -ne 0) { throw "npm ci failed." }
    npm.cmd run tauri -- build --target $target --bundles nsis
    if ($LASTEXITCODE -ne 0) { throw "Tauri Windows build failed." }

    $installers = Get-ChildItem -LiteralPath $bundle -Filter "*-setup.exe"
    if (!$installers) { throw "No NSIS installer was produced in $bundle." }
    $installers | ForEach-Object { Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256 }
} finally {
    $env:VEILKIT_BUILD_TESSERACT_DIR = $previousTesseract
    Pop-Location
}
