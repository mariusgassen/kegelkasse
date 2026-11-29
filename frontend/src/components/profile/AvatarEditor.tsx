import {useRef, useState} from 'react'
import {Pencil} from 'lucide-react'
import {api} from '@/api/client'
import {useAppStore} from '@/store/app'
import {useT} from '@/i18n'
import {showToast} from '@/components/ui/Toast'
import {useUiDesign} from '@/lib/design'

function resizeToBase64(file: File, size = 256): Promise<string> {
    return new Promise(resolve => {
        const img = new Image()
        const url = URL.createObjectURL(file)
        img.onload = () => {
            const canvas = document.createElement('canvas')
            canvas.width = size;
            canvas.height = size
            const ctx = canvas.getContext('2d')!
            const min = Math.min(img.width, img.height)
            const x = (img.width - min) / 2
            const y = (img.height - min) / 2
            ctx.drawImage(img, x, y, min, min, 0, 0, size, size)
            URL.revokeObjectURL(url)
            resolve(canvas.toDataURL('image/jpeg', 0.85))
        }
        img.src = url
    })
}

/** Who is signed in: the picture (tap to change it) and the names. */
export function AvatarEditor() {
    const t = useT()
    const isNew = useUiDesign() === 'new'
    const {user, setUser, regularMembers} = useAppStore()
    const fileRef = useRef<HTMLInputElement>(null)
    const [loading, setLoading] = useState(false)

    const linkedMember = regularMembers.find(m => m.id === user?.regular_member_id)
    const displayName = linkedMember?.nickname || user?.name || '?'
    const initials = displayName[0].toUpperCase()

    async function change(e: React.ChangeEvent<HTMLInputElement>) {
        const file = e.target.files?.[0]
        if (!file) return
        setLoading(true)
        try {
            const base64 = await resizeToBase64(file)
            const updated = await api.updateAvatar(base64)
            setUser(updated)
        } catch {
            showToast(t('profile.uploadError'))
        } finally {
            setLoading(false)
            e.target.value = ''
        }
    }

    async function remove() {
        const updated = await api.updateAvatar(null)
        setUser(updated)
    }

    return (
        <div className={isNew ? 'flex items-center gap-4 pb-2' : 'flex flex-col items-center gap-2 mb-2'}>
            <div className="relative flex-shrink-0">
                <button
                    type="button"
                    aria-label={t('profile.avatarChange')}
                    className="w-20 h-20 rounded-full overflow-hidden flex items-center justify-center font-display font-bold text-2xl text-on-accent flex-shrink-0 active:opacity-80 transition-opacity"
                    style={{background: user?.avatar ? 'transparent' : 'linear-gradient(135deg,var(--accent-shade),var(--accent))'}}
                    onClick={() => fileRef.current?.click()}
                    disabled={loading}>
                    {user?.avatar
                        ? <img src={user.avatar} alt="" className="w-full h-full object-cover"/>
                        : loading ? <span className="text-base animate-spin">⟳</span> : initials
                    }
                </button>
                {isNew ? (
                    // Only a mark: the picture itself is the button
                    <span aria-hidden="true"
                          className="pointer-events-none absolute -bottom-0.5 -right-0.5 grid w-7 h-7 place-items-center rounded-full border border-line bg-surface text-ink">
                        <Pencil size={14} strokeWidth={2}/>
                    </span>
                ) : (
                    <button
                        type="button"
                        aria-label={t('profile.avatarChange')}
                        className="absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-full flex items-center justify-center text-xs"
                        style={{background: 'var(--accent)', color: 'var(--on-accent)'}}
                        onClick={() => fileRef.current?.click()}>
                        ✏️
                    </button>
                )}
            </div>
            <div className={isNew ? 'min-w-0' : 'text-center'}>
                <div className={`font-display font-bold text-ink ${isNew ? 'truncate text-xl' : ''}`}>{displayName}</div>
                {linkedMember?.nickname && <div className="text-xs text-muted">{user?.name}</div>}
                {user?.username && <div className="text-xs text-muted">@{user.username}</div>}
                {isNew && user?.avatar && (
                    <button type="button" className="kce-hit mt-1 text-sm font-bold text-accent-fg" onClick={remove}>
                        {t('profile.removeAvatar')}
                    </button>
                )}
            </div>
            {!isNew && user?.avatar && (
                <button type="button" className="text-xs text-muted" onClick={remove}>
                    {t('profile.removeAvatar')}
                </button>
            )}
            <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={change}/>
        </div>
    )
}
