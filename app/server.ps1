# Kleine webserver voor Backhand (alleen Windows, geen installatie nodig).
# Serveert de map "site" op http://localhost:4173 en opent de browser.
$ErrorActionPreference = 'Stop'
$port = 4173
$root = (Resolve-Path (Join-Path $PSScriptRoot 'site')).Path
$types = @{
  '.html' = 'text/html; charset=utf-8'; '.js' = 'text/javascript; charset=utf-8'
  '.css' = 'text/css; charset=utf-8'; '.json' = 'application/json; charset=utf-8'
  '.webmanifest' = 'application/manifest+json'; '.svg' = 'image/svg+xml'
  '.png' = 'image/png'; '.ico' = 'image/x-icon'; '.txt' = 'text/plain; charset=utf-8'
  '.woff2' = 'font/woff2'; '.woff' = 'font/woff'
}

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://localhost:$port/")
try { $listener.Start() } catch {
  Write-Host "Kan niet starten op poort $port. Staat Backhand al open in een ander venster?" -ForegroundColor Red
  Read-Host 'Druk op Enter om te sluiten'
  exit 1
}
Write-Host "Backhand draait op http://localhost:$port  (sluit dit venster om te stoppen)"
Start-Process "http://localhost:$port/"

while ($listener.IsListening) {
  $ctx = $listener.GetContext()
  try {
    $rel = [Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath).TrimStart('/')
    if ($rel -eq '') { $rel = 'index.html' }
    $file = [IO.Path]::GetFullPath((Join-Path $root $rel))
    # Alleen bestanden binnen de map "site"; onbekend pad = de app zelf (index.html).
    if (-not $file.StartsWith($root) -or -not (Test-Path $file -PathType Leaf)) {
      $file = Join-Path $root 'index.html'
    }
    $ext = [IO.Path]::GetExtension($file).ToLower()
    $ctx.Response.ContentType = if ($types.ContainsKey($ext)) { $types[$ext] } else { 'application/octet-stream' }
    if ($file -like '*sw.js') { $ctx.Response.Headers['Cache-Control'] = 'no-cache' }
    $bytes = [IO.File]::ReadAllBytes($file)
    $ctx.Response.ContentLength64 = $bytes.Length
    $ctx.Response.OutputStream.Write($bytes, 0, $bytes.Length)
  } catch {
    $ctx.Response.StatusCode = 500
  } finally {
    $ctx.Response.Close()
  }
}
