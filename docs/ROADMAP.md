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
| M3 | Dahlem | Terminberechnung vollständig | Rechnet in jedem Fall wie MS Project, auch bei Stunden und eigenen Kalendern | ◐ (offen: Unterbrechungen im XML, Arbeitszeit je Wochentag) |
| M4 | Friedenau | Fortschritt und Soll-Ist | Pläne fortschreiben und Abweichungen belegen | ✅ |
| M5 | Britz | Bau-Funktionen | Leistungsphasen, Gewerke, Vergabe, Bauablauf als eigene Werkzeuge | ✅ |
| M6 | Schöneberg | Ansichten und Formatierung | Alle gängigen Ansichten, Balken und Zeitskala frei gestaltbar | ✅ |
| M7 | Westend | WBRE-Vorlage | Export im WBRE-Layout | ◐ |
| M8 | Tegel | Ressourcen und Kosten | Kapazitäten, Auslastung, Kosten | ◐ |
| M9 | Grunewald | SharePoint und Zusammenarbeit | Pläne liegen in SharePoint, mehrere arbeiten daran | ☐ |
| M10 | Adlershof | Claude | Pläne erzeugen, prüfen und erklären lassen | ☐ |
| M11 | Wannsee | Auslieferung Mac | Signierte App mit automatischen Updates | ◐ |
| M12 | Charlottenburg | Windows | Dieselbe App unter Windows, MS-Project-Lizenzen entfallen | ☐ |
| M13 | Lichterfelde | Bau-Werkzeuge II | Plan prüfen, Risiko, Entscheidungen, Wochenplan, Kostenverfolgung | ◐ |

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
- ✅ Zweite Druckart „Planblatt“ (seit 0.9.1, Aufbau wie im Planungsportal): Bereiche als Karten oder Gantt; Farbe nach Gewerk, Stand oder Abweichung zum Terminstand; DIN, Plotter in cm oder „Digital“ (Seite folgt dem Plan); eigener Filter nach Gewerk, Abschnitt und Stand; Titel, Untertitel, Logo, Legende, Kommentar – offen: Kollisionen und Auslastung des Portals, Nachweis im Vergleich mit einem echten Portal-Blatt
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
- ✅ Rechnen in Stunden und Minuten; Uhrzeiten an Anfang und Ende (einblendbar in den Projektinformationen), Anfang mit Uhrzeit eingeben (`14.12.26 13:00`)
- ✅ Dauereinheiten Minuten, Stunden, Tage, Wochen, Monate (`30min`, `4h`, `5t`, `2w`, `1mo`) und fortlaufende Dauer (`3ft`, `12fh`, z. B. Trocknungszeit über das Wochenende); die Einheit bleibt wie eingegeben
- ✅ Geschätzte Dauer (`5t?`)
- ✅ Zeitabstand in Prozent, in Stunden (`3EA+4h`) und als fortlaufende Zeit

**Kalender**
- ◐ Dialog „Arbeitszeit ändern“: Arbeitstage je Wochentag, Arbeitszeit mit Pause je Kalender, Ausnahmen, jährlich wiederkehrende Ausnahmen; offen: unterschiedliche Arbeitszeiten je Wochentag (z. B. freitags kürzer)
- ✅ Mehrere Basiskalender (5-Tage-Woche, 6-Tage-Woche, 4-Tage-Woche, Durchlaufbetrieb)
- ◐ Vorgangskalender; Ressourcenkalender kommen mit den Ressourcen in M8
- ✅ Schulferien aller 16 Bundesländer (2026 bis Sommer 2030, Quelle OpenHolidays API, Stand 17.12.2026), Betriebsferien, Winterpause, Winterbaupause und Brückentage als fertige Kalenderbausteine (eigen)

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
- ◐ Unterbrochene Vorgänge aus mpp/XML lesen und ins XML schreiben – der spätere Arbeitsbeginn ist gebaut, Unterbrechungen mittendrin sind offen (das XML-Format von MS Project kennt die Unterbrechung nur über Zuweisungen)
- ✅ Nachweis an echten Plänen: 16 mpp-Dateien, 21.692 Vorgänge, 4 Abweichungen. Dabei ergänzt: Meilensteine um 08:00 und 17:00 Uhr, manuelle Vorgänge an freien Tagen, manuelle Sammelvorgänge, Termine vor dem Projektanfang, „So spät wie möglich“, mehrere kritische Wege, Vorgangskalender und jährliche freie Tage aus der Datei
- ✅ Export für Takto (eigen): „In Takto anlegen“ schreibt Plan und Gewerke in den Begriffen von Takto
- ✅ Direkte Übergabe an Takto ohne Dateien, mit einem Schlüssel aus Takto (ab Takto 1.18)
- ◐ Eigene Felder auf die benutzerdefinierten Felder von MS Project abbilden (Text, Zahl, Datum, Kennzeichen) – gebaut, gegen ein echtes MS Project noch nicht geprüft
- ✅ Fortlaufende und geschätzte Dauer, Dauereinheiten, Uhrzeiten, Arbeitszeiten des Kalenders, Zeitabstände in Prozent, Statusdatum, Rechenrichtung im XML

