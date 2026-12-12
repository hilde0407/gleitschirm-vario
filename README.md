# Gleitschirm Vario für Amazfit-Uhren mit Zepp OS, Version 1.15.1

Änderungen 1.15.1:
- **Kartenabschnitt entfernt:** Die Kartenansicht war schon länger nicht mehr in der Seitenfolge (auf der Uhr zu langsam). Jetzt ist auch der Abschnitt „Karte für die Uhr“ aus den Einstellungen in der Zepp-App verschwunden, samt Kartenabruf im Handy-Dienst und dem Kartencode auf der Uhr (`lib/mapbuild.js`, `lib/mapdata.js`, `lib/mapstore.js`, `tests/map.mjs`). Früher geladene Kartenausschnitte werden beim nächsten Start in der Zepp-App und auf der Uhr gelöscht. Die Seite „Zum Start“ mit der geflogenen Spur bleibt.
- Nicht auf einer Uhr getestet.

Änderungen 1.15.0:
- **Automatik für Start und Landung (Einstellung „Automatik Start/Landung“, Standard: aus):** Mit Automatik heißt der große Knopf „AUTO“. Ein Tipp stellt die Uhr **scharf** (Seite „AUTOMATIK · BEREIT“); sie erkennt dann das Abheben selbst, beginnt die Aufzeichnung (Ton und Vibration) und springt in die Flugansicht. Nach der Landung endet die Aufzeichnung von selbst, wird gespeichert und ans Handy geschickt.
- **Vorlauf und Nachlauf (je 1–5 Minuten, Standard 2):** Die Zeit vor dem Abheben läuft scharf gestellt in einem Puffer mit und steht am Anfang der Aufzeichnung; nach dem Aufsetzen läuft die Aufzeichnung den Nachlauf lang weiter. So sind Start und Landung in der Auswertung zu sehen. Geht es im Nachlauf doch weiter (Toplandung, kurzer Stopp), bleibt es eine Aufzeichnung.
- **Erkennung (`lib/flightstate.js`, dieselbe wie im Flugbuch am Handy):** Abheben = mindestens 6 s schneller als 3,3 m/s über Grund und gut 30 m weit gekommen, oder (Starkwind) 15 m Höhenänderung in 10 s. Landung = 30 s lang kein Tempo, höchstens 25 m Weg je 10 s und die Höhe bleibt in einem Band von 6 m. Die Starthöhe („Höhe zum Start“) stammt vom Boden kurz vor dem Abheben.
- Scharf gestellt: „Jetzt starten“ beginnt sofort (mit Vorlauf), „Abbrechen“ entschärft. Im Flug bleibt „Beenden“ wie bisher; auf der Start-Seite steht „Automatik aktiv“ bzw. „Gelandet · Ende mm:ss“.
- Grenzen: Die App muss geöffnet bleiben (im Hintergrund kein GPS). Erst am Startplatz scharf stellen – Fahren in Auto oder Bahn sieht für das GPS wie Fliegen aus. Wer bei starkem Wind minutenlang auf der Stelle steht (höchstens 25 m Weg, Höhe im 6-m-Band), sollte den Nachlauf auf 5 Minuten stellen oder von Hand beenden.
- Tests: `tests/flightstate.mjs` mit künstlichen Flügen aus `tests/flightsim.mjs` (Abgleiter, Thermik mit Nullschieber, Starkwindstart, im Wind geparkt, Toplandung, Aufstieg zu Fuß, GPS-Sprünge, Takt 1–3 s); die Vorschau prüft den Ablauf scharf → Abheben → Ende.
- Nicht auf einer Uhr und nicht im Flug getestet: die gesamte Automatik.

