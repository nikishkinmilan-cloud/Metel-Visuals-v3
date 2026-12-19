const { app, BrowserWindow, ipcMain, shell, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const zlib = require('zlib');
const crypto = require('crypto');
const { pipeline } = require('stream/promises');
const { Readable } = require('stream');

const DEFAULT_VERSION = '1.21.11';
const UA = 'MetelLauncher/1.0 (metel-visuals)';
const isDev = !app.isPackaged;

const KINDS = {
  mods: { dir: 'mods', ext: '.jar', mr: 'mod', loaders: ['fabric'] },
  resourcepacks: { dir: 'resourcepacks', ext: '.zip', mr: 'resourcepack', loaders: ['minecraft'] }
};

const DEFAULTS = {
  nickname: 'Player',
  ram: 4096,
  javaPath: 'java',
  rootDir: process.platform === 'linux' ? path.join(os.homedir(), '.metel') : path.join(app.getPath('appData'), '.metel'),
  closeOnLaunch: false,
  snow: 1,
  sounds: true,
  eco: false,
  fullscreen: false,
  width: 1280,
  height: 720,
  activeProfile: 'default',
  profiles: [{ id: 'default', name: 'Metel Visuals', version: DEFAULT_VERSION, ram: 0, client: true }],
  skins: [],
  activeSkin: null
};

const EDITABLE = ['nickname', 'ram', 'javaPath', 'rootDir', 'closeOnLaunch', 'snow', 'sounds', 'eco', 'fullscreen', 'width', 'height'];

let win;
let settingsFile;
let settings = JSON.parse(JSON.stringify(DEFAULTS));

/* ------------------------------------------------------------------ settings */
function loadSettings() {
  settingsFile = path.join(app.getPath('userData'), 'settings.json');
  let raw = {};
  try { raw = JSON.parse(fs.readFileSync(settingsFile, 'utf8')); } catch {}
  if (raw.gameDir && !raw.rootDir) raw.rootDir = raw.gameDir; // migrate v1
  delete raw.gameDir;
  settings = { ...JSON.parse(JSON.stringify(DEFAULTS)), ...raw };
  if (!Array.isArray(settings.profiles) || !settings.profiles.length) settings.profiles = JSON.parse(JSON.stringify(DEFAULTS.profiles));
  if (!settings.profiles.find((p) => p.id === settings.activeProfile)) settings.activeProfile = settings.profiles[0].id;
}

function saveSettings() {
  try {
    fs.mkdirSync(path.dirname(settingsFile), { recursive: true });
    fs.writeFileSync(settingsFile, JSON.stringify(settings, null, 2));
  } catch (e) { console.error('settings save failed', e); }
}

function publicSettings() {
  return { ...settings, mcVersion: DEFAULT_VERSION, totalRam: Math.floor(os.totalmem() / 1024 / 1024), platform: process.platform };
}

const getProfile = (id) => settings.profiles.find((p) => p.id === (id || settings.activeProfile)) || settings.profiles[0];
const instancesDir = () => path.join(settings.rootDir, 'instances');
const instanceDir = (p) => path.join(instancesDir(), p.id);
const skinsDir = () => path.join(settings.rootDir, 'skins');
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9а-яё]+/gi, '-').replace(/^-+|-+$/g, '').slice(0, 24) || 'build';
const cleanName = (s) => path.basename(String(s)).replace(/[^\w.\-+()\[\] ]+/g, '_');

/* ------------------------------------------------------------------ window */
function createWindow() {
  win = new BrowserWindow({
    width: 960, height: 600, minWidth: 900, minHeight: 560,
    frame: false, show: false, backgroundColor: '#070c18', title: 'Metel Launcher',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false }
  });
  win.removeMenu();
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => win.show());
  win.on('maximize', () => send('win:state', { maximized: true }));
  win.on('unmaximize', () => send('win:state', { maximized: false }));
}

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

app.whenReady().then(() => {
  loadSettings();
  createWindow();
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });

ipcMain.on('win:minimize', () => win && win.minimize());
ipcMain.on('win:maximize', () => { if (win) win.isMaximized() ? win.unmaximize() : win.maximize(); });
ipcMain.on('win:close', () => win && win.close());

