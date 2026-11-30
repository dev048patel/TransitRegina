/* The founders' library (/founders) is made from team.ts: nothing in a portfolio may go missing on the
   way, and every book needs its own address (?book=<id>). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { ALL_BOOKS, LIBRARY, SHELVES } from '../src/models/data/foundersLibrary';
import { TEAM } from '../src/models/data/team';
import { foundersSnapshot } from '../scripts/snapshots';

test('every book has its own id', () => {
    const ids = ALL_BOOKS.map(b => b.id);
    assert.equal(new Set(ids).size, ids.length, ids.filter((id, i) => ids.indexOf(id) !== i).join(', '));
    for (const id of ids) assert.match(id, /^[a-z0-9-]+$/, id);
});

test('one bookcase per founder, holding everything in their portfolio', () => {
    assert.deepEqual(LIBRARY.map(c => c.owner), TEAM.map(p => p.slug));
    for (const p of TEAM) {
        const shelves = LIBRARY.find(c => c.owner === p.slug)!.shelves;
        assert.deepEqual(shelves.map(s => s.kind), SHELVES.map(s => s.kind));
        const count = (kind: string) => shelves.find(s => s.kind === kind)!.books.length;
        assert.equal(count('built'), p.built.length, `${p.slug}: built`);
        assert.equal(count('projects'), p.projects.length, `${p.slug}: projects`);
        assert.equal(count('work'), p.experience.length, `${p.slug}: work`);
        assert.equal(count('credentials'), p.certifications.length + p.honours.length, `${p.slug}: credentials`);
    }
});

test('no shelf holds more books than fit (about 11 at the thinnest)', () => {
    for (const c of LIBRARY) for (const s of c.shelves) assert.ok(s.books.length <= 11, `${c.owner} ${s.kind}: ${s.books.length}`);
});

test('the pre-rendered page names every book', () => {
    const html = foundersSnapshot();
    assert.equal([...html.matchAll(/<h1/g)].length, 1);
    for (const b of ALL_BOOKS) assert.ok(html.includes(b.title.replace(/&/g, '&amp;').replace(/'/g, "'")), b.title);
});
