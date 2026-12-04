# poc-ipad: laptop stuurt goals naar een tweede scherm (zonder internet)

Losstaande proefversie. Raakt de Backhand-app, Dexie en Supabase niet aan.
Enige dependency: `ws`. Server: Node, HTTPS + WSS op poort 8443 (`PORT` aanpasbaar).

- `/laptop`: rugnummer + knop Goal. `/ipad`: formulier "Goal #n" (ook voor de Pi).
- Opslag: `data/goals.jsonl` (gitignored), elke wijziging wordt direct weggeschreven (fsync).
- Certificaten staan in `certs/` (gitignored). Commit nooit `rootCA-key.pem`.
- `npm test` draait de server met een tijdelijk testcertificaat (vereist `openssl`).
- Typen aanval en posities staan als lijsten bovenaan `public/ipad.js` en `server.js` (`ATTACK_TYPES`/`POSITIONS`): pas ze samen aan.
- `POC_TEST_HTTP=1` zet de server op gewone http: alleen voor geautomatiseerde tests.

Start: `npm install` (eenmalig), daarna `npm start`.
