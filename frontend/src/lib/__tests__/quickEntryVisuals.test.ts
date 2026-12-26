import {describe, expect, it} from 'vitest'
import {penaltyTypeCounts} from '../quickEntryVisuals'
import type {PenaltyLogEntry} from '@/types.ts'

function entry(over: Partial<PenaltyLogEntry>): PenaltyLogEntry {
    return {
        id: 1, player_id: 1, team_id: null, player_name: 'A', penalty_type_name: 'Pudel', icon: '🐩',
        amount: 1, mode: 'count', unit_amount: 0.5, regular_member_id: null, game_id: null,
        client_timestamp: 0, ...over,
    }
}

describe('penaltyTypeCounts', () => {
    it('counts entries per penalty name, using amount for count mode', () => {
        const c = penaltyTypeCounts([
            entry({id: 1}),
            entry({id: 2, amount: 3}),
            entry({id: 3, penalty_type_name: 'Kranz', mode: 'euro', amount: 2.5}),
        ])
        expect(c.get('Pudel')).toBe(4)
        expect(c.get('Kranz')).toBe(1)
    })

    it('ignores absence entries and automatic loser penalties', () => {
        const c = penaltyTypeCounts([
            entry({id: 1, player_id: null}),
            entry({id: 2, game_id: 7}),
        ])
        expect(c.size).toBe(0)
    })
})
