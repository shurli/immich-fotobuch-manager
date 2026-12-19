# Immich Fotobuch Manager

Eine schlanke, selbst gehostete Webanwendung zur Vorbereitung von Fotobüchern mit Fotos aus Immich. Aufbau und Docker-Betrieb orientieren sich am Immich Album Manager. Die Anwendung verwaltet Fotobuch-Seiten, keine Immich-Alben, und verschiebt oder dupliziert keine Originaldateien.

## Funktionen

- Chronologische Foto-Timeline (älteste zuerst), gruppiert nach Aufnahmetag; Vorschaubilder und automatische Nachladung beim Scrollen.
- Einstellbare, inklusive Datumsgrenzen. Nur Fotos aus der normalen Immich-Timeline werden angezeigt.
- Automatische serverseitige Speicherung der Fotobücher, Datumsgrenzen, Seitenreihenfolge und sichtbaren Foto-ID (Asset-ID, Suchseite, Scroll-Offset). Lokale Anzeigepräferenzen bleiben im Browser. Bei erneutem Öffnen, auch auf einem anderen Gerät, wird der zuletzt gespeicherte Arbeitsstand wiederhergestellt. Bei wesentlich geändertem Bestand dient die Suchseite als Näherung.
- Vorab angelegte Seitentags: vorhandene passende Tags werden geladen; neue Seiten lassen sich einzeln oder als nummerierte Liste anlegen.
- Direkte Zuordnung von Fotos zur ausgewählten Zielseite. Die n:m-Beziehung wird vollständig über Immich-Tags abgebildet. Bestehende Seitentags erscheinen am Foto; bei einer weiteren Verwendung im selben Buch erscheint ein Hinweis und eine Bestätigung. Beim Entfernen bleibt das Original mitsamt allen anderen Tags erhalten.
- Bildvorschau, Link zum Original in Immich und Fotoanzahl pro Seite innerhalb des gefilterten Zeitraums.

## Neu in 0.5.0

- **Seiten-Review:** auf dem Desktop über „Seiten-Review“ in der Timeline-Leiste, auf dem Mobilgerät über „Review“. Die Ansicht zeigt die Fotobuchseiten in der serverseitig gespeicherten Reihenfolge und die zugeordneten Fotos unabhängig vom eingestellten Datumsbereich. Per Pfeiltaste (Schaltfläche) oder Seitenauswahl wechseln; Fotos durch Antippen in unbeschnittener Detailansicht öffnen und darin vor-/zurückblättern. Aufnahmedatum und Uhrzeit stammen aus Immich (lokale Aufnahmezeit, ersatzweise UTC). Fehlende Aufnahmezeiten werden als unbekannt angezeigt.
- **Zuordnungen im Review:** Foto zusätzlich auf einer anderen Seite verwenden, verschieben oder von der aktuellen Seite entfernen. Nur Seitentags werden geändert, keine Originale gelöscht. Beim Verschieben wird zuerst die Zielzuordnung bestätigt. Beim Schließen werden die Timeline-Zuordnungen aktualisiert, ohne den Datumsbereich oder die zuvor sichtbare Timeline-Position zurückzusetzen.
- **JSON-Export:** im Review oder in den Grundeinstellungen „Seitenreihenfolge als JSON exportieren“. Die Datei `fotobuch-seiten.json` enthält Schema-Version, Buchpräfix und alle Seiten in ihrer serverseitigen Reihenfolge mit 1-basierter Position, Name, vollständigem Tag-Wert und stabiler Immich-Tag-ID (`tagId`). Keine Fotos, Zugangsdaten oder Arbeitsfortschritte werden exportiert. Es handelt sich um einen Export, nicht um eine Importfunktion.
- Die alte Desktop-Referenz bleibt unverändert; im Bildvergleich der alten Ansichten werden ausschließlich die zwei neuen Desktop-Schaltflächen ausgeblendet. Die Review-/Export-Funktionen werden separat auf Desktop und Mobilgeräten getestet.

## Neu in 0.4.0

