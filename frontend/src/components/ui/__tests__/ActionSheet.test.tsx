import {describe, it, expect, vi} from 'vitest'
import {render, screen, fireEvent} from '@testing-library/react'
import React from 'react'
import {ActionItem, MoreButton, CardActionMenu} from '../ActionSheet'
import {useAppStore} from '@/store/app'

describe('ActionItem', () => {
    it('renders the icon and label and fires onClick', () => {
        useAppStore.setState({user: {id: 1, ui_design: 'classic'} as never})
        const onClick = vi.fn()
        const {unmount} = render(<ActionItem icon="🗑️" label="Löschen" onClick={onClick} danger/>)
        try {
            const btn = screen.getByRole('button', {name: /Löschen/})
            expect(btn).toHaveTextContent('🗑️')
            expect(btn.className).toContain('text-danger-fg') // danger styling
            fireEvent.click(btn)
            expect(onClick).toHaveBeenCalledTimes(1)
        } finally {
            unmount()
            useAppStore.setState({user: null})
        }
    })

    it('renders Lucide icon and flat hairline row in the new design', () => {
        useAppStore.setState({user: {id: 1, ui_design: 'new'} as never})
        const {unmount} = render(<ActionItem icon="📌" label="Anpinnen" onClick={vi.fn()}/>)
        try {
            const btn = screen.getByRole('button', {name: /Anpinnen/})
            expect(btn.className).not.toContain('kce-card')
            expect(btn.className).toContain('border-b')
            expect(btn).not.toHaveTextContent('📌')
            expect(btn.querySelector('svg')).not.toBeNull()
            expect(btn.querySelector('span')?.className).toContain('text-muted')
        } finally {
            unmount()
            useAppStore.setState({user: null})
        }
    })

    it('supports custom ReactNode icons with danger colour in new design', () => {
        useAppStore.setState({user: {id: 1, ui_design: 'new'} as never})
        const {unmount} = render(<ActionItem icon={<span data-testid="custom-icon"/>} label="Entfernen" onClick={vi.fn()} danger/>)
        try {
            const btn = screen.getByRole('button', {name: /Entfernen/})
            expect(screen.getByTestId('custom-icon')).toBeInTheDocument()
            expect(btn.querySelector('span')?.className).toContain('text-danger-fg')
        } finally {
            unmount()
            useAppStore.setState({user: null})
        }
    })

    it('does not fire onClick when disabled', () => {
        const onClick = vi.fn()
        render(<ActionItem icon="✏️" label="Bearbeiten" onClick={onClick} disabled/>)
        fireEvent.click(screen.getByRole('button', {name: /Bearbeiten/}))
        expect(onClick).not.toHaveBeenCalled()
    })
})

describe('MoreButton', () => {
    it('renders a labelled trigger and fires onClick', () => {
        const onClick = vi.fn()
        render(<MoreButton onClick={onClick} label="Aktionen"/>)
        const btn = screen.getByRole('button', {name: 'Aktionen'})
        fireEvent.click(btn)
        expect(onClick).toHaveBeenCalledTimes(1)
    })
})

describe('CardActionMenu', () => {
    it('renders nothing when there are no actions', () => {
        const {container} = render(<CardActionMenu title="Card" actions={[]}/>)
        expect(container).toBeEmptyDOMElement()
    })

    it('keeps the actions hidden until the ⋮ trigger is tapped', () => {
        render(<CardActionMenu title="Card" label="Aktionen"
                               actions={[{icon: '🗑️', label: 'Löschen', onClick: vi.fn(), danger: true}]}/>)
        // Menu closed → the action is not yet in the DOM.
        expect(screen.queryByText('Löschen')).not.toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', {name: 'Aktionen'}))
        expect(screen.getByText('Löschen')).toBeInTheDocument()
    })

    it('runs the picked action and closes the menu', () => {
        const onEdit = vi.fn()
        const onDelete = vi.fn()
        render(<CardActionMenu title="Card" label="Aktionen" actions={[
            {icon: '✏️', label: 'Bearbeiten', onClick: onEdit},
            {icon: '🗑️', label: 'Löschen', onClick: onDelete, danger: true},
        ]}/>)
        fireEvent.click(screen.getByRole('button', {name: 'Aktionen'}))
        fireEvent.click(screen.getByText('Löschen'))
        expect(onDelete).toHaveBeenCalledTimes(1)
        expect(onEdit).not.toHaveBeenCalled()
        // Menu closed after picking → the action list is gone.
        expect(screen.queryByText('Bearbeiten')).not.toBeInTheDocument()
    })
})