**Mehrere Projekte**
- ✅ Teilprojekt einfügen (Masterprojekt): Der Plan merkt sich die Datei; „Teilprojekte aktualisieren“ liest sie neu. Daneben weiterhin „Als Kopie einfügen“ und „Teilprojekt lösen“
- ◐ Verknüpfungen zwischen Projekten: im Masterprojekt zwischen den Teilprojekten und zum übrigen Plan, sie bleiben beim Aktualisieren erhalten; offen: externe Vorgänger in der einzelnen Projektdatei

🏁 **Meilenstein M3 „Dahlem“:** Zehn echte WBRE-Pläne aus MS Project ergeben nach dem Import bei jedem Vorgang dieselben Termine. – Noch nicht nachgewiesen; dafür braucht es die Pläne und ein MS Project zum Gegenprüfen.

---

## M4 „Friedenau“ – Fortschritt und Soll-Ist ✅

Ziel: Pläne fortschreiben und Abweichungen belegen.

**Fortschreiben**
- ✅ % abgeschlossen; begonnene Vorgänge bleiben am tatsächlichen Anfang
- ✅ Tatsächliches Ende, verbleibende Dauer, tatsächliche Dauer
- ✅ Statusdatum; „Projekt aktualisieren“ bis zum Statusdatum
- ✅ Nicht erledigte Arbeit hinter das Statusdatum verschieben
- ✅ Fortschrittslinie und Statuslinie im Diagramm und im Gantt-Druck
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
- ✅ Fristenrechner für VOB/A und VgV – Fristen im Dezember 2026 gegen VgV §§ 15–17, GWB § 134, VOB/A § 10 und §§ 10a–10c EU geprüft (VOB/A in der Fassung 2019; die Ausgabe 2026 ist nicht Paragraph für Paragraph gegengelesen). Richtwerte sind als solche gekennzeichnet, der Stand steht im Dialog, ohne Gewähr
- ✅ Planlieferliste: Planlauf mit Prüf- und Freigabefristen, rückwärts vom Baubeginn je Gewerk

**Bauablauf**
- ✅ Bahnenansicht: Vorgänge zwischen Bahnen ziehen, Bahnen ein-/ausblenden, Abhängigkeiten anzeigen
- ✅ Taktplanung: Gewerkezug durch Bereiche, Takte erzeugen
- ✅ Weg-Zeit-Diagramm
- ✅ Vorschau der nächsten 3, 6 oder 12 Wochen für die Baubesprechung
- ✅ Trocknungs- und Aushärtezeiten als fortlaufende Zeit
- ✅ Abnahmen, Mängelfristen und Gewährleistungsfristen – geprüft gegen VOB/B §§ 12, 13 und BGB § 634a

**Geld**
- ✅ Zahlungsplan und Mittelabfluss aus dem Terminplan (Kosten je Vorgang, gleichmäßig über die Dauer verteilt)

