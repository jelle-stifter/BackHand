# Backhand (map heet Pivotal)

Handbal-statistiek-app (PWA). UI in het Nederlands, code in het Engels.

## Begin van elke nieuwe chat: eerst lezen
1. `WERKLOG.txt`: actuele stand van zaken, laatste wijzigingen, open punten. Lees dit altijd het eerst en tot het eind.
2. `PROJECT-SAMENVATTING.txt`: wat de app is, stack, structuur, online/Supabase-deel.
3. `README.md`: commando's (npm run dev/build/preview/test) en installatie.
4. Alleen indien nodig voor de taak:
   - `Scope.txt`: de oorspronkelijke opdracht (tablet-live-pagina, flows, voorbereiding).
   - `DEMO.txt`: demo-script. `REVIEW.txt`: code review van 17-11-2026 (niet in git).
   - `HVM-spelers.txt` en `HVM-spelers-import.txt`: spelerslijst en importformaat van team HVM.
   - `supabase/`: SQL-scripts van de database (nummering volgen).

## Vaste regel: ALLES in het werklog
- Elke aanpassing (code, instellingen, bestanden, kaart/stick-versie, besluiten, open punten) direct in `WERKLOG.txt` zetten, als nieuw blok onderaan met datum.
- Doe dat in dezelfde beurt als de aanpassing, ook bij kleine dingen, zonder dat Jelle erom hoeft te vragen.
- Noem erbij: wat, waarom, welke bestanden, wat nog open staat.
- Wijzigt de basis (stack, structuur, belangrijke afspraken)? Werk dan ook `PROJECT-SAMENVATTING.txt` bij.

## Werkafspraken
- Eerst bouwen en testen (`npm run build`, `npm test`) voordat je zegt dat iets klaar is. Meld ook wat je niet kon testen.
- Kant-en-klare testversie: map `Backhand-App` op microSD (E:) en usbstick (F:), met `app\` = de `dist`-map. Na een wijziging opnieuw bouwen en kopiëren, en in het werklog zetten of de kaart/stick bijgewerkt is.
- Testversie via Git: map `app\` in de repo (`Start Backhand.bat`, `server.ps1`, `LEESMIJ.txt` en `site\` = de gebouwde `dist`). Na een wijziging: `npm run build`, dan `site\` vervangen door de nieuwe `dist` (`Remove-Item app\site -Recurse; Copy-Item dist app\site -Recurse`), committen en pushen. Noteer dit in het werklog.
- Geheime sleutels (`.env.local`) nooit in de kant-en-klare map of in git zetten.
