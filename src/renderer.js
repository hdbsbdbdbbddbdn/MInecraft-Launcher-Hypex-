const $ = (id) => document.getElementById(id);
let appState = { profiles: [], settings: {}, account: null, versions: [], latest: null, appVersion: '1.0.0', presenceUrl: '' };
let presenceState = { configured: false, connected: false, onlineCount: null, message: 'Nicht verbunden' };
let toastTimer;

function toast(message, error = false) {
  const el = $('toast');
  el.textContent = message;
  el.style.borderColor = error ? '#a85667' : '#4b687d';
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 4200);
}

function selectedProfile() {
  return appState.profiles.find((item) => item.id === appState.settings.selectedProfileId) || appState.profiles[0];
}

function currentContentType() {
  return $('contentTypeSelect')?.value || 'mod';
}

function contentTypeLabel(type = currentContentType()) {
  return ({ mod: 'Mods', resourcepack: 'Ressourcenpakete', shader: 'Shader' })[type] || 'Inhalte';
}

function applyTheme() {
  document.documentElement.dataset.theme = appState.settings.theme || 'dark';
  const input = document.querySelector(`input[name="theme"][value="${appState.settings.theme || 'dark'}"]`);
  if (input) input.checked = true;
}

const languageText = {
  de: {},
  en: {
    'Übersicht':'Overview','Instanzen':'Instances','Skin-Studio':'Skin Studio','Server-Manager':'Server Manager','Replay Studio':'Replay Studio','Texture Pack Studio':'Texture Pack Studio','Einstellungen':'Settings',
    'Guten Tag, Spieler.':'Hello, player.','Installieren & Spielen':'Install & Play','Spiel stoppen':'Stop Game','Instanzen verwalten':'Manage Instances','Alle Instanzen':'All Instances','Instanz auswählen':'Select instance','Arbeitsspeicher':'Memory','RAM-Limit':'RAM limit','Sprache':'Language','Anzeigesprache':'Display language','Wähle die Sprache der Launcher-Oberfläche.':'Choose the language of the launcher interface.','Design & Theme':'Appearance & Theme','Wähle das Erscheinungsbild deines Launchers.':'Choose your launcher appearance.','Microsoft-Konto':'Microsoft Account','Mit Microsoft anmelden':'Sign in with Microsoft','Nicht angemeldet':'Not signed in','Server starten':'Start Server','Stoppen':'Stop','Neustarten':'Restart','Videos':'Videos','Screenshots':'Screenshots','Meine Videos':'My Videos','Minecraft starten':'Start Minecraft'
  },
  fr: {
    'Übersicht':'Accueil','Instanzen':'Instances','Skin-Studio':'Atelier de skins','Server-Manager':'Gestionnaire de serveur','Replay Studio':'Studio Replay','Texture Pack Studio':'Atelier de packs de textures','Einstellungen':'Paramètres',
    'Guten Tag, Spieler.':'Bonjour, joueur.','Installieren & Spielen':'Installer et jouer','Spiel stoppen':'Arrêter le jeu','Instanzen verwalten':'Gérer les instances','Alle Instanzen':'Toutes les instances','Instanz auswählen':'Choisir une instance','Arbeitsspeicher':'Mémoire','RAM-Limit':'Limite de RAM','Sprache':'Langue','Anzeigesprache':'Langue d’affichage','Wähle die Sprache der Launcher-Oberfläche.':'Choisissez la langue de l’interface du launcher.','Design & Theme':'Apparence et thème','Wähle das Erscheinungsbild deines Launchers.':'Choisissez l’apparence de votre launcher.','Microsoft-Konto':'Compte Microsoft','Mit Microsoft anmelden':'Se connecter avec Microsoft','Nicht angemeldet':'Non connecté','Server starten':'Démarrer le serveur','Stoppen':'Arrêter','Neustarten':'Redémarrer','Videos':'Vidéos','Screenshots':'Captures d’écran','Meine Videos':'Mes vidéos','Minecraft starten':'Démarrer Minecraft'
  }
};
function applyLanguage(language = 'de') {
  const dict = languageText[language] || languageText.de;
  document.documentElement.lang = language;
  // Translate exact standalone text nodes, leaving dynamic content and user data intact.
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const nodes = []; while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const node of nodes) {
    const raw = node.nodeValue;
    const trimmed = raw.trim();
    if (!trimmed || !dict[trimmed]) continue;
    node.nodeValue = raw.replace(trimmed, dict[trimmed]);
  }
  const settingsTitle = $('settingsPageTitle');
  const settingsDescription = $('settingsPageDescription');
  if (settingsTitle) settingsTitle.textContent = language === 'en' ? 'Settings' : language === 'fr' ? 'Paramètres' : 'Einstellungen';
  if (settingsDescription) settingsDescription.textContent = language === 'en' ? 'Adjust Hypex to your PC and your style.' : language === 'fr' ? 'Adaptez Hypex à votre PC et à votre style.' : 'Stimme Hypex auf deinen PC und deinen Stil ab.';
}

function isAdminUser() {
  return Boolean(appState.account?.uuid && appState.account?.role === 'admin');
}

function renderAdminAccess() {
  const allowed = isAdminUser();
  const nav = $('adminNavItem');
  if (nav) nav.hidden = !allowed;
  if (!allowed && $('page-admin')?.classList.contains('active')) showPage('home');
  if (allowed) {
    $('adminAccountName').textContent = appState.account.name;
    $('adminAccountUuid').textContent = `Minecraft-UUID: ${appState.account.uuid}`;
    loadAdminRoles().catch((error) => toast(error.message, true));
  }
}

async function loadAdminRoles() {
  if (!isAdminUser()) return;
  const roles = await window.hypex.listAdminRoles();
  $('adminRoleCount').textContent = String(roles.length);
  $('adminRoleList').innerHTML = roles.length ? roles.map((item) => `<div class="admin-role-row"><strong>${escapeHtml(item.username)}</strong><span class="role-chip role-${escapeHtml(item.role)}">${escapeHtml(({ player: 'Spieler', creator: 'Creator', supporter: 'Supporter', admin: 'Admin' })[item.role] || item.role)}</span><button class="small-action danger" data-remove-role="${escapeHtml(item.username)}">Entziehen</button></div>`).join('') : '<div class="empty-state">Noch keine zusätzlichen Rollen vergeben.</div>';
}

async function saveAdminRole() {
  if (!isAdminUser()) return toast('Du hast keine Admin-Rechte.', true);
  const username = $('adminPlayerName').value.trim();
  const role = $('adminRoleSelect').value;
  try {
    await window.hypex.setAdminRole(username, role);
    $('adminPlayerName').value = '';
    await loadAdminRoles();
    toast(role === 'player' ? `Zusätzliche Rechte für ${username} entfernt.` : `${username} hat jetzt die Rolle ${role}.`);
  } catch (error) { toast(error.message, true); }
}

function renderPresence() {
  const count = presenceState.connected && Number.isInteger(presenceState.onlineCount) ? `Hypex online: ${presenceState.onlineCount}` : 'Hypex online: –';
  $('presenceCount').textContent = count;
  $('presenceDot').classList.toggle('presence-live', Boolean(presenceState.connected));
  $('presenceDot').classList.toggle('presence-offline', !presenceState.connected);
  $('presencePill').title = presenceState.message || (presenceState.connected ? 'Gemeinsamer Online-Zähler verbunden' : 'Online-Zähler nicht verbunden');
  $('presenceSettingsStatus').textContent = presenceState.connected ? `Live verbunden · ${presenceState.onlineCount} Launcher online` : (presenceState.configured ? `Nicht verbunden: ${presenceState.message}` : 'Nicht verbunden – Online-Zähler noch nicht eingerichtet.');
}

function setAccountUI() {
  const name = appState.account?.name || 'Nicht angemeldet';
  $('accountName').textContent = name;
  $('avatar').textContent = appState.account?.name?.slice(0, 1)?.toUpperCase() || '?';
  $('accountStatus').textContent = appState.account ? 'Verbunden' : 'Nicht verbunden';
  $('settingsAccount').textContent = appState.account ? `Angemeldet als ${appState.account.name}` : 'Nicht angemeldet';
  $('accountButton').title = appState.account ? 'Konto verwalten / abmelden' : 'Mit Microsoft anmelden';
  $('settingsAccountButton').textContent = appState.account ? 'Abmelden' : 'Mit Microsoft anmelden';
  renderAdminAccess();
}

function renderProfileOptions() {
  const profile = selectedProfile();
  const options = appState.profiles.map((item) => `<option value="${escapeHtml(item.id)}" ${item.id === profile?.id ? 'selected' : ''}>${escapeHtml(item.name)}</option>`).join('');
  $('homeProfileSelect').innerHTML = options;
  $('profileCount').textContent = String(appState.profiles.length);
  $('profileCountPanel').textContent = String(appState.profiles.length);
  if (profile) {
    $('homeProfileName').textContent = profile.name;
    $('homeProfileMeta').textContent = `Minecraft Java · ${profile.loader === 'fabric' ? 'Fabric' : 'Vanilla'} · ${profile.preset || 'Eigene Instanz'}`;
    $('homeVersion').textContent = profile.gameVersion;
    $('homeLoader').textContent = profile.loader === 'fabric' ? 'Fabric' : 'Vanilla';
    $('homeRam').textContent = `${appState.settings.ramGb || 4} GB`;
    $('modVersionChip').textContent = `Minecraft ${profile.gameVersion}`;
    $('profilesBadge').textContent = String(appState.profiles.length);
  }
  renderProfileList();
  if ($('page-instance')?.classList.contains('active')) renderInstanceHeader();
}

