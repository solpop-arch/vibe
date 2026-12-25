import { useEffect, useRef, useState, useCallback, useMemo } from 'react'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { getVersion } from '@tauri-apps/api/app'
import * as api from './api'
import FileExplorer from './components/FileExplorer'
import FileViewer from './components/FileViewer'
import QuickOpen from './components/QuickOpen'
import { buildChangedList } from './components/ChangedFiles'
import TabBar from './components/TabBar'
import ProjectSwitcher, { CollapsedLead } from './components/ProjectSwitcher'
import StatusBar from './components/StatusBar'
import HelpPanel from './components/HelpPanel'
import { loadPalette, PALETTE_KEY } from './palettes'
import ProjectDashboard from './components/Dashboard'
import NoRootScreen from './components/NoRootScreen'
import Modal, { PRIMARY_BUTTON, PLAIN_BUTTON, cycleFocus } from './components/Modal'
import SaveChanges from './components/SaveChanges'
import {
  resolveKey, formatReadError, FONT_UI,
  DOC_EXTENSIONS, DOC_FOLDERS, EXT_TO_LANG, LANG_COLORS,
  RECENT_CHANGES_LIMIT, isHiddenFile, basenameOf, makeRecentEntry,
} from './constants'
import {
  loadProjects, addProject, removeProject, restoreProject,
  loadProjectState, saveProjectState, rememberProject, lastProject, previousProject,
} from './projectStore'
import { matchShortcut } from './shortcuts'
import { needsConfirm, addFileTabs, failureText } from './openRequest'
import {
  newTab, isTabDirty, startEdit, endEdit, reloaded, fromDisk, saved, toggled, saveConflict,
  toggleTaskAtLine, isUnder, renameInTabs,
} from './tabState'
import { createPathQueue } from './diskQueue'
import { toLF, withEol } from './eol'

// ── Sidebar resize ────────────────────────────────────────────────────────────
const SIDEBAR_DEFAULT_WIDTH = 220
const SIDEBAR_MIN_WIDTH     = 180
const SIDEBAR_MAX_CAP       = 480

function clampSidebarWidth(w) {
  const vwMax = Math.floor(window.innerWidth * 0.6)
  const max   = Math.min(SIDEBAR_MAX_CAP, vwMax)
  return Math.max(SIDEBAR_MIN_WIDTH, Math.min(max, w))
}

function loadSidebarWidth() {
  const raw = parseInt(localStorage.getItem('vibe-sidebar-width') || '', 10)
  return clampSidebarWidth(Number.isFinite(raw) ? raw : SIDEBAR_DEFAULT_WIDTH)
}

// How long the watcher may take to report our own delete or rename.
const OWN_CHANGE_MS = 2000

const missingText = (path, missing) => missing === 'folder'
  ? `${path} was deleted or moved and its folder is gone. Your edits are still here; copy them somewhere else.`
  : `${path} was deleted or moved. Save to create it again.`

const isReloadKey = (e) => e.key === 'F5' || ((e.metaKey || e.ctrlKey) && resolveKey(e.key) === 'r')
const isOverSelection = (x, y) => {
  const selection = window.getSelection()
  if (!selection.rangeCount || selection.isCollapsed) return false
  return [...selection.getRangeAt(0).getClientRects()].some(r => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom)
}
// Whether two reads of a path found the same thing.
const sameDisk = (a, b) => a.content === b.content && a.error === b.error

const folderErrorText = (path) => `Couldn't open ${basenameOf(path) || path}: folder not found`

