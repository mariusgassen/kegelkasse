import type {ReactNode} from 'react'
import {useT} from '@/i18n'
import type {TranslationKey} from '@/i18n/de'
import {euro as fe} from '@/lib/format.ts'
import {pastHolderLabel} from '@/lib/pins.ts'
import {formatMemberships} from '@/lib/membership.ts'
import type {WrappedPenaltyType, WrappedPrep as Prep, WrappedPrepEvening, WrappedPrepMember} from '@/types.ts'
import {ExpandableCard} from '@/components/ui/ExpandableCard.tsx'
import {StatTile} from '@/components/ui/StatTile.tsx'

type Row = [label: string, value: string]

const day = (iso: string) => iso.split('-').reverse().join('.')
/** A guest pays less than was booked once the cap applies. */
const useGuestAmount = () => {
    const t = useT()
    return (booked: number, pays = booked) =>
        pays < booked ? `${fe(pays)} (${t('wrapped.prep.booked')} ${fe(booked)})` : fe(booked)
}
const penaltyRow = (p: WrappedPenaltyType): Row => [`${p.name} (${p.count}×)`, fe(p.amount)]

/** The year in detail: everything Claude gets to see is here to look up as well. */
export function PrepFigures({facts}: {facts: Prep['facts']}) {
    const t = useT()
    const paid = useGuestAmount()
    const {club, previous_year: before, treasury, guests, trips, pins, polls} = facts
    const versus = (value: number | undefined, format: (v: number) => string = String) =>
        value === undefined ? '' : ` (${t('wrapped.prep.before')} ${format(value)})`
    const clubRows: Row[] = [
        [t('wrapped.club.card.games'), `${club.game_count}${versus(before?.game_count)}`],
        [t('wrapped.prep.penaltyCount'), `${club.penalty_count}${versus(before?.penalty_count)}`],
        [t('wrapped.prep.absences'), `${club.absence_count} · ${fe(club.absence_total)}`],
        ...(club.guest_cap !== null ? [
            [t('wrapped.prep.guestCap'), fe(club.guest_cap)],
            [t('wrapped.prep.guestsWaived'), fe(club.guests_waived)],
            [t('wrapped.prep.paysTotal'), fe(club.pays_total)],
            [t('wrapped.prep.absenceExtra'), fe(club.absence_extra)],
        ] as Row[] : []),
        [t('wrapped.prep.drinks'), `🍺 ${club.total_beers} · 🥃 ${club.total_shots}`],
        ...(club.throw_count ? [[t('wrapped.prep.throws'), String(club.throw_count)] as Row] : []),
        ...(club.prediction_tips != null ? [[t('wrapped.prep.tips'), String(club.prediction_tips)] as Row] : []),
        ...(club.president ? [[t('wrapped.prep.president'), club.president] as Row] : []),
    ]
    const categoryLabel = (c: string) => c === 'uncategorised'
        ? t('wrapped.prep.uncategorised') : t(`treasury.category.${c}` as TranslationKey)
    const treasuryRows: Row[] = [
        [t('audit.opening'), fe(treasury.opening_cash)],
        [t('audit.deposits'), fe(treasury.deposits)],
        ...(treasury.payouts ? [[t('audit.payouts'), fe(-treasury.payouts)] as Row] : []),
        ...(treasury.other_income ? [[t('audit.otherIncome'), fe(treasury.other_income)] as Row] : []),
        ...treasury.expenses_by_category.map((c): Row => [`${t('audit.expenses')}: ${categoryLabel(c.category)}`, fe(-c.amount)]),
        [t('audit.closing'), fe(treasury.closing_cash)],
        [t('wrapped.prep.openNow'), fe(treasury.open_now)],
    ]
    return (
        <div className="flex flex-col gap-2">
            {new Set(Object.values(facts.sums)).size > 1 && (
                <p className="text-sm text-danger-fg" role="alert">⚠️ {t('wrapped.prep.sumsMismatch')}</p>
            )}
            <div className="grid grid-cols-3 gap-2">
                <StatTile value={String(club.evening_count)} label={t('stats.evenings')}/>
                <StatTile value={fe(club.penalty_total)} label={t('member.totalPenalties')}/>
                <StatTile value={String(club.avg_players).replace('.', ',')} label={t('wrapped.prep.avgPlayers')}/>
            </div>
            <Section title={t('wrapped.prep.clubFigures')}><Rows rows={clubRows}/></Section>
            {club.penalties_by_type.length > 0 && (
                <Section title={t('wrapped.prep.penaltyTypes')}><Rows rows={club.penalties_by_type.map(penaltyRow)}/></Section>
            )}
            <Section title={`${t('wrapped.prep.members')} (${facts.members.length})`}>
                <ul className="flex flex-col gap-4">
                    {facts.members.map(m => <MemberFigures key={m.id} m={m}/>)}
                </ul>
            </Section>
            {guests.length > 0 && (
                <Section title={`${t('wrapped.prep.guests')} (${guests.length})`}>
                    <Rows rows={guests.map(g => [`${g.name} · ${g.evenings.map(day).join(', ')}`, paid(g.penalty_total, g.pays_total)])}/>
                </Section>
            )}
            <Section title={`${t('stats.evenings')} (${facts.evenings.length})`}>
                <ul className="flex flex-col gap-4">
                    {facts.evenings.map((e, i) => <EveningFigures key={i} e={e}/>)}
                </ul>
            </Section>
            <Section title={t('wrapped.prep.treasury')}><Rows rows={treasuryRows}/></Section>
            {trips.map((trip, i) => (
                <Section key={i} title={`${t('wrapped.club.card.trip')}: ${trip.destination}`}>
                    <p className="text-sm text-muted">{trip.participants.join(', ') || '–'}</p>
                </Section>
            ))}
            {pins.length > 0 && (
                <Section title={`${t('pin.title')} (${pins.length})`}>
                    <ul className="flex flex-col gap-4">
                        {pins.map((p, i) => (
                            <li key={i} className="text-sm">
                                <Rows rows={[[`${p.icon} ${p.name}`, p.holder
                                    ? `${p.holder}${p.since ? ` (${t('wrapped.prep.since').replace('{date}', day(p.since))})` : ''}` : t('wrapped.prep.noHolder')]]}/>
                                {p.description && <p className="text-muted">{p.description}</p>}
                                {p.past_holders.length > 0 && (
                                    <p className="text-muted">{t('pin.pastHolders')}: {p.past_holders.map(h => pastHolderLabel(h, t)).join(', ')}</p>
                                )}
                            </li>
                        ))}
                    </ul>
                </Section>
            )}
            {polls.length > 0 && (
                <Section title={`${t('wrapped.prep.polls')} (${polls.length})`}>
                    <ul className="flex flex-col gap-4">
                        {polls.map((p, i) => (
                            <li key={i} className="text-sm">
                                <p className="font-bold text-ink">{p.question}</p>
                                <Rows rows={Object.entries(p.results).map(([option, votes]) => [option, String(votes)])}/>
                            </li>
                        ))}
                    </ul>
                </Section>
            )}
        </div>
    )
}

