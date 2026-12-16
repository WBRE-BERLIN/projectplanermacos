# ProjectPlaner

Terminplanung für Bauprojekte auf dem Mac, bedienbar wie MS Project. Gebaut mit Tauri und TypeScript, damit dieselbe App später auch unter Windows läuft.

## Stand

| Funktion | Stand |
|---|---|
| Vorgangstabelle wie in MS Project: Eingabe direkt in der Zeile, Dauer als `5t`, `2w`, `1mo`, Vorgänger als `3` oder `3AA+2t`, Gliederung, Sammelvorgänge, Meilensteine | gebaut, im Browser getestet |
| Terminberechnung: Verknüpfungen EA, AA, EE, AE mit Zeitabstand, Einschränkungsarten, Stichtage, manuell und automatisch geplante Vorgänge, Gesamtpuffer, kritischer Pfad | gebaut, mit Tests |
| Kalender mit den gesetzlichen Feiertagen aller 16 Bundesländer | gebaut, mit Tests |
| Gantt-Diagramm: Balken verschieben und verlängern, Verknüpfungspfeile, Zoom von Tagen bis Quartalen | gebaut, im Browser getestet |
| Bahnenansicht: eine Zeile je Gewerk, Leistungsphase, Sammelvorgang oder Bereich, Vorgänge nebeneinander | gebaut, im Browser getestet |
| Segmente: kleine Planungsschritte innerhalb eines Vorgangs | gebaut, im Browser getestet |
| Bau: Leistungsphase 0–9, Gewerk und Bereich je Vorgang, Vorlage „HOAI LPH 0–9“ | gebaut |
| Terminstände: Stand speichern, als graue Balken vergleichen, Abweichung in Tagen, wiederherstellen | gebaut, im Browser getestet |
| MS-Project-XML: Import und Export | gebaut, mit Tests; Gegenprobe mit einem echten MS Project steht aus |
| Mac-App (Fenster, Datei-Dialoge, Updates) | kompiliert; auf einem Mac noch nicht gestartet |
| mpp-Import, Export in die WBRE-Vorlage, Drucken/PDF, Ressourcenansichten, SharePoint, Claude, Zusammenarbeit, Windows | offen |

## Auf dem Mac ausprobieren

**Fertige App:** Unter „Actions“ den letzten Lauf von „Build“ öffnen und das Artefakt `ProjectPlaner-mac` laden. Die Test-App ist nicht signiert; macOS meldet sie deshalb als beschädigt, bis die Sperre entfernt ist:

```bash
xattr -cr /Applications/ProjectPlaner.app
```

**Aus dem Quelltext** (braucht Node 22, Rust und die Xcode-Kommandozeilenwerkzeuge):

```bash
npm install
```

```bash
npm run tauri dev
```

Nur die Oberfläche im Browser, ohne Rust: `npm run dev`, dann http://localhost:1420.

## Dateien

- `.wbplan` ist das eigene Format (JSON) und enthält den Plan samt Terminständen.
- **MS Project:** „Datei > XML exportieren“ schreibt eine Datei, die MS Project über „Öffnen“ direkt liest. Umgekehrt in MS Project „Speichern unter > XML-Format“ wählen und hier importieren. Gewerk, Bereich, Segmente und Leistungsphase stehen in MS Project in den Feldern Text1, Text2, Text3 und Zahl1.

## Aufbau

```
src/core/     Rechenkern ohne Oberfläche: Kalender, Terminberechnung, Bearbeitung, MS-Project-XML, Vorlage
src/ui/       Oberfläche: Menüband, Vorgangstabelle, Gantt-Diagramm, Bahnenansicht, Dialoge
src-tauri/    Desktop-Hülle (Rust): Fenster, Datei-Dialoge, Updates
tests/        Tests des Rechenkerns (npm test)
```

## Release und Updates

Der Workflow „Release“ baut die App, legt ein GitHub-Release an und lädt die neue Version per FTPS in den Update-Speicher, wie bei PlanLayer. Installierte Apps fragen dort beim Start nach und bieten in der Statusleiste „Update … installieren und neu starten“ an.

Einmal einrichten (Settings → Secrets and variables → Actions):

1. Schlüsselpaar für Updates erzeugen: `npm run tauri signer generate`. Den öffentlichen Schlüssel als Variable `UPDATER_PUBLIC_KEY`, den privaten als Secret `TAURI_SIGNING_PRIVATE_KEY` eintragen (mit Passwort zusätzlich `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`).
2. Variable `UPDATE_FEED_URL`: die öffentliche Adresse des Ordners im Update-Speicher, mit `/projectplaner` am Ende.
3. Secrets `UPDATE_FTP_HOST`, `UPDATE_FTP_USER`, `UPDATE_FTP_PASSWORD`; optional Variable `UPDATE_FTP_DIR`, falls der Ordner nicht `projectplaner` heißen soll.
4. Für eine signierte und notarisierte App die Secrets `APPLE_CERTIFICATE` (Developer-ID-Zertifikat als .p12, Base64), `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD` (app-spezifisches Passwort) und `APPLE_TEAM_ID`.

Dann unter „Actions“ den Workflow „Release“ mit einer Version wie `0.2.0` starten, oder einen Tag `v0.2.0` pushen.
