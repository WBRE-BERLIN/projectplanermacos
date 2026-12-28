# ProjectPlaner

Terminplanung für Bauprojekte auf dem Mac, bedienbar wie MS Project. Gebaut mit Tauri und TypeScript, damit dieselbe App später auch unter Windows läuft.

## Stand

| Funktion | Stand |
|---|---|
| Vorgangstabelle wie in MS Project: Eingabe direkt in der Zeile, Dauer als `5t`, `2w`, `1mo`, Vorgänger als `3` oder `3AA+2t`, Gliederung, Sammelvorgänge, Meilensteine | gebaut, im Browser getestet |
| Terminberechnung: Verknüpfungen EA, AA, EE, AE mit Zeitabstand, Einschränkungsarten, Stichtage, manuell und automatisch geplante Vorgänge, Gesamtpuffer, kritischer Pfad | gebaut, mit Tests |
| Kalender mit den gesetzlichen Feiertagen aller 16 Bundesländer | gebaut, mit Tests |
| Tabelle (M1 „Wedding“, Version 0.4): Spalten frei wählbar, eigene Felder, eigene Tabellen und Filter, Gruppieren, Sortieren, Zwischenablage auch mit Excel, Zeilen und Spalten mit der Maus verschieben, Suchen und Ersetzen, periodische, inaktive und unterbrochene Vorgänge | gebaut, im Browser getestet |
| Drucken und PDF (M2 „Kreuzberg“, Version 0.5): Gantt- und Bahnenansicht als PDF in A4 bis A0 und auf Rolle, Seitenansicht, Legende, Plankopf, Seite als Bild kopieren; Export nach Excel und CSV, Import aus Excel | gebaut, im Browser getestet; auf dem Mac noch nicht ausprobiert |
| Terminberechnung, Fortschritt und Bau-Funktionen (M3 „Dahlem“, M4 „Friedenau“, M5 „Britz“, Version 0.8): Rechnen in Stunden und Minuten, eigene Kalender mit Arbeitszeiten, Schulferien, fortlaufende Dauer, Rückwärtsrechnung, Vorgangsinspektor, verknüpfte Teilprojekte; Statusdatum, Änderungsbericht, Trendanalyse, Störungen; Vergabeterminplan, Planlieferliste, Taktplanung, Fristenrechner, Vorlagen, Mittelabfluss | gebaut, im Browser getestet; auf dem Mac noch nicht ausprobiert. Offen: unterbrochene Vorgänge im Austausch mit MS Project, Abgleich mit einem echten MS Project |
| Ansichten und Formatierung (M6 „Schöneberg“, Version 0.9): Balkenarten, Balkentexte, Textarten, Zeilenhöhe, Zeitskala mit drei Zeilen, freie Tage ausblenden, Zeichnen im Diagramm, dunkles Erscheinungsbild; Zeitachse, Netzplan, Kalender, Meilensteinplan, Vorgangsmaske; eigene Ansichten; Berichte und Dashboard. Seit 0.9.1: stufenloser Zoom um den Mauszeiger, Plan mit der Maus verschieben, zweite Druckart „Planblatt“ | gebaut, im Browser getestet; auf dem Mac noch nicht ausprobiert. Offen: Zeichnungen und ein Teil des Formats im Druck |
| WBRE-Gestaltung und Bauherrenbericht (M7 „Westend“, Version 0.10): Logo, Farben und Schrift der WBRE als Standard für Druck und PDF; Bauherrenbericht mit Ampeln, Meilensteinen und Abweichungen | gebaut, im Browser geprüft; Export in die WBRE-Vorlage fehlt, bis die Vorlagendatei vorliegt |
| Ressourcen und Kosten (M8 „Tegel“, Version 0.11): Ressourcentabelle, Zuordnungen mit Einheiten, Arbeit und Kosten, Einsatz und Auslastungsgrafik mit Überlastung, Ertragswert und Budget | gebaut, im Browser geprüft; Kapazitätsabgleich, Vorgangsarten, Ressourcenkalender und Ressourcenpool fehlen |
| Bau-Werkzeuge II (M13 „Lichterfelde“, Version 0.12): Plan prüfen, Terminrisiko, Schlechtwetter, Entscheidungen des Bauherrn, Wochenplan, Kostenverfolgung nach DIN 276, Honorarplan, neue Bausteine | gebaut, im Browser geprüft; Behördenfristen, Belegungsplan und Stundenbudget fehlen |
| Gantt-Diagramm: Balken verschieben und verlängern, Verknüpfungspfeile, Zoom von Tagen bis Quartalen | gebaut, im Browser getestet |
| Bahnenansicht: eine Zeile je Gewerk, Leistungsphase, Sammelvorgang oder Bereich, Vorgänge nebeneinander | gebaut, im Browser getestet |
| Segmente: kleine Planungsschritte innerhalb eines Vorgangs | gebaut, im Browser getestet |
| Bau: Leistungsphase 0–9, Gewerk und Bereich je Vorgang, Vorlage „HOAI LPH 0–9“ | gebaut |
| Terminstände: Stand speichern, als graue Balken vergleichen, Abweichung in Tagen, wiederherstellen | gebaut, im Browser getestet |
| MS-Project-XML: Import und Export | gebaut, mit Tests; Gegenprobe mit einem echten MS Project steht aus |
| mpp-Dateien öffnen (.mpp, .mpt, Project 98 bis heute) | gebaut; mit 16 echten Plänen (21.692 Vorgänge) geprüft: 4 Vorgänge haben andere Termine als in MS Project |
| Export für Takto: Plan und Gewerke so aufbereitet, dass Takto dieselben Termine rechnet | gebaut, mit dem Importer von Takto geprüft; im echten Takto noch nicht ausprobiert |
| Direkte Übergabe an Takto mit einem Schlüssel, Gewerke aus allen Ebenen | gebaut, gegen ein lokales Takto geprüft; braucht Takto 1.18 |
| Fortschritt: begonnene Vorgänge bleiben an ihrem tatsächlichen Anfang | gebaut, mit Tests |
| Mac-App (Fenster, Datei-Dialoge, Updates) | kompiliert; auf einem Mac noch nicht gestartet |
| Export in die WBRE-Vorlage, Drucken/PDF, Ressourcenansichten, SharePoint, Claude, Zusammenarbeit, Windows | offen |

