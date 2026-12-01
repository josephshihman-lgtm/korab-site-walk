# Korab Site Walk - small local web server for testing on this computer only.
# (On the phone the app is served by free hosting instead - see README.md.)
# Keep this file plain ASCII (Windows PowerShell 5.1 reads it without a BOM).
param([int]$Port = 8770, [switch]$NoBrowser)
$ErrorActionPreference = 'Stop'

$root = (Resolve-Path (Split-Path -Parent $MyInvocation.MyCommand.Path)).Path
$types = @{
    '.html' = 'text/html; charset=utf-8'; '.css' = 'text/css; charset=utf-8'; '.js' = 'text/javascript; charset=utf-8'
    '.json' = 'application/json'; '.webmanifest' = 'application/manifest+json'; '.svg' = 'image/svg+xml'
    '.png' = 'image/png'; '.ico' = 'image/x-icon'; '.md' = 'text/plain; charset=utf-8'
}

$url = "http://localhost:$Port/"
$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add($url)
try { $listener.Start() }
catch { Write-Host "Could not start on $url - it may already be running."; exit 1 }
Write-Host "Korab Site Walk is running at $url  (close this window to stop)"
if (-not $NoBrowser) { Start-Process $url }

function Send-Bytes($ctx, [int]$status, [string]$type, [byte[]]$bytes) {
    $ctx.Response.StatusCode = $status
    $ctx.Response.ContentType = $type
    $ctx.Response.Headers.Add('Cache-Control', 'no-cache')
    $ctx.Response.ContentLength64 = $bytes.Length
    $ctx.Response.OutputStream.Write($bytes, 0, $bytes.Length)
    $ctx.Response.Close()
}
$notFound = [Text.Encoding]::UTF8.GetBytes('Not found')

while ($listener.IsListening) {
    $ctx = $listener.GetContext()
    try {
        if ($ctx.Request.Headers['Host'] -ne "localhost:$Port" -or $ctx.Request.HttpMethod -ne 'GET') {
            Send-Bytes $ctx 403 'text/plain' ([Text.Encoding]::UTF8.GetBytes('Forbidden')); continue
        }
        $rel = [Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath).TrimStart('/')
        if ($rel -eq '') { $rel = 'index.html' }
        $file = [IO.Path]::GetFullPath((Join-Path $root $rel))
        # Only serve files inside this folder, and never the tools / server scripts.
        if (-not $file.StartsWith($root + '\') -or $file -like '*.ps1' -or -not (Test-Path $file -PathType Leaf)) {
            Send-Bytes $ctx 404 'text/plain' $notFound; continue
        }
        $type = $types[[IO.Path]::GetExtension($file).ToLower()]
        if (-not $type) { $type = 'application/octet-stream' }
        Send-Bytes $ctx 200 $type ([IO.File]::ReadAllBytes($file))
    }
    catch {
        Write-Host "Request failed: $($_.Exception.Message)"
        try { $ctx.Response.Abort() } catch {}
    }
}