function renderProfileList() {
  const active = selectedProfile();
  if (!appState.profiles.length) {
    $('profileList').innerHTML = '<div class="empty-state">Noch keine Instanzen vorhanden. Erstelle rechts deine erste Instanz.</div>';
    return;
  }
  $('profileList').innerHTML = appState.profiles.map((profile) => `
    <article class="instance-card ${profile.id === active?.id ? 'selected' : ''}">
      <div class="instance-card-top"><div class="instance-card-icon">${profile.preset === 'SMP' ? '◇' : '▦'}</div><span class="instance-card-status"><i class="tiny-dot green"></i>${profile.id === active?.id ? 'Ausgewählt' : 'Gespeichert'}</span></div>
      <div class="instance-card-copy"><strong>${escapeHtml(profile.name)}</strong><p>Minecraft ${escapeHtml(profile.gameVersion)} · ${profile.loader === 'fabric' ? 'Fabric' : 'Vanilla'}</p><small>${escapeHtml(profile.preset || 'Eigene Konfiguration')}</small></div>
      <div class="instance-card-actions"><button class="primary-btn instance-open-button" data-open-profile="${escapeHtml(profile.id)}">Öffnen <span>→</span></button>${appState.profiles.length > 1 ? `<button class="small-action danger" data-delete-profile="${escapeHtml(profile.id)}" title="Instanz aus Hypex entfernen">×</button>` : ''}</div>
    </article>`).join('');
}

function renderInstanceHeader() {
  const profile = selectedProfile();
  if (!profile || !$('instanceDetailName')) return;
  $('instanceDetailName').textContent = profile.name;
  $('instanceDetailMeta').textContent = `${profile.preset || 'Eigene Konfiguration'} · eigene Dateien und Mods`;
  $('instanceDetailVersion').textContent = `Minecraft ${profile.gameVersion}`;
  $('instanceDetailLoader').textContent = profile.loader === 'fabric' ? 'Fabric' : 'Vanilla';
  $('instanceDetailPreset').textContent = profile.preset || 'Eigene Konfiguration';
  $('modVersionChip').textContent = `Minecraft ${profile.gameVersion}`;
  syncContentControls();
}

