import {type ReactNode, useState} from 'react'
import {useQuery, useQueryClient} from '@tanstack/react-query'
import {ChevronRight, Send} from 'lucide-react'
import {api} from '@/api/client.ts'
import {useAiEnabled} from '@/hooks/useAiEnabled.ts'
import {useOnline} from '@/hooks/useOnline.ts'
import {useWrappedReleased} from '@/hooks/useWrapped.tsx'
import {useT} from '@/i18n'
import type {TranslationKey} from '@/i18n/de'
import {aiErrorKey} from '@/lib/aiErrors.ts'
import {euro as fe} from '@/lib/format.ts'
import {toastError} from '@/utils/error.ts'
import type {WrappedPrep as Prep, WrappedPrepMember, WrappedPrepTurn} from '@/types.ts'
import {Button} from '@/components/ui/Button.tsx'
import {ExpandableCard} from '@/components/ui/ExpandableCard.tsx'
import {Field} from '@/components/ui/Field.tsx'
import {Markdown} from '@/components/ui/Markdown.tsx'
import {Sheet} from '@/components/ui/Sheet.tsx'
import {SkeletonRows} from '@/components/ui/Skeleton.tsx'
import {StatTile} from '@/components/ui/StatTile.tsx'
import {showToast} from '@/components/ui/Toast.tsx'

const MESSAGE_MAX = 1500
const TEXT_MAX = 20000
const TURN_MAX = 4000
const STARTERS: TranslationKey[] = [
    'wrapped.prep.starter.funFacts', 'wrapped.prep.starter.surprises', 'wrapped.prep.starter.compare',
    'wrapped.prep.starter.titles', 'wrapped.prep.starter.draft',
]

/** Where whoever presents the year review prepares it, before the members get to see it. */
export function WrappedPrep({year}: {year: number}) {
    const t = useT()
    const [open, setOpen] = useState(false)
    return (
        <>
            <button type="button" onClick={() => setOpen(true)}
                    className="kce-card p-4 w-full flex items-center gap-3 text-left active:opacity-70 transition-opacity">
                <span className="text-3xl" aria-hidden="true">🎤</span>
                <span className="flex-1">
                    <span className="block text-sm font-bold text-ink">{t('wrapped.prep.title')} {year}</span>
                    <span className="block text-sm text-muted">{t('wrapped.prep.launchHint')}</span>
                </span>
                <ChevronRight size={16} strokeWidth={2} aria-hidden="true" className="text-accent-fg flex-shrink-0"/>
            </button>
            <Sheet open={open} onClose={() => setOpen(false)} title={`${t('wrapped.prep.title')} ${year}`}>
                <PrepContent year={year}/>
            </Sheet>
        </>
    )
}

function PrepContent({year}: {year: number}) {
    const t = useT()
    const {data, isLoading, isError} = useQuery({
        queryKey: ['wrapped-prep', year],
        queryFn: () => api.getWrappedPrep(year),
        gcTime: 0, // the manuscript may have changed on another device: load it anew each time
    })
    if (isLoading) return <SkeletonRows rows={5}/>
    if (isError || !data) return <p className="text-sm text-muted">{t('wrapped.prep.loadError')}</p>
    return (
        <div className="flex flex-col gap-4">
            <p className="text-sm text-muted">{t('wrapped.prep.hint')}</p>
            <Figures facts={data.facts}/>
            <Workshop year={year} initialText={data.text}/>
        </div>
    )
}

