const { contextBridge, ipcRenderer, webUtils } = require('electron');

const inv = (c, ...a) => ipcRenderer.invoke(c, ...a);
const on = (channel, cb) => {
  const h = (_e, payload) => cb(payload);
  ipcRenderer.on(channel, h);
  return () => ipcRenderer.removeListener(channel, h);
};

contextBridge.exposeInMainWorld('metel', {
  win: {
    minimize: () => ipcRenderer.send('win:minimize'),
    maximize: () => ipcRenderer.send('win:maximize'),
    close: () => ipcRenderer.send('win:close'),
    onState: (cb) => on('win:state', cb)
  },
  settings: {
    get: () => inv('settings:get'),
    set: (patch) => inv('settings:set', patch),
    pickRoot: () => inv('settings:pickRoot')
  },
  profiles: {
    create: (d) => inv('profiles:create', d),
    update: (id, patch) => inv('profiles:update', id, patch),
    setActive: (id) => inv('profiles:setActive', id),
    duplicate: (id) => inv('profiles:duplicate', id),
    remove: (id, files) => inv('profiles:delete', id, files),
    openDir: (id) => ipcRenderer.send('profiles:openDir', id),
    versions: () => inv('versions:list')
  },
  content: {
    list: (kind, pid) => inv('content:list', kind, pid),
    toggle: (kind, pid, file) => inv('content:toggle', kind, pid, file),
    remove: (kind, pid, file) => inv('content:remove', kind, pid, file),
    add: (kind, pid) => inv('content:add', kind, pid),
    addFiles: (kind, pid, files) => inv('content:addPaths', kind, pid, [...files].map((f) => webUtils.getPathForFile(f))),
    openDir: (kind, pid) => ipcRenderer.send('content:openDir', kind, pid)
  },
  modrinth: {
    search: (o) => inv('modrinth:search', o),
    install: (o) => inv('modrinth:install', o)
  },
  skins: {
    list: () => inv('skin:list'),
    import: () => inv('skin:import'),
    importByName: (n) => inv('skin:importByName', n),
    select: (id) => inv('skin:select', id),
    setSlim: (id, v) => inv('skin:setSlim', id, v),
    remove: (id) => inv('skin:remove', id)
  },
  game: {
    launch: (pid) => inv('game:launch', pid),
    onStatus: (cb) => on('game:status', cb),
    onLog: (cb) => on('game:log', cb),
    onClosed: (cb) => on('game:closed', cb)
  }
});