function syncContentControls() {
  const profile = selectedProfile();
  if (!profile || !$('modSearch')) return;
  const modBlocked = currentContentType() === 'mod' && profile.loader !== 'fabric';
  $('modSearch').disabled = modBlocked;
  $('searchModsButton').disabled = modBlocked;
  $('modSearch').placeholder = modBlocked ? 'Für Mods benötigst du eine Fabric-Instanz.' : (currentContentType() === 'mod' ? 'Mods suchen … z. B. Sodium, Zoomify' : currentContentType() === 'resourcepack' ? 'Ressourcenpakete suchen …' : 'Shader suchen …');
  $('instanceModHint').textContent = modBlocked
    ? 'Diese Instanz verwendet Vanilla. Erstelle eine Fabric-Instanz, wenn du Mods installieren möchtest. Ressourcenpakete funktionieren weiterhin.'
    : `Downloads werden in ${profile.name} gespeichert – nicht in einer anderen Instanz.`;
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

function showPage(name) {
  if (name === 'admin' && !isAdminUser()) return toast('Dieser Bereich ist nur für das Admin-Konto verfügbar.', true);
  if (name === 'instance' && !selectedProfile()) return showPage('profiles');
  document.querySelectorAll('.page').forEach((page) => page.classList.toggle('active', page.id === `page-${name}`));
  const navName = name === 'instance' ? 'profiles' : name;
  document.querySelectorAll('.nav-item').forEach((button) => button.classList.toggle('active', button.dataset.page === navName));
  const labels = {
    home: ['WORKSPACE / ÜBERSICHT', 'Hypex Launcher'],
    profiles: ['WORKSPACE / INSTANZEN', 'Deine Minecraft-Instanzen'],
    skin: ['WORKSPACE / SKIN-STUDIO', 'Skin-Studio'],
    server: ['HYPEX / SERVER-MANAGER', 'Server-Manager'],
    clips: ['HYPEX / REPLAY-STUDIO', 'Clips & Screenshots'],
    textures: ['WORKSPACE / TEXTURE PACK STUDIO', 'Texture Pack Studio'],
    admin: ['HYPEX / ADMIN-CENTER', 'Admin-Center'],
    settings: ['WORKSPACE / EINSTELLUNGEN', 'Einstellungen']
  };
  if (name === 'clips') { refreshCaptureSources().catch(() => {}); refreshMediaLibrary().catch(() => {}); }
  if (name === 'server') { loadServerSettings().catch(() => {}); }
  if (name === 'instance') {
    const profile = selectedProfile();
    $('breadcrumb').textContent = `INSTANZ / ${profile.name.toUpperCase()}`;
    $('page-title').textContent = profile.name;
  } else {
    $('breadcrumb').textContent = labels[name][0];
    $('page-title').textContent = labels[name][1];
  }
}

async function openProfile(id) {
  const profile = appState.profiles.find((item) => item.id === id);
  if (!profile) return toast('Diese Instanz wurde nicht gefunden.', true);
  try {
    if (appState.settings.selectedProfileId !== id) appState.settings = await window.hypex.selectProfile(id);
    renderProfileOptions();
    renderInstanceHeader();
    $('modSearch').value = '';
    $('modResults').innerHTML = '<div class="empty-state">Suche auf Modrinth nach Mods, die zu dieser Instanz passen.</div>';
    showPage('instance');
    await refreshInstalledContent();
  } catch (error) {
    toast(error.message || 'Instanz konnte nicht geöffnet werden.', true);
  }
}

async function refreshInstalledContent() {
  const profile = selectedProfile();
  if (!profile) return;
  const type = currentContentType();
  try {
    const files = await window.hypex.listContent(profile.id, type);
    $('modCount').textContent = String(files.length);
    $('installedHeading').textContent = `Installierte ${contentTypeLabel(type)}`;
    if ($('contentIntroTitle')) $('contentIntroTitle').textContent = type === 'mod' ? 'Mods hinzufügen' : type === 'resourcepack' ? 'Ressourcenpakete' : 'Shader hinzufügen';
    if (!files.length) {
      $('installedMods').innerHTML = `<div class="empty-state">Noch keine ${contentTypeLabel(type)} vorhanden.</div>`;
      return;
    }
    $('installedMods').innerHTML = files.map((file) => `<div class="installed-row"><span title="${escapeHtml(file.filename)}">${escapeHtml(file.filename)}</span><small>${formatBytes(file.size)}</small><button data-remove-content="${escapeHtml(file.filename)}" title="Datei entfernen">×</button></div>`).join('');
  } catch (error) {
    $('installedMods').innerHTML = `<div class="empty-state">${escapeHtml(error.message)}</div>`;
  }
}

function formatBytes(bytes) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

async function loadVersions() {
  try {
    const data = await window.hypex.getVersions();
    appState.versions = data.versions;
    appState.latest = data.latest;
    const releases = data.versions.filter((version) => version.type === 'release');
    $('newGameVersion').innerHTML = releases.map((version) => `<option value="${escapeHtml(version.id)}">${escapeHtml(version.id)}</option>`).join('');
    const profile = selectedProfile();
    if (profile && !releases.some((version) => version.id === profile.gameVersion)) {
      const option = document.createElement('option');
      option.value = profile.gameVersion;
      option.textContent = `${profile.gameVersion} (Instanz-Version)`;
      $('newGameVersion').prepend(option);
    }
  } catch (error) {
    $('newGameVersion').innerHTML = '<option value="">Versionen konnten nicht geladen werden</option>';
    toast(`Minecraft-Versionen: ${error.message}`, true);
  }
}

async function login() {
  try {
    const account = await window.hypex.login();
    appState.account = account;
    setAccountUI();
    toast(`Angemeldet als ${account.name}.`);
  } catch (error) {
    toast(error.message || 'Microsoft-Anmeldung fehlgeschlagen.', true);
  }
}

async function accountButtonAction() {
  if (!appState.account) return login();
  if (confirm(`Möchtest du ${appState.account.name} abmelden?`)) {
    try {
      await window.hypex.logout();
      appState.account = null;
      setAccountUI();
      toast('Du wurdest abgemeldet.');
    } catch (error) { toast(error.message, true); }
  }
}

async function createProfile() {
  const name = $('newProfileName').value.trim();
  const gameVersion = $('newGameVersion').value;
  const loader = $('newLoader').value;
  const preset = $('newPreset').value;
  if (!name || !gameVersion) return toast('Bitte Instanznamen und Minecraft-Version auswählen.', true);
  try {
    const result = await window.hypex.createProfile({ name, gameVersion, loader, preset });
    appState.profiles = result.profiles;
    appState.settings = result.settings;
    $('newProfileName').value = '';
    renderProfileOptions();
    await openProfile(result.settings.selectedProfileId);
    toast(`Instanz „${name}“ wurde erstellt. Du kannst jetzt direkt Mods hinzufügen.`);
  } catch (error) { toast(error.message, true); }
}

async function selectProfile(id) {
  try {
    appState.settings = await window.hypex.selectProfile(id);
    renderProfileOptions();
    await refreshInstalledContent();
    toast(`Instanz „${selectedProfile().name}“ ist jetzt aktiv.`);
  } catch (error) { toast(error.message, true); }
}

async function deleteProfile(id) {
  const profile = appState.profiles.find((item) => item.id === id);
  if (!profile || !confirm(`Instanz „${profile.name}“ aus Hypex entfernen? Spielstände und Dateien bleiben vorsichtshalber auf dem PC erhalten.`)) return;
  try {
    const result = await window.hypex.deleteProfile(id);
    appState.profiles = result.profiles;
    appState.settings = result.settings;
    renderProfileOptions();
    await refreshInstalledContent();
    toast('Instanz wurde aus Hypex entfernt. Die Dateien bleiben erhalten.');
  } catch (error) { toast(error.message, true); }
}

async function saveSettings() {
  const theme = document.querySelector('input[name="theme"]:checked')?.value || 'dark';
  const ramGb = Number($('ramSelect').value);
  const language = $('languageSelect')?.value || appState.settings.language || 'de';
  try {
    appState.settings = await window.hypex.saveSettings({ theme, ramGb, language });
    applyLanguage(language);
    applyTheme();
    renderProfileOptions();
    toast('Einstellungen gespeichert.');
  } catch (error) { toast(error.message, true); }
}

async function stopMinecraftFromUi() {
  const buttons = [$('stopGameButton'), $('instanceStopGameButton')].filter(Boolean);
  buttons.forEach((button) => { button.disabled = true; });
  try {
    await window.hypex.stopMinecraft();
    toast('Minecraft wird beendet …');
  } catch (error) {
    toast(error.message || 'Minecraft konnte nicht beendet werden.', true);
  } finally {
    // The closed event below also updates the controls; re-enable briefly if stop failed.
    if (runningGameUi) buttons.forEach((button) => { button.disabled = false; });
  }
}
let runningGameUi = false;
function setGameRunningUi(running) {
  runningGameUi = running;
  [$('stopGameButton'), $('instanceStopGameButton')].filter(Boolean).forEach((button) => { button.disabled = !running; });
  if ($('playButton')) $('playButton').disabled = running;
  if ($('instanceLaunchButton')) $('instanceLaunchButton').disabled = running;
}

async function startMinecraft(profileId = null) {
  if (!appState.account) return toast('Bitte melde dich zuerst mit deinem Microsoft-Konto an.', true);
  const profile = appState.profiles.find((item) => item.id === profileId) || selectedProfile();
  if (!profile) return toast('Bitte erst eine Instanz erstellen.', true);
  $('launchOverlay').hidden = false;
  setGameRunningUi(true);
  $('launchMessage').textContent = `${profile.name} wird vorbereitet …`;
  $('launchProgress').style.width = '0%';
  $('launchHint').textContent = 'Beim ersten Start lädt Hypex Minecraft, Java und Fabric herunter.';
  try {
    await window.hypex.launch(profile.id);
    setGameRunningUi(true);
  } catch (error) {
    setGameRunningUi(false);
    $('launchMessage').textContent = 'Start fehlgeschlagen';
    $('launchHint').textContent = error.message || 'Unbekannter Fehler';
    toast(error.message || 'Minecraft konnte nicht gestartet werden.', true);
  }
}

async function searchContent() {
  const profile = selectedProfile();
  if (!profile) return toast('Bitte erst eine Instanz auswählen.', true);
  const type = currentContentType();
  if (type === 'mod' && profile.loader !== 'fabric') return toast('Die Mod-Suche ist aktuell für Fabric-Instanzen eingerichtet. Wähle eine Fabric-Instanz.', true);
  const query = $('modSearch').value.trim();
  if (!query) return toast('Bitte gib einen Suchbegriff ein.', true);
  $('modResults').innerHTML = `<div class="empty-state">Suche passende ${contentTypeLabel(type)} auf Modrinth …</div>`;
  try {
    const results = await window.hypex.searchContent(query, profile.id, type);
    if (!results.length) {
      $('modResults').innerHTML = `<div class="empty-state">Keine passenden ${contentTypeLabel(type)} gefunden. Prüfe Schreibweise oder Minecraft-Version.</div>`;
      return;
    }
    const installedFiles = await window.hypex.listContent(profile.id, type);
    const installedProjects = new Set(installedFiles.flatMap((file) => file.projectIds || []));
    $('modResults').innerHTML = results.map((item) => {
      const installed = installedProjects.has(item.projectId) || installedFiles.some((file) => file.filename.toLowerCase().includes(String(item.slug || '').toLowerCase()) && item.slug);
      return `<article class="mod-card ${installed ? 'mod-card-installed' : ''}">
        ${item.iconUrl ? `<img class="mod-icon" src="${escapeHtml(item.iconUrl)}" alt="" />` : '<div class="mod-icon mod-icon-placeholder">▧</div>'}
        <div class="mod-copy"><strong>${escapeHtml(item.title)}</strong><p>${escapeHtml(item.description)}</p><div class="mod-meta">${escapeHtml(item.author)} · ${Number(item.downloads || 0).toLocaleString('de-DE')} Downloads</div></div>
        ${installed ? '<span class="installed-status">Hinzugefügt ✓</span>' : `<button class="small-action" data-install-content="${escapeHtml(item.projectId)}">Hinzufügen</button>`}
      </article>`;
    }).join('');
  } catch (error) {
    $('modResults').innerHTML = `<div class="empty-state">Modrinth-Suche fehlgeschlagen: ${escapeHtml(error.message)}</div>`;
  }
}

async function installContent(projectId, button) {
  const profile = selectedProfile();
  const type = currentContentType();
  button.disabled = true;
  button.textContent = 'Lädt …';
  try {
    const result = await window.hypex.installContent(projectId, profile.id, type);
    if (!result.installed?.length) throw new Error('Es wurde keine Datei in der Instanz gespeichert.');
    await refreshInstalledContent();
    toast(`${result.installed.length} Datei(en) in „${profile.name}“ gespeichert.`);
    button.textContent = 'Installiert';
  } catch (error) {
    toast(error.message || 'Inhalt konnte nicht installiert werden.', true);
    button.disabled = false;
    button.textContent = 'Hinzufügen';
  }
}

async function removeContent(filename) {
  const profile = selectedProfile();
  const type = currentContentType();
  if (!confirm(`Möchtest du „${filename}“ aus dieser Instanz entfernen?`)) return;
  try {
    await window.hypex.removeContent(filename, profile.id, type);
    await refreshInstalledContent();
    toast('Datei wurde entfernt.');
  } catch (error) { toast(error.message, true); }
}

async function uploadContent() {
  const profile = selectedProfile();
  if (!profile) return toast('Bitte erst eine Instanz auswählen.', true);
  const type = currentContentType();
  try {
    const result = await window.hypex.uploadContent(profile.id, type);
    if (result.canceled) return;
    await refreshInstalledContent();
    toast(`${result.filename} wurde zur Instanz hinzugefügt.`);
  } catch (error) { toast(error.message || 'Datei konnte nicht hinzugefügt werden.', true); }
}

function showUpdateDialog(version, releaseNotes) {
  $('updateVersion').textContent = `Hypex ${version} wurde heruntergeladen`;
  $('updateNotes').textContent = releaseNotes?.trim() || 'Dieses Update enthält Verbesserungen und Fehlerbehebungen.';
  $('updateOverlay').hidden = false;
}

let skinOriginalImage = null;
let skinImageData = null;
let skinPainting = false;
let skinEraseMode = false;
let skinLastSource = 'empty';
let texturePackProject = { name: 'Mein Hypex Texture Pack', textures: [] };
let activeTextureImageData = null;
let originalTextureImageData = null;
let activeTextureId = null;
let texturePainting = false;
let textureEraseMode = false;

function skinCanvases() { return { editor: $('skinEditorCanvas'), preview: $('skinPreviewCanvas') }; }
function drawSkinCanvases() {
  const { editor, preview } = skinCanvases();
  const ctx = editor.getContext('2d');
  ctx.clearRect(0, 0, 64, 64);
  if (skinImageData) ctx.putImageData(skinImageData, 0, 0);
  const pctx = preview.getContext('2d');
  pctx.imageSmoothingEnabled = false;
  pctx.clearRect(0, 0, preview.width, preview.height);
  if (skinImageData) {
    const temp = document.createElement('canvas'); temp.width = 64; temp.height = 64;
    temp.getContext('2d').putImageData(skinImageData, 0, 0);
    pctx.drawImage(temp, 0, 0, preview.width, preview.height);
    renderSkin3d(temp.toDataURL('image/png'));
  } else {
    renderSkin3d('');
  }
}
function renderSkin3d(dataUrl) {
  const model = $('skin3dModel');
  if (!model) return;
  if (!model.dataset.built) {
    const scale = 8;
    const cubeDefs = [
      {name:'head',w:8,h:8,d:8,x:8,y:0,uv:{front:[8,8,8,8],back:[24,8,8,8],right:[0,8,8,8],left:[16,8,8,8],top:[8,0,8,8],bottom:[16,0,8,8]}},
      {name:'body',w:8,h:12,d:4,x:8,y:8,uv:{front:[20,20,8,12],back:[32,20,8,12],right:[16,20,4,12],left:[28,20,4,12],top:[20,16,8,4],bottom:[28,16,8,4]}},
      {name:'right-arm',w:4,h:12,d:4,x:16,y:8,uv:{front:[44,20,4,12],back:[52,20,4,12],right:[40,20,4,12],left:[48,20,4,12],top:[44,16,4,4],bottom:[48,16,4,4]}},
      {name:'left-arm',w:4,h:12,d:4,x:4,y:8,uv:{front:[36,52,4,12],back:[44,52,4,12],right:[32,52,4,12],left:[40,52,4,12],top:[36,48,4,4],bottom:[40,48,4,4]}},
      {name:'right-leg',w:4,h:12,d:4,x:12,y:20,uv:{front:[4,20,4,12],back:[12,20,4,12],right:[0,20,4,12],left:[8,20,4,12],top:[4,16,4,4],bottom:[8,16,4,4]}},
      {name:'left-leg',w:4,h:12,d:4,x:8,y:20,uv:{front:[20,52,4,12],back:[28,52,4,12],right:[16,52,4,12],left:[24,52,4,12],top:[20,48,4,4],bottom:[24,48,4,4]}}
    ];
    const faces = [
      ['front',(w,h,d)=>[w*scale,h*scale,`translate(-50%,-50%) translateZ(${d*scale/2}px)`]],
      ['back',(w,h,d)=>[w*scale,h*scale,`translate(-50%,-50%) rotateY(180deg) translateZ(${d*scale/2}px)`]],
      ['right',(w,h,d)=>[d*scale,h*scale,`translate(-50%,-50%) rotateY(90deg) translateZ(${w*scale/2}px)`]],
      ['left',(w,h,d)=>[d*scale,h*scale,`translate(-50%,-50%) rotateY(-90deg) translateZ(${w*scale/2}px)`]],
      ['top',(w,h,d)=>[w*scale,d*scale,`translate(-50%,-50%) rotateX(90deg) translateZ(${h*scale/2}px)`]],
      ['bottom',(w,h,d)=>[w*scale,d*scale,`translate(-50%,-50%) rotateX(-90deg) translateZ(${h*scale/2}px)`]]
    ];
    for (const part of cubeDefs) {
      const cube = document.createElement('div'); cube.className = `skin-cube skin-cube-${part.name}`;
      cube.style.width = `${part.w*scale}px`; cube.style.height = `${part.h*scale}px`;
      cube.style.left = `${(12-part.w/2+part.x-8)*scale}px`; cube.style.top = `${part.y*scale}px`;
      for (const [faceName, dimensions] of faces) {
        const face = document.createElement('div'); face.className = `skin-cube-face ${faceName}`;
        const [width,height,transform] = dimensions(part.w,part.h,part.d);
        face.style.width = `${width}px`; face.style.height = `${height}px`; face.style.transform = transform;
        const uv = part.uv[faceName];
        face.dataset.uv = `${uv[0]},${uv[1]},${uv[2]},${uv[3]}`;
        cube.appendChild(face);
      }
      model.appendChild(cube);
    }
    model.dataset.built = 'true';
  }
  model.querySelectorAll('.skin-cube-face').forEach((face) => {
    face.style.backgroundImage = dataUrl ? `url("${dataUrl}")` : 'none';
    face.style.backgroundSize = '512px 512px';
    const [x,y] = face.dataset.uv.split(',').map(Number);
    face.style.backgroundPosition = `${-x*8}px ${-y*8}px`;
    face.style.imageRendering = 'pixelated';
  });
}
function setSkinFromImage(image, label='Eigener Skin') {
  const temp = document.createElement('canvas'); temp.width = 64; temp.height = 64;
  const ctx = temp.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(image, 0, 0, 64, 64);
  skinImageData = ctx.getImageData(0, 0, 64, 64);
  skinOriginalImage = new Image(); skinOriginalImage.src = temp.toDataURL('image/png');
  skinLastSource = 'image';
  $('skinPreviewName').textContent = label;
  drawSkinCanvases();
  $('skinSearchStatus').textContent = `${label} geladen. Du kannst jetzt Pixel bearbeiten.`;
}
async function searchMinecraftSkin() {
  const username = $('skinPlayerSearch').value.trim();
  if (!/^[A-Za-z0-9_]{3,16}$/.test(username)) return toast('Bitte gib einen gültigen Minecraft-Namen ein (3–16 Zeichen).', true);
  $('skinSearchStatus').textContent = `Suche Skin von ${username} …`;
  $('skinSearchButton').disabled = true;
  try {
    const profileResponse = await fetch(`https://api.mojang.com/users/profiles/minecraft/${encodeURIComponent(username)}`);
    if (profileResponse.status === 404) throw new Error('Spielername wurde nicht gefunden.');
    if (!profileResponse.ok) throw new Error('Mojang-Spielersuche ist gerade nicht erreichbar.');
    const profile = await profileResponse.json();
    const skinResponse = await fetch(`https://sessionserver.mojang.com/session/minecraft/profile/${profile.id}`);
    if (!skinResponse.ok) throw new Error('Skin-Profil konnte nicht geladen werden.');
    const data = await skinResponse.json();
    const property = (data.properties || []).find((item) => item.name === 'textures');
    if (!property) throw new Error('Für diesen Spieler wurde kein Skin gefunden.');
    const decoded = JSON.parse(atob(property.value));
    const skinUrl = decoded.textures?.SKIN?.url;
    if (!skinUrl) throw new Error('Der Spieler verwendet aktuell keinen abrufbaren Skin.');
    const image = new Image(); image.crossOrigin = 'anonymous';
    await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = () => reject(new Error('Skin-Bild konnte nicht geladen werden.')); image.src = skinUrl; });
    setSkinFromImage(image, profile.name);
    skinLastSource = 'remote';
  } catch (error) {
    $('skinSearchStatus').textContent = error.message || 'Skin konnte nicht geladen werden.';
    toast(error.message || 'Skin-Suche fehlgeschlagen.', true);
  } finally { $('skinSearchButton').disabled = false; }
}
function paintSkinAt(event) {
  if (!skinImageData) return toast('Suche zuerst einen Skin oder importiere eine PNG-Datei.', true);
  const canvas = $('skinEditorCanvas'); const rect = canvas.getBoundingClientRect();
  const x = Math.floor((event.clientX - rect.left) / rect.width * 64);
  const y = Math.floor((event.clientY - rect.top) / rect.height * 64);
  const brush = Number($('skinBrush').value || 1);
  const color = $('skinColor').value;
  const r = parseInt(color.slice(1,3),16), g = parseInt(color.slice(3,5),16), b = parseInt(color.slice(5,7),16);
  for (let dy=0; dy<brush; dy++) for (let dx=0; dx<brush; dx++) {
    const px=x+dx, py=y+dy; if(px<0||px>=64||py<0||py>=64) continue;
    const i=(py*64+px)*4;
    skinImageData.data[i]=skinEraseMode?0:r; skinImageData.data[i+1]=skinEraseMode?0:g; skinImageData.data[i+2]=skinEraseMode?0:b; skinImageData.data[i+3]=skinEraseMode?0:255;
  }
  drawSkinCanvases();
}
function downloadEditedSkin() {
  if (!skinImageData) return toast('Es ist noch kein Skin geladen.', true);
  const canvas = document.createElement('canvas'); canvas.width=64; canvas.height=64;
  canvas.getContext('2d').putImageData(skinImageData,0,0);
  const link=document.createElement('a'); link.download='hypex-skin.png'; link.href=canvas.toDataURL('image/png'); link.click();
}
function importSkinFile(file) {
  if (!file) return;
  if (file.type !== 'image/png') return toast('Bitte eine PNG-Skin-Datei auswählen.', true);
  const image = new Image(); image.onload=()=>{ setSkinFromImage(image, file.name); skinLastSource='upload'; }; image.onerror=()=>toast('Die PNG-Datei konnte nicht gelesen werden.',true);
  image.src=URL.createObjectURL(file);
}
function resetSkinEditor() {
  if (!skinOriginalImage) return toast('Es gibt keinen ursprünglichen Skin zum Zurücksetzen.', true);
  setSkinFromImage(skinOriginalImage, $('skinPreviewName').textContent);
}