function Figures({facts}: {facts: Prep['facts']}) {
    const t = useT()
    const {club, previous_year: before} = facts
    const versus = (value: number | undefined, format: (v: number) => string = String) =>
        value === undefined ? '' : ` (${t('wrapped.prep.before')} ${format(value)})`
    const rows: [string, string][] = [
        [t('wrapped.club.card.games'), `${club.game_count}${versus(before?.game_count)}`],
        [t('wrapped.prep.penaltyCount'), `${club.penalty_count}${versus(before?.penalty_count)}`],
        ...(club.top_penalty_type ? [[t('wrapped.prep.topPenalty'), `${club.top_penalty_type.icon} ${club.top_penalty_type.name} (${club.top_penalty_type.count}×)`] as [string, string]] : []),
        [t('wrapped.prep.drinks'), `🍺 ${club.total_beers} · 🥃 ${club.total_shots}`],
        [t('wrapped.club.card.guests'), `${club.guest_count}${versus(before?.guest_count)}`],
        ...(club.president ? [[t('wrapped.prep.president'), club.president] as [string, string]] : []),
        ...(club.trip_destination ? [[t('wrapped.club.card.trip'), club.trip_destination] as [string, string]] : []),
    ]
    return (
        <div className="flex flex-col gap-2">
            <div className="grid grid-cols-3 gap-2">
                <StatTile value={String(club.evening_count)} label={t('stats.evenings')}/>
                <StatTile value={fe(club.penalty_total)} label={t('member.totalPenalties')}/>
                <StatTile value={String(club.avg_players).replace('.', ',')} label={t('wrapped.prep.avgPlayers')}/>
            </div>
            <ExpandableCard title={<Heading>{t('wrapped.prep.clubFigures')}</Heading>}>
                <dl className="text-sm flex flex-col gap-1">
                    {rows.map(([label, value]) => (
                        <div key={label} className="flex justify-between gap-3">
                            <dt className="text-muted">{label}</dt>
                            <dd className="text-ink text-right">{value}</dd>
                        </div>
                    ))}
                </dl>
            </ExpandableCard>
            <ExpandableCard title={<Heading>{t('wrapped.prep.members')} ({facts.members.length})</Heading>}>
                <ul className="flex flex-col gap-3">
                    {facts.members.map(m => <MemberFigures key={m.id} m={m}/>)}
                </ul>
            </ExpandableCard>
            <ExpandableCard title={<Heading>{t('stats.evenings')} ({facts.evenings.length})</Heading>}>
                <ul className="flex flex-col gap-3">
                    {facts.evenings.map((e, i) => (
                        <li key={i} className="text-sm">
                            <div className="flex justify-between gap-3 font-bold text-ink">
                                <span>{e.date.split('-').reverse().join('.')}{e.king && ` · 👑 ${e.king}`}</span>
                                <span>{fe(e.penalty_total)}</span>
                            </div>
                            <p className="text-muted">
                                {[
                                    `${e.player_count} ${t('wrapped.prep.players')}`,
                                    e.top_payer && `💸 ${e.top_payer.name} ${fe(e.top_payer.amount)}`,
                                    ...e.highlights.map(h => `✨ ${h}`),
                                ].filter(Boolean).join(' · ')}
                            </p>
                        </li>
                    ))}
                </ul>
            </ExpandableCard>
        </div>
    )
}

function Heading({children}: {children: ReactNode}) {
    return <span className="text-sm font-bold text-ink">{children}</span>
}

function MemberFigures({m}: {m: WrappedPrepMember}) {
    const t = useT()
    const details = [
        `📅 ${m.evenings_attended} (${m.attendance_pct} %)`,
        m.king_count > 0 && `👑 ${m.king_count}`,
        m.game_wins > 0 && `🏆 ${m.game_wins}`,
        m.total_beers > 0 && `🍺 ${m.total_beers}`,
        m.total_shots > 0 && `🥃 ${m.total_shots}`,
        !!m.prediction_hits && `🔮 ${m.prediction_hits}`,
        !!m.sticker_count && `🏷️ ${m.sticker_count}`,
        m.avg_pins !== null && `🎳 ⌀ ${String(m.avg_pins).replace('.', ',')}`,
        m.biggest_penalty && `💥 ${m.biggest_penalty.name} ${fe(m.biggest_penalty.amount)}`,
    ]
    return (
        <li className="text-sm">
            <div className="flex justify-between gap-3 font-bold text-ink">
                <span>{m.name}</span>
                <span>{fe(m.penalty_total)}</span>
            </div>
            <p className="text-muted">{m.title_icon} {t(`wrapped.title.${m.title_key}` as TranslationKey)}</p>
            <p className="text-muted">{details.filter(d => !!d).map(d => String(d).replace(/ /g, '\u00a0')).join(' · ')}</p>
        </li>
    )
}