🏁 **Meilenstein M5 „Britz“:** Ein Vergabeterminplan für 20 Gewerke entsteht in zehn Minuten aus Vorlagen.

**Bekannte Grenzen von M3 bis M5**
- Alles ist im Browser und mit automatischen Tests geprüft, auf einem Mac noch nicht ausprobiert.
- Ein Kalender hat eine Arbeitszeit für alle seine Arbeitstage. „1 Tag“ ist ein Arbeitstag des Kalenders, in dem der Vorgang läuft; MS Project rechnet einen Tag dagegen immer mit den Stunden je Tag des Projekts. Bei Kalendern mit gleicher Stundenzahl ist das dasselbe.
- Zeitabstände in Stunden werden mit acht Stunden je Tag umgerechnet.
- Fortlaufende Dauern beginnen jetzt wie in MS Project zur Uhrzeit des Vorgängerendes (z. B. Dienstag 17:00) und nicht mehr am Folgetag. Ältere Pläne mit fortlaufenden Vorgängen zeigen deren Anfang deshalb einen Tag früher; die Nachfolger bleiben, wo sie waren.
- Die Zeitskala reicht bis zum Tag; Stunden sieht man an der Balkenlänge und in den Spalten, nicht auf einer Stundenskala. Im Druck sind Balken tagesgenau.
- In der Desktop-App werden Teilprojekte über den gespeicherten Dateipfad neu gelesen; im Browser muss die Datei erneut ausgewählt werden. Änderungen an den Vorgängen eines Teilprojekts im Masterplan gehen beim Aktualisieren verloren.
- Vergabe-, Planlauf- und Taktgenerator legen Vorgänge mit festen Terminen an („Anfang nicht früher als“) und können den Projektanfang vorziehen.
- Fortschrittslinie und § gibt es im Gantt-Druck, im Bahnen-Druck nicht.
- Schulferien: einzelne Länder führen bewegliche Ferientage nicht; in Mecklenburg-Vorpommern sind nur die allgemeinbildenden Schulen, in Schleswig-Holstein nicht die Inseln und Halligen enthalten.

---

## M6 „Schöneberg“ – Ansichten und Formatierung ✅

**Gestalten** (Reiter „Format“; das Format gehört zum Plan und wird mit ihm gespeichert)
- ✅ Balkenarten: Farbe und Form für Vorgang, kritisch, manuell geplant, Meilenstein, Sammelvorgang, Puffer, Stichtag; Formen Balken, schmaler Balken, Rahmen, schraffiert
- ✅ Einzelne Balken formatieren (Farbe, Form, eigene Texte); Text links, rechts, oben, unten, im Balken aus jedem Feld
- ✅ Textarten (fett, kursiv, Farbe für Vorgänge, Sammelvorgänge, Meilensteine, kritische), Schriftgröße der Tabelle, Zeilenhöhe
- ✅ Zeitskala mit einer bis drei Zeilen frei aus Jahr, Halbjahr, Quartal, Monat, Woche, Tag; arbeitsfreie Tage tönen, nicht tönen oder ganz ausblenden
- ✅ Gitternetzlinien senkrecht (nach Zoom, keine oder je Einheit) und waagerecht, Heute-Linie; Verknüpfungslinien rechtwinklig, gerade oder aus
- ✅ Gesamtpuffer als Linie hinter dem Balken, Stichtage und Fortschritt ein- und ausblenden
- ◐ Zeichnen: Textfelder, Pfeile und Markierungen im Diagramm, am Datum verankert, verschieben, färben, löschen – offen: Größe nachträglich ändern, im Druck erscheinen
- ✅ Dunkles Erscheinungsbild (hell, dunkel oder wie das System)

