Add-Type -AssemblyName System.Drawing

$rootDir = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$srcPath = Join-Path $rootDir "image\IMS-Logo-C.png"
$buildDir = Join-Path (Split-Path -Parent $PSScriptRoot) "build"
New-Item -ItemType Directory -Force -Path $buildDir | Out-Null

$srcImg = [System.Drawing.Image]::FromFile($srcPath)

function New-SquareLogoPngBytes([int]$size) {
    $bmp = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.Clear([System.Drawing.Color]::Transparent)

    # Rounded crisp white tile background so IMS red logo pops on dark & light Windows themes
    $radius = [int]([Math]::Max(4, $size * 0.18))
    $margin = [int]([Math]::Max(1, $size * 0.03))
    $rectW = $size - ($margin * 2)
    $rectH = $size - ($margin * 2)
    $path = New-Object System.Drawing.Drawing2D.GraphicsPath
    $d = $radius * 2
    $path.AddArc($margin, $margin, $d, $d, 180, 90)
    $path.AddArc($margin + $rectW - $d, $margin, $d, $d, 270, 90)
    $path.AddArc($margin + $rectW - $d, $margin + $rectH - $d, $d, $d, 0, 90)
    $path.AddArc($margin, $margin + $rectH - $d, $d, $d, 90, 90)
    $path.CloseFigure()

    $bgBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 255, 255, 255))
    $g.FillPath($bgBrush, $path)
    $borderPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(45, 236, 32, 40), [float]([Math]::Max(1, $size * 0.02)))
    $g.DrawPath($borderPen, $path)

    # Draw centered aspect-ratio-preserved logo
    $pad = $size * 0.12
    $maxW = $size - ($pad * 2)
    $maxH = $size - ($pad * 2)
    $scale = [Math]::Min($maxW / $srcImg.Width, $maxH / $srcImg.Height)
    $drawW = $srcImg.Width * $scale
    $drawH = $srcImg.Height * $scale
    $drawX = ($size - $drawW) / 2.0
    $drawY = ($size - $drawH) / 2.0
    $g.DrawImage($srcImg, [float]$drawX, [float]$drawY, [float]$drawW, [float]$drawH)

    $ms = New-Object System.IO.MemoryStream
    $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
    $bytes = $ms.ToArray()

    $ms.Dispose()
    $borderPen.Dispose()
    $bgBrush.Dispose()
    $path.Dispose()
    $g.Dispose()
    $bmp.Dispose()
    return ,$bytes
}

$sizes = @(16, 32, 48, 64, 128, 256)
$entries = @()
foreach ($s in $sizes) {
    $pngBytes = New-SquareLogoPngBytes $s
    $entries += @{ Size = $s; Bytes = $pngBytes }
    if ($s -eq 256) {
        [System.IO.File]::WriteAllBytes((Join-Path $buildDir "icon.png"), $pngBytes)
    }
}

# Assemble standard multi-resolution ICO file with PNG frames
$icoStream = New-Object System.IO.MemoryStream
$bw = New-Object System.IO.BinaryWriter($icoStream)
$bw.Write([UInt16]0) # Reserved
$bw.Write([UInt16]1) # Type: 1 = ICO
$bw.Write([UInt16]$entries.Count)

$offset = 6 + (16 * $entries.Count)
foreach ($e in $entries) {
    $dim = if ($e.Size -eq 256) { [byte]0 } else { [byte]$e.Size }
    $bw.Write($dim) # Width
    $bw.Write($dim) # Height
    $bw.Write([byte]0) # Color palette
    $bw.Write([byte]0) # Reserved
    $bw.Write([UInt16]1) # Color planes
    $bw.Write([UInt16]32) # Bits per pixel
    $bw.Write([UInt32]$e.Bytes.Length)
    $bw.Write([UInt32]$offset)
    $offset += $e.Bytes.Length
}
foreach ($e in $entries) {
    $bw.Write($e.Bytes)
}
$bw.Flush()
[System.IO.File]::WriteAllBytes((Join-Path $buildDir "icon.ico"), $icoStream.ToArray())

$bw.Dispose()
$icoStream.Dispose()
$srcImg.Dispose()

Write-Output "Generated icon.png and multi-size icon.ico in $buildDir"
