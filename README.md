# Hypex Launcher 1.0.0

Final source baseline for the Hypex Launcher, a Windows x64 Electron application for Minecraft Java and the official Minecraft for Windows app.

The launcher includes Microsoft sign-in through its launcher library, Vanilla/Fabric instances, Modrinth content management, Skin Studio, a 2D Texture Pack Studio, a local Vanilla Java server manager, Replay Studio, Bedrock app launching, and GitHub-release auto-updates.

See [README_DE.md](README_DE.md) for the full feature list, limitations, requirements, build instructions, and release procedure. Important limitations are documented there: no in-game HUD mod, no complete version-specific 3D texture catalog, no Fabric/Paper server management, and no social chat/voice backend.

## Development

```bash
npm install
npm run check
npm run dev
```

Requires Node.js 22 and Windows for the packaged installer.
