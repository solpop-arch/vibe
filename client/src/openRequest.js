// Frontend half of "open this file": the decisions that don't need the screen.
// The plan itself (which project, which files) comes from Rust.

import { isTabDirty } from './tabState'

// Only a project switch drops tabs, so only that needs a confirmation.
export const needsConfirm = (plan, tabs) => !!plan.project && tabs.some(isTabDirty)

// Append tabs for files not open yet; the last requested file becomes active.
export function addFileTabs(tabs, files, makeTab) {
  const next = [...tabs]
  const added = []
  let activeId = null
  for (const file of files) {
    let tab = next.find(t => t.file?.path === file.path)
    if (!tab) {
      tab = makeTab(file)
      next.push(tab)
      added.push(tab)
    }
    activeId = tab.id
  }
  return { tabs: next, added, activeId }
}

const REASONS = {
  notFound: 'File not found:',
  unreadable: "Can't read:",
  unsupported: "Can't open this kind of item:",
  otherFolder: 'Not opened, it is in another folder:',
}
export const failureText = ({ path, reason }) => `${REASONS[reason] || reason} ${path}`