- **Gemeinsame Fotobücher:** bekannte Präfixe, Seitenreihenfolge und Arbeitsfortschritt werden zentral gespeichert. Die Fotos und Seitentags bleiben in Immich. Beim Öffnen oder Wechseln eines Buchs wird der Serverstand geladen. Datumsgrenzen und die letzte sichtbare Foto-ID einschließlich Scrollversatz werden geteilt. Zoom und Zielseitenleistenhöhe bleiben gerätespezifische Anzeigeeinstellungen.
- **Migration:** beim ersten Öffnen werden noch nicht am Server vorhandene Bücher und deren lokale Reihenfolge/Arbeitsstände aus dem bisherigen Browser-Speicher übernommen. Ein vorhandener Serverstand hat Vorrang. Öffne dafür die neue Version zunächst mit dem bisher benutzten Browser. In den Desktop-Einstellungen zeigt das Präfix-Feld beim Fokussieren bekannte Bücher als Vorschläge an; auf Mobilgeräten gibt es eine direkte Buchauswahl.
- **Mobile Ansicht:** die Timeline füllt fast den gesamten Bildschirm, mit einem Umschalter für eine oder zwei Spalten. Vorhandene Seitentags bleiben am Foto sichtbar. Ein langes Antippen markiert das Foto nach 500 ms; beim Loslassen öffnet sich die Seitenauswahl. Der auslösende Touch kann keine Option versehentlich betätigen. Nach Auswahl wird das Foto zugeordnet und die Auswahl geschlossen. Ein kurzer Tap öffnet wie bisher die Detailansicht; Wischen scrollt. Mehrfachverwendung wird in der Auswahl angezeigt. Das kleine „+ Seite“ ist die Alternative zum langen Antippen.
- **Seitenverwaltung:** mobil nur über „Seiten“ sichtbar. Schnellanlage, Sammelanlage, Umbenennen, Löschen und Sortieren über Auf-/Ab-Schaltflächen. Desktop-Drag-and-Drop bleibt erhalten.
- **Persistenz:** das neue Docker-Compose-File bindet das benannte Volume `fotobuch-data` unter `/app/data` ein. Die Datei `books.json` enthält ausschließlich Fotobuch-Metadaten (keine Fotos und keinen API-Key) und wird atomar geschrieben. Bei Updates wird das Volume weiterverwendet; nicht mit `docker compose down -v` löschen. Beim eigenständigen Start per Node wird standardmäßig `./data` verwendet, alternativ `FOTOBOOK_DATA_DIR`. Eine Instanz pro Volume betreiben.
- **Synchronisierung:** gemeinsamer Stand für alle Geräte derselben Installation, keine persönlichen getrennten Profile. Bei gleichzeitigem Bearbeiten desselben Buchs gilt der jeweils zuletzt erfolgreich gespeicherte Arbeitsstand bzw. die letzte Reihenfolgenänderung. Beim erneuten Öffnen oder Aktualisieren wird der Serverstand übernommen; kein Live-Merge offener Tabs. Scrollpositionen werden kurz verzögert gespeichert, beim Verlassen zusätzlich nach Möglichkeit übertragen. Bei Netzfehlern wird ein Hinweis angezeigt.

**Update von 0.3.x:** einmalig auch die aktualisierte `docker-compose.yml` übernehmen (vorhandene Umgebungsvariablen und eigene Compose-Anpassungen behalten), damit das neue Datenvolume dauerhaft eingebunden ist. Danach `docker compose pull && docker compose up -d`. Öffne anschließend die Anwendung zunächst im bisherigen Desktop-Browser, um die bestehenden lokalen Fotobücher zu übernehmen.

## Desktop-Regressionsschutz (Referenz: 0.3.5)

Die Desktop-Oberfläche und die bestehenden Arbeitsabläufe sind jetzt durch zusätzliche Chromium-Browsertests und einen visuellen Vergleich mit dem unveränderlichen Commit `3458754034c6dc9a25cbceecf5cd99584b9c833b` abgesichert. GitHub Actions führt diese Prüfungen bei jedem Push und Pull Request aus. Die Docker-Veröffentlichung hängt von den bisherigen Tests **und** den Desktop-Regressionstests ab.

Die visuelle Prüfung umfasst sechs Desktop-Viewport-/Pixeldichte-Profile im Hell- und Dunkelmodus, jeweils Timeline, Einstellungen, Zielseitenleiste, Detailansicht und gezoomte Timeline. Referenz- und aktuelle Screenshots, Geometrie und Differenzen werden als CI-Artefakt gespeichert. Details, Testmatrix, Grenzen und lokale Ausführung: [Desktop-Testvertrag](tests/DESKTOP.md).

