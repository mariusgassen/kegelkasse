/**
 * design/new.css turns plain `kce-card`s transparent, so an element floating over the page must not
 * be one: the text underneath would shine through. Such elements use `kce-popover`.
 */
import {readdirSync, readFileSync} from 'node:fs'
import {join} from 'node:path'
import {describe, expect, it} from 'vitest'

const SRC = join(process.cwd(), 'src')
const files = readdirSync(SRC, {recursive: true, encoding: 'utf8'})
    .filter(f => f.endsWith('.tsx') && !f.includes('__tests__'))

/** Opening tags that carry kce-card and are taken out of the page flow. */
function floatingCards(source: string): string[] {
    return (source.match(/<[a-z]+\s(?:=>|[^>])*>/g) ?? [])
        .filter(tag => /\bkce-card\b/.test(tag) && /role="tooltip"|position: '(fixed|absolute)'/.test(tag))
}

describe('floating surfaces', () => {
    it('recognises a floating card', () => {
        expect(floatingCards(`<div role="tooltip" className="kce-card p-2">`)).toHaveLength(1)
        expect(floatingCards(`<div className="kce-card p-2">`)).toHaveLength(0)
    })

    it('never use the transparent kce-card', () => {
        const offenders = files.filter(f => floatingCards(readFileSync(join(SRC, f), 'utf8')).length > 0)
        expect(offenders).toEqual([])
    })

    it('kce-popover has an opaque background', () => {
        const css = readFileSync(join(SRC, 'index.css'), 'utf8')
        expect(css).toMatch(/\.kce-popover \{\s*background: var\(--surface\);/)
    })
})
