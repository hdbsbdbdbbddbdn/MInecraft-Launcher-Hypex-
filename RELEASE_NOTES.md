# Hypex Launcher 1.0.0

Final baseline release based on the user's 0.4.7 source project.

## Included

- Preserved existing Java instance, Fabric/Vanilla, Modrinth, Skin Studio, Texture Pack Studio, local vanilla server, Replay Studio, Bedrock-app launch, admin/presence, and updater code.
- Replaced the strong gradient/neon look with a restrained graphite interface and muted violet accent.
- Aligned application metadata and displayed build version to 1.0.0.
- Added a project consistency check for syntax, required files, renderer-to-HTML IDs, renderer-to-preload methods, and GitHub release configuration.
- Updated German and English documentation with accurate feature scope, limits, and GitHub release steps.

## Known limitations

- No in-game Fabric HUD/scoreboard editor is included.
- Texture Pack Studio remains a 2D PNG editor with a limited template catalog; no complete version-specific 3D model catalog is included.
- Server Manager supports one local Vanilla Java server, not Fabric/Paper servers or multiple servers.
- Replay capture records screen video without system or microphone audio and needs manual buffer start.
- No cloud friends, chat, voice-call, or shared creator backend is included.
- Some UI translations and dynamic messages may remain German.

## Verification

`npm run check` passes in the development environment. A packaged Windows build and live Microsoft/Minecraft/Updater test still need to be run on Windows.
