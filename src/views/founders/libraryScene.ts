/* The founders' library as a 3D room (three.js): a cut-away corner of a study seen from above, like
   a diorama. Two bookcases stand against the back wall, one per founder, and every book on them is
   one thing that person built, made or did. Hover a book and it slides out a little; click it and
   the camera moves in while the page shows what is inside.

   The rest of the room is there to make it feel lived in, and it nods to Transit Regina: a window onto
   a snowy Regina street where a bus goes by, a laptop showing a live route map, a model bus on the
   desk and a framed route poster. Daylight or lamplight: the lamps and the shelf lights come on at night.

   Everything is built in code (no model files) and kept cheap: one shadow-casting light, a handful of
   lamps, canvas textures for all the text, nothing drawn while the room is off screen, and a lower
   resolution if the device starts to struggle. */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

export interface SceneBook { id: string; spine: string }
export interface SceneCase {
    owner: string;
    name: string;
    title: string;
    /** Cover colours for this founder's books */
    palette: string[];
    /** The bookcase's painted back */
    backing: string;
    shelves: { label: string; books: SceneBook[] }[];
}
export interface LibrarySceneOptions {
    cases: SceneCase[];
    /** The words on the framed poster */
    poster: { title: string; line: string };
    night: boolean;
    reducedMotion: boolean;
    onHover: (hit: Hit) => void;
    onPick: (hit: Hit) => void;
}
export type Hit = { kind: 'book'; id: string } | { kind: 'case'; owner: string } | null;

/* ── Room measurements (one unit is about a foot) ── */
const ROOM = { minX: -7, maxX: 7, minZ: -5, maxZ: 5, h: 7.4, wall: 0.3 };
const CASE = { w: 5.4, d: 1.15, h: 6.3, side: 0.14, base: 0.4, top: 0.18, board: 0.1, back: 0.06 };
const SHELF_H = (CASE.h - CASE.base - CASE.top - 3 * CASE.board) / 4;
/** Height of shelf j's floor, top shelf first */
const shelfFloor = (j: number) => CASE.base + (3 - j) * (SHELF_H + CASE.board);
const WINDOW = { z0: -1.7, z1: 1.7, y0: 2.2, y1: 5.4 };
const HOME = { target: new THREE.Vector3(0, 2.9, -0.2), azimuth: 0.72, polar: 1.0, zoom: 0.92 };
const SPINE_PX = 360;   // texture pixels per unit on a spine

/* Small deterministic randomness, so each book keeps its size and colour on every visit */
function hash(s: string) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
}
function rng(seed: number) {
    return () => {
        seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
const luminance = (hex: string) => {
    const c = new THREE.Color(hex);
    return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
};

function canvas2d(w: number, h: number) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    return { c, ctx: c.getContext('2d')! };
}
function toTexture(c: HTMLCanvasElement, anisotropy: number) {
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = anisotropy;
    return t;
}

/* Fit a title onto a spine: one line if it fits, else two, else cut short */
function spineLines(ctx: CanvasRenderingContext2D, text: string, room: number, across: number) {
    const family = 'Georgia, "Times New Roman", serif';
    const fits = (lines: string[], size: number) => {
        ctx.font = `700 ${size}px ${family}`;
        return lines.every(l => ctx.measureText(l).width <= room) && lines.length * size * 1.12 <= across;
    };
    for (let size = Math.min(across * 0.62, 46); size >= 15; size -= 1) if (fits([text], size)) return { lines: [text], size, family };
    const words = text.split(' ');
    if (words.length > 1) {
        let best: string[] = [text];
        let gap = Infinity;
        for (let i = 1; i < words.length; i++) {
            const a = words.slice(0, i).join(' '), b = words.slice(i).join(' ');
            const d = Math.abs(a.length - b.length);
            if (d < gap) { gap = d; best = [a, b]; }
        }
        for (let size = Math.min(across * 0.42, 34); size >= 13; size -= 1) if (fits(best, size)) return { lines: best, size, family };
    }
    let cut = text;
    const size = 15;
    ctx.font = `700 ${size}px ${family}`;
    while (cut.length > 4 && ctx.measureText(cut + '…').width > room) cut = cut.slice(0, -1);
    return { lines: [cut.trimEnd() + '…'], size, family };
}

function drawSpine(title: string, color: string, initial: string, w: number, h: number) {
    const cw = Math.max(48, Math.round(w * SPINE_PX)), ch = Math.round(h * SPINE_PX);
    const { c, ctx } = canvas2d(cw, ch);
    const light = luminance(color) > 0.45;
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, cw, ch);
    // A rounded spine catches the light in the middle
    const g = ctx.createLinearGradient(0, 0, cw, 0);
    g.addColorStop(0, 'rgba(0,0,0,0.28)'); g.addColorStop(0.45, 'rgba(255,255,255,0.10)'); g.addColorStop(1, 'rgba(0,0,0,0.32)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, cw, ch);
    // Gilt bands
    const gilt = light ? '#7a5a1c' : '#d9b65c';
    ctx.fillStyle = gilt;
    for (const y of [0.06, 0.088, 0.9, 0.928]) ctx.fillRect(0, ch * y, cw, Math.max(2, ch * (y === 0.06 || y === 0.9 ? 0.012 : 0.006)));
    // The title, read top to bottom as on an English spine
    ctx.save();
    ctx.translate(cw / 2, ch * 0.495);
    ctx.rotate(Math.PI / 2);
    const fit = spineLines(ctx, title, ch * 0.72, cw * 0.8);
    ctx.font = `700 ${fit.size}px ${fit.family}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = light ? '#1f1a14' : '#f7efdc';
    fit.lines.forEach((line, i) => ctx.fillText(line, 0, (i - (fit.lines.length - 1) / 2) * fit.size * 1.1));
    ctx.restore();
    // The owner's initial, stamped near the foot
    ctx.fillStyle = gilt;
    ctx.font = `700 ${Math.round(cw * 0.34)}px Georgia, serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(initial, cw / 2, ch * 0.962);
    return c;
}

function drawPlaque(name: string, title: string) {
    const { c, ctx } = canvas2d(1024, 200);
    const g = ctx.createLinearGradient(0, 0, 0, 200);
    g.addColorStop(0, '#3a2718'); g.addColorStop(1, '#22160d');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 1024, 200);
    ctx.strokeStyle = '#d9b65c';
    ctx.lineWidth = 6;
    ctx.strokeRect(14, 14, 996, 172);
    ctx.fillStyle = '#f1d68f';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 78px Georgia, serif';
    ctx.fillText(name.toUpperCase(), 512, 86);
    ctx.font = '600 34px Inter, system-ui, sans-serif';
    ctx.fillStyle = '#e8d2a2';
    ctx.fillText(title.toUpperCase().split('').join(String.fromCharCode(8202)), 512, 148);
    return c;
}

function drawLabel(text: string) {
    const { c, ctx } = canvas2d(640, 56);
    const g = ctx.createLinearGradient(0, 0, 0, 56);
    g.addColorStop(0, '#e6c77a'); g.addColorStop(0.5, '#b8913f'); g.addColorStop(1, '#8a6a28');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 640, 56);
    ctx.fillStyle = '#2b1d0c';
    ctx.font = '700 30px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text.toUpperCase().split('').join(String.fromCharCode(8202)), 320, 30);
    return c;
}

