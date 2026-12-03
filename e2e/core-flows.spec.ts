/**
 * E2E tests for the core evening → treasury flow.
 *
 * Strategy:
 *  - The state is built through the real REST API (schedule → start evening → book a penalty → pay),
 *    which is exactly what the quick-entry UI and the offline queue replay against the server.
 *  - The browser then checks that the treasury pages show what the API stored, so a regression in
 *    either layer (server maths, serialization, page rendering) fails here.
 *  - The retry case covers the bug class behind the offline-queue fix (#33): the same booking
 *    sent twice (lost response, replayed queue) must be charged once.
 *
 * Required environment variables (same as push.spec.ts):
 *   E2E_EMAIL, E2E_PW, BASE_URL, API_URL
 */
import { test, expect, Page } from '@playwright/test'

const API_URL = process.env.API_URL ?? 'http://localhost:8000'
const EMAIL = process.env.E2E_EMAIL ?? 'admin@kegelkasse.de'
const PW = process.env.E2E_PW ?? 'admin123'

let jwt: string

async function api<T = any>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await fetch(`${API_URL}/api/v1${path}`, {
        method,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt}` },
        body: body === undefined ? undefined : JSON.stringify(body),
    })
    if (!res.ok) throw new Error(`${method} ${path} → ${res.status}: ${await res.text()}`)
    return res.status === 204 ? (undefined as T) : ((await res.json()) as T)
}

async function login(): Promise<string> {
    const res = await fetch(`${API_URL}/api/v1/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: EMAIL, password: PW }),
    })
    if (!res.ok) throw new Error(`Login failed: ${res.status}`)
    return (await res.json()).access_token
}

/** Boot the app as the logged-in admin. */
async function openAs(page: Page, path: string): Promise<void> {
    await page.addInitScript((t) => localStorage.setItem('kegelkasse_token', t), jwt)
    await page.goto(path)
}

async function closeOpenEvenings(): Promise<void> {
    const evenings = await api<{ id: number; is_closed: boolean }[]>('GET', '/evening/')
    for (const e of evenings.filter((x) => !x.is_closed)) {
        await api('PATCH', `/evening/${e.id}`, { is_closed: true })
    }
}

async function balanceOf(memberId: number): Promise<number> {
    const rows = await api<{ regular_member_id: number; balance: number }[]>('GET', '/club/member-balances')
    const row = rows.find((r) => r.regular_member_id === memberId)
    if (!row) throw new Error(`member ${memberId} missing from balances`)
    return row.balance
}

// ---------------------------------------------------------------------------
// One evening shared by the tests below (serial: they build on each other)
// ---------------------------------------------------------------------------

test.describe.configure({ mode: 'serial' })

const MEMBER_NAME = `E2E Kegler ${Date.now()}`
let memberId: number
let eveningId: number
let playerId: number
const CLIENT_TS = Date.now()

test.beforeAll(async () => {
    jwt = await login()
    // Starting an evening needs a free lane: leftovers from an aborted run would block it. The E2E
    // database is dedicated to this suite, so closing stray open evenings here is safe.
    await closeOpenEvenings()

    const member = await api<{ id: number }>('POST', '/club/regular-members', { name: MEMBER_NAME })
    memberId = member.id

    const scheduled = await api<{ id: number }>('POST', '/schedule/', {
        date: new Date().toISOString(),
        venue: 'E2E Bahn',
    })
    const started = await api<{ id: number }>('POST', `/schedule/${scheduled.id}/start`, { member_ids: [memberId] })
    eveningId = started.id

    const evening = await api<{ players: { id: number; regular_member_id: number }[] }>('GET', `/evening/${eveningId}`)
    playerId = evening.players.find((p) => p.regular_member_id === memberId)!.id
})

test.afterAll(async () => {
    if (!jwt) return
    // Clean up only what this suite created: its own evening and its test member.
    if (eveningId) await api('PATCH', `/evening/${eveningId}`, { is_closed: true }).catch(() => {})
    if (memberId) await api('DELETE', `/club/regular-members/${memberId}`).catch(() => {})
})

test('a booked penalty lands on the member account and shows in the treasury', async ({ page }) => {
    await api('POST', `/evening/${eveningId}/penalties`, {
        player_ids: [playerId],
        penalty_type_name: 'E2E Strafe',
        icon: '⚠️',
        amount: 2.5,
        mode: 'euro',
        client_timestamp: CLIENT_TS,
    })
    expect(await balanceOf(memberId)).toBe(-2.5)

    await openAs(page, '/treasury?tab=accounts')
    await expect(page.getByText(MEMBER_NAME).first()).toBeVisible({ timeout: 15_000 })
    // The amount must sit in this member's own row, not anywhere on the page.
    const row = page.locator('div').filter({ hasText: MEMBER_NAME }).filter({ hasText: /2,50/ }).last()
    await expect(row).toBeVisible()
})

test('a retried booking (lost response / replayed offline queue) is charged only once', async () => {
    for (let i = 0; i < 2; i++) {
        await api('POST', `/evening/${eveningId}/penalties`, {
            player_ids: [playerId],
            penalty_type_name: 'E2E Strafe',
            icon: '⚠️',
            amount: 2.5,
            mode: 'euro',
            client_timestamp: CLIENT_TS, // same timestamp = same booking
        })
    }
    expect(await balanceOf(memberId)).toBe(-2.5)
})

test('a payment settles the account and appears in the ledger; deleting it re-opens the debt', async ({ page }) => {
    const payment = await api<{ id: number }>('POST', '/club/member-payments', {
        regular_member_id: memberId,
        amount: 2.5,
        note: 'E2E Zahlung',
    })
    expect(await balanceOf(memberId)).toBe(0)

    await openAs(page, '/treasury?tab=bookings')
    await expect(page.getByText(/E2E Zahlung/).first()).toBeVisible({ timeout: 15_000 })

    // Soft-deleted payments must not count (regression class: reminders ignored the soft delete)
    await api('DELETE', `/club/member-payments/${payment.id}`)
    expect(await balanceOf(memberId)).toBe(-2.5)
})

test('cent amounts are stored and summed exactly (no floating point drift)', async () => {
    // Money columns are NUMERIC(…, 2): the stored amounts must come back as exactly 0.1 / 0.2 and
    // the balance as exactly -2.8 (a float column/sum would leak 0.30000000000000004-style values).
    for (const [i, amount] of [0.1, 0.2].entries()) {
        await api('POST', `/evening/${eveningId}/penalties`, {
            player_ids: [playerId],
            penalty_type_name: `E2E Cent ${i}`,
            icon: '⚠️',
            amount,
            mode: 'euro',
            client_timestamp: CLIENT_TS + 1000 + i,
        })
    }
    const evening = await api<{ penalty_log: { penalty_type_name: string; amount: number }[] }>(
        'GET', `/evening/${eveningId}`)
    const stored = evening.penalty_log
        .filter((l) => l.penalty_type_name.startsWith('E2E Cent'))
        .map((l) => l.amount)
        .sort()
    expect(stored).toEqual([0.1, 0.2])
    expect(await balanceOf(memberId)).toBe(-2.8)
})
