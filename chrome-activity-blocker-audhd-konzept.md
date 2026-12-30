# AuDHD-Konzept: Seiten-Tracker & Blocker

> **Ziel:** Aus dem bestehenden Add-on `privatenesk/chrome-activity-blocker` einen Begleiter machen, der dir **im Moment des Impulses** hilft, **Erfolge über Zeit sichtbar** macht und dir zeigt, **wann, wie und wo** du Seiten im Auto-Pilot aufrufst.
>
> Stand der Analyse: 25.12.2026 · Branch `main` · Commit `3db3553` · Nur gelesen, im Repo wurde nichts geändert.

---

## Inhalt

1. [Ist-Analyse](#1-ist-analyse-von-chrome-activity-blocker)
2. [AuDHD-Produktprinzipien](#2-audhd-produktprinzipien)
3. [In-the-Moment-Hilfe](#3-in-the-moment-hilfe-block-screen)
4. [Visuelle Erfolgs-Statistiken](#4-visuelle-erfolgs-statistiken-über-zeit)
5. [Pattern- & Auto-Pilot-Awareness](#5-pattern--auto-pilot-awareness-wann-wie-wo)
6. [Datenmodell & Roadmap](#6-datenmodell--umsetzungs-roadmap)

---

## 1. Ist-Analyse von `chrome-activity-blocker`

### 1.1 Tech-Stack

| Punkt | Befund im Repo |
|---|---|
| Typ | Chrome-Erweiterung, **Manifest V3** (`manifest.json`, `"version": "1.1.0"`) |
| Sprache | Reines **JavaScript, HTML, CSS**, kein Framework, kein Build-Schritt |
| `package.json` | **Nicht vorhanden**, also keine Abhängigkeiten, keine Tests, kein Bundler |
| Berechtigungen | `storage`, `tabs`, `webNavigation`, `idle` |
| Host-Rechte | `http://*/*`, `https://*/*` |
| Speicherung | Nur `chrome.storage.local` (laut README: „Alle Daten bleiben lokal im Browserprofil.“) |
| Charts / Diagramm-Bibliothek | Keine vorhanden |
| Commits | 2 Stück, beide vom 25.12.2026: `03ba9ea` (Grundversion) und `3db3553` („Make blocking a large menu action and show attempt stats on the block page.“) |

### 1.2 Dateien im Repo

| Datei | Rolle |
|---|---|
| `manifest.json` | MV3-Konfiguration, Service Worker, Content Script, web-accessible Resources |
| `background.js` | Service Worker: Tracking, Blockieren per Weiterleitung, Zählen der Blockversuche, Nachrichten-Handler |
| `content.js` | Läuft auf `http/https`-Seiten ab `document_start`, meldet `PAGE_LOADED` an den Background |
| `popup.html` / `popup.js` / `popup.css` | Toolbar-Popup: aktuelle Seite, großer Menüpunkt „Blocken“, Weiterleitungs-URL, Blockliste, Aktivitätsliste |
| `blocked.html` / `blocked.js` / `blocked.css` | Blockseite: oben AuDHD-Impuls, unten Versuchs-Statistik |
| `support.js` | `window.AUDHD_SUPPORT`: 8 Impulse (je ein Zitat + eine kleine Körper-/Handlungsübung), Ton laut Kommentar „konkret, körpernah, ohne Scham“ |
| `icons/icon16.png`, `icon48.png`, `icon128.png` | Icons |
| `README.md` | Beschreibung, Installation, Nutzung |
| `.gitignore` | `.DS_Store`, `*.log` |

### 1.3 Architektur (wie die Teile zusammenspielen)

```
Tab-Ereignisse ──► background.js (Service Worker)
  tabs.onActivated / onUpdated / onRemoved          │
  windows.onFocusChanged                           ├─► chrome.storage.local
  idle.onStateChanged                              │     visits, blocklist, settings,
  webNavigation.onBeforeNavigate / onCommitted /   │     activeSessions, blockAttempts
    onHistoryStateUpdated                          │
  content.js ── PAGE_LOADED ───────────────────────┘
                                                   │
Popup (popup.js) ── GET_POPUP_STATE / BLOCK_HOST / UNBLOCK_HOST /
                    SET_REDIRECT_URL / CLEAR_VISITS ─┘

Geblockter Aufruf ──► chrome.tabs.update(tabId, { url: blocked.html?from=<Original-URL> })
                     oder auf die eigene Redirect-URL aus settings.redirectUrl
```

**Tracking-Logik (`background.js`):**
- Es wird nur der **aktive Tab im fokussierten Fenster** verfolgt (`syncFocusedTab`, `getFocusedActiveTab`).
- Nach **60 s Inaktivität** (`IDLE_SECONDS = 60`) werden alle laufenden Sitzungen beendet.
- Besuche unter **500 ms** (`MIN_VISIT_MS`) werden verworfen.
- Es werden höchstens **500 Besuche** gespeichert (`MAX_VISITS = 500`), ältere fallen raus.
- Schreibzugriffe laufen über eine Warteschlange (`enqueue`), damit sie sich nicht gegenseitig überschreiben.

**Block-Logik (`background.js`):**
- Die Blockliste arbeitet **pro Hostname** (ohne `www.`, kleingeschrieben). Pfade oder Unterseiten lassen sich nicht einzeln blocken.
- Weiterleitung per `chrome.tabs.update` auf `blocked.html?from=<Original-URL>`. Wenn `settings.redirectUrl` gesetzt und gültig ist und selbst nicht geblockt ist, geht es stattdessen dorthin.
- Jeder abgefangene Aufruf wird als Blockversuch gespeichert. Doppelte Meldungen desselben Tabs und Hosts innerhalb von **4 s** (`ATTEMPT_DEDUPE_MS`) werden ignoriert.
- Es werden höchstens **1000 Blockversuche** gespeichert (`MAX_ATTEMPTS = 1000`).

### 1.4 Aktuelles Daten-/Storage-Modell (`chrome.storage.local`)

| Key | Form | Felder | Limit |
|---|---|---|---|
| `visits` | Array, neueste zuerst | `id`, `tabId`, `url`, `title`, `hostname`, `startedAt`, `endedAt`, `durationMs` | max. 500 |
| `activeSessions` | Objekt, Key = Tab-ID | `tabId`, `url`, `title`, `hostname`, `startedAt` | laufende Sitzungen |
| `blocklist` | Array | `host`, `addedAt`, `sampleUrl` | keins |
| `blockAttempts` | Array, neueste zuerst | `host`, `url`, `at` | max. 1000 |
| `settings` | Objekt | `redirectUrl` (Standard `""`) | – |

### 1.5 Aktuelle Features

| Bereich | Was es heute kann |
|---|---|
| Popup | Aktuelle Seite anzeigen, großer Menüpunkt „Diese Seite blocken“ mit „Nicht blocken“, „Blockierung aufheben“ |
| Popup | Eigene Weiterleitungs-URL speichern |
| Popup | Blockliste mit „Entfernen“ pro Eintrag |
| Popup | Aktivitätsliste: die letzten 40 Besuche mit Zeitpunkt und Dauer, laufender Besuch als „Läuft · …“, Button „Leeren“ |
| Blockseite oben | „Kurz raus aus dem Muster“: ein AuDHD-Impuls (Zitat + Übung), Button „Anderer Impuls“. Der Startimpuls richtet sich nach der Anzahl der Versuche für diese Seite |
| Blockseite unten | „Versuche“: Versuche gesamt, heute, letzte 7 Tage, letzter Versuch, Liste der letzten 8 Zeitpunkte, jeweils **nur für den geblockten Host** |

### 1.6 Was schon gut als Basis taugt

- ✅ **Local-First / Privacy-First** ist schon umgesetzt, das sollte so bleiben.
- ✅ **AuDHD-Ton ist schon da:** `support.js` ist warm, körpernah und ohne Scham. Das ist die richtige Grundlage für die Blockseite.
- ✅ **Blockversuche werden schon gezählt**, inklusive Zeitstempel. Das ist der Startpunkt für Statistiken.
- ✅ **Besuchsdaten mit Dauer und Hostname** existieren schon. Daraus lassen sich später Zeit-auf-Seite und Absprung-Kontext ableiten.
- ✅ **`idle`- und `webNavigation`-Rechte sind schon da.** Damit lassen sich Idle-Zustände und Navigationsarten (z. B. getippte URL, Link, neuer Tab) ohne neue Berechtigungen nutzen.
- ✅ **Schreib-Warteschlange** (`enqueue`) ist vorhanden und kann für neue Daten mitgenutzt werden.
- ✅ Einfacher Aufbau ohne Build-Schritt: Neue Seiten wie ein Dashboard lassen sich als weitere HTML-Datei ergänzen.

### 1.7 Lücken für den AuDHD-Fokus

| Lücke | Was heute im Code passiert | Warum das für AuDHD zählt |
|---|---|---|
| **Blockseite ist eine Sackgasse** | `blocked.html` hat außer „Anderer Impuls“ **keinen Button**: kein „Zurück“, kein „Zurück zur Aufgabe“, kein bewusster Pass. | Ohne Ausweg bleibt nur Zurück-Taste, Tab schließen oder Blocker ausschalten. Das fördert Frust und Bypass. |
| **Keine Entscheidung wird erfasst** | `blockAttempts` speichert nur `host`, `url`, `at`. Ob du danach umgedreht bist oder doch reingegangen bist, wird nicht gespeichert. | „Umgelenkt“ vs. „Durchgegangen“ lässt sich heute nicht unterscheiden, also auch kein Erfolg zeigen. |
| **Statistik zeigt nur Versuche** | Die Blockseite zeigt „Versuche gesamt / Heute / Letzte 7 Tage“. | Hohe Versuchszahlen lesen sich leicht als „schon wieder versagt“ und können Scham auslösen. |
| **Keine Diagramme, kein Verlauf** | Es gibt keine Charts und keine Tages-/Wochen-Aggregation. | Fortschritt über Zeit ist nicht sichtbar. |
| **Daten gehen verloren** | `visits` max. 500, `blockAttempts` max. 1000. „Leeren“ löscht alle Besuche. | Langzeit-Trends über Monate sind damit nicht möglich. |
| **Kein Kontext zum Aufruf** | Weder vorheriger Tab/Domain noch Navigationsart noch Idle-Status werden beim Blockversuch gespeichert. `webNavigation`-Details wie `transitionType` werden nicht ausgewertet. | „Woher kam der Impuls?“ und „War es Auto-Pilot?“ lassen sich nicht beantworten. |
| **Eigene Redirect-URL umgeht die Hilfe** | Wenn `settings.redirectUrl` gesetzt ist, landest du dort statt auf `blocked.html`. | Die AuDHD-Impulse und jede In-the-Moment-Hilfe fallen dann weg. |
| **Blocker lässt sich ohne Reibung aufheben** | „Entfernen“ in der Blockliste und „Blockierung aufheben“ wirken sofort, ohne Rückfrage. | Im Impuls ist das der schnellste Bypass. |
| **Keine Pattern-Auswertung** | Keine Heatmap, keine Erkennung von Wiederaufrufen, kein Wochenrückblick. | Awareness für „wann, wie, wo“ fehlt komplett. |
| **Popup ist eher Verwaltung** | Das Popup zeigt Listen und Einstellungen, aber keinen Tagesstand und keinen Erfolg. | Ein kurzer, positiver Blick beim Öffnen fehlt. |

---

## 2. AuDHD-Produktprinzipien

| Prinzip | Bedeutung | Konkret im Add-on |
|---|---|---|
| **Kein Scham-/Straf-Design** | Kein Rot-Alarm, kein „Versagt“, keine Schuld-Zähler. | „Versuche“ umbenennen in neutrale/positive Begriffe wie „Impulse heute“. Durchgegangene Impulse neutral zeigen („bewusst gewählt“ / „durchgegangen“), nicht als Fehler. |
| **Friction statt Frust-Wand** | Kurz bremsen, aber immer einen fairen Ausweg lassen. | 5–8 s Pause, dann klare Wahlmöglichkeiten. Kein komplettes Einsperren. |
| **Positives Framing** | Gewinne zählen, nicht Verluste. | „Impuls geparkt +1“, „Heute 4× umgelenkt“, gewonnene Fokus-Zeit statt „vergeudete Zeit“. |
| **Geringe kognitive Last** | Wenig Text, wenige Optionen, große Buttons. | Blockseite: max. 1 Frage, max. 3–4 Aktionen gleichzeitig. |
| **Autonomie bleibt** | Du entscheidest, das Add-on hilft beim Entscheiden. | Bewusster Timer-Pass statt Verbot. Kein Zwang, den Impuls-Check auszufüllen. |
| **Demand-Avoidance ernst nehmen** | Druck erzeugt Gegendruck. | Keine Pflichtfelder, keine „Du musst“-Sprache, sanfte Formulierungen. |
| **Konsistenz statt Perfektion** | Ein schlechter Tag löscht nichts. | „5 von 7 Tagen“ statt Streak mit 0-Reset. |
| **Belohnung nach dem Erfolg** | Dopamin kommt nach dem Umlenken, nicht davor. | Kleine, kurze Bestätigung beim Umdrehen. Passt zu deinem Siegesritual: sichtbar abhaken + kurzer Kick. |
| **Privat** | Verhaltensdaten sind sensibel. | Alles bleibt in `chrome.storage.local`, kein Server, Export nur auf Wunsch. |

---

## 3. In-the-Moment-Hilfe (Block-Screen)

### 3.1 Ablauf in 5 Schritten

```
Geblockte Seite aufgerufen
        │
        ▼
[1] Orientierungs-Pause (5–8 s)  ── Atemkreis, kein Zwang, „Überspringen“ möglich
        │
        ▼
[2] Impuls-Check (1 Klick, optional)  ── „Was ist gerade los?“
        │
        ▼
[3] Kontext-Hilfe  ── „Du warst gerade auf [vorheriger Tab]“ + 1 kleiner Schritt
        │
        ├──► [4a] Zurück zur Aufgabe / Tab schließen   → „Impuls geparkt +1“
        ├──► [4b] 2-Minuten-Reset (Timer)
        └──► [4c] Timer-Pass: 5 Min bewusst, mit klarem Ende
```

### 3.2 UI-Konzept der neuen Blockseite

```
┌──────────────────────────────────────────────────────────┐
│  Kurz innehalten                                         │
│                                                          │
│                 ◯  (Atemkreis, 6 s)                      │
│            „Einatmen … Ausatmen …“                       │
│                                        [Überspringen]    │
├──────────────────────────────────────────────────────────┤
│  Was ist gerade los?                                     │
│  [Auto-Pilot] [Überforderung] [Langeweile]                │
│  [Kurze Pause] [Bewusst gewollt]                         │
├──────────────────────────────────────────────────────────┤
│  Du warst gerade auf: github.com                         │
│  Ein kleiner Schritt zurück?                             │
│                                                          │
│  [↩ Zurück zur Aufgabe]  [⏱ 2-Min-Reset]                 │
│  [5 Min bewusst ansehen]                                 │
├──────────────────────────────────────────────────────────┤
│  Heute schon 3× umgelenkt · Diese Woche 5 von 7 Tagen    │
└──────────────────────────────────────────────────────────┘
```

### 3.3 Bausteine im Detail

| Baustein | Umsetzung | Warum |
|---|---|---|
| **Orientierungs-Pause** | Atemkreis für 6 s (Bereich 5–8 s, einstellbar). Buttons erscheinen danach sanft. „Überspringen“ ist immer sichtbar. | Unterbricht den Auto-Pilot, ohne Druck zu machen. Passt zum bestehenden Impuls „Atme vier Zähler ein und sechs Zähler aus“. |
| **Impuls-Check** | 5 Chips, 1 Klick, freiwillig: **Auto-Pilot**, **Überforderung**, **Langeweile**, **Kurze Pause**, **Bewusst gewollt**. | Macht das Unbewusste kurz bewusst. Liefert gleichzeitig Daten für die Pattern-Auswertung. |
| **Kontext-Hilfe** | Zeigt die vorherige aktive Domain/den vorherigen Tab: „Du warst gerade auf github.com. Ein kleiner Schritt zurück?“ Dazu ein passender Mini-Vorschlag aus `support.js`. | Gibt eine konkrete Rückkehr-Adresse statt eines abstrakten „nicht machen“. |
| **Zurück zur Aufgabe** | Öffnet wieder die vorherige URL im selben Tab (oder schließt den Tab, wenn es keine gibt). | Der kleinste mögliche Schritt zurück. |
| **2-Minuten-Reset** | Timer 2 Min mit Vorschlag (Wasser, Fenster, aufstehen). Danach darfst du neu wählen. | Übernimmt die Idee aus dem bestehenden Impuls 3 in `support.js`. |
| **Timer-Pass** | 5 Min (einstellbar, z. B. 3/5/10) bewusst auf der Seite. Sichtbarer Countdown im Tab. Nach Ablauf geht es zurück auf die Blockseite mit der Frage „Weiter zurück oder nochmal kurz?“. | Ein klarer, fairer Ausweg statt Frust-Deaktivierung. Wird neutral als „bewusst gewählt“ gezählt. |
| **Mini-Bestätigung** | Beim Umdrehen: kurze Animation + „Impuls geparkt +1 · Heute schon 3×“. Max. 1–2 s, optional mit leisem Ton. | Kleines Dopamin-Feedback für das gewünschte Verhalten, wie dein Siegesritual. |
| **Positive Tageszeile** | Unten statt „Versuche“: „Heute schon 3× umgelenkt · Diese Woche 5 von 7 Tagen“. | Erfolg statt Schuld sichtbar machen. |

### 3.4 Reaktion je nach Impuls-Check

| Auswahl | Vorgeschlagene Hilfe |
|---|---|
| Auto-Pilot | „Passiert. Kurz Füße spüren, dann zurück zu [vorherige Seite].“ |
| Überforderung | „Die Aufgabe fühlt sich gerade groß an. Nur der nächste kleine Schritt, 2 Minuten.“ |
| Langeweile | „Dein Kopf sucht Reiz. 2-Min-Reset mit Bewegung oder Musik?“ |
| Kurze Pause | „Pause ist okay. Timer-Pass 5 Min mit klarem Ende?“ |
| Bewusst gewollt | „Alles klar, dann bewusst: Timer-Pass starten.“ |

### 3.5 Reibung beim Aufheben der Blockierung

- „Entfernen“ / „Blockierung aufheben“ im Popup nicht mehr sofort ausführen, sondern mit kurzer Bestätigung: „Gerade im Impuls? Lieber 5-Min-Pass statt Blocker aus.“
- Optional: Aufheben erst nach 30 s Wartezeit oder erst außerhalb deiner Gefahrenfenster.
- Eigene Redirect-URL: Empfehlung, standardmäßig auf `blocked.html` zu bleiben, damit die Hilfe nicht verloren geht.

---

## 4. Visuelle Erfolgs-Statistiken über Zeit

### 4.1 Neues Dashboard

Eigene Seite `dashboard.html`, erreichbar über einen Button im Popup. Ruhiges Design im bestehenden Farbstil (warmes Beige, Grün `#0f6e62`).

### 4.2 Metriken und Diagramme

| Metrik | Darstellung | Aussage |
|---|---|---|
| **Umgelenkt vs. durchgegangen** | Gestapelte Balken pro Tag (7 / 30 Tage) | „Wie oft hast du den Impuls umgelenkt?“ |
| **Umlenk-Quote** | Große Zahl + kleiner Trendpfeil, z. B. „68 % umgelenkt ↑“ | Anteil der Blockmomente, in denen du zurückgegangen bist |
| **Gewonnene Fokus-Zeit** | Trendkurve über Tage/Wochen/Monate | Geschätzte Zeit, die nicht in die Ablenkung geflossen ist |
| **Konsistenz „x von 7 Tagen“** | 7 Punkte/Kästchen pro Woche, gefüllte = Tag mit mindestens 1 Umlenkung oder unter Ziel | Kein 0-Reset, ein Ausrutscher löscht nichts |
| **Wochen-Ziel** | Fortschrittsring, z. B. „4 von 5 Zieltagen“ | Erreichbares Ziel statt Perfektion |
| **Vergleich mit Baseline** | Textkarte + Vorher/Nachher-Balken: „−34 % Auto-Pilot-Aufrufe gegenüber deinem ersten Monat“ | Eigener Fortschritt, kein Vergleich mit anderen |
| **Impulse nach Grund** | Donut oder Balken: Auto-Pilot / Überforderung / Langeweile / Pause / bewusst | Was steckt hinter den Impulsen? |
| **Meilensteine** | Karten: „Erste 10 geparkte Impulse“, „7 Tage mit Umlenkung“, „1. Monat geschafft“ | Kleine sichtbare Erfolge |
| **Zeit auf geblockten Seiten trotz Pass** | Linie pro Woche | Ob die bewussten Pausen im Rahmen bleiben |

### 4.3 Berechnung „Gewonnene Fokus-Zeit“ (Vorschlag)

- Pro **umgelenktem** Impuls wird eine geschätzte Ablenkungsdauer gutgeschrieben.
- Schätzung = Median-Besuchsdauer auf diesem Host aus deinen `visits`, bevor er geblockt wurde. Wenn es keine Daten gibt: Standardwert 10 Min.
- Anzeige z. B. „Diese Woche ca. 1 Std 20 Min Fokus gewonnen“. Klar als Schätzung kennzeichnen.

### 4.4 Konsistenz ohne Bestrafung

| Klassisch | AuDHD-freundlich |
|---|---|
| „Streak: 12 Tage“ → ein Fehler = 0 | „Diese Woche: 5 von 7 Tagen“ |
| Roter Hinweis bei Rückfall | Neutraler Hinweis: „Gestern war voll. Heute ist ein neuer Tag.“ |
| Tagesziel muss jeden Tag erfüllt sein | Wochenziel, z. B. 5 von 7 |

### 4.5 Popup-Kurzüberblick

- Oben im Popup eine kleine Zeile: „Heute: 3× umgelenkt · Woche: 5 von 7“.
- Button „Dashboard öffnen“.

---

## 5. Pattern- & Auto-Pilot-Awareness (Wann, Wie, Wo)

### 5.1 Wann: Zeitmuster

| Auswertung | Darstellung | Beispiel-Aussage |
|---|---|---|
| Uhrzeit × Wochentag | Heatmap (7 Zeilen × 24 Spalten), Farbe = Anzahl Impulse | „Dienstag bis Donnerstag zwischen 14 und 16 Uhr häufen sich die Aufrufe.“ |
| Gefahrenfenster | Liste der 2–3 stärksten Zeitfenster | „Dein Nachmittagstief: ca. 14:30–16:00“ |
| Tagesverlauf | Linie über 24 Stunden | „Ab 22 Uhr steigen die Aufrufe.“ |

Nutzen: In Gefahrenfenstern kann die Blockseite die Pause etwas länger machen oder vorab einen sanften Hinweis zeigen.

### 5.2 Wie: Auto-Pilot-Heuristiken

| Muster | Heuristik (Vorschlag) | Benötigte Daten |
|---|---|---|
| **Neuer Tab → Zielseite in < 3 s** | Neuer Tab bzw. leere Seite, dann innerhalb von 3 s Aufruf der geblockten Domain | Tab-Erstellung, Zeitstempel, `transitionType` |
| **Getippte URL / Autovervollständigung** | `transitionType` ist `typed` oder `generated` | `webNavigation`-Details |
| **Boomerang** | Dieselbe geblockte Domain wird innerhalb von 2 Min nach Blockseite/Schließen erneut aufgerufen | `blockAttempts` mit Zeitstempel + Tab |
| **Tab-Hopping-Kaskade** | 3 oder mehr Tab-Wechsel innerhalb von 30 s vor dem Aufruf | `tabs.onActivated`-Zeitstempel |
| **Kurzbesuche-Kette** | Mehrere Besuche unter 10 s direkt vor dem Aufruf | `visits.durationMs` |
| **Nach Idle** | Aufruf direkt nach Rückkehr aus `idle`/`locked` | `chrome.idle` |

Ergebnis pro Impuls: `autopilotScore` (0–1) und `autopilotSignals` (Liste der erkannten Signale). Das ist eine Vermutung, keine Diagnose, und wird auch so formuliert: „Sah nach Auto-Pilot aus“.

### 5.3 Wo / Kontext: Absprung-Analyse

| Vorheriger Kontext → geblockte Seite | Mögliche Deutung (als Frage formuliert) |
|---|---|
| Docs / GitHub / Arbeits-Tool → Twitch | Überforderungs-Flucht? |
| Idle / neuer Tab → YouTube | Langeweile oder Start-Hürde? |
| Mail / Nachrichten → Social Media | Vermeidung einer Antwort? |
| Spät abends, beliebige Seite → Streaming | Runterfahren / Belohnung? |

Darstellung:
- Tabelle „Häufigste Absprünge“: Vorherige Domain → Geblockte Domain → Anzahl → häufigster Impuls-Check.
- Kleines Flussdiagramm (Sankey) optional in V3.

Wichtig: Deutungen immer als **Frage oder Möglichkeit**, nie als Urteil.

### 5.4 Wöchentlicher Pattern-Spiegel

Einmal pro Woche (z. B. Sonntagabend) eine kurze Karte im Dashboard:

```
Dein Wochen-Spiegel · KW 2

• Die meisten Impulse kamen zwischen 14 und 16 Uhr (9 von 21).
• 6 Aufrufe kamen direkt aus GitHub, oft innerhalb weniger Sekunden.
• Du hast 14 von 21 Impulsen umgelenkt, letzte Woche waren es 10.

Kleines Experiment für nächste Woche:
Wenn du nachmittags aus GitHub abspringst, probier erst 2 Minuten aufstehen.
```

Regeln:
- Neutral, datenbasiert, ohne Bewertung.
- **2–3 beobachtete Muster + 1 kleiner Experiment-Vorschlag.**
- Kein KI-Dienst nötig: feste Satzbausteine, die mit den Zahlen gefüllt werden. Alles bleibt lokal.

---

## 6. Datenmodell & Umsetzungs-Roadmap

### 6.1 Erweiterung des Storage-Schemas (`chrome.storage.local`)

Bestehende Keys bleiben erhalten. Neue Keys kommen dazu, damit alte Daten nicht kaputtgehen.

| Key | Status | Form | Inhalt |
|---|---|---|---|
| `visits` | besteht | Array | unverändert |
| `activeSessions` | besteht | Objekt | unverändert |
| `blocklist` | besteht | Array | unverändert |
| `blockAttempts` | besteht, erweitert | Array | zusätzlich: `id`, `tabId`, `prevHost`, `prevUrl`, `transitionType`, `fromNewTab`, `msSinceTabCreated`, `idleState`, `autopilotScore`, `autopilotSignals[]`, `outcome`, `reason`, `resolvedAt` |
| `settings` | besteht, erweitert | Objekt | zusätzlich: `pauseSeconds` (6), `passMinutes` (5), `weeklyGoalDays` (5), `redirectUrl` |
| `dailyStats` | **neu** | Objekt, Key = `YYYY-MM-DD` | `attempts`, `redirected`, `passed`, `closed`, `unknown`, `byHost{}`, `byReason{}`, `autopilot`, `focusMinutesEstimate`, `byHour[24]` |
| `passes` | **neu** | Array | `host`, `tabId`, `startedAt`, `expiresAt` für aktive Timer-Pässe |
| `baseline` | **neu** | Objekt | `from`, `to`, `attemptsPerDay`, `autopilotShare`, `redirectRate` aus den ersten 2–4 Wochen |
| `milestones` | **neu** | Array | `id`, `reachedAt` |
| `weeklyReflections` | **neu** | Array | `week`, `patterns[]`, `experiment`, `createdAt` |
| `schemaVersion` | **neu** | Zahl | für spätere Migrationen |

**Warum `dailyStats`?** `visits` (max. 500) und `blockAttempts` (max. 1000) werden gekürzt. Tages-Summen sind klein und bleiben dauerhaft erhalten, damit Trends über Monate möglich sind.

**Outcome-Werte für `blockAttempts.outcome`:**

| Wert | Bedeutung |
|---|---|
| `redirected` | „Zurück zur Aufgabe“ oder Tab geschlossen, ohne die Seite zu öffnen |
| `reset` | 2-Minuten-Reset gewählt und danach nicht durchgegangen |
| `passed` | Timer-Pass bewusst genutzt |
| `bypassed` | Seite trotzdem geöffnet (z. B. Blocker aufgehoben) |
| `unknown` | Keine Entscheidung erkennbar (z. B. Browser geschlossen) |

**Beispiel `blockAttempts`-Eintrag (neu):**

```json
{
  "id": "1766660000000-42",
  "host": "twitch.tv",
  "url": "https://www.twitch.tv/",
  "at": 1766660000000,
  "tabId": 42,
  "prevHost": "github.com",
  "prevUrl": "https://github.com/privatenesk/chrome-activity-blocker",
  "transitionType": "typed",
  "fromNewTab": true,
  "msSinceTabCreated": 1800,
  "idleState": "active",
  "autopilotScore": 0.8,
  "autopilotSignals": ["new_tab_fast", "typed"],
  "reason": "overwhelm",
  "outcome": "redirected",
  "resolvedAt": 1766660012000
}
```

**Beispiel `dailyStats`:**

```json
{
  "2026-12-25": {
    "attempts": 6,
    "redirected": 4,
    "passed": 1,
    "closed": 0,
    "unknown": 1,
    "byHost": { "twitch.tv": 4, "youtube.com": 2 },
    "byReason": { "autopilot": 2, "overwhelm": 2, "boredom": 1 },
    "autopilot": 3,
    "focusMinutesEstimate": 38,
    "byHour": [0,0,0,0,0,0,0,0,1,0,0,1,0,0,2,1,0,0,0,0,0,1,0,0]
  }
}
```

**Local-First / Privacy:**
- Keine neuen Host-Rechte nötig. `idle`, `tabs` und `webNavigation` sind schon vorhanden.
- Optional `unlimitedStorage`, falls die Datenmenge wächst.
- Timer-Pässe und Tab-Kontext, die einen Service-Worker-Neustart überleben müssen, in `chrome.storage.session` oder `chrome.storage.local` halten (die In-Memory-`Map` `recentAttempts` geht bei Neustart verloren).
- Export/Löschen der Daten als Button im Dashboard.

### 6.2 Mapping: bestehende Dateien und neue Module

| Datei | Status | Änderung |
|---|---|---|
| `background.js` | anpassen | Beim Blockversuch Kontext erfassen: vorherige aktive Domain pro Tab merken, `transitionType` aus `webNavigation`-Details, neuer Tab + Zeit seit Erstellung, Idle-Status. Neue Nachrichten: `GET_BLOCK_CONTEXT`, `RECORD_DECISION`, `START_PASS`, `GET_DASHBOARD_DATA`. Outcome setzen. `dailyStats` fortschreiben. Timer-Pass per `chrome.alarms` beenden (dafür Berechtigung `alarms` ergänzen). |
| `blocked.html` | anpassen | Umbau in Schritte: Pause, Impuls-Check, Kontext-Hilfe, Aktionsbuttons, Bestätigung. |
| `blocked.js` | anpassen | Ablaufsteuerung, Countdown, Entscheidungen an Background senden, positive Tageszeile statt reiner Versuchszahlen. |
| `blocked.css` | anpassen | Styles für Atemkreis, Chips, Buttons, Bestätigung. |
| `support.js` | anpassen | Impulse nach Grund gruppieren (Auto-Pilot, Überforderung, Langeweile, Pause), damit die Hilfe zur Auswahl passt. Bestehende 8 Impulse bleiben. |
| `popup.html` / `popup.js` / `popup.css` | anpassen | Kurzüberblick „Heute / Woche“, Button „Dashboard“, Bestätigung vor dem Aufheben einer Blockierung, Einstellungen für Pause und Pass-Dauer. |
| `manifest.json` | anpassen | `dashboard.html` zu `web_accessible_resources` nur falls nötig; `alarms` ergänzen; optional `unlimitedStorage`. |
| `content.js` | optional | Countdown-Hinweis während eines Timer-Passes auf der Seite einblenden. |
| `dashboard.html` / `dashboard.js` / `dashboard.css` | **neu** | Erfolgs-Statistiken, Heatmap, Absprung-Tabelle, Wochen-Spiegel, Export. |
| `stats.js` | **neu** | Gemeinsame Berechnungen: Tages-Summen, Umlenk-Quote, Konsistenz, Baseline-Vergleich, Fokus-Zeit-Schätzung. |
| `patterns.js` | **neu** | Auto-Pilot-Heuristiken, Gefahrenfenster, Absprung-Analyse, Satzbausteine für den Wochen-Spiegel. |
| `charts.js` | **neu** | Kleine eigene SVG-Diagramme (Balken, Linie, Heatmap, Ring), ohne externe Bibliothek, damit es ohne Build-Schritt bleibt. |
| `README.md` | anpassen | Neue Features und Datenbeschreibung ergänzen. |

### 6.3 Roadmap

| Phase | Inhalt | Nutzen für dich |
|---|---|---|
| **MVP** | Blockseite mit Pause, Impuls-Check, „Zurück zur Aufgabe“, 2-Min-Reset, Timer-Pass. Entscheidungen und Kontext speichern. Positive Tageszeile auf der Blockseite. Bestätigung vor dem Aufheben. `dailyStats` einführen. | **Hilfe genau im Moment.** Kein Sackgassen-Gefühl mehr, fairer Ausweg statt Blocker ausschalten. Erste Erfolge werden sichtbar. |
| **V2** | Dashboard mit „Umgelenkt vs. durchgegangen“, Umlenk-Quote, gewonnener Fokus-Zeit, „x von 7 Tagen“, Wochenziel. Heatmap Uhrzeit × Wochentag. Popup-Kurzüberblick. | **Erfolge über Zeit sehen.** Motivation durch sichtbaren Fortschritt ohne Scham. |
| **V3** | Auto-Pilot-Heuristiken, Absprung-Analyse, Baseline-Vergleich, Meilensteine, wöchentlicher Pattern-Spiegel mit Experiment. Optional angepasste Pause in Gefahrenfenstern. Export. | **Awareness: wann, wie, wo.** Muster erkennen und kleine, passende Experimente ausprobieren. |

### 6.4 MVP-Checkliste

- [ ] Vorherige aktive Domain pro Tab im Background merken
- [ ] Blockversuch um Kontextfelder erweitern (`prevHost`, `transitionType`, `fromNewTab`, `idleState`)
- [ ] `blocked.html` in Schritte umbauen (Pause → Check → Hilfe → Aktion)
- [ ] Buttons „Zurück zur Aufgabe“, „2-Min-Reset“, „5 Min bewusst ansehen“
- [ ] Timer-Pass mit Ablauf und Rückfrage
- [ ] Entscheidung als `outcome` speichern und `dailyStats` aktualisieren
- [ ] Bestätigung „Impuls geparkt +1“
- [ ] Unblock im Popup mit Rückfrage
- [ ] Bestehende Daten beim Update erhalten (`schemaVersion`)

---

## Kurzfazit

Das Add-on hat eine gute, lokale und schon AuDHD-freundlich formulierte Basis: Tracking, Blockliste, Blockseite mit Impulsen und Versuchszählung. Für den AuDHD-Fokus fehlen vor allem **Handlungsmöglichkeiten auf der Blockseite**, **das Speichern der Entscheidung**, **dauerhafte Tages-Statistiken** und **Kontext zum Aufruf**. Genau dort setzen MVP, V2 und V3 an.