/* ------------------------------------------------------------------ settings ipc */
ipcMain.handle('settings:get', () => publicSettings());
ipcMain.handle('settings:set', (_e, patch) => {
  for (const k of EDITABLE) if (patch && k in patch) settings[k] = patch[k];
  saveSettings();
  return publicSettings();
});
ipcMain.handle('settings:pickRoot', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'] });
  return r.canceled || !r.filePaths[0] ? null : r.filePaths[0];
});

/* ------------------------------------------------------------------ profiles (сборки) */
ipcMain.handle('profiles:create', (_e, { name, version, ram, client }) => {
  const id = `${slug(name)}-${crypto.randomBytes(2).toString('hex')}`;
  settings.profiles.push({ id, name: String(name || 'Сборка').slice(0, 32), version: version || DEFAULT_VERSION, ram: +ram || 0, client: client !== false });
  settings.activeProfile = id;
  saveSettings();
  return publicSettings();
});
ipcMain.handle('profiles:update', (_e, id, patch) => {
  const p = getProfile(id);
  if (!p || p.id !== id) return publicSettings();
  if (patch.name != null) p.name = String(patch.name).slice(0, 32) || p.name;
  if (patch.version) p.version = patch.version;
  if (patch.ram != null) p.ram = +patch.ram || 0;
  if (patch.client != null) p.client = !!patch.client;
  saveSettings();
  return publicSettings();
});
ipcMain.handle('profiles:setActive', (_e, id) => {
  if (settings.profiles.find((p) => p.id === id)) settings.activeProfile = id;
  saveSettings();
  return publicSettings();
});
ipcMain.handle('profiles:duplicate', (_e, id) => {
  const src = getProfile(id);
  const copy = { ...src, id: `${slug(src.name)}-${crypto.randomBytes(2).toString('hex')}`, name: `${src.name} (копия)`.slice(0, 32) };
  try {
    if (fs.existsSync(instanceDir(src))) fs.cpSync(instanceDir(src), instanceDir(copy), { recursive: true });
  } catch (e) { return { error: e.message }; }
  settings.profiles.push(copy);
  settings.activeProfile = copy.id;
  saveSettings();
  return publicSettings();
});
ipcMain.handle('profiles:delete', (_e, id, deleteFiles) => {
  if (settings.profiles.length <= 1) return { error: 'Нельзя удалить последнюю сборку' };
  const p = settings.profiles.find((x) => x.id === id);
  if (!p) return publicSettings();
  settings.profiles = settings.profiles.filter((x) => x.id !== id);
  if (settings.activeProfile === id) settings.activeProfile = settings.profiles[0].id;
  if (deleteFiles) {
    const dir = instanceDir(p);
    if (dir.startsWith(instancesDir() + path.sep)) { try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} }
  }
  saveSettings();
  return publicSettings();
});
ipcMain.on('profiles:openDir', (_e, id) => {
  const dir = instanceDir(getProfile(id));
  fs.mkdirSync(dir, { recursive: true });
  shell.openPath(dir);
});

let versionsCache = null;
ipcMain.handle('versions:list', async () => {
  if (versionsCache && Date.now() - versionsCache.t < 3600e3) return versionsCache.v;
  try {
    const r = await fetch('https://meta.fabricmc.net/v2/versions/game', { headers: { 'User-Agent': UA } });
    const all = await r.json();
    const v = all.filter((g) => g.stable && /^1\.\d+(\.\d+)?$/.test(g.version)).map((g) => g.version).slice(0, 24);
    if (v.length) { versionsCache = { t: Date.now(), v }; return v; }
  } catch {}
  return ['1.21.11', '1.21.10', '1.21.8', '1.21.4', '1.20.4', '1.20.1'];
});