Bei späteren Mobiländerungen bleibt die Desktop-Referenz unverändert. Eine absichtliche Desktop-Änderung erfordert eine ausdrückliche Entscheidung und eine überprüfte Aktualisierung der Referenz, nicht das automatische Überschreiben von Snapshots.

## Neu in 0.3.5

- Fotos aus der geöffneten Zielseitenleiste werden beim Ziehen auf eine andere Seite links verschoben: zuerst wird der Zieltag bestätigt, anschließend nur der Quelltag entfernt. Ist die Zielzuordnung schon vorhanden, wird trotzdem die Quelle entfernt. Weitere Tags bleiben erhalten. Bei einem Fehler wird der bestätigte Zwischenstand angezeigt; ein unklarer Zustand lässt sich mit Neu laden abgleichen.
- Das Zurückziehen in die Timeline ist kein Löschvorgang mehr. Entfernen erfolgt ausschließlich über explizite Schaltflächen, einschließlich des bisherigen X in der Zielseitenleiste.
- Jede Seitenzuordnung unter einem Timeline- oder Detailfoto besitzt ein eigenes X. Ein Klick entfernt nur diesen Tag, nicht das Foto, die Seite oder weitere Zuordnungen. Die Detailansicht bleibt geöffnet. Eine aus der Zielseitenleiste gestartete Detailansicht behält ihre ursprüngliche Blätterfolge auch beim Entfernen/Verschieben von Fotos.
- Ziehen aus Timeline oder Detailansicht fügt weiterhin eine Zuordnung hinzu; bei Mehrfachverwendung erscheint die bisherige Bestätigung.

## Neu in 0.3.4

- Die Timeline lädt ältere und neuere Fotos automatisch in beide Scrollrichtungen nach. Der obere Ladebutton entfällt. Beim Voranstellen älterer Suchseiten wird der sichtbare Bildausschnitt unmittelbar vor dem Einfügen erfasst und wiederhergestellt, sodass die Timeline auch bei langsameren Netzwerkanfragen nicht springt. Ein kurzer Ladehinweis überlagert die Timeline, ohne ihre Höhe zu verändern.
- Die nicht-modale Detailansicht ersetzt nur die Timeline unterhalb der Zielseitenleiste. Seitenliste, Zielseitenleiste, deren Höhenregler und die horizontalen Scrollmöglichkeiten bleiben aktiv. Detailfotos lassen sich nach links oder direkt nach oben auf die geöffnete Seite ziehen. Die Vorschau bleibt beim Zuordnen geöffnet.

## Neu in 0.3.3

- Die Timeline zeigt immer den vollständigen Bildinhalt, einschließlich Hochformaten und Panoramen. Die gleichmäßigen Kacheln behalten ihre Größe; weiße Randflächen füllen den ungenutzten Platz. Die adaptive Auflösung bleibt erhalten.
- Die Detailansicht füllt den rechten Arbeitsbereich, ohne die linke Seitenliste zu blockieren. Das angezeigte Foto kann direkt auf eine beliebige Seite gezogen werden; die Vorschau bleibt mit demselben Bild geöffnet. Alle Zuordnungen sind unter dem Detailfoto und an den grün markierten Seiten erkennbar. Mehrfachverwendung wird weiterhin bestätigt, erneutes Ablegen auf dieselbe Seite entfernt nichts. Auch das Ziehen eines Seitenlabels auf das Detailfoto funktioniert.
- Mit Pfeiltasten oder Mausrad im Bildbereich weiterblättern. Escape bzw. Schließen führt zur Timeline und bei aus der Timeline geöffneten Fotos zurück zum zuletzt angesehenen Bild.

## Neu in 0.3.2

- Die Zielseitenleiste behält die Bildbreiten abhängig von ihrer Höhe bei und scrollt horizontal, wenn nicht alle Fotos nebeneinander Platz haben. Der horizontale Scrollbalken, das Mausrad (auch vertikale Radbewegungen), horizontale Trackpad-Gesten und Touch-Wischen funktionieren direkt in der Fotoleiste. Auf Systemen mit automatisch ausgeblendeten Scrollbalken steht zusätzlich ein sichtbarer synchronisierter Regler zur Verfügung. Bei fokussierter Fotoleiste sind auch Pfeiltasten, Bild auf/ab sowie Pos1/Ende möglich. Die horizontale Position wird beim Neurendern und während der Sitzung pro Seite erhalten.

