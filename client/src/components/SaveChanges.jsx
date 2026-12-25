import Modal, { PRIMARY_BUTTON, PLAIN_BUTTON } from './Modal'
import { folderHints } from '../folderHints'
import { nfc } from '../search'

// Asks about unsaved text, naming the files. `tabs` are all the open ones, so a
// name shared with any of them shows its folder, as in the tab bar.
export default function SaveChanges({ boxRef, saveRef, files, tabs, onSave, onDiscard, onCancel }) {
  const hints = folderHints(tabs)
  const named = (t) => (
    <>
      {nfc(t.file.name)}
      {hints.has(t.id) && <span style={{ color:'var(--muted)', fontSize:'11px', marginLeft:'6px' }}>{hints.get(t.id)}</span>}
    </>
  )
  const list = { margin:'0 0 20px', fontSize:'13px', color:'var(--text)', wordBreak:'break-word' }
  return (
    <Modal role="dialog" boxRef={boxRef}
      message={files.length > 1 ? `Save changes to ${files.length} files?` : `Save changes to ${files[0] ? nfc(files[0].file.name) : 'this file'}?`}
      detail={files.length > 1
        ? <ul style={{ ...list, padding:0, listStyle:'none', maxHeight:'40vh', overflowY:'auto' }}>{files.map(t => <li key={t.id}>{named(t)}</li>)}</ul>
        : <div style={{ ...list, color:'var(--muted)', fontSize:'11px' }}>{files[0] && hints.get(files[0].id)}</div>}>
      <button ref={saveRef} onClick={onSave} style={PRIMARY_BUTTON}>Save</button>
      <button onClick={onDiscard} style={PLAIN_BUTTON}>Discard</button>
      <button onClick={onCancel} style={PLAIN_BUTTON}>Cancel</button>
    </Modal>
  )
}