// ── App ───────────────────────────────────────────────────────────────────────
function App() {
  const explorerRef = useRef(null)
  const viewerRef   = useRef(null)

  const selectedFileRef    = useRef(null)
  const rootPathRef        = useRef('')
  const handleEscapeKeyRef = useRef(null)
  const handleViewerKeyRef = useRef(null)
  const handleKeyRef       = useRef(null)
  const openSearchRef      = useRef(null)
  const closeSearchRef     = useRef(null)
  const activeFocusRef     = useRef('explorer')
  const pendingActionRef   = useRef(null)
  const openBusyRef        = useRef(false)
  const pumpAgainRef       = useRef(false)       // a request arrived while busy
  const heldOpenPlanRef    = useRef(null)
  const leaveBusyRef       = useRef(false)
  const queuedRef          = useRef([])          // requests waiting for the dialog
  const questionsRef       = useRef([])          // yes/no questions, the first is shown
  const cancelRef          = useRef(null)
  const ownChangesRef      = useRef([])          // paths we just deleted or renamed
  const missingToldRef     = useRef(new Set())
  const projectRef         = useRef(0)           // bumped on each project switch
  const dialogRef          = useRef(null)
  const saveRef            = useRef(null)
  const questionRef        = useRef(null)
  const diskRef            = useRef(null)
  if (!diskRef.current) diskRef.current = createPathQueue()
  const writesRef          = useRef(new Set())   // in-flight disk writes to finish before setRoot
  const switchSeqRef       = useRef(0)           // the latest project switch asked for
  const backendRootRef = useRef(null)  // the folder Rust lists and watches
  const switchDoneRef      = useRef(null)        // settles with that switch
  const tabsOwnerRef       = useRef(null)        // rootPath whose tabs are live and ready to persist
  const explorerFocusedRef = useRef(false)
  const seenRef            = useRef(new Map())   // path → file text last read or written, endings and all
  const savedPathsRef      = useRef(new Set())   // files whose latest change is ours

  const [rootReady, setRootReady]               = useState(false)
  const [rootChecked, setRootChecked]           = useState(false)
  const [notices, setNotices]                   = useState([])  // { text, kind: 'error' | 'info' }
  const [tabs, setTabs]                         = useState([])
  const [activeId, setActiveId]                 = useState(null)
  const [pendingAction, setPendingAction]       = useState(null)
  const [questions, setQuestions]               = useState([])
  const [activeFocus, setActiveFocus]           = useState('explorer')
  const [explorerFocused, setExplorerFocused]   = useState(false)
  const [sidebarVisible, setSidebarVisible]     = useState(true)
  const [sidebarWidth, setSidebarWidth]         = useState(() => loadSidebarWidth())
  const [isResizing, setIsResizing]             = useState(false)
  const [refreshKey, setRefreshKey]             = useState(0)
  const [theme, setTheme]                       = useState(() => localStorage.getItem('vibe-theme') || 'light')
  const [palette, setPalette]                   = useState(loadPalette)
  const [helpOpen, setHelpOpen]                 = useState(false)
  const [quickOpen, setQuickOpen] = useState(false)
  const [fileIndex, setFileIndex] = useState(null)
  const closedTabsRef = useRef(new Map())
  const dashboardReturnRef = useRef(null)
  const dashboardFocusRef = useRef(null)
  const [switcherOpen, setSwitcherOpen]         = useState(false)
  const [appVersion, setAppVersion]             = useState('')
  const [rootPath, setRootPath]                 = useState('')
  const [changedFiles, setChangedFiles]         = useState(new Set())
  const [recentChanges, setRecentChanges]       = useState([])
  const [dashboardData, setDashboardData]       = useState(null)
  const [brokenLinks, setBrokenLinks]           = useState([])
  const [orphanDocs, setOrphanDocs]             = useState([])
  const [graphData, setGraphData]               = useState(null)
  const [projects, setProjects]                 = useState(() => loadProjects())
  const [gitInfo, setGitInfo]                   = useState({ isRepo: false, branch: null, filesByAbs: new Map(), dirtyCount: 0 })
  const [refreshing, setRefreshing]             = useState(false)
  const [justRefreshed, setJustRefreshed]       = useState(false)
  const navScrollsByTabRef                      = useRef(new Map())
  const gitRefetchTimerRef                      = useRef(null)
  const dashboardRefetchTimerRef                = useRef(null)
  const activeIdRef                             = useRef(null)
  // tabsRef is the current tab list: every change goes through commitTabs, so
  // async work never reads a list older than its own writes.
  const tabsRef                                 = useRef([])
  activeIdRef.current = activeId

  const active                                  = tabs.find(t => t.id === activeId) || null
  const selectedFile        = active?.file ?? null
  const fileContent         = active?.content ?? ''
  const isEditing           = active?.isEditing ?? false
  const editContent         = active?.editContent ?? ''
  const externallyChanged   = active?.externallyChanged ?? false
  const diffMode            = active?.diffMode ?? false
  const nav                 = active?.nav ?? { stack: [], index: -1 }
  const fileLoading         = active?.loading ?? false
  const navRef              = useRef(nav)
  navRef.current = nav

  const commitTabs = useCallback((change) => {
    tabsRef.current = change(tabsRef.current)
    setTabs(tabsRef.current)
  }, [])
  const activate = useCallback((id) => { activeIdRef.current = id; setActiveId(id) }, [])
  const showDialog = useCallback((action) => { pendingActionRef.current = action; setPendingAction(action) }, [])
  const notify = useCallback((msg) => setNotices(list => list.some(n => n.text === msg) ? list : [...list, { text: msg, kind: 'error' }]), [])
  // A copy is a quiet, short-lived note. Copying the same thing again starts its
  // time over, so it stays as long as the user keeps pressing.
  const copyTimersRef = useRef(new Map())
  const notifyCopy = useCallback((msg) => {
    setNotices(list => list.some(n => n.text === msg) ? list : [...list, { text: msg, kind: 'info' }])
    clearTimeout(copyTimersRef.current.get(msg))
    copyTimersRef.current.set(msg, setTimeout(() => {
      copyTimersRef.current.delete(msg)
      setNotices(list => list.filter(n => !(n.text === msg && n.kind === 'info')))
    }, 2500))
  }, [])
  useEffect(() => () => {
    copyTimersRef.current.forEach(clearTimeout)
    copyTimersRef.current.clear()
  }, [])
  const commitQuestions = (list) => { questionsRef.current = list; setQuestions(list) }
  // Our own dialog rather than window.confirm: Enter must land on Cancel.
  const ask = useCallback((message, ok) => new Promise(resolve => {
    commitQuestions([...questionsRef.current, { message, ok, resolve }])
  }), [])
  // Something is being decided; other requests wait for it.
  const blocked = () => !!(pendingActionRef.current || leaveBusyRef.current || questionsRef.current.length)
  const findTab = (id) => tabsRef.current.find(t => t.id === id)
  const updateTabById = useCallback((id, change) => {
    commitTabs(ts => ts.map(t => t.id === id ? change(t) : t))
  }, [commitTabs])
  // Apply a disk result only if the tab still shows that file.
  const patchTab = useCallback((id, path, change) => {
    updateTabById(id, t => t.file.path === path ? change(t) : t)
  }, [updateTabById])
  const setEditContent = useCallback((v) => updateTabById(activeIdRef.current, t => ({ ...t, editContent: v })), [updateTabById])
  const setDiffMode    = useCallback((v) => updateTabById(activeIdRef.current, t => ({ ...t, diffMode: v })), [updateTabById])

  const getNavScrolls = useCallback((id) => {
    let arr = navScrollsByTabRef.current.get(id)
    if (!arr) { arr = []; navScrollsByTabRef.current.set(id, arr) }
    return arr
  }, [])

  useEffect(() => { getVersion().then(setAppVersion).catch(() => {}) }, [])

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme === 'dark' ? 'dark' : '')
    localStorage.setItem('vibe-theme', theme)
  }, [theme])

  useEffect(() => {
    document.documentElement.setAttribute('data-palette', palette)
    localStorage.setItem(PALETTE_KEY, palette)
  }, [palette])

  useEffect(() => {
    localStorage.setItem('vibe-sidebar-width', String(sidebarWidth))
  }, [sidebarWidth])

  useEffect(() => {
    const onResize = () => setSidebarWidth(w => clampSidebarWidth(w))
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  const startSidebarResize = useCallback((e) => {
    e.preventDefault()
    const startX = e.clientX
    const startW = sidebarWidth
    setIsResizing(true)
    let frame = 0
    let nextW = startW
    const onMove = (ev) => {
      nextW = clampSidebarWidth(startW + (ev.clientX - startX))
      if (!frame) {
        frame = requestAnimationFrame(() => {
          frame = 0
          setSidebarWidth(nextW)
        })
      }
    }
    const onUp = () => {
      if (frame) cancelAnimationFrame(frame)
      setIsResizing(false)
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }, [sidebarWidth])

  const resetSidebarWidth = useCallback(() => {
    setSidebarWidth(clampSidebarWidth(SIDEBAR_DEFAULT_WIDTH))
  }, [])

  const isDark = theme === 'dark'

  selectedFileRef.current     = selectedFile
  rootPathRef.current         = rootPath
  activeFocusRef.current      = activeFocus
  explorerFocusedRef.current  = explorerFocused

  const isDirty = isEditing && editContent !== fileContent

  const makeTabId = () => `tab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`

  const trackWrite = (promise) => {
    const settled = promise.then(() => {}, () => {})
    writesRef.current.add(settled)
    settled.then(() => writesRef.current.delete(settled))
    return promise
  }

  // `content` is what tabs hold (LF), `raw` the file as it is.
  const readDisk = useCallback((path) => api.readFile(path).then(
    d => ({ content: toLF(d.content || ''), raw: d.content || '' }),
    err => {
      const text = String(err?.message ?? err)
      const missing = text === 'File not found' ? 'file' : text === 'Folder not found' ? 'folder' : undefined
      return { error: formatReadError(err), missing }
    },
  ), [])

  const syncTab = useCallback((id, path, apply = fromDisk) => {
    const project = projectRef.current
    return diskRef.current.run(path, async () => {
      const disk = await readDisk(path)
      if (project !== projectRef.current) return
      if (disk.error == null) seenRef.current.set(path, disk.raw)
      patchTab(id, path, t => apply(t, disk))
    })
  }, [readDisk, patchTab])

  // Replace a tab's file. navStrategy: {type:'append', scroll?} | {type:'history', newIndex} | {type:'reset'}
  const replaceTabFile = useCallback((id, file, navStrategy) => {
    updateTabById(id, t => {
      let newNav = t.nav
      if (navStrategy?.type === 'append') {
        const truncated = t.nav.stack.slice(0, t.nav.index + 1)
        const scrolls = navScrollsByTabRef.current.get(id) || []
        const kept = scrolls.slice(0, truncated.length)
        kept[truncated.length] = navStrategy.scroll
        navScrollsByTabRef.current.set(id, kept)
        newNav = { stack: [...truncated, file], index: truncated.length }
      } else if (navStrategy?.type === 'history') {
        newNav = { ...t.nav, index: navStrategy.newIndex }
      } else if (navStrategy?.type === 'reset') {
        navScrollsByTabRef.current.set(id, [])
        newNav = { stack: [file], index: 0 }
      }
      return { ...newTab(id, file), nav: newNav }
    })
    syncTab(id, file.path)
  }, [updateTabById, syncTab])

  // These can take a while, so an answer for the previous project is dropped.
  const loadGitStatus = useCallback(async (rootAbs) => {
    const project = projectRef.current
    try {
      const s = await api.gitStatus()
      if (project !== projectRef.current) return
      setGitInfo(prev => {
        if (!s.isRepo) {
          if (!prev.isRepo) return prev
          return { isRepo: false, branch: null, filesByAbs: new Map(), dirtyCount: 0 }
        }
        const base = rootAbs || ''
        const filesByAbs = new Map()
        Object.entries(s.files || {}).forEach(([rel, state]) => {
          filesByAbs.set(base + '/' + rel, state)
        })
        // Short-circuit when nothing materially changed — avoids cascading re-renders
        if (
          prev.isRepo &&
          prev.branch === s.branch &&
          prev.filesByAbs.size === filesByAbs.size
        ) {
          let same = true
          for (const [k, v] of filesByAbs) {
            if (prev.filesByAbs.get(k) !== v) { same = false; break }
          }
          if (same) return prev
        }
        return { isRepo: true, branch: s.branch, filesByAbs, dirtyCount: filesByAbs.size }
      })
    } catch (e) { console.error('git_status failed:', e) }
  }, [])

  const scheduleGitRefetch = useCallback((rootAbs) => {
    if (gitRefetchTimerRef.current) clearTimeout(gitRefetchTimerRef.current)
    gitRefetchTimerRef.current = setTimeout(() => loadGitStatus(rootAbs), 200)
  }, [loadGitStatus])

  useEffect(() => () => {
    if (gitRefetchTimerRef.current) clearTimeout(gitRefetchTimerRef.current)
    if (dashboardRefetchTimerRef.current) clearTimeout(dashboardRefetchTimerRef.current)
  }, [])

  const loadDashboard = useCallback(async () => {
    const project = projectRef.current
    try {
      const result = await api.listAllFiles()
      if (project !== projectRef.current) return
      const rootPath_ = result.rootPath || ''
      const allFiles = (result.files || []).map(f => {
        const rel = f.path.startsWith(rootPath_) ? f.path.slice(rootPath_.length + 1) : f.name
        const slashIdx = rel.indexOf('/')
        const parentDir = slashIdx >= 0 ? rel.slice(0, slashIdx) : null
        return { ...f, parentDir, relDir: slashIdx >= 0 ? rel.slice(0, rel.lastIndexOf('/')) : null }
      })
      setFileIndex({ files: allFiles, partial: !!result.shallow })
      const totalFolders = result.totalFolders || 0
      const extCounts = {}, docs = []
      allFiles.forEach(file => {
        if (isHiddenFile(file)) return
        const ext = file.name.split('.').pop()?.toLowerCase() || ''
        extCounts[ext] = (extCounts[ext] || 0) + 1
        if (DOC_EXTENSIONS.has(ext)) docs.push(file)
        else if (file.relDir && DOC_FOLDERS.has(file.relDir.split('/')[0]?.toLowerCase())) docs.push(file)
      })
      const docsWithLines = await Promise.all(docs.map(async (doc) => {
        try {
          const d = await api.readFile(doc.path)
          const lines = (d.content || '').split('\n').length
          return { ...doc, lineCount: lines }
        } catch (_) { return { ...doc, lineCount: 0 } }
      }))
      if (project !== projectRef.current) return
      const langCounts = {}
      Object.entries(extCounts).forEach(([ext, count]) => { const lang = EXT_TO_LANG[ext]; if (lang) langCounts[lang] = (langCounts[lang] || 0) + count })
      const totalLang = Object.values(langCounts).reduce((a, b) => a + b, 0) || 1
      const langStats = Object.entries(langCounts).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([name, count]) => ({ name, pct: Math.round(count / totalLang * 100), color: LANG_COLORS[name] || LANG_COLORS.Other }))
      const recentFiles = allFiles
        .filter(f => f.modifiedMs && !isHiddenFile(f) && !savedPathsRef.current.has(f.path))
        .sort((a, b) => b.modifiedMs - a.modifiedMs)
        .slice(0, RECENT_CHANGES_LIMIT)
        .map(f => makeRecentEntry(f.path, f.modifiedMs))
      setRecentChanges(recentFiles)
      if (result.shallow) notify('This folder is too large to scan: only its top level is listed here.')
      setDashboardData({ projectName: basenameOf(rootPath_) || 'project', projectPath: rootPath_, totalFiles: allFiles.length, totalFolders, langStats, docs: docsWithLines, fileTimes: new Map(allFiles.filter(f => f.modifiedMs).map(f => [f.path, f.modifiedMs])) })
    } catch (e) { console.error('Dashboard load failed:', e) }
  }, [notify])

  const loadLinkHealth = useCallback(async () => {
    const project = projectRef.current
    try {
      const [broken, orphans, graph] = await Promise.all([
        api.getBrokenLinks(),
        api.getOrphanDocs(),
        api.getGraphData(),
      ])
      if (project !== projectRef.current) return
      setBrokenLinks(broken || [])
      setOrphanDocs(orphans || [])
      setGraphData(graph || null)
    } catch (e) { console.error('Link health load failed:', e) }
  }, [])

  const handleFocusChange = useCallback((target) => {
    setActiveFocus(target)
    setTimeout(() => {
      if (target === 'explorer' && explorerRef.current) explorerRef.current.focus()
      else if (target === 'viewer' && viewerRef.current) viewerRef.current.focus()
    }, 10)
  }, [])

  // Writes `text` with the line endings of `disk`, the file as just read.
  // Resolves 'exists' when a file to be created turned out to be there.
  const writeDisk = async (path, text, disk, create = false) => {
    const raw = withEol(text, disk.raw ?? seenRef.current.get(path))
    try { await api.writeFile(path, raw, create) }
    catch (e) {
      if (create && String(e?.message ?? e) === 'A file or folder with that name already exists') return 'exists'
      notify(`Couldn't save ${path} (${e}). Your edits are still here.`)
      return false
    }
    seenRef.current.set(path, raw)
    savedPathsRef.current.add(path)
    return true
  }

  const confirmOverwrite = (name, conflict) => ask(...(conflict === 'changed'
    ? [`${name} was changed on disk. Overwrite it with your edits?`, 'Overwrite']
    : [`Couldn't read ${name} to check for other changes. Save anyway?`, 'Save anyway']))

  // Write a tab's edits. Resolves true when nothing of it is left unsaved.
  const saveTab = (id) => {
    const path = findTab(id)?.file.path
    if (!path) return Promise.resolve(true)
    return trackWrite(diskRef.current.run(path, async () => {
      // Reading and asking take time: the tab may show another file by then,
      // or its edits may have been discarded.
      const editing = () => { const t = findTab(id); return t && t.file.path === path && t.isEditing ? t : null }
      if (!editing()) return true
      let disk = await readDisk(path)
      // The disk can move while a question is up: an answer holds only for what
      // was there when it was asked, so read again and ask again if it differs.
      for (;;) {
        const tab = editing()
        if (!tab || !(isTabDirty(tab) || disk.missing)) return true
        const keep = () => { patchTab(id, path, t => fromDisk(t, disk)); return false }
        if (disk.missing === 'folder') { notify(missingText(path, 'folder')); return keep() }
        const conflict = !disk.missing && saveConflict(tab, disk, tab.editContent)
        if (disk.missing || conflict) {
          if (disk.missing) {
            if (!await ask(`${tab.file.name} no longer exists. Create it again?`, 'Create')) return keep()
          } else if (!await confirmOverwrite(tab.file.name, conflict)) {
            if (conflict === 'changed') patchTab(id, path, t => ({ ...t, externallyChanged: true }))
            return false
          }
          const now = await readDisk(path)
          if (!sameDisk(disk, now)) { disk = now; continue }
        }
        const text = editing()?.editContent
        if (text == null) return true
        const written = await writeDisk(path, text, disk, !!disk.missing)
        if (written === 'exists') { disk = await readDisk(path); continue }
        if (!written) return false
        patchTab(id, path, t => saved(t, text))
        return true
      }
    }))
  }
  const saveFile = () => saveTab(activeIdRef.current)

  // View-mode task-checkbox toggle: persist straight to the file. The line is
  // toggled in the tab's latest content, so quick clicks don't undo each other.
  const saveContent = (nextContent, line) => {
    const id = activeIdRef.current
    const path = findTab(id)?.file.path
    if (!path) return
    trackWrite(diskRef.current.run(path, async () => {
      const tab = findTab(id)
      if (!tab || tab.file.path !== path || tab.loading || tab.error || tab.isEditing) return
      const text = line ? toggleTaskAtLine(tab.content, line) : nextContent
      if (text == null) return
      let disk = await readDisk(path)
      for (;;) {
        const conflict = saveConflict(tab, disk, text)
        if (!conflict) break
        if (!await confirmOverwrite(tab.file.name, conflict)) {
          patchTab(id, path, t => fromDisk(t, disk))
          return
        }
        const now = await readDisk(path)
        if (sameDisk(disk, now)) break
        disk = now
      }
      if (await writeDisk(path, text, disk)) patchTab(id, path, t => toggled(t, text))
    }))
  }

  const reloadTab = (id) => {
    const path = findTab(id)?.file.path
    if (!path) return
    diskRef.current.run(path, async () => {
      const disk = await readDisk(path)
      const tab = findTab(id)
      if (!tab || tab.file.path !== path) return
      if (isTabDirty(tab)) {
        if (disk.error != null) { notify(`Couldn't reload ${path}. Your edits are still here.`); return }
        if (!await ask(`Discard your edits to ${tab.file.name} and load the version on disk?`, 'Discard edits')) return
      }
      if (disk.error == null) seenRef.current.set(path, disk.raw)
      patchTab(id, path, t => reloaded(t, disk))
    })
  }
  const reloadCurrentFile = () => reloadTab(activeIdRef.current)

  const openOrSwitchToFile = useCallback((file) => {
    if (!file || file.isDirectory) return
    const unmark = () => setChangedFiles(prev => { if (!prev.has(file.path)) return prev; const n = new Set(prev); n.delete(file.path); return n })
    const existing = tabsRef.current.find(t => t.file.path === file.path)
    if (existing) {
      activate(existing.id)
      unmark()
      handleFocusChange('viewer')
      return
    }
    const tab = newTab(makeTabId(), file)
    navScrollsByTabRef.current.set(tab.id, [])
    commitTabs(ts => [...ts, tab])
    activate(tab.id)
    unmark()
    handleFocusChange('viewer')
    syncTab(tab.id, file.path)
  }, [activate, commitTabs, handleFocusChange, syncTab])

  // Remove tabs, moving to a neighbour if the shown one goes.
  const dropTabs = useCallback((matches) => {
    const all = tabsRef.current
    const idx = all.findIndex(t => t.id === activeIdRef.current)
    const remaining = all.filter(t => !matches(t))
    if (remaining.length === all.length) return
    all.filter(matches).forEach(t => navScrollsByTabRef.current.delete(t.id))
    commitTabs(() => remaining)
    if (idx >= 0 && matches(all[idx])) {
      if (remaining.length === 0) { activate(null); handleFocusChange('explorer') }
      else activate(remaining[Math.min(idx, remaining.length - 1)].id)
    }
  }, [activate, commitTabs, handleFocusChange])
  const closeTab = useCallback((id) => {
    const tab = tabsRef.current.find(t => t.id === id)
    if (tab) {
      const history = closedTabsRef.current.get(rootPathRef.current) || []
      closedTabsRef.current.set(rootPathRef.current, [...history, tab.file].slice(-20))
    }
    dropTabs(t => t.id === id)
  }, [dropTabs])

  const restoreProjectTabs = useCallback(async (path, project) => {
    const savedState = loadProjectState(path)
    if (savedState.tabs.length === 0) {
      if (project === projectRef.current) tabsOwnerRef.current = path
      return
    }
    const results = await Promise.all(savedState.tabs.map(filePath =>
      diskRef.current.run(filePath, async () => {
        const disk = await readDisk(filePath)
        if (project === projectRef.current && disk.error == null) {
          seenRef.current.set(filePath, disk.raw)
        }
        return { filePath, disk }
      })
    ))
    if (project !== projectRef.current) return

    const surviving = results.filter(r => !r.disk.missing)
    let survivingBeforeActive = 0
    for (const r of results) {
      if (r.filePath === savedState.active) break
      if (!r.disk.missing) survivingBeforeActive++
    }

    const current = tabsRef.current
    const restoredPaths = new Set()
    const restoredTabs = surviving.map(({ filePath, disk }) => {
      restoredPaths.add(filePath)
      const existing = current.find(t => t.file.path === filePath)
      if (existing) return fromDisk(existing, disk)
      const tab = fromDisk(newTab(makeTabId(), { path: filePath, name: basenameOf(filePath) }), disk)
      navScrollsByTabRef.current.set(tab.id, [])
      return tab
    })
    const laterTabs = current.filter(t => !restoredPaths.has(t.file.path))
    const nextTabs = [...restoredTabs, ...laterTabs]

    let nextActiveId = activeIdRef.current
    if (!nextActiveId || !nextTabs.some(t => t.id === nextActiveId)) {
      const exact = restoredTabs.find(t => t.file.path === savedState.active)
      const fallback = restoredTabs.length > 0
        ? restoredTabs[Math.min(survivingBeforeActive, restoredTabs.length - 1)]
        : (laterTabs[0] ?? null)
      nextActiveId = (exact ?? fallback)?.id ?? null
    }

    tabsOwnerRef.current = path
    commitTabs(() => nextTabs)
    activate(nextActiveId)
    if (nextActiveId && !explorerFocusedRef.current) setActiveFocus('viewer')
    const finalActivePath = nextTabs.find(t => t.id === nextActiveId)?.file.path ?? null
    if (finalActivePath) {
      setChangedFiles(prev => { if (!prev.has(finalActivePath)) return prev; const n = new Set(prev); n.delete(finalActivePath); return n })
    }
    saveProjectState(path, { tabs: nextTabs.map(t => t.file.path), active: finalActivePath })
  }, [activate, commitTabs, readDisk])

  const enterProject = useCallback((path) => {
    const sameRoot = path === rootPathRef.current
    const project = ++projectRef.current
    tabsOwnerRef.current = null
    ownChangesRef.current = []
    commitTabs(() => []); activate(null)
    navScrollsByTabRef.current = new Map()
    seenRef.current = new Map(); savedPathsRef.current = new Set()
    setChangedFiles(new Set()); setRecentChanges([])
    setDashboardData(null); setFileIndex(null); setQuickOpen(false); dashboardReturnRef.current = null
    setBrokenLinks([]); setOrphanDocs([]); setGraphData(null)
    setGitInfo({ isRepo: false, branch: null, filesByAbs: new Map(), dirtyCount: 0 })
    setExplorerFocused(false)
    setActiveFocus('explorer')
    rootPathRef.current = path  // async work reads it before the next render
    setRootPath(path)
    getCurrentWindow().setTitle(`vibe. — ${basenameOf(path)}`)
    const list = addProject(path)
    rememberProject(path)
    setProjects(list)
    if (sameRoot) setRefreshKey(k => k + 1)
    setRootReady(true)
    restoreProjectTabs(path, project)
  }, [activate, commitTabs, restoreProjectTabs])

  // Switching empties the tabs, so it must not take text typed while the folder
  // was opening: go back and ask. `then` runs once the new project is in.
  const switchProject = useCallback((path, then) => {
    const seq = ++switchSeqRef.current
    // What the caller already decided to drop.
    const dropped = new Map(tabsRef.current.filter(isTabDirty).map(t => [t.id, t.editContent]))
    const run = async () => {
      while (writesRef.current.size) await Promise.all([...writesRef.current])
      try { await api.setRoot(path) } catch (e) {
        // An earlier switch that gave way to this one may have left its folder.
        if (seq === switchSeqRef.current && rootPathRef.current && backendRootRef.current !== rootPathRef.current) await api.setRoot(rootPathRef.current)
        throw e
      }
      backendRootRef.current = path
      if (tabsRef.current.some(t => isTabDirty(t) && dropped.get(t.id) !== t.editContent)) {
        // A later switch compares with the same text and does the asking.
        if (seq !== switchSeqRef.current) return
        await api.setRoot(rootPathRef.current)
        backendRootRef.current = rootPathRef.current
        // `background`: a failure is reported here, whether or not it asks.
        guard(anyTab, () => switchProject(path, then), { onError: () => notifyFolderError(path), background: true })
        return
      }
      setSwitcherOpen(false)
      enterProject(path)
      then?.()
    }
    const done = run()
    switchDoneRef.current = done.catch(() => {})
    return done
  }, [enterProject])

  useEffect(() => {
    if (!rootPath || tabsOwnerRef.current !== rootPath) return
    const activePath = tabs.find(t => t.id === activeId)?.file.path ?? null
    saveProjectState(rootPath, { tabs: tabs.map(t => t.file.path), active: activePath })
  }, [rootPath, tabs, activeId])

  // ── Anything that would drop unsaved text goes through guard ──────────────
  // `matches` picks the tabs at risk; proceed(discard) runs once they are safe.
  const guard = (matches, proceed, options = {}) => {
    // One at a time: a request made while another is being decided waits.
    if (blocked()) {
      queuedRef.current.push({ kind: options.kind, run: () => guard(matches, proceed, { ...options, background: true }) })
      return
    }
    const { cancel, kind, onError, background } = options
    if (!tabsRef.current.some(t => matches(t) && isTabDirty(t))) {
      const res = proceed(false)
      return background && onError ? Promise.resolve(res).catch(onError) : res
    }
    showDialog({ matches, proceed, cancel, kind, onError })
  }
  const anyTab = () => true
  const isTab = (id) => (t) => t.id === id

  // Once a dialog is gone: requests that waited for it, then open requests.
  const afterDialog = () => {
    while (queuedRef.current.length && !blocked()) queuedRef.current.shift().run()
    if (!blocked()) pumpOpenRequestsRef.current()
  }
  const afterDialogRef = useRef(afterDialog)
  afterDialogRef.current = afterDialog
  const answer = (yes) => {
    const [question, ...rest] = questionsRef.current
    if (!question) return
    commitQuestions(rest)
    question.resolve(yes)
    // Let the work that asked finish before anything that waited for it.
    if (!rest.length) diskRef.current.idle().then(() => afterDialogRef.current())
  }
  const cancelDialog = () => {
    const action = pendingActionRef.current
    if (!action) return
    showDialog(null)
    action.cancel?.()
    afterDialog()
  }
  const resolveDialog = async (save) => {
    const action = pendingActionRef.current
    if (!action) return
    leaveBusyRef.current = true
    showDialog(null)
    try {
      if (save) {
        for (const tab of tabsRef.current.filter(t => action.matches(t) && isTabDirty(t))) {
          if (!await saveTab(tab.id)) { action.cancel?.(); return }
        }
        // Something was typed while saving: ask again rather than lose it.
        if (tabsRef.current.some(t => action.matches(t) && isTabDirty(t))) { showDialog(action); return }
      }
      await action.proceed(!save)
    } catch (e) {
      if (action.onError) action.onError(e)
      else console.error(e)
    } finally {
      leaveBusyRef.current = false
      afterDialog()
    }
  }

  const notifyFolderError = useCallback((path) => notify(folderErrorText(path)), [notify])
  const requestSwitch = (path) => guard(anyTab, () => switchProject(path), { onError: () => notifyFolderError(path) })
  const requestSwitchHandled = (path) => Promise.resolve(requestSwitch(path)).catch(() => notifyFolderError(path))
  const requestQuit = () => guard(anyTab, () => getCurrentWindow().destroy(), { kind: 'quit' })
  const onCloseRequested = (event) => {
    if (blocked()) {
      event.preventDefault()
      const asked = pendingActionRef.current?.kind === 'quit' || queuedRef.current.some(q => q.kind === 'quit')
      if (!asked) requestQuit()
    } else if (tabsRef.current.some(isTabDirty)) {
      event.preventDefault()
      requestQuit()
    }
  }
  const onCloseRequestedRef = useRef(onCloseRequested)
  onCloseRequestedRef.current = onCloseRequested

  // The explorer is about to delete or rename `path`.
  const beforePathChange = (path) => new Promise(resolve => {
    const matches = (t) => isUnder(t.file.path, path)
    const asked = tabsRef.current.some(t => matches(t) && isTabDirty(t))
    guard(matches, async (discard) => { await diskRef.current.idle(); resolve({ discard, asked }) }, { cancel: () => resolve(false) })
  })
  // The watcher will report what we do here; that is not someone else's change.
  const expectOwnChange = (path, gone) => {
    const now = Date.now()
    ownChangesRef.current = [...ownChangesRef.current.filter(c => c.until > now), { path, gone, until: now + OWN_CHANGE_MS }]
    setChangedFiles(prev => new Set([...prev].filter(p => !isUnder(p, path))))
    setRecentChanges(prev => prev.filter(e => !isUnder(e.path, path)))
  }
  const isOwnChange = (path, disk) => ownChangesRef.current.some(c =>
    c.until > Date.now() && isUnder(path, c.path) && (!c.gone || !disk || disk.error != null))
  const handlePathRemoved = (path) => {
    expectOwnChange(path, true)
    dropTabs(t => isUnder(t.file.path, path))
    for (const p of [...seenRef.current.keys()]) if (isUnder(p, path)) seenRef.current.delete(p)
  }
  const handlePathRenamed = (from, to, discard) => {
    expectOwnChange(from, true)
    expectOwnChange(to, false)
    const moved = tabsRef.current.filter(t => isUnder(t.file.path, from))
    if (discard) commitTabs(ts => ts.map(t => isUnder(t.file.path, from) && isTabDirty(t) ? endEdit(t) : t))
    for (const [p, content] of [...seenRef.current]) {
      if (!isUnder(p, from)) continue
      seenRef.current.delete(p)
      seenRef.current.set(to + p.slice(from.length), content)
    }
    commitTabs(ts => renameInTabs(ts, from, to))
    moved.forEach(({ id }) => syncTab(id, findTab(id).file.path))
  }

  // Carry out a plan from Rust.
  const openPlanFiles = (files) => {
    if (!files.length) return
    const { tabs: next, added, activeId: id } = addFileTabs(tabsRef.current, files, (file) => newTab(makeTabId(), file))
    added.forEach(t => navScrollsByTabRef.current.set(t.id, []))
    commitTabs(() => next)
    activate(id)
    const opened = new Set(files.map(f => f.path))
    setChangedFiles(prev => new Set([...prev].filter(p => !opened.has(p))))
    handleFocusChange('viewer')
    added.forEach(t => syncTab(t.id, t.file.path))
  }
  const applyOpenPlan = async (plan) => {
    plan.failed.map(failureText).forEach(notify)
    if (!plan.project) return openPlanFiles(plan.files)
    try { await switchProject(plan.project, () => openPlanFiles(plan.files)) }
    catch { notifyFolderError(plan.project) }
  }

  const registeredRoots = () => loadProjects().map(p => p.path)
  // The same paths planned for the project that is open now.
  const replan = async (plan) => {
    const paths = plan.files.length ? plan.files.map(f => f.path) : plan.project ? [plan.project] : []
    if (!paths.length) return plan
    const next = await api.takeOpenRequest(registeredRoots(), paths)
    return { ...next, failed: [...plan.failed, ...next.failed] }
  }

  // Handle queued open requests one at a time. While a dialog is up they stay
  // queued in Rust and are picked up once it closes.
  const pumpOpenRequests = async () => {
    if (openBusyRef.current) { pumpAgainRef.current = true; return }
    if (blocked()) return
    openBusyRef.current = true
    try {
      while (!blocked()) {
        // A plan is only good for the project it was made in: keep that with it.
        let next = heldOpenPlanRef.current
          ?? { root: rootPathRef.current, plan: await api.takeOpenRequest(registeredRoots()) }
        heldOpenPlanRef.current = null
        if (!next.plan) break
        // A switch may be under way, or start while the plan is being remade.
        for (;;) {
          await switchDoneRef.current
          const root = rootPathRef.current
          if (next.root === root) break
          next = { root, plan: await replan(next.plan) }
        }
        // Another dialog opened while we were waiting: keep the plan for later.
        if (blocked()) { heldOpenPlanRef.current = next; break }
        const { plan } = next
        if (needsConfirm(plan, tabsRef.current)) guard(anyTab, () => applyOpenPlan(plan))
        else await applyOpenPlan(plan)
      }
    } catch (e) { console.error('Open request failed:', e) }
    finally {
      openBusyRef.current = false
      if (pumpAgainRef.current) { pumpAgainRef.current = false; pumpOpenRequestsRef.current() }
    }
  }
  const pumpOpenRequestsRef = useRef(pumpOpenRequests)
  pumpOpenRequestsRef.current = pumpOpenRequests

  const changeFile = (action) => {
    const id = activeIdRef.current
    guard(isTab(id), () => {
      // Replaces that tab's file in place (used by internal links + back/forward)
      replaceTabFile(id, action.file, action.fromHistory ? { type: 'history', newIndex: action.newIndex } : { type: 'append', scroll: action.scroll })
      setChangedFiles(prev => { if (!prev.has(action.file.path)) return prev; const n = new Set(prev); n.delete(action.file.path); return n })
      handleFocusChange('viewer')
    })
  }

  const handleFileSelect       = useCallback((file) => openOrSwitchToFile(file), [openOrSwitchToFile])
  const handleScrollChange     = useCallback((data) => {
    const id = activeIdRef.current
    if (!id) return
    const idx = navRef.current.index
    if (idx < 0) return
    const arr = getNavScrolls(id)
    arr[idx] = data
  }, [getNavScrolls])
  const handleCloseTab         = (id) => {
    const t = findTab(id)
    if (!t) return
    if (isTabDirty(t)) activate(id)
    guard(isTab(id), () => closeTab(id))
  }
  const goBack                 = () => {
    if (!selectedFileRef.current) return
    const { stack, index } = navRef.current
    if (index <= 0) return
    changeFile({ file: stack[index - 1], fromHistory: true, newIndex: index - 1 })
  }
  const goForward              = () => {
    if (!selectedFileRef.current) return
    const { stack, index } = navRef.current
    if (index >= stack.length - 1) return
    changeFile({ file: stack[index + 1], fromHistory: true, newIndex: index + 1 })
  }
  const switchToTab            = useCallback((id) => {
    if (id === activeIdRef.current) return
    activate(id)
    handleFocusChange('viewer')
  }, [activate, handleFocusChange])
  const handleLinkOpen         = (file, hash = '') => {
    if (hash.length < 2 || file.name.split('.').pop() !== 'md') { changeFile({ file }); return }
    const scroll = { type: 'anchor', hash }
    const from = findTab(activeIdRef.current)
    const to = from.file.path === file.path ? from : tabsRef.current.find(t => t.file.path === file.path)
    // An open editor stays as it is.
    if (to?.isEditing) { switchToTab(to.id); return }
    if (!to || to === from) { changeFile({ file, scroll }); return }
    // Open in another tab: go there, with this document one step back in that tab's history.
    const { edit: _edit, ...left } = getNavScrolls(from.id)[from.nav.index] ?? {}
    const at = to.nav.index
    const scrolls = getNavScrolls(to.id).slice(0, at + 1)
    scrolls[at + 1] = left
    scrolls[at + 2] = scroll
    navScrollsByTabRef.current.set(to.id, scrolls)
    updateTabById(to.id, t => ({ ...t, diffMode: false, nav: { stack: [...t.nav.stack.slice(0, at + 1), from.file, t.file], index: at + 2 } }))
    switchToTab(to.id)
  }
  const switchTabRelative      = (delta) => {
    const ts = tabsRef.current
    if (ts.length < 2) return
    const idx = ts.findIndex(t => t.id === activeIdRef.current)
    if (idx < 0) return
    activate(ts[(idx + delta + ts.length) % ts.length].id)
  }
  const toggleSidebar = () => {
    if (sidebarVisible && explorerRef.current?.contains(document.activeElement)) handleFocusChange('viewer')
    setSidebarVisible(p => !p)
  }
  const enterEditMode          = () => updateTabById(activeIdRef.current, startEdit)
  const enterDiffMode          = useCallback(() => setDiffMode(true), [setDiffMode])
  const exitDiffMode           = useCallback(() => setDiffMode(false), [setDiffMode])
  const exitEditMode           = () => {
    const id = activeIdRef.current
    guard(isTab(id), () => {
      const tab = findTab(id)
      if (!tab) return
      updateTabById(id, endEdit)
      if (tab.externallyChanged) syncTab(id, tab.file.path, reloaded)
    })
  }
  const closeViewer            = () => handleCloseTab(activeIdRef.current)
  const focusExplorer          = useCallback(() => { setActiveFocus('explorer'); setExplorerFocused(true) }, [])
  const blurExplorer           = useCallback((e) => {
    if (!e.currentTarget.contains(e.relatedTarget)) setExplorerFocused(false)
  }, [])
  const focusViewer            = useCallback(() => { setActiveFocus('viewer'); setExplorerFocused(false) }, [])

  const handleEscapeKey = () => {
    if (helpOpen) { setHelpOpen(false); return }
    if (switcherOpen) { setSwitcherOpen(false); return }
    if (quickOpen) { setQuickOpen(false); return }
    if (closeSearchRef.current?.()) return
    const tab = findTab(activeIdRef.current)
    if (tab?.isEditing) { exitEditMode(); return }
    if (tab?.diffMode) { exitDiffMode(); return }
    if (sidebarVisible) handleFocusChange('explorer')
  }
  handleEscapeKeyRef.current = handleEscapeKey

  const refreshAll = useCallback(async () => {
    setRefreshKey(k => k + 1)
    setRefreshing(true)
    setJustRefreshed(false)
    const minSpin = new Promise(r => setTimeout(r, 650))
    try { await Promise.all([loadDashboard(), loadGitStatus(rootPathRef.current), loadLinkHealth(), minSpin]) }
    finally { setRefreshing(false); setJustRefreshed(true); setTimeout(() => setJustRefreshed(false), 900) }
  }, [loadDashboard, loadGitStatus, loadLinkHealth])

  const handleViewerKey = (e) => {
    const tab = findTab(activeIdRef.current)
    if (!tab || tab.isEditing || e.metaKey || e.ctrlKey || e.altKey) return false
    const t = e.target
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return false
    const k = resolveKey(e.key)
    if (k === 'e') { e.preventDefault(); enterEditMode(); return true }
    if (k === 'd' && !tab.error && selectedFileRef.current && gitInfo.filesByAbs.has(selectedFileRef.current.path)) { e.preventDefault(); setDiffMode(true); return true }
    if (e.key === ' ') {
      // Space presses a focused control (a button, a link, a checkbox) rather
      // than scrolling the document.
      if (t && t.closest?.('button, a, [role="button"], input')) return false
      e.preventDefault()
      // Find first actually scrollable element inside the viewer
      const findScrollable = (root) => {
        if (!root) return null
        for (const el of root.querySelectorAll('*')) {
          if (el.scrollHeight > el.clientHeight + 1 && getComputedStyle(el).overflowY !== 'hidden') return el
        }
        return root
      }
      const sc = findScrollable(viewerRef.current)
      if (sc) sc.scrollBy({ top: e.shiftKey ? -sc.clientHeight * 0.8 : sc.clientHeight * 0.8, behavior: 'smooth' })
      return true
    }
    return false
  }
  handleViewerKeyRef.current = handleViewerKey

  useEffect(() => {
    let cancelled = false
    const init = async () => {
      try {
        const r = await api.getRoot()
        if (cancelled) return
        if (r) { enterProject(r); return }
      } catch {}
      const last = lastProject()
      if (last && !cancelled) {
        try { await switchProject(last); return } catch {}
      }
      if (!cancelled) { setRootReady(false); setRootPath('') }
    }
    init().finally(() => { if (!cancelled) setRootChecked(true) })
    return () => { cancelled = true }
  }, []) // eslint-disable-line

  // Open requests wait until the initial root is known, so it can't overwrite
  // the project they pick. Listen first, then drain what arrived earlier.
  useEffect(() => {
    if (!rootChecked) return
    let unlisten = null, unmounted = false
    api.onOpenRequested(() => pumpOpenRequestsRef.current()).then(fn => {
      if (unmounted) return fn()
      unlisten = fn
      pumpOpenRequestsRef.current()
    })
    return () => { unmounted = true; unlisten?.() }
  }, [rootChecked])

  // Closing the window (button, Cmd+Q, Cmd+W) waits for unsaved tabs.
  useEffect(() => {
    let unlisten = null, unmounted = false
    getCurrentWindow().onCloseRequested(e => onCloseRequestedRef.current(e)).then(fn => { if (unmounted) fn(); else unlisten = fn })
    return () => { unmounted = true; unlisten?.() }
  }, [])

  // While a dialog is up it owns the keyboard.
  const escapeRef = useRef(null)
  escapeRef.current = () => questionsRef.current.length ? answer(false) : cancelDialog()
  const saveDialogRef = useRef(null)
  saveDialogRef.current = () => { if (!questionsRef.current.length) resolveDialog(true) }
  const modal = questions[0] || pendingAction
  useEffect(() => {
    if (!modal) return
    const origin = document.activeElement
    ;(cancelRef.current || saveRef.current)?.focus()
    const onKey = (e) => {
      const key = resolveKey(e.key)
      const box = questionRef.current || dialogRef.current
      if (e.key === 'Tab') { e.preventDefault(); if (box) cycleFocus(box, e.shiftKey) }
      // A key still held from before the dialog must not press anything.
      else if (e.repeat) e.preventDefault()
      else if (e.key === 'Escape') { e.preventDefault(); escapeRef.current() }
      else if ((e.metaKey || e.ctrlKey) && key === 's') { e.preventDefault(); saveDialogRef.current() }
      // Keep the app's shortcuts from the native menu too; Cmd+Q still quits.
      else if ((e.metaKey || e.ctrlKey) && key !== 'q' && key !== 'h' && key !== 'm') e.preventDefault()
      e.stopPropagation()
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      // What had the focus may be gone, as the project search is after a pick.
      const back = origin?.isConnected && origin !== document.body ? origin
        : activeFocusRef.current === 'explorer' ? explorerRef.current
          : viewerRef.current?.querySelector('textarea') || viewerRef.current
      back?.focus()
    }
  }, [modal])

  // Dock quit, logout and restart don't ask the window; Rust holds them while
  // there is something to lose.
  const unsaved = tabs.some(isTabDirty)
  useEffect(() => { api.setUnsaved(unsaved)?.catch(e => console.error('set_unsaved failed:', e)) }, [unsaved])

  // Reloading the webview would drop every editor. Its keys never get there,
  // even while a dialog or menu owns the keyboard, and any other way of
  // reloading is questioned while something is unsaved. Closing the window and
  // quitting destroy it without this event, so they ask only once.
  useEffect(() => {
    const onKey = (e) => { if (isReloadKey(e)) e.preventDefault() }
    const onUnload = (e) => {
      if (!tabsRef.current.some(isTabDirty)) return
      e.preventDefault()
      e.returnValue = ''
    }
    // WebKit does not ask on beforeunload, and its own right-click menu has
    // Reload and Open Link. Keep that menu for text fields and for selected
    // text under the pointer. WebKit selects a link before this event.
    const onMenu = (e) => {
      const el = e.target.closest?.('textarea, input:not([type="checkbox"]), a')
      if (el ? el.tagName !== 'A' : isOverSelection(e.clientX, e.clientY)) return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('beforeunload', onUnload)
    window.addEventListener('contextmenu', onMenu)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('beforeunload', onUnload)
      window.removeEventListener('contextmenu', onMenu)
    }
  }, [])

  // Say so once when an edited file disappears.
  useEffect(() => {
    const told = new Set()
    for (const t of tabs) {
      if (!t.isEditing || !t.missing) continue
      const key = `${t.missing}:${t.file.path}`
      told.add(key)
      if (!missingToldRef.current.has(key)) notify(missingText(t.file.path, t.missing))
    }
    missingToldRef.current = told
  }, [tabs, notify])

  // Looking at a file clears its change marker.
  useEffect(() => {
    const path = selectedFile?.path
    if (path) setChangedFiles(prev => { if (!prev.has(path)) return prev; const n = new Set(prev); n.delete(path); return n })
  }, [activeId, selectedFile?.path])
  useEffect(() => { if (rootReady) { loadDashboard(); loadGitStatus(rootPath); loadLinkHealth() } }, [rootReady, loadDashboard, loadGitStatus, loadLinkHealth, rootPath])

  useEffect(() => {
    const ref = { current: null }; let unmounted = false
    api.onLinkIndexReady(() => { loadLinkHealth() }).then(fn => { if (unmounted) fn(); else ref.current = fn })
    return () => { unmounted = true; ref.current?.() }
  }, [loadLinkHealth])

  // Badge a file as changed by someone else.
  const markChanged = (path) => {
    setChangedFiles(prev => new Set(prev).add(path))
    if (isHiddenFile({ name: basenameOf(path) })) return
    setRecentChanges(prev => [makeRecentEntry(path, Date.now()), ...prev.filter(e => e.path !== path)].slice(0, RECENT_CHANGES_LIMIT))
  }

  // Read a file again and bring its tabs up to date. For files we have read or
  // saved, it is someone else's change only if the disk holds something different.
  const compareWithDisk = (path) => {
    const project = projectRef.current
    return diskRef.current.run(path, async () => {
      const disk = await readDisk(path)
      if (project !== projectRef.current) return
      const open = tabsRef.current.filter(t => t.file.path === path)
      const known = disk.error == null
        ? seenRef.current.get(path) === disk.raw
        : open.length > 0 && open.every(t => t.error === disk.error || (disk.missing && t.missing === disk.missing))
      if (!known && !isOwnChange(path, disk)) {
        if (disk.error == null) seenRef.current.set(path, disk.raw)
        savedPathsRef.current.delete(path)
        markChanged(path)
      }
      open.forEach(t => patchTab(t.id, path, tab => fromDisk(tab, disk)))
    })
  }

  // A notification only says "look again". A folder's also covers what is open in it.
  const checkChangedPath = (path) => {
    const open = new Set(tabsRef.current.map(t => t.file.path).filter(p => isUnder(p, path)))
    open.forEach(p => { if (p !== path) compareWithDisk(p) })
    if (open.has(path) || seenRef.current.has(path) || isOwnChange(path)) compareWithDisk(path)
    else markChanged(path)
  }

  // Not every change is reported (a huge folder is only watched at its top), so
  // coming back to the window compares the open tabs with the disk.
  const recheckRef = useRef(null)
  recheckRef.current = () => new Set(tabsRef.current.map(t => t.file.path)).forEach(compareWithDisk)
  useEffect(() => {
    let unlisten = null, unmounted = false
    getCurrentWindow().onFocusChanged(({ payload }) => { if (payload) recheckRef.current() })
      .then(fn => { if (unmounted) fn(); else unlisten = fn })
    return () => { unmounted = true; unlisten?.() }
  }, [])

  useEffect(() => {
    const ref = { current: null }; let unmounted = false
    api.onFileChanged((payload) => {
      const allPaths = payload.paths || []
      const gitEvent = allPaths.some(p => p.includes('/.git/'))
      const paths = allPaths.filter(p => !p.includes('/.git/'))
      if (gitEvent) scheduleGitRefetch(rootPathRef.current)
      if (paths.length > 0) {
        setRefreshKey(k => k + 1)
        // Debounced dashboard refresh on file changes
        if (dashboardRefetchTimerRef.current) clearTimeout(dashboardRefetchTimerRef.current)
        dashboardRefetchTimerRef.current = setTimeout(() => { loadDashboard(); loadLinkHealth() }, 2000)
        paths.forEach(checkChangedPath)
      }
    }).then(fn => { if (unmounted) fn(); else ref.current = fn })
    return () => { unmounted = true; ref.current?.() }
  }, [])

  const handleKey = (e) => {
    const key = resolveKey(e.key)
    const mod = e.metaKey || e.ctrlKey
    const panelOpen = switcherOpen || quickOpen || helpOpen || blocked()
    if (panelOpen && (matchShortcut(e, 'closeTab') || matchShortcut(e, 'reopenTab') || matchShortcut(e, 'nextTab') || matchShortcut(e, 'prevTab'))) { e.preventDefault(); return }
    if (matchShortcut(e, 'quickOpen') && rootReady && !blocked()) {
      e.preventDefault(); setSwitcherOpen(false); setHelpOpen(false); setQuickOpen(o => !o)
    }
    else if (matchShortcut(e, 'changes') && !panelOpen) { e.preventDefault(); showChanged() }
    else if ((matchShortcut(e, 'nextChange') || matchShortcut(e, 'prevChange')) && !panelOpen) {
      e.preventDefault()
      const ordered = buildChangedList(gitInfo, recentChanges, dashboardData?.fileTimes).filter(f => f.state !== 'deleted')
      if (ordered.length) {
        const index = ordered.findIndex(f => f.path === selectedFileRef.current?.path)
        const delta = matchShortcut(e, 'nextChange') ? 1 : -1
        const item = ordered[index < 0 ? (delta > 0 ? 0 : ordered.length - 1) : (index + delta + ordered.length) % ordered.length]
        const wasDiff = findTab(activeIdRef.current)?.diffMode
        handleFileSelect({ path: item.path, name: item.name, isDirectory: false })
        if (wasDiff) updateTabById(activeIdRef.current, t => t.isEditing ? t : { ...t, diffMode: true })
      }
    }
    else if (matchShortcut(e, 'focusTree') && !panelOpen) { e.preventDefault(); setSidebarVisible(true); handleFocusChange('explorer') }
    else if ((matchShortcut(e, 'nextTab') || matchShortcut(e, 'prevTab')) && !panelOpen) { e.preventDefault(); switchTabRelative(matchShortcut(e, 'nextTab') ? 1 : -1) }
    else if (matchShortcut(e, 'reopenTab') && !panelOpen) {
      e.preventDefault()
      const project = projectRef.current
      const history = closedTabsRef.current.get(rootPathRef.current) || []
      ;(async () => {
        while (history.length && project === projectRef.current) {
          const file = history.pop()
          if (tabsRef.current.some(t => t.file.path === file.path)) continue
          const disk = await readDisk(file.path)
          if (project !== projectRef.current) return
          if (disk.error != null) continue
          handleFileSelect(file); return
        }
      })()
    }
    else if (matchShortcut(e, 'addFolder')) {
      e.preventDefault()
      setSwitcherOpen(false)
      handlePickFolder()
    }
    else if (matchShortcut(e, 'projects')) {
      if (!rootReady) return
      e.preventDefault()
      setHelpOpen(false); setQuickOpen(false)
      setSwitcherOpen(o => !o)
    }
    else if (matchShortcut(e, 'sidebar')) { e.preventDefault(); toggleSidebar() }
    else if (matchShortcut(e, 'theme')) { e.preventDefault(); setTheme(t => t === 'dark' ? 'light' : 'dark') }
    else if (matchShortcut(e, 'projectN')) {
      const idx = parseInt(key, 10) - 1
      if (idx < projects.length) {
        if (switcherOpen) { e.preventDefault(); setSwitcherOpen(false) }
        if (projects[idx].path !== rootPath) { e.preventDefault(); requestSwitchHandled(projects[idx].path) }
      }
    }
    else if (mod && key === 's') {
      // The editor's text area saves by itself; this covers preview and the rest.
      if (!e.defaultPrevented) { e.preventDefault(); saveFile() }
    }
    else if (matchShortcut(e, 'help') && rootReady && !e.target?.matches?.('input,textarea,[contenteditable]')) {
      e.preventDefault()
      setSwitcherOpen(false)
      setHelpOpen(h => !h)
    }
    else if (e.key === 'Escape') { e.preventDefault(); handleEscapeKeyRef.current() }
    else if (isReloadKey(e)) { e.preventDefault(); refreshAll() }
    else if (matchShortcut(e, 'find') && !panelOpen && selectedFileRef.current && !findTab(activeIdRef.current)?.error && !findTab(activeIdRef.current)?.isEditing && !findTab(activeIdRef.current)?.diffMode) { e.preventDefault(); openSearchRef.current?.() }
    else if (mod && key === 'w') {
      // Tab-aware close: shut the active tab if one is open, otherwise quit the app.
      e.preventDefault()
      if (activeIdRef.current) handleCloseTab(activeIdRef.current)
      else if (tabsRef.current.length) {
        // The dashboard is showing over open tabs (⌘⇧D): go back to the tab we
        // came from, or the last one, instead of quitting.
        const back = findTab(dashboardReturnRef.current) ?? tabsRef.current[tabsRef.current.length - 1]
        activate(back.id)
        handleFocusChange('viewer')
      }
      else getCurrentWindow().close()
    }
    else if (mod && e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      const t = e.target
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
      e.preventDefault()
      switchTabRelative(e.key === 'ArrowLeft' ? -1 : 1)
    }
    else if (mod && (e.key === '[' || e.key === ']' || e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      const t = e.target
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
      e.preventDefault()
      if (e.key === '[' || e.key === 'ArrowLeft') goBack(); else goForward()
    }
    else if (activeFocusRef.current === 'viewer' && handleViewerKeyRef.current?.(e)) { /* handled */ }
  }
  handleKeyRef.current = handleKey
  useEffect(() => {
    if (!(switcherOpen || quickOpen || helpOpen || pendingAction || questions.length)) return
    const hold = (e) => {
      if (matchShortcut(e, 'closeTab') || matchShortcut(e, 'reopenTab') || matchShortcut(e, 'nextTab') || matchShortcut(e, 'prevTab')) {
        e.preventDefault(); e.stopPropagation()
      }
    }
    window.addEventListener('keydown', hold, true)
    return () => window.removeEventListener('keydown', hold, true)
  }, [switcherOpen, quickOpen, helpOpen, pendingAction, questions])
  useEffect(() => {
    const handle = (e) => handleKeyRef.current(e)
    // These keys also mean something inside an editor — the markdown outliner
    // moves a line on ⌘↑/⌘↓, and ⌥⌘↓ is one of its combos. The app's meaning
    // (switch tab, walk changed files) wins, and the editor never sees the key.
    const ownedCapture = (e) => {
      if (document.querySelector('[role="menu"][data-explorer-menu]')) return
      if (matchShortcut(e, 'nextTab') || matchShortcut(e, 'prevTab')
        || matchShortcut(e, 'nextChange') || matchShortcut(e, 'prevChange')) {
        handleKeyRef.current(e); e.stopPropagation()
      }
    }
    window.addEventListener('keydown', ownedCapture, true)
    window.addEventListener('keydown', handle)
    return () => { window.removeEventListener('keydown', ownedCapture, true); window.removeEventListener('keydown', handle) }
  }, [])

  const isMd = selectedFile?.name.split('.').pop() === 'md'
  const gitDirty = !!(selectedFile && gitInfo.filesByAbs.has(selectedFile.path))

  const handlePickFolder = async () => {
    const path = await api.pickFolder()
    if (path) await requestSwitchHandled(path)
  }

  const projectName = projects.find(p => p.path === rootPath)?.name || basenameOf(rootPath) || 'project'
  const switcherPrevPath = useMemo(() => switcherOpen ? previousProject() : null, [switcherOpen])
  const initialExpanded = useMemo(() => rootPath ? loadProjectState(rootPath).expanded : [], [rootPath])
  const handleExpandedChange = useCallback((expanded) => {
    if (rootPath) saveProjectState(rootPath, { expanded })
  }, [rootPath])
  const showChanged = useCallback(() => {
    if (activeIdRef.current) { dashboardReturnRef.current = activeIdRef.current; activate(null) }
    else if (dashboardReturnRef.current && findTab(dashboardReturnRef.current)) { activate(dashboardReturnRef.current); handleFocusChange('viewer'); return }
    setTimeout(() => dashboardFocusRef.current?.querySelector('[data-row]')?.focus(), 0)
    setExplorerFocused(false)
    if (document.activeElement instanceof HTMLElement && explorerRef.current?.contains(document.activeElement)) {
      document.activeElement.blur()
    }
  }, [activate, handleFocusChange])
  const toggleSwitcher = useCallback(() => {
    setHelpOpen(false); setQuickOpen(false)
    setSwitcherOpen(o => !o)
  }, [])
  const openHelp = useCallback(() => {
    setSwitcherOpen(false)
    setHelpOpen(true)
  }, [])
  const explorerHeader = useMemo(() => ({
    name: projectName,
    open: switcherOpen,
    onToggle: toggleSwitcher,
    onShowChanged: showChanged,
    onHelp: openHelp,
  }), [projectName, switcherOpen, toggleSwitcher, showChanged, openHelp])

  const statusContext = !selectedFile
    ? (explorerFocused ? 'explorer' : 'dashboard')
    : isEditing ? (isMd ? 'editMd' : 'edit')
    : active.error != null ? (explorerFocused ? 'explorer' : 'unreadable')
    : diffMode ? 'diff'
    : explorerFocused ? 'explorer'
    : gitDirty ? 'viewDirty' : 'view'
  const relativePath = selectedFile?.path
    ? (rootPath && selectedFile.path.startsWith(rootPath + '/') ? selectedFile.path.slice(rootPath.length + 1) : selectedFile.path)
    : null
  const shownText = !active || active.error != null || (active.loading && !isEditing)
    ? null
    : (isEditing ? editContent : fileContent)
  const lineCount = useMemo(() => {
    if (shownText == null) return null
    let n = 1
    for (let i = 0; i < shownText.length; i++) if (shownText[i] === '\n') n++
    return n
  }, [shownText])
  const statusBranch = !sidebarVisible && gitInfo.isRepo ? (gitInfo.branch || '(detached)') : null
  // Only the tab paths matter to QuickOpen; keep the set while tabs stay put.
  const openPaths = useMemo(() => new Set(tabs.map(t => t.file.path)), [tabs])

  const noticeHasError = notices.some(n => n.kind === 'error')
  const noticeBox = notices.length > 0 && (
    <div role={noticeHasError ? 'alert' : 'status'} style={{ position:'fixed', right:'16px', bottom:'34px', maxWidth:'70%', background:'var(--surface)', border:`1px solid ${noticeHasError ? 'var(--error)' : 'var(--border)'}`, borderRadius:'8px', padding:'10px 14px', display:'flex', gap:'12px', alignItems:'flex-start', zIndex:900, boxShadow:'0 8px 32px var(--shadow)' }}>
      <div style={{ fontSize:'12px', color:'var(--text)', lineHeight:1.6, wordBreak:'break-all' }}>
        {notices.map(n => <div key={n.text}>{n.text}</div>)}
      </div>
      <button onClick={() => setNotices([])} style={{ background:'transparent', border:'1px solid var(--border)', color:'var(--muted)', cursor:'pointer', padding:'2px 8px', borderRadius:'4px', fontSize:'11px', fontFamily:FONT_UI, flexShrink:0 }}>Close</button>
    </div>
  )

  if (!rootReady) {
    return (<>
      {noticeBox}
      <NoRootScreen projects={projects} onOpen={requestSwitch} onPick={handlePickFolder} onProjectsChange={setProjects} />
    </>)
  }

  return (
    <div style={{ display:'flex', flexDirection:'column', width:'100%', height:'100vh', background:'var(--bg)', overflow:'hidden' }}>

      {quickOpen && <QuickOpen files={fileIndex?.files || []} loading={!fileIndex} partial={fileIndex?.partial} rootPath={rootPath} gitFiles={gitInfo.filesByAbs} openPaths={openPaths} currentPath={selectedFile?.path} onOpen={handleFileSelect} onClose={() => setQuickOpen(false)} />}
      {switcherOpen && (
        <ProjectSwitcher
          projects={projects}
          currentPath={rootPath}
          previousPath={switcherPrevPath}
          collapsed={!sidebarVisible}
          onSwitch={requestSwitch}
          onAddFolder={handlePickFolder}
          onRemove={p => { const r = removeProject(p); setProjects(r.projects); return r.removed }}
          onUndo={t => setProjects(restoreProject(t))}
          onClose={() => setSwitcherOpen(false)}
        />
      )}

      {helpOpen && (
        <HelpPanel
          theme={theme}
          palette={palette}
          onTheme={setTheme}
          onPalette={setPalette}
          version={appVersion}
          onClose={() => setHelpOpen(false)}
          onOpenLink={url => api.openExternal(url).catch(e => notify(`Couldn't open ${url} (${e})`))}
        />
      )}
      {noticeBox}

      {pendingAction && (
        <SaveChanges boxRef={dialogRef} saveRef={saveRef} tabs={tabs} files={tabs.filter(t => pendingAction.matches(t) && isTabDirty(t))}
          onSave={() => resolveDialog(true)} onDiscard={() => resolveDialog(false)} onCancel={cancelDialog} />
      )}
      {questions.length > 0 && (
        <Modal role="alertdialog" boxRef={questionRef} message={questions[0].message}>
          <button onClick={() => answer(true)} style={PLAIN_BUTTON}>{questions[0].ok}</button>
          <button ref={cancelRef} onClick={() => answer(false)} style={PRIMARY_BUTTON}>Cancel</button>
        </Modal>
      )}

      <div style={{ display:'flex', flex:1, overflow:'hidden' }}>
        <div style={{ width: sidebarVisible ? `${sidebarWidth}px` : '0px', opacity: sidebarVisible ? 1 : 0, visibility: sidebarVisible ? 'visible' : 'hidden', display:'flex', flexDirection:'column', flexShrink:0, borderRight: sidebarVisible ? '1px solid var(--border)' : 'none', background:'var(--bg)', overflow:'hidden', transition: isResizing ? 'none' : 'width 0.25s ease-in-out, opacity 0.2s ease-in-out', userSelect:'none', WebkitUserSelect:'none' }}>
          <FileExplorer key={rootPath} innerRef={explorerRef} onFocus={focusExplorer} onBlur={blurExplorer} onFileSelect={handleFileSelect} isFocused={sidebarVisible && activeFocus === 'explorer' && !quickOpen && !switcherOpen && !helpOpen} refreshKey={refreshKey} activeFilePath={selectedFile?.path} changedFiles={changedFiles} gitFiles={gitInfo.filesByAbs} gitInfo={gitInfo} header={explorerHeader} initialExpanded={initialExpanded} onExpandedChange={handleExpandedChange} onBeforePathChange={beforePathChange} onPathRemoved={handlePathRemoved} onPathRenamed={handlePathRenamed} onError={notify} onNotice={notifyCopy} onConfirm={ask} />
        </div>

        {sidebarVisible && (
          <div
            onMouseDown={startSidebarResize}
            onDoubleClick={resetSidebarWidth}
            title="Drag to resize · double-click to reset"
            onMouseEnter={e => { if (!isResizing) e.currentTarget.style.background = 'var(--border)' }}
            onMouseLeave={e => { if (!isResizing) e.currentTarget.style.background = 'transparent' }}
            style={{
              position: 'relative',
              width: '8px', marginLeft: '-4px', marginRight: '-4px',
              cursor: 'col-resize', flexShrink: 0, zIndex: 5,
              background: isResizing ? 'var(--accent)' : 'transparent',
              transition: isResizing ? 'none' : 'background 150ms',
            }}
          />
        )}

        <div style={{ display:'flex', flexDirection:'column', flex:1, overflow:'hidden', background:'var(--surface)' }}>
          <TabBar
            tabs={tabs}
            activeId={activeId}
            onSelect={switchToTab}
            onClose={handleCloseTab}
            changedPaths={changedFiles}
            leading={!sidebarVisible ? (
              <CollapsedLead
                name={projectName}
                open={switcherOpen}
                onToggle={toggleSwitcher}
                onExpand={() => setSidebarVisible(true)}
              />
            ) : null}
          />
          {selectedFile ? (
            <div style={{ flex:1, minWidth:'40%', overflow:'hidden' }}>
              <FileViewer key={activeId} innerRef={viewerRef} onFocus={focusViewer} onClose={closeViewer} onEnterEdit={enterEditMode} onExitEdit={exitEditMode} onSave={saveFile} onViewTaskToggle={saveContent} onEditContentChange={setEditContent} selectedFile={selectedFile} content={active.error ?? fileContent} readError={active.error} readOnly={!!(active.error || active.loading)} isEditing={isEditing} editContent={editContent} isDirty={isDirty} isMd={isMd} isDark={isDark} isFocused={activeFocus === 'viewer'} gitDirty={gitDirty} diffMode={diffMode} onEnterDiff={enterDiffMode} onExitDiff={exitDiffMode} externallyChanged={externallyChanged} missing={active.missing} onReload={reloadCurrentFile} openSearchRef={openSearchRef} closeSearchRef={closeSearchRef} rootPath={rootPath} onLinkOpen={handleLinkOpen} onBack={goBack} onForward={goForward} canBack={nav.index > 0} canForward={nav.index >= 0 && nav.index < nav.stack.length - 1} initialScroll={getNavScrolls(activeId)[nav.index]} onScrollChange={handleScrollChange} loading={fileLoading} />
            </div>
          ) : (
            <div ref={dashboardFocusRef} style={{ flex:1, display:'flex', flexDirection:'column', overflow:'hidden' }}>
              <ProjectDashboard data={dashboardData} recentChanges={recentChanges} brokenLinks={brokenLinks} orphanDocs={orphanDocs} graphData={graphData} onFileOpen={handleFileSelect} onRefresh={refreshAll} refreshing={refreshing} justRefreshed={justRefreshed} gitInfo={gitInfo} />
            </div>
          )}
        </div>
      </div>

      <StatusBar
        context={statusContext}
        path={relativePath}
        lineCount={lineCount}
        state={active && isTabDirty(active) ? 'Unsaved' : null}
        branch={statusBranch}
      />
    </div>
  )
}

export default App