/** The manuscript and the conversation that shapes it. */
function Workshop({year, initialText}: {year: number; initialText: string}) {
    const t = useT()
    const qc = useQueryClient()
    const online = useOnline()
    const released = useWrappedReleased()(year)
    const ai = useAiEnabled('recaps')
    const [text, setText] = useState(initialText)
    // The manuscript before Claude's last change
    const [before, setBefore] = useState<string | null>(null)
    const [editing, setEditing] = useState(false)
    const [turns, setTurns] = useState<WrappedPrepTurn[]>([])
    const [suggestions, setSuggestions] = useState<string[]>(() => STARTERS.map(k => t(k)))
    const [message, setMessage] = useState('')
    const [pending, setPending] = useState<string | null>(null)
    const [saving, setSaving] = useState(false)
    const busy = pending !== null || saving

    async function save(next: string): Promise<boolean> {
        setSaving(true)
        try {
            const r = await api.saveWrappedPrep(year, next)
            setText(r.text)
            return true
        } catch (e) {
            toastError(e)
            return false
        } finally {
            setSaving(false)
        }
    }

    async function ask(question: string) {
        const q = question.trim()
        if (!q || busy) return
        setPending(q)
        try {
            const r = await api.askWrappedPrep(year, {
                message: q, text, history: turns.map(x => ({...x, text: x.text.slice(0, TURN_MAX)})),
            })
            setTurns([...turns, {role: 'user', text: q}, {role: 'assistant', text: r.reply}])
            setSuggestions(r.suggestions)
            setMessage('')
            if (r.text !== null) {
                setBefore(text)
                setText(r.text)
                setEditing(false)
            }
        } catch (e) {
            const key = aiErrorKey(e)
            if (key) showToast(t(key), 'error')
            else toastError(e)
        } finally {
            setPending(null)
        }
    }

    async function post() {
        setSaving(true)
        try {
            await api.createAnnouncement({title: t('wrapped.prep.postTitle').replace('{y}', String(year)), text})
            await qc.invalidateQueries({queryKey: ['committee-announcements']})
            showToast(`${t('wrapped.prep.posted')} 📣`)
        } catch (e) {
            toastError(e)
        } finally {
            setSaving(false)
        }
    }

    async function copy() {
        try {
            await navigator.clipboard.writeText(text)
            showToast(t('ai.copied'))
        } catch (e) {
            toastError(e)
        }
    }

    return (
        <>
            <section className="flex flex-col gap-2">
                <Heading>{t('wrapped.prep.manuscript')}</Heading>
                {editing ? (
                    <textarea className="kce-input" rows={14} maxLength={TEXT_MAX} value={text} disabled={busy}
                              aria-label={t('wrapped.prep.manuscript')} onChange={e => setText(e.target.value)}/>
                ) : text ? (
                    <div className="kce-card p-4 text-sm"><Markdown text={text}/></div>
                ) : (
                    <p className="text-sm text-muted">{t(ai ? 'wrapped.prep.empty' : 'wrapped.prep.emptyNoAi')}</p>
                )}
                <div className="flex gap-2">
                    {editing ? (
                        <Button type="button" variant="primary" size="sm" className="flex-1 justify-center text-center" disabled={busy || !online}
                                onClick={async () => { if (await save(text)) { setEditing(false); setBefore(null) } }}>
                            {t('action.save')}
                        </Button>
                    ) : (
                        <Button type="button" size="sm" className="flex-1 justify-center text-center" disabled={busy} onClick={() => setEditing(true)}>
                            {t('action.edit')}
                        </Button>
                    )}
                    {before !== null && !editing && (
                        <Button type="button" size="sm" className="flex-1 justify-center text-center" disabled={busy || !online}
                                onClick={async () => { if (await save(before)) setBefore(null) }}>
                            {t('action.undo')}
                        </Button>
                    )}
                    {text && <Button type="button" size="sm" className="flex-1 justify-center text-center" onClick={copy}>{t('ai.copy')}</Button>}
                </div>
                {text && !editing && (released ? (
                    <Button type="button" variant="primary" block disabled={busy || !online} onClick={post}>
                        📣 {t('wrapped.prep.post')}
                    </Button>
                ) : (
                    <p className="text-xs text-muted">{t('wrapped.prep.postLater')}</p>
                ))}
            </section>

            {ai && (
                <section className="flex flex-col gap-2">
                    <Heading>{t('wrapped.prep.chat')}</Heading>
                    {turns.map((turn, i) => <Bubble key={i} turn={turn}/>)}
                    {pending !== null && <Bubble turn={{role: 'user', text: pending}}/>}
                    <p className="text-sm text-muted" role="status">{pending !== null && t('ai.search.thinking')}</p>
                    <div className="flex flex-wrap gap-2">
                        {suggestions.map(s => (
                            <button key={s} type="button" className="chip text-left" disabled={busy || !online}
                                    onClick={() => void ask(s)}>{s}</button>
                        ))}
                    </div>
                    <Field label={t('wrapped.prep.ask')} htmlFor="wrapped-prep-message">
                        <div className="flex gap-2 items-end">
                            <textarea id="wrapped-prep-message" className="kce-input flex-1" rows={2} maxLength={MESSAGE_MAX}
                                      value={message} onChange={e => setMessage(e.target.value)}
                                      placeholder={t('wrapped.prep.askPlaceholder')}/>
                            <Button type="button" variant="primary" aria-label={t('wrapped.prep.send')}
                                    disabled={busy || !online || !message.trim()} onClick={() => void ask(message)}>
                                <Send size={16} aria-hidden="true"/>
                            </Button>
                        </div>
                    </Field>
                    <p className="text-xs text-muted">{t('ai.search.disclaimer')}</p>
                </section>
            )}
        </>
    )
}

function Bubble({turn}: {turn: WrappedPrepTurn}) {
    return turn.role === 'user'
        ? <p className="self-end max-w-[85%] rounded-xl px-3 py-2 text-sm bg-accent-tint text-accent-tint-fg whitespace-pre-wrap">{turn.text}</p>
        : <div className="kce-card p-3 text-sm text-ink"><Markdown text={turn.text}/></div>
}
