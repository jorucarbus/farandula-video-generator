# Lee el texto de una lista de imágenes con el OCR que ya trae Windows (gratis, sin descargas). Una línea JSON por imagen: { f, w, h, l: [[texto, x0, y0, x1, y1], ...] } (0-1).
# Uso: powershell.exe -NoProfile -ExecutionPolicy Bypass -File letras.ps1 <lista.txt con una ruta por línea> <salida.jsonl>
param([string]$lista, [string]$salida)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
[void][Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
[void][Windows.Graphics.Imaging.BitmapDecoder, Windows.Foundation, ContentType = WindowsRuntime]
[void][Windows.Storage.StorageFile, Windows.Foundation, ContentType = WindowsRuntime]
[void][Windows.Globalization.Language, Windows.Foundation, ContentType = WindowsRuntime]
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Esperar($op, $tipo) { $t = $asTask.MakeGenericMethod($tipo).Invoke($null, @($op)); [void]$t.Wait(-1); $t.Result }
$motor = $null
foreach ($l in 'es-MX', 'es-ES', 'en-US') { if (-not $motor) { try { $motor = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage([Windows.Globalization.Language]::new($l)) } catch { } } }
if (-not $motor) { $motor = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages() }
if (-not $motor) { throw 'Windows no tiene OCR instalado' }
$w = New-Object System.IO.StreamWriter($salida, $false, (New-Object System.Text.UTF8Encoding($false)))
$inv = [Globalization.CultureInfo]::InvariantCulture
foreach ($f in [IO.File]::ReadAllLines($lista, [Text.Encoding]::UTF8)) {
  if (-not $f) { continue }
  $arch = Esperar ([Windows.Storage.StorageFile]::GetFileFromPathAsync($f.Replace('/', '\'))) ([Windows.Storage.StorageFile])
  $st = Esperar ($arch.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
  $dec = Esperar ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($st)) ([Windows.Graphics.Imaging.BitmapDecoder])
  $bmp = Esperar ($dec.GetSoftwareBitmapAsync([Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8, [Windows.Graphics.Imaging.BitmapAlphaMode]::Premultiplied)) ([Windows.Graphics.Imaging.SoftwareBitmap])
  $r = Esperar ($motor.RecognizeAsync($bmp)) ([Windows.Media.Ocr.OcrResult])
  $W1 = [double]$bmp.PixelWidth; $H1 = [double]$bmp.PixelHeight
  $ls = foreach ($li in $r.Lines) {
    $x0 = 1e9; $y0 = 1e9; $x1 = 0; $y1 = 0
    foreach ($p in $li.Words) { $b = $p.BoundingRect; $x0 = [Math]::Min($x0, $b.X); $y0 = [Math]::Min($y0, $b.Y); $x1 = [Math]::Max($x1, $b.X + $b.Width); $y1 = [Math]::Max($y1, $b.Y + $b.Height) }
    $t = $li.Text.Replace('\', ' ').Replace('"', "'") -replace '[\x00-\x1f]', ' '
    $n = foreach ($v in ($x0 / $W1), ($y0 / $H1), ($x1 / $W1), ($y1 / $H1)) { $v.ToString('0.####', $inv) }
    '["' + $t + '",' + ($n -join ',') + ']'
  }
  $w.WriteLine('{"f":"' + [IO.Path]::GetFileName($f) + '","w":' + $W1 + ',"h":' + $H1 + ',"l":[' + (@($ls) -join ',') + ']}')
  $st.Dispose(); $bmp.Dispose()
}
$w.Close()