Änderungen 1.14.0:
- **Neues Design „Aufwind“:** schwarzer Grund (auf AMOLED am besten lesbar und sparsam), Himmelblau für Überschriften, Bernstein als Akzent, Grün für Steigen – abgestimmt auf das Flugbuch. Farben in `lib/theme.js`.
- **Flugansicht:** Höhe und Steigen bleiben die größten Zahlen. Neu am Rand links und rechts die **Vario-Anzeige aus Punkten**: je 0,5 m/s ein Punkt, nach oben grün (Steigen), nach unten blau (Sinken), bis 3,5 m/s; Bernstein-Strich als Nullmarke. Die Statuszeile zeigt die Aufzeichnungszeit („REC 12:34“) statt der Punktzahl. Bei Warnung wird der Grund gelb bzw. rot und **alle Schrift weiß** (Grün/Rot wären dort schlecht lesbar).
- **Start/Stop:** runder START-Knopf mit farbigem Rand (grau = noch nicht bereit, grün = bereit), darüber ein kleiner Gleitschirm; „Beenden“ und „Wirklich beenden“ als zwei Knöpfe übereinander (Umfärben eines Knopfes ist auf der Uhr unzuverlässig).
- **Übrige Seiten:** einheitlicher Kopf (blaues Wort, Bernstein-Strich), Statistik als Tabelle mit Beschriftung links und Wert rechts, Höhenverlauf in Blau, Seitenanzeige unten mit länglichem blauem Punkt. Kleinste Schrift jetzt 23–24 statt 20–22.
- **Warnungen auf Nebenseiten:** statt die ganze Seite einzufärben, erscheint oben ein rotes bzw. gelbes Band mit dem Warntext; der Seitenkopf weicht so lange. So bleiben farbige Werte lesbar.
- **Bildschirm im Flug an (Einstellung, Standard: an):** Während der Aufzeichnung bleibt die Anzeige dauerhaft hell. „aus“: Die Uhr schaltet wie gewohnt ab und zeigt die App beim Aufwecken wieder. Vor dem Start bleibt die Anzeige immer an. Nicht auf der Uhr geprüft: ob Aufzeichnung und Töne bei abgeschaltetem Bildschirm weiterlaufen – im Zweifel „an“ lassen.
- **Alle runden und eckigen Zepp-OS-Uhren:** `app.json` nennt keine einzelnen Geräte mehr, sondern die Bildschirmformen rund und eckig (`"platforms": [{"st": "r", "dw": 466}, {"st": "s", "dw": 466}]`, wie in den Vorlagen des Zepp-Werkzeugs). Damit läuft die App auf den Uhren der aktuellen Generation (Zepp OS 6: Balance 3, Balance Ultra und die darauf aktualisierten Modelle) und der davor (Zepp OS 5: Balance 2, T-Rex 3/3 Pro, Active 2 rund und eckig, Bip 6 …) sowie auf älteren ab API_LEVEL 3.0. Runde Bildschirme: 480 und 466 Bildpunkte; eckige: 390 × 450. Das Layout ist für 466 × 466 entworfen, wird auf die Breite skaliert und sitzt bei eckigen Uhren senkrecht in der Mitte (`lib/ui.js`); der Grund füllt den ganzen Bildschirm, die Statusleiste eckiger Uhren wird ausgeblendet. Neue Berechtigung `data:os.device.info` (Bildschirmgröße lesen).
- **Ressourcen:** `assets/default.r` (rund) und `assets/default.s` (eckig) mit App-Symbol und `glider.png`; Töne weiter in `assets/raw`. Beim Bauen bzw. in der Vorschau des Zepp-Werkzeugs die eigene Uhr aus der Geräteliste wählen.
- **Vorschau ohne Uhr:** `tools/vorschau/` baut die Seiten mit Nachbauten der Zepp-Module und gibt jede Ansicht als Bild aus (zugleich Rauchtest, prüft auch die Bildschirm-Einstellung). Die Schrift weicht von der Uhr ab.
- Nicht auf einer Uhr getestet: das gesamte neue Design, die Punkte-Anzeige (Ein-/Ausblenden von Flächen), das Bild auf der Startseite und der Bau mit den neuen Zielen.

