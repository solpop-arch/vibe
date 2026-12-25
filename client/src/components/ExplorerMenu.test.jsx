// @vitest-environment jsdom
import { it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import ExplorerMenu from './ExplorerMenu'

it('runs the selected menu action with the keyboard', () => {
  const first = vi.fn()
  const second = vi.fn()
  const close = vi.fn()
  render(<ExplorerMenu x={0} y={0} onClose={close} items={[{ label:'New file', action:first }, { label:'New folder', action:second }]} />)
  expect(screen.getByRole('menu')).toBeTruthy()
  fireEvent.keyDown(window, { key:'ArrowDown' })
  fireEvent.keyDown(window, { key:'Enter' })
  expect(second).toHaveBeenCalledOnce()
  expect(first).not.toHaveBeenCalled()
  expect(close).toHaveBeenCalledOnce()
})
