import {Plus} from 'lucide-react'
import {Button} from '@/components/ui/Button.tsx'

interface AddButtonProps {
    /** What gets created, e.g. "Mitglied". The accessible name when only the plus shows. */
    label: string
    onClick: () => void
    disabled?: boolean
    /** Just the plus, for the spot beside a search field. */
    iconOnly?: boolean
    className?: string
    'data-testid'?: string
}

/** The one "create something new" button: same size and look wherever a list can grow. */
export function AddButton({label, onClick, disabled, iconOnly, className = '', ...rest}: AddButtonProps) {
    return (
        <Button type="button" variant="primary" disabled={disabled} onClick={onClick}
                className={`kce-add ${iconOnly ? 'kce-add-icon' : ''} ${className}`}
                aria-label={iconOnly ? label : undefined} data-testid={rest['data-testid']}>
            <Plus size={18} strokeWidth={2.5} aria-hidden="true"/>
            {!iconOnly && <span>{label}</span>}
        </Button>
    )
}
