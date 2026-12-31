import { app, BrowserWindow, ipcMain, safeStorage, shell, dialog, desktopCapturer, globalShortcut } from 'electron';
import electronUpdater from 'electron-updater';
import { Launcher, MicrosoftAuth } from 'eml-lib';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { randomUUID, createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const { autoUpdater } = electronUpdater;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_NAME = 'HypexLauncher';
const MODRINTH_API = 'https://api.modrinth.com/v2';
const MODRINTH_UA = 'HypexLauncher/1.0.0 (desktop launcher)';
const MAX_UPLOAD_BYTES = 500 * 1024 * 1024;
let mainWindow;
let microsoftAccount = null;
let runningLauncher = false;
let runningGameController = null;
let runningGameDir = null;
let presenceTimer = null;
let presenceClientId = null;
let presenceState = { configured: false, connected: false, onlineCount: null, message: 'Nicht verbunden' };
let serverProcess = null;
let serverConfigCache = null;
let registeredClipShortcuts = [];
let clipShortcutsEnabled = false;
let clipShortcutSettings = { instantKey: 'F8', manualKey: 'F9', screenshotKey: 'F10', durationSeconds: 10 };
const instancePathCache = new Map();

const defaultSettings = {
  theme: 'dark',
  ramGb: 4,
  selectedProfileId: 'pvp-fabric',
  presenceUrl: '',
  language: 'de'
};

const CONTENT_TYPES = {
  mod: { folder: 'mods', label: 'Mods', extensions: ['.jar'] },
  resourcepack: { folder: 'resourcepacks', label: 'Ressourcenpakete', extensions: ['.zip'] },
  shader: { folder: 'shaderpacks', label: 'Shader', extensions: ['.zip'] }
};

function sendEvent(type, message, extra = {}) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('minecraft:event', { type, message, ...extra });
  }
}

function dataFile(name) {
  return path.join(app.getPath('userData'), name);
}

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    return fallback;
  }
}

async function writeJson(file, value) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(value, null, 2), 'utf8');
}

function isAdminAccount(account = microsoftAccount) {
  // Alpha-Regel gemäß Projektvorgabe: nur ein verifiziert angemeldeter Minecraft-Name
  // mit kleingeschriebenem „j“ am Anfang erhält lokal Admin-Rechte.
  return Boolean(account?.uuid && typeof account.name === 'string' && account.name.startsWith('j'));
}

async function getAdminRoles() {
  return await readJson(dataFile('user-roles.json'), {});
}

async function getAccountRole(account = microsoftAccount) {
  if (!account?.uuid || !account?.name) return 'player';
  if (isAdminAccount(account)) return 'admin';
  const roles = await getAdminRoles();
  return roles[String(account.name).toLowerCase()] || 'player';
}

async function requireAdmin() {
  if (await getAccountRole() !== 'admin') throw new Error('Zugriff verweigert. Du hast keine Admin-Rechte.');
}

function normalizePresenceUrl(raw) {
  const value = String(raw || '').trim();
  if (!value) return '';
  let parsed;
  try { parsed = new URL(value); } catch { throw new Error('Bitte gib eine gültige Server-Adresse ein.'); }
  const localHost = ['localhost', '127.0.0.1'].includes(parsed.hostname);
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && localHost)) {
    throw new Error('Bitte verwende eine HTTPS-Adresse. HTTP ist nur für localhost erlaubt.');
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) throw new Error('Die Server-Adresse darf keine Zugangsdaten, Suchparameter oder Fragmente enthalten.');
  return parsed.origin + parsed.pathname.replace(/\/$/, '');
}

async function getPresenceClientId() {
  if (presenceClientId) return presenceClientId;
  const file = dataFile('presence-client-id.txt');
  try {
    const stored = (await fs.readFile(file, 'utf8')).trim();
    if (/^[0-9a-f-]{36}$/i.test(stored)) presenceClientId = stored;
  } catch { /* neue Installation */ }
  if (!presenceClientId) {
    presenceClientId = randomUUID();
    await fs.writeFile(file, presenceClientId, 'utf8');
  }
  return presenceClientId;
}

