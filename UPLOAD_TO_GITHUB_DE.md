# Hypex Launcher 1.0.0 bei GitHub hochladen

Diese ZIP enthält den **Quellcode**, nicht den fertigen Windows-Installer. Verwende weiterhin das bisherige Repository:

`hdbsbdbdbbddbdn/MInecraft-Launcher-Hypex-`

## A. Projektdateien hochladen

1. Öffne das Repository auf GitHub.
2. Entpacke `Hypex-Launcher-v1.0.0-FINAL-Source.zip` auf deinem PC.
3. Öffne den Ordner `MInecraft-Launcher-Hypex--main`.
4. Lade den Inhalt dieses Ordners in das Stammverzeichnis des GitHub-Repositories hoch. Wichtig: `electron`, `src`, `assets` und `.github` müssen direkt im Repository liegen.
5. Ersetze gleichnamige ältere Dateien und committe die Änderungen auf `main`.
6. Öffne **Actions**. Der Workflow **Build Hypex Launcher** prüft den Code und baut den Windows-Testinstaller.
7. Wenn der Lauf grün ist, lade unter **Artifacts** das Artefakt `Hypex-Launcher-Windows` herunter.

## B. Version 1.0.0 als Auto-Update veröffentlichen

1. Öffne im Repository den Bereich **Releases** und klicke **Draft a new release**.
2. Erstelle das Tag `v1.0.0` auf dem Branch `main`.
3. Trage als Release-Titel `Hypex Launcher 1.0.0` ein.
4. Veröffentliche die Release.
5. Der Workflow startet erneut und veröffentlicht den Windows-Installer und die Update-Metadaten.
6. Prüfe, dass im Release die Setup-Datei, `latest.yml` und eine passende `.blockmap` erscheinen.

Ein grüner Workflow nach einem normalen Push erzeugt nur ein Test-Artefakt. Er veröffentlicht kein Auto-Update. Erst der erfolgreiche **Release**-Workflow veröffentlicht die Update-Dateien.

## C. Bestehende Daten

Der Installer aktualisiert die Programmdateien. Instanzprofile, Spielstände, lokale Serverdateien, Clips und Screenshots liegen im separaten Hypex-Benutzerdatenordner. Trotzdem empfiehlt sich vor dem ersten Update eine Sicherung wichtiger Welten und Serverdaten.

## D. Spätere Änderungen

Für spätere Releases muss die Versionsnummer in `package.json` erhöht werden. Verwende für jede neue Version ein neues Tag, beispielsweise `v1.0.1`. Eine bereits veröffentlichte Versionsnummer darf nicht erneut verwendet werden.
