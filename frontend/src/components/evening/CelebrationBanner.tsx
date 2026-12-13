import {useState} from 'react'
import {api} from '@/api/client.ts'
import {Button} from '@/components/ui/Button.tsx'
import {ChipSelect} from '@/components/ui/ChipSelect.tsx'
import {Deco} from '@/components/ui/Deco.tsx'
import {Field} from '@/components/ui/Field.tsx'
import {Sheet} from '@/components/ui/Sheet.tsx'
import {showToast} from '@/components/ui/Toast.tsx'
import {useT} from '@/i18n'
import type {CelebrationItem, DrinkRound, Evening} from '@/types.ts'
import {toastError} from '@/utils/error.ts'

function formatShortDay(c: CelebrationItem): string {
    return `${String(c.day).padStart(2, '0')}.${String(c.month).padStart(2, '0')}.`
}

export function formatCelebrationLine(
    c: CelebrationItem,
    t: ReturnType<typeof useT>,
    mode: 'today' | 'evening' | 'schedule',
): string {
    const dayStr = formatShortDay(c)
    if (c.kind === 'anniversary' && c.years != null) {
        if (c.is_today || mode === 'today') {
            return t('celebration.anniversaryToday')
                .replace('{name}', c.member_name)
                .replace('{years}', String(c.years))
        }
        return t('celebration.anniversaryDate')
            .replace('{name}', c.member_name)
            .replace('{years}', String(c.years))
            .replace('{date}', dayStr)
    }
    if (c.is_today || mode === 'today') {
        return t('celebration.birthdayToday').replace('{name}', c.member_name)
    }
    if (mode === 'schedule') {
        return t('celebration.birthdayUpcoming')
            .replace('{name}', c.member_name)
            .replace('{date}', dayStr)
    }
    return t('celebration.birthdayRecent')
        .replace('{name}', c.member_name)
        .replace('{date}', dayStr)
}

export function defaultCelebrationRoundVariety(c: CelebrationItem, t: ReturnType<typeof useT>): string {
    const key = c.kind === 'anniversary' ? 'celebration.anniversaryRoundVariety' : 'celebration.birthdayRoundVariety'
    return t(key).replace('{name}', c.member_name)
}

export function hasCelebrationRound(rounds: DrinkRound[] | undefined, c: CelebrationItem): boolean {
    if (!rounds?.length) return false
    const needle = c.member_name.toLowerCase()
    return rounds.some(r => {
        if (!r.variety) return false
        const v = r.variety.toLowerCase()
        return v.includes(needle) && (v.includes('geburtstag') || v.includes('birthday') || v.includes('jubil') || v.includes('anniversar'))
    })
}

export function ScheduleCelebrationNote({celebrations}: { celebrations?: CelebrationItem[] }) {
    const t = useT()
    if (!celebrations?.length) return null
    return (
        <div
            data-testid="schedule-celebrations"
            className="mt-2 rounded-lg border border-accent/30 bg-accent-tint/50 px-2.5 py-1.5 text-xs text-ink"
        >
            <div className="font-bold text-accent-fg">
                <Deco>🎂 </Deco>
                <span>{t('celebration.scheduleReminder')}</span>
            </div>
            <ul className="mt-0.5 space-y-0.5 text-ink">
                {celebrations.map(c => (
                    <li key={`${c.kind}-${c.member_id}-${c.date}`} className="flex items-center gap-1.5">
                        <Deco>{c.kind === 'anniversary' ? '🎉' : '🎂'}</Deco>
                        <span>{formatCelebrationLine(c, t, 'schedule')}</span>
                    </li>
                ))}
            </ul>
        </div>
    )
}

interface CelebrationBannerProps {
    celebrations?: CelebrationItem[]
    mode: 'today' | 'evening'
    evening?: Evening
    onRoundBooked?: () => void
}

export function CelebrationBanner({celebrations, mode, evening, onRoundBooked}: CelebrationBannerProps) {
    const t = useT()
    const [sheetOpen, setSheetOpen] = useState(false)
    if (!celebrations?.length) return null

    const hasBirthday = celebrations.some(c => c.kind === 'birthday')
    const hasAnniversary = celebrations.some(c => c.kind === 'anniversary')
    const bannerTitleKey = mode === 'evening'
        ? 'celebration.bannerTitleEvening'
        : hasBirthday && hasAnniversary
            ? 'celebration.bannerTitleToday'
            : hasBirthday
                ? 'celebration.bannerTitleBirthday'
                : 'celebration.bannerTitleAnniversary'
    const canBookRound = Boolean(evening && !evening.is_closed && evening.players.length > 0)
    const anyAlreadyBooked = Boolean(evening && celebrations.some(c => hasCelebrationRound(evening.drink_rounds, c)))

    return (
        <>
            <div
                data-testid="celebration-banner"
                role="region"
                aria-label={t(bannerTitleKey)}
                className="kce-card p-3 border border-accent/40 bg-accent-tint/60"
            >
                <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                        <div className="text-xs font-extrabold text-accent-fg flex items-center gap-1.5">
                            <Deco>{hasBirthday ? '🎂' : '🎉'}</Deco>
                            <span>{t(bannerTitleKey)}</span>
                        </div>
                        <ul className="mt-1 space-y-0.5">
                            {celebrations.map(c => (
                                <li key={`${c.kind}-${c.member_id}-${c.date}`} className="text-sm font-bold text-ink flex items-center gap-1.5">
                                    <Deco>{c.kind === 'anniversary' ? '🎉' : '🥳'}</Deco>
                                    <span>{formatCelebrationLine(c, t, mode)}</span>
                                </li>
                            ))}
                        </ul>
                        {anyAlreadyBooked && (
                            <p className="mt-1 text-xs font-semibold text-positive-fg">
                                <Deco>✓ </Deco>{t('celebration.roundAlreadyBooked')}
                            </p>
                        )}
                    </div>
                    {canBookRound && (
                        <Button
                            type="button"
                            variant="primary"
                            size="xs"
                            data-testid="celebration-round-btn"
                            onClick={() => setSheetOpen(true)}
                            className="flex-shrink-0"
                        >
                            <Deco>{hasBirthday ? '🎂 ' : '🎉 '}</Deco>
                            <span>{t(hasBirthday ? 'celebration.roundButton' : 'celebration.anniversaryRoundButton')}</span>
                        </Button>
                    )}
                </div>
            </div>

            {sheetOpen && evening && (
                <BirthdayRoundSheet
                    evening={evening}
                    celebrations={celebrations}
                    onClose={() => setSheetOpen(false)}
                    onBooked={() => {
                        setSheetOpen(false)
                        onRoundBooked?.()
                    }}
                />
            )}
        </>
    )
}

