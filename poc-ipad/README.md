# poc-ipad: laptop stuurt goals naar een tweede scherm (zonder internet)

Losstaande proefversie. Raakt de Backhand-app, Dexie en Supabase niet aan.
Enige dependency: `ws`. Server: Node, HTTPS + WSS op poort 8443 (`PORT` aanpasbaar).

## Zo gebruik je het (geen techniek nodig)

1. **Laptop:** dubbelklik op `start-laptop.bat` in de map `poc-ipad`. De laptop-pagina opent. Laat het zwarte venster open.
2. **Raspberry Pi:** dubbelklik op het icoon **Start Backhand tweede scherm** op het bureaublad.
   Het tweede scherm opent schermvullend en toont "Wachten op een goal...".
3. **Test:** typ op de laptop een rugnummer en klik **Goal**. Op de Pi verschijnt "Goal #...".
   Vul het formulier in met de muis (de assist typ je met de grote cijfertoetsen) en klik **Opslaan** of **Later invullen**.
4. Bovenaan beide pagina's staat de verbinding: groen = goed, geel = wachten, rood = geen verbinding.
5. Pi-scherm sluiten: Alt+F4 (het is een schermvullend venster zonder adresbalk).

## Eenmalige installatie (al gedaan op deze laptop)

```powershell
winget install FiloSottile.mkcert
mkcert -install
.\setup-cert.ps1        # certificaat: laptopjelle.local, localhost, 127.0.0.1, ::1, huidig ethernet-IP
netsh advfirewall firewall add rule name="poc-ipad 8443" dir=in action=allow protocol=TCP localport=8443 profile=any   # als beheerder
npm install
.\install-pi.ps1        # zet het Pi-icoon + startscript klaar (SSH-sleutel naar de Pi nodig)
```
Draai `.\install-pi.ps1` opnieuw na elke `.\setup-cert.ps1` (er komt dan een nieuwe sleutel).

## Waarom de Pi een speciale Chromium-opstart nodig heeft

- `--password-store=basic`: zonder dit blijft Chromium op de Pi eindeloos op "Loading..." staan bij elke
  http(s)-pagina (hij wacht op de sleutelhanger). Dit was de oorzaak van de eerste mislukte pogingen.
- `--ignore-certificate-errors-spki-list=<hash>`: vertrouwt precies het certificaat van de laptop. Op de Pi
  kon `libnss3-tools` niet worden geinstalleerd (sudo vraagt een wachtwoord). `rootCA.pem` staat wel op de Pi
  (`~/rootCA.pem`). Met `sudo apt install libnss3-tools` en
  `certutil -d sql:$HOME/.pki/nssdb -A -t "C,," -n backhand-poc -i ~/rootCA.pem` kan de vlag later weg.

## Overig

- `/laptop`: rugnummer + knop Goal. `/ipad`: formulier "Goal #n" (ook voor de Pi).
- Opslag: `data/goals.jsonl` (gitignored), elke wijziging wordt direct weggeschreven (fsync).
- Certificaten staan in `certs/` (gitignored). Commit nooit `rootCA-key.pem`.
- `node test.mjs` (of `npm test`) draait de server met een tijdelijk testcertificaat (vereist `openssl`, ook die van Git werkt).
- Typen aanval en posities staan als lijsten bovenaan `public/ipad.js` en `server.js` (`ATTACK_TYPES`/`POSITIONS`): pas ze samen aan.
- `POC_TEST_HTTP=1` zet de server op gewone http: alleen voor geautomatiseerde tests.

## Koppeling met de Backhand-app (doelschema bij een doelpunt)

De app (live-scherm) meldt een doelpunt van het eigen team aan deze server (`kind: 'doel'`). Het tweede scherm toont
dan alleen het doelschema; Opslaan stuurt het vak terug en de app zet het in de actie (`goalCell`).
Open de app op de laptop via `http://localhost:5173` (`npm run dev`) of via `app\Start Backhand.bat` (localhost).
Het knopje "Tweede scherm: ..." op het live-scherm toont de verbinding; tik erop om de koppeling uit/aan te zetten.
Start eerst `start-laptop.bat` (server) en daarna het Pi-icoon.
