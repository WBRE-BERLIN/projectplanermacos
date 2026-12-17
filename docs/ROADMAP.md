# Roadmap ProjectPlaner

Alle Funktionen, die MS Project hat und die ProjectPlaner bekommen soll, dazu die eigenen. Gegliedert in Meilensteine; jeder Meilenstein ist ein Stand, den man ausliefern und im Büro benutzen kann.

Legende: ✅ gebaut · ◐ teilweise · ☐ offen · (eigen) = gibt es in MS Project nicht

Die Reihenfolge ist ein Vorschlag: zuerst, was im Alltag jeden Tag fehlt, danach die großen eigenen Funktionen. Termine stehen bewusst keine drin.

Jeder Meilenstein trägt als Codenamen einen Berliner Ortsteil. Die Releases heißen nach dem Meilenstein, an dem gerade gearbeitet wird oder der zuletzt fertig wurde; der Name steht in `package.json` unter `codename`, in der Statusleiste der App und im Titel des GitHub-Releases.

## Überblick

| Nr. | Codename | Meilenstein | Ergebnis | Stand |
|---|---|---|---|---|
| M0 | Moabit | Grundgerüst | Pläne anlegen, rechnen, als Gantt und in Bahnen sehen, mit MS Project austauschen | ✅ |
| M1 | Wedding | Tabelle wie in MS Project | Wer MS Project kennt, arbeitet ohne Umgewöhnung | ✅ |
| M2 | Kreuzberg | Drucken und PDF | Ein Plan lässt sich an Bauherr und Firmen herausgeben | ✅ |
| M3 | Dahlem | Terminberechnung vollständig | Rechnet in jedem Fall wie MS Project, auch bei Stunden und eigenen Kalendern | ◐ (offen: Stunden und Minuten) |
| M4 | Friedenau | Fortschritt und Soll-Ist | Pläne fortschreiben und Abweichungen belegen | ✅ |
| M5 | Britz | Bau-Funktionen | Leistungsphasen, Gewerke, Vergabe, Bauablauf als eigene Werkzeuge | ✅ |
| M6 | Schöneberg | Ansichten und Formatierung | Alle gängigen Ansichten, Balken und Zeitskala frei gestaltbar | ◐ |
| M7 | Westend | WBRE-Vorlage | Export im WBRE-Layout | ☐ |
| M8 | Tegel | Ressourcen und Kosten | Kapazitäten, Auslastung, Kosten | ☐ |
| M9 | Grunewald | SharePoint und Zusammenarbeit | Pläne liegen in SharePoint, mehrere arbeiten daran | ☐ |
| M10 | Adlershof | Claude | Pläne erzeugen, prüfen und erklären lassen | ☐ |
| M11 | Wannsee | Auslieferung Mac | Signierte App mit automatischen Updates | ◐ |
| M12 | Charlottenburg | Windows | Dieselbe App unter Windows, MS-Project-Lizenzen entfallen | ☐ |

---

## M0 „Moabit“ – Grundgerüst ✅

**Vorgänge**
- ✅ Vorgänge, Meilensteine, Sammelvorgänge, Gliederung (höher/tiefer stufen), ein- und ausklappen
- ✅ Vorgänge einfügen, löschen, nach oben/unten verschieben
- ✅ Eingabe direkt in der Zeile; Dauer als `5t`, `2w`, `1mo`; Vorgänger als `3` oder `3AA+2t`
- ✅ Informationen zum Vorgang (Dialog), Notizen
- ✅ Rückgängig/Wiederholen (100 Schritte)

**Terminberechnung**
- ✅ Verknüpfungen EA, AA, EE, AE mit positivem und negativem Zeitabstand
- ✅ Einschränkungsarten (so früh/spät wie möglich, Anfang/Ende nicht früher/später als, muss anfangen/enden am)
- ✅ Stichtage, manuell und automatisch geplante Vorgänge
- ✅ Gesamtpuffer und kritischer Pfad, Erkennung von Zirkelbezügen
- ✅ Kalender mit den gesetzlichen Feiertagen aller 16 Bundesländer (eigen), Samstag als Arbeitstag wählbar