function copyImageData(imageData) {
  return new ImageData(new Uint8ClampedArray(imageData.data), imageData.width, imageData.height);
}

function textureCanvas() { return $('textureCanvas'); }

function currentTextureEntry() {
  return texturePackProject.textures.find((entry) => entry.id === activeTextureId) || null;
}

function textureDataUrl(imageData = activeTextureImageData) {
  if (!imageData) return '';
  const temp = document.createElement('canvas');
  temp.width = imageData.width;
  temp.height = imageData.height;
  temp.getContext('2d').putImageData(imageData, 0, 0);
  return temp.toDataURL('image/png');
}

function syncActiveTexture() {
  const entry = currentTextureEntry();
  if (!entry || !activeTextureImageData) return;
  entry.dataUrl = textureDataUrl();
}

function drawTextureEditor() {
  const canvas = textureCanvas();
  const hint = $('textureEmptyHint');
  if (!activeTextureImageData) {
    canvas.width = 16;
    canvas.height = 16;
    canvas.style.display = 'none';
    hint.hidden = false;
    $('textureSizeBadge').textContent = 'Keine Textur';
    return;
  }
  canvas.width = activeTextureImageData.width;
  canvas.height = activeTextureImageData.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.putImageData(activeTextureImageData, 0, 0);
  canvas.style.display = 'block';
  canvas.style.setProperty('--texture-cols', String(canvas.width));
  canvas.style.setProperty('--texture-rows', String(canvas.height));
  hint.hidden = true;
  $('textureSizeBadge').textContent = `${canvas.width} × ${canvas.height}`;
}

function renderTextureAssets() {
  const list = $('textureAssetList');
  $('textureAssetCount').textContent = String(texturePackProject.textures.length);
  if (!texturePackProject.textures.length) {
    list.innerHTML = '<div class="empty-state">Noch keine Texturen hinzugefügt.</div>';
    return;
  }
  list.innerHTML = texturePackProject.textures.map((entry) => `
    <div class="texture-asset-row ${entry.id === activeTextureId ? 'active' : ''}">
      <img class="texture-asset-preview" src="${entry.dataUrl}" alt="" />
      <div class="texture-asset-copy"><strong>${escapeHtml(entry.filename)}.png</strong><small>${escapeHtml(entry.category)} · ${entry.id === activeTextureId ? 'In Bearbeitung' : 'Textur'}</small></div>
      <button class="small-action" data-edit-texture="${escapeHtml(entry.id)}">Bearbeiten</button>
      <button class="small-action danger" data-remove-texture="${escapeHtml(entry.id)}" title="Textur entfernen">×</button>
    </div>`).join('');
}


const textureCatalog = [
  { name: 'Diamant', id: 'diamond', category: 'item', icon: '💎' },
  { name: 'Netherite-Schwert', id: 'netherite_sword', category: 'item', icon: '⚔️' },
  { name: 'Diamantschwert', id: 'diamond_sword', category: 'item', icon: '🗡️' },
  { name: 'Goldener Apfel', id: 'golden_apple', category: 'item', icon: '🍎' },
  { name: 'Totem der Unsterblichkeit', id: 'totem_of_undying', category: 'item', icon: '✳️' },
  { name: 'Enderperle', id: 'ender_pearl', category: 'item', icon: '🟢' },
  { name: 'Bogen', id: 'bow', category: 'item', icon: '🏹' },
  { name: 'Schild', id: 'shield', category: 'item', icon: '🛡️' },
  { name: 'Eisen', id: 'iron_ingot', category: 'item', icon: '⬜' },
  { name: 'Redstone', id: 'redstone', category: 'item', icon: '🔴' },
  { name: 'Grasblock', id: 'grass_block_top', category: 'block', icon: '🌱' },
  { name: 'Stein', id: 'stone', category: 'block', icon: '🪨' },
  { name: 'Diamanterz', id: 'diamond_ore', category: 'block', icon: '💠' },
  { name: 'Obsidian', id: 'obsidian', category: 'block', icon: '⬛' },
  { name: 'TNT', id: 'tnt', category: 'block', icon: '🧨' },
  { name: 'Eichenholz', id: 'oak_planks', category: 'block', icon: '🟫' },
  { name: 'Glowstone', id: 'glowstone', category: 'block', icon: '✨' },
  { name: 'Laterne', id: 'lantern', category: 'item', icon: '🏮' }
];

