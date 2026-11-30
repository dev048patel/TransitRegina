/* An open book from the founders' library: a side panel on wide screens, a sheet from the bottom on
   phones. Pure rendering; the page decides which book is open. */
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowLeft, ArrowRight, ArrowUpRight, X } from 'lucide-react';
import { SHELVES, type LibraryBook } from '../../models/data/foundersLibrary';
import type { CharacterTheme } from '../../models/data/characterThemes';

export const PANEL_WIDTH = 440;

interface Props {
    book: LibraryBook;
    theme: CharacterTheme;
    night: boolean;
    prev: LibraryBook | null;
    next: LibraryBook | null;
    onOpen: (id: string | null) => void;
}

export default function BookPanel({ book, theme, night, prev, next, onOpen }: Props) {
    const shelf = SHELVES.find(s => s.kind === book.shelf)!;
    const first = book.ownerName.split(' ')[0];
    const label = `block text-[10.5px] font-bold uppercase tracking-[0.18em] mb-1 ${night ? 'text-[#c9b48a]' : 'text-[#8a7350]'}`;
    const body = night ? 'text-[#e9dfcc]' : 'text-[#3b3126]';
    return (
        <motion.aside
            key="panel"
            role="dialog"
            aria-label={book.title}
            className={`fixed z-[60] inset-x-0 bottom-0 max-h-[72svh] lg:max-h-none lg:inset-x-auto lg:right-0 lg:top-0 lg:bottom-0 lg:w-[440px] overflow-y-auto rounded-t-3xl lg:rounded-none border-t lg:border-t-0 lg:border-l shadow-2xl ${night ? 'bg-[#1d1712] border-[#3a2e22]' : 'bg-[#fbf7ef] border-[#e4d8c3]'}`}
            initial={{ opacity: 0, y: 40 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 40 }}
            transition={{ duration: 0.3 }}
        >
            {/* The book's cover colour along the top */}
            <div className="h-2" style={{ background: `linear-gradient(90deg, ${theme.primary}, ${theme.accent})` }} />
            <div className="px-6 pt-5 pb-8">
                <div className="flex items-start justify-between gap-3 mb-4">
                    <p className={`text-[11px] font-bold uppercase tracking-[0.2em] ${night ? 'text-[#d9b65c]' : 'text-[#8a6a28]'}`}>
                        {first}'s shelf · {shelf.label}
                    </p>
                    <button onClick={() => onOpen(null)} aria-label="Close the book" className={`-mt-1 -mr-2 rounded-full p-2 ${night ? 'hover:bg-white/10 text-[#e9dfcc]' : 'hover:bg-black/5 text-[#3b3126]'}`}>
                        <X size={20} />
                    </button>
                </div>

                <h2 className={`font-serif text-[28px] leading-tight font-bold ${night ? 'text-[#fbf3e2]' : 'text-[#1f1a14]'}`} style={{ fontFamily: 'Georgia, "Times New Roman", serif' }}>{book.title}</h2>
                {book.sub && <p className={`mt-1 text-sm font-semibold ${night ? 'text-[#b8a88c]' : 'text-[#7a6a52]'}`}>{book.sub}</p>}
                {book.hook && <p className="mt-3 text-lg font-bold leading-snug" style={{ color: night ? theme.primarySoft : theme.primaryDark }}>{book.hook}</p>}

                {book.stat && (
                    <div className="mt-4 inline-block rounded-2xl px-4 py-3" style={{ background: night ? 'rgba(255,255,255,0.06)' : theme.primarySoft }}>
                        <div className="text-3xl font-black leading-none" style={{ color: night ? '#f1d68f' : theme.primaryDark }}>{book.stat.value}</div>
                        <div className={`text-xs font-semibold mt-1 max-w-[16rem] ${night ? 'text-[#cdbfa6]' : 'text-[#5e5140]'}`}>{book.stat.label}</div>
                    </div>
                )}

                {book.pages.length > 0 && (
                    <div className="mt-5 space-y-4">
                        {book.pages.map(p => (
                            <div key={p.label} className={p.label === 'The tricky part' ? `rounded-xl border border-dashed px-3.5 py-3 ${night ? 'border-[#4a3c2c]' : 'border-[#d6c6a8]'}` : ''}>
                                <span className={label}>{p.label}</span>
                                <p className={`text-[15px] leading-relaxed ${body}`}>{p.text}</p>
                            </div>
                        ))}
                    </div>
                )}

                {book.tags.length > 0 && (
                    <div className="mt-5">
                        <span className={label}>{book.shelf === 'work' ? 'Skills used' : 'Built with'}</span>
                        <div className="flex flex-wrap gap-1.5">
                            {book.tags.map(t => (
                                <span key={t} className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${night ? 'border-[#4a3c2c] text-[#e9dfcc]' : 'border-[#d6c6a8] text-[#3b3126] bg-white'}`}>{t}</span>
                            ))}
                        </div>
                    </div>
                )}

                <div className="mt-6 flex flex-wrap gap-2">
                    {book.link && (
                        <a href={book.link.href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-bold text-white no-underline hover:opacity-90" style={{ background: theme.primary }}>
                            {book.link.label} <ArrowUpRight size={15} />
                        </a>
                    )}
                    <Link to={`/connect/${book.owner}`} className={`inline-flex items-center gap-1.5 rounded-full border px-4 py-2 text-sm font-bold no-underline ${night ? 'border-[#4a3c2c] text-[#f3eadb] hover:bg-white/5' : 'border-[#d6c6a8] text-[#2a2118] hover:bg-black/5'}`}>
                        {first}'s full portfolio <ArrowRight size={15} />
                    </Link>
                </div>

                {/* Turn to the next book on the same bookcase */}
                <div className={`mt-8 pt-4 border-t grid grid-cols-2 gap-3 ${night ? 'border-[#3a2e22]' : 'border-[#e4d8c3]'}`}>
                    {[prev, next].map((b, i) => (
                        <button
                            key={i}
                            disabled={!b}
                            onClick={() => b && onOpen(b.id)}
                            className={`text-left rounded-xl px-3 py-2 disabled:opacity-0 ${i ? 'text-right' : ''} ${night ? 'hover:bg-white/5' : 'hover:bg-black/5'}`}
                        >
                            <span className={`flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider ${i ? 'justify-end' : ''} ${night ? 'text-[#b8a88c]' : 'text-[#7a6a52]'}`}>
                                {i ? <>Next <ArrowRight size={13} /></> : <><ArrowLeft size={13} /> Previous</>}
                            </span>
                            <span className={`block text-sm font-semibold leading-snug line-clamp-2 ${body}`}>{b?.title ?? ''}</span>
                        </button>
                    ))}
                </div>
                <p className={`mt-3 hidden lg:block text-center text-xs ${night ? 'text-[#8f826c]' : 'text-[#9a8b72]'}`}>← → to turn · Esc to close</p>
            </div>
        </motion.aside>
    );
}
