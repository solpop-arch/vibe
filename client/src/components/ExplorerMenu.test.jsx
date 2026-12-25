// @vitest-environment jsdom
import { it, expect, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import ExplorerMenu from './ExplorerMenu'

const twoItems = (first, second) => [{ label:'New file', action:first }, { label:'New folder', action:second }]

it('runs the selected menu action with the keyboard', () => {
  const first = vi.fn()
  const second = vi.fn()
  const close = vi.fn()
  render(<ExplorerMenu x={0} y={0} onClose={close} items={twoItems(first, second)} />)
  expect(screen.getByRole('menu')).toBeTruthy()
  fireEvent.keyDown(window, { key:'ArrowDown' })
  fireEvent.keyDown(window, { key:'Enter' })
  expect(second).toHaveBeenCalledOnce()
  expect(first).not.toHaveBeenCalled()
  expect(close).toHaveBeenCalledOnce()
})

it('does not run an action on a key still held down', () => {
  const first = vi.fn()
  const close = vi.fn()
  render(<ExplorerMenu x={0} y={0} onClose={close} items={twoItems(first, vi.fn())} />)
  fireEvent.keyDown(window, { key:'Enter', repeat:true })
  expect(first).not.toHaveBeenCalled()
  expect(close).not.toHaveBeenCalled()
  expect(screen.getByRole('menu')).toBeTruthy()
})

it('closes on Escape and on a press outside', () => {
  const close = vi.fn()
  const first = render(<ExplorerMenu x={0} y={0} onClose={close} items={twoItems(vi.fn(), vi.fn())} />)
  fireEvent.keyDown(window, { key:'Escape' })
  expect(close).toHaveBeenCalledOnce()
  first.unmount()

  const second = render(<ExplorerMenu x={0} y={0} onClose={close} items={twoItems(vi.fn(), vi.fn())} />)
  fireEvent.pointerDown(document.body)
  expect(close).toHaveBeenCalledTimes(2)
  second.unmount()
})

it('takes a shortcut it does not use (⌘W) away from the window and keeps the menu', () => {
  const first = vi.fn()
  const close = vi.fn()
  render(<ExplorerMenu x={0} y={0} onClose={close} items={twoItems(first, vi.fn())} />)
  const event = new KeyboardEvent('keydown', { key:'w', metaKey:true, bubbles:true, cancelable:true })
  fireEvent(window, event)
  expect(event.defaultPrevented).toBe(true)
  expect(first).not.toHaveBeenCalled()
  expect(close).not.toHaveBeenCalled()
  expect(screen.getByRole('menu')).toBeTruthy()
})

it('centers each row and floats on the shared shadow', () => {
  render(<ExplorerMenu x={0} y={0} onClose={() => {}} items={twoItems(vi.fn(), vi.fn())} />)
  expect(screen.getByRole('menu').style.boxShadow).toBe('0 8px 32px var(--shadow)')
  for (const row of screen.getAllByRole('menuitem')) {
    expect(row.style.alignItems).toBe('center')
    expect(row.style.borderRadius).toBe('4px')
    expect(row.style.paddingLeft).toBe('8px')
    expect(row.style.paddingRight).toBe('8px')
  }
})

it('stays inside the window when opened at the bottom-right corner', async () => {
  const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect')
    .mockReturnValue({ width:190, height:200, top:0, left:0, right:190, bottom:200, x:0, y:0, toJSON() {} })
  try {
    render(<ExplorerMenu x={window.innerWidth - 4} y={window.innerHeight - 4} onClose={() => {}} items={twoItems(vi.fn(), vi.fn())} />)
    const menu = screen.getByRole('menu')
    await waitFor(() => {
      expect(menu.style.left).toBe(`${window.innerWidth - 190}px`)
      expect(menu.style.top).toBe(`${window.innerHeight - 200}px`)
    })
  } finally {
    rect.mockRestore()
  }
})

it('keeps other shortcuts from the window, but lets the app quit, hide and minimize', () => {
  render(<ExplorerMenu x={0} y={0} onClose={vi.fn()} items={twoItems(vi.fn(), vi.fn())} />)
  const held = (key) => !fireEvent.keyDown(window, { key, metaKey:true })
  expect(['w', 'p'].map(held)).toEqual([true, true])
  expect(['q', 'h', 'm'].map(held)).toEqual([false, false, false])
})