**Ansichten**
- ✅ Gantt-Diagramm: Balken verschieben und verlängern, Verknüpfungspfeile, Heute-Linie, Zoom von Tagen bis Quartalen
- ✅ Bahnenansicht (eigen): Vorgänge nebeneinander, je Gewerk, Leistungsphase, Sammelvorgang oder Bereich
- ✅ Balkenfarbe nach Gewerk oder Leistungsphase

**Bau (eigen)**
- ✅ Leistungsphase 0–9, Gewerk und Bereich je Vorgang
- ✅ Segmente: Planungsschritte innerhalb eines Vorgangs
- ✅ Vorlage „HOAI LPH 0–9“

**Dateien**
- ✅ Eigenes Format `.wbplan`, automatische Zwischenspeicherung
- ✅ MS-Project-XML lesen und schreiben
- ✅ mpp- und mpt-Dateien öffnen
- ✅ Terminstände (eigen): speichern, als graue Balken vergleichen, Abweichung in Tagen, wiederherstellen

---

## M1 „Wedding“ – Tabelle wie in MS Project ✅

Ziel: Die tägliche Arbeit in der Vorgangstabelle fühlt sich an wie in MS Project. Stand: Version 0.4.

**Bearbeiten**
- ✅ Kopieren, Ausschneiden, Einfügen von ganzen Vorgängen; Text aus Excel in Zellen einfügen, Zeilen nach Excel kopieren
- ✅ Ausfüllen nach unten (Ziehpunkt an der aktiven Zelle, ⌘D)
- ✅ Zeilen mit der Maus verschieben (an der Zeilennummer ziehen)
- ✅ Einen Wert in alle markierten Zeilen übernehmen (⌘Eingabe)
- ✅ Suchen (⌘F), Suchen und Ersetzen (⌥⌘F oder Strg+H), „Gehe zu“ Vorgangsnummer oder Datum (F5 oder ⌘G)
- ✅ Kontextmenü (Rechtsklick) in Tabelle, Diagramm und Bahnenansicht
- ✅ Zum Vorgang scrollen (Diagramm springt zum Balken)
- ✅ Tastenkürzel wie MS Project (Einfg, Entf, F2, F5, Alt+Umschalt+Pfeil, ⌘F2, ⌘C/X/V, ⌘D, ⌘A, ⌘F, Pos1/Ende)

**Spalten**
- ✅ Spalten einfügen, ausblenden, umbenennen, Breite ändern, mit der Maus verschieben
- ✅ Weitere Felder: PSP-Code, Gliederungsebene, Nachfolger, Gesamtpuffer, freier Puffer, spätester Anfang und Ende, Einschränkung, Stichtag, Priorität, Erstellt am, Unterbrechung, Bereich, Notizen, Abweichung zum Terminstand
- ✅ Eigene Felder je Plan (Text, Zahl, Datum, Kennzeichen, Auswahlliste, Ampel)
- ✅ Tabellen umschalten (Eingabe, Bau, Berechnete Termine, Überwachung, Einschränkungen) und eigene speichern; Tabellen für Kosten und Arbeit kommen mit M8

**Ordnen**
- ✅ Filter: vordefiniert, eigene aus Bedingungen, AutoFilter über den Spaltenkopf
- ✅ Gruppieren (nach Gewerk, Leistungsphase, Bereich, Ressource, kritisch, Fortschritt)
- ✅ Sortieren nach jeder Spalte (Rechtsklick auf den Spaltenkopf)
- ✅ Hervorheben statt filtern
- ✅ Gliederungsebene 1–9 anzeigen, alle Teilvorgänge ein-/ausblenden
- ✅ Projektsammelvorgang (Zeile 0)

