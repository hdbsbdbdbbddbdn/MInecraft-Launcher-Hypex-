# Hypex Launcher 1.0.0

Abschließende stabile Basisversion des Hypex Launchers für **Windows 10/11, 64-Bit**. Das Projekt verwendet Electron und `eml-lib` für die Minecraft-Java-Integration.

## Enthaltene Funktionen

- Microsoft-Anmeldung über das Authentifizierungsfenster der verwendeten Launcher-Bibliothek.
- Minecraft-Java-Instanzen mit eigenem Namen, Minecraft-Version und Vanilla- oder Fabric-Auswahl.
- Getrennte Instanzordner und gespeicherte Einstellungen. Der Launcher verwendet den von EML Lib aufgelösten Instanz-Spielordner.
- Modrinth-Suche und Verwaltung von Fabric-Mods, Ressourcenpaketen und Shadern innerhalb der jeweiligen Instanz.
- Import eigener `.jar`-Mods und `.zip`-Ressourcenpakete/Shaderpacks. Modrinth-Downloads werden auf verfügbare Prüfsummen und Dateigröße geprüft.
- RAM-Einstellung, gespeicherte Instanzauswahl und Schaltfläche zum Stoppen des von Hypex gestarteten Minecraft-Prozesses.
- Skin-Studio mit Spielersuche, PNG-Import, 64×64-Pixel-Editor, drehbarer 3D-Vorschau sowie PNG-Export. Das Übernehmen eines Skins wird auf der offiziellen Minecraft-Profilseite bestätigt.
- Texture Pack Studio mit 2D-Pixel-Editor, begrenzter Vorlagenauswahl, PNG-Import/Export, lokalem Speichern und Installation in einer ausgewählten Instanz.
- Lokaler Server-Manager für einen offiziellen Vanilla-Java-Server: Download, Start/Stop/Neustart, Konsole und grundlegende `server.properties`-Einstellungen.
- Replay Studio mit Bildschirm-Puffer, Instant Replay, manuellem Clip, Screenshot und lokaler Medienbibliothek.
- Start der offiziellen Minecraft-for-Windows-App für Bedrock über das Windows-Protokoll `minecraft://`.
- Automatische Update-Prüfung für installierte Windows-Versionen über öffentliche GitHub-Releases.
- Präsenz-Anzeige und lokales Admin-/Rollensystem.
- Sprachwahl Deutsch, English und Français. Einige dynamische Meldungen und einzelne Bereiche können weiterhin deutsch bleiben.

## Wichtige Grenzen

Die Versionsnummer 1.0.0 bezeichnet den Abschluss dieser vorhandenen Launcher-Basis. Sie bedeutet **nicht**, dass jede zuvor diskutierte Erweiterung bereits eingebaut ist.

- **Kein Ingame-HUD-Editor:** Es ist kein Fabric-Mod enthalten, der das Minecraft-Scoreboard oder ein HUD im laufenden Spiel verschieben und skalieren kann.
- **Kein vollständiger 3D-Texture-Editor:** Das Texture Pack Studio bearbeitet PNG-Dateien in 2D. Die Vorlagenliste ist begrenzt; ein vollständiger, versionsabhängiger Katalog aller Blöcke, Items und Mobs sowie eine echte 3D-Modellvorschau sind nicht enthalten.
- **Server-Manager:** Es wird ein einzelner lokaler Vanilla-Java-Server verwaltet. Fabric-/Paper-Server und mehrere parallele Server werden nicht verwaltet.
- **Replay Studio:** Die Aufnahme erfasst den ausgewählten Bildschirm ohne System- oder Mikrofonton. Der Puffer muss nach dem Launcherstart manuell gestartet werden.
- **Bedrock:** Hypex startet die offizielle Windows-App. Microsoft-/Xbox-Anmeldung und Lizenzprüfung bleiben vollständig bei der offiziellen App.
- **Soziale Funktionen:** Cloud-Profile, Freundschaftsanfragen, Chat, Voice-Calls und ein gemeinsames Creator-System sind nicht enthalten.
- **Admin-Rechte:** Die Alpha-Regel vergibt lokale Admin-Rechte an ein verifiziertes Minecraft-Konto, dessen Name mit kleingeschriebenem `j` beginnt. Das ist keine sichere Grundlage für ein öffentliches, serverseitig geschütztes Rechtesystem. Lokale Rollen werden nur auf diesem PC gespeichert.
- Unterstützte Client-Loader sind Vanilla und Fabric. Forge, NeoForge und Quilt sind nicht integriert.

