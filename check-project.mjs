import { readFile, access } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

const root = process.cwd();
const errors = [];
const requiredFiles = [
  'electron/main.js',
  'electron/preload.cjs',
  'src/index.html',
  'src/renderer.js',
  'src/styles.css',
  'server.mjs',
  'assets/hypex.ico',
  'assets/hypex.png',
  '.github/workflows/build.yml'
];

for (const file of requiredFiles) {
  try { await access(path.join(root, file)); }
  catch { errors.push(`Fehlende Projektdatei: ${file}`); }
}

const [pkgText, html, renderer, preload, workflow] = await Promise.all([
  readFile(path.join(root, 'package.json'), 'utf8'),
  readFile(path.join(root, 'src/index.html'), 'utf8'),
  readFile(path.join(root, 'src/renderer.js'), 'utf8'),
  readFile(path.join(root, 'electron/preload.cjs'), 'utf8'),
  readFile(path.join(root, '.github/workflows/build.yml'), 'utf8')
]);

let pkg;
try { pkg = JSON.parse(pkgText); }
catch (error) { errors.push(`package.json ist kein gültiges JSON: ${error.message}`); }

if (pkg) {
  if (pkg.main !== 'electron/main.js') errors.push('package.json zeigt nicht auf electron/main.js.');
  if (pkg.version !== '1.0.0') errors.push(`Unerwartete Version in package.json: ${pkg.version}`);
  if (!pkg.build?.publish?.some((entry) => entry.provider === 'github' && entry.owner === 'hdbsbdbdbbddbdn' && entry.repo === 'MInecraft-Launcher-Hypex-')) {
    errors.push('GitHub-Publish-Konfiguration für das bisherige Hypex-Repository fehlt.');
  }
}

const htmlIds = new Set([...html.matchAll(/\bid=["']([^"']+)["']/g)].map((match) => match[1]));
const usedIds = new Set([...renderer.matchAll(/\$\(["']([^"']+)["']\)/g)].map((match) => match[1]));
for (const id of usedIds) if (!htmlIds.has(id)) errors.push(`Renderer-Element #${id} fehlt in src/index.html.`);

const apiBlock = preload.match(/contextBridge\.exposeInMainWorld\('hypex',\s*\{([\s\S]*?)\n\}\);/);
if (!apiBlock) {
  errors.push('Die sichere Hypex-API wurde in preload.cjs nicht gefunden.');
} else {
  const exposedMethods = new Set([...apiBlock[1].matchAll(/^\s*([A-Za-z_$][\w$]*)\s*:/gm)].map((match) => match[1]));
  const usedMethods = new Set([...renderer.matchAll(/window\.hypex\.([A-Za-z_$][\w$]*)/g)].map((match) => match[1]));
  for (const method of usedMethods) if (!exposedMethods.has(method)) errors.push(`Renderer-API window.hypex.${method} fehlt in preload.cjs.`);
}

const main = await readFile(path.join(root, 'electron/main.js'), 'utf8');
const invokedChannels = new Set([...preload.matchAll(/ipcRenderer\.invoke\(['"]([^'"]+)['"]/g)].map((match) => match[1]));
const handledChannels = new Set([...main.matchAll(/ipcMain\.handle\(['"]([^'"]+)['"]/g)].map((match) => match[1]));
for (const channel of invokedChannels) if (!handledChannels.has(channel)) errors.push(`IPC-Kanal \`${channel}\` wird im Hauptprozess nicht behandelt.`);

if (!workflow.includes('release:') || !workflow.includes('types: [published]')) errors.push('GitHub-Release-Trigger fehlt im Build-Workflow.');
if (!workflow.includes('GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}')) errors.push('Der GitHub-Release-Build verwendet nicht GITHUB_TOKEN.');
if (!workflow.includes('actions/upload-artifact@v4')) errors.push('Der Test-Build lädt kein GitHub-Actions-Artefakt hoch.');

if (errors.length) {
  console.error('Hypex-Projektprüfung fehlgeschlagen:');
  for (const error of errors) console.error(`- ${error}`);
  process.exitCode = 1;
} else {
  console.log(`Hypex-Projektprüfung bestanden: ${requiredFiles.length} Pflichtdateien, ${usedIds.size} HTML-Elemente, GitHub-API und Release-Konfiguration geprüft.`);
}