function renderTextureCatalog(query = '') {
  const list = $('textureCatalogList');
  if (!list) return;
  const term = query.trim().toLocaleLowerCase('de');
  const matches = textureCatalog.filter((item) => `${item.name} ${item.id} ${item.category}`.toLocaleLowerCase('de').includes(term));
  list.innerHTML = matches.length ? matches.map((item) => `
    <button class="texture-catalog-item" type="button" data-texture-template="${item.id}" data-category="${item.category}" data-label="${escapeHtml(item.name)}">
      <span class="texture-catalog-icon">${item.icon}</span><span><strong>${escapeHtml(item.name)}</strong><small>${item.category === 'item' ? 'Item-Textur' : 'Block-Textur'}</small></span><span class="texture-catalog-add">＋</span>
    </button>`).join('') : '<div class="empty-state">Kein passendes Objekt gefunden.</div>';
}

function createTextureFromCatalog(id, category, label) {
  const safeName = id.replace(/[^a-z0-9_-]/gi, '_').toLowerCase();
  newTextureImage(16, 16);
  $('textureCategory').value = category;
  $('textureFilename').value = safeName;
  $('textureEditorStatus').textContent = `${label} ausgewählt. Male jetzt direkt die neue 16×16-Textur. Füge sie anschließend zur Packung hinzu.`;
  $('textureCanvasWrap')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function newTextureImage(width = 16, height = 16) {
  const data = new ImageData(width, height);
  activeTextureImageData = data;
  originalTextureImageData = copyImageData(data);
  activeTextureId = null;
  $('textureCategory').value = 'block';
  $('textureFilename').value = 'new_texture';
  drawTextureEditor();
  $('textureEditorStatus').textContent = `Leere ${width} × ${height}-Textur. Male Pixel und füge sie anschließend zur Packung hinzu.`;
  renderTextureAssets();
}

function openTextureEntry(id) {
  const entry = texturePackProject.textures.find((item) => item.id === id);
  if (!entry) return;
  const image = new Image();
  image.onload = () => {
    const temp = document.createElement('canvas');
    temp.width = image.naturalWidth;
    temp.height = image.naturalHeight;
    const ctx = temp.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(image, 0, 0);
    activeTextureImageData = ctx.getImageData(0, 0, temp.width, temp.height);
    originalTextureImageData = copyImageData(activeTextureImageData);
    activeTextureId = id;
    $('textureCategory').value = entry.category;
    $('textureFilename').value = entry.filename;
    drawTextureEditor();
    renderTextureAssets();
    $('textureEditorStatus').textContent = `${entry.filename}.png geladen. Änderungen werden beim Speichern der Packung übernommen.`;
  };
  image.onerror = () => toast('Diese Textur konnte nicht geöffnet werden.', true);
  image.src = entry.dataUrl;
}

function importTextureFile(file) {
  if (!file) return;
  if (file.type !== 'image/png' && !file.name.toLowerCase().endsWith('.png')) return toast('Bitte eine PNG-Datei auswählen.', true);
  if (file.size > 2 * 1024 * 1024) return toast('Die PNG-Datei darf höchstens 2 MB groß sein.', true);
  const image = new Image();
  image.onload = () => {
    if (image.naturalWidth < 1 || image.naturalHeight < 1 || image.naturalWidth > 512 || image.naturalHeight > 512) {
      URL.revokeObjectURL(image.src);
      return toast('Texturen müssen zwischen 1 × 1 und 512 × 512 Pixel groß sein.', true);
    }
    const temp = document.createElement('canvas');
    temp.width = image.naturalWidth;
    temp.height = image.naturalHeight;
    const ctx = temp.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(image, 0, 0);
    activeTextureImageData = ctx.getImageData(0, 0, temp.width, temp.height);
    originalTextureImageData = copyImageData(activeTextureImageData);
    activeTextureId = null;
    const base = file.name.replace(/\.png$/i, '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 48) || 'texture';
    $('textureFilename').value = base;
    drawTextureEditor();
    $('textureEditorStatus').textContent = `${file.name} importiert (${temp.width} × ${temp.height}). Bearbeite sie und füge sie zur Packung hinzu.`;
    URL.revokeObjectURL(image.src);
    renderTextureAssets();
  };
  image.onerror = () => toast('Die PNG-Datei konnte nicht gelesen werden.', true);
  image.src = URL.createObjectURL(file);
}

function paintTextureAt(event) {
  if (!activeTextureImageData) return;
  const canvas = textureCanvas();
  const rect = canvas.getBoundingClientRect();
  const x = Math.floor((event.clientX - rect.left) / rect.width * activeTextureImageData.width);
  const y = Math.floor((event.clientY - rect.top) / rect.height * activeTextureImageData.height);
  const brush = Number($('textureBrush').value || 1);
  const color = $('textureColor').value;
  const r = parseInt(color.slice(1, 3), 16);
  const g = parseInt(color.slice(3, 5), 16);
  const b = parseInt(color.slice(5, 7), 16);
  for (let dy = 0; dy < brush; dy++) for (let dx = 0; dx < brush; dx++) {
    const px = x + dx, py = y + dy;
    if (px < 0 || px >= activeTextureImageData.width || py < 0 || py >= activeTextureImageData.height) continue;
    const index = (py * activeTextureImageData.width + px) * 4;
    activeTextureImageData.data[index] = textureEraseMode ? 0 : r;
    activeTextureImageData.data[index + 1] = textureEraseMode ? 0 : g;
    activeTextureImageData.data[index + 2] = textureEraseMode ? 0 : b;
    activeTextureImageData.data[index + 3] = textureEraseMode ? 0 : 255;
  }
  drawTextureEditor();
}

function addTextureToPack(showToast = true) {
  if (!activeTextureImageData) { if (showToast) toast('Erstelle zuerst eine Textur oder importiere eine PNG-Datei.', true); return false; }
  const filename = $('textureFilename').value.trim().toLowerCase().replace(/\.png$/i, '');
  if (!/^[a-z0-9_-]{1,48}$/.test(filename)) { if (showToast) toast('Der Dateiname darf nur Kleinbuchstaben, Zahlen, _ und - enthalten.', true); return false; }
  const category = $('textureCategory').value;
  const duplicate = texturePackProject.textures.find((entry) => entry.category === category && entry.filename === filename && entry.id !== activeTextureId);
  if (duplicate) {
    if (!confirm(`${filename}.png existiert bereits in diesem Texturtyp. Ersetzen?`)) return false;
    texturePackProject.textures = texturePackProject.textures.filter((entry) => entry.id !== duplicate.id);
  }
  const dataUrl = textureDataUrl();
  if (activeTextureId) {
    const entry = currentTextureEntry();
    if (!entry) return false;
    entry.category = category;
    entry.filename = filename;
    entry.dataUrl = dataUrl;
  } else {
    activeTextureId = `texture-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
    texturePackProject.textures.push({ id: activeTextureId, category, filename, dataUrl });
  }
  originalTextureImageData = copyImageData(activeTextureImageData);
  renderTextureAssets();
  $('textureEditorStatus').textContent = `${filename}.png ist in deinem Pack. Vergiss nicht, dein Pack zu speichern.`;
  if (showToast) toast('Textur wurde zur Packung hinzugefügt.');
  return true;
}

async function saveTexturePack() {
  $('texturePackName').value = $('texturePackName').value.trim();
  if (activeTextureImageData && !addTextureToPack(false)) return;
  texturePackProject.name = $('texturePackName').value || 'Mein Hypex Texture Pack';
  try {
    const result = await window.hypex.saveTexturePack(texturePackProject);
    toast(`Texture Pack „${result.name}“ mit ${result.count} Textur(en) gespeichert.`);
  } catch (error) { toast(error.message || 'Texture Pack konnte nicht gespeichert werden.', true); }
}

async function installTexturePack() {
  if (activeTextureImageData && !addTextureToPack(false)) return;
  texturePackProject.name = $('texturePackName').value.trim() || 'Mein Hypex Texture Pack';
  const profile = selectedProfile();
  if (!profile) return toast('Bitte wähle zuerst eine Minecraft-Instanz aus.', true);
  try {
    const result = await window.hypex.installTexturePack(texturePackProject, profile.id);
    toast(`„${texturePackProject.name}“ wurde in ${result.profileName} installiert. Aktiviere es in Minecraft unter Optionen → Ressourcenpakete.`);
    await window.hypex.saveTexturePack(texturePackProject);
  } catch (error) { toast(error.message || 'Texture Pack konnte nicht installiert werden.', true); }
}

function downloadCurrentTexture() {
  if (!activeTextureImageData) return toast('Es ist noch keine Textur geladen.', true);
  const name = $('textureFilename').value.trim().replace(/[^a-zA-Z0-9_-]/g, '_') || 'texture';
  const link = document.createElement('a');
  link.download = `${name}.png`;
  link.href = textureDataUrl();
  link.click();
}

function resetTextureEditor() {
  if (!originalTextureImageData) return toast('Es gibt keine gespeicherte Ausgangstextur zum Zurücksetzen.', true);
  activeTextureImageData = copyImageData(originalTextureImageData);
  drawTextureEditor();
}

async function loadTexturePack() {
  try {
    texturePackProject = await window.hypex.getTexturePack();
    $('texturePackName').value = texturePackProject.name || 'Mein Hypex Texture Pack';
    renderTextureAssets();
    const first = texturePackProject.textures[0];
    if (first) openTextureEntry(first.id);
    else drawTextureEditor();
  } catch (error) {
    toast(`Texture Pack konnte nicht geladen werden: ${error.message}`, true);
  }
}



// ---------- Server-Manager ----------
function appendServerConsole(message) {
  const box = $('serverConsole');
  if (!box) return;
  const line = document.createElement('p');
  line.textContent = String(message || '').slice(0, 1500);
  box.appendChild(line);
  while (box.children.length > 180) box.removeChild(box.firstChild);
  box.scrollTop = box.scrollHeight;
}
function readServerForm() {
  return {
    name: $('serverNameInput').value,
    version: $('serverVersionInput').value,
    port: Number($('serverPortInput').value),
    maxPlayers: Number($('serverPlayersInput').value),
    gamemode: $('serverModeInput').value,
    difficulty: $('serverDifficultyInput').value,
    viewDistance: Number($('serverViewDistanceInput').value),
    ramGb: Number($('serverRamInput').value),
    motd: $('serverMotdInput').value,
    pvp: $('serverPvpInput').checked,
    whitelist: $('serverWhitelistInput').checked,
    onlineMode: $('serverOnlineModeInput').checked,
    commandBlocks: $('serverCommandBlocksInput').checked,
    eulaAccepted: $('serverEulaInput').checked
  };
}
function fillServerForm(config) {
  $('serverNameInput').value = config.name;
  $('serverVersionInput').value = config.version;
  $('serverPortInput').value = config.port;
  $('serverPlayersInput').value = config.maxPlayers;
  $('serverModeInput').value = config.gamemode;
  $('serverDifficultyInput').value = config.difficulty;
  $('serverViewDistanceInput').value = config.viewDistance;
  $('serverRamInput').value = String(config.ramGb);
  $('serverMotdInput').value = config.motd;
  $('serverPvpInput').checked = Boolean(config.pvp);
  $('serverWhitelistInput').checked = Boolean(config.whitelist);
  $('serverOnlineModeInput').checked = Boolean(config.onlineMode);
  $('serverCommandBlocksInput').checked = Boolean(config.commandBlocks);
  $('serverEulaInput').checked = Boolean(config.eulaAccepted);
  updateServerMetrics(config);
}
function updateServerMetrics(config) {
  $('serverDisplayName').textContent = config.name || 'Hypex SMP';
  $('serverDisplayVersion').textContent = `Minecraft Java · ${config.version || 'latest'} · Vanilla`;
  $('serverMetricPlayers').textContent = String(config.maxPlayers || 20);
  $('serverMetricRam').textContent = `${config.ramGb || 4} GB`;
  $('serverMetricPort').textContent = String(config.port || 25565);
}
function setServerRunning(running, state = '') {
  $('serverStartButton').disabled = running || state === 'starting';
  $('serverStopButton').disabled = !running;
  $('serverRestartButton').disabled = !running;
  const badge = $('serverStatusBadge');
  badge.innerHTML = `<i class="tiny-dot ${running ? 'green' : ''}"></i>${running ? 'Online / Startet' : 'Offline'}`;
}
async function loadServerSettings() {
  const config = await window.hypex.getServerConfig();
  fillServerForm(config);
  const status = await window.hypex.getServerStatus();
  setServerRunning(status.running);
}
async function saveServerSettings() {
  const config = await window.hypex.saveServerConfig(readServerForm());
  fillServerForm(config);
  toast('Server-Einstellungen gespeichert. Änderungen gelten beim nächsten Start.');
  return config;
}
async function startServerFromUi() {
  try {
    await saveServerSettings();
    appendServerConsole('[HYPEX] Server wird gestartet …');
    setServerRunning(false, 'starting');
    await window.hypex.startServer();
  } catch (error) {
    setServerRunning(false);
    appendServerConsole(`[FEHLER] ${error.message}`);
    toast(error.message || 'Server konnte nicht gestartet werden.', true);
  }
}
async function stopServerFromUi(restart = false) {
  try {
    if (restart) { await saveServerSettings(); await window.hypex.restartServer(); }
    else await window.hypex.stopServer();
  } catch (error) { appendServerConsole(`[FEHLER] ${error.message}`); toast(error.message, true); }
}
async function sendServerCommand() {
  const input = $('serverCommandInput');
  const command = input.value.trim();
  if (!command) return;
  try { await window.hypex.sendServerCommand(command); appendServerConsole(`> ${command}`); input.value = ''; }
  catch (error) { toast(error.message, true); }
}

// ---------- Replay Studio: Bildschirm-Puffer, Clips und Screenshots ----------
let replayState = { stream: null, video: null, canvas: null, context: null, interval: null, frames: [], frameBusy: false, manualStart: null, encoding: false, settings: { durationSeconds: 10, instantKey: 'F8', manualKey: 'F9', screenshotKey: 'F10' } };
let activeMediaFilter = 'Videos';
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function setCaptureUi(active) {
  $('startCaptureButton').disabled = active;
  $('stopCaptureButton').disabled = !active;
  $('instantClipButton').disabled = !active;
  $('manualClipButton').disabled = !active;
  $('takeScreenshotButton').disabled = !active;
  $('captureStatus').innerHTML = `<i class="tiny-dot ${active ? 'green' : ''}"></i>${active ? ' Replay-Puffer aktiv' : ' Nicht aktiv'}`;
}
async function refreshCaptureSources() {
  const select = $('captureScreenSelect');
  if (!select) return;
  const previous = select.value;
  const sources = await window.hypex.getMediaSources();
  select.innerHTML = '';
  if (!sources.length) { select.innerHTML = '<option value="">Kein Bildschirm gefunden</option>'; return; }
  for (const source of sources) {
    const option = document.createElement('option'); option.value = source.id; option.textContent = source.name; select.appendChild(option);
  }
  if (sources.some((source) => source.id === previous)) select.value = previous;
}
async function startReplayBuffer() {
  if (replayState.stream) return;
  const sourceId = $('captureScreenSelect').value;
  if (!sourceId) return toast('Bitte wähle zuerst einen Bildschirm aus.', true);
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: sourceId, maxWidth: 1280, maxHeight: 720, maxFrameRate: 15 } }
    });
    const video = document.createElement('video');
    video.autoplay = true; video.muted = true; video.playsInline = true; video.srcObject = stream;
    await video.play();
    await new Promise((resolve) => { if (video.videoWidth) resolve(); else video.addEventListener('loadedmetadata', resolve, { once: true }); });
    const scale = Math.min(1, 1280 / video.videoWidth, 720 / video.videoHeight);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(2, Math.floor(video.videoWidth * scale));
    canvas.height = Math.max(2, Math.floor(video.videoHeight * scale));
    replayState.stream = stream; replayState.video = video; replayState.canvas = canvas; replayState.context = canvas.getContext('2d'); replayState.frames = [];
    replayState.interval = setInterval(() => {
      if (replayState.frameBusy || !replayState.video || replayState.video.readyState < 2) return;
      replayState.frameBusy = true;
      try {
        replayState.context.drawImage(replayState.video, 0, 0, canvas.width, canvas.height);
        canvas.toBlob((blob) => {
          if (blob) {
            const now = Date.now(); replayState.frames.push({ time: now, blob });
            const cutoff = now - 125_000;
            replayState.frames = replayState.frames.filter((frame) => frame.time >= cutoff);
          }
          replayState.frameBusy = false;
        }, 'image/jpeg', 0.62);
      } catch { replayState.frameBusy = false; }
    }, 100);
    try { await window.hypex.setMediaShortcutsEnabled(true); } catch (error) { appendServerConsole?.(error.message); toast(error.message, true); }
    setCaptureUi(true);
    $('captureHelp').textContent = 'Puffer läuft mit ca. 10 Bildern pro Sekunde. F8 speichert die letzten Sekunden, F9 startet/stoppt eine manuelle Aufnahme, F10 speichert einen Screenshot.';
    toast('Replay-Puffer gestartet. Minecraft kann jetzt im Vordergrund laufen.');
  } catch (error) {
    stopReplayBuffer();
    toast(`Bildschirmaufnahme konnte nicht starten: ${error.message}`, true);
  }
}
function stopReplayBuffer() {
  window.hypex?.setMediaShortcutsEnabled(false).catch(() => {});
  if (replayState.interval) clearInterval(replayState.interval);
  replayState.interval = null;
  if (replayState.stream) replayState.stream.getTracks().forEach((track) => track.stop());
  if (replayState.video) { replayState.video.pause(); replayState.video.srcObject = null; }
  replayState.stream = null; replayState.video = null; replayState.canvas = null; replayState.context = null; replayState.frames = []; replayState.manualStart = null;
  setCaptureUi(false);
}
async function encodeAndSaveFrames(frames, title = 'Clip') {
  if (replayState.encoding) return toast('Eine Aufnahme wird gerade gespeichert.', true);
  if (!frames.length) return toast('Noch keine Bilddaten im Replay-Puffer.', true);
  replayState.encoding = true;
  try {
    const width = replayState.canvas.width, height = replayState.canvas.height;
    const output = document.createElement('canvas'); output.width = width; output.height = height;
    const ctx = output.getContext('2d');
    if (!output.captureStream || !window.MediaRecorder) throw new Error('Dein Electron-Browser unterstützt die Videoaufzeichnung nicht.');
    const stream = output.captureStream(10);
    const mimeType = ['video/webm;codecs=vp9','video/webm;codecs=vp8','video/webm'].find((type) => MediaRecorder.isTypeSupported(type)) || '';
    const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    const chunks = [];
    recorder.ondataavailable = (event) => { if (event.data?.size) chunks.push(event.data); };
    const complete = new Promise((resolve, reject) => { recorder.onstop = resolve; recorder.onerror = (event) => reject(event.error || new Error('Video konnte nicht erstellt werden.')); });
    recorder.start();
    for (const frame of frames) {
      const bitmap = await createImageBitmap(frame.blob);
      ctx.drawImage(bitmap, 0, 0, width, height); bitmap.close?.();
      await wait(100);
    }
    recorder.stop();
    await complete;
    stream.getTracks().forEach((track) => track.stop());
    const blob = new Blob(chunks, { type: mimeType || 'video/webm' });
    if (!blob.size) throw new Error('Die Videodatei ist leer.');
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const saved = await window.hypex.saveMedia(bytes, 'Videos');
    toast(`${title} gespeichert: ${saved.name}`);
    await refreshMediaLibrary();
  } catch (error) { toast(error.message || 'Clip konnte nicht gespeichert werden.', true); }
  finally { replayState.encoding = false; }
}
async function saveInstantReplay() {
  const cutoff = Date.now() - replayState.settings.durationSeconds * 1000;
  const frames = replayState.frames.filter((frame) => frame.time >= cutoff);
  if (frames.length < 3) return toast('Der Replay-Puffer enthält noch nicht genug Sekunden.', true);
  await encodeAndSaveFrames(frames, 'Replay-Clip');
}
async function toggleManualClip() {
  if (!replayState.stream) return toast('Starte zuerst den Replay-Puffer.', true);
  if (!replayState.manualStart) {
    replayState.manualStart = Date.now();
    $('manualClipButton').textContent = '■ Aufnahme beenden & speichern';
    toast('Manuelles Clippen läuft. Drücke die Taste erneut zum Speichern.');
    return;
  }
  const started = replayState.manualStart; replayState.manualStart = null;
  $('manualClipButton').textContent = 'Manuelles Clippen starten';
  const frames = replayState.frames.filter((frame) => frame.time >= started);
  await encodeAndSaveFrames(frames, 'Manueller-Clip');
}
async function takeReplayScreenshot() {
  if (!replayState.stream || !replayState.canvas) return toast('Starte zuerst den Replay-Puffer.', true);
  replayState.context.drawImage(replayState.video, 0, 0, replayState.canvas.width, replayState.canvas.height);
  const blob = await new Promise((resolve) => replayState.canvas.toBlob(resolve, 'image/png'));
  if (!blob) return toast('Screenshot konnte nicht erstellt werden.', true);
  const saved = await window.hypex.saveMedia(new Uint8Array(await blob.arrayBuffer()), 'Screenshots');
  toast(`Screenshot gespeichert: ${saved.name}`);
  await refreshMediaLibrary();
}
async function loadClipSettings() {
  replayState.settings = await window.hypex.getMediaSettings();
  $('clipDurationSelect').value = String(replayState.settings.durationSeconds);
  $('instantKeyInput').value = replayState.settings.instantKey;
  $('manualKeyInput').value = replayState.settings.manualKey;
  $('screenshotKeyInput').value = replayState.settings.screenshotKey;
}
async function saveClipSettings() {
  try {
    replayState.settings = await window.hypex.saveMediaSettings({
      durationSeconds: Number($('clipDurationSelect').value),
      instantKey: $('instantKeyInput').value,
      manualKey: $('manualKeyInput').value,
      screenshotKey: $('screenshotKeyInput').value
    });
    toast('Replay-Keybinds gespeichert.');
  } catch (error) { toast(error.message, true); }
}
function formatMediaSize(bytes) { return bytes < 1024*1024 ? `${(bytes/1024).toFixed(0)} KB` : `${(bytes/(1024*1024)).toFixed(1)} MB`; }
async function refreshMediaLibrary() {
  const grid = $('mediaLibraryGrid'); if (!grid) return;
  const items = await window.hypex.listMedia(activeMediaFilter);
  document.querySelectorAll('[data-media-filter]').forEach((button) => button.classList.toggle('active', button.dataset.mediaFilter === activeMediaFilter));
  if (!items.length) { grid.innerHTML = `<div class="empty-state">Noch keine ${activeMediaFilter === 'Videos' ? 'Clips' : 'Screenshots'} gespeichert.</div>`; return; }
  grid.innerHTML = items.map((item) => `<article class="media-card">${item.category === 'Videos' ? `<video controls preload="metadata" src="${escapeHtml(item.url)}"></video>` : `<img src="${escapeHtml(item.url)}" alt="Screenshot"/>`}<div class="media-card-info"><strong title="${escapeHtml(item.name)}">${escapeHtml(item.name)}</strong><small>${formatMediaSize(item.size)}</small></div><div class="media-card-actions"><button class="small-action" data-open-media="${escapeHtml(item.name)}">Öffnen</button><button class="small-action danger" data-delete-media="${escapeHtml(item.name)}">Löschen</button></div></article>`).join('');
}
async function handleReplayShortcut(action) {
  if (!replayState.stream) { toast('Starte zuerst den Replay-Puffer im Replay Studio.', true); return; }
  if (action === 'instant') await saveInstantReplay();
  if (action === 'manual') await toggleManualClip();
  if (action === 'screenshot') await takeReplayScreenshot();
}

function bindEvents() {
  $('serverSaveButton').addEventListener('click', () => saveServerSettings().catch((error) => toast(error.message, true)));
  $('serverStartButton').addEventListener('click', startServerFromUi);
  $('serverStopButton').addEventListener('click', () => stopServerFromUi(false));
  $('serverRestartButton').addEventListener('click', () => stopServerFromUi(true));
  $('serverOpenFolderButton').addEventListener('click', async () => { try { await window.hypex.openServerFolder(); } catch (error) { toast(error.message, true); } });
  $('serverSendCommandButton').addEventListener('click', sendServerCommand);
  $('serverCommandInput').addEventListener('keydown', (event) => { if (event.key === 'Enter') sendServerCommand(); });
  $('startCaptureButton').addEventListener('click', startReplayBuffer);
  $('stopCaptureButton').addEventListener('click', stopReplayBuffer);
  $('refreshScreensButton').addEventListener('click', () => refreshCaptureSources().catch((error) => toast(error.message, true)));
  $('instantClipButton').addEventListener('click', saveInstantReplay);
  $('manualClipButton').addEventListener('click', toggleManualClip);
  $('takeScreenshotButton').addEventListener('click', takeReplayScreenshot);
  $('saveClipSettingsButton').addEventListener('click', saveClipSettings);
  $('refreshMediaButton').addEventListener('click', () => refreshMediaLibrary().catch((error) => toast(error.message, true)));
  document.querySelectorAll('[data-media-filter]').forEach((button) => button.addEventListener('click', async () => { activeMediaFilter = button.dataset.mediaFilter; await refreshMediaLibrary(); }));
  $('mediaLibraryGrid').addEventListener('click', async (event) => {
    const del = event.target.closest('[data-delete-media]'); const open = event.target.closest('[data-open-media]');
    const name = del?.dataset.deleteMedia || open?.dataset.openMedia; if (!name) return;
    try { if (del) { if (!confirm(`„${name}“ wirklich löschen?`)) return; await window.hypex.deleteMedia(name, activeMediaFilter); await refreshMediaLibrary(); toast('Datei gelöscht.'); } else await window.hypex.openMedia(name, activeMediaFilter); }
    catch (error) { toast(error.message, true); }
  });
  $('newTextureButton').addEventListener('click', () => newTextureImage(16, 16));
  renderTextureCatalog();
  $('textureCatalogSearch')?.addEventListener('input', (event) => renderTextureCatalog(event.target.value));
  $('textureCatalogList')?.addEventListener('click', (event) => { const button = event.target.closest('[data-texture-template]'); if (button) createTextureFromCatalog(button.dataset.textureTemplate, button.dataset.category, button.dataset.label); });
  $('textureFileInput').addEventListener('change', (event) => { importTextureFile(event.target.files?.[0]); event.target.value = ''; });
  $('texturePackName').addEventListener('input', () => { texturePackProject.name = $('texturePackName').value; });
  $('textureAddButton').addEventListener('click', addTextureToPack);
  $('saveTexturePackButton').addEventListener('click', saveTexturePack);
  $('installTexturePackButton').addEventListener('click', installTexturePack);
  $('textureDownloadPngButton').addEventListener('click', downloadCurrentTexture);
  $('textureResetButton').addEventListener('click', resetTextureEditor);
  $('textureEraserButton').addEventListener('click', () => { textureEraseMode = !textureEraseMode; $('textureEraserButton').textContent = textureEraseMode ? 'Radierer aktiv' : 'Radierer'; });
  $('textureAssetList').addEventListener('click', (event) => {
    const edit = event.target.closest('[data-edit-texture]');
    const remove = event.target.closest('[data-remove-texture]');
    if (edit) openTextureEntry(edit.dataset.editTexture);
    if (remove) {
      const entry = texturePackProject.textures.find((item) => item.id === remove.dataset.removeTexture);
      if (!entry || !confirm(`${entry.filename}.png aus deiner Packung entfernen?`)) return;
      texturePackProject.textures = texturePackProject.textures.filter((item) => item.id !== entry.id);
      if (activeTextureId === entry.id) { activeTextureId = null; activeTextureImageData = null; originalTextureImageData = null; drawTextureEditor(); }
      renderTextureAssets();
    }
  });
  $('textureCategory').addEventListener('change', () => { /* Wird beim Hinzufügen/Speichern übernommen. */ });
  $('textureFilename').addEventListener('change', () => { /* Wird beim Hinzufügen/Speichern übernommen. */ });
  const textureCanvasElement = textureCanvas();
  textureCanvasElement.addEventListener('pointerdown', (event) => { if (!activeTextureImageData) return; texturePainting = true; textureCanvasElement.setPointerCapture?.(event.pointerId); paintTextureAt(event); });
  textureCanvasElement.addEventListener('pointermove', (event) => { if (texturePainting) paintTextureAt(event); });
  textureCanvasElement.addEventListener('pointerup', () => { texturePainting = false; syncActiveTexture(); });
  textureCanvasElement.addEventListener('pointercancel', () => { texturePainting = false; syncActiveTexture(); });
  $('adminSaveRoleButton').addEventListener('click', saveAdminRole);
  $('adminRoleList').addEventListener('click', async (event) => {
    const button = event.target.closest('[data-remove-role]');
    if (!button || !isAdminUser()) return;
    try { await window.hypex.setAdminRole(button.dataset.removeRole, 'player'); await loadAdminRoles(); toast(`Rechte für ${button.dataset.removeRole} entfernt.`); } catch (error) { toast(error.message, true); }
  });
  $('savePresenceUrlButton').addEventListener('click', async () => {
    try { const result = await window.hypex.savePresenceUrl($('presenceServerUrl').value); presenceState = result.presence; renderPresence(); toast(result.url ? 'Präsenz-Server-Adresse gespeichert.' : 'Online-Zähler deaktiviert.'); } catch (error) { toast(error.message, true); }
  });
  $('skinSearchButton').addEventListener('click', searchMinecraftSkin);
  $('skinPlayerSearch').addEventListener('keydown', (event) => { if (event.key === 'Enter') searchMinecraftSkin(); });
  $('skinFileInput').addEventListener('change', (event) => importSkinFile(event.target.files?.[0]));
  $('skinDownloadButton').addEventListener('click', downloadEditedSkin);
  $('skinResetButton').addEventListener('click', resetSkinEditor);
  $('skinApplyButton').addEventListener('click', () => { if (!skinImageData) return toast('Lade zuerst einen Skin.', true); window.hypex.openExternal('https://www.minecraft.net/msaprofile/mygames/editskin').then(() => toast('Minecraft-Skin-Seite wurde geöffnet.')).catch((error) => toast(error.message, true)); });
  $('skinEraserButton').addEventListener('click', () => { skinEraseMode = !skinEraseMode; $('skinEraserButton').textContent = skinEraseMode ? 'Radierer aktiv' : 'Radierer'; });
  const skinEditor = $('skinEditorCanvas');
  skinEditor.addEventListener('pointerdown', (event) => { skinPainting=true; skinEditor.setPointerCapture?.(event.pointerId); paintSkinAt(event); });
  skinEditor.addEventListener('pointermove', (event) => { if (skinPainting) paintSkinAt(event); });
  skinEditor.addEventListener('pointerup', () => { skinPainting=false; });
  skinEditor.addEventListener('pointercancel', () => { skinPainting=false; });
  const skin3dStage = $('skin3dPreview');
  let skinDrag = null, skinRotation = { x: -8, y: -28 };
  skin3dStage.addEventListener('pointerdown', (event) => { skinDrag = { x: event.clientX, y: event.clientY, rotation: { ...skinRotation } }; skin3dStage.setPointerCapture?.(event.pointerId); });
  skin3dStage.addEventListener('pointermove', (event) => { if (!skinDrag) return; skinRotation.y = skinDrag.rotation.y + (event.clientX - skinDrag.x) * 0.7; skinRotation.x = Math.max(-35, Math.min(35, skinDrag.rotation.x - (event.clientY - skinDrag.y) * 0.45)); $('skin3dModel').style.transform = `rotateX(${skinRotation.x}deg) rotateY(${skinRotation.y}deg)`; });
  skin3dStage.addEventListener('pointerup', () => { skinDrag = null; });
  skin3dStage.addEventListener('pointercancel', () => { skinDrag = null; });
  $('serverEulaLink').addEventListener('click', (event) => { event.preventDefault(); window.hypex.openExternal('https://www.minecraft.net/eula').catch((error) => toast(error.message, true)); });
  document.querySelectorAll('.nav-item').forEach((button) => button.addEventListener('click', () => showPage(button.dataset.page)));
  document.querySelectorAll('[data-open-page]').forEach((button) => button.addEventListener('click', () => showPage(button.dataset.openPage)));
  $('accountButton').addEventListener('click', accountButtonAction);
  $('settingsAccountButton').addEventListener('click', async () => appState.account ? accountButtonAction() : login());
  $('bedrockLaunchButton').addEventListener('click', async () => {
    const button = $('bedrockLaunchButton');
    button.disabled = true;
    try {
      await window.hypex.launchBedrock();
      toast('Bedrock wurde an die offizielle Minecraft-App übergeben.');
    } catch (error) {
      toast(error.message || 'Bedrock konnte nicht gestartet werden.', true);
    } finally {
      button.disabled = false;
    }
  });
  $('playButton').addEventListener('click', startMinecraft);
  $('stopGameButton').addEventListener('click', stopMinecraftFromUi);
  $('instanceStopGameButton').addEventListener('click', stopMinecraftFromUi);
  $('languageSelect').addEventListener('change', saveSettings);
  $('manageButton').addEventListener('click', () => showPage('profiles'));
  $('createProfileButton').addEventListener('click', createProfile);
  $('homeProfileSelect').addEventListener('change', (event) => selectProfile(event.target.value));
  $('ramSelect').addEventListener('change', saveSettings);
  document.querySelectorAll('input[name="theme"]').forEach((input) => input.addEventListener('change', saveSettings));
  $('searchModsButton').addEventListener('click', searchContent);
  $('modSearch').addEventListener('keydown', (event) => { if (event.key === 'Enter') searchContent(); });
  $('contentTypeSelect').addEventListener('change', async () => {
    const type = currentContentType();
    $('modSearch').placeholder = type === 'mod' ? 'Mods suchen … z. B. Zoomify, Sodium' : type === 'resourcepack' ? 'Ressourcenpakete suchen …' : 'Shader suchen …';
    $('contentTypeChip').textContent = contentTypeLabel(type);
    $('contentIntroLabel').textContent = type === 'mod' ? 'MODRINTH · FABRIC' : type === 'resourcepack' ? 'MODRINTH · RESSOURCENPAKETE' : 'MODRINTH · SHADER';
    $('contentIntroTitle').textContent = type === 'mod' ? 'Mods hinzufügen' : type === 'resourcepack' ? 'Ressourcenpakete' : 'Shader hinzufügen';
    $('contentIntroText').textContent = type === 'mod' ? 'Finde Mods passend zur Minecraft-Version deiner Fabric-Instanz.' : type === 'resourcepack' ? 'Finde Ressourcenpakete passend zur Minecraft-Version deiner Instanz.' : 'Finde Shaderpacks für deine Minecraft-Version. Zum Spielen wird meist zusätzlich ein passender Grafik-Loader wie Iris benötigt.';
    $('modResults').innerHTML = '<div class="empty-state">Gib einen Suchbegriff ein, um passende Projekte auf Modrinth zu finden.</div>';
    syncContentControls();
    if (type === 'mod' && selectedProfile()?.loader !== 'fabric') { $('modResults').innerHTML = '<div class="empty-state">Diese Instanz verwendet Vanilla. Für Mods brauchst du eine Fabric-Instanz.</div>'; }
    await refreshInstalledContent();
  });
  $('uploadContentButton').addEventListener('click', uploadContent);
  $('openInstanceFolder').addEventListener('click', async () => { try { await window.hypex.openInstanceFolder(selectedProfile().id); } catch (error) { toast(error.message, true); } });
  $('hideLaunchOverlay').addEventListener('click', () => { $('launchOverlay').hidden = true; });
  $('profileList').addEventListener('click', (event) => {
    const deleteButton = event.target.closest('[data-delete-profile]');
    const openButton = event.target.closest('[data-open-profile]');
    if (deleteButton) { event.stopPropagation(); deleteProfile(deleteButton.dataset.deleteProfile); return; }
    if (openButton) openProfile(openButton.dataset.openProfile);
  });
  $('backToInstances').addEventListener('click', () => showPage('profiles'));
  $('instanceLaunchButton').addEventListener('click', () => startMinecraft(selectedProfile()?.id));
  $('refreshInstalledButton').addEventListener('click', refreshInstalledContent);
  $('modResults').addEventListener('click', (event) => {
    const button = event.target.closest('[data-install-content]');
    if (button) installContent(button.dataset.installContent, button);
  });
  $('installedMods').addEventListener('click', (event) => {
    const button = event.target.closest('[data-remove-content]');
    if (button) removeContent(button.dataset.removeContent);
  });
  $('laterUpdateButton').addEventListener('click', () => { $('updateOverlay').hidden = true; });
  $('installUpdateButton').addEventListener('click', async () => {
    try { await window.hypex.installUpdate(); } catch (error) { toast(error.message, true); }
  });

  window.hypex.onLaunchEvent((event) => {
    if (event.type === 'clip-shortcut') handleReplayShortcut(event.message).catch((error) => toast(error.message, true));
    if (event.type === 'server-log') appendServerConsole(event.message);
    if (event.type === 'server-state') setServerRunning(event.message === 'online', event.message);
    if (event.type === 'presence-status' && event.presence) { presenceState = event.presence; renderPresence(); }
    if (event.type === 'progress' && event.percent !== null) $('launchProgress').style.width = `${event.percent}%`;
    if (event.type === 'status' || event.type === 'progress') {
      $('launchMessage').textContent = event.message;
      $('launchHint').textContent = event.percent === undefined || event.percent === null ? 'Hypex bereitet deine Minecraft-Installation vor.' : `${event.percent}% heruntergeladen`;
    }
    if (event.type === 'closed') {
      setGameRunningUi(false);
      $('launchMessage').textContent = 'Minecraft beendet';
      $('launchHint').textContent = event.message;
      $('launchProgress').style.width = '100%';
    }
    if (event.type === 'error') {
      if (!runningGameUi) setGameRunningUi(false);
      $('launchMessage').textContent = 'Minecraft konnte nicht starten';
      $('launchHint').textContent = event.message;
      toast(event.message, true);
    }
    if (event.type === 'log') console.info('[Hypex Minecraft]', event.message);
    if (event.type === 'update-available') toast(event.message);
    if (event.type === 'update-progress') toast(event.message);
    if (event.type === 'update-downloaded') showUpdateDialog(event.version, event.releaseNotes);
    if (event.type === 'update-error') toast(event.message, true);
  });
}

async function boot() {
  bindEvents();
  try {
    appState = await window.hypex.init();
    applyTheme();
    setAccountUI();
    $('presenceServerUrl').value = appState.presenceUrl || '';
    presenceState = await window.hypex.getPresenceStatus();
    renderPresence();
    $('ramSelect').value = String(appState.settings.ramGb || 4);
    $('languageSelect').value = appState.settings.language || 'de';
    applyLanguage(appState.settings.language || 'de');
    $('appVersionLabel').textContent = `HYPEX · BUILD ${appState.appVersion || '1.0.0'}`;
    renderProfileOptions();
    renderInstanceHeader();
    await loadTexturePack();
    await loadVersions();
    await refreshInstalledContent();
    await loadServerSettings();
    await loadClipSettings();
    await refreshCaptureSources();
    await refreshMediaLibrary();
  } catch (error) {
    toast(`Hypex konnte nicht initialisiert werden: ${error.message}`, true);
  }
}

boot();

