import {afterEach, describe, expect, it, vi} from 'vitest'
import {
    base64urlToBuffer,
    bufferToBase64url,
    createPasskeyCredential,
    getPasskeyCredential,
    isPasskeyCancelledError,
    isPasskeySupported,
} from '../webauthn'

afterEach(() => {
    vi.unstubAllGlobals()
})

describe('webauthn helpers', () => {
    it('round-trips base64url buffers cleanly', () => {
        const bytes = new Uint8Array([0, 1, 255, 128, 63, 62]).buffer
        const encoded = bufferToBase64url(bytes)
        expect(encoded).not.toMatch(/[+/=]/)
        const decoded = new Uint8Array(base64urlToBuffer(encoded))
        expect(Array.from(decoded)).toEqual([0, 1, 255, 128, 63, 62])
    })

    it('detects cancelled errors by DOMException name', () => {
        expect(isPasskeyCancelledError({name: 'NotAllowedError'})).toBe(true)
        expect(isPasskeyCancelledError({name: 'AbortError'})).toBe(true)
        expect(isPasskeyCancelledError(new Error('Network error'))).toBe(false)
        expect(isPasskeyCancelledError(null)).toBe(false)
    })

    it('checks PublicKeyCredential and navigator.credentials support', () => {
        vi.stubGlobal('PublicKeyCredential', function () {})
        Object.defineProperty(navigator, 'credentials', {
            configurable: true,
            value: {create: vi.fn(), get: vi.fn()},
        })
        expect(isPasskeySupported()).toBe(true)

        vi.stubGlobal('PublicKeyCredential', undefined)
        expect(isPasskeySupported()).toBe(false)
    })

    it('creates and serializes a registration credential', async () => {
        const enc = (s: string) => new TextEncoder().encode(s).buffer
        const createMock = vi.fn().mockResolvedValue({
            id: 'cred-abc',
            rawId: enc('raw'),
            type: 'public-key',
            authenticatorAttachment: 'platform',
            response: {
                clientDataJSON: enc('client'),
                attestationObject: enc('att'),
                getTransports: () => ['internal', 'hybrid'],
            },
        })
        Object.defineProperty(navigator, 'credentials', {
            configurable: true,
            value: {create: createMock},
        })

        const out = await createPasskeyCredential({
            challenge: 'Y2hhbGxlbmdl',
            rp: {id: 'localhost', name: 'Kegelkasse'},
            user: {id: 'MQ', name: 'hans', displayName: 'Hans'},
            excludeCredentials: [{id: 'Y3JlZA', type: 'public-key'}],
        })

        expect(createMock).toHaveBeenCalledTimes(1)
        const arg = createMock.mock.calls[0][0]
        expect(arg.publicKey.challenge).toBeInstanceOf(ArrayBuffer)
        expect(arg.publicKey.user.id).toBeInstanceOf(ArrayBuffer)
        expect(arg.publicKey.excludeCredentials[0].id).toBeInstanceOf(ArrayBuffer)
        expect(out).toMatchObject({
            id: 'cred-abc',
            type: 'public-key',
            response: {
                transports: ['internal', 'hybrid'],
            },
        })
    })

    it('gets and serializes an assertion credential', async () => {
        const enc = (s: string) => new TextEncoder().encode(s).buffer
        const getMock = vi.fn().mockResolvedValue({
            id: 'cred-abc',
            rawId: enc('raw'),
            type: 'public-key',
            authenticatorAttachment: 'platform',
            response: {
                clientDataJSON: enc('client'),
                authenticatorData: enc('auth'),
                signature: enc('sig'),
                userHandle: enc('1'),
            },
        })
        Object.defineProperty(navigator, 'credentials', {
            configurable: true,
            value: {get: getMock},
        })

        const out = await getPasskeyCredential({
            challenge: 'Y2hhbGxlbmdl',
            rpId: 'localhost',
        })

        expect(getMock).toHaveBeenCalledTimes(1)
        expect(out).toMatchObject({
            id: 'cred-abc',
            type: 'public-key',
            response: {
                clientDataJSON: expect.any(String),
                authenticatorData: expect.any(String),
                signature: expect.any(String),
                userHandle: expect.any(String),
            },
        })
    })
})
