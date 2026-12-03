param(
    # Skip the Tesseract source build; the app then uses Tesseract installed on the PC.
    [switch]$WithoutBundledOcr
)

$ErrorActionPreference = "Stop"
if ($env:OS -ne "Windows_NT" -or [Runtime.InteropServices.RuntimeInformation]::OSArchitecture -ne "X64") {
    throw "Run this script on a Windows x64 PC with native x64 Node.js."
}

$project = Split-Path -Parent $PSScriptRoot
$target = "x86_64-pc-windows-msvc"
$bundle = Join-Path $project "src-tauri/target/$target/release/bundle/nsis"
$previousTesseract = $env:VEILKIT_BUILD_TESSERACT

Push-Location $project
try {
    if ($WithoutBundledOcr) {
        Remove-Item Env:VEILKIT_BUILD_TESSERACT -ErrorAction SilentlyContinue
    } else {
        if (!(Get-Command git -ErrorAction SilentlyContinue)) {
            throw "Install Git to build the bundled Tesseract, or use -WithoutBundledOcr."
        }
        $env:VEILKIT_BUILD_TESSERACT = "1"
    }
    npm.cmd ci
    if ($LASTEXITCODE -ne 0) { throw "npm ci failed." }
    npm.cmd run tauri -- build --target $target --bundles nsis
    if ($LASTEXITCODE -ne 0) { throw "Tauri Windows build failed." }

    $installers = Get-ChildItem -LiteralPath $bundle -Filter "*-setup.exe"
    if (!$installers) { throw "No NSIS installer was produced in $bundle." }
    $installers | ForEach-Object { Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256 }
} finally {
    $env:VEILKIT_BUILD_TESSERACT = $previousTesseract
    Pop-Location
}