function Section({title, children}: {title: string; children: ReactNode}) {
    return <ExpandableCard title={<span className="text-sm font-bold text-ink">{title}</span>}>{children}</ExpandableCard>
}

function Rows({rows}: {rows: Row[]}) {
    return (
        <dl className="flex flex-col gap-1 text-sm">
            {rows.map(([label, value], i) => (
                <div key={i} className="flex justify-between gap-3">
                    <dt className="min-w-0 text-muted">{label}</dt>
                    <dd className="flex-shrink-0 text-right text-ink">{value}</dd>
                </div>
            ))}
        </dl>
    )
}

/** Name and amount on the first line, whatever else there is below. */
function Entry({name, amount, children}: {name: string; amount: number; children: ReactNode}) {
    return (
        <li className="text-sm">
            <div className="flex justify-between gap-3 font-bold text-ink">
                <span>{name}</span>
                <span>{fe(amount)}</span>
            </div>
            {children}
        </li>
    )
}

function EveningFigures({e}: {e: WrappedPrepEvening}) {
    const t = useT()
    const paid = useGuestAmount()
    const lines = [
        [e.venue, e.trip && `🚌 ${e.trip}`, `${e.player_count} ${t('wrapped.prep.players')}`].filter(Boolean).join(' · '),
        e.only_sums && `⚠️ ${t('wrapped.prep.onlySums')}`,
        e.correction_total !== 0 && `📄 ${t('wrapped.prep.corrections')} ${fe(e.correction_total)}`,
        e.players.map(p => `${p.name}${p.guest ? ` (${t('wrapped.prep.guest')})` : ''} ${paid(p.penalties, p.pays)}`).join(', '),
        e.absences.length > 0 && `🏠 ${e.absences.map(a => `${a.name} ${fe(a.amount)}`).join(', ')}`,
        ...e.games.map(g => `🏆 ${g.name}: ${g.team ? `${g.team} (${g.winners.join(', ')})` : g.winners.join(', ') || '–'}`),
        e.tips.length > 0 && `🔮 ${e.tips.map(tip => `${tip.name} → ${tip.tip}${tip.hit ? ' ✓' : ''}`).join(', ')}`,
        ...e.highlights.map(h => `✨ ${h}`),
    ]
    return (
        <Entry name={`${day(e.date)}${e.king ? ` · 👑 ${e.king}` : ''}`} amount={e.penalty_total}>
            {lines.map((line, i) => line && <p key={i} className="text-muted">{line}</p>)}
        </Entry>
    )
}

function MemberFigures({m}: {m: WrappedPrepMember}) {
    const t = useT()
    const status = [
        m.status === 'former' && t('wrapped.prep.left'),
        formatMemberships(m.memberships, t('wrapped.prep.joined'), t('member.membershipUntil')),
    ].filter(Boolean).join(' · ')
    const details = [
        `📅 ${m.evenings_attended} (${m.attendance_pct} %)`,
        m.king_count > 0 && `👑 ${m.king_count}`,
        m.game_wins > 0 && `🏆 ${m.game_wins}`,
        m.total_beers > 0 && `🍺 ${m.total_beers}`,
        m.total_shots > 0 && `🥃 ${m.total_shots}`,
        !!m.prediction_hits && `🔮 ${m.prediction_hits}`,
        !!m.sticker_count && `🏷️ ${m.sticker_count}`,
        m.avg_pins !== null && `🎳 ⌀ ${String(m.avg_pins).replace('.', ',')}`,
    ]
    const penalties = [
        ...m.penalties_by_type.map(penaltyRow),
        ...(m.absence_count > 0 ? [[`${t('wrapped.prep.absences')} (${m.absence_count}×)`, fe(m.absence_total)] as Row] : []),
    ]
    return (
        <Entry name={m.name} amount={m.penalty_total}>
            <p className="text-muted">{m.title_icon} {t(`wrapped.title.${m.title_key}` as TranslationKey)}</p>
            {status && <p className="text-muted">{status}</p>}
            <p className="text-muted">{details.filter(d => !!d).map(d => String(d).replace(/ /g, '\u00a0')).join(' · ')}</p>
            {penalties.length > 0 && <div className="mt-1 border-l-2 border-line pl-3"><Rows rows={penalties}/></div>}
        </Entry>
    )
}
