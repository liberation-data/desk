// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { App } from '../../examples/assist/app.js'
import { laidOut } from '../laidOut.js'

/* The assistant fields page, clicked through: what it lists, what it leaves out, and a set and undo from its panel. */

laidOut()
afterEach(cleanup)

describe('the assistant fields page', () => {
  it('lists the drivable fields, never the secrets nor itself, and counts the unlabelled one', () => {
    render(<App />)
    const table = screen.getByRole('grid', { name: 'Fields' })
    const names = within(table).getAllByRole('row').slice(1).map(row => row.querySelector('td')?.textContent)
    expect(names).toEqual(['Ride name', 'Bike', 'Units', 'Effort', 'Tyre pressure', 'Lights fitted', 'Share with club', 'Filter rides'])
    expect(screen.getByText('Left out for having no name: 1')).toBeTruthy()
  })

  it('sets a field from its panel, and undoes it', () => {
    render(<App />)
    const table = screen.getByRole('grid', { name: 'Fields' })
    fireEvent.click(within(table).getByText('Ride name'))
    fireEvent.change(screen.getByLabelText('Value for Ride name'), { target: { value: 'Yarra Boulevard' } })
    fireEvent.click(screen.getByRole('button', { name: 'Set field' }))
    expect((screen.getByLabelText('Ride name') as HTMLInputElement).value).toBe('Yarra Boulevard')
    expect(screen.getByText('Set done.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect((screen.getByLabelText('Ride name') as HTMLInputElement).value).toBe('Dandenongs loop')
  })
})
