/**
 * Browser WebAuthn helpers — converts JSON options from the backend into
 * binary `ArrayBuffer` fields for `navigator.credentials.create/get`, and
 * serializes the resulting credential back to base64url JSON.
 */

export function isPasskeySupported(): boolean {
    return typeof window !== 'undefined'
        && typeof window.PublicKeyCredential === 'function'
        && typeof navigator !== 'undefined'
        && !!navigator.credentials
}

export function isPasskeyCancelledError(err: unknown): boolean {
    if (!err || typeof err !== 'object') return false
    const name = (err as { name?: string }).name
    return name === 'AbortError' || name === 'NotAllowedError'
}

export function base64urlToBuffer(b64url: string): ArrayBuffer {
    const pad = b64url.length % 4 === 0 ? '' : '='.repeat(4 - (b64url.length % 4))
    const b64 = (b64url + pad).replace(/-/g, '+').replace(/_/g, '/')
    const raw = atob(b64)
    const bytes = new Uint8Array(raw.length)
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
    return bytes.buffer
}

export function bufferToBase64url(buffer: ArrayBuffer): string {
    const bytes = new Uint8Array(buffer)
    let bin = ''
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i])
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

interface JsonDescriptor {
    id: string
    type: PublicKeyCredentialType
    transports?: AuthenticatorTransport[]
}

function decodeDescriptors(list: unknown): PublicKeyCredentialDescriptor[] | undefined {
    if (!Array.isArray(list)) return undefined
    return (list as JsonDescriptor[]).map(item => ({
        ...item,
        id: base64urlToBuffer(item.id),
    }))
}

export async function createPasskeyCredential(optionsJson: Record<string, unknown>): Promise<Record<string, unknown>> {
    const userObj = optionsJson.user as { id: string; name: string; displayName: string }
    const publicKey: PublicKeyCredentialCreationOptions = {
        ...(optionsJson as unknown as PublicKeyCredentialCreationOptions),
        challenge: base64urlToBuffer(String(optionsJson.challenge)),
        user: {
            ...userObj,
            id: base64urlToBuffer(userObj.id),
        },
        excludeCredentials: decodeDescriptors(optionsJson.excludeCredentials),
    }
    const cred = await navigator.credentials.create({publicKey}) as PublicKeyCredential | null
    if (!cred) throw new Error('Passkey creation cancelled')
    const resp = cred.response as AuthenticatorAttestationResponse
    const transports = typeof resp.getTransports === 'function' ? resp.getTransports() : undefined
    return {
        id: cred.id,
        rawId: bufferToBase64url(cred.rawId),
        type: cred.type,
        authenticatorAttachment: cred.authenticatorAttachment ?? undefined,
        response: {
            clientDataJSON: bufferToBase64url(resp.clientDataJSON),
            attestationObject: bufferToBase64url(resp.attestationObject),
            ...(transports ? {transports} : {}),
        },
    }
}

export async function getPasskeyCredential(optionsJson: Record<string, unknown>): Promise<Record<string, unknown>> {
    const publicKey: PublicKeyCredentialRequestOptions = {
        ...(optionsJson as unknown as PublicKeyCredentialRequestOptions),
        challenge: base64urlToBuffer(String(optionsJson.challenge)),
        allowCredentials: decodeDescriptors(optionsJson.allowCredentials),
    }
    const cred = await navigator.credentials.get({publicKey}) as PublicKeyCredential | null
    if (!cred) throw new Error('Passkey sign-in cancelled')
    const resp = cred.response as AuthenticatorAssertionResponse
    return {
        id: cred.id,
        rawId: bufferToBase64url(cred.rawId),
        type: cred.type,
        authenticatorAttachment: cred.authenticatorAttachment ?? undefined,
        response: {
            clientDataJSON: bufferToBase64url(resp.clientDataJSON),
            authenticatorData: bufferToBase64url(resp.authenticatorData),
            signature: bufferToBase64url(resp.signature),
            ...(resp.userHandle ? {userHandle: bufferToBase64url(resp.userHandle)} : {}),
        },
    }
}
