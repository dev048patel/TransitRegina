/**
 * FoundersLibraryPage.tsx — Transit Regina
 *
 * The founders' library at /founders: both founders' portfolios as a 3D room with one bookcase each
 * (libraryScene.ts). Every book is one thing that person built, made or did; click one to read it.
 * Below the room, the same books as a plain index, which is also what people see when their browser
 * cannot draw 3D.
 *
 * The words come from src/models/data/team.ts (through foundersLibrary.ts); state lives in
 * useFoundersLibraryController.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeft, ArrowRight, BookOpen, GithubIcon, LinkedinIcon, Minus, Moon, Plus, RotateCcw, Sun } from 'lucide-react';
import { useFoundersLibraryController } from '../../controllers/useFoundersLibraryController';
import { CHARACTER_THEMES, type CharacterTheme } from '../../models/data/characterThemes';
import { SHELVES, type LibraryCase } from '../../models/data/foundersLibrary';
import { PROJECT } from '../../models/data/team';
import IndependenceNotice from '../components/IndependenceNotice';
import BookPanel, { PANEL_WIDTH } from './BookPanel';
import type { Hit, LibraryScene, SceneCase } from './libraryScene';

const themeOf = (c: LibraryCase): CharacterTheme => CHARACTER_THEMES[c.character];

/* Each founder's books take their map character's colours, plus vellum and a deep neutral */
const sceneCase = (c: LibraryCase): SceneCase => {
    const t = themeOf(c);
    return {
        owner: c.owner, name: c.name, title: `${c.title} · Transit Regina`,
        palette: [t.primary, t.primaryDark, t.accent, t.accentDark, '#d9cba6', '#3a3330'],
        backing: t.surface,
        shelves: c.shelves.map(s => ({ label: s.label, books: s.books.map(b => ({ id: b.id, spine: b.spine })) })),
    };
};

const useWide = () => {
    const query = '(min-width: 1024px)';
    const [wide, setWide] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);
    useEffect(() => {
        const m = window.matchMedia(query);
        const on = () => setWide(m.matches);
        m.addEventListener('change', on);
        return () => m.removeEventListener('change', on);
    }, []);
    return wide;
};