function drawFloor() {
    const { c, ctx } = canvas2d(1024, 1024);
    const r = rng(7);
    const plankH = 1024 / 8;
    for (let row = 0; row < 8; row++) {
        let x = -r() * 400;
        while (x < 1024) {
            const len = 300 + r() * 380;
            const l = 0.5 + r() * 0.12;
            ctx.fillStyle = `hsl(${28 + r() * 8}, ${38 + r() * 10}%, ${l * 62}%)`;
            ctx.fillRect(x, row * plankH, len, plankH);
            ctx.strokeStyle = 'rgba(40,22,10,0.25)';
            for (let k = 0; k < 6; k++) {
                ctx.lineWidth = 1 + r() * 1.5;
                ctx.beginPath();
                const y = row * plankH + r() * plankH;
                ctx.moveTo(x, y);
                ctx.bezierCurveTo(x + len * 0.3, y + (r() - 0.5) * 10, x + len * 0.6, y + (r() - 0.5) * 10, x + len, y);
                ctx.stroke();
            }
            ctx.fillStyle = 'rgba(30,16,6,0.55)';
            ctx.fillRect(x, row * plankH, 3, plankH);
            x += len;
        }
        ctx.fillStyle = 'rgba(30,16,6,0.6)';
        ctx.fillRect(0, row * plankH, 1024, 3);
    }
    return c;
}

function drawRug() {
    const { c, ctx } = canvas2d(768, 512);
    ctx.fillStyle = '#7d2f2a';
    ctx.fillRect(0, 0, 768, 512);
    ctx.strokeStyle = '#e3c27d'; ctx.lineWidth = 10; ctx.strokeRect(26, 26, 716, 460);
    ctx.strokeStyle = '#1f3557'; ctx.lineWidth = 22; ctx.strokeRect(56, 56, 656, 400);
    ctx.strokeStyle = '#e3c27d'; ctx.lineWidth = 4; ctx.strokeRect(80, 80, 608, 352);
    ctx.fillStyle = '#1f3557';
    ctx.beginPath(); ctx.moveTo(384, 140); ctx.lineTo(520, 256); ctx.lineTo(384, 372); ctx.lineTo(248, 256); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#e3c27d';
    ctx.beginPath(); ctx.moveTo(384, 190); ctx.lineTo(462, 256); ctx.lineTo(384, 322); ctx.lineTo(306, 256); ctx.closePath(); ctx.fill();
    return c;
}

const ROUTE_COLOURS = ['#46B9A2', '#D26900', '#3478CB', '#9161AD', '#CA0000', '#009500', '#09C0CA'];

/* A route map: the same lines on the poster and the laptop */
function routeLines(seed: number, w: number, h: number) {
    const r = rng(seed);
    return ROUTE_COLOURS.map(color => {
        const pts: [number, number][] = [];
        let x = r() * w, y = r() * h;
        const horizontal = r() > 0.5;
        for (let i = 0; i < 6; i++) {
            pts.push([x, y]);
            if ((i % 2 === 0) === horizontal) x = Math.min(w * 0.95, Math.max(w * 0.05, x + (r() - 0.5) * w * 0.7));
            else y = Math.min(h * 0.92, Math.max(h * 0.1, y + (r() - 0.5) * h * 0.7));
        }
        return { color, pts };
    });
}
function strokeRoute(ctx: CanvasRenderingContext2D, pts: [number, number][]) {
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.stroke();
}
function pointAlong(pts: [number, number][], t: number): [number, number] {
    const segs = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]));
    let d = ((t % 1) + 1) % 1 * segs.reduce((a, b) => a + b, 0);
    for (let i = 0; i < segs.length; i++) {
        if (d <= segs[i]) { const k = d / segs[i]; return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * k, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * k]; }
        d -= segs[i];
    }
    return pts[pts.length - 1];
}