**Weitere Ansichten**
- ✅ Zeitachse: eigenes Band mit den Vorgängen, die man hinzufügt (Rechtsklick → „Zur Zeitachse hinzufügen“), als Ansicht oder als Leiste über jeder Ansicht
- ✅ Netzplandiagramm: Kästen je Vorgang, kritische rot, Meilensteine und Sammelvorgänge eigene Form, Zoom und Einpassen
- ✅ Kalender: Monat und Woche, Feiertage, Vorgänge als Balken über die Tage
- ✅ Vorgangsmaske und geteilte Ansicht: unten die Angaben zum markierten Vorgang mit Vorgängern und Nachfolgern, direkt änderbar
- ✅ Meilensteinplan: Zeitleiste und Tabelle mit Vertragstermin, Stichtag, Status und Abweichung zum Terminstand
- ✅ Eigene Ansichten speichern (Ansicht, Tabelle, Filter, Gruppierung, Sortierung, Zoom, Farben, Format) und als Datei an Kollegen weitergeben

**Berichte**
- ✅ Projektübersicht, kritische Vorgänge, verspätete Vorgänge, anstehende Vorgänge, Meilensteine – mit Druck über den Systemdialog
- ✅ Dashboard mit Kennzahlen, Status-Ring, Soll-Ist-Kurve, Fortschritt je Abschnitt, Vorgänge je Gewerk, nächste Meilensteine

🏁 **Meilenstein M6 „Schöneberg“:** Jede in MS Project übliche Darstellung eines Plans lässt sich nachbauen.

**Bedienung des Diagramms (seit 0.9.1)**
- ✅ Stufenloser Zoom um den Mauszeiger: ⌘/Strg + Mausrad oder zwei Finger auf dem Trackpad; Zoom-Regler, „Ganzes Projekt“ (⌘0), ⌘+ / ⌘−, „Heute“ in der Statusleiste
- ✅ Plan verschieben: leere Fläche ziehen, Leertaste + Ziehen oder mittlere Maustaste; in Gantt und Bahnen gleich
- ✅ Der Ausschnitt bleibt stehen, wenn sich Zoom oder Plan ändern (vorher sprang er an den Projektanfang)

**Bekannte Grenzen von M6**
- Balkenarten sind die sieben festen Arten; eigene Regeln („alle Vorgänge mit Attribut X“) gibt es nicht. Eine Schriftart lässt sich nicht wählen, nur Größe und Auszeichnung.
- Die Zeitskala reicht bis zum Tag, nicht bis zur Stunde. Ausgeblendete freie Tage richten sich nach dem Projektkalender; beim Ziehen eines Balkens zählt dann der Arbeitstag.
- Im Druck kommen an: Farben, Formen (schraffiert als Rahmen) und Texte links und rechts. Noch nicht: Texte oben, unten und im Balken, Zeilenhöhe, eigene Zeitskala, ausgeblendete freie Tage, Zeichnungen.
- Zeitachse, Netzplan, Kalender und Meilensteinplan zeigen immer den ganzen Plan (kein Filter), lassen sich nicht bearbeiten (nur markieren und Vorgang öffnen) und haben keinen eigenen Druck. Im Netzplan lassen sich Kästen nicht von Hand verschieben.
- Berichte drucken über den Druckdialog des Systems; ob das in der Mac-App funktioniert, ist nicht ausprobiert. Eigene Berichte zusammenstellen geht nicht.
- Alles im Browser geprüft, nichts davon auf dem Mac.

---

## M7 „Westend“ – WBRE-Vorlage

- ☐ Export in das WBRE-Template (Format nach Vorlage: Excel, PDF oder PowerPoint) – **wartet auf die Vorlagendatei**
- ✅ WBRE-Logo, Farben und Schrift als Standard für Druck und PDF, in allen drei Druckarten; „Neutral“ bleibt wählbar. Logo und Schrift (Carlito, metrisch gleich zu Calibri) stammen aus dem PlanLayer-Repo, die Schrift ist im PDF eingebettet
- ◐ WBRE-Plankopf: der bisherige Plankopf trägt Logo und Hausfarben – offen: Aufbau und Felder nach dem echten WBRE-Plankopf
- ✅ Bauherrenbericht als dritte Druckart (A4): Gesamtampel, Kennzahlen, Meilensteine mit Soll, Ist, Abweichung und Ampel, größte Abweichungen zum Terminstand, Fortschritt je Leistungsphase, Kommentar

