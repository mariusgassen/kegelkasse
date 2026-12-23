import {beforeEach, describe, expect, it, vi} from 'vitest'
import {fireEvent, render, screen, waitFor} from '@testing-library/react'
import React from 'react'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'

vi.mock('@/i18n', () => ({useT: () => (key: string) => key}))
const setTab = vi.fn()
vi.mock('@/hooks/usePage.ts', () => ({useHashTab: vi.fn(() => ['clubs', setTab])}))
let user: unknown = null
const setUser = vi.fn()
vi.mock('@/store/app.ts', () => ({
    useAppStore: (sel: (s: unknown) => unknown) => sel({user, setUser}),
    isSuperadmin: (u: {role?: string; roles?: string[]} | null) => u?.role === 'superadmin' || !!u?.roles?.includes('superadmin'),
}))
vi.mock('@/api/client.ts', () => ({
    authState: {setToken: vi.fn()},
    api: {
        listAllClubs: vi.fn(), createClub: vi.fn(), updateClub: vi.fn(), deleteClub: vi.fn(), switchClub: vi.fn(),
        listBackups: vi.fn(), createBackup: vi.fn(), deleteBackup: vi.fn(), downloadDatabase: vi.fn(),
    },
}))
vi.mock('@/utils/error.ts', () => ({toastError: vi.fn()}))
vi.mock('@/components/ui/Toast.tsx', () => ({showToast: vi.fn()}))
vi.mock('@/components/ui/OfflineNotice.tsx', () => ({OfflineNotice: () => null}))
vi.mock('@/components/superadmin/SuperadminRolesManager', () => ({SuperadminRolesManager: () => <div>roles-manager</div>}))
vi.mock('@/components/ui/Sheet.tsx', () => ({
    Sheet: ({open, children, title, onClose, onSubmit}: any) => open ? (
        <div data-testid="sheet">
            <div data-testid="sheet-title">{title}</div>
            <button onClick={onClose}>close-sheet</button>
            {onSubmit && <button onClick={onSubmit}>submit-sheet</button>}
            {children}
        </div>
    ) : null,
}))

const CLUBS = [
    {id: 1, name: 'Eigener Club', slug: 'eigener', is_active: true, member_count: 12},
    {id: 2, name: 'Zweiter Club', slug: 'zweiter', is_active: false, member_count: 3},
]
const STANZA = {
    name: 'db', status: {code: 0, message: 'ok'}, archive: [{id: 'a', min: 'abc00000001', max: 'def99999999'}],
    backup: [{label: '20260321-020000F', type: 'full', timestamp: {start: 1742515200, stop: 1742515800},
        info: {size: 1048576, delta: 1, repository: {size: 204800, delta: 1}}, archive: {start: 'a', stop: 'b'}, error: false}],
}

async function open(tab = 'clubs', role = 'superadmin') {
    user = {id: 1, role}
    const {useHashTab} = await import('@/hooks/usePage.ts')
    vi.mocked(useHashTab).mockReturnValue([tab, setTab] as any)
    const {OperatorPage} = await import('../OperatorPage')
    const qc = new QueryClient({defaultOptions: {queries: {retry: false}, mutations: {retry: false}}})
    render(<QueryClientProvider client={qc}><OperatorPage/></QueryClientProvider>)
    const {api} = await import('@/api/client.ts')
    return api
}

beforeEach(async () => {
    vi.clearAllMocks()
    const {api} = await import('@/api/client.ts')
    vi.mocked(api.listAllClubs).mockResolvedValue(CLUBS as any)
    vi.mocked(api.listBackups).mockResolvedValue({info: [STANZA], config: null} as any)
})

const button = (name: string | RegExp) => screen.getByRole('button', {name})
async function menu(of: string, action: string) {
    const triggers = await screen.findAllByRole('button', {name: /^action\.more/})
    const index = of === 'second' ? 1 : 0
    fireEvent.click(triggers[index])
    fireEvent.click(screen.getByText(action))
}