function drawPoster(title: string, line: string) {
    const { c, ctx } = canvas2d(560, 760);
    ctx.fillStyle = '#f3ead6';
    ctx.fillRect(0, 0, 560, 760);
    ctx.fillStyle = '#003DA5';
    ctx.fillRect(0, 0, 560, 150);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.font = '800 58px Inter, system-ui, sans-serif';
    ctx.fillText(title.toUpperCase(), 280, 92);
    ctx.font = '600 22px Inter, system-ui, sans-serif';
    ctx.fillStyle = '#cfe0ff';
    ctx.fillText('ROUTE MAP', 280, 128);
    ctx.save();
    ctx.translate(40, 190);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const route of routeLines(11, 480, 430)) {
        ctx.strokeStyle = route.color; ctx.lineWidth = 9;
        strokeRoute(ctx, route.pts);
        ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#1f1a14'; ctx.lineWidth = 3;
        for (const [x, y] of route.pts) { ctx.beginPath(); ctx.arc(x, y, 7, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
    }
    ctx.restore();
    ctx.fillStyle = '#1f1a14';
    ctx.font = 'italic 600 26px Georgia, serif';
    ctx.fillText(line, 280, 690);
    ctx.font = '600 16px Inter, system-ui, sans-serif';
    ctx.fillStyle = '#6b5c45';
    ctx.fillText('REGINA · SASKATCHEWAN', 280, 726);
    return c;
}

/* The view from the window: sky, the Regina skyline, a snowy street and the occasional bus */
function makeWindowView(anisotropy: number) {
    const W = 512, H = 512;
    const { c, ctx } = canvas2d(W, H);
    const r = rng(3);
    const buildings = Array.from({ length: 16 }, (_, i) => ({
        x: i * 34 - 10 + r() * 10, w: 26 + r() * 30, h: 70 + r() * 190, tone: r(),
        lit: Array.from({ length: 30 }, () => r() > 0.55),
    })).sort((a, b) => b.h - a.h);
    const flakes = Array.from({ length: 90 }, () => ({ x: r() * W, y: r() * H, s: 1 + r() * 2.2, v: 18 + r() * 30, drift: r() * 6 }));
    const texture = toTexture(c, anisotropy);

    function draw(time: number, night: number) {
        const sky = ctx.createLinearGradient(0, 0, 0, H * 0.7);
        sky.addColorStop(0, mix('#7fb6ee', '#081430', night));
        sky.addColorStop(1, mix('#dcefff', '#223563', night));
        ctx.fillStyle = sky;
        ctx.fillRect(0, 0, W, H);
        // Moon and stars at night, a low winter sun by day
        ctx.globalAlpha = night;
        ctx.fillStyle = '#fff6d8';
        ctx.beginPath(); ctx.arc(400, 90, 30, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = mix('#7fb6ee', '#081430', night);
        ctx.beginPath(); ctx.arc(388, 82, 26, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ffffff';
        for (let i = 0; i < 40; i++) ctx.fillRect((i * 97) % W, (i * 53) % 220, 1.6, 1.6);
        ctx.globalAlpha = 1 - night;
        ctx.fillStyle = '#fff3c4';
        ctx.beginPath(); ctx.arc(120, 120, 34, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 1;
        // Skyline
        const ground = H * 0.72;
        for (const b of buildings) {
            ctx.fillStyle = mix(b.tone > 0.5 ? '#8a97ad' : '#6f7d95', b.tone > 0.5 ? '#141c33' : '#0e152a', night);
            ctx.fillRect(b.x, ground - b.h, b.w, b.h);
            let k = 0;
            for (let wy = ground - b.h + 10; wy < ground - 12; wy += 16) {
                for (let wx = b.x + 5; wx < b.x + b.w - 8; wx += 10) {
                    const on = b.lit[k++ % b.lit.length];
                    ctx.fillStyle = on ? mix('#c9d6e8', '#ffd479', night) : mix('#a8b5c9', '#1b2440', night);
                    ctx.fillRect(wx, wy, 5, 7);
                }
            }
        }
        // Snowy street
        ctx.fillStyle = mix('#f2f6fb', '#9aa8c4', night);
        ctx.fillRect(0, ground, W, H - ground);
        ctx.fillStyle = mix('#5e6672', '#2a3040', night);
        ctx.fillRect(0, ground + 40, W, 64);
        ctx.fillStyle = mix('#f7e27a', '#c9b45c', night);
        for (let x = (-(time * 40) % 60); x < W; x += 60) ctx.fillRect(x, ground + 70, 30, 4);
        // The bus: across and gone every twelve seconds
        const t = (time % 12) / 12;
        const bx = -200 + t * (W + 400);
        const by = ground + 18;
        ctx.fillStyle = '#0a63e8';
        roundRect(ctx, bx, by, 170, 62, 10); ctx.fill();
        ctx.fillStyle = '#003DA5';
        ctx.fillRect(bx, by + 44, 170, 8);
        ctx.fillStyle = night > 0.5 ? '#ffe7a3' : '#cfe6ff';
        for (let i = 0; i < 5; i++) ctx.fillRect(bx + 12 + i * 30, by + 10, 22, 22);
        ctx.fillStyle = '#ffb000';
        ctx.fillRect(bx + 150, by + 10, 14, 10);
        ctx.fillStyle = '#1b1b1b';
        for (const wx of [bx + 34, bx + 132]) { ctx.beginPath(); ctx.arc(wx, by + 62, 11, 0, Math.PI * 2); ctx.fill(); }
        if (night > 0.3) {
            ctx.globalAlpha = night * 0.6;
            const beam = ctx.createLinearGradient(bx + 170, 0, bx + 280, 0);
            beam.addColorStop(0, 'rgba(255,240,180,0.9)'); beam.addColorStop(1, 'rgba(255,240,180,0)');
            ctx.fillStyle = beam;
            ctx.beginPath(); ctx.moveTo(bx + 168, by + 40); ctx.lineTo(bx + 290, by + 30); ctx.lineTo(bx + 290, by + 70); ctx.closePath(); ctx.fill();
            ctx.globalAlpha = 1;
        }
        // Snow
        ctx.fillStyle = '#ffffff';
        for (const f of flakes) {
            const y = (f.y + time * f.v) % H;
            const x = (f.x + Math.sin(time + f.drift) * 6) % W;
            ctx.globalAlpha = 0.85;
            ctx.beginPath(); ctx.arc(x, y, f.s, 0, Math.PI * 2); ctx.fill();
        }
        ctx.globalAlpha = 1;
        texture.needsUpdate = true;
    }
    return { texture, draw };
}

/* The laptop: a dark route map with buses moving along it */
function makeLaptopScreen(anisotropy: number) {
    const W = 384, H = 256;
    const { c, ctx } = canvas2d(W, H);
    const routes = routeLines(23, W - 40, H - 70);
    const texture = toTexture(c, anisotropy);
    function draw(time: number) {
        ctx.fillStyle = '#0f1b2d';
        ctx.fillRect(0, 0, W, H);
        ctx.strokeStyle = 'rgba(255,255,255,0.05)'; ctx.lineWidth = 1;
        for (let x = 0; x < W; x += 24) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
        for (let y = 0; y < H; y += 24) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
        ctx.fillStyle = '#003DA5';
        ctx.fillRect(0, 0, W, 34);
        ctx.fillStyle = '#ffffff';
        ctx.font = '700 17px Inter, system-ui, sans-serif';
        ctx.fillText('Transit Regina', 14, 23);
        ctx.fillStyle = '#7CFFB2';
        ctx.beginPath(); ctx.arc(W - 64, 17, 5, 0, Math.PI * 2); ctx.fill();
        ctx.font = '600 13px Inter, system-ui, sans-serif';
        ctx.fillText('LIVE', W - 52, 22);
        ctx.save();
        ctx.translate(20, 50);
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        routes.forEach((route, i) => {
            ctx.strokeStyle = route.color; ctx.lineWidth = 4; ctx.globalAlpha = 0.85;
            strokeRoute(ctx, route.pts);
            ctx.globalAlpha = 1;
            const [x, y] = pointAlong(route.pts, time * 0.05 + i * 0.37);
            ctx.fillStyle = '#ffffff';
            ctx.beginPath(); ctx.arc(x, y, 6, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = route.color;
            ctx.beginPath(); ctx.arc(x, y, 3.5, 0, Math.PI * 2); ctx.fill();
        });
        ctx.restore();
        texture.needsUpdate = true;
    }
    return { texture, draw };
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
}
const _a = new THREE.Color(), _b = new THREE.Color();
function mix(day: string, night: string, t: number) {
    return '#' + _a.set(day).lerp(_b.set(night), t).getHexString();
}

interface BookState {
    id: string;
    mesh: THREE.Mesh;
    cover: THREE.MeshStandardMaterial;
    spine: THREE.MeshStandardMaterial;
    baseColor: THREE.Color;
    baseZ: number;
    out: number;
    dim: number;
    glow: number;
    turn: number;
}

export function createLibraryScene(canvas: HTMLCanvasElement, options: LibrarySceneOptions) {
    const touchDevice = window.matchMedia('(pointer: coarse)').matches;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    const maxRatio = Math.min(window.devicePixelRatio, touchDevice ? 1.5 : 2);
    renderer.setPixelRatio(maxRatio);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setClearColor(0x000000, 0);
    const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());

    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.rotateSpeed = 0.55;
    controls.zoomSpeed = 0.9;
    controls.zoomToCursor = true;
    controls.screenSpacePanning = true;
    controls.minZoom = 0.85;
    controls.maxZoom = 3.6;
    controls.minPolarAngle = 0.55;
    controls.maxPolarAngle = 1.32;
    controls.minAzimuthAngle = -0.02;
    controls.maxAzimuthAngle = 1.5;
    controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
    const placeCamera = (target: THREE.Vector3, azimuth: number, polar: number) => {
        const offset = new THREE.Vector3().setFromSphericalCoords(60, polar, azimuth);
        camera.position.copy(target).add(offset);
        controls.target.copy(target);
        camera.lookAt(target);
    };
    placeCamera(HOME.target, HOME.azimuth, HOME.polar);
    camera.zoom = HOME.zoom;

    /* ── Materials ── */
    const disposables: { dispose(): void }[] = [];
    const std = (color: THREE.ColorRepresentation, roughness = 0.8, extra: THREE.MeshStandardMaterialParameters = {}) => {
        const m = new THREE.MeshStandardMaterial({ color, roughness, metalness: 0, ...extra });
        disposables.push(m);
        return m;
    };
    const tex = (c: HTMLCanvasElement) => { const t = toTexture(c, anisotropy); disposables.push(t); return t; };
    const plaster = std('#e8dccb', 0.95);
    const plasterBack = std('#e2d4c0', 0.95);
    const panelWood = std('#6e4a30', 0.7);
    const panelWoodLight = std('#7c5639', 0.65);
    const trim = std('#f4efe6', 0.6);
    const caseWood = std('#5a3a24', 0.62);
    const caseWoodDark = std('#3e2717', 0.7);
    const pages = std('#efe4c8', 0.9);
    const brass = std('#c9a24a', 0.35, { metalness: 0.75 });
    const black = std('#1d1b19', 0.5);

    const room = new THREE.Group();
    scene.add(room);
    const box = (w: number, h: number, d: number, mat: THREE.Material | THREE.Material[], x: number, y: number, z: number, cast = true, parent: THREE.Object3D = room) => {
        const geo = new THREE.BoxGeometry(w, h, d);
        disposables.push(geo);
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(x, y, z);
        mesh.castShadow = cast;
        mesh.receiveShadow = true;
        parent.add(mesh);
        return mesh;
    };
    const cyl = (rt: number, rb: number, h: number, mat: THREE.Material, x: number, y: number, z: number, seg = 24, parent: THREE.Object3D = room) => {
        const geo = new THREE.CylinderGeometry(rt, rb, h, seg);
        disposables.push(geo);
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(x, y, z);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        parent.add(mesh);
        return mesh;
    };

    /* ── The room: floor, two walls (the near two are cut away), window ── */
    const floorTex = tex(drawFloor());
    floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping;
    floorTex.repeat.set(2.2, 2.2);
    const floorTop = std('#ffffff', 0.7, { map: floorTex });
    const floorEdge = std('#3b2617', 0.8);
    const W = ROOM.maxX - ROOM.minX + ROOM.wall, D = ROOM.maxZ - ROOM.minZ + ROOM.wall;
    box(W, 0.45, D, [floorEdge, floorEdge, floorTop, floorEdge, floorEdge, floorEdge], ROOM.minX + (ROOM.maxX - ROOM.minX - ROOM.wall) / 2, -0.225, ROOM.minZ + (ROOM.maxZ - ROOM.minZ - ROOM.wall) / 2, false);
    // Back wall
    const wx = (ROOM.minX - ROOM.wall + ROOM.maxX) / 2;
    box(W, ROOM.h, ROOM.wall, plasterBack, wx, ROOM.h / 2, ROOM.minZ - ROOM.wall / 2, false);
    // Left wall, built around the window opening
    const lx = ROOM.minX - ROOM.wall / 2;
    const leftWall = (z0: number, z1: number, y0: number, y1: number) => box(ROOM.wall, y1 - y0, z1 - z0, plaster, lx, (y0 + y1) / 2, (z0 + z1) / 2, false);
    leftWall(ROOM.minZ, ROOM.maxZ, 0, WINDOW.y0);
    leftWall(ROOM.minZ, ROOM.maxZ, WINDOW.y1, ROOM.h);
    leftWall(ROOM.minZ, WINDOW.z0, WINDOW.y0, WINDOW.y1);
    leftWall(WINDOW.z1, ROOM.maxZ, WINDOW.y0, WINDOW.y1);
    // Wooden panelling below a chair rail, and skirting
    const PANEL_H = 2.0;
    box(ROOM.maxX - ROOM.minX, PANEL_H, 0.05, panelWood, (ROOM.minX + ROOM.maxX) / 2, PANEL_H / 2, ROOM.minZ + 0.025, false);
    box(0.05, PANEL_H, ROOM.maxZ - ROOM.minZ, panelWood, ROOM.minX + 0.025, PANEL_H / 2, (ROOM.minZ + ROOM.maxZ) / 2, false);
    box(ROOM.maxX - ROOM.minX, 0.1, 0.1, trim, (ROOM.minX + ROOM.maxX) / 2, PANEL_H, ROOM.minZ + 0.05, false);
    box(0.1, 0.1, ROOM.maxZ - ROOM.minZ, trim, ROOM.minX + 0.05, PANEL_H, (ROOM.minZ + ROOM.maxZ) / 2, false);
    box(ROOM.maxX - ROOM.minX, 0.12, 0.1, trim, (ROOM.minX + ROOM.maxX) / 2, ROOM.h - 0.06, ROOM.minZ + 0.05, false);
    box(0.1, 0.12, ROOM.maxZ - ROOM.minZ, trim, ROOM.minX + 0.05, ROOM.h - 0.06, (ROOM.minZ + ROOM.maxZ) / 2, false);
    // Raised panels along the left wall (the back wall's are hidden by the bookcases)
    for (let z = ROOM.minZ + 0.45; z < ROOM.maxZ - 1.2; z += 1.6) {
        box(0.035, 1.25, 1.25, panelWoodLight, ROOM.minX + 0.065, 0.95, z + 0.7, false);
    }

    // The window: what is outside, the frame and the sill
    const view = makeWindowView(anisotropy);
    disposables.push(view.texture);
    const viewMat = new THREE.MeshBasicMaterial({ map: view.texture, toneMapped: false });
    disposables.push(viewMat);
    const viewGeo = new THREE.PlaneGeometry(WINDOW.z1 - WINDOW.z0, WINDOW.y1 - WINDOW.y0);
    disposables.push(viewGeo);
    const viewPlane = new THREE.Mesh(viewGeo, viewMat);
    viewPlane.rotation.y = Math.PI / 2;
    viewPlane.position.set(ROOM.minX - ROOM.wall + 0.04, (WINDOW.y0 + WINDOW.y1) / 2, (WINDOW.z0 + WINDOW.z1) / 2);
    room.add(viewPlane);
    const wz = (WINDOW.z0 + WINDOW.z1) / 2, wy = (WINDOW.y0 + WINDOW.y1) / 2;
    const frameX = ROOM.minX + 0.02;
    box(0.14, 0.14, WINDOW.z1 - WINDOW.z0 + 0.28, trim, frameX, WINDOW.y1 + 0.07, wz, false);
    box(0.14, 0.14, WINDOW.z1 - WINDOW.z0 + 0.28, trim, frameX, WINDOW.y0 - 0.07, wz, false);
    box(0.14, WINDOW.y1 - WINDOW.y0, 0.14, trim, frameX, wy, WINDOW.z0 - 0.07, false);
    box(0.14, WINDOW.y1 - WINDOW.y0, 0.14, trim, frameX, wy, WINDOW.z1 + 0.07, false);
    box(0.06, WINDOW.y1 - WINDOW.y0, 0.07, trim, ROOM.minX - ROOM.wall / 2, wy, wz, false);
    box(0.06, 0.07, WINDOW.z1 - WINDOW.z0, trim, ROOM.minX - ROOM.wall / 2, wy + 0.3, wz, false);
    box(0.45, 0.1, WINDOW.z1 - WINDOW.z0 + 0.5, trim, ROOM.minX + 0.12, WINDOW.y0 - 0.17, wz);
    // A small plant on the sill
    const potMat = std('#b5603c', 0.8);
    const leafMat = std('#3f7d3a', 0.75);
    cyl(0.16, 0.12, 0.3, potMat, ROOM.minX + 0.2, WINDOW.y0 - 0.12 + 0.15, wz + 1.15);
    for (let i = 0; i < 5; i++) {
        const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8), leafMat);
        disposables.push(leaf.geometry);
        leaf.scale.set(0.6, 1.6, 0.6);
        leaf.position.set(ROOM.minX + 0.2 + Math.sin(i * 1.3) * 0.08, WINDOW.y0 + 0.32, wz + 1.15 + Math.cos(i * 1.3) * 0.08);
        leaf.rotation.set(Math.sin(i) * 0.5, 0, Math.cos(i) * 0.5);
        leaf.castShadow = true;
        room.add(leaf);
    }

    // The route poster and a clock on the left wall
    const posterMat = std('#ffffff', 0.85, { map: tex(drawPoster(options.poster.title, options.poster.line)) });
    box(0.06, 2.75, 2.05, black, ROOM.minX + 0.04, 4.15, -3.55, false);
    const poster = box(0.02, 2.55, 1.85, [posterMat, posterMat, posterMat, posterMat, posterMat, posterMat], ROOM.minX + 0.08, 4.15, -3.55, false);
    poster.material = [posterMat, black, black, black, black, black];
    const clockFace = (() => {
        const { c, ctx } = canvas2d(256, 256);
        ctx.fillStyle = '#fbf6ea'; ctx.beginPath(); ctx.arc(128, 128, 124, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#2a2118';
        for (let i = 0; i < 12; i++) {
            const a = (i / 12) * Math.PI * 2;
            ctx.save(); ctx.translate(128 + Math.sin(a) * 100, 128 - Math.cos(a) * 100); ctx.rotate(a);
            ctx.fillRect(-3, -10, 6, i % 3 === 0 ? 22 : 12); ctx.restore();
        }
        ctx.font = '700 18px Georgia, serif'; ctx.textAlign = 'center'; ctx.fillText('REGINA', 128, 176);
        return c;
    })();
    const clockGroup = new THREE.Group();
    clockGroup.position.set(ROOM.minX + 0.06, 4.7, 3.45);
    clockGroup.rotation.y = Math.PI / 2;
    room.add(clockGroup);
    const ring = cyl(0.62, 0.62, 0.1, brass, 0, 0, 0, 40, clockGroup);
    ring.rotation.x = Math.PI / 2;
    const faceMat = std('#ffffff', 0.6, { map: tex(clockFace) });
    const faceGeo = new THREE.CircleGeometry(0.55, 40);
    disposables.push(faceGeo);
    const face = new THREE.Mesh(faceGeo, faceMat);
    face.position.z = 0.056;
    clockGroup.add(face);
    const hand = (len: number, width: number) => {
        const pivot = new THREE.Group();
        pivot.position.z = 0.07;
        box(width, len, 0.015, black, 0, len / 2 - 0.05, 0, false, pivot);
        clockGroup.add(pivot);
        return pivot;
    };
    const hourHand = hand(0.3, 0.05), minuteHand = hand(0.44, 0.032);
    const setClock = () => {
        const now = new Date();
        const m = now.getMinutes() + now.getSeconds() / 60;
        minuteHand.rotation.z = -(m / 60) * Math.PI * 2;
        hourHand.rotation.z = -(((now.getHours() % 12) + m / 60) / 12) * Math.PI * 2;
    };
    setClock();

    /* ── The bookcases ── */
    const books: BookState[] = [];
    const pickables: THREE.Object3D[] = [];
    const caseX = options.cases.length === 1 ? [0] : [-2.95, 2.95];
    const caseCentres: THREE.Vector3[] = [];
    options.cases.forEach((bc, ci) => {
        const cx = caseX[ci] ?? 0;
        const z0 = ROOM.minZ;                      // back of the case, against the wall
        const zc = z0 + CASE.d / 2;
        caseCentres.push(new THREE.Vector3(cx, CASE.h / 2, zc + 0.6));
        const backing = std(bc.backing, 0.85);
        // Carcass
        box(CASE.side, CASE.h, CASE.d, caseWood, cx - CASE.w / 2 + CASE.side / 2, CASE.h / 2, zc);
        box(CASE.side, CASE.h, CASE.d, caseWood, cx + CASE.w / 2 - CASE.side / 2, CASE.h / 2, zc);
        box(CASE.w, CASE.base, CASE.d, caseWoodDark, cx, CASE.base / 2, zc);
        box(CASE.w + 0.2, CASE.top, CASE.d + 0.12, caseWood, cx, CASE.h - CASE.top / 2, zc + 0.04);
        box(CASE.w + 0.3, 0.08, CASE.d + 0.18, caseWood, cx, CASE.h + 0.04, zc + 0.05);
        box(CASE.w - 2 * CASE.side, CASE.h - CASE.base - CASE.top, CASE.back, backing, cx, CASE.base + (CASE.h - CASE.base - CASE.top) / 2, z0 + CASE.back / 2, false);
        for (let j = 0; j < 3; j++) box(CASE.w - 2 * CASE.side, CASE.board, CASE.d - CASE.back, caseWood, cx, shelfFloor(j) - CASE.board / 2, zc + CASE.back / 2);
        // The founder's name on a plaque above the case
        const plaqueMat = std('#ffffff', 0.5, { map: tex(drawPlaque(bc.name, bc.title)) });
        const plaque = box(3.3, 0.64, 0.06, [caseWoodDark, caseWoodDark, caseWoodDark, caseWoodDark, plaqueMat, caseWoodDark], cx, CASE.h + 0.62, ROOM.minZ + 0.05, false);
        plaque.userData.caseOwner = bc.owner;
        pickables.push(plaque);

        const innerLeft = cx - CASE.w / 2 + CASE.side;
        const innerW = CASE.w - 2 * CASE.side;
        const initial = bc.name.trim()[0]?.toUpperCase() ?? '';
        bc.shelves.slice(0, 4).forEach((shelf, j) => {
            const floorY = shelfFloor(j);
            // Brass label on the edge the shelf stands on
            const labelMat = std('#ffffff', 0.4, { map: tex(drawLabel(shelf.label)), metalness: 0.3 });
            const labelY = j === 3 ? CASE.base * 0.55 : floorY - CASE.board / 2;
            box(1.9, j === 3 ? 0.17 : 0.085, 0.012, [brass, brass, brass, brass, labelMat, brass], cx, labelY, zc + CASE.d / 2 + 0.008, false);

            const sizes = shelf.books.map(b => {
                const r = rng(hash(b.id));
                return { t: 0.27 + r() * 0.17, h: SHELF_H * (0.66 + r() * 0.24), d: 0.78 + r() * 0.12, colour: bc.palette[Math.floor(r() * bc.palette.length)] };
            });
            const gap = 0.012, pad = 0.1;
            const total = sizes.reduce((s, b) => s + b.t + gap, 0);
            const squeeze = Math.min(1, (innerW - 2 * pad - 0.5) / total);
            let x = innerLeft + pad;
            shelf.books.forEach((b, k) => {
                const s = sizes[k];
                const t = s.t * squeeze;
                const spineTex = tex(drawSpine(b.spine, s.colour, initial, t, s.h));
                const spine = std('#ffffff', 0.55, { map: spineTex, emissive: '#ffffff', emissiveMap: spineTex, emissiveIntensity: 0 });
                const cover = std(s.colour, 0.6);
                const geo = new THREE.BoxGeometry(t, s.h, s.d);
                disposables.push(geo);
                const mesh = new THREE.Mesh(geo, [cover, cover, pages, pages, spine, pages]);
                const zFront = zc + CASE.d / 2 - 0.05;
                const baseZ = zFront - s.d / 2;
                mesh.position.set(x + t / 2, floorY + s.h / 2, baseZ);
                mesh.castShadow = true;
                mesh.receiveShadow = true;
                mesh.userData.bookId = b.id;
                room.add(mesh);
                pickables.push(mesh);
                books.push({ id: b.id, mesh, cover, spine, baseColor: new THREE.Color(s.colour), baseZ, out: 0, dim: 0, glow: 0, turn: 0 });
                x += t + gap;
            });
            // A brass bookend holds the row up; spare room gets a small stack lying flat
            box(0.04, 0.55, 0.5, brass, x + 0.04, floorY + 0.275, zc + 0.15);
            const spare = innerLeft + innerW - pad - (x + 0.1);
            if (spare > 0.9) {
                const r = rng(hash(bc.owner + j));
                let y = floorY;
                for (let k = 0; k < 3; k++) {
                    const h = 0.12 + r() * 0.06;
                    const flat = box(Math.min(spare - 0.15, 0.95 - k * 0.06), h, 0.62 - k * 0.04, std(bc.palette[Math.floor(r() * bc.palette.length)], 0.65), x + 0.12 + spare / 2, y + h / 2, zc + 0.12);
                    flat.rotation.y = (r() - 0.5) * 0.25;
                    y += h;
                }
            }
        });

        // A strip light under the top, and a lamp that lights this case at night
        const strip = box(CASE.w - 0.5, 0.03, 0.05, std('#fff1c9', 0.3, { emissive: '#ffd27a', emissiveIntensity: 0 }), cx, CASE.h - CASE.top - 0.03, zc + CASE.d / 2 - 0.12, false);
        strip.userData.strip = true;
    });

    /* ── The desk, its lamp, a laptop and a model bus ── */
    const deskX = 0.3, deskZ = 2.2, deskY = 1.3;
    const deskWood = std('#6b4329', 0.55);
    const deskTopGeo = new RoundedBoxGeometry(3.9, 0.14, 1.9, 3, 0.04);
    disposables.push(deskTopGeo);
    const deskTop = new THREE.Mesh(deskTopGeo, deskWood);
    deskTop.position.set(deskX, deskY, deskZ);
    deskTop.castShadow = deskTop.receiveShadow = true;
    room.add(deskTop);
    for (const [dx, dz] of [[-1.8, -0.8], [1.8, -0.8], [-1.8, 0.8], [1.8, 0.8]]) box(0.12, deskY - 0.07, 0.12, caseWoodDark, deskX + dx, (deskY - 0.07) / 2, deskZ + dz);
    box(1.3, 0.5, 1.75, caseWood, deskX + 1.15, deskY - 0.35, deskZ);   // drawers
    box(0.3, 0.04, 0.04, brass, deskX + 1.15, deskY - 0.35, deskZ + 0.9);

    // Laptop
    const screen = makeLaptopScreen(anisotropy);
    disposables.push(screen.texture);
    const aluminium = std('#b9bec6', 0.35, { metalness: 0.6 });
    const laptop = new THREE.Group();
    laptop.position.set(deskX - 0.2, deskY + 0.07, deskZ - 0.05);
    laptop.rotation.y = 0.25;
    room.add(laptop);
    box(1.15, 0.04, 0.78, aluminium, 0, 0.02, 0, true, laptop);
    const lid = new THREE.Group();
    lid.position.set(0, 0.04, -0.39);
    lid.rotation.x = -0.28;
    laptop.add(lid);
    const screenMat = new THREE.MeshBasicMaterial({ map: screen.texture, toneMapped: false });
    disposables.push(screenMat);
    box(1.15, 0.76, 0.03, [aluminium, aluminium, aluminium, aluminium, screenMat, aluminium], 0, 0.38, 0, true, lid);

    // Mug
    const mugMat = std('#f2efe8', 0.4);
    cyl(0.12, 0.11, 0.24, mugMat, deskX - 1.35, deskY + 0.19, deskZ + 0.35);
    cyl(0.1, 0.1, 0.02, std('#4a2c16', 0.3), deskX - 1.35, deskY + 0.3, deskZ + 0.35);

    // A model bus in Regina blue
    const toy = new THREE.Group();
    toy.position.set(deskX + 1.2, deskY + 0.07, deskZ + 0.35);
    toy.rotation.y = -0.5;
    room.add(toy);
    const busBodyGeo = new RoundedBoxGeometry(0.95, 0.32, 0.3, 3, 0.05);
    disposables.push(busBodyGeo);
    const busBody = new THREE.Mesh(busBodyGeo, std('#0a63e8', 0.45));
    busBody.position.y = 0.22;
    busBody.castShadow = true;
    toy.add(busBody);
    box(0.84, 0.1, 0.305, std('#cfe6ff', 0.2, { emissive: '#ffe7a3', emissiveIntensity: 0 }), 0, 0.27, 0, false, toy).userData.busWindows = true;
    box(0.95, 0.05, 0.305, std('#003DA5', 0.5), 0, 0.12, 0, false, toy);
    for (const [bx, bz] of [[-0.3, 0.15], [0.3, 0.15], [-0.3, -0.15], [0.3, -0.15]]) {
        const wheel = cyl(0.07, 0.07, 0.05, black, bx, 0.07, bz, 16, toy);
        wheel.rotation.x = Math.PI / 2;
    }

    // Desk lamp
    const lampMetal = std('#2f4f3a', 0.4, { metalness: 0.5 });
    const deskLamp = new THREE.Group();
    deskLamp.position.set(deskX - 1.45, deskY + 0.07, deskZ - 0.55);
    room.add(deskLamp);
    cyl(0.22, 0.25, 0.06, lampMetal, 0, 0.03, 0, 24, deskLamp);
    const arm = cyl(0.025, 0.025, 0.9, brass, 0.08, 0.48, 0, 8, deskLamp);
    arm.rotation.z = -0.2;
    const shadeGeo = new THREE.ConeGeometry(0.26, 0.3, 24, 1, true);
    disposables.push(shadeGeo);
    const shade = new THREE.Mesh(shadeGeo, std('#2f4f3a', 0.4, { metalness: 0.5, side: THREE.DoubleSide }));
    shade.position.set(0.22, 0.92, 0.05);
    shade.rotation.z = -0.5;
    shade.castShadow = true;
    deskLamp.add(shade);
    const bulbMat = std('#fff6dd', 0.2, { emissive: '#ffd58a', emissiveIntensity: 0 });
    const bulbGeo = new THREE.SphereGeometry(0.08, 12, 10);
    disposables.push(bulbGeo);
    const bulb = new THREE.Mesh(bulbGeo, bulbMat);
    bulb.position.set(0.26, 0.84, 0.05);
    deskLamp.add(bulb);

    // Chair
    const seatMat = std('#7d2f2a', 0.8);
    const chair = new THREE.Group();
    chair.position.set(deskX - 0.3, 0, deskZ + 1.45);
    chair.rotation.y = 0.15;
    room.add(chair);
    box(1.1, 0.14, 1.0, seatMat, 0, 0.82, 0, true, chair);
    box(1.1, 1.0, 0.14, seatMat, 0, 1.35, 0.46, true, chair);
    for (const [dx, dz] of [[-0.45, -0.4], [0.45, -0.4], [-0.45, 0.4], [0.45, 0.4]]) box(0.08, 0.76, 0.08, caseWoodDark, dx, 0.38, dz, true, chair);

    // Rug
    const rugMat = std('#ffffff', 0.95, { map: tex(drawRug()) });
    box(6.2, 0.03, 4.4, [rugMat, rugMat, rugMat, rugMat, rugMat, rugMat], 0.2, 0.015, 2.2, false).receiveShadow = true;

    // A reading lamp in the back-left corner
    const floorLamp = new THREE.Group();
    floorLamp.position.set(-6.25, 0, -4.15);
    room.add(floorLamp);
    cyl(0.3, 0.34, 0.06, black, 0, 0.03, 0, 24, floorLamp);
    cyl(0.03, 0.03, 4.6, brass, 0, 2.3, 0, 8, floorLamp);
    const fShadeGeo = new THREE.CylinderGeometry(0.38, 0.55, 0.6, 24, 1, true);
    disposables.push(fShadeGeo);
    const fShadeMat = std('#f3e3c0', 0.9, { side: THREE.DoubleSide, emissive: '#ffcf7a', emissiveIntensity: 0 });
    const fShade = new THREE.Mesh(fShadeGeo, fShadeMat);
    fShade.position.y = 4.75;
    fShade.castShadow = true;
    floorLamp.add(fShade);

    // A big plant in the back-right corner
    const bigPot = cyl(0.42, 0.32, 0.8, std('#d9d2c5', 0.7), 6.3, 0.4, -4.2);
    bigPot.castShadow = true;
    const r = rng(42);
    for (let i = 0; i < 9; i++) {
        const leafGeo = new THREE.SphereGeometry(0.32, 12, 10);
        disposables.push(leafGeo);
        const leaf = new THREE.Mesh(leafGeo, leafMat);
        const a = (i / 9) * Math.PI * 2;
        leaf.scale.set(0.5, 1.9, 0.25);
        leaf.position.set(6.3 + Math.cos(a) * 0.3, 1.4 + r() * 0.9, -4.2 + Math.sin(a) * 0.3);
        leaf.rotation.set(Math.sin(a) * 0.55, a, -Math.cos(a) * 0.55);
        leaf.castShadow = true;
        room.add(leaf);
    }

    /* ── Light ── */
    const hemi = new THREE.HemisphereLight('#fff4e2', '#7a5a3e', 1.1);
    scene.add(hemi);
    const sun = new THREE.DirectionalLight('#fff0d6', 2.2);
    sun.position.set(-9, 15, 11);
    sun.castShadow = true;
    sun.shadow.mapSize.set(touchDevice ? 1024 : 2048, touchDevice ? 1024 : 2048);
    Object.assign(sun.shadow.camera, { left: -11, right: 11, top: 11, bottom: -11, near: 1, far: 50 });
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.02;
    scene.add(sun);
    const lamps = [
        { light: new THREE.PointLight('#ffc978', 0, 0, 1.6), at: new THREE.Vector3(deskX - 1.2, deskY + 0.8, deskZ - 0.5), night: 9 },
        { light: new THREE.PointLight('#ffc978', 0, 0, 1.6), at: new THREE.Vector3(-6.25, 4.6, -4.15), night: 12 },
        ...caseX.slice(0, options.cases.length).map(cx => ({ light: new THREE.PointLight('#ffd89a', 0, 0, 1.7), at: new THREE.Vector3(cx, 5.2, -2.3), night: 11 })),
    ];
    for (const l of lamps) { l.light.position.copy(l.at); scene.add(l.light); }
    const strips = room.children.filter(o => o.userData.strip) as THREE.Mesh[];
    const busWindows = toy.children.find(o => o.userData.busWindows) as THREE.Mesh;

    /* ── State the page sets ── */
    let night = options.night ? 1 : 0;
    let nightGoal = night;
    let hovered: Hit = null;
    let openId: string | null = null;
    let lit: Set<string> | null = null;
    let inset = 0, insetGoal = 0;
    // A camera move in progress (opening a book, closing it, or "reset view")
    let flight: { target: THREE.Vector3; zoom: number; azimuth?: number; polar?: number } | null = null;
    let beforeOpen: { target: THREE.Vector3; zoom: number } | null = null;
    controls.addEventListener('start', () => { flight = null; });

    /* ── Size ── */
    const VIEW = { w: 20, h: 12.6 };
    let width = 1, height = 1;
    function resize() {
        width = Math.max(1, canvas.clientWidth);
        height = Math.max(1, canvas.clientHeight);
        renderer.setSize(width, height, false);
        const aspect = width / height;
        const halfH = Math.max(VIEW.h / 2, VIEW.w / 2 / aspect);
        camera.left = -halfH * aspect; camera.right = halfH * aspect;
        camera.top = halfH; camera.bottom = -halfH;
        applyInset();
    }
    function applyInset() {
        if (inset < 0.5) camera.clearViewOffset();
        else camera.setViewOffset(width + inset, height, inset, 0, width, height);
        camera.updateProjectionMatrix();
    }
    const resizeObserver = new ResizeObserver(() => { resize(); dirty = true; });
    resizeObserver.observe(canvas);
    resize();

    /* ── Pointer: hover and click (a drag is not a click) ── */
    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    let pointerMoved = false;
    let pointerInside = false;
    let down: { x: number; y: number; t: number } | null = null;
    const hitAt = (clientX: number, clientY: number): Hit => {
        const rect = canvas.getBoundingClientRect();
        ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
        raycaster.setFromCamera(ndc, camera);
        const hit = raycaster.intersectObjects(pickables, false)[0]?.object;
        if (!hit) return null;
        if (hit.userData.bookId) return { kind: 'book', id: hit.userData.bookId };
        if (hit.userData.caseOwner) return { kind: 'case', owner: hit.userData.caseOwner };
        return null;
    };
    let lastPointer = { x: 0, y: 0 };
    const onMove = (e: PointerEvent) => { lastPointer = { x: e.clientX, y: e.clientY }; pointerMoved = true; pointerInside = true; };
    const onLeave = () => { pointerInside = false; setHover(null); };
    const onDown = (e: PointerEvent) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; };
    const onUp = (e: PointerEvent) => {
        if (!down) return;
        const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
        const quick = performance.now() - down.t < 600;
        down = null;
        if (moved < 6 && quick) options.onPick(hitAt(e.clientX, e.clientY));
    };
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerleave', onLeave);
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointerup', onUp);
    const sameHit = (a: Hit, b: Hit) => (a?.kind === 'book' && b?.kind === 'book' ? a.id === b.id : a?.kind === 'case' && b?.kind === 'case' ? a.owner === b.owner : a === b);
    function setHover(hit: Hit) {
        if (sameHit(hit, hovered)) return;
        hovered = hit;
        canvas.style.cursor = hit ? 'pointer' : '';
        options.onHover(hit);
    }

    /* ── Drawing ── */
    let running = true, visible = true, dirty = true, raf = 0;
    const clock = new THREE.Clock();
    let elapsed = 0, frame = 0;
    let ratio = maxRatio, frames = 0, sampleStart = performance.now(), slowSeconds = 0;
    const minRatio = Math.min(1, maxRatio);
    const tmpTarget = new THREE.Vector3();
    const near = (a: number, b: number) => Math.abs(a - b) < 0.001;
    let lastClock = 0;

    function step() {
        raf = requestAnimationFrame(step);
        if (!running || !visible) return;
        const dt = Math.min(clock.getDelta(), 0.05);
        elapsed += dt;
        frame++;
        const ease = options.reducedMotion ? 1 : 1 - Math.pow(0.0015, dt);   // the share of the way to go, per frame

        if (pointerMoved && pointerInside && !down) { pointerMoved = false; setHover(hitAt(lastPointer.x, lastPointer.y)); }

        // Day and night
        if (!near(night, nightGoal)) { night += (nightGoal - night) * Math.min(1, ease * 0.6); if (near(night, nightGoal)) night = nightGoal; dirty = true; applyLight(); }

        // Books: slide out on hover or when open, dim when the filters leave them out
        for (const b of books) {
            const isOpen = b.id === openId;
            const isHover = hovered?.kind === 'book' && hovered.id === b.id;
            const outGoal = isOpen ? 0.62 : isHover ? 0.16 : 0;
            const dimGoal = lit && !lit.has(b.id) ? 1 : 0;
            const glowGoal = isOpen ? 0.55 : isHover ? 0.4 : lit?.has(b.id) ? 0.22 : night * 0.04;
            const turnGoal = isOpen ? 0.3 : 0;
            if (near(b.out, outGoal) && near(b.dim, dimGoal) && near(b.glow, glowGoal) && near(b.turn, turnGoal)) continue;
            b.out += (outGoal - b.out) * ease; b.dim += (dimGoal - b.dim) * ease; b.glow += (glowGoal - b.glow) * ease; b.turn += (turnGoal - b.turn) * ease;
            if (options.reducedMotion) { b.out = outGoal; b.dim = dimGoal; b.glow = glowGoal; b.turn = turnGoal; }
            b.mesh.position.z = b.baseZ + b.out;
            b.mesh.rotation.y = b.turn;
            const keep = 1 - 0.68 * b.dim;
            b.cover.color.copy(b.baseColor).multiplyScalar(keep);
            b.spine.color.setScalar(keep);
            b.spine.emissiveIntensity = b.glow * (1 - b.dim);
            dirty = true;
        }

        // The view slides aside for the open book's page
        if (!near(inset, insetGoal)) { inset += (insetGoal - inset) * ease; if (near(inset, insetGoal)) inset = insetGoal; applyInset(); dirty = true; }

        // Camera moves
        if (flight) {
            controls.target.lerp(flight.target, ease);
            camera.zoom += (flight.zoom - camera.zoom) * ease;
            if (flight.azimuth !== undefined && flight.polar !== undefined) {
                const offset = new THREE.Vector3().subVectors(camera.position, controls.target);
                const s = new THREE.Spherical().setFromVector3(offset);
                s.theta += (flight.azimuth - s.theta) * ease;
                s.phi += (flight.polar - s.phi) * ease;
                camera.position.copy(controls.target).add(new THREE.Vector3().setFromSpherical(s));
            }
            camera.updateProjectionMatrix();
            if (controls.target.distanceTo(flight.target) < 0.01 && Math.abs(camera.zoom - flight.zoom) < 0.005) flight = null;
            dirty = true;
        }
        // Keep the view on the room when zooming to the cursor or panning
        tmpTarget.copy(controls.target);
        controls.target.x = THREE.MathUtils.clamp(controls.target.x, -5.5, 5.5);
        controls.target.y = THREE.MathUtils.clamp(controls.target.y, 0.8, 6);
        controls.target.z = THREE.MathUtils.clamp(controls.target.z, -4.5, 4);
        if (!tmpTarget.equals(controls.target)) dirty = true;
        if (controls.update()) dirty = true;

        // The window, the laptop and the clock (the moving pictures only where motion is welcome)
        if (!options.reducedMotion && frame % 2 === 0) { view.draw(elapsed, night); screen.draw(elapsed); dirty = true; }
        if (elapsed - lastClock > 1) { lastClock = elapsed; setClock(); dirty = true; }

        if (!dirty) return;
        dirty = false;
        renderer.render(scene, camera);

        // Dynamic resolution: draw fewer pixels if frames drag (under 30 fps for two seconds)
        frames++;
        const span = performance.now() - sampleStart;
        if (span > 1000) {
            const fps = (frames * 1000) / span;
            frames = 0; sampleStart = performance.now();
            slowSeconds = fps < 30 ? slowSeconds + 1 : 0;
            const next = slowSeconds >= 2 ? Math.max(minRatio, ratio - 0.25) : fps > 50 ? Math.min(maxRatio, ratio + 0.25) : ratio;
            if (Math.abs(next - ratio) > 0.01) { ratio = next; renderer.setPixelRatio(ratio); resize(); }
        }
    }

    function applyLight() {
        const t = night;
        hemi.intensity = THREE.MathUtils.lerp(1.15, 0.4, t);
        hemi.color.set(mix('#fff4e2', '#8ea2d8', t));
        hemi.groundColor.set(mix('#7a5a3e', '#2a2030', t));
        sun.intensity = THREE.MathUtils.lerp(2.3, 0.55, t);
        sun.color.set(mix('#fff0d6', '#9fb4ff', t));
        for (const l of lamps) l.light.intensity = l.night * t;
        bulbMat.emissiveIntensity = 2.2 * t;
        fShadeMat.emissiveIntensity = 0.9 * t;
        for (const s of strips) (s.material as THREE.MeshStandardMaterial).emissiveIntensity = 1.6 * t;
        (busWindows.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.8 * t;
        renderer.toneMappingExposure = THREE.MathUtils.lerp(1.05, 1.2, t);
    }
    applyLight();
    view.draw(0, night);
    screen.draw(0);
    raf = requestAnimationFrame(step);

    const visibility = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; if (visible) { clock.getDelta(); dirty = true; } });
    visibility.observe(canvas);
    const onTab = () => { running = !document.hidden; if (running) clock.getDelta(); };
    document.addEventListener('visibilitychange', onTab);

    const bookById = (id: string) => books.find(b => b.id === id);

    return {
        /** Open a book (the camera moves in), or close it (the camera goes back) */
        open(id: string | null, panelWidth = 0) {
            if (id === openId) { insetGoal = id ? panelWidth : 0; return; }
            const book = id ? bookById(id) : undefined;
            if (book) {
                if (!openId) beforeOpen = { target: controls.target.clone(), zoom: camera.zoom };
                openId = id;
                insetGoal = panelWidth;
                const at = book.mesh.getWorldPosition(new THREE.Vector3());
                flight = { target: new THREE.Vector3(at.x, at.y, at.z + 0.6), zoom: Math.max(camera.zoom, 2.4) };
            } else {
                openId = null;
                insetGoal = 0;
                if (beforeOpen) flight = { target: beforeOpen.target, zoom: beforeOpen.zoom };
                beforeOpen = null;
            }
            dirty = true;
        },
        /** The books the filters leave lit; null lights them all */
        setLit(ids: Set<string> | null) { lit = ids; dirty = true; },
        setNight(on: boolean) { nightGoal = on ? 1 : 0; },
        /** Look at one founder's bookcase */
        focusCase(owner: string) {
            const i = options.cases.findIndex(c => c.owner === owner);
            if (i < 0) return;
            flight = { target: caseCentres[i].clone().setY(3.3), zoom: 1.7, azimuth: 0.5, polar: 1.12 };
        },
        resetView() {
            flight = { target: HOME.target.clone(), zoom: HOME.zoom, azimuth: HOME.azimuth, polar: HOME.polar };
            beforeOpen = null;
        },
        zoomBy(factor: number) {
            flight = { target: controls.target.clone(), zoom: THREE.MathUtils.clamp(camera.zoom * factor, controls.minZoom, controls.maxZoom) };
        },
        dispose() {
            cancelAnimationFrame(raf);
            visibility.disconnect();
            resizeObserver.disconnect();
            document.removeEventListener('visibilitychange', onTab);
            canvas.removeEventListener('pointermove', onMove);
            canvas.removeEventListener('pointerleave', onLeave);
            canvas.removeEventListener('pointerdown', onDown);
            canvas.removeEventListener('pointerup', onUp);
            controls.dispose();
            disposables.forEach(d => d.dispose());
            renderer.dispose();
        },
    };
}

export type LibraryScene = ReturnType<typeof createLibraryScene>;
