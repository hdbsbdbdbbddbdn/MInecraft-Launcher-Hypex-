# Hypex Presence Server

This small Node.js service provides the shared launcher online count. It stores only a random installation ID and the last heartbeat time; it does not collect Minecraft usernames.

## Run locally

Requires Node.js 20 or newer. From this folder run:

```bash
node server.mjs
```

The service listens on port `8787`. Set `PORT` on hosting platforms if needed. The launcher can use `http://localhost:8787` for local testing.

## Deploy for all Hypex users

Deploy this folder to a public Node.js host with HTTPS. Configure the launcher with the resulting HTTPS base address, for example `https://presence.example.net`. Every Hypex installation must use the same address.

Endpoints: `GET /health`, `POST /heartbeat` with `{ "clientId": "<random UUID>" }`, `POST /goodbye`, and `GET /stats`. Installations are counted as online while a heartbeat was seen within the last 75 seconds. The client sends a heartbeat every 25 seconds.

This starter service is intentionally simple. Before a large public launch, add host-level rate limiting and monitoring. The online count is an estimate of active launcher installations, not a count of players currently inside Minecraft.


Für die deutsche Update- und GitHub-Anleitung siehe [`UPLOAD_TO_GITHUB_DE.md`](UPLOAD_TO_GITHUB_DE.md) und [`README_DE.md`](README_DE.md). Diese Source-Version ist 0.4.7.