**Vorgänge**
- ✅ Periodische Vorgänge (z. B. Baubesprechung jeden Dienstag)
- ✅ Vorgang unterbrechen (Pause im Balken, Dauer bleibt)
- ✅ Vorgang deaktivieren (bleibt sichtbar, rechnet nicht mit)
- ✅ Hyperlink und weitere Links oder Dateien am Vorgang, öffnen per Klick
- ✅ Verknüpfen durch Ziehen von Balken zu Balken; Verknüpfung per Doppelklick auf den Pfeil bearbeiten
- ✅ Vorgänger und Nachfolger im Dialog als Tabelle

**Bekannte Grenzen**
- Unterbrechungen und eigene Felder stehen nur in der `.wbplan`-Datei. Im MS-Project-XML fehlen sie noch (Austausch: M3).
- Eigene Tabellen und eigene Filter sind persönliche Einstellungen auf diesem Rechner, nicht Teil der Plan-Datei.
- Große Pläne: Tabelle und Diagramm zeichnen nur den sichtbaren Ausschnitt; mit 600 Vorgängen im Browser gemessen, auf dem Mac noch nicht.

🏁 **Meilenstein M1 „Wedding“:** Ein Plan mit 500 Vorgängen lässt sich ohne Maus-Umwege so schnell bearbeiten wie in MS Project.

---

## M2 „Kreuzberg“ – Drucken und PDF

Ziel: Pläne herausgeben.

- ✅ Drucken und PDF-Export von Gantt- und Bahnenansicht
- ✅ Seite einrichten: Format A4 bis A0 und Rolle, hoch/quer, Ränder, auf Seitenzahl anpassen, Skalierung
- ✅ Kopf- und Fußzeile, Legende, Seitenzahlen, Druckdatum
- ✅ Zeitraum und sichtbare Spalten für den Druck wählen
- ✅ Seitenansicht mit Seitenumbrüchen
- ✅ Plankopf mit Projekt, Stand, Verfasser, Index (eigen)
- ✅ Bild der Ansicht kopieren (für E-Mail und PowerPoint)
- ✅ Export nach Excel und CSV, Import aus Excel

Bekannte Grenzen von M2:

- Gedruckt wird über die PDF-Datei: ProjectPlaner speichert das PDF und öffnet es, der Druck läuft dann aus der Vorschau von macOS. Ein eigener Druckdialog fehlt.
- Schrift im PDF ist Helvetica; Zeichen außerhalb des westeuropäischen Zeichensatzes werden ersetzt.
- Excel-Import legt einen neuen Plan an und ersetzt den geöffneten; ein Abgleich mit einem bestehenden Plan folgt mit M3.
- Vorlage des Büros für den Plankopf (Logo, feste Anordnung) folgt mit M7.

🏁 **Meilenstein M2 „Kreuzberg“:** Ein Rahmenterminplan geht als PDF in A3 und A0 an den Bauherrn.

---

## M3 „Dahlem“ – Terminberechnung vollständig ◐

Ziel: In jedem Fall dieselben Termine wie MS Project.

**Zeit**
- ☐ Rechnen in Stunden und Minuten statt ganzen Tagen; Uhrzeiten an Anfang und Ende
- ◐ Dauereinheiten Tage, Wochen, Monate und fortlaufende Dauer (`3ft`, `2fw`, z. B. Trocknungszeit über das Wochenende); offen: Minuten und Stunden
- ✅ Geschätzte Dauer (`5t?`)
- ✅ Zeitabstand in Prozent und als fortlaufende Zeit

