import {existsSync} from 'node:fs'
import {describe, expect, it} from 'vitest'
import shortcuts from '../../../pwaShortcuts.json'
import {ROUTE_PAGES} from '../legacyHash'

describe('app shortcuts', () => {
    it.each(shortcuts)('$name leads to a page and has its icon', ({url, icons}) => {
        const {pathname} = new URL(url, 'https://example.test')
        expect(ROUTE_PAGES).toContain(pathname.slice(1))
        for (const icon of icons) expect(existsSync(`public${icon.src}`)).toBe(true)
    })
})
