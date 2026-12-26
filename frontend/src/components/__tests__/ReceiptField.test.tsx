import {beforeEach, describe, expect, it, vi} from 'vitest'
import {act, fireEvent, render, screen, waitFor} from '@testing-library/react'
import {useState} from 'react'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import type {ReceiptFormValues} from '@/lib/receiptSuggestion'
import type {ReceiptSuggestion} from '@/types'

vi.mock('@/i18n', () => ({useT: () => (key: string) => key}))
vi.mock('@/components/ui/Toast.tsx', () => ({showToast: vi.fn()}))
const online = vi.hoisted(() => ({value: true}))
vi.mock('@/hooks/useOnline.ts', () => ({useOnline: () => online.value}))
vi.mock('@/api/client.ts', () => ({
    api: {getAiStatus: vi.fn(), analyzeReceipt: vi.fn(), uploadReceipt: vi.fn(), removeReceipt: vi.fn()},
}))

import {api} from '@/api/client.ts'
import {showToast} from '@/components/ui/Toast.tsx'
import {ReceiptField} from '../treasury/ReceiptField'
import {useReceiptDraft} from '@/hooks/useReceiptDraft'

const READ: ReceiptSuggestion = {amount: 48.5, date: '2026-12-20', description: 'Bahnmiete', category: 'lane'}
const pdf = (name = 'bon.pdf') => new File(['x'], name, {type: 'application/pdf'})

function Form() {
    const [values, setValues] = useState<ReceiptFormValues>({amount: '', date: '2026-12-26', description: '', category: null})
    const draft = useReceiptDraft({values, onFill: p => setValues(v => ({...v, ...p}))})
    return (
        <>
            <button onClick={() => draft.reset(null, {date: '2026-12-26'})}>open</button>
            <button onClick={() => draft.save(5)}>save</button>
            <input aria-label="amount" value={values.amount} onChange={e => setValues(v => ({...v, amount: e.target.value}))}/>
            <output data-testid="values">{JSON.stringify(values)}</output>
            <ReceiptField draft={draft}/>
        </>
    )
}

async function setup(ai = true) {
    vi.mocked(api.getAiStatus).mockResolvedValue({enabled: ai})
    render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><Form/></QueryClientProvider>)
    fireEvent.click(screen.getByText('open'))
    if (ai && online.value) await screen.findByText('receipt.attachAi')
}
const pick = (file = pdf()) => fireEvent.change(screen.getByTestId('receipt-input'), {target: {files: [file]}})
const values = () => JSON.parse(screen.getByTestId('values').textContent!)

beforeEach(() => {
    vi.clearAllMocks()
    online.value = true
})

describe('ReceiptField', () => {
    it('fills the empty form from the receipt and names what it filled', async () => {
        vi.mocked(api.analyzeReceipt).mockResolvedValue(READ)
        await setup()
        pick()
        expect(screen.getByText('receipt.reading')).toBeInTheDocument()
        await screen.findByText('receipt.filled')
        expect(values()).toEqual({amount: '48,50', date: '2026-12-20', description: 'Bahnmiete', category: 'lane'})
        expect(api.uploadReceipt).not.toHaveBeenCalled()
    })

    it('keeps what is typed while the AI reads and offers the difference', async () => {
        let answer!: (v: ReceiptSuggestion) => void
        vi.mocked(api.analyzeReceipt).mockReturnValue(new Promise(r => { answer = r }))
        await setup()
        pick()
        fireEvent.change(screen.getByLabelText('amount'), {target: {value: '50'}})
        await act(async () => answer(READ))
        expect(values().amount).toBe('50')
        fireEvent.click(screen.getByLabelText('receipt.accept: receipt.field.amount'))
        expect(values().amount).toBe('48,50')
        expect(screen.queryByText('receipt.offer')).not.toBeInTheDocument()
    })

    it('ignores the answer for a receipt that was removed meanwhile', async () => {
        let answer!: (v: ReceiptSuggestion) => void
        vi.mocked(api.analyzeReceipt).mockReturnValue(new Promise(r => { answer = r }))
        await setup()
        pick()
        fireEvent.click(screen.getByText('receipt.remove'))
        await act(async () => answer(READ))
        expect(values().amount).toBe('')
        expect(screen.queryByText('receipt.filled')).not.toBeInTheDocument()
    })

    it('stays usable by hand when the AI fails', async () => {
        vi.mocked(api.analyzeReceipt).mockRejectedValue(new Error('ai_unavailable'))
        await setup()
        pick()
        await screen.findByText('receipt.readFailed')
        fireEvent.click(screen.getByText('save'))
        await waitFor(() => expect(api.uploadReceipt).toHaveBeenCalledWith(5, expect.any(File)))
    })

    it('says when nothing could be read', async () => {
        vi.mocked(api.analyzeReceipt).mockResolvedValue({amount: null, date: null, description: null, category: null})
        await setup()
        pick()
        await screen.findByText('receipt.nothingRead')
    })

    it.each([['switched off', false, true], ['offline', true, false]])('only attaches when the AI is %s', async (_, ai, isOnline) => {
        online.value = isOnline
        await setup(ai)
        pick()
        expect(await screen.findByText('bon.pdf')).toBeInTheDocument()
        expect(api.analyzeReceipt).not.toHaveBeenCalled()
    })

    it('refuses files the server would refuse for their size', async () => {
        await setup()
        const big = pdf()
        Object.defineProperty(big, 'size', {value: 16 * 1024 * 1024})
        pick(big)
        expect(showToast).toHaveBeenCalledWith('receipt.tooLarge', 'error')
        expect(api.analyzeReceipt).not.toHaveBeenCalled()
        expect(screen.queryByText('bon.pdf')).not.toBeInTheDocument()
    })
})