## Voraussetzungen

- Windows 10 oder Windows 11, 64-Bit.
- Für die Entwicklung: Node.js 22 und npm.
- Für Minecraft Java: Ein gültiges Microsoft-/Minecraft-Konto. Die benötigte Java-Laufzeit muss vorhanden sein oder von der verwendeten Launcher-Bibliothek bereitgestellt werden.
- Für den lokalen Server: Eine passende Java-Installation. Die Minecraft-EULA muss vor dem ersten Start ausdrücklich bestätigt werden.

## Lokal starten und prüfen

```bash
npm install
npm run check
npm run dev
```

`npm run check` prüft die JavaScript-Syntax, die vorhandenen Projektdateien, die im Renderer verwendeten HTML-Elemente, die freigegebenen Preload-API-Funktionen und die GitHub-Release-Konfiguration.

## Windows-Testbuild mit GitHub Actions

1. Den Inhalt dieses Ordners in das Stammverzeichnis des bisherigen Repositories `hdbsbdbdbbddbdn/MInecraft-Launcher-Hypex-` hochladen. Nicht den übergeordneten ZIP-Ordner als Unterordner einfügen.
2. Die Dateien committen und den Tab **Actions** öffnen.
3. **Build Hypex Launcher** starten oder den automatischen Lauf nach einem Push abwarten.
4. Bei einem grünen Lauf den Bereich **Artifacts** öffnen und `Hypex-Launcher-Windows` herunterladen.

Ein grüner Lauf auf `main` erzeugt einen Testbuild. Er veröffentlicht noch kein Update für bestehende Installationen.

## 1.0.0 als GitHub-Release mit Auto-Updates veröffentlichen

1. Prüfen, dass `package.json` die Version `1.0.0` enthält und die Dateien im bisherigen Repository liegen.
2. Unter **Releases → Draft a new release** ein Tag `v1.0.0` anlegen.
3. Als Titel `Hypex Launcher 1.0.0` eintragen und die Release veröffentlichen.
4. Der Release-Workflow erstellt und veröffentlicht den Windows-Installer sowie die Update-Dateien.
5. Im Release müssen mindestens die Setup-Datei, `latest.yml` und die zugehörige `.blockmap` vorhanden sein. Erst dann können installierte ältere Hypex-Versionen das Update erhalten.

Der Workflow verwendet `GITHUB_TOKEN` mit `contents: write`. Ein persönlicher GitHub-Token wird nicht in den Quellcode eingetragen.

## Daten und Sicherheit

- Instanzen, Einstellungen, lokale Serverdateien, Clips und Screenshots werden im Hypex-Benutzerdatenordner außerhalb des Installationsverzeichnisses gespeichert. Normale Updates sollen diese Daten nicht entfernen.
- Vor größeren Updates sollten wichtige Minecraft-Welten und eigene Serverdaten trotzdem separat gesichert werden.
- Modrinth-Dateien werden nur von `https://cdn.modrinth.com` geladen.
- Der Launcher ist ein unabhängiges Community-Projekt und steht nicht in Verbindung mit Mojang, Microsoft oder Modrinth.

## Teststatus

Die Quellcodedateien bestehen `npm run check`. Das ist eine statische Prüfung und kein Ersatz für einen vollständigen Windows-Test. Microsoft-Anmeldung, echter Minecraft-Start, Fabric-Mods, Serverbetrieb, Replay-Aufnahme und der Updater müssen nach dem Erstellen des Windows-Installers auf einem Windows-PC praktisch geprüft werden.