## Neu in 0.3.1

- Am Ende der Seitenliste befindet sich dauerhaft ein leeres Eingabefeld „Neue Seite …“. Namen eingeben und Enter oder + drücken: die Seite wird sofort als Tag unter dem aktiven Präfix angelegt und an die bestehende Reihenfolge angehängt. Die Timeline, der aktuelle Bildausschnitt und die ausgewählte Zielseite bleiben erhalten. Nach erfolgreicher Anlage wird das Feld geleert und erneut fokussiert; mehrere Seiten können so nacheinander angelegt werden. Das bisherige Formular für die Sammelanlage ist weiterhin über die linke Werkzeugleiste verfügbar.

## Neu in 0.3.0

- Vollflächige Arbeitsansicht ohne durchgehende Titel- und Filterleisten. Das Zahnrad links öffnet/schließt die Grundeinstellungen, + öffnet die Seitenerstellung. Umbenennen und Löschen erfolgen für die ausgewählte Seite über die kompakten linken Werkzeuge. Die Anzeige der Einstellungen wird im Browser gespeichert.
- Die Seitenliste füllt die verfügbare Höhe und öffnet automatisch zusätzliche Spalten von oben nach unten. Bei vielen Seiten wird die Darstellung verdichtet und der linke Bereich entsprechend verbreitert. Nur wenn selbst die kompakteste Darstellung nicht auf den Bildschirm passt, bleiben überzählige Ziele scrollbar. Die individuelle Seitenreihenfolge und Drag & Drop funktionieren auch über Spaltengrenzen hinweg.
- Die untere Kante der geöffneten Zielseite ist ein Ziehgriff zur Höhenänderung, alternativ mit Pfeil hoch/runter (Umschalt für größere Schritte, Pos1/Ende für Minimum/Maximum). Die Fotos der Zielseite wachsen mit und wechseln bei Bedarf in die höhere Immich-Auflösung. Die Höhe wird pro Fotobuch gespeichert.
- Im Detailfoto blättern die Pfeiltasten links/oben zurück und rechts/unten weiter. Die Navigation folgt der Timeline bzw. bei einer aus der Zielseite geöffneten Vorschau deren Fotoleiste; bei Bedarf wird die nächste/vorherige Timeline-Suchseite nachgeladen. Alternativ stehen zwei Navigationsschaltflächen zur Verfügung.

## Neu in 0.2.2

- Seiten links frei per Drag & Drop anordnen: auf die obere oder untere Hälfte einer anderen Seite ziehen, eine farbige Linie zeigt die Einfügeposition. Die Positionsnummer links wird automatisch angepasst; der Tag-Name und die Fotozuordnungen bleiben unverändert. Alternativ eine Seite fokussieren und mit Alt + Pfeil nach oben/unten verschieben. Das Ziehen von Seiten auf Fotos funktioniert weiterhin.
- Jede individuelle Seitenreihenfolge wird automatisch im Browser-Speicher getrennt nach Immich-Konfiguration und Tag-Präfix gespeichert. Beim Wechsel zu einem anderen Fotobuch wird dessen eigene Reihenfolge geladen. Neue Seiten werden bei bestehender eigener Reihenfolge hinten angefügt, gelöschte Seiten entfernt; beim Umbenennen bleibt die Position über die Tag-ID erhalten. Ohne eigene Reihenfolge werden die Seiten wie bisher nach Namen sortiert. Die Reihenfolge ist nicht geräteübergreifend synchronisiert.

## Neu in 0.2.1