**Kalender**
- ◐ Dialog „Arbeitszeit ändern“: Arbeitstage je Wochentag, Ausnahmen, jährlich wiederkehrende Ausnahmen; offen: Uhrzeiten je Tag
- ✅ Mehrere Basiskalender (5-Tage-Woche, 6-Tage-Woche, 4-Tage-Woche, Durchlaufbetrieb)
- ◐ Vorgangskalender; Ressourcenkalender kommen mit den Ressourcen in M8
- ◐ Betriebsferien, Winterpause, Winterbaupause und Brückentage als fertige Kalenderbausteine (eigen); offen: Schulferien (dafür fehlt eine verlässliche Datenquelle)

**Berechnung**
- ✅ Rückwärtsrechnung ab Projektende
- ✅ Freier Puffer, Anfangs- und Endpuffer
- ☐ Vorgangsarten: feste Dauer, feste Arbeit, feste Einheiten; leistungsgesteuert → gehört zu den Ressourcen, nach M8 verschoben
- ✅ Mehrere kritische Wege, Schwelle für „kritisch“ einstellbar
- ✅ Berechnung ein-/ausschalten, mit F9 einmal neu berechnen
- ✅ Vorgangspfad hervorheben: Vorgänger, steuernde Vorgänger, Nachfolger, beeinflusste Nachfolger
- ✅ Vorgangsinspektor: „Warum liegt dieser Vorgang hier?“
- ✅ Warnungen und Vorschläge bei manuell geplanten Vorgängen

**Austausch mit MS Project**
- ☐ Unterbrochene Vorgänge aus mpp/XML lesen und ins XML schreiben (das XML-Format von MS Project kennt die Unterbrechung nur über Zuweisungen)
- ◐ Eigene Felder auf die benutzerdefinierten Felder von MS Project abbilden (Text, Zahl, Datum, Kennzeichen) – gebaut, gegen ein echtes MS Project noch nicht geprüft
- ✅ Fortlaufende und geschätzte Dauer, Zeitabstände in Prozent, Statusdatum, Rechenrichtung im XML

**Mehrere Projekte**
- ◐ Projekt einfügen: Der andere Plan kommt als Kopie unter einen Sammelvorgang; offen: verknüpftes Teilprojekt, das sich mit der Quelldatei ändert
- ☐ Verknüpfungen zwischen Projekten

🏁 **Meilenstein M3 „Dahlem“:** Zehn echte WBRE-Pläne aus MS Project ergeben nach dem Import bei jedem Vorgang dieselben Termine. – Noch nicht nachgewiesen; dafür braucht es die Pläne und ein MS Project zum Gegenprüfen.

---

## M4 „Friedenau“ – Fortschritt und Soll-Ist ✅

Ziel: Pläne fortschreiben und Abweichungen belegen.

**Fortschreiben**
- ✅ % abgeschlossen; begonnene Vorgänge bleiben am tatsächlichen Anfang
- ✅ Tatsächliches Ende, verbleibende Dauer, tatsächliche Dauer
- ✅ Statusdatum; „Projekt aktualisieren“ bis zum Statusdatum
- ✅ Nicht erledigte Arbeit hinter das Statusdatum verschieben
- ◐ Fortschrittslinie im Diagramm (am Bildschirm; im Druck noch nicht)
- ✅ „Wie geplant aktualisieren“

**Terminstände (eigen, ersetzt die Basispläne)**
- ✅ Stand speichern, vergleichen, wiederherstellen
- ✅ Zwei beliebige Stände miteinander vergleichen
- ✅ Änderungsbericht zwischen zwei Ständen: neu, entfallen, verschoben, Dauer geändert
- ✅ Kommentar, Anlass und Freigabe je Stand (z. B. „freigegeben durch Bauherr am …“)
- ✅ Basispläne aus mpp-Dateien als Terminstände übernehmen; Terminstände gehen als Basispläne ins XML
- ✅ Tabelle „Überwachung“ mit Abweichungsspalten
- ✅ Entwürfe: einen Stand als Variante öffnen und weiterbearbeiten, ohne den Hauptplan zu ändern

