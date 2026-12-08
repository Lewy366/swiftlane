# Downloads and SHA-256-verifies Swiftlane's pinned third-party helpers
# (ffmpeg, ffprobe, pdfium.dll, yt-dlp, embeddable Python + SymPy + mpmath) from Rust/pack/helpers.json.
# Never downloads "latest"; refuses any cached or freshly downloaded file whose SHA-256 differs.
param(
    [Parameter(Mandatory = $true)]
    [string]$OutDir,
    [string]$Manifest = (Join-Path $PSScriptRoot "helpers.json"),
    [string]$CacheDir = ""
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$spec = Get-Content -Path $Manifest -Raw -Encoding UTF8 | ConvertFrom-Json

if (-not $CacheDir) {
    $base = if ($env:LOCALAPPDATA) { $env:LOCALAPPDATA } else { [IO.Path]::GetTempPath() }
    $CacheDir = Join-Path $base "swiftlane-helpers"
}

New-Item -ItemType Directory -Force -Path $OutDir, (Join-Path $OutDir "licenses"), (Join-Path $OutDir "toolkit"), $CacheDir | Out-Null

function Get-VerifiedFile([string]$Url, [string]$CacheName, [string]$ExpectedSha256, [string]$Label) {
    $expected = $ExpectedSha256.ToLowerInvariant()
    $cached = Join-Path $CacheDir $CacheName
    if (Test-Path $cached) {
        $h = (Get-FileHash $cached -Algorithm SHA256).Hash.ToLowerInvariant()
        if ($h -eq $expected) {
            Write-Host "Using verified cache for $Label ($h)"
            return $cached
        }
        Write-Warning "Cached $Label hash mismatch; removing and re-downloading..."
        Remove-Item $cached -Force
    }
    $tmp = "$cached.part"
    try {
        Write-Host "Downloading $Label..."
        Invoke-WebRequest -Uri $Url -OutFile $tmp -UseBasicParsing
        $actual = (Get-FileHash $tmp -Algorithm SHA256).Hash.ToLowerInvariant()
        if ($actual -ne $expected) {
            throw "$Label SHA-256 mismatch: expected $expected, got $actual"
        }
        Move-Item -Path $tmp -Destination $cached -Force
        Write-Host "Verified $Label ($actual)"
        return $cached
    } finally {
        if (Test-Path $tmp) { Remove-Item $tmp -Force -ErrorAction SilentlyContinue }
    }
}

$scratch = Join-Path ([IO.Path]::GetTempPath()) ("swl-helpers-" + [guid]::NewGuid().ToString("N").Substring(0, 8))
New-Item -ItemType Directory -Force -Path $scratch | Out-Null

try {
    # 1. FFmpeg + FFprobe
    $ffZip = Get-VerifiedFile $spec.ffmpeg.url "ffmpeg-$($spec.ffmpeg.version).zip" $spec.ffmpeg.sha256 "FFmpeg $($spec.ffmpeg.version)"
    $ffDir = Join-Path $scratch "ffmpeg"
    Expand-Archive -Path $ffZip -DestinationPath $ffDir -Force
    $ffBin = Get-ChildItem $ffDir -Recurse -Filter "ffmpeg.exe" | Select-Object -First 1
    $fpBin = Get-ChildItem $ffDir -Recurse -Filter "ffprobe.exe" | Select-Object -First 1
    $ffLic = Get-ChildItem $ffDir -Recurse -Filter "LICENSE" | Select-Object -First 1
    if (-not $ffBin -or -not $fpBin) { throw "ffmpeg.exe or ffprobe.exe missing from archive" }
    Copy-Item $ffBin.FullName (Join-Path $OutDir "ffmpeg.exe") -Force
    Copy-Item $fpBin.FullName (Join-Path $OutDir "ffprobe.exe") -Force
    if ($ffLic) { Copy-Item $ffLic.FullName (Join-Path $OutDir "licenses\FFmpeg-LICENSE.txt") -Force }

    # 2. PDFium
    $pdfSlug = $spec.pdfium.version -replace '[^a-zA-Z0-9._-]', '-'
    $pdfTgz = Get-VerifiedFile $spec.pdfium.url "pdfium-$pdfSlug.tgz" $spec.pdfium.sha256 "PDFium $($spec.pdfium.version)"
    $pdfDir = Join-Path $scratch "pdfium"
    New-Item -ItemType Directory -Force -Path $pdfDir | Out-Null
    & tar -xzf $pdfTgz -C $pdfDir
    if ($LASTEXITCODE -ne 0) { throw "tar failed extracting pdfium" }
    $pdfDll = Get-ChildItem $pdfDir -Recurse -Filter "pdfium.dll" | Select-Object -First 1
    $pdfLic = Get-ChildItem $pdfDir -Recurse -Filter "LICENSE" | Select-Object -First 1
    if (-not $pdfDll) { throw "pdfium.dll missing from archive" }
    Copy-Item $pdfDll.FullName (Join-Path $OutDir "pdfium.dll") -Force
    if ($pdfLic) { Copy-Item $pdfLic.FullName (Join-Path $OutDir "licenses\PDFium-LICENSE.txt") -Force }

    # 3. yt-dlp
    $ytExe = Get-VerifiedFile $spec.yt_dlp.url "yt-dlp-$($spec.yt_dlp.version).exe" $spec.yt_dlp.sha256 "yt-dlp $($spec.yt_dlp.version)"
    Copy-Item $ytExe (Join-Path $OutDir "yt-dlp.exe") -Force

    # 4. Private embeddable Python + pure-Python SymPy & mpmath wheels for the calculator
    $pyZip = Get-VerifiedFile $spec.python.url "python-$($spec.python.version)-embed-amd64.zip" $spec.python.sha256 "CPython $($spec.python.version)"
    $sympyWhl = Get-VerifiedFile $spec.sympy.url "sympy-$($spec.sympy.version).whl.zip" $spec.sympy.sha256 "SymPy $($spec.sympy.version)"
    $mpmathWhl = Get-VerifiedFile $spec.mpmath.url "mpmath-$($spec.mpmath.version).whl.zip" $spec.mpmath.sha256 "mpmath $($spec.mpmath.version)"

    $pyOut = Join-Path $OutDir "toolkit\python"
    $pyLib = Join-Path $pyOut "Lib"
    if (Test-Path $pyOut) { Remove-Item $pyOut -Recurse -Force }
    New-Item -ItemType Directory -Force -Path $pyOut, $pyLib | Out-Null
    Expand-Archive -Path $pyZip -DestinationPath $pyOut -Force
    Expand-Archive -Path $sympyWhl -DestinationPath $pyLib -Force
    Expand-Archive -Path $mpmathWhl -DestinationPath $pyLib -Force

    $pth = Get-ChildItem $pyOut -Filter "python3*._pth" | Select-Object -First 1
    if (-not $pth) { throw "Missing python3*._pth in $pyOut" }
    $zipEntry = (Get-Content $pth.FullName | Where-Object { $_ -match '\.zip$' } | Select-Object -First 1)
    if (-not $zipEntry) { $zipEntry = "python313.zip" }
    $pthBody = (@($zipEntry, ".", "Lib", "..", "#import site") -join [Environment]::NewLine) + [Environment]::NewLine
    [IO.File]::WriteAllText($pth.FullName, $pthBody, [Text.UTF8Encoding]::new($false))

    $pyLic = Get-ChildItem $pyOut -Filter "LICENSE*" | Select-Object -First 1
    if ($pyLic) { Copy-Item $pyLic.FullName (Join-Path $OutDir "licenses\Python-LICENSE.txt") -Force }
    $sympyLic = Join-Path $pyLib "sympy-$($spec.sympy.version).dist-info\licenses\LICENSE"
    if (Test-Path $sympyLic) { Copy-Item $sympyLic (Join-Path $OutDir "licenses\SymPy-LICENSE.txt") -Force }
    $mpLic = Join-Path $pyLib "mpmath-$($spec.mpmath.version).dist-info\LICENSE"
    if (Test-Path $mpLic) { Copy-Item $mpLic (Join-Path $OutDir "licenses\mpmath-LICENSE.txt") -Force }

    @(
        "Bundled third-party helpers (all downloaded from pinned releases and SHA-256 verified):"
        ""
        "FFmpeg / FFprobe $($spec.ffmpeg.version)"
        "  URL:    $($spec.ffmpeg.url)"
        "  SHA256: $($spec.ffmpeg.sha256)"
        ""
        "PDFium $($spec.pdfium.version)"
        "  URL:    $($spec.pdfium.url)"
        "  SHA256: $($spec.pdfium.sha256)"
        ""
        "yt-dlp $($spec.yt_dlp.version) (Unlicense)"
        "  URL:    $($spec.yt_dlp.url)"
        "  SHA256: $($spec.yt_dlp.sha256)"
        ""
        "CPython $($spec.python.version) embeddable (PSF-2.0)"
        "  URL:    $($spec.python.url)"
        "  SHA256: $($spec.python.sha256)"
        ""
        "SymPy $($spec.sympy.version) (BSD-3-Clause)"
        "  URL:    $($spec.sympy.url)"
        "  SHA256: $($spec.sympy.sha256)"
        ""
        "mpmath $($spec.mpmath.version) (BSD-3-Clause)"
        "  URL:    $($spec.mpmath.url)"
        "  SHA256: $($spec.mpmath.sha256)"
    ) | Set-Content (Join-Path $OutDir "licenses\SOURCES.txt") -Encoding UTF8
} finally {
    Remove-Item $scratch -Recurse -Force -ErrorAction SilentlyContinue
}