Änderungen 1.13.0:
- **Luftraumwarnung über das Flugbuch:** Während der Aufzeichnung fragt die Uhr etwa alle 15 s (bei Warnung alle 8 s, ohne Lufträume in der Nähe jede Minute) über das Handy das Flugbuch (ab 1.28.0, `GET /air`), ob Position und Höhe in oder nahe an einem dort geladenen Luftraum liegen. Gelb „Luftraum nah“ (unter 500 m zum Rand oder unter 100 m unter der Untergrenze), rot „LUFTRAUM!“ (im Luftraum); die Warnzeile wechselt zwischen Meldung und Name. Alarmton und Vibration nur in den ersten 20 s je Luftraum, danach nur Anzeige. „LR ✓“ in der Statuszeile zeigt, dass die Prüfung läuft. Eigene Alarme (Höhengrenze, zu tief, starkes Sinken) gehen bei gleicher Stufe vor. Ohne Kopplungs-Code, ohne Handy oder ohne geladene Lufträume passiert nichts (seltene Nachfrage, kein Fehlertext). Abschaltbar in den Einstellungen der Uhr („Luftraumwarnung (Flugbuch)“).
- Neue Logik in `lib/alerts.js` (`airState`, `withAir`, `airWait`, `shortAir`) und `lib/direct.js` (`airFromFlugbuch`), Test `tests/alerts.mjs`.

Änderungen 1.12.1:
- **START-Knopf wird grün (Fehler behoben):** Die Farbe eines vorhandenen Knopfes ließ sich auf der Uhr nicht umstellen (der Text „Bereit“ wurde grün, der Knopf blieb grau). Jetzt liegen ein grauer und ein grüner Knopf übereinander, je nach Zustand ist einer sichtbar.

Änderungen 1.12.0:
- **Bereit-Ton:** Sobald der START-Knopf grün wird, spielt die Uhr einmal einen aufsteigenden Dreiklang mit langem Schlusston (assets/raw/ready.mp3) und vibriert kurz, auf jeder Seite, nicht während der Aufzeichnung. Er zeigt zugleich, dass der Ton funktioniert und die Variotöne hörbar sind. Höchstens alle 20 s, nur bei eingeschaltetem Ton (Vibration bei eingeschalteter Vibration).

Änderungen 1.11.0:
- **START nur, wenn alles sicher ist:** Der Knopf wird erst grün, wenn das GPS stabil ist (8 s durchgehend), der Höhensensor läuft und die Höhe kalibriert ist (oder die automatische Kalibrierung ausgeschaltet ist). Bis dahin ist er grau und START gesperrt; unter dem Knopf steht der Grund („Warte auf GPS ...“, „GPS stabil in 5 s“, „Höhe wird kalibriert“, „Bitte ruhig stehen“, „Höhe nicht kalibriert“). Notstart: dreimal innerhalb von 5 s auf den grauen Knopf tippen.
- **GPS-Fehler behoben:** Die Position wird zusätzlich im Takt abgefragt (das Ereignis kam im Stand zu selten, der Knopf wurde deshalb nie grün). Neuer Versuch der Kalibrierung alle 20 s statt 60 s.

Änderungen 1.10.0:
- **Wind und Ampel vom Flugbuch:** Mit Kopplungs-Code liefert das Flugbuch zu den Plätzen auch Wind, Böen, Richtung und die Ampel nach den persönlichen Windgrenzen (Mehr › Windgrenzen im Flugbuch). Der Empfänger im Flugbuch holt den Wind selbst bei Open-Meteo (10 Minuten gemerkt), auch bei geschlossener App. Gelingt das nicht, fragt die Uhr den Wind wie bisher selbst ab (Ampel dann nach „Standard“).

Änderungen 1.9.0:
- **Startplätze aus dem Flugbuch:** Ist der Kopplungs-Code eingetragen, holt die Zepp-App die Plätze der Umgebung über die Direktverbindung (GET /sites) aus der Platzliste des Flugbuchs: mit Startrichtung, Höhe und Favoriten zuerst. Ohne Flugbuch oder ohne Treffer weiter OpenStreetMap; die Überschrift zeigt „Flugbuch-Plätze“.
- **Kalibrierung:** Die Platzhöhe kommt zuerst aus dem Flugbuch (Platz höchstens 200 m entfernt), dann OSM, dann Geländehöhe.

