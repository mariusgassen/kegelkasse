import type {QueryClient} from '@tanstack/react-query'

/** Member status and join date change capped balances everywhere in the treasury. */
export function invalidateBalances(qc: QueryClient) {
    for (const key of ['member-balances', 'guest-balances', 'all-payments', 'club-expenses', 'treasury-debt-timeline', 'member-penalties', 'my-balance',
        'treasury-audit-preview']) {
        void qc.invalidateQueries({queryKey: [key]})
    }
}
