# Hypex Launcher 0.4.7 bei GitHub hochladen

Diese ZIP ist der **Quellcode**, nicht der fertige Windows-Installer.

## A. Projektdateien hochladen

1. Öffne dein Repository `hdbsbdbdbbddbdn/MInecraft-Launcher-Hypex-` auf GitHub.
2. Entpacke `Hypex-Launcher-v0.4.7-Source.zip` auf deinem PC.
3. Öffne im entpackten Ordner den Unterordner `MInecraft-Launcher-Hypex--main`.
4. Lade den Inhalt dieses Ordners in das Stammverzeichnis deines GitHub-Repositories hoch. Dazu gehören auch die Ordner `.github`, `assets`, `electron` und `src`.
5. Ersetze die gleichnamigen alten Dateien. Die Ordnerstruktur muss im Repository genau so aussehen:

```text
.github/workflows/build.yml
assets/hypex.ico
assets/hypex.png
electron/main.js
electron/preload.cjs
src/index.html
src/renderer.js
src/styles.css
package.json
server.mjs
```

6. Schreibe als Commit-Nachricht z. B. `Hypex Launcher 0.4.7` und bestätige den Commit auf `main`.
7. Unter **Actions** startet `Build Hypex Launcher` automatisch. Ein grüner Lauf erzeugt ein Test-Artefakt, veröffentlicht aber noch kein Update.

## B. Version 0.4.7 als Auto-Update veröffentlichen

1. Öffne **Releases** und klicke **Draft a new release**.
2. Erstelle ein neues Tag `v0.4.7` auf dem Branch `main`.
3. Als Release-Titel `Hypex Launcher 0.4.7` eintragen.
4. Release veröffentlichen.
5. Der Workflow läuft erneut und veröffentlicht den Windows-Installer sowie die Update-Metadaten. Im Release sollten u. a. `Hypex-Launcher-Setup-0.4.7-x64.exe`, `latest.yml` und eine `.blockmap`-Datei erscheinen.
6. Erst wenn diese Dateien im Release vorhanden sind und der Release-Workflow grün ist, kann der Auto-Updater die Version 0.4.7 an installierte Launcher ausliefern.

Der Workflow verwendet `secrets.GITHUB_TOKEN` mit `contents: write`. Es muss dafür kein persönlicher Token direkt in den Quellcode eingetragen werden.

## C. Hinweis zu bestehenden Daten

Der Updater ersetzt Programmdateien. Instanzprofile, Spielstände, lokale Serverdateien, Clips und Screenshots werden in separaten Benutzerordnern gespeichert und sollen deshalb erhalten bleiben. Während des Tests empfiehlt sich trotzdem eine Sicherung wichtiger Welten.


## Version 0.4.7 – Spielsteuerung und Sprachen

- In der Übersicht und auf der Instanzseite gibt es jetzt „Spiel stoppen“. Die Funktion versucht, nur den von Hypex gestarteten Minecraft-Prozess anhand des isolierten Spielordners zu beenden.
- Unter Einstellungen → Sprache kann Deutsch, English oder Français gewählt werden. Die Auswahl wird in den lokalen Launcher-Einstellungen gespeichert.
- Nach dem Hochladen der Source-Dateien den Commit auf `main` erstellen. Für einen Update-Release den Tag `v0.4.7` veröffentlichen.
- Vor dem Release muss der Windows-Build in GitHub Actions erfolgreich sein. Den tatsächlichen Stop-Vorgang bitte anschließend auf Windows mit einer gestarteten Minecraft-Instanz testen.