describe('OperatorPage', () => {
    it('is for the operator only and asks nothing of the server otherwise', async () => {
        const api = await open('clubs', 'admin')
        expect(screen.getByText('operator.only')).toBeInTheDocument()
        expect(api.listAllClubs).not.toHaveBeenCalled()
        expect(screen.queryByText('club.tab.backups')).not.toBeInTheDocument()
    })

    it('says why the clubs cannot be listed', async () => {
        const {api} = await import('@/api/client.ts')
        vi.mocked(api.listAllClubs).mockRejectedValue(new Error('Server weg'))
        await open()
        expect(await screen.findByRole('alert')).toHaveTextContent('Server weg')
    })

    it('has the three areas as tabs', async () => {
        await open()
        fireEvent.click(button('operator.tab.roles'))
        expect(setTab).toHaveBeenCalledWith('roles')
        expect(button('club.tab.backups')).toBeInTheDocument()
    })

    it('shows the global roles', async () => {
        await open('roles')
        expect(screen.getByText('roles-manager')).toBeInTheDocument()
    })
})

describe('OperatorPage — clubs', () => {
    it('creates a club from a sheet opened by the add button', async () => {
        const api = await open()
        vi.mocked(api.createClub).mockResolvedValue({} as any)
        expect(screen.queryByPlaceholderText('superadmin.clubs.namePlaceholder')).not.toBeInTheDocument()
        fireEvent.click(button('superadmin.clubs.create'))
        fireEvent.change(screen.getByPlaceholderText('superadmin.clubs.namePlaceholder'), {target: {value: ' Neu '}})
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => expect(api.createClub).toHaveBeenCalledWith('Neu'))
        await waitFor(() => expect(screen.queryByTestId('sheet')).not.toBeInTheDocument())
    })

    it('keeps the sheet open and says why when creating fails', async () => {
        const api = await open()
        const {toastError} = await import('@/utils/error.ts')
        vi.mocked(api.createClub).mockRejectedValue(new Error('taken'))
        fireEvent.click(button('superadmin.clubs.create'))
        fireEvent.change(screen.getByPlaceholderText('superadmin.clubs.namePlaceholder'), {target: {value: 'Neu'}})
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => expect(toastError).toHaveBeenCalled())
        expect(screen.getByTestId('sheet')).toBeInTheDocument()
    })

    it('switches into another club only', async () => {
        const api = await open()
        vi.mocked(api.switchClub).mockResolvedValue({access_token: 't', user: {}} as any)
        await screen.findByText('Zweiter Club')
        expect(screen.getAllByRole('button', {name: 'superadmin.clubs.switch'})).toHaveLength(1)
        fireEvent.click(button('superadmin.clubs.switch'))
        await waitFor(() => expect(api.switchClub).toHaveBeenCalledWith(2))
    })

    it('renames a club', async () => {
        const api = await open()
        vi.mocked(api.updateClub).mockResolvedValue({} as any)
        await menu('first', 'superadmin.clubs.edit')
        fireEvent.change(screen.getByDisplayValue('Eigener Club'), {target: {value: 'Umbenannt'}})
        fireEvent.change(screen.getByDisplayValue('eigener'), {target: {value: 'Um Benannt!'}})
        fireEvent.click(screen.getByText('submit-sheet'))
        await waitFor(() => expect(api.updateClub).toHaveBeenCalledWith(1, {name: 'Umbenannt', slug: 'umbenannt'}))
    })

    it('deletes only once however often the button is tapped', async () => {
        const api = await open()
        vi.mocked(api.deleteClub).mockReturnValue(new Promise(() => {}) as any)
        await menu('second', 'superadmin.clubs.delete')
        fireEvent.click(button('action.confirmDelete'))
        fireEvent.click(button('action.confirmDelete'))
        expect(api.deleteClub).toHaveBeenCalledTimes(1)
    })

    it('never offers deleting the club one is in', async () => {
        await open()
        const triggers = await screen.findAllByRole('button', {name: /^action\.more/})
        fireEvent.click(triggers[0])
        expect(screen.queryByText('superadmin.clubs.delete')).not.toBeInTheDocument()
    })

    it('deletes another club only after asking', async () => {
        const api = await open()
        vi.mocked(api.deleteClub).mockResolvedValue(undefined as any)
        await menu('second', 'superadmin.clubs.delete')
        expect(screen.getByText('superadmin.clubs.deleteConfirm')).toBeInTheDocument()
        expect(api.deleteClub).not.toHaveBeenCalled()
        fireEvent.click(button('action.confirmDelete'))
        await waitFor(() => expect(api.deleteClub).toHaveBeenCalledWith(2))
    })
})

