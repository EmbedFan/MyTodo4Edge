# Renders the four PNG icon sizes with System.Drawing (same artwork as icon.svg).
Add-Type -AssemblyName System.Drawing
$outDir = Join-Path $PSScriptRoot "..\extension\assets\icons"
foreach ($size in 16, 32, 48, 128) {
    $bmp = New-Object System.Drawing.Bitmap $size, $size
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = "AntiAlias"
    $g.Clear([System.Drawing.Color]::Transparent)
    $s = $size / 128.0
    $d = 26 * 2 * $s; $x = 8 * $s; $w = 112 * $s
    $path = New-Object System.Drawing.Drawing2D.GraphicsPath
    $path.AddArc($x, $x, $d, $d, 180, 90)
    $path.AddArc($x + $w - $d, $x, $d, $d, 270, 90)
    $path.AddArc($x + $w - $d, $x + $w - $d, $d, $d, 0, 90)
    $path.AddArc($x, $x + $w - $d, $d, $d, 90, 90)
    $path.CloseFigure()
    $g.FillPath((New-Object System.Drawing.SolidBrush ([System.Drawing.ColorTranslator]::FromHtml("#0f6cbd"))), $path)
    $pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::White), (16 * $s)
    $pen.StartCap = "Round"; $pen.EndCap = "Round"; $pen.LineJoin = "Round"
    $pts = [System.Drawing.PointF[]]@((New-Object System.Drawing.PointF (34*$s), (66*$s)), (New-Object System.Drawing.PointF (56*$s), (88*$s)), (New-Object System.Drawing.PointF (96*$s), (42*$s)))
    $g.DrawLines($pen, $pts)
    $bmp.Save((Join-Path $outDir "icon-$size.png"), [System.Drawing.Imaging.ImageFormat]::Png)
    $g.Dispose(); $bmp.Dispose()
}