Änderungen 1.8.2:
- **Startplätze, Abruf robuster:** dritter Platzserver; je Server erst POST, dann GET; zweiter Durchgang nur bei Überlastung; insgesamt höchstens rund 40 Sekunden.
- **Fehlersuche:** Scheitert der Platzserver, steht unter der Überschrift die genaue Antwort (z. B. „Antwort: HTTP 429“, „Antwort: keine Antwort“). Der Wind am Standort wird trotzdem geladen („Platzserver gestört“, „· Wind geladen“) und in der Flugansicht gezeigt.
- Überschrift kürzer, damit sie nicht mehr abgeschnitten wird.

Änderungen 1.8.1:
- **START-Knopf zeigt das GPS:** Der Knopf ist grau, solange das GPS nicht stabil ist („Warte auf GPS ...“ bzw. „GPS wird stabil ...“), und wird grün („Bereit“), sobald seit mindestens 8 Sekunden durchgehend Positionen kommen. Geht das GPS verloren, wird er wieder grau. Starten lässt sich auch mit grauem Knopf (Höhe und Vario kommen vom Barometer), die Spur beginnt dann erst mit dem ersten Fix.

Änderungen 1.8.0 (neue Bedienung):
- **Seite 1 „Start“:** ein großer START-Knopf, darunter „Einstellungen“. Nach START springt die Uhr von selbst in die Flugansicht.
- **Seite 2 „Flug“:** Höhe, Steigen/Sinken (Zahl und Balken), Geschwindigkeit und groß der Wind mit Richtung („Wind SW 14 km/h“, darunter die Quelle: aus der Flugspur gemessen oder laut Wettermodell). Keine Knöpfe mehr auf dieser Seite.
- **Beenden:** nur auf Seite 1, also nach Zurückwischen. Dort zeigt die Uhr die Flugzeit und den Knopf „Beenden“; der zweite Tipper („Wirklich beenden“) zählt frühestens nach 1 Sekunde und höchstens 5 Sekunden lang. Ein schneller Doppeltipper beendet nichts.
- **Kartenansicht entfernt** (war auf der Uhr zu langsam); auch der Karten-Abgleich beim Start entfällt. „Zurück zum Start“ (Spur mit Richtungspfeil) bleibt. Seitenfolge: Start, Flug, Position, Zurück zum Start, Statistik, Startplätze.
- **Startplätze:** Abfragen beim Platzserver laufen jetzt nacheinander und mit zweitem Versuch (vorher konnten Plätze und Höhen-Kalibrierung gleichzeitig anfragen und abgewiesen werden). Statt „Abruf fehlgeschlagen“ nennt die Uhr den Grund: „Platzserver antwortet nicht“, „Handy nicht erreichbar“, „Zepp-App neu starten“ oder „Fehler …“ mit Kennung.
- Auf der Uhr noch nicht getestet.

Änderungen 1.7.0:
- **Direkt ans Flugbuch (gleiches Handy):** Der Handy-Dienst schickt den Flug zuerst an die Flugbuch-App auf demselben Handy (`http://127.0.0.1:47816/flight`, Kopf `X-Flugbuch-Key` mit dem Kopplungs-Code). Einrichten: im Flugbuch (ab 1.20.0) Mehr › Uhr koppeln, Code ablesen; in der Zepp-App in den Einstellungen dieser App unter „Direkt ans Flugbuch“ eintragen, „Verbindung testen“.
- **Ersatzweg:** Ist das Flugbuch nicht erreichbar, geht der Flug an „Meine Touren“, falls dort angemeldet; sonst meldet die Uhr „Flugbuch am Handy öffnen“ und behält ihn im Ausgang. Ein falscher Code wird gemeldet („Kopplungs-Code falsch“) und nicht still umgeleitet. Ohne Code bleibt alles wie bisher.
- Neu: `lib/direct.js`, Test `tests/direct.mjs` (Logik; mit Adresse und Ordner als Argument auch gegen den echten Empfänger `WatchServer.java` der Flugbuch-App – so geprüft).
- Nicht auf Geräten getestet: ob die Zepp-App Anfragen an `http://127.0.0.1` zulässt, zeigt erst „Verbindung testen“.

