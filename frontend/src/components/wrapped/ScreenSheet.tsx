import {useClub} from '@/hooks/useClub.ts'
import {useT} from '@/i18n'
import {Sheet} from '@/components/ui/Sheet.tsx'
import {ScoreboardLink} from '@/components/club/ScoreboardLink.tsx'
import {SkeletonRows} from '@/components/ui/Skeleton.tsx'

/** How a tablet or TV becomes the screen for the slides. */
export function ScreenSheet({onClose}: {onClose: () => void}) {
    const t = useT()
    const {data: club, isError} = useClub()
    const token = club?.settings?.scoreboard_token
    return (
        <Sheet open onClose={onClose} title={t('presentation.screen')}>
            <p className="mb-3 text-sm text-muted">{t('presentation.screenHint')}</p>
            {token ? <ScoreboardLink token={token} qr/>
                : isError || club ? <p className="text-sm text-danger-fg">{t('error.generic')}</p> : <SkeletonRows rows={3}/>}
        </Sheet>
    )
}
