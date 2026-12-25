# Seiten-Tracker & Blocker

Chrome-Add-on (Manifest V3) zum lokalen Tracken besuchter Webseiten und zum Begleiten im Moment, in dem eine geblockte Seite aufgerufen wird.

## Funktionen

- Activity-Tracking: URL (ohne Query-Parameter), Startzeit und Dauer jedes Besuchs in `chrome.storage.local`
- Großer eigener Menüpunkt **Blocken** im Toolbar-Popup
- Blockliste mit Weiterleitung auf die lokale Hilfeseite `blocked.html`; ein geblockter Host gilt auch für alle Subdomains
- Blockseite mit kurzer Pause, optionalem Impuls-Check und fairen Auswegen: zurück zur Aufgabe, 2-Minuten-Reset oder bewusster Timer-Pass
- Positive Tageszeile statt reiner Versuchszahlen
- Dashboard mit Umlenk-Quote, Fokus-Zeit, Konsistenz, Heatmap, Absprüngen und Wochen-Spiegel
- Bestätigung, bevor eine Blockierung aufgehoben wird
- Export und Löschen der Statistiken im Dashboard

## Installation

1. Chrome öffnen und `chrome://extensions` aufrufen
2. **Entwicklermodus** einschalten
3. **Entpackte Erweiterung laden** wählen
4. Diesen Ordner auswählen: `chrome-activity-blocker`
5. Nach einem Update die Erweiterung dort neu laden

## Nutzung

- Symbol in der Toolbar anklicken
- Über den großen Menüpunkt **Blocken** die aktuelle Seite sperren
- Beim nächsten Aufruf erscheint die Hilfeseite mit Pause und Ausweg
- **Dashboard öffnen** zeigt den Verlauf über Tage und Wochen
- Geblockte Hosts erscheinen in der Blockliste und können dort nach Rückfrage entfernt werden

## Daten

Alles bleibt lokal im Browserprofil:

- `visits`, `blockAttempts`, `blocklist`, `settings`
- `dailyStats` für dauerhafte Tageswerte
- `passes` für laufende Timer-Pässe
- `baseline`, `milestones`, `weeklyReflections`

Neue Einträge in Besuchen und Versuchen sowie der Export enthalten URLs nur ohne Query-Parameter und Fragment. Ausnahme im lokalen Speicher: laufende Sitzungen und Pässe sowie die vorherige Seite eines Versuchs, damit der Rückweg funktioniert.

Eine eigene Redirect-URL kann gespeichert werden. Geblockte Aufrufe bleiben trotzdem auf der Hilfeseite, damit Pause und Ausweg nicht verloren gehen.

## Tests

Mit Node.js ab Version 20, ohne weitere Abhängigkeiten:

```bash
node --test
```