Änderungen 1.6.0:
- **Automatische Höhen-Kalibrierung:** Nach dem Start der App holt die Uhr einmal über das Handy die Höhe ihres Standorts und setzt das QNH danach. Steht in höchstens 200 m Entfernung ein Startplatz mit Höhenangabe (OpenStreetMap), gilt dessen Höhe; sonst die Geländehöhe aus dem Höhenmodell von Open-Meteo (Raster etwa 90 m, in steilem Gelände etwa 10 bis 30 m ungenau). Im Cockpit steht danach 20 Sekunden lang zum Beispiel „Kal. 1140 m Buchenberg“ oder „Kal. 1127 m Gelände“.
- **Bedingungen:** nur im Stand (unter 6 km/h, GPS seit mindestens 8 Sekunden), nie während der Aufzeichnung, höchstens drei Versuche im Abstand von einer Minute. Ohne Handy oder Internet bleibt alles wie bisher. Abschaltbar in den Einstellungen der Uhr („Höhe automatisch kalibrieren“). Wer danach von Hand kalibriert, behält seinen Wert bis zum nächsten Start der App.
- **Wichtig:** Die App also am Startplatz am Boden starten, nicht erst in der Luft. Auf der Uhr noch nicht getestet.
- Später geplant: Platzhöhe aus ParaglidingEarth, sobald der Dienst wieder erreichbar ist.

Änderungen 1.5.0:
- **Cockpit:** Steigen und Sinken zusätzlich als Balken links und rechts der Vario-Zahl (wächst nach oben grün, nach unten rot, volle Länge bei 4 m/s). In der Zeile unter dem Vario steht neben der Geschwindigkeit der **Wind**: „Wind SW 14“ ist aus der Flugspur gemessen (braucht etwa einen Vollkreis; gilt 10 Minuten), „Wind* SW 14“ kommt aus dem Wettermodell für den Standort (vom Handy, höchstens eine Stunde alt).
- **Neue Seite 6 „Startplätze“:** die bis zu vier nächsten Startplätze im Umkreis von 25 km mit Entfernung, Richtung dorthin, Startrichtung und aktuellem Wind (Mittel-Böen in km/h). Der Name ist grün (gut), gelb (Vorsicht), rot (ungünstig) oder grau (dunkel), nach denselben Regeln wie die Ampel der Flugbuch-App (Stufe „Standard“). Lädt beim Öffnen der Seite und mit „Laden“; braucht die Bluetooth-Verbindung zum Handy und dort Internet.
- **Datenquellen:** Plätze aus OpenStreetMap (© OpenStreetMap-Mitwirkende, ODbL; `sport=free_flying`), Wind von Open-Meteo. OpenStreetMap kennt nicht jeden Startplatz und nicht überall die Startrichtung; ohne Startrichtung bewertet die Ampel nur Windstärke und Niederschlag. Keine Flugfreigabe.
- Neu: `lib/wind.js`, `lib/sites.js`, Tests `tests/wind.mjs`, `tests/sites.mjs`. Auf der Uhr noch nicht getestet (siehe unten „Beim ersten Test“).

### Beim ersten Test von 1.5.0 auf der Uhr prüfen
- Cockpit: Erscheinen die zwei Balken neben dem Vario und bewegen sie sich beim Heben/Senken der Uhr?
- Passt die Zeile „m/s   32 km/h   Wind SW 14“ in die Breite?
- Seite 6: Kommt nach „Laden“ die Liste (Handy verbunden, Internet an)? Steht sonst „Handy nicht erreichbar“ oder „Abruf fehlgeschlagen“?

Änderungen 1.4.0: Pflicht-Kalibrierung beim Start entfernt (App startet im Cockpit), Kalibrierung freiwillig in den Einstellungen. Die GTR-4-Ziele bleiben im Projekt, werden aber nicht mehr weiterentwickelt.

## Funktionen
- Höhe (MSL) permanent aus dem Barometer, kalibrierbar über QNH oder bekannte Starthöhe
- Vario (Steigen/Sinken in m/s) mit Alpha-Beta-Filter, Bodengeschwindigkeit aus GPS
- Vario-Töne: Steigen = Piepen, höher und schneller je stärker; Sinken (ab -2 m/s) = tiefer Dauerton
- Warnungen: Obergrenze, Untergrenze, starkes Sinken. Display färbt sich gelb/rot, Alarmton + Vibration
- Flugaufzeichnung als GPX (alle 2 s, Teildateien à 500 Punkte, auf der Uhr unter data/)
- Display bleibt an; Wischen nach rechts (App beenden) ist während der Aufzeichnung gesperrt
- STOP braucht zwei Tipper (Schutz vor Fehlbedienung)

