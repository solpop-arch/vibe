import { useState } from 'react'
import { PLAIN_BUTTON, PRIMARY_BUTTON } from './Modal'
import { FONT_UI } from '../constants'
import { nfc } from '../search'

// In place of the text of a file that can't be read.
export default function ReadError({ file, reason, onRetry }) {
  const [copied, setCopied] = useState(false)
  const copyPath = () => {
    navigator.clipboard.writeText(file.path).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    })
  }
  return (
    <div style={{ flex:1, display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center', gap:'12px', padding:'24px', textAlign:'center', fontFamily:FONT_UI }}>
      <div style={{ fontSize:'15px', fontWeight:500, color:'var(--text)', wordBreak:'break-word' }}>{nfc(file.name)}</div>
      <div style={{ fontSize:'13px', color:'var(--muted)', maxWidth:'520px', wordBreak:'break-word' }}>{reason.replace('⚠', '').replace(/\s+/g, ' ').trim()}</div>
      <div style={{ display:'flex', gap:'8px' }}>
        <button onClick={onRetry} style={PRIMARY_BUTTON}>Try again</button>
        <button onClick={copyPath} style={PLAIN_BUTTON}>{copied ? 'Copied' : 'Copy path'}</button>
      </div>
    </div>
  )
}
