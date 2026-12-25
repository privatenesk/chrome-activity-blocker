# Seiten-Tracker & Blocker

Chrome-Add-on (Manifest V3) zum lokalen Tracken besuchter Webseiten und zum Blockieren ausgewählter Seiten per Weiterleitung.

## Funktionen

- Activity-Tracking: URL, Startzeit und Dauer jedes Besuchs in `chrome.storage.local`
- Großer eigener Menüpunkt **Blocken** im Toolbar-Popup
- Blockliste mit Weiterleitung auf eine einstellbare URL (Standard: `blocked.html`)
- Blockseite: oben kurze AuDHD-Impulse, unten Statistik der bisherigen Versuche
- Blockliste im Popup einsehen und Einträge entfernen

## Installation

1. Chrome öffnen und `chrome://extensions` aufrufen
2. **Entwicklermodus** einschalten
3. **Entpackte Erweiterung laden** wählen
4. Diesen Ordner auswählen: `chrome-activity-blocker`

## Nutzung

- Symbol in der Toolbar anklicken
- Über den großen Menüpunkt **Blocken** die aktuelle Seite sperren
- Geblockte Hosts erscheinen in der Blockliste und können dort entfernt werden
- Optional eine eigene Redirect-URL speichern; leer lassen für die lokale Hinweisseite

Alle Daten bleiben lokal im Browserprofil.