/* ------------------------------------------------------------------ minimal zip reader (mod / pack metadata) */
function readZipEntry(file, wanted) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(fd).size;
    const tailLen = Math.min(size, 65557);
    const tail = Buffer.alloc(tailLen);
    fs.readSync(fd, tail, 0, tailLen, size - tailLen);
    let eocd = -1;
    for (let i = tailLen - 22; i >= 0; i--) if (tail.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) return null;
    const cdSize = tail.readUInt32LE(eocd + 12), cdOff = tail.readUInt32LE(eocd + 16);
    if (cdSize > 16 * 1024 * 1024) return null;
    const cd = Buffer.alloc(cdSize);
    fs.readSync(fd, cd, 0, cdSize, cdOff);
    let p = 0;
    while (p + 46 <= cd.length && cd.readUInt32LE(p) === 0x02014b50) {
      const method = cd.readUInt16LE(p + 10), csize = cd.readUInt32LE(p + 20), usize = cd.readUInt32LE(p + 24);
      const nlen = cd.readUInt16LE(p + 28), elen = cd.readUInt16LE(p + 30), clen = cd.readUInt16LE(p + 32);
      const lho = cd.readUInt32LE(p + 42);
      const name = cd.toString('utf8', p + 46, p + 46 + nlen);
      if (name === wanted) {
        if (usize > 4 * 1024 * 1024 || csize > 8 * 1024 * 1024) return null;
        const lh = Buffer.alloc(30);
        fs.readSync(fd, lh, 0, 30, lho);
        const data = Buffer.alloc(csize);
        fs.readSync(fd, data, 0, csize, lho + 30 + lh.readUInt16LE(26) + lh.readUInt16LE(28));
        return method === 0 ? data : method === 8 ? zlib.inflateRawSync(data) : null;
      }
      p += 46 + nlen + elen + clen;
    }
    return null;
  } catch { return null; } finally { if (fd != null) try { fs.closeSync(fd); } catch {} }
}

const metaCache = new Map();
const pngUrl = (buf) => (buf && buf.length < 300 * 1024 ? 'data:image/png;base64,' + buf.toString('base64') : null);

function readMeta(kind, full, st) {
  const key = full + ':' + st.mtimeMs;
  if (metaCache.has(key)) return metaCache.get(key);
  let meta = {};
  try {
    if (kind === 'mods') {
      const buf = readZipEntry(full, 'fabric.mod.json');
      if (buf) {
        const j = JSON.parse(buf.toString('utf8').replace(/^\uFEFF/, ''));
        let icon = j.icon;
        if (icon && typeof icon === 'object') icon = icon[Object.keys(icon).sort((a, b) => b - a)[0]];
        meta = { title: j.name || j.id, version: j.version, desc: j.description, icon: icon ? pngUrl(readZipEntry(full, String(icon))) : null };
      }
    } else {
      const buf = readZipEntry(full, 'pack.mcmeta');
      let desc;
      if (buf) {
        const d = JSON.parse(buf.toString('utf8').replace(/^\uFEFF/, '')).pack?.description;
        desc = typeof d === 'string' ? d : Array.isArray(d) ? d.map((x) => x.text || x).join('') : d?.text;
      }
      meta = { desc: desc && desc.replace(/§./g, ''), icon: pngUrl(readZipEntry(full, 'pack.png')) };
    }
  } catch {}
  if (metaCache.size > 400) metaCache.clear();
  metaCache.set(key, meta);
  return meta;
}

/* ------------------------------------------------------------------ installed content */
function contentDir(kind, profileId) {
  const k = KINDS[kind];
  if (!k) throw new Error('bad kind');
  const dir = path.join(instanceDir(getProfile(profileId)), k.dir);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}
const isMetelCore = (f) => /^metel.*\.jar(\.disabled)?$/i.test(f);

ipcMain.handle('content:list', (_e, kind, profileId) => {
  const dir = contentDir(kind, profileId);
  const ext = KINDS[kind].ext;
  const out = [];
  for (const f of fs.readdirSync(dir)) {
    const enabled = f.endsWith(ext);
    if (!enabled && !f.endsWith(ext + '.disabled')) continue;
    const full = path.join(dir, f);
    let st;
    try { st = fs.statSync(full); } catch { continue; }
    const base = f.replace(/\.disabled$/, '').slice(0, -ext.length);
    const meta = readMeta(kind, full, st);
    out.push({ file: f, title: meta.title || base, version: meta.version || null, desc: meta.desc || null, icon: meta.icon || null, size: st.size, enabled, core: kind === 'mods' && isMetelCore(f) });
  }
  return out.sort((a, b) => b.core - a.core || a.title.localeCompare(b.title));
});
ipcMain.handle('content:toggle', (_e, kind, profileId, file) => {
  const dir = contentDir(kind, profileId);
  const f = cleanName(file);
  if (isMetelCore(f)) return { error: 'Ядро клиента нельзя отключить' };
  const from = path.join(dir, f);
  const to = f.endsWith('.disabled') ? from.slice(0, -9) : from + '.disabled';
  try { fs.renameSync(from, to); return { ok: true }; } catch (e) { return { error: e.message }; }
});
ipcMain.handle('content:remove', (_e, kind, profileId, file) => {
  const f = cleanName(file);
  if (isMetelCore(f)) return { error: 'Ядро клиента нельзя удалить' };
  try { fs.unlinkSync(path.join(contentDir(kind, profileId), f)); return { ok: true }; } catch (e) { return { error: e.message }; }
});
function copyIn(kind, profileId, paths) {
  const dir = contentDir(kind, profileId);
  const ext = KINDS[kind].ext;
  let n = 0;
  for (const p of paths) {
    if (!String(p).toLowerCase().endsWith(ext)) continue;
    try { fs.copyFileSync(p, path.join(dir, cleanName(p))); n++; } catch {}
  }
  return n;
}
ipcMain.handle('content:add', async (_e, kind, profileId) => {
  const ext = KINDS[kind].ext.slice(1);
  const r = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'], filters: [{ name: kind === 'mods' ? 'Моды (.jar)' : 'Ресурспаки (.zip)', extensions: [ext] }] });
  return r.canceled ? { added: 0 } : { added: copyIn(kind, profileId, r.filePaths) };
});
ipcMain.handle('content:addPaths', (_e, kind, profileId, paths) => ({ added: copyIn(kind, profileId, paths || []) }));
ipcMain.on('content:openDir', (_e, kind, profileId) => shell.openPath(contentDir(kind, profileId)));

