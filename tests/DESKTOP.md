# Desktop-Testvertrag

## Unveränderliche Referenz

Produktionsstand: **0.3.5**, Git-Commit `3458754034c6dc9a25cbceecf5cd99584b9c833b`.

Die Referenz ist absichtlich ein exakter Git-Commit und weder `main` noch `latest`. Der CI-Job extrahiert diese Version mit `git archive`. Dieselbe deterministische Immich-Fixture, derselbe Browser und dieselben Einstellungen werden für Referenz und Kandidat verwendet. Screenshots werden in jedem Lauf neu aus der unveränderten Referenz gerendert. Dadurch ändern ein Runner-/Browserupdate oder die verfügbaren Systemfonts nicht einseitig den Vergleich.

Keine Produktionsdatei in `public/` und kein Serververhalten wurde für die Einführung der Tests verändert. Version und Docker-Port bleiben unverändert.

## Abgedeckte Funktionen

| Bereich | Prüfungen |
| --- | --- |
| Start & Layout | Desktop-Sidebar links, volle Bildschirmhöhe, Settings standardmäßig ausgeblendet, alle Ziele in Spalten, Schnellanlage am Ende, keine unerwarteten Browserfehler |
| Timeline | Datumsfilter inklusiv und lokale Zeitzone, leere Ergebnisse, ungültige Datumsgrenzen, volle Bildinhalte mit Hoch-, Quer- und Panoramaformat, adaptive Auflösung, exakte Spaltenzahl, automatische Nachladung in beide Richtungen und stabiler Scrollanker (bestehender Smoke-Test) |
| Seitenverwaltung | Maus- und Tastatursortierung, Schnellanlage ohne erneute Timeline-Suche, Fokus nach Anlage, doppelte/ungültige Namen, Sammelanlage, Umbenennen mit gleicher ID und Position, Löschen nach Bestätigung bzw. Abbruch, keine Löschung von Fotos oder anderen Tags |
| Arbeitsstand | Datumsgrenzen, Zoom, ausgewählte Seite, Höhe, Reihenfolge und Scrollanker; erneutes Laden und Wechsel zwischen zwei Präfixen mit unabhängigen Zuständen |
| Zielseitenleiste | Sichtbarkeit, Zähler, echter Pointer-Resize, Tastatur-Resize, Auflösung, horizontaler Überlauf, Mausrad/Keyboard, Scrollregler wenn sichtbar, Scrollposition pro Seite |
| Drag & Drop | Timeline auf Seite, Seitenlabel auf Timeline, Timeline auf geöffnete Seite, Detail auf Seite/Tray, Seitenlabel auf Detail, Tray auf andere Seite (auch wenn Ziel schon zugeordnet), kein Löschen durch Drop in Timeline |
| Zuordnungen | Mehrfachverwendung bestätigen/abbrechen, neue Zuordnung vor Löschen des Quelltags, X auf Timeline/Detail/Tray, Zähler, Originalfotos/andere Tags bleiben erhalten |
| Detailansicht | Nichtmodal, Sidebar und Tray bleiben erreichbar, Bild bleibt nach Zuordnung/Entfernung offen, Pfeile, Mausrad, Immich-Link, Escape, Vorschaufolge auch nach Entfernen eines Tray-Fotos |
| Fehler | Fehlgeschlagene Zielzuordnung verhindert Quelllöschung; teilweise bestätigte Verschiebung bleibt sicher und wird gemeldet; erneutes Laden synchronisiert den Zustand |

Die bisherigen Node-Unit-/Backend-Tests und `tests/browser-smoke.mjs` bleiben zusätzlich aktiv. Die neuen Tests verwenden echte Chromium-Browserinteraktionen und einen lokal gestarteten HTTP-Testserver mit nachgebildeter Immich-API. Es werden keine echten Fotos oder produktiven Immich-Tags verändert.

## Visuelle Testmatrix

