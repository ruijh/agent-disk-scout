Add-Type -AssemblyName System.Drawing

$rootDir = Split-Path -Parent $PSScriptRoot
$assetsDir = Join-Path $rootDir 'assets'
New-Item -ItemType Directory -Path $assetsDir -Force | Out-Null
$icoPath = Join-Path $assetsDir 'app.ico'

function New-IconPngBytes {
    param([int]$Size)
    $bmp = New-Object System.Drawing.Bitmap($Size, $Size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.Clear([System.Drawing.Color]::Transparent)

    $pad = [float]($Size * 0.06)
    $rectSize = [float]($Size - 2 * $pad)
    $radius = [float]($Size * 0.22)

    # White rounded square background with subtle border
    $path = New-Object System.Drawing.Drawing2D.GraphicsPath
    $d = $radius * 2
    $path.AddArc($pad, $pad, $d, $d, 180, 90)
    $path.AddArc($pad + $rectSize - $d, $pad, $d, $d, 270, 90)
    $path.AddArc($pad + $rectSize - $d, $pad + $rectSize - $d, $d, $d, 0, 90)
    $path.AddArc($pad, $pad + $rectSize - $d, $d, $d, 90, 90)
    $path.CloseFigure()

    $bgBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 255, 255, 255))
    $g.FillPath($bgBrush, $path)
    $borderPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 218, 220, 224), [math]::Max(1.0, $Size * 0.025))
    $g.DrawPath($borderPen, $path)

    # Google 4-color ring arcs
    $stroke = [float]([math]::Max(2.0, $Size * 0.145))
    $ringMargin = [float]($Size * 0.23)
    $ringSize = [float]($Size - 2 * $ringMargin)
    $ringRect = New-Object System.Drawing.RectangleF($ringMargin, $ringMargin, $ringSize, $ringSize)

    $colors = @(
        @{ C = [System.Drawing.Color]::FromArgb(255, 234, 67, 53);  Start = -90; Sweep = 84 },  # Red
        @{ C = [System.Drawing.Color]::FromArgb(255, 66, 133, 244); Start = 0;   Sweep = 84 },  # Blue
        @{ C = [System.Drawing.Color]::FromArgb(255, 52, 168, 83);  Start = 90;  Sweep = 84 },  # Green
        @{ C = [System.Drawing.Color]::FromArgb(255, 251, 188, 4);  Start = 180; Sweep = 84 }   # Yellow
    )
    foreach ($seg in $colors) {
        $pen = New-Object System.Drawing.Pen($seg.C, $stroke)
        $pen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
        $pen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
        $g.DrawArc($pen, $ringRect, $seg.Start, $seg.Sweep)
        $pen.Dispose()
    }

    # Center blue dot
    $dotSize = [float]($Size * 0.22)
    $dotPos = [float](($Size - $dotSize) / 2.0)
    $dotBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 26, 115, 232))
    $g.FillEllipse($dotBrush, $dotPos, $dotPos, $dotSize, $dotSize)

    $dotBrush.Dispose()
    $borderPen.Dispose()
    $bgBrush.Dispose()
    $path.Dispose()
    $g.Dispose()

    $ms = New-Object System.IO.MemoryStream
    $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
    $bmp.Dispose()
    return $ms.ToArray()
}

# Build valid multi-resolution ICO with PNG frames (16, 32, 48, 256)
$sizes = @(16, 32, 48, 256)
$frames = @()
foreach ($s in $sizes) {
    $frames += ,@($s, (New-IconPngBytes -Size $s))
}

$fs = [System.IO.File]::Open($icoPath, [System.IO.FileMode]::Create)
$bw = New-Object System.IO.BinaryWriter($fs)

# ICONDIR header (6 bytes)
$bw.Write([uint16]0)
$bw.Write([uint16]1)
$bw.Write([uint16]$frames.Count)

$offset = 6 + (16 * $frames.Count)
foreach ($f in $frames) {
    $sz = [int]$f[0]
    $data = [byte[]]$f[1]
    $dim = if ($sz -ge 256) { [byte]0 } else { [byte]$sz }
    $bw.Write($dim)               # Width
    $bw.Write($dim)               # Height
    $bw.Write([byte]0)            # ColorCount
    $bw.Write([byte]0)            # Reserved
    $bw.Write([uint16]1)          # Planes
    $bw.Write([uint16]32)         # BitCount
    $bw.Write([uint32]$data.Length)
    $bw.Write([uint32]$offset)
    $offset += $data.Length
}
foreach ($f in $frames) {
    $bw.Write([byte[]]$f[1])
}
$bw.Close()
$fs.Close()

Write-Host "Generated icon: $icoPath ($((Get-Item $icoPath).Length) bytes)"
