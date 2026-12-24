import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {fireEvent, render, screen, waitFor} from '@testing-library/react'

vi.mock('@/i18n', () => ({useT: () => (key: string) => key}))
vi.mock('@/components/ui/Toast.tsx', () => ({showToast: vi.fn()}))
vi.mock('qrcode.react', () => ({
    QRCodeSVG: ({value, level}: {value: string; level: string}) => <div data-testid="qr" data-value={value} data-level={level}/>,
}))

import {showToast} from '@/components/ui/Toast.tsx'
import {GiroCodeButton} from '@/components/treasury/GiroCodeButton.tsx'

const writeText = vi.fn()

function open() {
    render(<GiroCodeButton account={{iban: 'DE89370400440532013000', holder: 'Kegelclub'}} amount={5.5}
                           memberId={5} memberName="Jürgen"/>)
    fireEvent.click(screen.getByRole('button', {name: 'giro.pay'}))
}

describe('GiroCodeButton', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        writeText.mockResolvedValue(undefined)
        vi.stubGlobal('navigator', {...navigator, clipboard: {writeText}})
    })
    afterEach(() => vi.unstubAllGlobals())

    it('puts account, exact amount and reference into the code', () => {
        open()
        const qr = screen.getByTestId('qr')
        expect(qr.dataset.value).toBe(
            'BCD\n002\n1\nSCT\n\nKegelclub\nDE89370400440532013000\nEUR5.50\n\n\nKegelkasse M5 Juergen')
        expect(qr.dataset.level).toBe('M')
    })

    it('copies the IBAN without spaces and the amount with a comma', async () => {
        open()
        expect(screen.getByText('DE89 3704 0044 0532 0130 00')).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', {name: 'giro.copy: giro.iban'}))
        fireEvent.click(screen.getByRole('button', {name: 'giro.copy: giro.amount'}))
        await waitFor(() => expect(showToast).toHaveBeenCalledWith('giro.copied'))
        expect(writeText.mock.calls).toEqual([['DE89370400440532013000'], ['5,50']])
    })

    it('says so when copying fails', async () => {
        writeText.mockRejectedValue(new Error('denied'))
        open()
        fireEvent.click(screen.getByRole('button', {name: 'giro.copy: giro.reference'}))
        await waitFor(() => expect(showToast).toHaveBeenCalledWith('media.copyFailed', 'error'))
    })
})
