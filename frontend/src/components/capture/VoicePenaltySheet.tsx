import {useEffect, useState} from 'react'
import {Mic, Square, X} from 'lucide-react'
import {useT} from '@/i18n'
import {useSpeechInput} from '@/hooks/useSpeechInput.ts'
import {bestVoiceReading, parseVoicePenalties, voiceBookings, type VoiceEntry} from '@/lib/voicePenalty.ts'
import type {Booking} from '@/lib/capture.ts'
import {useAppStore} from '@/store/app.ts'
import {Button} from '@/components/ui/Button.tsx'
import {Field} from '@/components/ui/Field.tsx'
import {Sheet} from '@/components/ui/Sheet.tsx'
import type {EveningPlayer, PenaltyType} from '@/types.ts'

interface VoicePenaltySheetProps {
    players: EveningPlayer[]
    penaltyTypes: PenaltyType[]
    displayName: (p: EveningPlayer) => string
    isMe: (p: EveningPlayer) => boolean
    money: (amount: number) => string
    onClose: () => void
    onBook: (bookings: Booking[]) => void
}

const keyOf = (e: VoiceEntry) => `${e.playerIds.join(',')}-${e.penaltyTypeId}-${e.count}`

/**
 * Say (or type) who gets which penalty. Unlike a tap, a sentence can be misheard, so what was
 * understood is listed first and booked with one button.
 */
export function VoicePenaltySheet({
    players, penaltyTypes, displayName, isMe, money, onClose, onBook,
}: VoicePenaltySheetProps) {
    const t = useT()
    const locale = useAppStore(s => s.user?.preferred_locale)
    const regularMembers = useAppStore(s => s.regularMembers)
    const [text, setText] = useState('')
    const [removed, setRemoved] = useState<string[]>([])

    const vocabulary = {
        players: players.map(p => {
            const member = regularMembers.find(m => m.id === p.regular_member_id)
            const names = [p.name, member?.name, member?.nickname].filter((n): n is string => !!n)
            return {id: p.id, name: displayName(p), aliases: [...new Set(names)]}
        }),
        types: penaltyTypes,
        meId: players.find(isMe)?.id,
    }
    const change = (value: string) => {
        setText(value)
        setRemoved([])
    }
    const {supported, listening, error, start, stop, cancel} = useSpeechInput({
        lang: locale === 'en' ? 'en-GB' : 'de-DE',
        onReadings: readings => change(bestVoiceReading(readings, vocabulary)),
    })
    // Opened by a tap on the microphone: listen right away
    useEffect(() => { start() }, [start])

    const {entries, unknown} = parseVoicePenalties(text, vocabulary)
    const kept = entries.map((entry, i) => ({entry, key: `${i}-${keyOf(entry)}`})).filter(e => !removed.includes(e.key))
    const typeOf = (id: number) => penaltyTypes.find(pt => pt.id === id)
    const namesOf = (ids: number[]) => ids.length === players.length && ids.length > 3
        ? t('action.all')
        : ids.map(id => players.find(p => p.id === id)).map(p => p ? displayName(p) : '?').join(', ')
    const valueOf = (e: VoiceEntry) => (typeOf(e.penaltyTypeId)?.default_amount ?? 0) * e.count * e.playerIds.length
    const total = kept.reduce((sum, {entry}) => sum + valueOf(entry), 0)
    const example = penaltyTypes.length > 0 && players.length > 0
        ? t('voice.exampleFor').replace('{penalty}', () => penaltyTypes[0].name)
            .replace('{name}', () => displayName(players[players.length - 1]))
        : null

    const book = () => {
        if (!kept.length || listening) return
        onBook(voiceBookings(kept.map(e => e.entry)))
        onClose()
    }

    return (
        <Sheet open onClose={onClose} title={t('voice.title')} onSubmit={book}>
            <div className="flex flex-col gap-3">
                {supported ? (
                    <Button type="button" variant={listening || !text ? 'primary' : 'secondary'} block className="!min-h-14"
                            onClick={listening ? stop : start}>
                        {listening
                            ? <Square size={18} strokeWidth={2} aria-hidden="true"/>
                            : <Mic size={20} strokeWidth={2} aria-hidden="true"/>}
                        {t(listening ? 'voice.stop' : text ? 'voice.again' : 'voice.start')}
                    </Button>
                ) : <p className="text-sm text-muted">{t('voice.unsupported')}</p>}

                <p role="status" className="text-sm text-muted empty:hidden">
                    {listening ? t('voice.listening') : error ? t(`voice.error.${error}`) : null}
                </p>

                <Field label={t('voice.text')}>
                    <textarea rows={2} className="kce-input resize-none" value={text}
                              onChange={e => { cancel(); change(e.target.value) }}/>
                </Field>
                {!text && example && (
                    <p className="text-sm text-muted">{t('voice.example').replace('{example}', () => example)}</p>
                )}

                {kept.length > 0 && (
                    <ul aria-label={t('capture.penalties')}>
                        {kept.map(({entry, key}) => {
                            const type = typeOf(entry.penaltyTypeId)
                            return (
                                <li key={key} className="flex min-h-14 items-center gap-3 border-b border-line/70">
                                    <span aria-hidden="true" className="text-xl">{type?.icon}</span>
                                    <span className="min-w-0 flex-1">
                                        <span className="block font-bold">{namesOf(entry.playerIds)}</span>
                                        <span className="block text-sm text-muted">
                                            {type?.name}{entry.count > 1 ? ` ×${entry.count}` : ''}
                                        </span>
                                    </span>
                                    <span className="font-extrabold">{money(valueOf(entry))}</span>
                                    <button type="button" onClick={() => setRemoved(keys => [...keys, key])}
                                            aria-label={`${t('capture.remove')}: ${type?.name} (${namesOf(entry.playerIds)})`}
                                            className="grid h-11 w-11 flex-shrink-0 place-items-center rounded-lg text-muted">
                                        <X size={18} strokeWidth={2} aria-hidden="true"/>
                                    </button>
                                </li>
                            )
                        })}
                    </ul>
                )}
                {!listening && text && entries.length === 0 && (
                    <p className="text-sm text-muted">{t('voice.nothing')}</p>
                )}
                {!listening && unknown.length > 0 && (
                    <p className="text-sm text-danger-fg" role="alert">{t('voice.unknown')}: {unknown.join(', ')}</p>
                )}
                {!listening && kept.length > 0 && (
                    <Button type="submit" variant="primary" block>{t('voice.book')} · {money(total)}</Button>
                )}
            </div>
        </Sheet>
    )
}