/* ------------------------------------------------------------------ Modrinth */
const mr = async (url) => {
  const r = await fetch('https://api.modrinth.com/v2' + url, { headers: { 'User-Agent': UA } });
  if (!r.ok) throw new Error(`Modrinth ${r.status}`);
  return r.json();
};

ipcMain.handle('modrinth:search', async (_e, { kind, query, version, offset }) => {
  try {
    const k = KINDS[kind];
    const facets = [[`project_type:${k.mr}`], [`versions:${version}`]];
    if (kind === 'mods') facets.push(['categories:fabric']);
    const q = new URLSearchParams({ query: query || '', limit: '20', offset: String(offset || 0), index: query ? 'relevance' : 'downloads', facets: JSON.stringify(facets) });
    const d = await mr('/search?' + q);
    return {
      total: d.total_hits,
      hits: d.hits.map((h) => ({ id: h.project_id, title: h.title, desc: h.description, icon: h.icon_url, downloads: h.downloads, author: h.author, categories: (h.display_categories || h.categories || []).slice(0, 3) }))
    };
  } catch (e) { return { error: 'Не удалось связаться с Modrinth: ' + e.message }; }
});

async function download(url, dest, sha512) {
  const u = new URL(url);
  if (u.protocol !== 'https:' || !/(^|\.)modrinth\.com$/.test(u.hostname)) throw new Error('Недоверенный адрес загрузки');
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`Загрузка: ${res.status}`);
  const tmp = dest + '.part';
  await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(tmp));
  if (sha512) {
    const h = crypto.createHash('sha512').update(fs.readFileSync(tmp)).digest('hex');
    if (h !== sha512) { fs.unlinkSync(tmp); throw new Error('Контрольная сумма не совпала'); }
  }
  fs.renameSync(tmp, dest);
}

async function installProject(kind, projectId, profileId, version, done, depth = 0) {
  if (done.has(projectId) || depth > 2) return;
  done.add(projectId);
  const k = KINDS[kind];
  const q = new URLSearchParams({ game_versions: JSON.stringify([version]), loaders: JSON.stringify(k.loaders) });
  const versions = await mr(`/project/${projectId}/version?${q}`);
  const v = versions.find((x) => x.version_type === 'release') || versions[0];
  if (!v) throw new Error(`Нет версии для Minecraft ${version}`);
  const file = v.files.find((f) => f.primary) || v.files[0];
  const dir = contentDir(kind, profileId);
  const name = cleanName(file.filename);
  const dest = path.join(dir, name);
  if (!fs.existsSync(dest) && !fs.existsSync(dest + '.disabled')) await download(file.url, dest, file.hashes && file.hashes.sha512);
  done.files.push(name);
  if (kind === 'mods') {
    for (const dep of v.dependencies || []) {
      if (dep.dependency_type === 'required' && dep.project_id) {
        try { await installProject(kind, dep.project_id, profileId, version, done, depth + 1); } catch {}
      }
    }
  }
}

ipcMain.handle('modrinth:install', async (_e, { kind, projectId, profileId }) => {
  const done = new Set();
  done.files = [];
  try {
    await installProject(kind, projectId, profileId, getProfile(profileId).version, done);
    return { ok: true, files: done.files };
  } catch (e) { return { error: e.message }; }
});