describe('OperatorPage — backups', () => {
    it('lists the recovery window and the backups', async () => {
        await open('backups')
        expect(await screen.findByText('20260321-020000F')).toBeInTheDocument()
        expect(screen.getByText('abc00000…')).toBeInTheDocument()
        expect(screen.getByText(/backup\.size 1\.0 MB · backup\.repo 200\.0 KB/)).toBeInTheDocument()
        expect(screen.getByText(/backup\.start/)).toBeInTheDocument()
        expect(screen.getByText(/backup\.end/)).toBeInTheDocument()
    })

    it('shows a new, still empty repository without a recovery window', async () => {
        const {api} = await import('@/api/client.ts')
        const empty = {...STANZA, backup: [], archive: [{id: '16-1', min: null, max: null}]}
        vi.mocked(api.listBackups).mockResolvedValue({info: [empty], config: null} as any)
        await open('backups')
        expect(await screen.findByText('backup.empty')).toBeInTheDocument()
        expect(screen.queryByText('backup.pitr')).not.toBeInTheDocument()
    })

    it.each([['posix', 'backup.config.s3Disabled'], ['s3', 'backup.config.s3Enabled']])('shows the configuration (%s)', async (repo, label) => {
        const {api} = await import('@/api/client.ts')
        vi.mocked(api.listBackups).mockResolvedValue({info: [], config: {schedule: '0 2 * * *', retain_full: 7, repo_type: repo, s3_bucket: 'eimer'}} as any)
        await open('backups')
        expect(await screen.findByText('0 2 * * *')).toBeInTheDocument()
        expect(screen.getByText(label)).toBeInTheDocument()
        expect(!!screen.queryByText('eimer')).toBe(repo === 's3')
    })

    it.each([[0, 'backup.config.retainFull'], [35, 'backup.config.retainDays']])('shows the retention rule in effect (%i days)', async (days, label) => {
        const {api} = await import('@/api/client.ts')
        vi.mocked(api.listBackups).mockResolvedValue({info: [], config: {schedule: '', retain_full: 7, retain_days: days}} as any)
        await open('backups')
        expect(await screen.findByText(label)).toBeInTheDocument()
    })

    it('starts a backup and reports a failure', async () => {
        const api = await open('backups')
        const {toastError} = await import('@/utils/error.ts')
        vi.mocked(api.createBackup).mockRejectedValue(new Error('nein'))
        fireEvent.click(button('backup.trigger'))
        await waitFor(() => expect(toastError).toHaveBeenCalled())
        expect(api.createBackup).toHaveBeenCalled()
    })

    it('downloads the database and reports a failure', async () => {
        const api = await open('backups')
        const {toastError} = await import('@/utils/error.ts')
        vi.mocked(api.downloadDatabase).mockRejectedValue(new Error('nein'))
        expect(screen.getByText('backup.download.hint')).toBeInTheDocument()
        fireEvent.click(button('backup.download'))
        await waitFor(() => expect(toastError).toHaveBeenCalled())
        expect(api.downloadDatabase).toHaveBeenCalledTimes(1)
    })

    it('deletes a backup only after asking', async () => {
        const api = await open('backups')
        vi.mocked(api.deleteBackup).mockResolvedValue(undefined as any)
        await screen.findByText('20260321-020000F')
        await menu('first', 'backup.delete')
        expect(api.deleteBackup).not.toHaveBeenCalled()
        fireEvent.click(button('action.confirmDelete'))
        await waitFor(() => expect(api.deleteBackup).toHaveBeenCalledWith('20260321-020000F'))
    })

    it('shows why the backups cannot be listed', async () => {
        const {api} = await import('@/api/client.ts')
        vi.mocked(api.listBackups).mockRejectedValue(new Error('pgbackrest offline'))
        await open('backups')
        expect(await screen.findByRole('alert')).toHaveTextContent('pgbackrest offline')
    })
})
