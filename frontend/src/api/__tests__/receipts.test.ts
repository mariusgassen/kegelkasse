import {beforeEach, describe, expect, it, vi} from 'vitest'
import {api, authState, NetworkError} from '../client'

const mockFetch = vi.fn()
vi.stubGlobal('fetch', mockFetch)
vi.stubGlobal('navigator', {onLine: true})

const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json'}})
const file = new File(['%PDF-1.4'], 'bon.pdf', {type: 'application/pdf'})

beforeEach(() => {
    mockFetch.mockReset()
    authState.setToken('test-token')
})

describe('receipts', () => {
    it.each([
        ['analyzeReceipt', () => api.analyzeReceipt(file), '/api/v1/club/receipts/analyze'],
        ['uploadReceipt', () => api.uploadReceipt(5, file), '/api/v1/club/expenses/5/receipt'],
    ])('%s posts the file as form data', async (_, call, url) => {
        mockFetch.mockResolvedValueOnce(json({id: 1}))
        await call()
        const [sent, init] = mockFetch.mock.calls[0]
        expect(sent).toBe(url)
        expect(init.method).toBe('POST')
        expect(init.body.get('file')).toBe(file)
        expect(init.headers.Authorization).toBe('Bearer test-token')
    })

    it('passes the server message on and tells a lost connection apart', async () => {
        mockFetch.mockResolvedValueOnce(json({detail: 'ai_disabled'}, 503))
        await expect(api.analyzeReceipt(file)).rejects.toThrow('ai_disabled')
        mockFetch.mockRejectedValueOnce(new TypeError('Failed to fetch'))
        await expect(api.uploadReceipt(5, file)).rejects.toBeInstanceOf(NetworkError)
    })

    it('fetches the file with the session, never through a public address', async () => {
        mockFetch.mockResolvedValueOnce(new Response('pdf', {headers: {'Content-Type': 'application/pdf'}}))
        expect((await api.getReceiptFile(9)).size).toBe(3)
        const [url, init] = mockFetch.mock.calls[0]
        expect(url).toBe('/api/v1/club/receipts/9/file')
        expect(init.headers.Authorization).toBe('Bearer test-token')
        mockFetch.mockResolvedValueOnce(json({detail: 'nope'}, 403))
        await expect(api.getReceiptFile(9)).rejects.toThrow('nope')
    })

    it('lists and removes', async () => {
        mockFetch.mockResolvedValueOnce(json([]))
        expect(await api.listReceipts(5)).toEqual([])
        mockFetch.mockResolvedValueOnce(new Response(null, {status: 204}))
        await api.removeReceipt(5)
        expect(mockFetch.mock.calls.map(c => [c[1].method, c[0]])).toEqual([
            ['GET', '/api/v1/club/expenses/5/receipts'], ['DELETE', '/api/v1/club/expenses/5/receipt'],
        ])
    })
})