/* ------------------------------------------------------------------ skins */
function pngSize(buf) {
  if (buf.length < 24 || buf.readUInt32BE(0) !== 0x89504e47) return null;
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}
function addSkin(buf, name, slim) {
  const s = pngSize(buf);
  if (!s || s.w !== 64 || (s.h !== 64 && s.h !== 32)) throw new Error('Скин должен быть PNG 64×64 (или 64×32)');
  fs.mkdirSync(skinsDir(), { recursive: true });
  const id = crypto.randomBytes(4).toString('hex');
  fs.writeFileSync(path.join(skinsDir(), id + '.png'), buf);
  settings.skins.push({ id, name: String(name || 'Скин').slice(0, 24), slim: !!slim });
  if (!settings.activeSkin) settings.activeSkin = id;
  saveSettings();
  return id;
}
const skinPath = (id) => path.join(skinsDir(), cleanName(id) + '.png');

ipcMain.handle('skin:list', () => settings.skins.map((s) => {
  let data = null;
  try { data = 'data:image/png;base64,' + fs.readFileSync(skinPath(s.id)).toString('base64'); } catch {}
  return { ...s, data };
}));
ipcMain.handle('skin:import', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Скин (.png)', extensions: ['png'] }] });
  if (r.canceled || !r.filePaths[0]) return { canceled: true };
  try { return { ok: true, id: addSkin(fs.readFileSync(r.filePaths[0]), path.basename(r.filePaths[0], '.png'), false), settings: publicSettings() }; }
  catch (e) { return { error: e.message }; }
});
ipcMain.handle('skin:importByName', async (_e, name) => {
  try {
    if (!/^[A-Za-z0-9_]{3,16}$/.test(name || '')) throw new Error('Некорректный ник');
    const a = await fetch(`https://api.mojang.com/users/profiles/minecraft/${name}`, { headers: { 'User-Agent': UA } });
    if (a.status === 404 || a.status === 204) throw new Error('Игрок не найден');
    if (!a.ok) throw new Error('Mojang: ' + a.status);
    const { id, name: real } = await a.json();
    const b = await fetch(`https://sessionserver.mojang.com/session/minecraft/profile/${id}`, { headers: { 'User-Agent': UA } });
    if (!b.ok) throw new Error('Mojang: ' + b.status);
    const prop = (await b.json()).properties.find((p) => p.name === 'textures');
    const tex = JSON.parse(Buffer.from(prop.value, 'base64').toString()).textures.SKIN;
    if (!tex) throw new Error('У игрока стандартный скин');
    const u = new URL(tex.url);
    if (!/(^|\.)minecraft\.net$/.test(u.hostname)) throw new Error('Недоверенный адрес скина');
    const png = Buffer.from(await (await fetch(tex.url)).arrayBuffer());
    const sid = addSkin(png, real || name, tex.metadata && tex.metadata.model === 'slim');
    return { ok: true, id: sid, settings: publicSettings() };
  } catch (e) { return { error: e.message }; }
});
ipcMain.handle('skin:select', (_e, id) => { settings.activeSkin = id; saveSettings(); return publicSettings(); });
ipcMain.handle('skin:setSlim', (_e, id, slim) => {
  const s = settings.skins.find((x) => x.id === id);
  if (s) { s.slim = !!slim; saveSettings(); }
  return publicSettings();
});
ipcMain.handle('skin:remove', (_e, id) => {
  settings.skins = settings.skins.filter((s) => s.id !== id);
  try { fs.unlinkSync(skinPath(id)); } catch {}
  if (settings.activeSkin === id) settings.activeSkin = settings.skins[0] ? settings.skins[0].id : null;
  saveSettings();
  return publicSettings();
});

/* ------------------------------------------------------------------ launch */
let launching = false;

async function ensureFabric(root, mc) {
  const r = await fetch(`https://meta.fabricmc.net/v2/versions/loader/${mc}`, { headers: { 'User-Agent': UA } });
  if (!r.ok) throw new Error(`Fabric meta: ${r.status}`);
  const loaders = await r.json();
  const stable = loaders.find((l) => l.loader && l.loader.stable) || loaders[0];
  if (!stable) throw new Error(`Fabric пока не поддерживает ${mc}`);
  const lv = stable.loader.version;
  const id = `fabric-loader-${lv}-${mc}`;
  const dir = path.join(root, 'versions', id);
  const jsonPath = path.join(dir, `${id}.json`);
  if (!fs.existsSync(jsonPath)) {
    const pr = await fetch(`https://meta.fabricmc.net/v2/versions/loader/${mc}/${lv}/profile/json`, { headers: { 'User-Agent': UA } });
    if (!pr.ok) throw new Error(`Fabric profile: ${pr.status}`);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(jsonPath, await pr.text());
  }
  return id;
}

