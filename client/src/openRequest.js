// Frontend half of "open this file": the decisions that don't need the screen.
// The plan itself (which project, which files) comes from Rust.

export const isTabDirty = (t) => !!t.isEditing && t.editContent !== t.content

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
  notFound: '파일을 찾을 수 없습니다.',
  unreadable: '읽을 수 없습니다.',
  unsupported: '열 수 없는 종류입니다.',
  otherFolder: '다른 폴더에 있어 함께 열지 않았습니다.',
}
export const failureText = ({ path, reason }) => `${REASONS[reason] || reason} ${path}`