**Auswertung**
- ✅ Meilenstein-Trendanalyse (eigen)
- ✅ Störungen und Behinderungen am Vorgang festhalten, mit Auswirkung auf das Projektende (eigen)
- ✅ Projekte vergleichen (zwei Dateien)

🏁 **Meilenstein M4 „Friedenau“:** Der monatliche Terminbericht mit Soll-Ist-Vergleich entsteht aus dem Plan, ohne Excel.

---

## M5 „Britz“ – Bau-Funktionen (eigen) ✅

Ziel: Was Projektsteuerung und Baumanagement brauchen und MS Project nicht kennt.

**Struktur**
- ✅ Leistungsphase, Gewerk, Bereich je Vorgang
- ✅ Gewerke verwalten: Farben, Reihenfolge, Kostengruppe nach DIN 276, Firma
- ✅ Bereiche als Baum: Bauteil, Bauabschnitt, Geschoss
- ✅ Kennzeichen „Vertragstermin“ und „vertragsstrafenbewehrt“
- ✅ Beteiligte je Vorgang: Bauherr, Planer, Firma, Behörde

**Vorlagen**
- ✅ Neubau nach HOAI LPH 0–9
- ✅ Sanierung im Bestand, Mieterausbau
- ✅ Projektsteuerung nach AHO, Projektstufen 1–5
- ✅ Eigene Vorlagen speichern; Vorgangsbausteine (z. B. „Vergabe eines Gewerks“) in einen Plan einfügen
- ✅ Segment-Vorlagen (z. B. Estrich: Dämmung, Einbau, Trocknung)

**Vergabe und Planung**
- ✅ Vergabeterminplan: je Gewerk LV, Veröffentlichung, Angebotsfrist, Wertung, Zuschlag, Vorlauf bis Baubeginn
- ◐ Fristenrechner für VOB/A und VgV – die hinterlegten Fristen und Paragraphen sind noch nicht gegen den aktuellen Gesetzesstand geprüft; alle Werte lassen sich im Dialog überschreiben
- ✅ Planlieferliste: Planlauf mit Prüf- und Freigabefristen, rückwärts vom Baubeginn je Gewerk

**Bauablauf**
- ✅ Bahnenansicht: Vorgänge zwischen Bahnen ziehen, Bahnen ein-/ausblenden, Abhängigkeiten anzeigen
- ✅ Taktplanung: Gewerkezug durch Bereiche, Takte erzeugen
- ✅ Weg-Zeit-Diagramm
- ✅ Vorschau der nächsten 3, 6 oder 12 Wochen für die Baubesprechung
- ✅ Trocknungs- und Aushärtezeiten als fortlaufende Zeit
- ◐ Abnahmen, Mängelfristen und Gewährleistungsfristen – Fristen wie beim Fristenrechner noch ungeprüft

**Geld**
- ✅ Zahlungsplan und Mittelabfluss aus dem Terminplan (Kosten je Vorgang, gleichmäßig über die Dauer verteilt)

🏁 **Meilenstein M5 „Britz“:** Ein Vergabeterminplan für 20 Gewerke entsteht in zehn Minuten aus Vorlagen.

**Bekannte Grenzen von M3 bis M5**
- Alles ist im Browser und mit automatischen Tests geprüft, auf einem Mac noch nicht ausprobiert.
- Gerechnet wird in ganzen Tagen.
- Vergabe-, Planlauf- und Taktgenerator legen Vorgänge mit festen Terminen an („Anfang nicht früher als“) und können den Projektanfang vorziehen.
- Der Mittelabfluss zählt Beträge an Sammelvorgängen mit und beachtet Unterbrechungen nicht.
- Fortschrittslinie und das Zeichen § für Vertragstermine fehlen im Druck.

---

## M6 „Schöneberg“ – Ansichten und Formatierung