| Viewport (CSS-Pixel) | Pixeldichte |
| --- | --- |
| 1920 × 1080 | 1 |
| 1440 × 900 | 1 |
| 1280 × 720 | 1 |
| 1024 × 768 | 1 |
| 721 × 800 (direkt oberhalb des bisherigen Mobile-Breakpoints) | 1 |
| 1440 × 900 | 2 |

Jedes Profil wird in Hell- und Dunkelmodus für fünf Zustände geprüft: Timeline, geöffnete Einstellungen, vergrößerte Zielseitenleiste, Detailfoto und gezoomte Timeline. Insgesamt 60 Referenz-/Kandidatenpaare.

Die Fixture verwendet 42 Seiten und 36 synthetische, deterministische Rasterbilder mit verschiedenen Seitenverhältnissen. Die Testdaten, die Datumsgrenzen, die Zeitzone Europe/Vienna, der Browser und die Pixeldichte sind fixiert. Vergleich der Screenshots mit pixelmatch, threshold 0.1, ohne Anti-Aliasing-Pixel; maximal 0,05 % abweichende Pixel je Bild. Zusätzlich müssen Geometrie, Rasterspalten/-zeilen, Bildanpassung und Overflow-Eigenschaften zentraler Elemente exakt auf 0,1 CSS-Pixel übereinstimmen. Versionslabel, Fokus und flüchtige Toasts werden nur für den Screenshot neutralisiert. Das verhindert unnötige Differenzen ohne eine neue App-Version oder einen flüchtigen Fokus als Layoutregression zu behandeln.

Bei Abweichungen werden Referenz, Kandidat, Differenzbild, Geometrie und `comparison.json` gespeichert. GitHub Actions stellt die Dateien auch bei Testfehlern als Artefakt `desktop-regression` bereit. Der Publish-Job benötigt sowohl `test` als auch `desktop-regression`.

## Lokal ausführen

Voraussetzungen: Node 22+, Git, Chromium-Abhängigkeiten für Playwright.

```bash
npm install --no-save --package-lock=false playwright@1.65.2 pixelmatch@7.1.0 pngjs@7.0.0
npx playwright install --with-deps chromium
npm test
node tests/browser-smoke.mjs
npm run test:desktop

reference=$(mktemp -d)
git archive 3458754034c6dc9a25cbceecf5cd99584b9c833b | tar -x -C "$reference"
DESKTOP_REFERENCE_DIR="$reference" npm run test:desktop:visual
```

Artefakte liegen standardmäßig in `test-results/desktop`. Der Pfad kann mit `DESKTOP_ARTIFACT_DIR` geändert werden. Der Ordner wird nicht committed und nicht in Docker-Images übernommen.

## Regeln für spätere Mobile-Änderungen

1. Desktop-Referenz und Desktop-Assertions nicht ändern, um eine Mobile-Änderung passend zu machen.
2. Alle Tests (auch die bisherigen Backend-Tests) müssen erfolgreich sein. Desktop-Differenzen anhand der Artefakte untersuchen und die unbeabsichtigte Änderung beheben.
3. Neue Mobile-Tests separat hinzufügen. Die Desktop-Suite bleibt unabhängig davon aktiv.
4. Eine beabsichtigte Desktop-Änderung muss ausdrücklich freigegeben werden. Dann neuen Referenzcommit wählen und die Unterschiede nachvollziehbar dokumentieren. Keine automatische Snapshot-Aktualisierung.

## Grenzen

Die Suite schützt die dokumentierten Funktionen und gerenderten Zustände, nicht jede denkbare Kombination aus Daten, Hardware, Browser und Nutzeraktion. Der verbindliche visuelle Referenzbrowser ist Chromium unter Linux; Firefox, Safari/WebKit, native Betriebssystem-Scrollleisten und andere Geräte sind nicht Teil dieser Matrix. Die Immich-Schnittstelle wird mit einer kontrollierten Fixture getestet, nicht gegen eine produktive Immich-Instanz. Die Tests sind eine Regressionssicherung, keine Garantie für vollständige Fehlerfreiheit.
