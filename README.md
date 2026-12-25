<p align="center">
  <img src="icons/icon128.png" width="96" height="96" alt="Seiten-Tracker und Blocker">
</p>

<h1 align="center">Seiten-Tracker & Blocker</h1>

<p align="center">
  Lokales Chrome-Add-on, das Besuche merkt und dich im Moment des Impulses kurz innehalten lässt.
</p>

<p align="center">
  <img alt="Manifest V3" src="https://img.shields.io/badge/Chrome-Manifest%20V3-0f6e62?style=flat-square">
  <img alt="Version 1.2.1" src="https://img.shields.io/badge/Version-1.2.1-1c1915?style=flat-square">
  <img alt="Nur lokal" src="https://img.shields.io/badge/Daten-nur%20lokal-c4a574?style=flat-square">
</p>

---

Ein ruhiger Begleiter für den Moment, in dem eine gesperrte Seite wieder auftaucht. Die Seite bleibt warm und zählt Erfolge statt Schuld. Kurz bremsen, dann eine faire Wahl: zurück zur Aufgabe, zwei Minuten Reset oder bewusst fünf Minuten ansehen.

## Auf einen Blick

| Bereich | Was passiert |
|---|---|
| **Tracken** | URL (ohne Query-Parameter), Start und Dauer jedes Besuchs bleiben in `chrome.storage.local`. |
| **Blocken** | Ein großer Menüpunkt im Popup nimmt die aktuelle Seite samt Subdomains in die Blockliste auf. |
| **Innehalten** | Die Hilfeseite startet mit einer kurzen Atempause und lässt sich überspringen. |
| **Ausweg** | Zurück zur Aufgabe, 2-Minuten-Reset oder ein Timer-Pass mit sichtbarem Countdown. |
| **Überblick** | Popup und Dashboard zeigen Umlenkungen, Konsistenz und Muster über die Zeit. |

## Im Moment des Impulses

Wenn eine geblockte Seite aufgerufen wird, landet der Tab auf der lokalen Hilfeseite:

1. **Pause** mit Atemkreis, Standard 6 Sekunden
2. **Optionaler Check:** Auto-Pilot, Überforderung, Langeweile, kurze Pause oder bewusst gewollt
3. **Kontext:** wo du gerade herkommst, plus ein kleiner nächster Schritt
4. **Wahl:** zurück zur Aufgabe, 2-Minuten-Reset oder Timer-Pass
5. **Kurze Bestätigung:** „Impuls geparkt +1“

Unten steht eine positive Tageszeile, zum Beispiel `Heute schon 3× umgelenkt · Diese Woche 5 von 7 Tagen`.

Nach Ablauf eines Passes fragt die Seite: weiter zurück oder nochmal kurz?

## Popup und Dashboard

Das Toolbar-Popup zeigt den Tagesstand, die aktuelle Seite, den großen Blocken-Button, Blockliste und die letzten Besuche. Eine Blockierung lässt sich erst nach kurzer Rückfrage aufheben.

**Dashboard öffnen** führt zu Verlauf, Umlenk-Quote, geschätzter Fokus-Zeit, Wochenziel, Heatmap, Absprüngen und einem Wochen-Spiegel. Statistiken lassen sich exportieren oder löschen. Blockliste und Einstellungen bleiben dabei erhalten.

## Installation

1. Chrome öffnen und `chrome://extensions` aufrufen
2. **Entwicklermodus** einschalten
3. **Entpackte Erweiterung laden** wählen
4. Diesen Ordner auswählen: `chrome-activity-blocker`
5. Nach einem Update die Erweiterung dort neu laden

## Nutzung

1. Symbol in der Toolbar anklicken
2. Über **Blocken** die aktuelle Seite sperren
3. Beim nächsten Aufruf die Hilfeseite nutzen
4. Im Dashboard den Verlauf über Tage und Wochen ansehen

Pause, Pass-Dauer und Wochenziel lassen sich im Popup einstellen. Eine eigene Redirect-URL kann gespeichert werden. Geblockte Aufrufe bleiben trotzdem auf der Hilfeseite, damit Pause und Ausweg erhalten bleiben.

## Daten

Alles bleibt im Browserprofil. Es gibt keinen Server und keinen externen Chart-Dienst.

| Bereich | Inhalt |
|---|---|
| Besuche | `visits`, laufende Sitzungen |
| Blocken | `blocklist`, `blockAttempts`, `passes` |
| Verlauf | `dailyStats`, `baseline`, `milestones`, `weeklyReflections` |
| Einstellungen | Pause, Pass-Dauer, Wochenziel, optionale Redirect-URL |

Neue Einträge in Besuchen und Versuchen sowie der Export enthalten URLs nur ohne Query-Parameter und Fragment. Ausnahme im lokalen Speicher: laufende Sitzungen und Pässe sowie die vorherige Seite eines Versuchs, damit der Rückweg funktioniert.

## Tests

Mit Node.js ab Version 20, ohne weitere Abhängigkeiten:

```bash
node --test
```

<p align="center">
  <sub>Nur lokal. Hilfe im Moment. Fortschritt ohne Scham.</sub>
</p>
