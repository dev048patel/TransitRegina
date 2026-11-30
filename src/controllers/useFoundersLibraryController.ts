/* The founders' library (/founders): which book is open, which books the filters leave lit, and
   whether the room is in daylight or lamplight.

   The open book lives in the address (?book=<id>), so a link can open the library at one book. */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ALL_BOOKS, LIBRARY, type LibraryBook } from '../models/data/foundersLibrary';
import { SKILL_AREAS, type SkillArea } from '../models/data/team';

export type LightMode = 'day' | 'night';

const prefersNight = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches;

export function useFoundersLibraryController() {
    const [params, setParams] = useSearchParams();
    const [owner, setOwner] = useState<string | null>(null);
    const [area, setArea] = useState<SkillArea | null>(null);
    const [light, setLight] = useState<LightMode>(() => (prefersNight() ? 'night' : 'day'));

    const openId = params.get('book');
    const open = useMemo(() => ALL_BOOKS.find(b => b.id === openId) ?? null, [openId]);

    const openBook = useCallback((id: string | null) => {
        setParams(prev => {
            const next = new URLSearchParams(prev);
            if (id) next.set('book', id); else next.delete('book');
            return next;
        }, { replace: true });
    }, [setParams]);

    /* The books the filters leave lit; null when nothing is filtered */
    const lit = useMemo(() => {
        if (!owner && !area) return null;
        return new Set(ALL_BOOKS.filter(b => (!owner || b.owner === owner) && (!area || b.areas.includes(area))).map(b => b.id));
    }, [owner, area]);

    /* Only the skill areas some book shows */
    const areas = useMemo(() => SKILL_AREAS.filter(a => ALL_BOOKS.some(b => b.areas.includes(a))), []);

    /* Paging through the open book's bookcase, shelf by shelf, skipping books the filters dim */
    const neighbours = useMemo(() => {
        if (!open) return { prev: null as LibraryBook | null, next: null as LibraryBook | null };
        const shelfBooks = LIBRARY.find(c => c.owner === open.owner)!.shelves.flatMap(s => s.books).filter(b => !lit || lit.has(b.id) || b.id === open.id);
        const i = shelfBooks.findIndex(b => b.id === open.id);
        return { prev: shelfBooks[i - 1] ?? null, next: shelfBooks[i + 1] ?? null };
    }, [open, lit]);

    /* Escape closes the book; the arrow keys turn to the next one */
    useEffect(() => {
        if (!open) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
            if (e.key === 'Escape') openBook(null);
            if (e.key === 'ArrowRight' && neighbours.next) openBook(neighbours.next.id);
            if (e.key === 'ArrowLeft' && neighbours.prev) openBook(neighbours.prev.id);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [open, neighbours, openBook]);

    const clearFilters = useCallback(() => { setOwner(null); setArea(null); }, []);

    return {
        cases: LIBRARY,
        books: ALL_BOOKS,
        open, openBook, neighbours,
        owner, setOwner, area, setArea, areas, lit, clearFilters,
        light, toggleLight: useCallback(() => setLight(l => (l === 'day' ? 'night' : 'day')), []),
    };
}
