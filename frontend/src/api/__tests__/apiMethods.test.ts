/**
 * Tests for the individual api.* method wrappers in client.ts.
 * Each test verifies that the correct HTTP method and URL are used.
 * The global fetch is stubbed so no real requests are made.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { authState } from '../client'

const mockFetch = vi.fn()
vi.stubGlobal('fetch', mockFetch)
vi.stubGlobal('navigator', { onLine: true })

function jsonOk(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
    })
}

function noContent(): Response {
    return new Response(null, { status: 204 })
}

beforeEach(() => {
    mockFetch.mockReset()
    authState.setToken('test-token')
})

// ── Auth ──────────────────────────────────────────────────────────────────────

describe('api.login', () => {
    it('posts to /auth/login with credentials', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ access_token: 'tok', user: {} }))
        const { api } = await import('../client')
        await api.login('a@b.de', 'pw123')
        const [url, opts] = mockFetch.mock.calls[0]
        expect(url).toBe('/api/v1/auth/login')
        expect(opts.method).toBe('POST')
        expect(JSON.parse(opts.body)).toMatchObject({ email: 'a@b.de', password: 'pw123' })
    })
})

describe('api.me', () => {
    it('GETs /auth/me', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ id: 1 }))
        const { api } = await import('../client')
        await api.me()
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/auth/me')
        expect(mockFetch.mock.calls[0][1].method).toBe('GET')
    })
})

describe('api.updateProfile', () => {
    it('PATCHes /auth/profile', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ id: 1 }))
        const { api } = await import('../client')
        await api.updateProfile({ name: 'Hans' })
        const [url, opts] = mockFetch.mock.calls[0]
        expect(url).toBe('/api/v1/auth/profile')
        expect(opts.method).toBe('PATCH')
        expect(JSON.parse(opts.body)).toMatchObject({ name: 'Hans' })
    })
})

describe('api.updateAvatar', () => {
    it('PATCHes /auth/avatar', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ id: 1 }))
        const { api } = await import('../client')
        await api.updateAvatar('data:image/png;base64,abc')
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/auth/avatar')
        expect(mockFetch.mock.calls[0][1].method).toBe('PATCH')
    })
})

describe('api.deleteAccount', () => {
    it('DELETEs /auth/me', async () => {
        mockFetch.mockResolvedValueOnce(noContent())
        const { api } = await import('../client')
        await api.deleteAccount()
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/auth/me')
        expect(mockFetch.mock.calls[0][1].method).toBe('DELETE')
    })
})

describe('api.updateLocale', () => {
    it('PATCHes /auth/locale', async () => {
        mockFetch.mockResolvedValueOnce(noContent())
        const { api } = await import('../client')
        await api.updateLocale('en')
        const [url, opts] = mockFetch.mock.calls[0]
        expect(url).toBe('/api/v1/auth/locale')
        expect(opts.method).toBe('PATCH')
        expect(JSON.parse(opts.body)).toMatchObject({ locale: 'en' })
    })
})

describe('api.createInvite', () => {
    it('POSTs to /auth/invite', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ token: 'inv-tok', expires_at: '', invite_url: '' }))
        const { api } = await import('../client')
        await api.createInvite()
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/auth/invite')
        expect(mockFetch.mock.calls[0][1].method).toBe('POST')
    })
})

describe('api.getInviteInfo', () => {
    it('GETs /auth/invite-info with token', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ valid: true, member_name: null }))
        const { api } = await import('../client')
        await api.getInviteInfo('abc123')
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/auth/invite-info?token=abc123')
    })
})

describe('api.register', () => {
    it('POSTs to /auth/register', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ access_token: 'tok', user: {} }))
        const { api } = await import('../client')
        await api.register('tok', 'pw', 'hans', 'Hans Müller')
        const [url, opts] = mockFetch.mock.calls[0]
        expect(url).toBe('/api/v1/auth/register')
        expect(opts.method).toBe('POST')
    })
})

describe('api.resetPassword', () => {
    it('POSTs to /auth/reset-password', async () => {
        mockFetch.mockResolvedValueOnce(noContent())
        const { api } = await import('../client')
        await api.resetPassword('reset-tok', 'newpass')
        const [url, opts] = mockFetch.mock.calls[0]
        expect(url).toBe('/api/v1/auth/reset-password')
        expect(opts.method).toBe('POST')
        expect(JSON.parse(opts.body)).toMatchObject({ token: 'reset-tok', new_password: 'newpass' })
    })
})

describe('api.requestPasswordReset', () => {
    it('POSTs to /auth/request-password-reset', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ ok: true }))
        const { api } = await import('../client')
        await api.requestPasswordReset('me@example.de')
        const [url, opts] = mockFetch.mock.calls[0]
        expect(url).toBe('/api/v1/auth/request-password-reset')
        expect(opts.method).toBe('POST')
        expect(JSON.parse(opts.body)).toMatchObject({ email: 'me@example.de' })
    })
})

describe('api.createResetToken', () => {
    it('POSTs to /auth/create-reset-token', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ token: 't', reset_url: '' }))
        const { api } = await import('../client')
        await api.createResetToken(42)
        const [url, opts] = mockFetch.mock.calls[0]
        expect(url).toBe('/api/v1/auth/create-reset-token')
        expect(JSON.parse(opts.body)).toMatchObject({ user_id: 42 })
    })
})

// ── Club ──────────────────────────────────────────────────────────────────────

describe('api.getClub', () => {
    it('GETs /club/', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ id: 1, name: 'KC Testclub' }))
        const { api } = await import('../client')
        await api.getClub()
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/')
    })
})

describe('api.deleteClubLogo', () => {
    it('DELETEs /club/logo', async () => {
        mockFetch.mockResolvedValueOnce(noContent())
        const { api } = await import('../client')
        await api.deleteClubLogo()
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/logo')
        expect(mockFetch.mock.calls[0][1].method).toBe('DELETE')
    })
})

describe('api.updateClubSettings', () => {
    it('PATCHes /club/settings', async () => {
        mockFetch.mockResolvedValueOnce(noContent())
        const { api } = await import('../client')
        await api.updateClubSettings({ name: 'New Name' })
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/settings')
        expect(mockFetch.mock.calls[0][1].method).toBe('PATCH')
    })
})

describe('api.getMembers', () => {
    it('GETs /club/members without param by default', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk([]))
        const { api } = await import('../client')
        await api.getMembers()
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/members')
    })

    it('GETs /club/members?include_inactive=true when flag set', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk([]))
        const { api } = await import('../client')
        await api.getMembers(true)
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/members?include_inactive=true')
    })
})

describe('api.updateMemberRole', () => {
    it('PATCHes /club/members/{id}/role', async () => {
        mockFetch.mockResolvedValueOnce(noContent())
        const { api } = await import('../client')
        await api.updateMemberRole(5, 'admin')
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/members/5/role?role=admin')
    })
})

describe('api.deactivateMember', () => {
    it('DELETEs /club/members/{id}', async () => {
        mockFetch.mockResolvedValueOnce(noContent())
        const { api } = await import('../client')
        await api.deactivateMember(7)
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/members/7')
        expect(mockFetch.mock.calls[0][1].method).toBe('DELETE')
    })
})

describe('api.reactivateMember', () => {
    it('PATCHes /club/members/{id}/reactivate', async () => {
        mockFetch.mockResolvedValueOnce(noContent())
        const { api } = await import('../client')
        await api.reactivateMember(7)
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/members/7/reactivate')
    })
})

// ── Regular Members ───────────────────────────────────────────────────────────

describe('api.listRegularMembers', () => {
    it('GETs /club/regular-members', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk([]))
        const { api } = await import('../client')
        await api.listRegularMembers()
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/regular-members')
    })
})

describe('api.createRegularMember', () => {
    it('POSTs to /club/regular-members', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ id: 1, name: 'Franz' }))
        const { api } = await import('../client')
        await api.createRegularMember({ name: 'Franz', nickname: 'Franzl' })
        const [url, opts] = mockFetch.mock.calls[0]
        expect(url).toBe('/api/v1/club/regular-members')
        expect(opts.method).toBe('POST')
    })
})

describe('api.updateRegularMember', () => {
    it('PUTs /club/regular-members/{id}', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ id: 1, name: 'Franz Updated' }))
        const { api } = await import('../client')
        await api.updateRegularMember(1, { name: 'Franz Updated' })
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/regular-members/1')
        expect(mockFetch.mock.calls[0][1].method).toBe('PUT')
    })
})

describe('api.deleteRegularMember', () => {
    it('DELETEs /club/regular-members/{id}', async () => {
        mockFetch.mockResolvedValueOnce(noContent())
        const { api } = await import('../client')
        await api.deleteRegularMember(3)
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/regular-members/3')
        expect(mockFetch.mock.calls[0][1].method).toBe('DELETE')
    })
})

// ── Penalty Types ─────────────────────────────────────────────────────────────

describe('api.listPenaltyTypes', () => {
    it('GETs /club/penalty-types', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk([]))
        const { api } = await import('../client')
        await api.listPenaltyTypes()
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/penalty-types')
    })
})

describe('api.createPenaltyType', () => {
    it('POSTs to /club/penalty-types', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ id: 1 }))
        const { api } = await import('../client')
        await api.createPenaltyType({ icon: '🍺', name: 'Bier', default_amount: 1 })
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/penalty-types')
        expect(mockFetch.mock.calls[0][1].method).toBe('POST')
    })
})

describe('api.deletePenaltyType', () => {
    it('DELETEs /club/penalty-types/{id}', async () => {
        mockFetch.mockResolvedValueOnce(noContent())
        const { api } = await import('../client')
        await api.deletePenaltyType(2)
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/penalty-types/2')
        expect(mockFetch.mock.calls[0][1].method).toBe('DELETE')
    })
})

// ── Evenings ──────────────────────────────────────────────────────────────────

describe('api.listEvenings', () => {
    it('GETs /evening/', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk([]))
        const { api } = await import('../client')
        await api.listEvenings()
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/evening/')
    })
})

describe('api.getEvening', () => {
    it('GETs /evening/{id}', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ id: 10 }))
        const { api } = await import('../client')
        await api.getEvening(10)
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/evening/10')
    })
})

describe('api.updateEvening', () => {
    it('PATCHes /evening/{id}', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ id: 10 }))
        const { api } = await import('../client')
        await api.updateEvening(10, { is_closed: true })
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/evening/10')
        expect(mockFetch.mock.calls[0][1].method).toBe('PATCH')
    })
})

describe('api.deleteEvening', () => {
    it('DELETEs /evening/{id}', async () => {
        mockFetch.mockResolvedValueOnce(noContent())
        const { api } = await import('../client')
        await api.deleteEvening(10)
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/evening/10')
        expect(mockFetch.mock.calls[0][1].method).toBe('DELETE')
    })
})

// ── Players ───────────────────────────────────────────────────────────────────

describe('api.addPlayer', () => {
    it('POSTs to /evening/{eid}/players', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ id: 1 }))
        const { api } = await import('../client')
        await api.addPlayer(5, { name: 'Hans' })
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/evening/5/players')
        expect(mockFetch.mock.calls[0][1].method).toBe('POST')
    })
})

describe('api.removePlayer', () => {
    it('DELETEs /evening/{eid}/players/{pid}', async () => {
        mockFetch.mockResolvedValueOnce(noContent())
        const { api } = await import('../client')
        await api.removePlayer(5, 3)
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/evening/5/players/3')
        expect(mockFetch.mock.calls[0][1].method).toBe('DELETE')
    })
})

// ── Games ─────────────────────────────────────────────────────────────────────

describe('api.addGame', () => {
    it('POSTs to /evening/{eid}/games', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ id: 1, name: 'Eröffnungsspiel' }))
        const { api } = await import('../client')
        await api.addGame(5, { name: 'Eröffnungsspiel', client_timestamp: Date.now() })
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/evening/5/games')
        expect(mockFetch.mock.calls[0][1].method).toBe('POST')
    })
})

describe('api.startGame', () => {
    it('POSTs to /evening/{eid}/games/{gid}/start', async () => {
        mockFetch.mockResolvedValueOnce(noContent())
        const { api } = await import('../client')
        await api.startGame(5, 2)
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/evening/5/games/2/start')
    })
})

describe('api.deleteGame', () => {
    it('DELETEs /evening/{eid}/games/{gid}', async () => {
        mockFetch.mockResolvedValueOnce(noContent())
        const { api } = await import('../client')
        await api.deleteGame(5, 2)
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/evening/5/games/2')
        expect(mockFetch.mock.calls[0][1].method).toBe('DELETE')
    })
})

describe('api.finishGame', () => {
    it('POSTs to /evening/{eid}/games/{gid}/finish', async () => {
        mockFetch.mockResolvedValueOnce(noContent())
        const { api } = await import('../client')
        await api.finishGame(5, 2, { winner_ref: 'player:1', winner_name: 'Hans' })
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/evening/5/games/2/finish')
        expect(mockFetch.mock.calls[0][1].method).toBe('POST')
    })
})

// ── Penalties ─────────────────────────────────────────────────────────────────

describe('api.addPenalty', () => {
    it('POSTs to /evening/{eid}/penalties', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk([{ id: 1 }]))
        const { api } = await import('../client')
        await api.addPenalty(5, {
            player_ids: [1],
            penalty_type_name: 'Bier',
            icon: '🍺',
            amount: 1.50,
            mode: 'fixed',
            client_timestamp: Date.now(),
        })
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/evening/5/penalties')
        expect(mockFetch.mock.calls[0][1].method).toBe('POST')
    })
})

describe('api.deletePenalty', () => {
    it('DELETEs /evening/{eid}/penalties/{lid}', async () => {
        mockFetch.mockResolvedValueOnce(noContent())
        const { api } = await import('../client')
        await api.deletePenalty(5, 99)
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/evening/5/penalties/99')
        expect(mockFetch.mock.calls[0][1].method).toBe('DELETE')
    })
})

// ── Drinks ────────────────────────────────────────────────────────────────────

describe('api.addDrinkRound', () => {
    it('POSTs to /evening/{eid}/drinks', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ id: 1 }))
        const { api } = await import('../client')
        await api.addDrinkRound(5, { drink_type: 'beer', participant_ids: [1, 2], client_timestamp: Date.now() })
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/evening/5/drinks')
        expect(mockFetch.mock.calls[0][1].method).toBe('POST')
    })
})

describe('api.deleteDrinkRound', () => {
    it('DELETEs /evening/{eid}/drinks/{rid}', async () => {
        mockFetch.mockResolvedValueOnce(noContent())
        const { api } = await import('../client')
        await api.deleteDrinkRound(5, 3)
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/evening/5/drinks/3')
        expect(mockFetch.mock.calls[0][1].method).toBe('DELETE')
    })
})

// ── Treasury ──────────────────────────────────────────────────────────────────

describe('api.getMemberBalances', () => {
    it('GETs /club/member-balances', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk([]))
        const { api } = await import('../client')
        await api.getMemberBalances()
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/member-balances')
    })
})

describe('api.createMemberPayment', () => {
    it('POSTs to /club/member-payments', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ id: 1 }))
        const { api } = await import('../client')
        await api.createMemberPayment({ regular_member_id: 1, amount: 5.00 })
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/member-payments')
        expect(mockFetch.mock.calls[0][1].method).toBe('POST')
    })

    it('includes a generated idempotency_key in the body', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ id: 1 }))
        const { api } = await import('../client')
        await api.createMemberPayment({ regular_member_id: 1, amount: 5.00 })
        const body = JSON.parse(mockFetch.mock.calls[0][1].body)
        expect(typeof body.idempotency_key).toBe('string')
        expect(body.idempotency_key.length).toBeGreaterThan(0)
    })
})

describe('api.updateMemberPayment', () => {
    it('PATCHes /club/member-payments/{pid} with body', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ id: 7 }))
        const { api } = await import('../client')
        await api.updateMemberPayment(7, { amount: 9.5, note: 'Korrigiert' })
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/member-payments/7')
        expect(mockFetch.mock.calls[0][1].method).toBe('PATCH')
        expect(JSON.parse(mockFetch.mock.calls[0][1].body)).toEqual({ amount: 9.5, note: 'Korrigiert' })
    })
})

describe('api.deleteMemberPayment', () => {
    it('DELETEs /club/member-payments/{pid}', async () => {
        mockFetch.mockResolvedValueOnce(noContent())
        const { api } = await import('../client')
        await api.deleteMemberPayment(7)
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/member-payments/7')
    })

    it('appends the reason as a query param when provided', async () => {
        mockFetch.mockResolvedValueOnce(noContent())
        const { api } = await import('../client')
        await api.deleteMemberPayment(7, 'Tippfehler')
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/member-payments/7?reason=Tippfehler')
    })
})

describe('api.transferGuestCosts', () => {
    it('POSTs to /club/guest-cost-transfer with body', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ guest_payment_id: 1, target_payment_id: 2 }))
        const { api } = await import('../client')
        await api.transferGuestCosts({ guest_id: 11, target_member_id: 22, amount: 7.50, note: 'Beer round' })
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/guest-cost-transfer')
        expect(mockFetch.mock.calls[0][1].method).toBe('POST')
        expect(JSON.parse(mockFetch.mock.calls[0][1].body)).toEqual({
            guest_id: 11, target_member_id: 22, amount: 7.50, note: 'Beer round',
        })
    })
})

describe('api.getMyBalance', () => {
    it('GETs /club/my-balance', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ balance: 0 }))
        const { api } = await import('../client')
        await api.getMyBalance()
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/my-balance')
    })
})

describe('api.getBowlingLeaderboard', () => {
    it('GETs /bowling/leaderboard', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk([]))
        const { api } = await import('../client')
        await api.getBowlingLeaderboard()
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/bowling/leaderboard')
        expect(mockFetch.mock.calls[0][1].method).toBe('GET')
    })
})

describe('api.submitBowlingScore', () => {
    it('POSTs the score to /bowling/scores', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ leaderboard: [], rank: 1, is_record: true }))
        const { api } = await import('../client')
        await api.submitBowlingScore(17)
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/bowling/scores')
        expect(mockFetch.mock.calls[0][1].method).toBe('POST')
        expect(JSON.parse(mockFetch.mock.calls[0][1].body)).toEqual({ score: 17 })
    })
})

describe('api.getPaymentRequests', () => {
    it('GETs /club/payment-requests', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk([]))
        const { api } = await import('../client')
        await api.getPaymentRequests()
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/payment-requests')
    })
})

describe('api.confirmPaymentRequest', () => {
    it('PATCHes /club/payment-requests/{id}/confirm', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ id: 1 }))
        const { api } = await import('../client')
        await api.confirmPaymentRequest(1)
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/payment-requests/1/confirm')
        expect(mockFetch.mock.calls[0][1].method).toBe('PATCH')
    })
})

// ── Schedule ──────────────────────────────────────────────────────────────────

describe('api.listScheduledEvenings', () => {
    it('GETs /schedule/', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk([]))
        const { api } = await import('../client')
        await api.listScheduledEvenings()
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/schedule/')
    })
})

describe('api.setRsvp', () => {
    it('POSTs to /schedule/{sid}/rsvp', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ status: 'attending' }))
        const { api } = await import('../client')
        await api.setRsvp(3, 'attending')
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/schedule/3/rsvp')
        expect(mockFetch.mock.calls[0][1].method).toBe('POST')
    })
})

describe('api.deleteScheduledEvening', () => {
    it('DELETEs /schedule/{sid}', async () => {
        mockFetch.mockResolvedValueOnce(noContent())
        const { api } = await import('../client')
        await api.deleteScheduledEvening(3)
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/schedule/3')
        expect(mockFetch.mock.calls[0][1].method).toBe('DELETE')
    })
})

// ── Stats ─────────────────────────────────────────────────────────────────────

describe('api.getYearStats', () => {
    it('GETs /stats/year/{year}', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ year: 2026, players: [] }))
        const { api } = await import('../client')
        await api.getYearStats(2026)
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/stats/year/2026')
    })
})

describe('api.getMyStats', () => {
    it('GETs /stats/me/{year}', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ year: 2026 }))
        const { api } = await import('../client')
        await api.getMyStats(2026)
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/stats/me/2026')
    })
})

// ── Comments ──────────────────────────────────────────────────────────────────

describe('api.listComments', () => {
    it('GETs /comments/{type}/{id}', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk([]))
        const { api } = await import('../client')
        await api.listComments('highlight', 5)
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/comments/highlight/5')
    })
})

describe('api.addComment', () => {
    it('POSTs to /comments/{type}/{id}', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ id: 1 }))
        const { api } = await import('../client')
        await api.addComment('highlight', 5, 'Great shot!')
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/comments/highlight/5')
        expect(mockFetch.mock.calls[0][1].method).toBe('POST')
    })
})

describe('api.deleteComment', () => {
    it('DELETEs /comments/{commentId}', async () => {
        mockFetch.mockResolvedValueOnce(noContent())
        const { api } = await import('../client')
        await api.deleteComment(42)
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/comments/42')
        expect(mockFetch.mock.calls[0][1].method).toBe('DELETE')
    })
})

describe('api.toggleReaction', () => {
    it('POSTs to /comments/{id}/reactions', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ action: 'added' }))
        const { api } = await import('../client')
        await api.toggleReaction(42, '❤️')
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/comments/42/reactions')
    })
})

// ── Committee ─────────────────────────────────────────────────────────────────

describe('api.listAnnouncements', () => {
    it('GETs /committee/announcements', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk([]))
        const { api } = await import('../client')
        await api.listAnnouncements()
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/committee/announcements')
    })
})

describe('api.listTrips', () => {
    it('GETs /committee/trips', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk([]))
        const { api } = await import('../client')
        await api.listTrips()
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/committee/trips')
    })
})

describe('api.createTrip', () => {
    it('POSTs to /committee/trips', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ id: 1 }))
        const { api } = await import('../client')
        await api.createTrip({ date: '2026-05-01', destination: 'Hamburg' })
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/committee/trips')
        expect(mockFetch.mock.calls[0][1].method).toBe('POST')
    })
})

// ── Superadmin ────────────────────────────────────────────────────────────────

describe('api.listAllClubs', () => {
    it('GETs /superadmin/clubs', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk([]))
        const { api } = await import('../client')
        await api.listAllClubs()
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/superadmin/clubs')
    })
})

describe('api.createClub', () => {
    it('POSTs to /superadmin/clubs', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ id: 1 }))
        const { api } = await import('../client')
        await api.createClub('New Club')
        const [url, opts] = mockFetch.mock.calls[0]
        expect(url).toBe('/api/v1/superadmin/clubs')
        expect(JSON.parse(opts.body)).toMatchObject({ name: 'New Club' })
    })
})

describe('api.deleteClub', () => {
    it('DELETEs /superadmin/clubs/{id}', async () => {
        mockFetch.mockResolvedValueOnce(noContent())
        const { api } = await import('../client')
        await api.deleteClub(3)
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/superadmin/clubs/3')
        expect(mockFetch.mock.calls[0][1].method).toBe('DELETE')
    })
})

// ── Highlights ────────────────────────────────────────────────────────────────

describe('api.addHighlight', () => {
    it('POSTs to /evening/{eid}/highlights', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ id: 1 }))
        const { api } = await import('../client')
        await api.addHighlight(5, { text: 'Amazing game!' })
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/evening/5/highlights')
    })
})

describe('api.deleteHighlight', () => {
    it('DELETEs /evening/{eid}/highlights/{hid}', async () => {
        mockFetch.mockResolvedValueOnce(noContent())
        const { api } = await import('../client')
        await api.deleteHighlight(5, 2)
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/evening/5/highlights/2')
    })
})

// ── Pins ──────────────────────────────────────────────────────────────────────

describe('api.listPins', () => {
    it('GETs /club/pins', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk([]))
        const { api } = await import('../client')
        await api.listPins()
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/pins')
    })
})

describe('api.deletePin', () => {
    it('DELETEs /club/pins/{id}', async () => {
        mockFetch.mockResolvedValueOnce(noContent())
        const { api } = await import('../client')
        await api.deletePin(4)
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/pins/4')
        expect(mockFetch.mock.calls[0][1].method).toBe('DELETE')
    })
})

// ── Backups ───────────────────────────────────────────────────────────────────

describe('api.listBackups', () => {
    it('GETs /backups', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ info: [], config: {} }))
        const { api } = await import('../client')
        await api.listBackups()
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/backups')
    })
})

describe('api.createBackup', () => {
    it('POSTs to /backups', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ ok: true, info: [] }))
        const { api } = await import('../client')
        await api.createBackup()
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/backups')
        expect(mockFetch.mock.calls[0][1].method).toBe('POST')
    })
})

describe('api.getPushPreferences', () => {
    it('GETs /push/preferences', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({}))
        const { api } = await import('../client')
        await api.getPushPreferences()
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/push/preferences')
    })
})

describe('api.getRecentNotifications', () => {
    it('GETs /push/recent', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk([]))
        const { api } = await import('../client')
        await api.getRecentNotifications()
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/push/recent')
    })
})

describe('api.broadcastPush', () => {
    it('POSTs to /club/broadcast-push', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ ok: true }))
        const { api } = await import('../client')
        await api.broadcastPush({ title: 'Hey', body: 'Test' })
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/broadcast-push')
        expect(mockFetch.mock.calls[0][1].method).toBe('POST')
    })
})

describe('api.remindDebtors', () => {
    it('POSTs to /club/remind-debtors', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ reminded_count: 0 }))
        const { api } = await import('../client')
        await api.remindDebtors()
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/remind-debtors')
        expect(mockFetch.mock.calls[0][1].method).toBe('POST')
    })
})
// ── More Club / Superadmin ────────────────────────────────────────────────────

describe('api.linkUserToRoster', () => {
    it('PATCHes /club/members/{id}/link', async () => {
        mockFetch.mockResolvedValueOnce(noContent())
        const { api } = await import('../client')
        await api.linkUserToRoster(3, 7)
        const [url, opts] = mockFetch.mock.calls[0]
        expect(url).toBe('/api/v1/club/members/3/link')
        expect(opts.method).toBe('PATCH')
        expect(JSON.parse(opts.body)).toMatchObject({ regular_member_id: 7 })
    })
})

describe('api.updateClub', () => {
    it('PATCHes /superadmin/clubs/{id}', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ id: 1, name: 'New Name', slug: 'new-name', member_count: 0, is_active: true }))
        const { api } = await import('../client')
        await api.updateClub(1, { name: 'New Name' })
        const [url, opts] = mockFetch.mock.calls[0]
        expect(url).toBe('/api/v1/superadmin/clubs/1')
        expect(opts.method).toBe('PATCH')
    })
})

describe('api.switchClub', () => {
    it('POSTs to /superadmin/switch-club/{id}', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ access_token: 'tok', user: {} }))
        const { api } = await import('../client')
        await api.switchClub(2)
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/superadmin/switch-club/2')
        expect(mockFetch.mock.calls[0][1].method).toBe('POST')
    })
})

describe('api.mergeRegularMembers', () => {
    it('POSTs to /club/regular-members/{discardId}/merge-into/{keepId}', async () => {
        mockFetch.mockResolvedValueOnce(noContent())
        const { api } = await import('../client')
        await api.mergeRegularMembers(3, 1)
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/regular-members/3/merge-into/1')
        expect(mockFetch.mock.calls[0][1].method).toBe('POST')
    })
})

describe('api.createMemberInvite', () => {
    it('POSTs to /club/regular-members/{mid}/invite', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ token: 't', invite_url: 'u', member_name: 'Hans' }))
        const { api } = await import('../client')
        await api.createMemberInvite(5)
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/regular-members/5/invite')
        expect(mockFetch.mock.calls[0][1].method).toBe('POST')
    })
})

describe('api.updatePenaltyType', () => {
    it('PUTs /club/penalty-types/{id}', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ id: 1 }))
        const { api } = await import('../client')
        await api.updatePenaltyType(1, { icon: '🍺', name: 'Bier', default_amount: 2 })
        const [url, opts] = mockFetch.mock.calls[0]
        expect(url).toBe('/api/v1/club/penalty-types/1')
        expect(opts.method).toBe('PUT')
    })
})

// ── Club Teams & Game Templates ───────────────────────────────────────────────

describe('api.listClubTeams', () => {
    it('GETs /club/teams', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk([]))
        const { api } = await import('../client')
        await api.listClubTeams()
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/teams')
    })
})

describe('api.createClubTeam', () => {
    it('POSTs to /club/teams', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ id: 1, name: 'Die Adler' }))
        const { api } = await import('../client')
        await api.createClubTeam({ name: 'Die Adler', sort_order: 1 })
        const [url, opts] = mockFetch.mock.calls[0]
        expect(url).toBe('/api/v1/club/teams')
        expect(opts.method).toBe('POST')
    })
})

describe('api.updateClubTeam', () => {
    it('PUTs /club/teams/{id}', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ id: 1 }))
        const { api } = await import('../client')
        await api.updateClubTeam(1, { name: 'Die Löwen', sort_order: 2 })
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/teams/1')
        expect(mockFetch.mock.calls[0][1].method).toBe('PUT')
    })
})

describe('api.deleteClubTeam', () => {
    it('DELETEs /club/teams/{id}', async () => {
        mockFetch.mockResolvedValueOnce(noContent())
        const { api } = await import('../client')
        await api.deleteClubTeam(2)
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/teams/2')
        expect(mockFetch.mock.calls[0][1].method).toBe('DELETE')
    })
})

describe('api.applyClubTeamsToEvening', () => {
    it('POSTs to /evening/{eid}/teams/from-templates', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ id: 1 }))
        const { api } = await import('../client')
        await api.applyClubTeamsToEvening(5)
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/evening/5/teams/from-templates')
    })

    it('includes ?shuffle=true when shuffle flag set', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ id: 1 }))
        const { api } = await import('../client')
        await api.applyClubTeamsToEvening(5, true)
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/evening/5/teams/from-templates?shuffle=true')
    })
})

describe('api.listGameTemplates', () => {
    it('GETs /club/game-templates', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk([]))
        const { api } = await import('../client')
        await api.listGameTemplates()
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/game-templates')
    })
})

describe('api.createGameTemplate', () => {
    it('POSTs to /club/game-templates', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ id: 1 }))
        const { api } = await import('../client')
        await api.createGameTemplate({
            name: 'Spiel', description: '', winner_type: 'highest', is_opener: false,
            default_loser_penalty: 1, per_point_penalty: 0, sort_order: 1,
        })
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/game-templates')
        expect(mockFetch.mock.calls[0][1].method).toBe('POST')
    })
})

describe('api.updateGameTemplate', () => {
    it('PUTs /club/game-templates/{id}', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ id: 1 }))
        const { api } = await import('../client')
        await api.updateGameTemplate(1, {
            name: 'Updated', description: '', winner_type: 'highest', is_opener: false,
            default_loser_penalty: 1, per_point_penalty: 0, sort_order: 1,
        })
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/game-templates/1')
        expect(mockFetch.mock.calls[0][1].method).toBe('PUT')
    })
})

describe('api.deleteGameTemplate', () => {
    it('DELETEs /club/game-templates/{id}', async () => {
        mockFetch.mockResolvedValueOnce(noContent())
        const { api } = await import('../client')
        await api.deleteGameTemplate(3)
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/game-templates/3')
        expect(mockFetch.mock.calls[0][1].method).toBe('DELETE')
    })
})

// ── Evening Operations ────────────────────────────────────────────────────────

describe('api.createEvening', () => {
    it('POSTs to /evening/', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ id: 1, date: '2026-01-01' }))
        const { api } = await import('../client')
        await api.createEvening({ date: '2026-01-01', venue: 'Gasthaus Krone' })
        const [url, opts] = mockFetch.mock.calls[0]
        expect(url).toBe('/api/v1/evening/')
        expect(opts.method).toBe('POST')
    })
})

describe('api.updatePlayer', () => {
    it('PATCHes /evening/{eid}/players/{pid}', async () => {
        mockFetch.mockResolvedValueOnce(noContent())
        const { api } = await import('../client')
        await api.updatePlayer(5, 2, { team_id: 3 })
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/evening/5/players/2')
        expect(mockFetch.mock.calls[0][1].method).toBe('PATCH')
    })
})

describe('api.createTeam', () => {
    it('POSTs to /evening/{eid}/teams', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ id: 1 }))
        const { api } = await import('../client')
        await api.createTeam(5, { name: 'Team A', player_ids: [1, 2] })
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/evening/5/teams')
        expect(mockFetch.mock.calls[0][1].method).toBe('POST')
    })
})

describe('api.updateTeam', () => {
    it('PATCHes /evening/{eid}/teams/{tid}', async () => {
        mockFetch.mockResolvedValueOnce(noContent())
        const { api } = await import('../client')
        await api.updateTeam(5, 1, { name: 'Team B' })
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/evening/5/teams/1')
        expect(mockFetch.mock.calls[0][1].method).toBe('PATCH')
    })
})

describe('api.deleteTeam', () => {
    it('DELETEs /evening/{eid}/teams/{tid}', async () => {
        mockFetch.mockResolvedValueOnce(noContent())
        const { api } = await import('../client')
        await api.deleteTeam(5, 1)
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/evening/5/teams/1')
        expect(mockFetch.mock.calls[0][1].method).toBe('DELETE')
    })
})

describe('api.updatePenalty', () => {
    it('PATCHes /evening/{eid}/penalties/{lid}', async () => {
        mockFetch.mockResolvedValueOnce(noContent())
        const { api } = await import('../client')
        await api.updatePenalty(5, 9, { amount: 2.00 })
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/evening/5/penalties/9')
        expect(mockFetch.mock.calls[0][1].method).toBe('PATCH')
    })
})

describe('api.calculateAbsencePenalties', () => {
    it('POSTs to /evening/{eid}/absence-penalties', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ avg: 1.5, absent_count: 2 }))
        const { api } = await import('../client')
        await api.calculateAbsencePenalties(5)
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/evening/5/absence-penalties')
        expect(mockFetch.mock.calls[0][1].method).toBe('POST')
    })
})

describe('api.markCancelled', () => {
    it('POSTs to /evening/{eid}/mark-cancelled', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ ok: true, count: 1 }))
        const { api } = await import('../client')
        await api.markCancelled(5, [1, 2])
        const [url, opts] = mockFetch.mock.calls[0]
        expect(url).toBe('/api/v1/evening/5/mark-cancelled')
        expect(JSON.parse(opts.body)).toMatchObject({ member_ids: [1, 2] })
    })
})

describe('api.updateGame', () => {
    it('PATCHes /evening/{eid}/games/{gid}', async () => {
        mockFetch.mockResolvedValueOnce(noContent())
        const { api } = await import('../client')
        await api.updateGame(5, 2, { name: 'Updated Game' })
        const [url, opts] = mockFetch.mock.calls[0]
        expect(url).toBe('/api/v1/evening/5/games/2')
        expect(opts.method).toBe('PATCH')
    })
})

describe('api.addCameraThrow', () => {
    it('POSTs to /evening/{eid}/games/{gid}/throws', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ ok: true }))
        const { api } = await import('../client')
        await api.addCameraThrow(5, 2, { throw_num: 1, pins: 7, pin_states: Array(9).fill(false) })
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/evening/5/games/2/throws')
        expect(mockFetch.mock.calls[0][1].method).toBe('POST')
    })
})

describe('api.clearCameraThrows', () => {
    it('DELETEs /evening/{eid}/games/{gid}/throws', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ ok: true }))
        const { api } = await import('../client')
        await api.clearCameraThrows(5, 2)
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/evening/5/games/2/throws')
        expect(mockFetch.mock.calls[0][1].method).toBe('DELETE')
    })
})

describe('api.deleteCameraThrow', () => {
    it('DELETEs /evening/{eid}/games/{gid}/throws/{tid}', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ ok: true }))
        const { api } = await import('../client')
        await api.deleteCameraThrow(5, 2, 10)
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/evening/5/games/2/throws/10')
        expect(mockFetch.mock.calls[0][1].method).toBe('DELETE')
    })
})

describe('api.updateCameraThrow', () => {
    it('PATCHes /evening/{eid}/games/{gid}/throws/{tid}', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ ok: true }))
        const { api } = await import('../client')
        await api.updateCameraThrow(5, 2, 10, { pins: 9 })
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/evening/5/games/2/throws/10')
        expect(mockFetch.mock.calls[0][1].method).toBe('PATCH')
    })
})

describe('api.setActivePlayer', () => {
    it('PATCHes /evening/{eid}/games/{gid}/active-player', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ ok: true }))
        const { api } = await import('../client')
        await api.setActivePlayer(5, 2, 3)
        const [url, opts] = mockFetch.mock.calls[0]
        expect(url).toBe('/api/v1/evening/5/games/2/active-player')
        expect(JSON.parse(opts.body)).toMatchObject({ player_id: 3 })
    })
})

describe('api.updateDrinkRound', () => {
    it('PATCHes /evening/{eid}/drinks/{rid}', async () => {
        mockFetch.mockResolvedValueOnce(noContent())
        const { api } = await import('../client')
        await api.updateDrinkRound(5, 3, { variety: 'Pils' })
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/evening/5/drinks/3')
        expect(mockFetch.mock.calls[0][1].method).toBe('PATCH')
    })
})

// ── Treasury ──────────────────────────────────────────────────────────────────

describe('api.getGuestBalances', () => {
    it('GETs /club/guest-balances', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk([]))
        const { api } = await import('../client')
        await api.getGuestBalances()
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/guest-balances')
    })
})

describe('api.getMemberPayments', () => {
    it('GETs /club/member-payments/{mid}', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk([]))
        const { api } = await import('../client')
        await api.getMemberPayments(3)
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/member-payments/3')
    })
})

describe('api.getAllPayments', () => {
    it('GETs /club/member-payments', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk([]))
        const { api } = await import('../client')
        await api.getAllPayments()
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/member-payments')
    })
})

describe('api.getMemberPenalties', () => {
    it('GETs /club/member-penalties/{mid}', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk([]))
        const { api } = await import('../client')
        await api.getMemberPenalties(3)
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/member-penalties/3')
    })
})

describe('api.getTreasuryDebtTimeline', () => {
    it('GETs /club/treasury-debt-timeline', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk([]))
        const { api } = await import('../client')
        await api.getTreasuryDebtTimeline()
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/treasury-debt-timeline')
    })
})

describe('api.getExpenses', () => {
    it('GETs /club/expenses', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk([]))
        const { api } = await import('../client')
        await api.getExpenses()
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/expenses')
    })
})

describe('api.createExpense', () => {
    it('POSTs to /club/expenses', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ id: 1 }))
        const { api } = await import('../client')
        await api.createExpense({ amount: 20.00, description: 'Kegel-Öl' })
        const [url, opts] = mockFetch.mock.calls[0]
        expect(url).toBe('/api/v1/club/expenses')
        expect(opts.method).toBe('POST')
    })

    it('includes a generated idempotency_key in the body', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ id: 1 }))
        const { api } = await import('../client')
        await api.createExpense({ amount: 20.00, description: 'Kegel-Öl' })
        const body = JSON.parse(mockFetch.mock.calls[0][1].body)
        expect(typeof body.idempotency_key).toBe('string')
        expect(body.idempotency_key.length).toBeGreaterThan(0)
    })
})

describe('api.updateExpense', () => {
    it('PATCHes /club/expenses/{eid} with body', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ id: 4 }))
        const { api } = await import('../client')
        await api.updateExpense(4, { amount: 25, description: 'Bahnmiete Juli', date: '2026-07-01' })
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/expenses/4')
        expect(mockFetch.mock.calls[0][1].method).toBe('PATCH')
        expect(JSON.parse(mockFetch.mock.calls[0][1].body)).toEqual({
            amount: 25, description: 'Bahnmiete Juli', date: '2026-07-01',
        })
    })
})

describe('api.deleteExpense', () => {
    it('DELETEs /club/expenses/{eid}', async () => {
        mockFetch.mockResolvedValueOnce(noContent())
        const { api } = await import('../client')
        await api.deleteExpense(4)
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/expenses/4')
        expect(mockFetch.mock.calls[0][1].method).toBe('DELETE')
    })

    it('appends the reason as a query param when provided', async () => {
        mockFetch.mockResolvedValueOnce(noContent())
        const { api } = await import('../client')
        await api.deleteExpense(4, 'Doppelt erfasst')
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/expenses/4?reason=Doppelt%20erfasst')
    })
})

describe('api.getMyPaymentRequests', () => {
    it('GETs /club/payment-requests/my', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk([]))
        const { api } = await import('../client')
        await api.getMyPaymentRequests()
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/payment-requests/my')
    })
})

describe('api.createPaymentRequest', () => {
    it('POSTs to /club/payment-requests', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ id: 1 }))
        const { api } = await import('../client')
        await api.createPaymentRequest({ amount: 5.00 })
        const [url, opts] = mockFetch.mock.calls[0]
        expect(url).toBe('/api/v1/club/payment-requests')
        expect(opts.method).toBe('POST')
    })
})

describe('api.rejectPaymentRequest', () => {
    it('PATCHes /club/payment-requests/{id}/reject', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ id: 1 }))
        const { api } = await import('../client')
        await api.rejectPaymentRequest(2)
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/payment-requests/2/reject')
        expect(mockFetch.mock.calls[0][1].method).toBe('PATCH')
    })
})

// ── Schedule ──────────────────────────────────────────────────────────────────

describe('api.createScheduledEvening', () => {
    it('POSTs to /schedule/', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ id: 1 }))
        const { api } = await import('../client')
        await api.createScheduledEvening({ date: '2026-05-15', venue: 'Gasthaus' })
        const [url, opts] = mockFetch.mock.calls[0]
        expect(url).toBe('/api/v1/schedule/')
        expect(opts.method).toBe('POST')
    })
})

describe('api.updateScheduledEvening', () => {
    it('PATCHes /schedule/{sid}', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ id: 1 }))
        const { api } = await import('../client')
        await api.updateScheduledEvening(3, { venue: 'New Venue' })
        const [url, opts] = mockFetch.mock.calls[0]
        expect(url).toBe('/api/v1/schedule/3')
        expect(opts.method).toBe('PATCH')
    })
})

describe('api.setRsvpForMember', () => {
    it('POSTs to /schedule/{sid}/rsvp/member/{mid}', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ status: 'attending' }))
        const { api } = await import('../client')
        await api.setRsvpForMember(3, 5, 'attending')
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/schedule/3/rsvp/member/5')
        expect(mockFetch.mock.calls[0][1].method).toBe('POST')
    })
})

describe('api.removeRsvp', () => {
    it('DELETEs /schedule/{sid}/rsvp', async () => {
        mockFetch.mockResolvedValueOnce(noContent())
        const { api } = await import('../client')
        await api.removeRsvp(3)
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/schedule/3/rsvp')
        expect(mockFetch.mock.calls[0][1].method).toBe('DELETE')
    })
})

describe('api.listRsvps', () => {
    it('GETs /schedule/{sid}/rsvps', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk([]))
        const { api } = await import('../client')
        await api.listRsvps(3)
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/schedule/3/rsvps')
    })
})

describe('api.sendReminder', () => {
    it('POSTs to /schedule/{sid}/remind', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ reminded_count: 3 }))
        const { api } = await import('../client')
        await api.sendReminder(3)
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/schedule/3/remind')
        expect(mockFetch.mock.calls[0][1].method).toBe('POST')
    })
})

describe('api.addScheduledGuest', () => {
    it('POSTs to /schedule/{sid}/guests', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ id: 1 }))
        const { api } = await import('../client')
        await api.addScheduledGuest(3, { name: 'Gast Hans' })
        const [url, opts] = mockFetch.mock.calls[0]
        expect(url).toBe('/api/v1/schedule/3/guests')
        expect(opts.method).toBe('POST')
    })
})

describe('api.removeScheduledGuest', () => {
    it('DELETEs /schedule/{sid}/guests/{gid}', async () => {
        mockFetch.mockResolvedValueOnce(noContent())
        const { api } = await import('../client')
        await api.removeScheduledGuest(3, 7)
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/schedule/3/guests/7')
        expect(mockFetch.mock.calls[0][1].method).toBe('DELETE')
    })
})

describe('api.startEveningFromSchedule', () => {
    it('POSTs to /schedule/{sid}/start', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ id: 1, date: '2026-01-01', venue: null }))
        const { api } = await import('../client')
        await api.startEveningFromSchedule(3, { member_ids: [1, 2] })
        const [url, opts] = mockFetch.mock.calls[0]
        expect(url).toBe('/api/v1/schedule/3/start')
        expect(JSON.parse(opts.body)).toMatchObject({ member_ids: [1, 2] })
    })
})

// ── Pins ──────────────────────────────────────────────────────────────────────

describe('api.createPin', () => {
    it('POSTs to /club/pins', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ id: 1 }))
        const { api } = await import('../client')
        await api.createPin({ name: 'Goldnadel', icon: '📌' })
        const [url, opts] = mockFetch.mock.calls[0]
        expect(url).toBe('/api/v1/club/pins')
        expect(opts.method).toBe('POST')
    })
})

describe('api.updatePin', () => {
    it('PUTs /club/pins/{id}', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ id: 1 }))
        const { api } = await import('../client')
        await api.updatePin(1, { name: 'Silbernadel', holder_regular_member_id: 3 })
        const [url, opts] = mockFetch.mock.calls[0]
        expect(url).toBe('/api/v1/club/pins/1')
        expect(opts.method).toBe('PUT')
    })
})

// ── Comments ──────────────────────────────────────────────────────────────────

describe('api.editComment', () => {
    it('PATCHes /comments/{commentId}', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ id: 42 }))
        const { api } = await import('../client')
        await api.editComment(42, 'Updated text')
        const [url, opts] = mockFetch.mock.calls[0]
        expect(url).toBe('/api/v1/comments/42')
        expect(opts.method).toBe('PATCH')
    })
})

describe('api.toggleItemReaction', () => {
    it('POSTs to /comments/item-reaction/{type}/{id}', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ action: 'added', reactions: [] }))
        const { api } = await import('../client')
        await api.toggleItemReaction('highlight', 5, '❤️')
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/comments/item-reaction/highlight/5')
        expect(mockFetch.mock.calls[0][1].method).toBe('POST')
    })
})

describe('api.getItemReactions', () => {
    it('GETs /comments/item-reactions/{type}/{id}', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk([]))
        const { api } = await import('../client')
        await api.getItemReactions('announcement', 3)
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/comments/item-reactions/announcement/3')
    })
})

// ── Push & Notifications ──────────────────────────────────────────────────────

describe('api.getVapidPublicKey', () => {
    it('GETs /push/vapid-key', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ public_key: 'abc' }))
        const { api } = await import('../client')
        await api.getVapidPublicKey()
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/push/vapid-key')
    })
})

describe('api.subscribeToPush', () => {
    it('POSTs to /push/subscribe', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ ok: true }))
        const { api } = await import('../client')
        await api.subscribeToPush({ endpoint: 'https://fcm.example.com/1', p256dh: 'key', auth: 'auth' })
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/push/subscribe')
        expect(mockFetch.mock.calls[0][1].method).toBe('POST')
    })
})

describe('api.unsubscribeFromPush', () => {
    it('DELETEs /push/unsubscribe without endpoint', async () => {
        mockFetch.mockResolvedValueOnce(noContent())
        const { api } = await import('../client')
        await api.unsubscribeFromPush()
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/push/unsubscribe')
        expect(mockFetch.mock.calls[0][1].method).toBe('DELETE')
    })

    it('DELETEs /push/unsubscribe?endpoint=... when endpoint provided', async () => {
        mockFetch.mockResolvedValueOnce(noContent())
        const { api } = await import('../client')
        await api.unsubscribeFromPush('https://example.com/push')
        expect(mockFetch.mock.calls[0][0]).toContain('/api/v1/push/unsubscribe?endpoint=')
    })
})

describe('api.testPush', () => {
    it('POSTs to /push/test', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ sent: 1 }))
        const { api } = await import('../client')
        await api.testPush()
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/push/test')
        expect(mockFetch.mock.calls[0][1].method).toBe('POST')
    })
})

describe('api.sendDigestNow', () => {
    it('POSTs to /push/digest/send', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ ok: true }))
        const { api } = await import('../client')
        await api.sendDigestNow()
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/push/digest/send')
        expect(mockFetch.mock.calls[0][1].method).toBe('POST')
    })
})

describe('api.updatePushPreferences', () => {
    it('PATCHes /push/preferences', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({}))
        const { api } = await import('../client')
        await api.updatePushPreferences({ penalties: ['push', 'email'] })
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/push/preferences')
        expect(mockFetch.mock.calls[0][1].method).toBe('PATCH')
        expect(JSON.parse(mockFetch.mock.calls[0][1].body)).toMatchObject({ penalties: ['push', 'email'] })
    })
})

describe('email settings', () => {
    it('GETs /club/email-settings', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({}))
        const { api } = await import('../client')
        await api.getEmailSettings()
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/email-settings')
        expect(mockFetch.mock.calls[0][1].method).toBe('GET')
    })
    it('PATCHes /club/email-settings', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({}))
        const { api } = await import('../client')
        await api.updateEmailSettings({ enabled: true, host: 'smtp.x.de', password: 'secret' })
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/email-settings')
        expect(mockFetch.mock.calls[0][1].method).toBe('PATCH')
        expect(JSON.parse(mockFetch.mock.calls[0][1].body)).toMatchObject({ enabled: true, host: 'smtp.x.de', password: 'secret' })
    })
    it('POSTs /club/email-settings/test with recipient', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ ok: true, sent_to: 'a@b.de' }))
        const { api } = await import('../client')
        await api.testEmailSettings('a@b.de')
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/email-settings/test')
        expect(mockFetch.mock.calls[0][1].method).toBe('POST')
        expect(JSON.parse(mockFetch.mock.calls[0][1].body)).toMatchObject({ to: 'a@b.de' })
    })
    it('POSTs /club/email-settings/test without recipient', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ ok: true, sent_to: 'self@b.de' }))
        const { api } = await import('../client')
        await api.testEmailSettings()
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/email-settings/test')
        expect(JSON.parse(mockFetch.mock.calls[0][1].body)).toEqual({})
    })
})

describe('telegram settings', () => {
    it('GETs /club/telegram-settings', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({}))
        const { api } = await import('../client')
        await api.getTelegramSettings()
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/telegram-settings')
        expect(mockFetch.mock.calls[0][1].method).toBe('GET')
    })
    it('PATCHes /club/telegram-settings', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({}))
        const { api } = await import('../client')
        await api.updateTelegramSettings({ enabled: true, bot_token: '123:ABC' })
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/telegram-settings')
        expect(mockFetch.mock.calls[0][1].method).toBe('PATCH')
        expect(JSON.parse(mockFetch.mock.calls[0][1].body)).toMatchObject({ enabled: true, bot_token: '123:ABC' })
    })
    it('POSTs /club/telegram-settings/test', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ ok: true }))
        const { api } = await import('../client')
        await api.testTelegramSettings()
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/telegram-settings/test')
        expect(mockFetch.mock.calls[0][1].method).toBe('POST')
    })
    it('POSTs /push/telegram/link-start', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ deep_link: 'https://t.me/bot?start=abc', expires_in: 600 }))
        const { api } = await import('../client')
        await api.startTelegramLink()
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/push/telegram/link-start')
        expect(mockFetch.mock.calls[0][1].method).toBe('POST')
    })
    it('DELETEs /push/telegram/link', async () => {
        mockFetch.mockResolvedValueOnce(noContent())
        const { api } = await import('../client')
        await api.unlinkTelegram()
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/push/telegram/link')
        expect(mockFetch.mock.calls[0][1].method).toBe('DELETE')
    })
})

describe('api.markNotificationsRead', () => {
    it('POSTs to /push/notifications/read with ids', async () => {
        mockFetch.mockResolvedValueOnce(noContent())
        const { api } = await import('../client')
        await api.markNotificationsRead([1, 2, 3])
        const [url, opts] = mockFetch.mock.calls[0]
        expect(url).toBe('/api/v1/push/notifications/read')
        expect(JSON.parse(opts.body)).toMatchObject({ ids: [1, 2, 3] })
    })

    it('POSTs to /push/notifications/read without ids', async () => {
        mockFetch.mockResolvedValueOnce(noContent())
        const { api } = await import('../client')
        await api.markNotificationsRead()
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/push/notifications/read')
    })
})

describe('api.getIcalToken / regenerateMyIcalToken', () => {
    it('GETs the personal token', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ ical_token: 'tok' }))
        const { api } = await import('../client')
        await api.getIcalToken()
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/schedule/ical-token')
        expect(mockFetch.mock.calls[0][1].method).toBe('GET')
    })

    it('POSTs to rotate only the personal token', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ ical_token: 'new' }))
        const { api } = await import('../client')
        await api.regenerateMyIcalToken()
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/schedule/ical-token/regenerate')
        expect(mockFetch.mock.calls[0][1].method).toBe('POST')
    })
})

describe('api.regenerateIcalToken', () => {
    it('POSTs to /club/settings/regenerate-ical-token', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ ical_token: 'new-tok' }))
        const { api } = await import('../client')
        await api.regenerateIcalToken()
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/settings/regenerate-ical-token')
        expect(mockFetch.mock.calls[0][1].method).toBe('POST')
    })
})

describe('api.regenerateScoreboardToken', () => {
    it('POSTs to /club/settings/regenerate-scoreboard-token', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ scoreboard_token: 'new-tok' }))
        const { api } = await import('../client')
        await api.regenerateScoreboardToken()
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/settings/regenerate-scoreboard-token')
        expect(mockFetch.mock.calls[0][1].method).toBe('POST')
    })
})

describe('api.exportClubConfig', () => {
    it('GETs /club/config/export', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({
            version: 1, club_name: 'KC', exported_at: '2026-01-01T00:00:00Z',
            settings: {}, penalty_types: [], game_templates: [], teams: [], pins: [],
        }))
        const { api } = await import('../client')
        await api.exportClubConfig()
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/config/export')
        expect(mockFetch.mock.calls[0][1].method).toBe('GET')
    })
})

describe('api.importClubConfig', () => {
    it('POSTs the bundle to /club/config/import', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ ok: true, penalty_types: 1, game_templates: 0, teams: 0, pins: 0 }))
        const { api } = await import('../client')
        const bundle = {
            version: 1, club_name: 'KC', exported_at: null,
            settings: {}, penalty_types: [{ icon: '⚠️', name: 'X', default_amount: 1, sound_key: null }],
            game_templates: [], teams: [], pins: [],
        } as any
        await api.importClubConfig(bundle)
        const [url, opts] = mockFetch.mock.calls[0]
        expect(url).toBe('/api/v1/club/config/import')
        expect(opts.method).toBe('POST')
        expect(JSON.parse(opts.body)).toEqual(bundle)
    })
})

describe('api.getScoreboard', () => {
    it('GETs the public scoreboard without an Authorization header', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ club: { name: 'KC' }, evening: null }))
        const { api } = await import('../client')
        await api.getScoreboard('tok')
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/scoreboard/tok')
        // Called with the URL only — no init object, so nothing can attach a token.
        expect(mockFetch.mock.calls[0][1]).toBeUndefined()
    })

    it('encodes the token', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ club: { name: 'KC' }, evening: null }))
        const { api } = await import('../client')
        await api.getScoreboard('a/b')
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/scoreboard/a%2Fb')
    })

    it('reports a rotated link as invalid-token rather than logging anyone out', async () => {
        mockFetch.mockResolvedValueOnce({ ok: false, status: 404, json: async () => ({}) })
        const { api } = await import('../client')
        await expect(api.getScoreboard('stale')).rejects.toThrow('invalid-token')
    })
})

describe('api.getReminderSettings', () => {
    it('GETs /club/reminder-settings', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({}))
        const { api } = await import('../client')
        await api.getReminderSettings()
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/reminder-settings')
    })
})

describe('api.updateReminderSettings', () => {
    it('PATCHes /club/reminder-settings', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ ok: true }))
        const { api } = await import('../client')
        await api.updateReminderSettings({ debt_weekly: { enabled: true } })
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/club/reminder-settings')
        expect(mockFetch.mock.calls[0][1].method).toBe('PATCH')
    })
})

describe('api.triggerReminders', () => {
    it('POSTs to /push/trigger-reminders', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ ok: true }))
        const { api } = await import('../client')
        await api.triggerReminders()
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/push/trigger-reminders')
        expect(mockFetch.mock.calls[0][1].method).toBe('POST')
    })
})

// ── Committee ─────────────────────────────────────────────────────────────────

describe('api.createAnnouncement', () => {
    it('POSTs to /committee/announcements', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ id: 1 }))
        const { api } = await import('../client')
        await api.createAnnouncement({ title: 'Wichtig!', text: 'Bitte lesen' })
        const [url, opts] = mockFetch.mock.calls[0]
        expect(url).toBe('/api/v1/committee/announcements')
        expect(opts.method).toBe('POST')
    })
})

describe('api.deleteAnnouncement', () => {
    it('DELETEs /committee/announcements/{id}', async () => {
        mockFetch.mockResolvedValueOnce(noContent())
        const { api } = await import('../client')
        await api.deleteAnnouncement(3)
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/committee/announcements/3')
        expect(mockFetch.mock.calls[0][1].method).toBe('DELETE')
    })
})

describe('api.updateTrip', () => {
    it('PATCHes /committee/trips/{id}', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ id: 1 }))
        const { api } = await import('../client')
        await api.updateTrip(1, { destination: 'Berlin' })
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/committee/trips/1')
        expect(mockFetch.mock.calls[0][1].method).toBe('PATCH')
    })
})

describe('api.deleteTrip', () => {
    it('DELETEs /committee/trips/{id}', async () => {
        mockFetch.mockResolvedValueOnce(noContent())
        const { api } = await import('../client')
        await api.deleteTrip(2)
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/committee/trips/2')
        expect(mockFetch.mock.calls[0][1].method).toBe('DELETE')
    })
})

describe('answers to a trip', () => {
    it('GETs the list and POSTs own and other answers', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk([])).mockResolvedValueOnce(jsonOk({})).mockResolvedValueOnce(jsonOk({}))
        const { api } = await import('../client')
        await api.listTripRsvps(2)
        await api.setTripRsvp(2, 'attending')
        await api.setTripRsvpForMember(2, 9, 'absent')
        expect(mockFetch.mock.calls.map(c => [c[1].method, c[0], c[1].body])).toEqual([
            ['GET', '/api/v1/committee/trips/2/rsvps', undefined],
            ['POST', '/api/v1/committee/trips/2/rsvp', JSON.stringify({status: 'attending'})],
            ['POST', '/api/v1/committee/trips/2/rsvp/member/9', JSON.stringify({status: 'absent'})],
        ])
    })
})

describe('api.setCommitteeMember', () => {
    it('PATCHes /club/members/{memberId}/committee', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ id: 1, is_committee: true }))
        const { api } = await import('../client')
        await api.setCommitteeMember(5, true)
        const [url, opts] = mockFetch.mock.calls[0]
        expect(url).toBe('/api/v1/club/members/5/committee')
        expect(JSON.parse(opts.body)).toMatchObject({ is_committee: true })
    })
})

// ── Backups ───────────────────────────────────────────────────────────────────

describe('api.deleteBackup', () => {
    it('DELETEs /backups/{label} (URL-encoded)', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ ok: true }))
        const { api } = await import('../client')
        await api.deleteBackup('20260101-120000F')
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/backups/20260101-120000F')
        expect(mockFetch.mock.calls[0][1].method).toBe('DELETE')
    })
})

// ── Sync ──────────────────────────────────────────────────────────────────────

describe('api.sync', () => {
    it('POSTs to /sync/', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({ applied: 1, errors: [], server_timestamp: 1000 }))
        const { api } = await import('../client')
        await api.sync({ client_id: 'abc', changes: [] })
        const [url, opts] = mockFetch.mock.calls[0]
        expect(url).toBe('/api/v1/sync/')
        expect(opts.method).toBe('POST')
    })
})

// ── AI (optional Claude features) ─────────────────────────────────────────────

describe('api AI methods', () => {
    const cases: [string, (api: any) => Promise<unknown>, string, string, unknown?][] = [
        ['getAiStatus', a => a.getAiStatus(), '/api/v1/ai/status', 'GET'],
        ['getAiSettings', a => a.getAiSettings(), '/api/v1/ai/settings', 'GET'],
        ['updateAiSettings', a => a.updateAiSettings({recaps: false, calls_per_hour: 10}), '/api/v1/ai/settings', 'PATCH',
            {recaps: false, calls_per_hour: 10}],
        ['aiRecapEvening', a => a.aiRecapEvening(4), '/api/v1/ai/recap/evening/4', 'POST'],
        ['aiSuggestPenaltyTypes', a => a.aiSuggestPenaltyTypes(), '/api/v1/ai/suggest/penalty-types', 'POST'],
        ['aiSuggestNickname', a => a.aiSuggestNickname(7), '/api/v1/ai/suggest/nickname/7', 'POST'],
        ['aiBookingReview', a => a.aiBookingReview({start: '2026-01-01', end: '2026-12-31', explain: true}),
            '/api/v1/ai/booking-review', 'POST', {start: '2026-01-01', end: '2026-12-31', explain: true}],
    ]
    for (const [name, call, path, method, body] of cases) {
        it(`${name} → ${method} ${path}`, async () => {
            mockFetch.mockResolvedValueOnce(jsonOk({}))
            const {api} = await import('../client')
            await call(api)
            const [url, opts] = mockFetch.mock.calls[0]
            expect(url).toBe(path)
            expect(opts.method).toBe(method)
            if (body) expect(JSON.parse(opts.body)).toEqual(body)
        })
    }
})

describe('api roadmap methods', () => {
    it('listRoadmap GETs /roadmap', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk([]))
        const {api} = await import('../client')
        await api.listRoadmap()
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/roadmap')
    })

    it('listRoadmap with filter params', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk([]))
        const {api} = await import('../client')
        await api.listRoadmap({status: 'planned', category: 'feature', tag: 'voting'})
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/roadmap?status=planned&category=feature&tag=voting')
    })

    it('createRoadmapItem POSTs to /roadmap/items', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({id: 1}))
        const {api} = await import('../client')
        await api.createRoadmapItem({title: 'Test', description: 'Desc', category: 'feature'})
        const [url, opts] = mockFetch.mock.calls[0]
        expect(url).toBe('/api/v1/roadmap/items')
        expect(JSON.parse(opts.body)).toMatchObject({title: 'Test', description: 'Desc', category: 'feature'})
    })

    it('toggleRoadmapVote POSTs to /roadmap/items/{id}/vote', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({has_voted: true, vote_count: 5}))
        const {api} = await import('../client')
        await api.toggleRoadmapVote(42)
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/roadmap/items/42/vote')
    })
})

describe('api superadmin role management methods', () => {
    it('superadminListUsers GETs /superadmin/users', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk([]))
        const {api} = await import('../client')
        await api.superadminListUsers()
        expect(mockFetch.mock.calls[0][0]).toBe('/api/v1/superadmin/users')
    })

    it('superadminSetUserRole PATCHes /superadmin/users/{id}/role', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({id: 7, role: 'it_admin'}))
        const {api} = await import('../client')
        await api.superadminSetUserRole(7, 'it_admin')
        const [url, opts] = mockFetch.mock.calls[0]
        expect(url).toBe('/api/v1/superadmin/users/7/role')
        expect(opts.method).toBe('PATCH')
        expect(JSON.parse(opts.body)).toEqual({role: 'it_admin'})
    })

    it('superadminSetUserRoles PATCHes /superadmin/users/{id}/roles', async () => {
        mockFetch.mockResolvedValueOnce(jsonOk({id: 7, role: 'admin', roles: ['admin', 'it_admin']}))
        const {api} = await import('../client')
        await api.superadminSetUserRoles(7, ['admin', 'it_admin'])
        const [url, opts] = mockFetch.mock.calls[0]
        expect(url).toBe('/api/v1/superadmin/users/7/roles')
        expect(opts.method).toBe('PATCH')
        expect(JSON.parse(opts.body)).toEqual({roles: ['admin', 'it_admin']})
    })
})


describe('api: evening series, date polls and year review preparation', () => {
    it.each([
        ['createEveningSeries', [{ start: '2027-01-08T20:00', repeat: 'month_nth' }], 'POST', '/api/v1/schedule/series'],
        ['updateEveningSeries', [7, { time: '20:00' }], 'PUT', '/api/v1/schedule/series/7'],
        ['listEveningSeries', [], 'GET', '/api/v1/schedule/series'],
        ['adoptIntoSeries', [7, [1, 2]], 'POST', '/api/v1/schedule/series/7/adopt'],
        ['endEveningSeries', [7], 'DELETE', '/api/v1/schedule/series/7'],
        ['getCorrections', [2026], 'GET', '/api/v1/corrections/2026'],
        ['sortCorrection', [3, { kind: 'paper', evening_id: 4 }], 'PATCH', '/api/v1/corrections/entries/3'],
        ['applyAbsenceFees', [4], 'POST', '/api/v1/corrections/fees/4'],
        ['setAppStart', ['2026-04'], 'PUT', '/api/v1/corrections/app-start'],
        ['getWrappedPrep', [2026], 'GET', '/api/v1/wrapped-prep/2026'],
        ['createWrappedDraft', [2026, { title: 'A' }], 'POST', '/api/v1/wrapped-prep/2026/drafts'],
        ['updateWrappedDraft', [3, { text: 'T' }], 'PATCH', '/api/v1/wrapped-prep/drafts/3'],
        ['deleteWrappedDraft', [3], 'DELETE', '/api/v1/wrapped-prep/drafts/3'],
        ['askWrappedDraft', [3, 'Hallo'], 'POST', '/api/v1/wrapped-prep/drafts/3/ask'],
        ['mergeIntoWrappedDraft', [3, 'Text'], 'POST', '/api/v1/wrapped-prep/drafts/3/merge'],
        ['postWrappedDraft', [3, { title: 'A' }], 'PUT', '/api/v1/wrapped-prep/drafts/3/post'],
        ['withdrawWrappedPost', [3], 'DELETE', '/api/v1/wrapped-prep/drafts/3/post'],
        ['listScheduledAnnouncements', [], 'GET', '/api/v1/committee/announcements/scheduled'],
        ['updateScheduledAnnouncement', [3, { publish_at: null }], 'PATCH', '/api/v1/committee/announcements/3'],
        ['suggestWrappedSlides', [3, [{ heading: 'A', position: 0 }]], 'POST', '/api/v1/wrapped-prep/drafts/3/slides/suggest'],
        ['showOnTv', [3, { slide: 0 }], 'PUT', '/api/v1/wrapped-prep/drafts/3/tv'],
        ['leaveTv', [3], 'DELETE', '/api/v1/wrapped-prep/drafts/3/tv'],
        ['suggestForWrappedDraft', [3, []], 'POST', '/api/v1/wrapped-prep/drafts/3/suggestions'],
        ['adoptPollOption', [1, 2, { target: 'evening' }], 'POST', '/api/v1/committee/polls/1/options/2/adopt'],
    ] as const)('%s calls its endpoint', async (name, args, method, path) => {
        mockFetch.mockResolvedValueOnce(jsonOk({}))
        const { api } = await import('../client')
        await (api[name] as (...a: unknown[]) => Promise<unknown>)(...args)
        expect(mockFetch.mock.calls[0][0]).toBe(path)
        expect(mockFetch.mock.calls[0][1].method).toBe(method)
    })
})
