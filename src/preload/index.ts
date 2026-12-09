import { contextBridge, ipcRenderer } from 'electron'
import type { CooperApi, Snapshot, UiCommand } from '../shared/types'

const call =
  (name: string) =>
  (...args: unknown[]) =>
    ipcRenderer.invoke('cooper', name, ...args)

const api: CooperApi = {
  newTrail: call('newTrail'),
  submitTrail: call('submitTrail'),
  selectNode: call('selectNode'),
  navigateNode: call('navigateNode'),
  closeNode: call('closeNode'),
  closeTrail: call('closeTrail'),
  renameTrail: call('renameTrail'),
  toggleTrail: call('toggleTrail'),
  back: call('back'),
  forward: call('forward'),
  reload: call('reload'),
  undoClose: call('undoClose'),
  toggleSidebar: call('toggleSidebar'),
  switchSpace: call('switchSpace'),
  createSpace: call('createSpace'),
  renameSpace: call('renameSpace'),
  spaceMenu: call('spaceMenu'),
  moveTrail: call('moveTrail'),
  setSpaceIsolated: call('setSpaceIsolated'),
  openPalette: call('openPalette'),
  closePalette: call('closePalette'),
  search: call('search') as CooperApi['search'],
  openResult: call('openResult'),
  openInput: call('openInput'),
  ready: call('ready') as () => Promise<Snapshot>,
  onState(cb) {
    const fn = (_: unknown, s: Snapshot) => cb(s)
    ipcRenderer.on('state', fn)
    return () => ipcRenderer.off('state', fn)
  },
  onCommand(cb) {
    const fn = (_: unknown, c: UiCommand) => cb(c)
    ipcRenderer.on('command', fn)
    return () => ipcRenderer.off('command', fn)
  }
}

contextBridge.exposeInMainWorld('cooper', api)