🏁 **Meilenstein M7 „Westend“:** Der Plan steht per Knopfdruck im WBRE-Layout. *Erst erreicht, wenn die Vorlage vorliegt und der Export dorthin gebaut ist.*

**Bekannte Grenzen von M7 (Version 0.10.0)**
- Die Gestaltung folgt Logo, Farben und Schrift, nicht einer WBRE-Vorlage: Die lag beim Bauen nicht vor.
- Ampelregel des Berichts: erledigt grün; Termin überschritten rot; Verzug zum Terminstand bis zur einstellbaren Grenze (Standard 5 Arbeitstage) gelb, darüber rot. Ob das der WBRE-Praxis entspricht, ist nicht abgestimmt.
- Geprüft im Browser und an den erzeugten PDF-Dateien, nicht auf dem Mac und nicht im Ausdruck.

---

## M8 „Tegel“ – Ressourcen und Kosten

- ✅ Ressourcennamen je Vorgang in der Schreibweise von MS Project: „Müller[50%]; Kran; Beton[20 m³]“; neue Namen bekommen von selbst eine Zeile in der Ressourcentabelle
- ✅ Ressourcentabelle: Arbeit, Material, Kosten; Kürzel, Gruppe, maximale Einheiten, Standardsatz, Kosten je Einsatz, Notiz – offen: Ressourcenkalender, Überstundensatz, Kostensatztabellen
- ✅ Zuordnungen mit Einheiten; Dialog „Ressourcen zuordnen“ für mehrere Vorgänge – offen: Arbeit je Zuordnung von Hand ändern
- ◐ Ansichten: Ressource Tabelle ✅, Ressource Einsatz ✅ (Tage, Wochen, Monate), Ressource Grafik ✅ – offen: Vorgang Einsatz, Teamplaner
- ◐ Überlastung erkennen ✅ (Indikator am Vorgang, rot in Tabelle, Einsatz und Grafik) – offen: Kapazitätsabgleich
- ☐ Arbeitsprofile
- ☐ Vorgangsarten: feste Dauer, feste Arbeit, feste Einheiten; leistungsgesteuert. Bisher gilt immer: Arbeit = Dauer × Einheiten
- ☐ Ressourcenkalender
- ✅ Kosten: feste Kosten je Vorgang plus Ressourcenkosten (Arbeit × Satz, Material × Preis, Kosten je Einsatz); Spalten „Arbeit“, „Ressourcenkosten“, „Kosten“; Tabellen „Arbeit“ und „Kosten“; Mittelabfluss rechnet mit beidem; Budget des Projekts
- ◐ Ertragswertanalyse: Budget, Planwert, Ertragswert, Planabweichung, SPI, gegen Terminstand oder Plan, mit Excel-Export – offen: Ist-Kosten und damit Kostenabweichung (CV, CPI)
- ✅ MS-Project-Austausch: Ressourcen mit Art, Kürzel, Gruppe, Kapazität, Sätzen; Zuordnungen mit Einheiten
- ☐ Gemeinsamer Ressourcenpool über mehrere Projekte; Anbindung an die WBRE-Kapazitätsplanung (eigen)

🏁 **Meilenstein M8 „Tegel“:** Die Auslastung des Teams über alle laufenden Projekte ist sichtbar. *Erreicht für ein einzelnes Projekt; über mehrere Projekte erst mit dem Ressourcenpool.*

**Bekannte Grenzen von M8 (Version 0.11.0)**
- Die Spalte „Kosten“ heißt jetzt „Feste Kosten“; „Kosten“ ist die Summe mit den Ressourcenkosten. Pläne ohne Ressourcen rechnen wie bisher.
- Arbeit verteilt sich gleichmäßig über die Arbeitstage des Vorgangs; Unterbrechungen bleiben frei.
- Ein Terminstand merkt sich die Ressourcentabelle erst ab dieser Version; ältere Stände rechnen mit den heutigen Sätzen.
- Der Einsatz zeichnet im Tagesraster jede Spalte; bei sehr langen Plänen kann das träge werden.
- Neue Ansichten ohne eigenen Druck. Geprüft im Browser, nicht auf dem Mac und nicht im Austausch mit einem echten MS Project.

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

