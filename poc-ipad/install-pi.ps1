# Zet het tweede scherm klaar op de Raspberry Pi (eenmalig, en opnieuw na setup-cert.ps1).
# Vereist: SSH-sleutel naar de Pi (ssh jelle@backhandpi.local werkt zonder wachtwoord).
# Doet: kopieert start-ipad.sh naar de Pi, zet een icoon "Start Backhand tweede scherm" op het bureaublad en start het scherm.
param([string]$PiHost = 'backhandpi.local', [string]$PiUser = 'jelle', [switch]$NoStart)
$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
$openssl = (Get-Command openssl -ErrorAction SilentlyContinue).Source
if (-not $openssl) { $openssl = 'C:\Program Files\Git\usr\bin\openssl.exe' }
# Via cmd, want PowerShell beschadigt binaire data in een pipe.
$q = '"' + $openssl + '"'
$spki = (cmd /c "$q x509 -in `"$here\certs\server.pem`" -pubkey -noout | $q pkey -pubin -outform der | $q dgst -sha256 -binary | $q base64").Trim()
if ($spki -notmatch '^[A-Za-z0-9+/]{43}=$') { throw "Hash van het certificaat is onbruikbaar: $spki" }
$laptop = ($env:COMPUTERNAME.ToLower() + '.local')
$script = (Get-Content "$here\pi\start-ipad.sh" -Raw).Replace('__SPKI__', $spki).Replace('__LAPTOP__', $laptop).Replace("`r`n", "`n")
$tmp = Join-Path $env:TEMP 'start-ipad.sh'
[IO.File]::WriteAllText($tmp, $script, (New-Object Text.UTF8Encoding($false)))
$target = "$PiUser@$PiHost"
ssh $target 'mkdir -p ~/poc-ipad ~/Desktop'
scp $tmp "${target}:poc-ipad/start-ipad.sh"
$desktop = "[Desktop Entry]`nType=Application`nName=Start Backhand tweede scherm`nExec=/home/$PiUser/poc-ipad/start-ipad.sh`nIcon=chromium`nTerminal=false`n"
$dtmp = Join-Path $env:TEMP 'backhand-ipad.desktop'
[IO.File]::WriteAllText($dtmp, $desktop.Replace("`r`n", "`n"), (New-Object Text.UTF8Encoding($false)))
scp $dtmp "${target}:Desktop/Start-Backhand-tweede-scherm.desktop"
ssh $target 'chmod +x ~/poc-ipad/start-ipad.sh ~/Desktop/Start-Backhand-tweede-scherm.desktop; gio set ~/Desktop/Start-Backhand-tweede-scherm.desktop metadata::trusted true 2>/dev/null; true'
Remove-Item $tmp, $dtmp
Write-Host 'Klaar. Op de Pi staat nu het icoon "Start Backhand tweede scherm" op het bureaublad.'
if (-not $NoStart) { ssh $target 'setsid ~/poc-ipad/start-ipad.sh </dev/null >/tmp/chromium.log 2>&1 &'; Write-Host 'Tweede scherm gestart op de Pi.' }