## Kalibrierung (freiwillig)
Die App startet direkt im Cockpit, es gibt keine Pflicht-Kalibrierung mehr. Die Höhe kommt aus dem Barometer mit dem zuletzt gespeicherten QNH. Kalibrieren geht in den Einstellungen (Seite 1 → Zahnrad): „Jetzt kalibrieren“ setzt das QNH so, dass die aktuelle Höhe der eingestellten Ziel-Höhe entspricht; „Mit GPS kalibrieren“ öffnet die Kalibrierseite mit Barometer-, GPS- und Soll-Höhe (-10/+10, -1/+1, GPS übernehmen). Eine bekannte Startplatzhöhe ist genauer als die GPS-Höhe (oft 10 bis 30 m Abweichung).

## Vorgeladene Karte (Seite 5)
Die Karte wird zu Hause mit Internet vorbereitet und läuft auf der Uhr ohne Netz.
1. In der Zepp-App die Einstellungen der Gleitschirm-Vario-App öffnen, Abschnitt „Karte für die Uhr“: Ort (z. B. „Buchenberg Pfronten“) oder Koordinaten („47.608, 10.81“) und Radius (3, 5, 8 oder 12 km) eintragen, „Karte laden“ tippen. Das Handy holt Straßen, Wege, Wald, Wasser, Lifte und Gipfel von OpenStreetMap und baut daraus eine kompakte Vektorkarte (etwa 100 KB). Bis zu 4 Gebiete werden gespeichert.
2. Die Uhren-App gleicht beim Start nach etwa 15 Sekunden (nicht während der Aufzeichnung) mit dem Handy ab und lädt neue Karten per Bluetooth. Auf Seite 5 geht das auch mit „Karte laden“.
3. Seite 5 (nach links wischen, hinter der Statistik): Karte mit Norden oben, zentriert auf deine Position, mit Spur (grün), Kurs, Maßstab und Zoom (+/-, 4/8/16/32 m je Bildpunkt). Liegt deine Position in einem Gebiet, wird dieses gewählt, sonst das zuletzt geladene.
Hinweis: Je größer der Radius, desto weniger Klassen werden abgefragt (ab 8 km ohne Wald, ab 12 km nur Hauptwege, Straßen und Pfade ausgenommen), sonst läuft der Kartenserver in seine Zeitgrenze. Für viele Details lieber 3 oder 5 km wählen.
Grenzen: Vektorkarte ohne Höhenlinien und ohne Beschriftung (außer Gebietsname); sehr dichte Gebiete werden vereinfacht, damit die Datei klein bleibt. Kartendaten © OpenStreetMap-Mitwirkende (ODbL).

## Bauen und installieren
1. In app.json die appId durch deine eigene ersetzen (wie im glucose-watch-Projekt).
2. Im Projektordner einmal `npm install` (holt `@zeppos/zml`, ohne das bricht der Build mit „Module @zeppos/zml/base-app could not be resolved“ ab), dann `zeus preview` bzw. `zeus build`, per QR-Code auf die Uhr installieren.
3. Falls `zeus` bei "platforms" meckert: den platforms-Block aus deinem funktionierenden Projekt übernehmen
   und deviceSource 7930112 / 7930113 / 7864577 (GTR 4) eintragen.

## Vor dem ersten Flug am Boden testen
- Töne: Mit der Uhr schnell nach oben/unten bewegen (Treppe) und prüfen, ob Piepen/Sinkton kommen.
- Kalibrieren: Einstellungen > Ziel-Höhe = bekannte Höhe am Startplatz > "Jetzt kalibrieren".
- Warnungen: Obergrenze testweise knapp über die aktuelle Höhe stellen.
- Einstellungsseite: Prüfen, ob sich die Liste scrollen lässt.