async function updatePresence() {
  const settings = await getSettings();
  const baseUrl = normalizePresenceUrl(settings.presenceUrl || '');
  if (!baseUrl) {
    presenceState = { configured: false, connected: false, onlineCount: null, message: 'Online-Zähler nicht eingerichtet' };
    sendEvent('presence-status', 'Online-Zähler nicht eingerichtet', { presence: presenceState });
    return presenceState;
  }
  presenceState = { ...presenceState, configured: true, connected: false, message: 'Verbinde …' };
  try {
    const clientId = await getPresenceClientId();
    const heartbeat = await fetch(`${baseUrl}/heartbeat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientId })
    });
    if (!heartbeat.ok) throw new Error(`Heartbeat fehlgeschlagen (${heartbeat.status}).`);
    const statsResponse = await fetch(`${baseUrl}/stats`, { headers: { 'Accept': 'application/json' } });
    if (!statsResponse.ok) throw new Error(`Online-Zahl nicht abrufbar (${statsResponse.status}).`);
    const stats = await statsResponse.json();
    const count = Number(stats.online);
    if (!Number.isInteger(count) || count < 0) throw new Error('Der Präsenz-Server hat eine ungültige Nutzerzahl gesendet.');
    presenceState = { configured: true, connected: true, onlineCount: count, message: 'Live verbunden' };
  } catch (error) {
    presenceState = { configured: true, connected: false, onlineCount: null, message: error?.message || 'Verbindung fehlgeschlagen' };
  }
  sendEvent('presence-status', presenceState.message, { presence: presenceState });
  return presenceState;
}

function startPresenceService() {
  if (presenceTimer) clearInterval(presenceTimer);
  updatePresence().catch(() => {});
  presenceTimer = setInterval(() => updatePresence().catch(() => {}), 25000);
}

async function stopPresenceService() {
  if (presenceTimer) clearInterval(presenceTimer);
  presenceTimer = null;
  const settings = await getSettings().catch(() => ({}));
  const baseUrl = normalizePresenceUrl(settings.presenceUrl || '');
  if (!baseUrl || !presenceClientId) return;
  try {
    await fetch(`${baseUrl}/goodbye`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clientId: presenceClientId }), signal: AbortSignal.timeout(1500) });
  } catch { /* Ablauf per TTL entfernt verlassene Clients ebenfalls */ }
}

function cleanSlug(value) {
  const slug = String(value || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  if (!slug) throw new Error('Bitte gib einen gültigen Instanznamen ein.');
  return slug;
}

async function fetchJson(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      'User-Agent': MODRINTH_UA,
      ...(options.headers || {})
    }
  });
  if (!response.ok) {
    const details = await response.text().catch(() => '');
    throw new Error(`Anfrage fehlgeschlagen (${response.status}): ${details.slice(0, 180)}`);
  }
  return response.json();
}

let manifestCache = null;
async function fetchMinecraftManifest() {
  if (!manifestCache || Date.now() - manifestCache.time > 10 * 60 * 1000) {
    const manifest = await fetchJson('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json');
    manifestCache = { time: Date.now(), value: manifest };
  }
  return manifestCache.value;
}

async function getProfiles() {
  const file = dataFile('profiles.json');
  let profiles = await readJson(file, null);
  if (!Array.isArray(profiles) || profiles.length === 0) {
    const manifest = await fetchMinecraftManifest();
    const latest = manifest.latest?.release || 'latest_release';
    profiles = [
      { id: 'pvp-fabric', slug: 'pvp-fabric', name: 'PvP Fabric', gameVersion: latest, loader: 'fabric', preset: 'PvP', createdAt: Date.now() },
      { id: 'vanilla-smp', slug: 'vanilla-smp', name: 'Vanilla SMP', gameVersion: latest, loader: 'vanilla', preset: 'SMP', createdAt: Date.now() }
    ];
    await writeJson(file, profiles);
  }
  return profiles;
}

async function getSettings() {
  const stored = await readJson(dataFile('settings.json'), {});
  const merged = { ...defaultSettings, ...stored };
  const systemCap = Math.max(1, Math.min(16, Math.floor((os.totalmem() / (1024 ** 3)) * 0.6)));
  merged.ramGb = Math.min(Math.max(1, Math.round(Number(merged.ramGb) || 4)), systemCap);
  if (!['dark', 'light', 'purple'].includes(merged.theme)) merged.theme = 'dark';
  return merged;
}

async function loadStoredAccount() {
  if (!safeStorage.isEncryptionAvailable()) return;
  try {
    const encrypted = await fs.readFile(dataFile('account.bin'));
    microsoftAccount = JSON.parse(safeStorage.decryptString(encrypted));
  } catch {
    microsoftAccount = null;
  }
}

async function saveAccount(account) {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('Windows bietet gerade keine sichere lokale Verschlüsselung. Bitte starte Windows neu und versuche es erneut.');
  }
  const encrypted = safeStorage.encryptString(JSON.stringify(account));
  await fs.writeFile(dataFile('account.bin'), encrypted);
  microsoftAccount = account;
}

async function getSelectedProfile(profileId) {
  const profiles = await getProfiles();
  const settings = await getSettings();
  const id = profileId || settings.selectedProfileId;
  const profile = profiles.find((item) => item.id === id) || profiles[0];
  if (!profile) throw new Error('Es ist noch keine Instanz vorhanden.');
  return profile;
}

// Die Mod-Verwaltung muss denselben Spielordner verwenden wie EML Lib.
// Deshalb wird der Pfad aus der von EML normalisierten Launcher-Konfiguration
// gelesen, statt ihn unabhängig nachzubauen.
async function instancePath(profile) {
  if (instancePathCache.has(profile.id)) return instancePathCache.get(profile.id);
  if (!microsoftAccount) {
    throw new Error('Bitte melde dich zuerst mit deinem Microsoft-Konto an, damit Hypex den richtigen Instanzordner bestimmen kann.');
  }
  const loader = profile.loader === 'fabric'
    ? { loader: 'fabric', version: await getFabricLoaderVersion(profile.gameVersion) }
    : { loader: 'vanilla' };
  const probe = new Launcher({
    root: ROOT_NAME,
    account: microsoftAccount,
    profile: {
      slug: profile.slug,
      name: profile.name,
      minecraft: { version: profile.gameVersion, loader }
    },
    storage: 'isolated',
    cleaning: { enabled: false }
  });
  const resolvedRoot = probe?.config?.root;
  if (typeof resolvedRoot !== 'string' || !resolvedRoot.trim()) {
    throw new Error('EML Lib hat keinen gültigen Spielordner für diese Instanz bereitgestellt.');
  }
  const actualRoot = path.resolve(resolvedRoot);

  // Bereits zuvor installierte Dateien aus dem alten Hypex-Pfad übernehmen,
  // falls EML Lib den Instanzordner anders auflöst. Vorhandene Dateien bleiben erhalten.
  const legacyRoot = path.join(os.homedir(), `.${ROOT_NAME}`, profile.slug);
  if (path.resolve(legacyRoot) !== actualRoot) {
    for (const config of Object.values(CONTENT_TYPES)) {
      const oldDir = path.join(legacyRoot, config.folder);
      const newDir = path.join(actualRoot, config.folder);
      try {
        await fs.access(oldDir);
        await fs.mkdir(newDir, { recursive: true });
        await fs.cp(oldDir, newDir, { recursive: true, force: false, errorOnExist: false });
      } catch (error) {
        if (error?.code !== 'ENOENT') throw error;
      }
    }
  }
  instancePathCache.set(profile.id, actualRoot);
  return actualRoot;
}

async function contentPath(profile, contentType) {
  return path.join(await instancePath(profile), getContentConfig(contentType).folder);
}

async function ensureInstanceFolders(profile) {
  const root = await instancePath(profile);
  await fs.mkdir(root, { recursive: true });
  await Promise.all(Object.values(CONTENT_TYPES).map((config) =>
    fs.mkdir(path.join(root, config.folder), { recursive: true })
  ));
  return root;
}

function getContentConfig(contentType) {
  const config = CONTENT_TYPES[contentType];
  if (!config) throw new Error('Unbekannter Inhaltstyp.');
  return config;
}

function safeContentFilename(filename, contentType) {
  const config = getContentConfig(contentType);
  const original = String(filename || '');
  const base = path.basename(original);
  const extension = path.extname(base).toLowerCase();
  if (!base || base !== original || base.includes('..') || !config.extensions.includes(extension)) {
    throw new Error(`Ungültige Datei für ${config.label}. Erlaubt: ${config.extensions.join(', ')}.`);
  }
  return base;
}


const TEXTURE_CATEGORIES = new Set(['block', 'item', 'entity', 'gui', 'environment', 'misc']);
const MAX_TEXTURE_PNG_BYTES = 2 * 1024 * 1024;
const MAX_TEXTURE_PROJECT_BYTES = 15 * 1024 * 1024;

function safePackSlug(value) {
  const slug = String(value || '')
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);
  if (!slug) throw new Error('Bitte gib deinem Texture Pack einen gültigen Namen.');
  return slug;
}

function validateTextureProject(input) {
  const name = String(input?.name || '').trim().slice(0, 40);
  if (!name) throw new Error('Bitte gib deinem Texture Pack einen Namen.');
  const incoming = Array.isArray(input?.textures) ? input.textures : [];
  if (!incoming.length) throw new Error('Füge zuerst mindestens eine Textur zur Packung hinzu.');
  if (incoming.length > 64) throw new Error('Ein Texture Pack darf höchstens 64 Texturen enthalten.');
  const textures = [];
  let totalBytes = 0;
  const seenPaths = new Set();
  const seenIds = new Set();
  for (const texture of incoming) {
    const category = String(texture?.category || 'block');
    const id = String(texture?.id || randomUUID());
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(id) || seenIds.has(id)) throw new Error('Eine Textur hat eine ungültige oder doppelte interne Kennung.');
    seenIds.add(id);
    if (!TEXTURE_CATEGORIES.has(category)) throw new Error('Unbekannter Texturtyp.');
    const filename = String(texture?.filename || '').toLowerCase().replace(/\.png$/i, '');
    if (!/^[a-z0-9_-]{1,48}$/.test(filename)) throw new Error('Dateinamen dürfen nur Kleinbuchstaben, Zahlen, _ und - enthalten.');
    const key = `${category}/${filename}.png`;
    if (seenPaths.has(key)) throw new Error(`Die Textur ${key} ist doppelt vorhanden.`);
    seenPaths.add(key);
    const dataUrl = String(texture?.dataUrl || '');
    const match = dataUrl.match(/^data:image\/png;base64,([A-Za-z0-9+/=]+)$/);
    if (!match) throw new Error(`Die Datei ${filename}.png ist keine gültige PNG-Textur.`);
    const bytes = Buffer.from(match[1], 'base64');
    if (bytes.length < 24 || bytes.length > MAX_TEXTURE_PNG_BYTES) throw new Error(`${filename}.png muss kleiner als 2 MB sein.`);
    const pngSignature = Buffer.from([137,80,78,71,13,10,26,10]);
    if (!bytes.subarray(0, 8).equals(pngSignature)) throw new Error(`${filename}.png hat keine gültige PNG-Signatur.`);
    const width = bytes.readUInt32BE(16);
    const height = bytes.readUInt32BE(20);
    if (width < 1 || height < 1 || width > 512 || height > 512) throw new Error(`${filename}.png muss zwischen 1 × 1 und 512 × 512 Pixel groß sein.`);
    totalBytes += bytes.length;
    if (totalBytes > MAX_TEXTURE_PROJECT_BYTES) throw new Error('Dein ganzes Texture Pack ist zu groß (maximal 15 MB).');
    textures.push({ id, category, filename, dataUrl });
  }
  return { name, textures };
}

function resourcePackFormat(gameVersion) {
  const formats = {
    '1.18': 8, '1.18.1': 8, '1.18.2': 8,
    '1.19': 9, '1.19.1': 9, '1.19.2': 9, '1.19.3': 12, '1.19.4': 13,
    '1.20': 15, '1.20.1': 15, '1.20.2': 18, '1.20.3': 22, '1.20.4': 22,
    '1.20.5': 32, '1.20.6': 32,
    '1.21': 34, '1.21.1': 34, '1.21.2': 42, '1.21.3': 42,
    '1.21.4': 46, '1.21.5': 55, '1.21.6': 63, '1.21.7': 64, '1.21.8': 64,
    '1.21.9': 69, '1.21.10': 69, '1.21.11': 75,
    '26.1': 84, '26.1.1': 84, '26.1.2': 84, '26.2': 88, '26.3': [97, 1], '26.4': 104
  };
  return formats[String(gameVersion || '')] ?? null;
}

function createPackMetadata(packName, gameVersion) {
  const format = resourcePackFormat(gameVersion);
  if (format === null) throw new Error(`Für Minecraft ${gameVersion} ist das Ressourcenpaket-Format noch nicht hinterlegt. Das Pack wurde nicht installiert.`);
  const pack = { description: `${packName} · Erstellt mit Hypex` };
  const numericFormat = Array.isArray(format) ? format[0] : format;
  if (numericFormat >= 65) {
    pack.min_format = format;
    pack.max_format = format;
  } else {
    pack.pack_format = format;
  }
  return { pack };
}

async function getFabricLoaderVersion(gameVersion) {
  const list = await fetchJson(`https://meta.fabricmc.net/v2/versions/loader/${encodeURIComponent(gameVersion)}`);
  const stable = list.find((entry) => entry.loader?.stable) || list[0];
  if (!stable?.loader?.version) throw new Error(`Für Minecraft ${gameVersion} wurde keine Fabric-Version gefunden.`);
  return stable.loader.version;
}

async function fetchModrinthVersion(projectId, profile, contentType) {
  const params = new URLSearchParams({
    game_versions: JSON.stringify([profile.gameVersion])
  });
  if (contentType === 'mod') {
    if (profile.loader !== 'fabric') {
      throw new Error('Mods werden in dieser Version für Fabric-Instanzen unterstützt. Erstelle oder wähle eine Fabric-Instanz.');
    }
    params.set('loaders', JSON.stringify(['fabric']));
  }
  const versions = await fetchJson(`${MODRINTH_API}/project/${encodeURIComponent(projectId)}/version?${params}`);
  if (!Array.isArray(versions) || !versions.length) {
    throw new Error(`Keine passende Version für Minecraft ${profile.gameVersion} gefunden.`);
  }
  return versions[0];
}

async function downloadContentFile(file, profile, contentType, installed) {
  if (!file?.url || !file?.filename) {
    throw new Error('Modrinth hat für diesen Inhalt keine herunterladbare Datei geliefert.');
  }
  const fileName = safeContentFilename(file.filename, contentType);
  if (installed.has(fileName)) return;
  const downloadUrl = new URL(file.url);
  if (downloadUrl.protocol !== 'https:' || downloadUrl.hostname !== 'cdn.modrinth.com') {
    throw new Error('Die Datei hat eine unerwartete Download-Adresse.');
  }
  const response = await fetch(downloadUrl, { headers: { 'User-Agent': MODRINTH_UA } });
  if (!response.ok) throw new Error(`Download fehlgeschlagen (${response.status}).`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!bytes.length) throw new Error(`Die heruntergeladene Datei ${fileName} ist leer.`);
  if (bytes.length > MAX_UPLOAD_BYTES) throw new Error('Die heruntergeladene Datei ist größer als 500 MB.');
  if (Number.isFinite(Number(file.size)) && Number(file.size) > 0 && bytes.length !== Number(file.size)) {
    throw new Error(`Die Dateigröße von ${fileName} stimmt nicht mit Modrinth überein. Bitte versuche es erneut.`);
  }
  if (file.hashes?.sha512) {
    const actual = createHash('sha512').update(bytes).digest('hex');
    if (actual.toLowerCase() !== String(file.hashes.sha512).toLowerCase()) {
      throw new Error(`Die Prüfsumme von ${fileName} ist ungültig. Die Datei wurde nicht gespeichert.`);
    }
  } else if (file.hashes?.sha1) {
    const actual = createHash('sha1').update(bytes).digest('hex');
    if (actual.toLowerCase() !== String(file.hashes.sha1).toLowerCase()) {
      throw new Error(`Die Prüfsumme von ${fileName} ist ungültig. Die Datei wurde nicht gespeichert.`);
    }
  }
  const targetDir = await contentPath(profile, contentType);
  await fs.mkdir(targetDir, { recursive: true });
  const target = path.join(targetDir, fileName);
  // Vorhandene Datei wird nicht überschrieben; dadurch bleiben lokale Änderungen erhalten.
  try {
    const stat = await fs.stat(target);
    if (stat.isFile() && stat.size > 0) {
      installed.add(fileName);
      return;
    }
  } catch {
    // Datei ist noch nicht vorhanden.
  }
  await fs.writeFile(target, bytes, { flag: 'w' });
  const saved = await fs.stat(target);
  if (!saved.isFile() || saved.size !== bytes.length) {
    await fs.rm(target, { force: true }).catch(() => {});
    throw new Error(`${fileName} konnte nicht vollständig im Instanzordner gespeichert werden.`);
  }
  installed.add(fileName);
}

async function downloadModVersion(version, profile, installed, depth = 0) {
  if (depth > 8) return;
  for (const dependency of (version.dependencies || [])) {
    if (dependency.dependency_type !== 'required') continue;
    let depVersion = null;
    if (dependency.version_id) {
      depVersion = await fetchJson(`${MODRINTH_API}/version/${encodeURIComponent(dependency.version_id)}`);
    } else if (dependency.project_id) {
      depVersion = await fetchModrinthVersion(dependency.project_id, profile, 'mod');
    }
    if (depVersion) await downloadModVersion(depVersion, profile, installed, depth + 1);
  }
  const file = (version.files || []).find((item) => item.primary) || version.files?.[0];
  await downloadContentFile(file, profile, 'mod', installed);
}

async function searchModrinth(query, profile, contentType) {
  const type = getContentConfig(contentType);
  if (contentType === 'mod' && profile.loader !== 'fabric') {
    throw new Error('Die Mod-Suche ist aktuell für Fabric-Instanzen eingerichtet.');
  }
  const facets = [[`project_type:${contentType}`], [`versions:${profile.gameVersion}`]];
  if (contentType === 'mod') facets.push(['categories:fabric']);
  const params = new URLSearchParams({
    query: String(query || '').trim(),
    facets: JSON.stringify(facets),
    index: 'downloads',
    limit: '20'
  });
  const data = await fetchJson(`${MODRINTH_API}/search?${params}`);
  return (data.hits || []).map((hit) => ({
    projectId: hit.project_id,
    slug: hit.slug,
    title: hit.title,
    description: hit.description,
    iconUrl: hit.icon_url,
    downloads: hit.downloads,
    author: hit.author,
    projectType: hit.project_type,
    categories: hit.categories || [],
    contentLabel: type.label
  }));
}



// ---------- Lokaler Vanilla-Server ----------
const DEFAULT_SERVER_CONFIG = {
  name: 'Hypex SMP', version: 'latest', port: 25565, motd: 'Willkommen auf dem Hypex Server',
  maxPlayers: 20, gamemode: 'survival', difficulty: 'normal', pvp: true, whitelist: false,
  onlineMode: true, viewDistance: 10, commandBlocks: false, ramGb: 4, eulaAccepted: false
};
function serverDirectory() { return path.join(app.getPath('userData'), 'servers', 'hypex-smp'); }
function serverConfigPath() { return dataFile('server-config.json'); }
async function getServerConfig() {
  const stored = await readJson(serverConfigPath(), {});
  return { ...DEFAULT_SERVER_CONFIG, ...stored };
}
function validateServerConfig(input = {}) {
  const cfg = { ...DEFAULT_SERVER_CONFIG, ...input };
  cfg.name = String(cfg.name || '').trim().slice(0, 40) || 'Hypex SMP';
  cfg.version = String(cfg.version || '').trim();
  if (!/^(latest|\d+\.\d+(?:\.\d+)?|\d+\.\d+\.\d+)$/.test(cfg.version)) throw new Error('Ungültige Minecraft-Serverversion.');
  cfg.port = Number(cfg.port); cfg.maxPlayers = Number(cfg.maxPlayers); cfg.viewDistance = Number(cfg.viewDistance); cfg.ramGb = Number(cfg.ramGb);
  if (!Number.isInteger(cfg.port) || cfg.port < 1024 || cfg.port > 65535) throw new Error('Der Port muss zwischen 1024 und 65535 liegen.');
  if (!Number.isInteger(cfg.maxPlayers) || cfg.maxPlayers < 1 || cfg.maxPlayers > 1000) throw new Error('Die Spielerzahl muss zwischen 1 und 1000 liegen.');
  if (!Number.isInteger(cfg.viewDistance) || cfg.viewDistance < 2 || cfg.viewDistance > 32) throw new Error('Die Sichtweite muss zwischen 2 und 32 liegen.');
  if (!Number.isInteger(cfg.ramGb) || cfg.ramGb < 1 || cfg.ramGb > 32) throw new Error('Der Server-RAM muss zwischen 1 und 32 GB liegen.');
  if (!['survival','creative','adventure','spectator'].includes(cfg.gamemode)) throw new Error('Ungültiger Spielmodus.');
  if (!['peaceful','easy','normal','hard'].includes(cfg.difficulty)) throw new Error('Ungültiger Schwierigkeitsgrad.');
  cfg.motd = String(cfg.motd || '').replace(/[\r\n]/g, ' ').slice(0, 120);
  for (const key of ['pvp','whitelist','onlineMode','commandBlocks','eulaAccepted']) cfg[key] = Boolean(cfg[key]);
  return cfg;
}
function escapeProperty(value) { return String(value).replace(/\\/g, '\\\\').replace(/\r?\n/g, ' ').replace(/=/g, '\\='); }
async function writeServerProperties(cfg) {
  const lines = [
    `motd=${escapeProperty(cfg.motd)}`, `server-port=${cfg.port}`, `max-players=${cfg.maxPlayers}`,
    `gamemode=${cfg.gamemode}`, `difficulty=${cfg.difficulty}`, `pvp=${cfg.pvp}`,
    `white-list=${cfg.whitelist}`, `online-mode=${cfg.onlineMode}`, `view-distance=${cfg.viewDistance}`,
    `enable-command-block=${cfg.commandBlocks}`, 'server-ip=', 'level-name=world', 'enable-status=true',
    'allow-nether=true', 'spawn-protection=16', 'allow-flight=false'
  ];
  await fs.writeFile(path.join(serverDirectory(), 'server.properties'), lines.join('\n') + '\n', 'utf8');
}
async function resolveServerJar(cfg) {
  const dir = serverDirectory(); await fs.mkdir(dir, { recursive: true });
  const jar = path.join(dir, 'server.jar');
  const manifest = await fetchMinecraftManifest();
  const versionId = cfg.version === 'latest' ? manifest.latest?.release : cfg.version;
  const markerFile = path.join(dir, 'server-version.txt');
  try {
    const [stat, installedVersion] = await Promise.all([fs.stat(jar), fs.readFile(markerFile, 'utf8')]);
    if (stat.size > 5_000_000 && installedVersion.trim() === versionId) return jar;
  } catch {}
  const entry = manifest.versions.find((item) => item.id === versionId && item.type === 'release');
  if (!entry) throw new Error(`Minecraft-Serverversion ${versionId || cfg.version} wurde im offiziellen Versionsverzeichnis nicht gefunden.`);
  sendEvent('server-log', `Lade den offiziellen Minecraft-${versionId}-Server herunter …`);
  const meta = await fetchJson(entry.url);
  const serverUrl = meta.downloads?.server?.url;
  if (!serverUrl) throw new Error(`Für Minecraft ${versionId} ist kein offizielles Server-JAR verfügbar.`);
  const response = await fetch(serverUrl);
  if (!response.ok) throw new Error(`Server-Download fehlgeschlagen (${response.status}).`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length < 5_000_000) throw new Error('Der heruntergeladene Server ist unerwartet klein.');
  const expected = meta.downloads?.server?.sha1;
  if (expected && createHash('sha1').update(bytes).digest('hex') !== expected.toLowerCase()) throw new Error('Die Prüfsumme des Server-JARs stimmt nicht.');
  const temporaryJar = `${jar}.download`;
  await fs.writeFile(temporaryJar, bytes);
  await fs.rename(temporaryJar, jar);
  await fs.writeFile(markerFile, versionId, 'utf8');
  sendEvent('server-log', `Minecraft ${versionId} wurde heruntergeladen.`);
  return jar;
}
function appendServerLog(line) { sendEvent('server-log', String(line || '').replace(/\x1b\[[0-9;]*m/g, '').slice(0, 1500)); }
async function findJavaExecutable() {
  const candidates = [];
  if (process.env.JAVA_HOME) candidates.push(path.join(process.env.JAVA_HOME, 'bin', 'java.exe'));
  for (const dir of String(process.env.PATH || '').split(path.delimiter).filter(Boolean)) candidates.push(path.join(dir, 'java.exe'));
  candidates.push('java');
  for (const candidate of candidates) {
    if (candidate === 'java') continue;
    try { await fs.access(candidate); return candidate; } catch {}
  }
  // EML Lib may have installed a managed Java runtime inside the Hypex or Minecraft root.
  const roots = [
    path.join(os.homedir(), `.${ROOT_NAME}`, 'runtime'),
    path.join(os.homedir(), '.minecraft', 'runtime'),
    path.join(app.getPath('userData'), 'runtime')
  ];
  for (const root of roots) {
    const queue = [{ dir: root, depth: 0 }]; let visited = 0;
    while (queue.length && visited < 1800) {
      const current = queue.shift(); visited++;
      let entries; try { entries = await fs.readdir(current.dir, { withFileTypes: true }); } catch { continue; }
      for (const entry of entries) {
        const full = path.join(current.dir, entry.name);
        if (entry.isFile() && entry.name.toLowerCase() === 'java.exe') return full;
        if (entry.isDirectory() && current.depth < 6) queue.push({ dir: full, depth: current.depth + 1 });
      }
    }
  }
  return 'java';
}
async function checkJavaAvailable() {
  const executable = await findJavaExecutable();
  return await new Promise((resolve, reject) => {
    const child = spawn(executable, ['-version'], { windowsHide: true });
    let done = false;
    child.once('error', () => { if (!done) { done = true; reject(new Error('Java wurde nicht gefunden. Installiere eine passende Java-Version oder starte zuerst eine Minecraft-Instanz, damit Hypex Java einrichten kann.')); } });
    child.once('exit', (code) => { if (!done) { done = true; if (code === 0) resolve(executable); else reject(new Error('Java konnte nicht gestartet werden.')); } });
    setTimeout(() => { if (!done) { done = true; child.kill(); resolve(executable); } }, 2500).unref();
  });
}
async function startLocalServer() {
  if (serverProcess && !serverProcess.killed) throw new Error('Der Server läuft bereits.');
  const cfg = validateServerConfig(await getServerConfig());
  if (!cfg.eulaAccepted) throw new Error('Bitte lies die Minecraft-EULA und bestätige sie in den Server-Einstellungen, bevor du den Server startest.');
  const javaExecutable = await checkJavaAvailable();
  const dir = serverDirectory(); await fs.mkdir(dir, { recursive: true });
  await resolveServerJar(cfg);
  await writeServerProperties(cfg);
  await fs.writeFile(path.join(dir, 'eula.txt'), 'eula=true\n', 'utf8');
  appendServerLog(`[HYPEX] Starte Minecraft ${cfg.version === 'latest' ? 'Latest Release' : cfg.version} mit ${cfg.ramGb} GB RAM …`);
  const child = spawn(javaExecutable, [`-Xms1G`, `-Xmx${cfg.ramGb}G`, '-jar', 'server.jar', 'nogui'], { cwd: dir, windowsHide: true, stdio: ['pipe','pipe','pipe'] });
  serverProcess = child;
  child.stdout.on('data', (data) => String(data).split(/\r?\n/).filter(Boolean).forEach((line) => { appendServerLog(line); if (/Done \(/i.test(line)) sendEvent('server-state', 'online'); }));
  child.stderr.on('data', (data) => String(data).split(/\r?\n/).filter(Boolean).forEach((line) => appendServerLog(`[Java] ${line}`)));
  child.once('error', (error) => { appendServerLog(`Startfehler: ${error.message}`); serverProcess = null; sendEvent('server-state', 'error'); });
  child.once('exit', (code) => { appendServerLog(`Server beendet (Code ${code ?? 'unbekannt'}).`); if (serverProcess === child) serverProcess = null; sendEvent('server-state', 'offline'); });
  sendEvent('server-state', 'starting');
  return { started: true, directory: dir };
}
async function stopLocalServer() {
  const child = serverProcess;
  if (!child || child.killed) return { stopped: true };
  child.stdin.write('stop\n');
  await new Promise((resolve) => {
    let finished = false;
    const finish = () => { if (!finished) { finished = true; resolve(); } };
    child.once('exit', finish);
    setTimeout(() => { if (child.exitCode === null) child.kill(); finish(); }, 15000).unref();
  });
  if (serverProcess === child) serverProcess = null;
  sendEvent('server-state', 'offline');
  return { stopped: true };
}

// ---------- Replay Studio und Medienbibliothek ----------
function mediaDirectory(category) {
  if (!['Videos','Screenshots'].includes(category)) throw new Error('Unbekannte Medienkategorie.');
  return path.join(app.getPath('userData'), 'Media', category);
}
async function saveMediaSettings(input) {
  const value = {
    instantKey: String(input?.instantKey || 'F8').trim().replace(/^Ctrl\+/i, 'Control+').slice(0, 24),
    manualKey: String(input?.manualKey || 'F9').trim().replace(/^Ctrl\+/i, 'Control+').slice(0, 24),
    screenshotKey: String(input?.screenshotKey || 'F10').trim().replace(/^Ctrl\+/i, 'Control+').slice(0, 24),
    durationSeconds: Number(input?.durationSeconds || 10)
  };
  if (![5,10,15,30,60,120].includes(value.durationSeconds)) throw new Error('Ungültige Replay-Länge.');
  for (const key of ['instantKey','manualKey','screenshotKey']) {
    if (!/^(?:F(?:[1-9]|1[0-2])|[A-Za-z0-9]|(?:Alt|Ctrl|Control|Shift|CommandOrControl)(?:\+(?:Alt|Ctrl|Control|Shift|CommandOrControl))*\+[A-Za-z0-9])$/i.test(value[key])) throw new Error(`Ungültige Taste: ${key}. Nutze z. B. F8, L oder Control+Shift+L.`);
  }
  if (new Set([value.instantKey.toLowerCase(),value.manualKey.toLowerCase(),value.screenshotKey.toLowerCase()]).size !== 3) throw new Error('Jede Aktion braucht eine andere Tastenkombination.');
  const old = clipShortcutSettings;
  clipShortcutSettings = value;
  const success = registerClipShortcuts(clipShortcutsEnabled);
  if (!success) { clipShortcutSettings = old; registerClipShortcuts(); throw new Error('Mindestens eine Taste ist bereits belegt oder kann nicht registriert werden. Bitte wähle andere Tasten.'); }
  await writeJson(dataFile('media-settings.json'), value);
  return value;
}
function registerClipShortcuts(enabled = clipShortcutsEnabled) {
  for (const key of registeredClipShortcuts) globalShortcut.unregister(key);
  registeredClipShortcuts = [];
  if (!enabled) return true;
  const mappings = [[clipShortcutSettings.instantKey,'instant'],[clipShortcutSettings.manualKey,'manual'],[clipShortcutSettings.screenshotKey,'screenshot']];
  let success = true;
  for (const [key, action] of mappings) {
    const ok = globalShortcut.register(key, () => sendEvent('clip-shortcut', action));
    if (ok) registeredClipShortcuts.push(key); else success = false;
  }
  return success;
}
async function initMediaSettings() {
  const stored = await readJson(dataFile('media-settings.json'), {});
  clipShortcutSettings = { ...clipShortcutSettings, ...stored };
  // Global hotkeys are registered only while the user has explicitly started the replay buffer.
  clipShortcutsEnabled = false;
}
function safeMediaFilename(name) {
  const base = path.basename(String(name || ''));
  if (!base || base !== String(name || '') || base.includes('..')) throw new Error('Ungültiger Medien-Dateiname.');
  return base;
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 900,
    minWidth: 1050,
    minHeight: 700,
    backgroundColor: '#101114',
    title: 'Hypex Launcher',
    icon: path.join(__dirname, '../assets/hypex.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  mainWindow.loadFile(path.join(__dirname, '../src/index.html'));
}

function setupAutoUpdates() {
  if (!app.isPackaged || process.platform !== 'win32') return;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowPrerelease = false;
  autoUpdater.on('checking-for-update', () => sendEvent('update-checking', 'Suche nach Hypex-Updates …'));
  autoUpdater.on('update-available', (info) => {
    sendEvent('update-available', `Hypex ${info.version} ist verfügbar. Das Update wird heruntergeladen.`, {
      version: info.version,
      releaseNotes: ''
    });
  });
  autoUpdater.on('update-not-available', () => sendEvent('update-not-available', 'Hypex ist auf dem neuesten Stand.'));
  autoUpdater.on('download-progress', (progress) => {
    sendEvent('update-progress', `Hypex-Update wird heruntergeladen: ${Math.round(progress.percent || 0)} %`, {
      percent: Math.round(progress.percent || 0)
    });
  });
  autoUpdater.on('update-downloaded', (info) => {
    let notes = info.releaseNotes || 'Dieses Update enthält Verbesserungen und Fehlerbehebungen.';
    if (Array.isArray(notes)) notes = notes.map((entry) => entry.note || '').filter(Boolean).join('\n\n');
    sendEvent('update-downloaded', `Hypex ${info.version} wurde heruntergeladen.`, {
      version: info.version,
      releaseNotes: String(notes).slice(0, 6000)
    });
  });
  autoUpdater.on('error', (error) => {
    sendEvent('update-error', `Update konnte nicht geprüft oder geladen werden: ${error?.message || 'Unbekannter Fehler'}`);
  });
  setTimeout(() => {
    autoUpdater.checkForUpdates().catch((error) => {
      sendEvent('update-error', `Update-Prüfung fehlgeschlagen: ${error?.message || 'Unbekannter Fehler'}`);
    });
  }, 4500);
}

app.whenReady().then(async () => {
  await loadStoredAccount();
  createWindow();
  startPresenceService();
  await initMediaSettings();
  setupAutoUpdates();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('before-quit', () => { stopPresenceService().catch(() => {}); globalShortcut.unregisterAll(); if (serverProcess && !serverProcess.killed) serverProcess.kill(); });

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

ipcMain.handle('app:init', async () => {
  const [profiles, settings] = await Promise.all([getProfiles(), getSettings()]);
  return {
    profiles,
    settings,
    account: microsoftAccount ? { name: microsoftAccount.name || 'Microsoft-Konto', uuid: microsoftAccount.uuid || null, role: await getAccountRole(microsoftAccount) } : null,
    presenceUrl: settings.presenceUrl || '',
    minecraftRoot: path.join(os.homedir(), `.${ROOT_NAME}`),
    appVersion: app.getVersion()
  };
});

ipcMain.handle('minecraft:versions', async () => {
  const manifest = await fetchMinecraftManifest();
  return {
    latest: manifest.latest,
    versions: manifest.versions
      .filter((entry) => entry.type === 'release' || entry.type === 'snapshot')
      .slice(0, 180)
      .map(({ id, type, releaseTime }) => ({ id, type, releaseTime }))
  };
});

ipcMain.handle('account:login', async () => {
  if (!mainWindow) throw new Error('Launcherfenster ist nicht bereit.');
  const auth = new MicrosoftAuth(mainWindow);
  try {
    const account = await auth.auth();
    await saveAccount(account);
    return { name: account.name || 'Minecraft-Spieler', uuid: account.uuid || null, role: await getAccountRole(account) };
  } catch (error) {
    throw new Error(error?.message || 'Microsoft-Anmeldung wurde abgebrochen oder ist fehlgeschlagen.');
  }
});

ipcMain.handle('account:logout', async () => {
  microsoftAccount = null;
  await fs.rm(dataFile('account.bin'), { force: true });
  return true;
});

ipcMain.handle('admin:roles:list', async () => {
  await requireAdmin();
  const roles = await getAdminRoles();
  return Object.entries(roles).map(([username, role]) => ({ username, role }));
});

ipcMain.handle('admin:roles:set', async (_event, input) => {
  await requireAdmin();
  const username = String(input?.username || '').trim();
  const role = String(input?.role || 'player');
  if (!/^[A-Za-z0-9_]{3,16}$/.test(username)) throw new Error('Bitte gib einen gültigen Minecraft-Namen ein.');
  if (!['player', 'creator', 'supporter', 'admin'].includes(role)) throw new Error('Diese Benutzerrolle ist nicht erlaubt.');
  const roles = await getAdminRoles();
  const key = username.toLowerCase();
  if (role === 'player') delete roles[key];
  else roles[key] = role;
  await writeJson(dataFile('user-roles.json'), roles);
  return Object.entries(roles).map(([name, assignedRole]) => ({ username: name, role: assignedRole }));
});

ipcMain.handle('presence:url:set', async (_event, rawUrl) => {
  const url = normalizePresenceUrl(rawUrl);
  const settings = await getSettings();
  settings.presenceUrl = url;
  await writeJson(dataFile('settings.json'), settings);
  await updatePresence();
  return { url, presence: presenceState };
});

ipcMain.handle('presence:status:get', async () => updatePresence());

ipcMain.handle('profile:create', async (_event, input) => {
  const profiles = await getProfiles();
  const name = String(input?.name || '').trim().slice(0, 32);
  if (!name) throw new Error('Bitte gib einen Instanznamen ein.');
  const slug = cleanSlug(name);
  if (profiles.some((profile) => profile.slug === slug)) throw new Error('Eine Instanz mit diesem Namen existiert bereits.');
  const manifest = await fetchMinecraftManifest();
  const validVersion = manifest.versions.some((entry) => entry.id === input.gameVersion);
  if (!validVersion) throw new Error('Bitte wähle eine gültige Minecraft-Version aus.');
  const loader = input.loader === 'fabric' ? 'fabric' : 'vanilla';
  const profile = {
    id: `${slug}-${Date.now().toString(36)}`,
    slug,
    name,
    gameVersion: input.gameVersion,
    loader,
    preset: String(input.preset || 'Eigene Konfiguration').slice(0, 32),
    createdAt: Date.now()
  };
  profiles.push(profile);
  await writeJson(dataFile('profiles.json'), profiles);
  const settings = await getSettings();
  settings.selectedProfileId = profile.id;
  await writeJson(dataFile('settings.json'), settings);
  return { profiles, settings };
});

ipcMain.handle('profile:delete', async (_event, id) => {
  const profiles = await getProfiles();
  if (profiles.length <= 1) throw new Error('Mindestens eine Instanz muss erhalten bleiben.');
  const next = profiles.filter((profile) => profile.id !== id);
  if (next.length === profiles.length) return { profiles, settings: await getSettings() };
  await writeJson(dataFile('profiles.json'), next);
  const settings = await getSettings();
  if (settings.selectedProfileId === id) settings.selectedProfileId = next[0].id;
  await writeJson(dataFile('settings.json'), settings);
  // Die Spielstände und Dateien bleiben beim Entfernen einer Instanz erhalten.
  return { profiles: next, settings };
});

ipcMain.handle('profile:select', async (_event, id) => {
  const profiles = await getProfiles();
  if (!profiles.some((profile) => profile.id === id)) throw new Error('Instanz nicht gefunden.');
  const settings = await getSettings();
  settings.selectedProfileId = id;
  await writeJson(dataFile('settings.json'), settings);
  return settings;
});

ipcMain.handle('settings:save', async (_event, incoming) => {
  const settings = await getSettings();
  const ramInput = Number(incoming?.ramGb || settings.ramGb);
  const systemCap = Math.max(1, Math.floor((os.totalmem() / (1024 ** 3)) * 0.6));
  settings.ramGb = Math.min(Math.max(1, Math.round(ramInput)), Math.min(16, systemCap));
  settings.theme = ['dark', 'light', 'purple'].includes(incoming?.theme) ? incoming.theme : settings.theme;
  settings.language = ['de', 'en', 'fr'].includes(incoming?.language) ? incoming.language : (settings.language || 'de');
  await writeJson(dataFile('settings.json'), settings);
  return settings;
});

ipcMain.handle('minecraft:stop', async () => {
  if (!runningLauncher || !runningGameController) throw new Error('Es läuft aktuell kein Minecraft-Spiel oder der Prozess kann noch nicht beendet werden.');
  const controller = runningGameController;
  // EML-Versionen stellen unterschiedliche Prozess-Steuerungen bereit. Nur den
  // von dieser Launcher-Instanz gelieferten Controller ansprechen; keine fremden
  // Java-Prozesse auf dem PC beenden.
  try {
    if (typeof controller.stop === 'function') await controller.stop();
    else if (typeof controller.kill === 'function') controller.kill();
    else if (controller.process && typeof controller.process.kill === 'function') controller.process.kill();
    else if (controller.child && typeof controller.child.kill === 'function') controller.child.kill();
    else {
      // Fallback: identify only the Java process whose command line contains
      // this launcher's exact isolated game directory. Never kill all Java apps.
      if (!runningGameDir) throw new Error('Der Minecraft-Spielordner konnte nicht eindeutig zugeordnet werden.');
      const escapedDir = runningGameDir.replace(/'/g, "''");
      const findPid = process.platform === 'win32'
        ? spawn('powershell.exe', ['-NoProfile', '-Command', `(Get-CimInstance Win32_Process | Where-Object { ($_.Name -eq 'javaw.exe' -or $_.Name -eq 'java.exe') -and $_.CommandLine -like '*${escapedDir}*' } | Select-Object -First 1 -ExpandProperty ProcessId)`], { windowsHide: true })
        : spawn('sh', ['-lc', `ps -eo pid=,args= | grep -F -- ${JSON.stringify(runningGameDir)} | grep -E '[j]ava(w)?' | awk 'NR==1 {print $1}'`]);
      let pidText = '';
      for await (const chunk of findPid.stdout) pidText += chunk.toString();
      const findCode = await new Promise((resolve) => findPid.on('close', resolve));
      const pid = Number(pidText.trim().split(/\s+/).pop());
      if (findCode !== 0 || !Number.isInteger(pid) || pid <= 0 || pid === process.pid) throw new Error('Der laufende Minecraft-Prozess wurde nicht eindeutig gefunden.');
      if (process.platform === 'win32') {
        const killer = spawn('taskkill.exe', ['/PID', String(pid), '/T', '/F'], { windowsHide: true });
        const killCode = await new Promise((resolve) => killer.on('close', resolve));
        if (killCode !== 0) throw new Error('Windows konnte den Minecraft-Prozess nicht beenden.');
      } else {
        process.kill(pid, 'SIGTERM');
      }
    }
    sendEvent('status', 'Minecraft wird beendet …');
    return { stopping: true };
  } catch (error) {
    throw new Error(`Minecraft konnte nicht über Hypex beendet werden: ${error.message}`);
  }
});

ipcMain.handle('minecraft:bedrock:launch', async () => {
  if (process.platform !== 'win32') {
    throw new Error('Der Bedrock-Start aus Hypex wird derzeit nur unter Windows unterstützt.');
  }
  try {
    // Startet ausschließlich die installierte offizielle Minecraft-for-Windows-App.
    // Hypex übernimmt weder Store-Lizenzprüfung noch Microsoft-/Xbox-Anmeldung.
    await shell.openExternal('minecraft://');
    return { launched: true, message: 'Die offizielle Minecraft-Bedrock-App wurde angefordert.' };
  } catch (error) {
    throw new Error('Minecraft for Windows konnte nicht geöffnet werden. Installiere die offizielle Bedrock-App über Microsoft Store/Xbox und melde dich dort mit dem Konto an, das die Bedrock-Lizenz besitzt.');
  }
});

ipcMain.handle('minecraft:launch', async (_event, profileId) => {
  if (runningLauncher) throw new Error('Minecraft wird bereits gestartet.');
  if (!microsoftAccount) throw new Error('Bitte melde dich zuerst mit deinem Microsoft-Konto an.');
  try {
    const auth = new MicrosoftAuth(mainWindow);
    const valid = await auth.validate(microsoftAccount);
    if (!valid) {
      microsoftAccount = await auth.refresh(microsoftAccount);
      await saveAccount(microsoftAccount);
    }
  } catch (error) {
    throw new Error(`Microsoft-Anmeldung ist abgelaufen. Bitte melde dich erneut an. (${error?.message || 'Token konnte nicht erneuert werden.'})`);
  }

  const profile = await getSelectedProfile(profileId);
  const settings = await getSettings();
  await ensureInstanceFolders(profile);
  let loader = { loader: 'vanilla' };
  if (profile.loader === 'fabric') {
    sendEvent('status', `Fabric für Minecraft ${profile.gameVersion} wird vorbereitet …`);
    loader = { loader: 'fabric', version: await getFabricLoaderVersion(profile.gameVersion) };
  }

  const launcher = new Launcher({
    root: ROOT_NAME,
    account: microsoftAccount,
    profile: {
      slug: profile.slug,
      name: profile.name,
      minecraft: { version: profile.gameVersion, loader }
    },
    storage: 'isolated',
    cleaning: {
      enabled: false,
      ignored: ['mods/', 'resourcepacks/', 'shaderpacks/', 'config/', 'options.txt', 'saves/', 'screenshots/']
    },
    java: { install: 'auto' },
    memory: { min: 1024, max: settings.ramGb * 1024 },
    window: { width: 1280, height: 720, fullscreen: false }
  });
  // Diagnose the exact path used by EML and create the content folders there.
  const actualGameDir = path.resolve(launcher.config.root);
  runningGameDir = actualGameDir;
  await fs.mkdir(actualGameDir, { recursive: true });
  for (const config of Object.values(CONTENT_TYPES)) {
    await fs.mkdir(path.join(actualGameDir, config.folder), { recursive: true });
  }

  const eventMap = [
    ['launch_compute_download', 'Prüfe Minecraft-Dateien …'],
    ['launch_install_loader', 'Installiere Mod-Loader …'],
    ['launch_check_java', 'Prüfe Java …'],
    ['launch_copy_assets', 'Bereite Spieldateien vor …'],
    ['launch_extract_natives', 'Entpacke Spieldateien …'],
    ['launch_patch_loader', 'Richte Fabric ein …'],
    ['launch_launch', 'Minecraft wird gestartet …']
  ];
  for (const [event, message] of eventMap) launcher.on(event, () => sendEvent('status', message));
  launcher.on('launch_download', (progress) => {
    const total = progress?.total?.size || 0;
    const downloaded = progress?.downloaded?.size || 0;
    const percent = total > 0 ? Math.min(100, Math.round(downloaded / total * 100)) : null;
    sendEvent('progress', 'Minecraft-Dateien werden heruntergeladen …', { percent });
  });
  launcher.on('download_progress', (progress) => sendEvent('status', `Lade ${progress?.filename || progress?.type || 'Datei'} …`));
  launcher.on('launch_data', (line) => {
    const text = String(line || '').trim();
    if (text) sendEvent('log', text.slice(0, 240));
  });
  launcher.on('launch_crash', (crash) => sendEvent('error', `Minecraft ist abgestürzt (Code ${crash?.exitCode ?? 'unbekannt'}).`));
  launcher.on('launch_close', (code) => {
    runningLauncher = false;
    runningGameController = null;
    runningGameDir = null;
    sendEvent('closed', `Minecraft wurde beendet (Code ${code}).`);
  });

  runningLauncher = true;
  runningGameController = launcher;
  sendEvent('status', `${profile.name}: Minecraft wird vorbereitet …`);
  try {
    const launchResult = await launcher.launch();
    if (launchResult && typeof launchResult === 'object') runningGameController = launchResult;
    sendEvent('status', 'Minecraft wurde gestartet. Viel Spaß!');
    return { started: true };
  } catch (error) {
    runningLauncher = false;
    runningGameController = null;
    runningGameDir = null;
    sendEvent('error', error?.message || 'Minecraft konnte nicht gestartet werden.');
    throw new Error(error?.message || 'Minecraft konnte nicht gestartet werden.');
  }
});

ipcMain.handle('content:search', async (_event, { query, profileId, contentType }) => {
  const profile = await getSelectedProfile(profileId);
  return searchModrinth(query, profile, contentType);
});

ipcMain.handle('content:install', async (_event, { projectId, profileId, contentType }) => {
  const profile = await getSelectedProfile(profileId);
  const config = getContentConfig(contentType);
  const version = await fetchModrinthVersion(projectId, profile, contentType);
  const installed = new Set();
  if (contentType === 'mod') {
    await downloadModVersion(version, profile, installed);
  } else {
    const file = (version.files || []).find((item) => item.primary) || version.files?.[0];
    await downloadContentFile(file, profile, contentType, installed);
  }
  if (installed.size === 0) throw new Error(`Modrinth hat keine passende ${config.label}-Datei geliefert.`);
  const targetDir = await contentPath(profile, contentType);
  const savedFiles = [];
  for (const filename of installed) {
    const filePath = path.join(targetDir, filename);
    const stat = await fs.stat(filePath).catch(() => null);
    if (stat?.isFile() && stat.size > 0) savedFiles.push(filename);
  }
  if (!savedFiles.length) throw new Error(`Die ${config.label} konnten nicht im Ordner dieser Instanz nachgewiesen werden.`);
  const indexFile = path.join(await instancePath(profile), '.hypex-installed-content.json');
  const index = await readJson(indexFile, {});
  index[contentType] = index[contentType] || {};
  const primaryFile = (version.files || []).find((item) => item.primary) || version.files?.[0];
  const mainFilename = primaryFile?.filename ? safeContentFilename(primaryFile.filename, contentType) : savedFiles[0];
  index[contentType][String(projectId)] = { files: savedFiles, mainFile: mainFilename, installedAt: Date.now() };
  await writeJson(indexFile, index);
  sendEvent('status', `${savedFiles.length} ${config.label}-Datei(en) in ${profile.name} gespeichert.`);
  return { installed: savedFiles, directory: targetDir, profileName: profile.name };
});

ipcMain.handle('content:list', async (_event, { profileId, contentType }) => {
  const profile = await getSelectedProfile(profileId);
  const dir = await contentPath(profile, contentType);
  await fs.mkdir(dir, { recursive: true });
  const files = await fs.readdir(dir, { withFileTypes: true });
  const allowed = getContentConfig(contentType).extensions;
  const index = await readJson(path.join(await instancePath(profile), '.hypex-installed-content.json'), {});
  const projectFiles = index[contentType] || {};
  const result = [];
  for (const entry of files) {
    if (!entry.isFile() || !allowed.includes(path.extname(entry.name).toLowerCase())) continue;
    const info = await fs.stat(path.join(dir, entry.name));
    const projectIds = Object.entries(projectFiles).filter(([, record]) => record.mainFile ? record.mainFile === entry.name : Array.isArray(record.files) && record.files.includes(entry.name)).map(([id]) => id);
    result.push({ filename: entry.name, size: info.size, projectIds });
  }
  return result.sort((a, b) => a.filename.localeCompare(b.filename));
});

ipcMain.handle('content:remove', async (_event, { filename, profileId, contentType }) => {
  const profile = await getSelectedProfile(profileId);
  const safe = safeContentFilename(filename, contentType);
  await fs.rm(path.join(await contentPath(profile, contentType), safe), { force: true });
  const indexFile = path.join(await instancePath(profile), '.hypex-installed-content.json');
  const index = await readJson(indexFile, {});
  for (const [projectId, record] of Object.entries(index[contentType] || {})) {
    record.files = (record.files || []).filter((item) => item !== safe);
    if (!record.files.length || record.mainFile === safe) delete index[contentType][projectId];
  }
  await writeJson(indexFile, index);
  return true;
});

ipcMain.handle('content:upload', async (_event, { profileId, contentType }) => {
  const profile = await getSelectedProfile(profileId);
  const config = getContentConfig(contentType);
  const result = await dialog.showOpenDialog(mainWindow, {
    title: `${config.label}-Datei auswählen`,
    properties: ['openFile'],
    filters: [{ name: config.label, extensions: config.extensions.map((item) => item.slice(1)) }]
  });
  if (result.canceled || !result.filePaths?.[0]) return { canceled: true };
  const source = result.filePaths[0];
  const stat = await fs.stat(source);
  if (stat.size > MAX_UPLOAD_BYTES) throw new Error('Die Datei ist größer als 500 MB.');
  const filename = safeContentFilename(path.basename(source), contentType);
  const targetDir = await contentPath(profile, contentType);
  await fs.mkdir(targetDir, { recursive: true });
  const target = path.join(targetDir, filename);
  try {
    await fs.access(target);
    throw new Error('Eine Datei mit diesem Namen ist bereits vorhanden.');
  } catch (error) {
    if (error?.message === 'Eine Datei mit diesem Namen ist bereits vorhanden.') throw error;
  }
  await fs.copyFile(source, target);
  return { canceled: false, filename, size: stat.size };
});

ipcMain.handle('texture:load', async () => {
  const project = await readJson(dataFile('texture-pack-project.json'), { name: 'Mein Hypex Texture Pack', textures: [] });
  try { return validateTextureProject(project); } catch { return { name: 'Mein Hypex Texture Pack', textures: [] }; }
});

ipcMain.handle('texture:save', async (_event, incoming) => {
  const project = validateTextureProject(incoming);
  await writeJson(dataFile('texture-pack-project.json'), project);
  return { name: project.name, count: project.textures.length };
});

ipcMain.handle('texture:install', async (_event, input) => {
  const project = validateTextureProject(input?.project);
  const profile = await getSelectedProfile(input?.profileId);
  const resourcepacksDir = await contentPath(profile, 'resourcepack');
  const baseFolderName = safePackSlug(project.name);
  const meta = createPackMetadata(project.name, profile.gameVersion);
  const markerName = '.hypex-texture-pack';
  const markerText = 'HYPEX_TEXTURE_PACK_STUDIO_V1';
  let packFolderName = baseFolderName;
  let targetDir = path.join(resourcepacksDir, packFolderName);
  let replaceHypexPack = false;

  await fs.mkdir(resourcepacksDir, { recursive: true });
  // Nur einen früher von Hypex erzeugten Pack-Ordner ersetzen. Fremde Ordner bleiben unangetastet.
  for (let suffix = 0; suffix < 50; suffix++) {
    packFolderName = suffix === 0 ? baseFolderName : `${baseFolderName}-hypex${suffix > 1 ? `-${suffix}` : ''}`.slice(0, 60);
    targetDir = path.join(resourcepacksDir, packFolderName);
    try {
      const marker = await fs.readFile(path.join(targetDir, markerName), 'utf8');
      if (marker === markerText) { replaceHypexPack = true; break; }
    } catch { /* Ordner existiert nicht oder gehört nicht Hypex. */ }
    try {
      await fs.access(targetDir);
    } catch {
      replaceHypexPack = false;
      break;
    }
  }
  if (replaceHypexPack) await fs.rm(targetDir, { recursive: true, force: true });
  else {
    try { await fs.access(targetDir); throw new Error('Es konnte kein freier Ordnername für das Texture Pack gefunden werden.'); }
    catch (error) { if (error?.message?.startsWith('Es konnte kein freier Ordnername')) throw error; }
  }

  for (const texture of project.textures) {
    const textureDir = path.join(targetDir, 'assets', 'minecraft', 'textures', texture.category);
    await fs.mkdir(textureDir, { recursive: true });
    const bytes = Buffer.from(texture.dataUrl.slice('data:image/png;base64,'.length), 'base64');
    await fs.writeFile(path.join(textureDir, `${texture.filename}.png`), bytes);
  }
  await fs.writeFile(path.join(targetDir, 'pack.mcmeta'), JSON.stringify(meta, null, 2), 'utf8');
  await fs.writeFile(path.join(targetDir, markerName), markerText, 'utf8');
  await writeJson(dataFile('texture-pack-project.json'), project);
  return { folderName: packFolderName, profileName: profile.name, gameVersion: profile.gameVersion, count: project.textures.length };
});

ipcMain.handle('folder:open', async (_event, profileId) => {
  const profile = await getSelectedProfile(profileId);
  const dir = await instancePath(profile);
  await fs.mkdir(dir, { recursive: true });
  const result = await shell.openPath(dir);
  if (result) throw new Error(result);
  return true;
});



// Server-Manager API
ipcMain.handle('server:config:get', async () => getServerConfig());
ipcMain.handle('server:config:save', async (_event, input) => {
  const config = validateServerConfig(input);
  await writeJson(serverConfigPath(), config);
  if (serverProcess) await writeServerProperties(config); // server.properties wird aktualisiert; wirksam nach Neustart.
  return config;
});
ipcMain.handle('server:start', async () => startLocalServer());
ipcMain.handle('server:stop', async () => stopLocalServer());
ipcMain.handle('server:restart', async () => { await stopLocalServer(); return startLocalServer(); });
ipcMain.handle('server:command', async (_event, command) => {
  if (!serverProcess || serverProcess.killed) throw new Error('Der Server läuft nicht.');
  const line = String(command || '').trim();
  if (!line || line.length > 300 || /[\r\n]/.test(line)) throw new Error('Ungültiger Konsolenbefehl.');
  serverProcess.stdin.write(line + '\n');
  return true;
});
ipcMain.handle('server:status', async () => ({ running: Boolean(serverProcess && !serverProcess.killed), directory: serverDirectory() }));
ipcMain.handle('server:open-folder', async () => { const dir = serverDirectory(); await fs.mkdir(dir,{recursive:true}); const result=await shell.openPath(dir); if(result) throw new Error(result); return true; });

// Replay Studio API
ipcMain.handle('media:settings:get', async () => ({ ...clipShortcutSettings }));
ipcMain.handle('media:settings:save', async (_event, input) => saveMediaSettings(input));
ipcMain.handle('media:shortcuts:set', async (_event, enabled) => {
  clipShortcutsEnabled = Boolean(enabled);
  const success = registerClipShortcuts(clipShortcutsEnabled);
  if (!success) { clipShortcutsEnabled = false; registerClipShortcuts(false); throw new Error('Mindestens eine Replay-Taste ist systemweit belegt. Wähle andere Keybinds.'); }
  return true;
});
ipcMain.handle('media:sources', async () => {
  const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 240, height: 140 }, fetchWindowIcons: false });
  return sources.map((source) => ({ id: source.id, name: source.name, thumbnail: source.thumbnail?.toDataURL?.() || '' }));
});
ipcMain.handle('media:save', async (_event, input) => {
  const category = input?.category;
  const extension = category === 'Screenshots' ? 'png' : 'webm';
  if (!['Screenshots','Videos'].includes(category)) throw new Error('Ungültige Medienkategorie.');
  const bytes = Buffer.from(input?.bytes || []);
  if (!bytes.length || bytes.length > 300 * 1024 * 1024) throw new Error('Die Aufnahme ist leer oder größer als 300 MB.');
  const dir = mediaDirectory(category); await fs.mkdir(dir,{recursive:true});
  const stamp = new Date().toISOString().replace(/[:.]/g,'-');
  const file = path.join(dir, `${category === 'Videos' ? 'Hypex-Clip' : 'Hypex-Screenshot'}-${stamp}.${extension}`);
  await fs.writeFile(file, bytes);
  const stat = await fs.stat(file);
  return { name: path.basename(file), size: stat.size, url: pathToFileURL(file).href, category };
});
ipcMain.handle('media:list', async (_event, category) => {
  const categories = category ? [category] : ['Videos','Screenshots'];
  const result = [];
  for (const item of categories) {
    const dir = mediaDirectory(item); await fs.mkdir(dir,{recursive:true});
    const entries = await fs.readdir(dir,{withFileTypes:true});
    for (const entry of entries) {
      if (!entry.isFile() || !/\.(webm|png)$/i.test(entry.name)) continue;
      const file = path.join(dir, entry.name); const stat = await fs.stat(file);
      result.push({ name: entry.name, category: item, size: stat.size, modified: stat.mtimeMs, url: pathToFileURL(file).href });
    }
  }
  return result.sort((a,b) => b.modified-a.modified);
});
ipcMain.handle('media:delete', async (_event, input) => {
  const category = input?.category; const name = safeMediaFilename(input?.name);
  const dir = mediaDirectory(category); const file = path.join(dir,name);
  if (path.dirname(file) !== dir) throw new Error('Ungültiger Medienpfad.');
  await fs.rm(file,{force:true}); return true;
});
ipcMain.handle('media:open', async (_event, input) => {
  const category = input?.category; const name = safeMediaFilename(input?.name);
  const file = path.join(mediaDirectory(category),name);
  const result = await shell.openPath(file); if (result) throw new Error(result); return true;
});

ipcMain.handle('update:install', async () => {
  if (!app.isPackaged) throw new Error('Updates funktionieren erst in der installierten Hypex-Version.');
  autoUpdater.quitAndInstall(false, true);
  return true;
});


ipcMain.handle('app:open-external', async (_event, rawUrl) => {
  const url = new URL(String(rawUrl || ''));
  if (url.protocol !== 'https:' || url.hostname !== 'www.minecraft.net') throw new Error('Nur die offizielle Minecraft-Webseite ist erlaubt.');
  await shell.openExternal(url.toString());
  return true;
});