export default function FoundersLibraryPage() {
    const lib = useFoundersLibraryController();
    const night = lib.light === 'night';
    const wide = useWide();
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const roomRef = useRef<HTMLElement>(null);
    const tipRef = useRef<HTMLDivElement>(null);
    const scene = useRef<LibraryScene | null>(null);
    const [ready, setReady] = useState(false);
    const [unsupported, setUnsupported] = useState(false);
    const [hover, setHover] = useState<Hit>(null);
    const bookById = useMemo(() => new Map(lib.books.map(b => [b.id, b])), [lib.books]);

    /* The scene calls back into whatever the page is now, not what it was when the scene was made */
    const latest = useRef(lib);
    latest.current = lib;

    useEffect(() => {
        let cancelled = false;
        const canvas = canvasRef.current;
        if (!canvas) return;
        const probe = document.createElement('canvas');
        if (!probe.getContext('webgl2') && !probe.getContext('webgl')) { setUnsupported(true); return; }
        Promise.all([import('./libraryScene'), document.fonts?.ready]).then(([{ createLibraryScene }]) => {
            if (cancelled) return;
            try {
                scene.current = createLibraryScene(canvas, {
                    cases: latest.current.cases.map(sceneCase),
                    poster: { title: 'Transit Regina', line: PROJECT.tagline },
                    night: latest.current.light === 'night',
                    reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
                    onHover: setHover,
                    onPick: hit => {
                        const l = latest.current;
                        if (hit?.kind === 'book') l.openBook(hit.id);
                        else if (hit?.kind === 'case') {
                            const on = l.owner !== hit.owner;
                            l.setOwner(on ? hit.owner : null);
                            if (on) scene.current?.focusCase(hit.owner); else scene.current?.resetView();
                        } else if (l.open) l.openBook(null);
                    },
                });
                setReady(true);
            } catch {
                setUnsupported(true);
            }
        }).catch(() => setUnsupported(true));
        return () => { cancelled = true; scene.current?.dispose(); scene.current = null; };
    }, []);

    /* Keep the room in step with the page */
    useEffect(() => { scene.current?.open(lib.open?.id ?? null, wide ? PANEL_WIDTH : 0); }, [lib.open, wide, ready]);
    useEffect(() => { scene.current?.setLit(lib.lit); }, [lib.lit, ready]);
    useEffect(() => { scene.current?.setNight(night); }, [night, ready]);

    const chooseOwner = (owner: string | null) => {
        lib.setOwner(owner);
        if (owner) scene.current?.focusCase(owner); else scene.current?.resetView();
    };
    const openFromIndex = (id: string) => {
        lib.openBook(id);
        if (!unsupported) roomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    const moveTip = (e: React.PointerEvent) => {
        const tip = tipRef.current, room = roomRef.current;
        if (!tip || !room) return;
        const box = room.getBoundingClientRect();
        tip.style.transform = `translate(${e.clientX - box.left + 16}px, ${e.clientY - box.top + 18}px)`;
    };

    const hoverBook = hover?.kind === 'book' ? bookById.get(hover.id) : undefined;
    const hoverCase = hover?.kind === 'case' ? lib.cases.find(c => c.owner === hover.owner) : undefined;
    const openCase = lib.open ? lib.cases.find(c => c.owner === lib.open!.owner)! : null;
    const litCount = lib.lit?.size ?? lib.books.length;

    const ink = night ? 'text-[#f3eadb]' : 'text-[#2a2118]';
    const soft = night ? 'text-[#b8a88c]' : 'text-[#6e5f49]';
    const chip = (on: boolean) => `rounded-full px-3 py-1.5 text-xs sm:text-sm font-bold transition-colors border backdrop-blur ${on
        ? (night ? 'bg-[#f1d68f] text-[#1d1712] border-[#f1d68f]' : 'bg-[#2a2118] text-[#fbf7ef] border-[#2a2118]')
        : (night ? 'bg-black/30 text-[#f3eadb] border-white/15 hover:bg-black/50' : 'bg-white/70 text-[#2a2118] border-[#d6c6a8] hover:bg-white')}`;
    const iconBtn = `rounded-full p-2 border backdrop-blur transition-colors ${night ? 'bg-black/30 text-[#f3eadb] border-white/15 hover:bg-black/50' : 'bg-white/70 text-[#2a2118] border-[#d6c6a8] hover:bg-white'}`;

    return (
        <div className={`min-h-screen transition-colors duration-700 ${night ? 'bg-[#15110d]' : 'bg-[#f3ece0]'} ${ink}`}>
            {/* ── Title and the two founders ── */}
            <header className="max-w-6xl mx-auto px-4 sm:px-6 pt-6 pb-8">
                <nav className="flex items-center justify-between text-sm font-semibold mb-10">
                    <Link to="/connect" className={`inline-flex items-center gap-1.5 no-underline hover:underline ${soft}`}><ArrowLeft size={16} /> The team</Link>
                    <Link to="/" className={`no-underline hover:underline ${soft}`}>Transit Regina</Link>
                </nav>
                <p className={`text-xs sm:text-sm font-bold uppercase tracking-[0.3em] mb-3 ${night ? 'text-[#d9b65c]' : 'text-[#8a6a28]'}`}>The founders of Transit Regina</p>
                <h1 className="text-4xl sm:text-6xl font-bold leading-[1.05] mb-4" style={{ fontFamily: 'Georgia, "Times New Roman", serif' }}>The Founders' Library</h1>
                <p className={`text-lg sm:text-xl max-w-3xl leading-relaxed ${soft}`}>
                    Two bookcases, one each for {lib.cases.map(c => c.name.split(' ')[0]).join(' and ')}. Every book is one thing we built, made or did: the parts of Transit Regina, our other projects, where we have worked, and what we have earned along the way. Pull one off the shelf to read it.
                </p>
                <div className="mt-8 grid gap-4 sm:grid-cols-2">
                    {lib.cases.map(c => {
                        const t = themeOf(c);
                        const count = c.shelves.reduce((n, s) => n + s.books.length, 0);
                        return (
                            <div key={c.owner} className={`rounded-2xl border p-5 ${night ? 'border-[#3a2e22] bg-[#1d1712]' : 'border-[#e4d8c3] bg-[#fbf7ef]'}`}>
                                <div className="flex items-start justify-between gap-3">
                                    <div>
                                        <h2 className="text-2xl font-bold" style={{ fontFamily: 'Georgia, serif' }}>{c.name}</h2>
                                        <p className="text-sm font-bold" style={{ color: night ? t.primarySoft : t.primary }}>{c.title} · {c.focus}</p>
                                    </div>
                                    <span className="shrink-0 rounded-full px-2.5 py-1 text-xs font-bold text-white" style={{ background: t.primary }}>{count} books</span>
                                </div>
                                <p className={`mt-2 text-[15px] leading-relaxed ${soft}`}>{c.pitch}</p>
                                <div className="mt-4 flex flex-wrap items-center gap-2 text-sm font-bold">
                                    <button onClick={() => { chooseOwner(c.owner); roomRef.current?.scrollIntoView({ behavior: 'smooth' }); }} className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-white" style={{ background: t.primary }}>
                                        <BookOpen size={15} /> Browse {c.name.split(' ')[0]}'s shelf
                                    </button>
                                    <Link to={`/connect/${c.owner}`} className={`inline-flex items-center gap-1 rounded-full border px-3.5 py-1.5 no-underline ${night ? 'border-[#4a3c2c] text-[#f3eadb]' : 'border-[#d6c6a8] text-[#2a2118]'}`}>Full portfolio <ArrowRight size={14} /></Link>
                                    <a href={c.linkedin} target="_blank" rel="noopener noreferrer" aria-label={`${c.name} on LinkedIn`} className={iconBtn}><LinkedinIcon size={16} /></a>
                                    <a href={c.github} target="_blank" rel="noopener noreferrer" aria-label={`${c.name} on GitHub`} className={iconBtn}><GithubIcon size={16} /></a>
                                </div>
                            </div>
                        );
                    })}
                </div>
            </header>

            {/* ── The room ── */}
            {!unsupported && (
                <section
                    ref={roomRef}
                    aria-label="The library room, in 3D. Every book is also listed in the index below."
                    className="relative h-[74svh] sm:h-[86svh] min-h-[460px] max-h-[920px] overflow-hidden scroll-mt-2"
                    onPointerMove={moveTip}
                >
                    <canvas ref={canvasRef} className={`absolute inset-0 w-full h-full transition-opacity duration-700 ${ready ? 'opacity-100' : 'opacity-0'}`} />
                    {!ready && (
                        <div className={`absolute inset-0 flex flex-col items-center justify-center gap-3 ${soft}`}>
                            <div className={`w-7 h-7 border-[3px] rounded-full animate-spin ${night ? 'border-white/20 border-t-[#f1d68f]' : 'border-[#2a2118]/15 border-t-[#8a6a28]'}`} />
                            <p className="text-sm font-semibold">Arranging the shelves…</p>
                        </div>
                    )}

                    {/* Filters */}
                    <div className="absolute left-3 right-3 sm:left-5 top-3 sm:top-5 flex flex-wrap items-center gap-2 pr-28">
                        <button className={chip(!lib.owner)} onClick={() => chooseOwner(null)}>Both shelves</button>
                        {lib.cases.map(c => (
                            <button key={c.owner} className={chip(lib.owner === c.owner)} onClick={() => chooseOwner(lib.owner === c.owner ? null : c.owner)}>{c.name.split(' ')[0]}</button>
                        ))}
                        <label className="sr-only" htmlFor="library-area">Light up the books that show a skill</label>
                        <select
                            id="library-area"
                            value={lib.area ?? ''}
                            onChange={e => lib.setArea((e.target.value || null) as typeof lib.area)}
                            className={`${chip(!!lib.area)} pr-7 appearance-none cursor-pointer`}
                            style={{ backgroundImage: 'none' }}
                        >
                            <option value="">Any skill</option>
                            {lib.areas.map(a => <option key={a} value={a}>{a}</option>)}
                        </select>
                        {lib.lit && (
                            <span className={`text-xs font-semibold ${soft}`}>
                                {litCount} of {lib.books.length} books lit · <button onClick={() => { lib.clearFilters(); scene.current?.resetView(); }} className="underline">clear</button>
                            </span>
                        )}
                    </div>

                    {/* View controls */}
                    <div className="absolute right-3 sm:right-5 top-3 sm:top-5 flex flex-col gap-2" style={{ marginRight: lib.open && wide ? PANEL_WIDTH : 0, transition: 'margin 0.3s' }}>
                        <button className={iconBtn} onClick={lib.toggleLight} aria-label={night ? 'Daylight' : 'Lamplight'} title={night ? 'Daylight' : 'Lamplight'}>{night ? <Sun size={18} /> : <Moon size={18} />}</button>
                        <button className={iconBtn} onClick={() => scene.current?.zoomBy(1.3)} aria-label="Zoom in" title="Zoom in"><Plus size={18} /></button>
                        <button className={iconBtn} onClick={() => scene.current?.zoomBy(1 / 1.3)} aria-label="Zoom out" title="Zoom out"><Minus size={18} /></button>
                        <button className={iconBtn} onClick={() => scene.current?.resetView()} aria-label="Back to the whole room" title="Whole room"><RotateCcw size={18} /></button>
                    </div>

                    {/* How to look around */}
                    <AnimatePresence>
                        {ready && !lib.open && (
                            <motion.p
                                className={`absolute inset-x-0 bottom-4 text-center text-xs sm:text-sm font-semibold pointer-events-none ${soft}`}
                                initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                            >
                                Drag to look around · {wide ? 'scroll' : 'pinch'} to zoom · click a book to read it · click a name plate to see one shelf
                            </motion.p>
                        )}
                    </AnimatePresence>

                    {/* What the pointer is on */}
                    <div ref={tipRef} className="absolute left-0 top-0 pointer-events-none" aria-hidden>
                        {(hoverBook || hoverCase) && (
                            <div className={`max-w-[260px] rounded-xl px-3 py-2 shadow-lg border ${night ? 'bg-[#1d1712]/95 border-[#3a2e22]' : 'bg-white/95 border-[#e4d8c3]'}`}>
                                {hoverBook && (
                                    <>
                                        <p className="text-sm font-bold leading-snug">{hoverBook.title}</p>
                                        <p className={`text-xs font-semibold ${soft}`}>{hoverBook.ownerName.split(' ')[0]} · {SHELVES.find(s => s.kind === hoverBook.shelf)!.short}</p>
                                    </>
                                )}
                                {hoverCase && <p className="text-sm font-bold">{lib.owner === hoverCase.owner ? 'Show both shelves' : `Only ${hoverCase.name.split(' ')[0]}'s shelf`}</p>}
                            </div>
                        )}
                    </div>
                </section>
            )}

            {/* ── The index: every book, readable without the room ── */}
            <section className="max-w-6xl mx-auto px-4 sm:px-6 py-14">
                <h2 className="text-3xl sm:text-4xl font-bold mb-2" style={{ fontFamily: 'Georgia, serif' }}>The index</h2>
                <p className={`mb-8 ${soft}`}>
                    {unsupported ? 'Your browser cannot draw the 3D room, so here is every book as a list.' : 'Every book in the room, shelf by shelf.'}
                </p>
                <div className="grid gap-10 lg:grid-cols-2">
                    {lib.cases.map(c => {
                        const t = themeOf(c);
                        return (
                            <div key={c.owner}>
                                <h3 className="text-xl font-bold mb-4 flex items-center gap-2">
                                    <span className="w-3 h-3 rounded-full" style={{ background: t.primary }} /> {c.name}
                                </h3>
                                {c.shelves.filter(s => s.books.length).map(s => (
                                    <div key={s.kind} className="mb-6">
                                        <p className={`text-[11px] font-bold uppercase tracking-[0.2em] mb-2 ${night ? 'text-[#d9b65c]' : 'text-[#8a6a28]'}`}>{s.label}</p>
                                        <ul className={`divide-y rounded-2xl border overflow-hidden ${night ? 'divide-[#3a2e22] border-[#3a2e22] bg-[#1d1712]' : 'divide-[#eadfcb] border-[#e4d8c3] bg-[#fbf7ef]'}`}>
                                            {s.books.map(b => {
                                                const dim = lib.lit && !lib.lit.has(b.id);
                                                const isOpen = lib.open?.id === b.id;
                                                return (
                                                    <li key={b.id}>
                                                        <button
                                                            onClick={() => openFromIndex(b.id)}
                                                            className={`w-full text-left px-4 py-3 flex gap-3 transition-opacity ${dim ? 'opacity-35' : ''} ${isOpen ? (night ? 'bg-white/5' : 'bg-black/[0.04]') : night ? 'hover:bg-white/5' : 'hover:bg-black/[0.03]'}`}
                                                        >
                                                            <span className="mt-1 w-1.5 self-stretch rounded-full shrink-0" style={{ background: isOpen ? t.accent : t.primary }} />
                                                            <span className="min-w-0">
                                                                <span className="block font-bold leading-snug">{b.title}</span>
                                                                {b.sub && <span className={`block text-xs font-semibold ${soft}`}>{b.sub}</span>}
                                                                {b.hook && <span className={`block text-sm mt-0.5 ${soft}`}>{b.hook}</span>}
                                                            </span>
                                                        </button>
                                                    </li>
                                                );
                                            })}
                                        </ul>
                                    </div>
                                ))}
                            </div>
                        );
                    })}
                </div>
                <IndependenceNotice className="mt-16" />
            </section>

            <AnimatePresence>
                {lib.open && openCase && (
                    <BookPanel book={lib.open} theme={themeOf(openCase)} night={night} prev={lib.neighbours.prev} next={lib.neighbours.next} onOpen={lib.openBook} />
                )}
            </AnimatePresence>
        </div>
    );
}