export function BirthdayRoundSheet({evening, celebrations, onClose, onBooked}: {
    evening: Evening
    celebrations: CelebrationItem[]
    onClose: () => void
    onBooked: () => void
}) {
    const t = useT()
    const [selectedIdx, setSelectedIdx] = useState(0)
    const activeCelebration = celebrations[selectedIdx] ?? celebrations[0]
    const [drinkType, setDrinkType] = useState<'beer' | 'shots'>('beer')
    const [variety, setVariety] = useState(() => defaultCelebrationRoundVariety(activeCelebration, t))
    const [participantIds, setParticipantIds] = useState<(number | string)[]>(() => evening.players.map(p => p.id))
    const [busy, setBusy] = useState(false)

    function selectCelebrant(idx: number) {
        setSelectedIdx(idx)
        const next = celebrations[idx]
        if (next) setVariety(defaultCelebrationRoundVariety(next, t))
    }

    async function book() {
        if (busy || participantIds.length === 0) return
        setBusy(true)
        try {
            const clientTimestamp = Math.max(
                Date.now(),
                ...evening.drink_rounds.map(r => r.client_timestamp + 1),
            )
            await api.addDrinkRound(evening.id, {
                drink_type: drinkType,
                variety: variety.trim() || defaultCelebrationRoundVariety(activeCelebration, t),
                participant_ids: participantIds.map(Number),
                client_timestamp: clientTimestamp,
            })
            showToast(t(activeCelebration.kind === 'anniversary' ? 'celebration.anniversaryRoundBooked' : 'celebration.roundBooked'))
            onBooked()
        } catch (e: unknown) {
            toastError(e)
        } finally {
            setBusy(false)
        }
    }

    const sheetTitleKey = activeCelebration.kind === 'anniversary' ? 'celebration.anniversaryRoundTitle' : 'celebration.roundTitle'

    return (
        <Sheet open onClose={onClose} title={t(sheetTitleKey)} onSubmit={book}>
            <div className="flex flex-col gap-3">
                {celebrations.length > 1 && (
                    <Field label={t('celebration.roundCelebrant')}>
                        <div className="flex flex-wrap gap-1.5">
                            {celebrations.map((c, idx) => (
                                <button
                                    key={`${c.kind}-${c.member_id}-${c.date}`}
                                    type="button"
                                    aria-pressed={idx === selectedIdx}
                                    onClick={() => selectCelebrant(idx)}
                                    className={`chip ${idx === selectedIdx ? 'active' : ''}`}
                                >
                                    <Deco>{c.kind === 'anniversary' ? '🎉 ' : '🎂 '}</Deco>
                                    {c.member_name}
                                </button>
                            ))}
                        </div>
                    </Field>
                )}

                <Field label={t('drinks.title')}>
                    <div className="kce-segment flex" role="group" aria-label={t('drinks.title')}>
                        {(['beer', 'shots'] as const).map(k => (
                            <button
                                key={k}
                                type="button"
                                aria-pressed={drinkType === k}
                                onClick={() => setDrinkType(k)}
                                className="flex-1 font-bold"
                            >
                                <Deco>{k === 'beer' ? '🍺 ' : '🥃 '}</Deco>
                                {t(k === 'beer' ? 'drinks.beer' : 'drinks.shots')}
                            </button>
                        ))}
                    </div>
                </Field>

                <Field label={t('celebration.roundVariety')}>
                    <input
                        className="kce-input"
                        value={variety}
                        onChange={e => setVariety(e.target.value)}
                    />
                </Field>

                <Field label={t('celebration.roundParticipants')}>
                    <ChipSelect
                        options={evening.players.map(p => ({id: p.id, label: p.nickname || p.name}))}
                        selected={participantIds}
                        onChange={setParticipantIds}
                        onSelectAll={() => setParticipantIds(evening.players.map(p => p.id))}
                        onSelectNone={() => setParticipantIds([])}
                    />
                </Field>

                <div className="flex gap-2 pt-1">
                    <Button type="button" variant="secondary" className="flex-1" onClick={onClose} disabled={busy}>
                        {t('action.cancel')}
                    </Button>
                    <Button type="submit" variant="primary" className="flex-1" disabled={busy || participantIds.length === 0}>
                        {busy ? t('action.saving') : t('capture.bookRound')}
                    </Button>
                </div>
            </div>
        </Sheet>
    )
}
