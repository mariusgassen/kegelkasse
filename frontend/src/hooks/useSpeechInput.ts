import {useCallback, useEffect, useRef, useState} from 'react'

/** The parts of the Web Speech API used here; the TS DOM lib has no `SpeechRecognition`. */
interface RecognitionResult {
    readonly isFinal: boolean
    readonly length: number
    readonly [index: number]: {readonly transcript: string}
}
interface Recognition {
    lang: string
    interimResults: boolean
    maxAlternatives: number
    onresult: ((e: {readonly results: ArrayLike<RecognitionResult>}) => void) | null
    onerror: ((e: {readonly error: string}) => void) | null
    onend: (() => void) | null
    start(): void
    stop(): void
    abort(): void
}
type RecognitionConstructor = new () => Recognition

function recognitionConstructor(): RecognitionConstructor | undefined {
    if (typeof window === 'undefined') return undefined
    const w = window as Window & {SpeechRecognition?: RecognitionConstructor; webkitSpeechRecognition?: RecognitionConstructor}
    return w.SpeechRecognition ?? w.webkitSpeechRecognition
}

export type SpeechError = 'permission' | 'noSpeech' | 'network' | 'other'

const ERRORS: Record<string, SpeechError> = {
    'not-allowed': 'permission',
    'service-not-allowed': 'permission',
    'audio-capture': 'permission',
    'no-speech': 'noSpeech',
    network: 'network',
}

interface SpeechInputOptions {
    lang: string
    /** The readings of what was said, most likely first; called again as more is heard. */
    onReadings: (readings: string[]) => void
}

/** One sentence of speech at a time, recognised by the browser. */
export function useSpeechInput({lang, onReadings}: SpeechInputOptions) {
    const [listening, setListening] = useState(false)
    const [error, setError] = useState<SpeechError | null>(null)
    const recognitionRef = useRef<Recognition | null>(null)
    const onReadingsRef = useRef(onReadings)
    onReadingsRef.current = onReadings

    const start = useCallback(() => {
        const Constructor = recognitionConstructor()
        if (!Constructor) return
        recognitionRef.current?.abort()
        const recognition = new Constructor()
        recognitionRef.current = recognition
        // A replaced or closed recogniser may still report; it has no say any more
        const current = () => recognitionRef.current === recognition
        const end = () => {
            if (!current()) return
            recognitionRef.current = null
            setListening(false)
        }
        recognition.lang = lang
        recognition.interimResults = true
        recognition.maxAlternatives = 5
        recognition.onresult = e => {
            if (!current()) return
            const parts = Array.from(e.results)
            const said = parts.map(part => part[0].transcript.trim()).join(' ')
            // Alternatives cover one part each; only a sentence heard in one piece has whole readings
            const readings = parts.length === 1
                ? Array.from({length: parts[0].length}, (_, i) => parts[0][i].transcript.trim()) : [said]
            onReadingsRef.current(readings)
        }
        recognition.onerror = e => {
            if (current() && e.error !== 'aborted') setError(ERRORS[e.error] ?? 'other')
            end()
        }
        recognition.onend = end
        setError(null)
        try {
            recognition.start()
            setListening(true)
        } catch {
            setError('other')
            end()
        }
    }, [lang])

    /** Ends the sentence; what was heard so far is still evaluated. */
    const stop = useCallback(() => recognitionRef.current?.stop(), [])

    /** Stops listening and forgets what was heard, e.g. because the text is typed instead. */
    const cancel = useCallback(() => {
        const recognition = recognitionRef.current
        recognitionRef.current = null
        recognition?.abort()
        setListening(false)
    }, [])

    useEffect(() => cancel, [cancel])

    return {supported: recognitionConstructor() !== undefined, listening, error, start, stop, cancel}
}
