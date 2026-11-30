/* The founders' library (/founders): both portfolios told as books on two bookcases, one per founder.

   Nothing new is written here. Every book is made from what team.ts already says about each person:
   what they built on Transit Regina, their other projects, where they have worked, and their
   certificates and honours. Change the words in team.ts and the books follow. */
import { TEAM, type SkillArea, type TeamMember } from './team';

export type ShelfKind = 'built' | 'projects' | 'work' | 'credentials';

/** Top shelf first */
export const SHELVES: { kind: ShelfKind; label: string; short: string }[] = [
    { kind: 'built', label: 'Built on Transit Regina', short: 'Transit Regina' },
    { kind: 'projects', label: 'Other projects', short: 'Projects' },
    { kind: 'work', label: 'Work and roles', short: 'Work' },
    { kind: 'credentials', label: 'Certificates and honours', short: 'Credentials' },
];

export interface LibraryBook {
    /** Stable and readable, used in the address: ?book=<id> */
    id: string;
    owner: string;
    ownerName: string;
    shelf: ShelfKind;
    title: string;
    /** The few words printed on the spine */
    spine: string;
    /** One line under the title: the part of the app, the employer and dates, the issuer */
    sub?: string;
    hook?: string;
    /** The pages: labelled paragraphs, in reading order */
    pages: { label: string; text: string }[];
    stat?: { value: string; label: string };
    tags: string[];
    areas: SkillArea[];
    link?: { href: string; label: string };
}

export interface LibraryCase {
    owner: string;
    name: string;
    title: string;
    focus: string;
    pitch: string;
    linkedin: string;
    github: string;
    /** The map character, whose colours the bookcase takes */
    character: TeamMember['character'];
    shelves: { kind: ShelfKind; label: string; books: LibraryBook[] }[];
}

const slugify = (s: string) => s.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const page = (label: string, text?: string) => (text ? [{ label, text }] : []);

function booksFor(p: TeamMember): Record<ShelfKind, LibraryBook[]> {
    const base = (shelf: ShelfKind, title: string) => ({ id: `${p.slug}-${slugify(title)}`, owner: p.slug, ownerName: p.name, shelf });
    return {
        built: p.built.map(b => ({
            ...base('built', b.title),
            title: b.title, spine: b.title, sub: b.sub, hook: b.hook,
            pages: [...page('The problem', b.problem), ...page(b.did ? 'What was done' : 'What it is', b.did ?? b.detail), ...page('How it works', b.how), ...page('The tricky part', b.challenge)],
            stat: b.stat, tags: b.tags ?? [], areas: b.areas ?? [],
        })),
        projects: p.projects.map(pr => ({
            ...base('projects', pr.name),
            title: pr.name, spine: pr.name, sub: pr.status, hook: pr.hook,
            pages: [...page('The problem', pr.problem), ...page('What it is', pr.blurb), ...page('How it works', pr.how), ...page('The tricky part', pr.challenge)],
            stat: pr.stat, tags: pr.tags, areas: pr.areas ?? [],
            link: pr.link ? { href: pr.link, label: pr.linkLabel || (pr.link.includes('github.com') ? 'View on GitHub' : 'Open it') } : undefined,
        })),
        work: p.experience.map(e => ({
            ...base('work', `${e.role} ${e.org}`),
            title: e.role, spine: e.org, sub: `${e.org} · ${e.kind} · ${e.from} to ${e.to}`, hook: e.hook,
            pages: page('What the role was', e.detail),
            stat: e.stat, tags: e.tags ?? [], areas: e.areas ?? [],
        })),
        credentials: [
            ...p.honours.map(h => ({ ...base('credentials', h.name), title: h.name, spine: h.name, sub: `Honour · ${h.issuer} · ${h.date}`, pages: [], tags: [], areas: [] })),
            ...p.certifications.map(c => ({ ...base('credentials', c.name), title: c.name, spine: c.name, sub: `Certificate · ${c.issuer} · ${c.date}`, pages: [], tags: [], areas: [] })),
        ],
    };
}

/** One bookcase per founder, in the order team.ts lists them */
export function buildLibrary(team: TeamMember[] = TEAM): LibraryCase[] {
    return team.map(p => {
        const books = booksFor(p);
        return {
            owner: p.slug, name: p.name, title: p.title, focus: p.focus, pitch: p.pitch,
            linkedin: p.linkedin, github: p.github, character: p.character,
            shelves: SHELVES.map(s => ({ kind: s.kind, label: s.label, books: books[s.kind] })),
        };
    });
}

export const LIBRARY = buildLibrary();
export const ALL_BOOKS: LibraryBook[] = LIBRARY.flatMap(c => c.shelves.flatMap(s => s.books));
