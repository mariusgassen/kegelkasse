import {describe, expect, it, vi} from 'vitest'
import {fireEvent, render, screen} from '@testing-library/react'
import type {Sticker} from '@/types.ts'
import StickerMap from '../StickerMap'

const S = (id: number, place_name: string, latitude: number, longitude: number) => ({
    id, place_name, latitude, longitude, media_url: `/${id}.jpg`, media_urls: [`/${id}.jpg`],
}) as Sticker

const stickers = [S(1, 'Lisbon', 38.7, -9.1), S(2, 'Rome', 41.9, 12.5), S(3, 'Ostia', 41.75, 12.3)]

describe('StickerMap focus', () => {
    it('opens no pin without a focus', () => {
        const {container} = render(<StickerMap stickers={stickers} openLabel="open"/>)
        expect(container.querySelector('.leaflet-popup')).toBeNull()
    })

    it('zooms to the focused sticker and opens its pin', () => {
        const onOpen = vi.fn()
        const {container} = render(<StickerMap stickers={stickers} focus={stickers[1]} openLabel="open" onOpen={onOpen}/>)
        expect(container.querySelector('.leaflet-popup strong')).toHaveTextContent('Rome')
        // Zoomed in, the neighbouring place has its own pin instead of sharing one.
        expect(container.querySelectorAll('.leaflet-marker-icon')).toHaveLength(3)
        fireEvent.click(screen.getByText('open'))
        expect(onOpen).toHaveBeenCalledWith(2)
    })

    it('zooms the picker to a found place', () => {
        const at = {latitude: 48.85, longitude: 2.35}
        const {container, rerender} = render(<StickerMap picked={null} onPick={vi.fn()}/>)
        const zoomOf = () => container.querySelector<HTMLImageElement>('.leaflet-tile')?.src.match(/tiles\/(\d+)\//)?.[1]
        rerender(<StickerMap picked={at} focus={at} onPick={vi.fn()}/>)
        expect(container.querySelectorAll('.leaflet-marker-icon')).toHaveLength(1)
        expect(zoomOf()).toBe('12')
    })
})
