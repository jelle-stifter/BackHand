# Maakt het certificaat voor de proefserver met mkcert (mkcert moet al geinstalleerd zijn).
# Het certificaat bevat: de .local-naam van deze laptop, localhost, 127.0.0.1, ::1 en het huidige IP van de ethernetkaart.
# Draai dit opnieuw als het link-local IP (169.254.x.x) verandert en je het IP in de URL gebruikt.
param([string]$Alias = 'Ethernet')
$ErrorActionPreference = 'Stop'
if (-not (Get-Command mkcert -ErrorAction SilentlyContinue)) { throw 'mkcert niet gevonden. Installeer het eerst (zie README.md).' }
$ip = (Get-NetIPAddress -InterfaceAlias $Alias -AddressFamily IPv4 -ErrorAction Stop | Select-Object -First 1).IPAddress
$names = @(($env:COMPUTERNAME.ToLower() + '.local'), 'localhost', '127.0.0.1', '::1', $ip)
New-Item -ItemType Directory -Force -Path "$PSScriptRoot\certs" | Out-Null
mkcert -cert-file "$PSScriptRoot\certs\server.pem" -key-file "$PSScriptRoot\certs\server-key.pem" @names
Write-Host "Certificaat gemaakt voor: $($names -join ', ')"
Write-Host "Alleen deze file naar de Pi/iPad: $(mkcert -CAROOT)\rootCA.pem  (NOOIT rootCA-key.pem)"
