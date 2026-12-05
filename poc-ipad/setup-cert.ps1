# Maakt het certificaat voor de proefserver met mkcert (mkcert moet al geinstalleerd zijn).
# Het certificaat bevat: de .local-naam van deze pc, localhost, 127.0.0.1, ::1 en ALLE IPv4-adressen van deze pc
# (wifi, ethernet, ...), zodat het tweede scherm via elk adres werkt. Draai dit opnieuw als het IP van de pc verandert.
# Met -Alias 'Ethernet' neem je alleen het adres van die netwerkkaart.
param([string]$Alias = '')
$ErrorActionPreference = 'Stop'
if (-not (Get-Command mkcert -ErrorAction SilentlyContinue)) { throw 'mkcert niet gevonden. Installeer het eerst (zie README.md).' }
if ($Alias) {
  $ips = @((Get-NetIPAddress -InterfaceAlias $Alias -AddressFamily IPv4 -ErrorAction Stop).IPAddress)
} else {
  $ips = @(Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue | Where-Object { $_.IPAddress -notlike '127.*' } | ForEach-Object { $_.IPAddress })
}
$names = @(($env:COMPUTERNAME.ToLower() + '.local'), 'localhost', '127.0.0.1', '::1') + $ips
New-Item -ItemType Directory -Force -Path "$PSScriptRoot\certs" | Out-Null
mkcert -cert-file "$PSScriptRoot\certs\server.pem" -key-file "$PSScriptRoot\certs\server-key.pem" @names
Write-Host "Certificaat gemaakt voor: $($names -join ', ')"
Write-Host "Alleen deze file naar de Pi/iPad: $(mkcert -CAROOT)\rootCA.pem  (NOOIT rootCA-key.pem)"
