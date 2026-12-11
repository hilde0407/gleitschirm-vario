# Hinweise für die Weiterentwicklung (Gleitschirm Vario, Zepp OS)

- Antworten und Texte auf Deutsch, kurz. Zielgerät: Amazfit Balance 2 (GTR 4 wird nicht mehr verfolgt).
- **Version bei jeder Änderung erhöhen:** `app.json` (`version.code` +1, `version.name`), `package.json`, Kopfzeile und Abschnitt „Änderungen x.y.z“ oben in `README.md`. Außerdem im Flugbuch-Repository (hilde0407/gleitschirm-flug) `UHR_VERSION` in `handbuch/build.py` und die Angabe in dessen `CLAUDE.md` anpassen und die Neuerung im Handbuch beschreiben.
- Reine Logik liegt in `lib/` ohne Zepp-Importe und wird unter Node getestet: `node --no-warnings tests/<name>.mjs` (alerts, direct, sites, wind, map; `upload.mjs` braucht einen lokalen Meine-Touren-Testserver).
- Die Uhr spricht über den Handy-Dienst (`app-side/`) mit dem Flugbuch auf demselben Handy (127.0.0.1:47816, Kopf `X-Flugbuch-Key`): Flüge senden, Startplätze mit Wind, Luftraumwarnung. Der Empfänger ist `WatchServer.java` im Flugbuch.
- Ausliefern: Projektordner ohne `node_modules` als `Gleitschirm-Vario-<Version>.zip` an den Nutzer senden; er baut und installiert mit dem Zepp-Werkzeug.
- Commit-Nachrichten enden mit den Co-Authored-By- und Claude-Session-Zeilen aus der Sitzung.