- ☐ Terminplan aus einer Beschreibung erzeugen („Neubau Kita, 3 Geschosse, Baubeginn März“), auch aus Baubeschreibung oder Leistungsverzeichnis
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
- ◐ Updates über den WBRE-Update-Server: Die App sucht beim Start und alle vier Stunden, lädt und installiert im Hintergrund; „Nach Updates suchen“ unter Datei. Es fehlen noch Schlüssel und Zugangsdaten im Repo, und der Ablauf ist noch nie echt gelaufen
- ◐ Signatur und Notarisierung mit dem Apple-Developer-Konto, einschließlich der mitgelieferten Java-Laufzeit: im Release-Workflow vorbereitet, es fehlt das Zertifikat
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

## M13 „Lichterfelde“ – Bau-Werkzeuge II (eigen)

Ziel: Was Bauleitung, Generalplanung und Projektsteuerung im Alltag neben dem Terminplan führen – im Plan statt in Excel-Listen.

**Prüfen und Risiko**
- ✅ Plan prüfen: offene Enden, harte Termine, überlange Vorgänge, negativer und sehr hoher Puffer, Überlappungen, Verknüpfungen an Sammelvorgängen, fehlender Fortschritt, überlastete Ressourcen; je Befund die Vorgänge im Plan markieren; Wertung und Excel-Export
- ✅ Terminrisiko: Drei-Punkt-Schätzung (Spalten „Dauer optimistisch“, „Dauer pessimistisch“ oder pauschale Spanne), Simulation des Projektendes, Endtermin mit 50, 80 und 90 % Sicherheit, Kritikalität je Vorgang
- ✅ Schlechtwetter: Vorgänge als witterungsabhängig kennzeichnen, Schlechtwettertage je Monat ansetzen, Ausfall je Vorgang und Wirkung aufs Projektende, als Störung „Witterung“ eintragen – die vorbelegten Tage sind eine Annahme, keine Statistik
- ✅ Störungen je Verursacher: Tage und Anteil am Projektende (Ergänzung zum Störungsbericht aus M4) – offen: Gegenüberstellung als eigener „ungestörter“ Plan zum Ausdrucken

**Steuern**
- ✅ Entscheidungen des Bauherrn: Kennzeichen je Vorgang, Liste mit „geplant am“, „spätestens am“ (Ende plus Puffer), was daran hängt; Filter auf die nächsten Wochen
- ✅ Wochenplan (Last Planner): Zusagen je Woche, aus dem Plan übernehmen, abhaken, Gründe für Nichterfüllung, Anteil eingehaltener Zusagen über acht Wochen
- ✅ Bausteine „Bemusterung und Bestellung“, „Bauteil mit langer Lieferzeit“, „Inbetriebnahme und Sachverständigenabnahmen“ – Dauern und Prüfungen sind Gerüste zum Anpassen
- ☐ Warnliste „Bestellung überfällig“ über alle Lieferketten
- ◐ Baustellenlogistik: Kran, Gerüst und Flächen lassen sich seit M8 als Ressourcen mit Kapazität führen und im Einsatz sehen – offen: eigener Belegungsplan, Anlieferfenster
- ◐ Bauen im Bestand: Sperrzeiten und Zeitfenster gehen über Vorgangskalender (M3) – offen: Sperrzeiten je Bereich, Lärmfenster als fertige Kalender

**Kosten und Honorar**
- ✅ Kostenverfolgung je Gewerk und Kostengruppe nach DIN 276: Budget, Vergabe, Abgerechnet, Prognose, Abweichung, Abrechnungsstand, Vergleich mit den Kosten laut Terminplan
- ✅ Honorarplan: Honorarsumme nach Leistungsphasen (Vorbelegung § 34 HOAI, Gebäude), Zahlungsplan je Monat aus den Zeiträumen der Phasen – fließt nicht in den Mittelabfluss
- ☐ Stundenbudget je Leistungsphase und Mitarbeiter gegen den Verbrauch (braucht Ist-Stunden)