- Die Timeline lädt abhängig von Spaltenanzahl, tatsächlicher Kachelbreite und Display-Pixeldichte das kleine Immich-Thumbnail oder die höher aufgelöste Preview. Beim Zoomen oder Ändern der Fensterbreite wird die Bildquelle automatisch angepasst. Die Fotoleiste verwendet weiterhin kleine Thumbnails, die Bildvorschau die größere Preview. Originaldateien werden nicht geladen.
- Fotos lassen sich auf die Seitenliste links oder direkt auf die oben geöffnete Fotoseite ziehen. Zusätzlich kann man jedes Seitenlabel links auf eine Fotokachel ziehen. Alle drei Wege ergänzen eine Zuordnung (kein Toggle); eine bereits vorhandene Zuordnung bleibt unverändert. Mehrfachverwendung wird wie bisher bestätigt.
- Historisches Verhalten in 0.2.1: Zurückziehen aus der Fotoleiste entfernte die Quellzuordnung. Seit 0.3.5 ist diese Löschgeste deaktiviert; Ziehen auf eine andere Seite verschiebt die Zuordnung.

## Neu in 0.2.0

- Zoomregler: 1–12 Fotos pro Zeile, pro Fotobuch gespeichert; die sichtbare Position bleibt beim Zoomen erhalten.
- Seiten direkt umbenennen und nach Bestätigung löschen. Umbenennen behält die Tag-ID; Löschen entfernt ausschließlich den Seitentag mit sämtlichen Zuordnungen (auch außerhalb der Datumsgrenzen). Untertags werden vor versehentlichen Änderungen geschützt. Für diese Funktionen benötigt der Immich-API-Key zusätzlich `TagUpdate` und `TagDelete`; die installierte Immich-Version muss das native Umbenennen von Tags unterstützen.
- Fotos per Drag & Drop aus der Timeline auf eine beliebige Seite ziehen. Die ausgewählte Seite zeigt ihre Fotos im gefilterten Zeitraum in einer horizontalen Fotoleiste. Das ursprüngliche Zurückziehen zum Entfernen und Kopieren auf andere Seiten wurde in 0.3.5 durch explizite X-Schaltflächen und Verschieben auf andere Seiten ersetzt. Die bisherigen Schaltflächen bleiben als Touch-/Tastaturalternative erhalten.

## Seiten und Präfixe

Beispiel mit Präfix `Fotobuch/Urlaub 2026`:

```text
Fotobuch/Urlaub 2026/Seite 01
Fotobuch/Urlaub 2026/Seite 02
Fotobuch/Urlaub 2026/Seite 03
```

Jede direkte Unterebene des gewählten Präfixes ist eine Seite. Andere Tags und tiefere Unterebenen werden nicht als Ziele angeboten. Andere Fotobücher verwenden ein anderes Präfix. Eine doppelte Verwendung über unterschiedliche Buchpräfixe hinweg löst bewusst keine Warnung aus. Ein Foto mit zwei Seitentags erscheint auf beiden Seiten, ohne dass seine Datei kopiert wird.

## In Betrieb nehmen

1. `.env.example` nach `.env` kopieren. `IMMICH_URL`, `IMMICH_PUBLIC_URL`, `IMMICH_API_KEY`, `IMMICH_NETWORK` und bei Bedarf Port und Standardpräfix anpassen. Eindeutige Zugangsdaten wählen.
2. In Immich einen API-Schlüssel mit den benötigten Rechten für Suche, Assets/Thumbnails, Tag-Lesen, Tag-Erstellen und Zuordnung/Entfernung von Tag-Assets anlegen (die Namen der Rechte hängen von der Immich-Version ab). Der Schlüssel verbleibt auf dem Server.
3. Das Docker-Netzwerk muss bereits existieren und den Immich-Server erreichbar machen. In der Standard-Compose-Datei ist das `immich_default`.

```sh
cp .env.example .env
# .env bearbeiten, insbesondere API-Key und Passwort
docker compose pull
docker compose up -d
```

Aufruf: `http://<docker-host>:3004` (Standardport). Bei Zugriff außerhalb eines vertrauenswürdigen lokalen Netzes unbedingt HTTPS über einen Reverse Proxy und Authentifizierung verwenden. Das Setzen beider `APP_USERNAME` und `APP_PASSWORD` aktiviert Basic Auth; ohne beide ist die Anwendung nicht passwortgeschützt. Für eine Veröffentlichung im Internet wird zusätzlich eine geeignete Absicherung empfohlen.