**Gestalten**
- ☐ Balkenarten: Aussehen nach Regeln (kritisch, Meilenstein, Sammelvorgang, manuell, Puffer, Stichtag)
- ☐ Einzelne Balken formatieren; Text links, rechts, oben, unten, im Balken
- ☐ Textarten und Schriftgrößen, Zeilenhöhe
- ☐ Zeitskala mit drei Ebenen frei einstellen; arbeitsfreie Zeit ein-/ausblenden
- ☐ Gitternetzlinien, Layout der Verknüpfungslinien
- ☐ Puffer und Stichtage im Diagramm zeigen
- ☐ Zeichnen: Textfelder, Pfeile, Markierungen im Diagramm
- ☐ Dunkles Erscheinungsbild

**Weitere Ansichten**
- ☐ Zeitachse (Übersichtsleiste über dem Plan)
- ☐ Netzplandiagramm
- ☐ Kalender
- ☐ Vorgangsmaske und geteilte Ansicht (Details unten)
- ☐ Meilensteinplan (nur Meilensteine und Sammelvorgänge)
- ☐ Eigene Ansichten speichern (Tabelle, Filter, Gruppierung, Zoom) und zwischen Projekten übertragen

**Berichte**
- ☐ Projektübersicht, kritische Vorgänge, verspätete Vorgänge, anstehende Vorgänge, Meilensteine
- ☐ Dashboard mit Kennzahlen und Diagrammen

🏁 **Meilenstein M6 „Schöneberg“:** Jede in MS Project übliche Darstellung eines Plans lässt sich nachbauen.

---

## M7 „Westend“ – WBRE-Vorlage

Braucht die Vorlagendatei.

- ☐ Export in das WBRE-Template (Format nach Vorlage: Excel, PDF oder PowerPoint)
- ☐ WBRE-Plankopf, Logo, Farben und Schrift als Standard für Druck und PDF
- ☐ Übersicht für Bauherrenberichte (Meilensteine, Ampeln, Abweichungen)

🏁 **Meilenstein M7 „Westend“:** Der Plan steht per Knopfdruck im WBRE-Layout.

---

## M8 „Tegel“ – Ressourcen und Kosten

- ◐ Ressourcennamen je Vorgang (als Text; werden beim MS-Project-Austausch übernommen)
- ☐ Ressourcentabelle: Arbeit, Material, Kosten; Kürzel, Gruppe, maximale Einheiten, Kalender
- ☐ Zuordnungen mit Einheiten und Arbeit; Dialog „Ressourcen zuordnen“
- ☐ Ansichten: Ressource Tabelle, Ressource Einsatz, Vorgang Einsatz, Ressource Grafik, Teamplaner
- ☐ Überlastung erkennen, Kapazitätsabgleich
- ☐ Arbeitsprofile
- ☐ Vorgangsarten: feste Dauer, feste Arbeit, feste Einheiten; leistungsgesteuert (aus M3 hierher verschoben)
- ☐ Ressourcenkalender (aus M3 hierher verschoben)
- ◐ Kosten je Vorgang und Mittelabfluss (seit M5); offen: Kostensätze, feste Kosten, Budget
- ☐ Ertragswertanalyse (Earned Value)
- ☐ Gemeinsamer Ressourcenpool über mehrere Projekte; Anbindung an die WBRE-Kapazitätsplanung (eigen)

🏁 **Meilenstein M8 „Tegel“:** Die Auslastung des Teams über alle laufenden Projekte ist sichtbar.

---

## M9 „Grunewald“ – SharePoint und Zusammenarbeit

Braucht eine App-Registrierung in Entra ID.

**SharePoint**
- ☐ Anmeldung mit dem Microsoft-Konto
- ☐ Pläne direkt aus SharePoint öffnen und dorthin speichern, ohne OneDrive-Synchronisierung
- ☐ Zuletzt verwendete Pläne, Suche über Sites und Bibliotheken
- ☐ mpp-Dateien aus SharePoint öffnen
- ☐ PDF und XML direkt in den Projektordner ablegen