## Wichtig
Dieses Programm ist ein Zusatzgerät und kein zugelassenes Flugnavigationsgerät. Der Barometer driftet
mit Wetter/Temperatur und die Uhr-Lautsprecher sind leise (Wind, Helm). Nie als einziges Instrument verwenden.

## Ansichten (Wischen)

Nach links wischen = nächste Seite, nach rechts = zurück. Auf Seite 1 beendet Rechtswischen die App, aber nur ohne laufende Aufzeichnung. Warnungen erscheinen auf jeder Seite (Banner oben, Rotfärbung des Hintergrunds, Ton und Vibration laufen weiter).

1. **Cockpit:** Höhe, Vario, Geschwindigkeit, REC/STOP, Einstellungen
2. **Position:** Koordinaten, Kurs über Grund, Entfernung und Richtung zum Startpunkt, Höhe zum Start
3. **Track:** Spur des Flugs im ganzen runden Display, Steigen grün, Sinken rot, Start grau, aktuelle Position gelb
4. **Statistik:** Flugzeit, Maximalhöhe, Höhengewinn, bestes Steigen/Sinken, Höhenprofil
5. **Karte:** vorgeladene Karte (siehe oben)
6. **Startplätze:** nächste Startplätze mit Wind und Ampel (über das Handy)

Der Startpunkt ist die Position beim Druck auf REC. Seiten 3 und 4 zeigen nur Daten ab REC.

### Beim ersten Test auf der Uhr prüfen
- Wechseln die Seiten sauber (Sichtbarkeit der Elemente)? Falls Elemente stehen bleiben, meldet es mir.
- Zeichnen Track und Profil (Zeichenfläche)? Sonst steht dort "Karte nicht verfügbar".
- Kurs erscheint erst nach etwa 8 m Bewegung.

Technik: Beim Wischen wird die alte Seite gelöscht und die neue neu aufgebaut. Nur ausblenden reicht auf der Uhr nicht, ausgeblendete Elemente blockieren sonst Berührungen (z.B. den Einst.-Knopf) und Zeichenflächen bleiben sichtbar.

## Upload zu „Meine Touren“ (Version 1.1)

Nach dem Beenden der Aufzeichnung (zweimal STOP tippen) schickt die Uhr den Flug über die Zepp-App auf dem Handy an den eigenen Server „Meine Touren“ (Sportart *Gleitschirm*). Von dort holt ihn die Android-App Flugbuch.

- **Einrichten:** In der Zepp-App beim Eintrag „Gleitschirm Vario“ → Einstellungen: Adresse von Meine Touren, Name und Passwort eintragen, „Anmelden“. Das Passwort wird nicht gespeichert, nur der Sitzungsschlüssel. Ein Konto mit Schreibrechten ist nötig.
- **Ablauf:** Die Teildateien (`flug_…_p01.gpx` …) werden auf der Uhr zu einem GPX zusammengesetzt, in Teilen zu 4000 Zeichen per Bluetooth an den Side-Service gesendet, dort auf Länge und Prüfsumme geprüft und hochgeladen. Erst wenn der Server den Flug bestätigt hat, werden die Dateien auf der Uhr gelöscht. Ohne Verbindung bleibt alles gespeichert; beim nächsten Start der App (nach 8 s) und nach jedem weiteren Flug wird erneut versucht. Doppelte Uploads erkennt Meine Touren selbst.
- **Statuszeile im Cockpit:** „Sende …“, „Flug gesendet ✓“ oder „Senden: <Grund> – bleibt auf der Uhr“.
- **Bauen:** Einmal `npm install` im Projektordner (holt `@zeppos/zml`), dann wie gewohnt mit `zeus build`/`zeus preview`. Neu sind `app.js`, `app-side/`, `setting/`, `lib/mtapi.js`, `lib/server.js`, `lib/transfer.js`, `lib/outbox.js`.
- Die Logik (`lib/mtapi.js`, `lib/transfer.js`) ist aus der Touren-App übernommen und wurde gegen einen echten Meine-Touren-Server getestet (Anmeldung, Übertragung in Teilen, Upload, Doppelterkennung, Sportart *paraglide*).