**Behörden**
- ☐ Fristen der Bauordnung Berlin (Vollständigkeitsprüfung, Bearbeitungsfrist) als Rechner wie bei VOB/A – erst nach Prüfung gegen den Gesetzestext

🏁 **Meilenstein M13 „Lichterfelde“:** Baubesprechung, Bauherren-Jour-fixe und Kostenbericht lassen sich aus dem Plan heraus führen.

**Import, Takto und Signatur (Version 0.12.2)**

- MS-Project-Import übernimmt Termine, kritischen Weg und Kalender so, wie sie in der Datei stehen; mpp-Dateien mit Umlauten im Dateinamen lassen sich öffnen.
- „In Takto anlegen“ legt den Plan direkt als Projekt in Takto an (ab Takto 1.18), mit Gewerken aus allen Ebenen; wahlweise weiter mit Dateien.
- Erste Version, die signiert und von Apple geprüft ist.
- Noch nicht erprobt: die Übergabe von einem Mac an das echte Takto.

**Überarbeitung (Version 0.12.1)**

- Rückfragen („Ungespeicherte Änderungen verwerfen?“) warten in der Mac-App jetzt auf die Antwort; vorher lief die Aktion auch bei „Abbrechen“ weiter. Ob ein Plan ungespeichert ist, übersteht den Neustart.
- MS-Project-XML: Kosten je Einsatz und Beträge von Kostenressourcen stehen dort in Hundertsteln und wurden um den Faktor 100 falsch gelesen und geschrieben. Feste Kosten der Vorgänge werden jetzt mit ausgetauscht, ebenso Ressourcen an inaktiven Vorgängen und Sammelvorgängen. XML-Dateien aus 0.11.0 und 0.12.0 mit solchen Beträgen bitte neu exportieren.
- Arbeit rechnet mit Teiltagen; Meilensteine verursachen keine Arbeit. Ressourcennamen mit Komma („Müller, Hans“) bleiben ein Name.
- „Bau → Gewerke“ löscht Budget, Vergabe, Abrechnung und Prognose nicht mehr.
- Terminrisiko rechnet auch bei Plänen, die vom Endtermin rückwärts geplant sind. Entscheidungen mit negativem Puffer nennen den früheren spätesten Tag. Im Wochenplan zählen offene Zusagen der laufenden Woche nicht als gebrochen.
- Zoomgeste auf dem Trackpad, dunkle Darstellung der Berichtsdialoge.

**Bekannte Grenzen von M13 (Version 0.12.0)**
- Geprüft im Browser und mit automatischen Tests; nicht auf dem Mac und nicht an echten WBRE-Projekten. Die Excel-Exporte der neuen Dialoge sind nur zum Teil ausprobiert.
- Die Simulation nimmt unabhängige Vorgänge an und sagt nichts über Kosten; bei sehr großen Plänen bricht sie nach etwa 1,5 Sekunden ab und nennt die Zahl der Läufe.
- Richtwerte der Plan-Prüfung sind Faustregeln, keine Norm.
- Die neuen Kennzeichen (Entscheidung, witterungsabhängig, Schätzungen) und Listen (Zusagen, Kostenverfolgung, Honorar) stehen in der Plandatei; im MS-Project-Austausch gehen sie verloren.
- Berichtsdialoge aus M4/M5 sind im dunklen Erscheinungsbild noch hell.

---

## Nicht geplant

- **mpp-Dateien schreiben:** Das Format ist nicht offengelegt; der Austausch zurück an MS Project läuft über XML.
- **Project Server, Project Online, Portfolioverwaltung:** ersetzt durch SharePoint und Zusammenarbeit (M9).
- **VBA-Makros:** Was ihr damit automatisiert, kommt als feste Funktion oder über Claude (M10).
- **Formatierungen und Ansichten aus mpp-Dateien übernehmen:** Übernommen werden die Plandaten.
