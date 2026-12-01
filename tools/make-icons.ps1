# Draws the app icons (PNG) with Windows' built-in graphics. Run once; re-run to change them.
Add-Type -AssemblyName System.Drawing
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$out = Join-Path $root 'icons'
$pts = @(@(51.5,20),@(31,54.5),@(45.25,54.5),@(41.5,80),@(63.5,44),@(49.25,44),@(59,20))
foreach ($item in @(@('icon-192.png',192),@('icon-512.png',512),@('apple-touch-icon.png',180))) {
    $size = $item[1]
    $bmp = New-Object System.Drawing.Bitmap $size, $size
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = 'AntiAlias'
    $g.Clear([System.Drawing.ColorTranslator]::FromHtml('#0b0f14'))
    $s = $size / 100.0
    $poly = $pts | ForEach-Object { New-Object System.Drawing.PointF ([float]($_[0]*$s)), ([float]($_[1]*$s)) }
    $brush = New-Object System.Drawing.SolidBrush ([System.Drawing.ColorTranslator]::FromHtml('#ffb300'))
    $g.FillPolygon($brush, [System.Drawing.PointF[]]$poly)
    $bmp.Save((Join-Path $out $item[0]), [System.Drawing.Imaging.ImageFormat]::Png)
    $g.Dispose(); $bmp.Dispose()
}
Write-Host "Icons written to $out"