Was noch kommt, steht in der [Roadmap](docs/ROADMAP.md).

## Auf dem Mac ausprobieren

**Fertige App:** Unter „Actions“ den letzten Lauf von „Build“ öffnen und das Artefakt `ProjectPlaner-mac` laden. Die Test-App ist nicht signiert; macOS meldet sie deshalb als beschädigt, bis die Sperre entfernt ist:

```bash
xattr -cr /Applications/ProjectPlaner.app
```

**Aus dem Quelltext** (braucht Node 22, Rust und die Xcode-Kommandozeilenwerkzeuge; für mpp-Dateien zusätzlich ein JDK 21 und Maven, dann einmal `scripts/build-mpp-converter.sh` ausführen):

```bash
npm install
```

```bash
npm run tauri dev
```

Nur die Oberfläche im Browser, ohne Rust: `npm run dev`, dann http://localhost:1420.

## Dateien

- `.wbplan` ist das eigene Format (JSON) und enthält den Plan samt Terminständen.
- **mpp öffnen:** „Datei > Öffnen“ (⌘O) und „Datei > MS Project öffnen“ lesen .mpp, .mpt und XML. Die Umwandlung erledigt die Bibliothek [MPXJ](https://www.mpxj.org), die samt einer kleinen Java-Laufzeit in der App steckt; auf dem Rechner muss kein Java installiert sein. Weichen berechnete Termine von denen der Datei ab, steht das nach dem Öffnen in der Statusleiste. Formatierungen und Ansichten aus MS Project werden nicht übernommen, kennwortgeschützte Dateien nicht gelesen. mpp schreiben geht nicht; zurück an MS Project geht es über XML.
- **MS Project:** „Datei > XML exportieren“ schreibt eine Datei, die MS Project über „Öffnen“ direkt liest. Umgekehrt in MS Project „Speichern unter > XML-Format“ wählen und hier importieren. Gewerk, Bereich, Segmente und Leistungsphase stehen in MS Project in den Feldern Text1, Text2, Text3 und Zahl1.
- **Takto:** „Datei > In Takto anlegen“ legt den Plan direkt als neues Projekt an. Einmal nötig: in Takto (ab 1.18) unter „Konto“ einen Schlüssel erstellen und mit der Adresse eintragen. Der Schlüssel liegt im Schlüsselbund des Macs und geht nur an diese Adresse. Ohne Verbindung speichert der Dialog den Plan als XML und die Gewerke als Excel-Liste; in Takto beide unter „Plan importieren“ angeben. Verknüpfungen an Sammelvorgängen, Zeitabstände in Prozent oder Kalendertagen, manuelle Vorgänge, andere Einschränkungen und Stichtage werden dabei in das übersetzt, was Takto kennt; der Dialog zählt es auf. In der Excel-Liste haben Gewerke nur bis zur vierten Gliederungsebene Platz, direkt kommen alle mit.

## Aufbau

```
src/core/     Rechenkern ohne Oberfläche: Kalender, Terminberechnung, Bearbeitung, MS-Project-XML, Vorlage
src/ui/       Oberfläche: Menüband, Vorgangstabelle, Gantt-Diagramm, Bahnenansicht, Dialoge
src-tauri/    Desktop-Hülle (Rust): Fenster, Datei-Dialoge, Updates, Aufruf des mpp-Konverters
mpp-converter/, scripts/build-mpp-converter.sh   laden MPXJ und bauen die Java-Laufzeit für die App
tests/        Tests des Rechenkerns (npm test)
```

## Release und Updates

Der Workflow „Release“ baut die App, legt ein GitHub-Release an und lädt die neue Version per FTPS in den Update-Speicher, wie bei PlanLayer. Installierte Apps fragen dort beim Start und danach alle vier Stunden nach. Eine neue Version wird im Hintergrund geladen und installiert; sie läuft ab dem nächsten Start, oder sofort über „jetzt neu starten“ in der Statusleiste. Unter „Datei → Updates“ lässt sich von Hand suchen und das automatische Installieren abschalten.

Testbuilds aus dem Workflow „Build“ haben keine Update-Adresse und aktualisieren sich nicht. Wer Updates bekommen will, installiert einmal eine Version aus dem Workflow „Release“.

Einmal einrichten (Settings → Secrets and variables → Actions):

1. Schlüsselpaar für Updates erzeugen, auf dem eigenen Rechner: `npx @tauri-apps/cli signer generate -w ~/.tauri/projectplaner.key`. Den Inhalt von `projectplaner.key.pub` als Variable `UPDATER_PUBLIC_KEY`, den Inhalt von `projectplaner.key` als Secret `TAURI_SIGNING_PRIVATE_KEY` eintragen (mit Passwort zusätzlich `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`). Den privaten Schlüssel aufbewahren: Geht er verloren, nehmen installierte Apps keine Updates mehr an und müssen einmal von Hand neu installiert werden.
2. Variable `UPDATE_FEED_URL`: die öffentliche Adresse des Ordners im Update-Speicher, mit `/projectplaner` am Ende.
3. Secrets `UPDATE_FTP_HOST`, `UPDATE_FTP_USER`, `UPDATE_FTP_PASSWORD` – dieselben Werte wie im PlanLayer-Repo; optional Variable `UPDATE_FTP_DIR`, falls der Ordner nicht `projectplaner` heißen soll.
4. Für eine signierte und notarisierte App vier Secrets: `APPLE_CERTIFICATE` („Developer ID Application“-Zertifikat samt privatem Schlüssel als .p12, Base64), `APPLE_CERTIFICATE_PASSWORD` (Passwort der .p12-Datei), `APPLE_ID` (E-Mail des Apple-Kontos) und `APPLE_PASSWORD` (app-spezifisches Passwort). Name und Team liest der Workflow aus dem Zertifikat. Ohne alle vier bleibt die App unsigniert; fehlt nur ein Teil davon, bricht der Lauf ab. Updates funktionieren auch ohne.

Der Schritt „Settings“ am Anfang jedes Release-Laufs zeigt, welche dieser Einstellungen fehlen.

Ist das Zertifikat eingerichtet, signiert der Workflow auch die mitgelieferte Java-Laufzeit (`scripts/sign-java-runtime.sh`) und veröffentlicht nur, wenn macOS App, Update-Paket und Image annimmt (`scripts/check-signed-app.sh`). Mit einem echten Zertifikat ist das noch nicht gelaufen.

Dann unter „Actions“ den Workflow „Release“ mit einer Version wie `0.2.0` starten, oder einen Tag `v0.2.0` pushen.