| Variable | Zweck | Standard |
| --- | --- | --- |
| `PORT` | HTTP-Port | `3004` |
| `IMMICH_URL` | Immich-Server im Docker-Netz | `http://immich_server:2283` |
| `IMMICH_PUBLIC_URL` | Im Browser erreichbare Immich-Adresse | `IMMICH_URL` |
| `IMMICH_API_KEY` | Serverseitiger API-Schlüssel | erforderlich |
| `FOTOBOOK_TAG_PREFIX` | Standardpräfix beim ersten Besuch | `Fotobuch` |
| `APP_USERNAME`, `APP_PASSWORD` | Optionale Zugangsdaten | leer |
| `REQUEST_TIMEOUT_MS` | Timeout je Immich-Anfrage | `30000` |
| `IMMICH_NETWORK` | Externes Compose-Netzwerk | `immich_default` |

## Bedienung

1. Tag-Präfix für das Buch und Von-/Bis-Datum eintragen; **Anwenden** wählen.
2. Unter **Seiten anlegen** die gewünschten Seitennamen eingeben oder eine nummerierte Liste generieren, anschließend die Tags anlegen. Bereits bestehende Tags bleiben erhalten.
3. Links eine Zielseite auswählen. Unter einem Foto **Hinzufügen** wählen. Bereits benutzte Fotos sind markiert; eine zusätzliche Zuordnung erfordert eine Bestätigung. **Entfernen** löst nur die Zuordnung zur gewählten Seite.
4. Zu einem späteren Zeitpunkt im selben Browser wieder öffnen. Mit **Neu laden** externe Tag-Änderungen übernehmen. Fotos und Tags sind in Immich gespeichert, der Arbeitsstand nur im lokalen Browser-Speicher.

## Entwicklung und Qualität

Node.js 22+, keine zusätzlichen npm-Laufzeitpakete. Backend als HTTP-Proxy zur Immich-API; statische Weboberfläche ohne externen CDN-Dienst. Die Zuordnungen werden nicht in einer zusätzlichen Datenbank gespeichert.

```sh
npm run check
npm test
```

Die Backend-Tests nutzen eine nachgebildete Immich-API. Seit 0.3.3 prüft CI zusätzlich mit Chromium/Playwright die unbeschnittene Bilddarstellung, echte Drag-&-Drop-Zuordnungen aus der geöffneten Detailansicht und Tastaturnavigation. Ein CI-Workflow führt bei Push/Pull Request Syntaxprüfung, Tests und Docker-Build aus; auf `main` folgt bei Erfolg die Veröffentlichung in GHCR. Ein realer Immich-Server muss für die abschließende Integration geprüft werden. Der automatisierte Browser-Test konnte in der Erstellungsumgebung wegen einer Browser-Zugriffsbeschränkung nicht ausgeführt werden. Die App verwendet die Immich-Endpunkte `/search/metadata`, `/tags`, `/tags/{id}/assets` und `/assets/{id}/thumbnail`.

## Docker-Image und Updates

GitHub Actions baut und veröffentlicht nach erfolgreicher Prüfung bei Pushes auf `main` das Image `ghcr.io/shurli/immich-fotobuch-manager`. Der Workflow kann auch manuell gestartet werden. Verfügbare Tags: `latest`, die App-Version (z. B. `0.5.0`), die Minor-Version (z. B. `0.5`) und der Commit-Tag `sha-…`.

```sh
docker compose pull
docker compose up -d
```

Falls das GHCR-Paket privat ist, muss der Docker-Host zuvor mit einem GitHub-Token mit `read:packages` über `docker login ghcr.io` angemeldet werden. Alternativ kann der Paketinhaber die Sichtbarkeit in GitHub auf öffentlich stellen. Keine `.env` mit Schlüsseln committen.

Für einen lokalen Entwicklungsbuild: `docker build -t immich-fotobuch-manager:local .`.

## Bekannte Grenzen der ersten Version

- Der Arbeitsstand ist an den Browser und die aktuelle Immich-Konfiguration gebunden, nicht geräteübergreifend synchronisiert. Die Zuordnungen bleiben hingegen dauerhaft in Immich.
- Die Zuordnungsübersicht basiert auf dem zuletzt geladenen Zustand. Änderungen durch andere Nutzer oder Programme werden mit **Neu laden** übernommen. Die Mehrfachverwendung wird nicht grundsätzlich verhindert.
- Die Timeline zeigt Fotos, keine Videos oder archivierten/gesperrten Assets. Fotobuch-Layout und Druck/PDF-Export sind nicht Teil dieses Managers.