const clientDir = () => (isDev ? path.join(__dirname, 'client') : path.join(process.resourcesPath, 'client'));

function syncClient(profile) {
  const mods = path.join(instanceDir(profile), 'mods');
  fs.mkdirSync(mods, { recursive: true });
  for (const f of fs.readdirSync(mods)) if (isMetelCore(f)) fs.unlinkSync(path.join(mods, f));
  if (!profile.client) return 0;
  let n = 0;
  const src = clientDir();
  if (fs.existsSync(src)) for (const f of fs.readdirSync(src)) if (f.endsWith('.jar')) { fs.copyFileSync(path.join(src, f), path.join(mods, f)); n++; }
  return n;
}

function writeSkinConfig(profile) {
  const dir = path.join(instanceDir(profile), 'config', 'metel');
  fs.mkdirSync(dir, { recursive: true });
  const s = settings.skins.find((x) => x.id === settings.activeSkin);
  const cfg = path.join(dir, 'skin.json');
  if (!s || !fs.existsSync(skinPath(s.id))) { try { fs.unlinkSync(cfg); } catch {} return; }
  fs.copyFileSync(skinPath(s.id), path.join(dir, 'skin.png'));
  fs.writeFileSync(cfg, JSON.stringify({ file: path.join(dir, 'skin.png'), slim: !!s.slim, name: settings.nickname }, null, 2));
}

ipcMain.handle('game:launch', async (_e, profileId) => {
  if (launching) return { ok: false, error: 'Уже запускается' };
  launching = true;
  try {
    const { Client, Authenticator } = require('minecraft-launcher-core');
    const profile = getProfile(profileId);
    const root = settings.rootDir;
    const gameDir = instanceDir(profile);
    fs.mkdirSync(gameDir, { recursive: true });

    send('game:status', { stage: 'prepare', text: 'Подготовка сборки…', progress: 0.02 });
    const fabricId = await ensureFabric(root, profile.version);
    send('game:status', { stage: 'prepare', text: 'Fabric Loader готов', progress: 0.06 });
    syncClient(profile);
    writeSkinConfig(profile);

    const launcher = new Client();
    const ram = profile.ram || settings.ram;
    launcher.on('progress', (e) => {
      const p = e.total ? e.task / e.total : 0;
      send('game:status', { stage: 'download', text: `Загрузка: ${e.type} (${e.task}/${e.total})`, progress: 0.06 + p * 0.84 });
    });
    launcher.on('package-extract', () => send('game:status', { stage: 'extract', text: 'Распаковка…', progress: 0.92 }));
    launcher.on('debug', (m) => send('game:log', String(m)));
    launcher.on('data', (m) => {
      send('game:log', String(m));
      if (/Setting user|Backend library|LWJGL|Sound engine/i.test(String(m))) send('game:status', { stage: 'running', text: 'Игра запущена', progress: 1 });
    });
    launcher.on('close', (code) => {
      launching = false;
      send('game:closed', code);
      if (win && !win.isDestroyed()) win.show();
    });

    send('game:status', { stage: 'start', text: 'Запуск Minecraft…', progress: 0.95 });
    const proc = await launcher.launch({
      authorization: Authenticator.getAuth(settings.nickname || 'Player'),
      root,
      javaPath: settings.javaPath || 'java',
      version: { number: profile.version, type: 'release', custom: fabricId },
      memory: { max: `${ram}M`, min: '1024M' },
      window: settings.fullscreen ? undefined : { width: settings.width, height: settings.height },
      overrides: { detached: false, gameDirectory: gameDir }
    });
    if (!proc) {
      launching = false;
      return { ok: false, error: 'Не удалось запустить процесс. Проверьте Java 21 и путь к ней в настройках.' };
    }
    if (settings.closeOnLaunch && win) win.minimize();
    return { ok: true };
  } catch (e) {
    launching = false;
    return { ok: false, error: e && e.message ? e.message : String(e) };
  }
});