**Zusammenarbeit**
- ☐ Sperre: Einer bearbeitet, andere lesen; Hinweis, wer den Plan offen hat
- ☐ Versionen aus SharePoint ansehen und zurückholen
- ☐ Kommentare am Vorgang mit Namen und Datum
- ☐ Änderungsverlauf: wer hat was wann geändert
- ☐ Nur-Lesen-Link für Bauherr und Firmen (Ansicht im Browser)
- ☐ Gleichzeitiges Bearbeiten in Echtzeit

🏁 **Meilenstein M9 „Grunewald“:** Zwei Kolleginnen arbeiten am selben Plan, ohne sich Dateien zu schicken.

---

## M10 „Adlershof“ – Claude (eigen)

Braucht einen API-Schlüssel, der sicher auf dem Rechner abgelegt wird.

- ☐ Terminplan aus einer Beschreibung erzeugen („Neubau Kita, 3 Geschosse, Baubeginn März“)
- ☐ Plan prüfen: fehlende Verknüpfungen, unrealistische Dauern, vergessene Gewerke, Vorgänge ohne Nachfolger
- ☐ Verzug erklären: Welche Vorgänge treiben das Projektende, was lässt sich parallel legen?
- ☐ Zusammenfassung für den Bauherrn aus dem Vergleich zweier Terminstände
- ☐ Fragen zum Plan im Chat („Wann ist das Gebäude dicht?“)
- ☐ Aus einem Besprechungsprotokoll Terminänderungen vorschlagen, die man einzeln annimmt
- ☐ Alles als Vorschlag mit Vorschau; nichts ändert den Plan ohne Bestätigung

🏁 **Meilenstein M10 „Adlershof“:** Ein erster Rahmenterminplan entsteht aus drei Sätzen und wird danach von Hand verfeinert.

---

## M11 „Wannsee“ – Auslieferung Mac

- ✅ Mac-App für Apple Silicon und Intel, gebaut auf GitHub
- ◐ Updates über den WBRE-Update-Server (Ablauf steht; es fehlen Schlüssel und Zugangsdaten im Repo)
- ☐ Signatur und Notarisierung mit dem Apple-Developer-Konto, einschließlich der mitgelieferten Java-Laufzeit
- ☐ Doppelklick auf `.wbplan` und `.mpp` öffnet die App; Dateien auf das Fenster ziehen
- ☐ Zuletzt verwendete Dateien, Startbildschirm
- ☐ Mehrere Pläne gleichzeitig (Fenster oder Reiter)
- ☐ Wiederherstellung nach einem Absturz, Sicherungskopien
- ☐ Einstellungen (Standard-Bundesland, Verfasser, Datumsformat, Update-Adresse)
- ☐ Hilfe und „Neuigkeiten“ nach einem Update
- ☐ Englische Oberfläche

🏁 **Meilenstein M11 „Wannsee“:** Die App lässt sich ohne Terminal-Befehl installieren und hält sich selbst aktuell.

---

## M12 „Charlottenburg“ – Windows

- ☐ Windows-Build mit Installer
- ☐ Signatur und Updates wie auf dem Mac
- ☐ mpp-Konverter mit Java-Laufzeit für Windows
- ☐ Tastenkürzel und Dialoge nach Windows-Gewohnheit

🏁 **Meilenstein M12 „Charlottenburg“:** MS Project wird im Büro nicht mehr gebraucht.

---

## Nicht geplant

- **mpp-Dateien schreiben:** Das Format ist nicht offengelegt; der Austausch zurück an MS Project läuft über XML.
- **Project Server, Project Online, Portfolioverwaltung:** ersetzt durch SharePoint und Zusammenarbeit (M9).
- **VBA-Makros:** Was ihr damit automatisiert, kommt als feste Funktion oder über Claude (M10).
- **Formatierungen und Ansichten aus mpp-Dateien übernehmen:** Übernommen werden die Plandaten.
