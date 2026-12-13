import {afterEach, describe, expect, it} from 'vitest'
import {render, screen} from '@testing-library/react'
import {useAppStore} from '@/store/app.ts'
import {GameRules} from '../GameRules'
import type {GameTemplate} from '@/types.ts'

const TEMPLATE = {id: 4, name: 'Neuner', description: 'Wer keine Neun wirft, zahlt 1 €'} as GameTemplate

describe('GameRules', () => {
    afterEach(() => useAppStore.setState({gameTemplates: []}))

    it("shows the template's description and the game's note", () => {
        useAppStore.setState({gameTemplates: [TEMPLATE]})
        render(<GameRules game={{template_id: 4, note: 'Heute doppelt'}}/>)
        expect(screen.getByText('Wer keine Neun wirft, zahlt 1 €')).toBeInTheDocument()
        expect(screen.getByText('Heute doppelt')).toBeInTheDocument()
    })

    it('renders nothing without a description or note', () => {
        useAppStore.setState({gameTemplates: [{...TEMPLATE, description: '  '}]})
        const {container} = render(<GameRules game={{template_id: 4, note: null}}/>)
        expect(container).toBeEmptyDOMElement()
    })
})
