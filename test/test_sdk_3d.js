// 3D view in the SDK: lazy load, frame routing, on/off, teardown and element attributes.
// Relief3D itself needs WebGL2, so it is replaced here by a recorder.
import assert from 'node:assert/strict';

const element = () => ({ style: {}, clientWidth: 640, clientHeight: 360, appendChild() {}, remove() {},
    addEventListener() {}, removeEventListener() {}, setAttribute() {} });
globalThis.HTMLElement = class {
    constructor() { this.attrs = new Map(); this.style = {}; }
    getAttribute(n) { return this.attrs.has(n) ? this.attrs.get(n) : null; }
    hasAttribute(n) { return this.attrs.has(n); }
};
globalThis.HTMLAudioElement = class extends HTMLElement {};
globalThis.customElements = { get() {}, define() {} };
globalThis.getComputedStyle = () => ({ position: 'relative' });
globalThis.window = { addEventListener() {}, removeEventListener() {} };
globalThis.document = { createElement: element, body: element() };
globalThis.requestAnimationFrame = () => 1;
globalThis.cancelAnimationFrame = () => {};

const { AsciiPlayer } = await import('../src/asciline-player.js');
const { AscfPlayerElement } = await import('../src/ascf-element.js');

const views = [];
let supported = true;
const fakeModule = {
    isRelief3DSupported: () => supported,
    Relief3D: class {
        constructor(container, options) {
            this.options = { ...options }; this.frames = []; this.grids = []; this.disposed = false;
            this.canvas = element(); views.push(this);
        }
        setGrid(...args) { this.grids.push(args); }
        update(frame) { this.frames.push(frame); }
        set(options) { Object.assign(this.options, options); }
        resetView() { this.reset = true; }
        dispose() { this.disposed = true; }
    },
};
AsciiPlayer.prototype._load3D = () => Promise.resolve(fakeModule);

function player(options = {}) {
    let puts = 0;
    const canvas = element();
    canvas.parentElement = element();
    canvas.getContext = () => ({ createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
        measureText: () => ({ width: 4 }), putImageData() { puts++; }, clearRect() {}, fillRect() {}, fillText() {} });
    const p = new AsciiPlayer(canvas, { audio: false, selectionLayer: false, playOverlay: false,
        clickToPlayPause: false, keyboardShortcuts: false, ...options });
    return { p, puts: () => puts };
}

// Draw one pixel-mode frame through the real render loop.
function draw(p, frame) {
    p.frameBuffer.push({ data: frame, time: 0 });
    p.getMasterClock = () => 0;
    p._renderFrame(0);
}

function start(p) {
    p.state = 'CONNECTING';
    p.pixelMode = true;
    p._buildCanvas(2, 1);
    p.state = 'PLAYING';
    p.readyToRender = true;
}

// Off by default; turning it on mid-playback shows the current frame at once.
{
    const { p, puts } = player();
    start(p);
    const first = new Uint8Array([1, 2, 3, 4, 5, 6]);
    draw(p, first);
    assert.equal(views.length, 0);
    assert.equal(puts(), 1);

    assert.equal(await p.set3D({ touch: 'hole' }), true);
    const view = views.at(-1);
    assert.deepEqual(view.grids.at(-1), [2, 1, 'bgr', 1]);
    assert.equal(view.frames.at(-1), first);
    assert.equal(p.canvas.style.visibility, 'hidden');

    const second = new Uint8Array(6);
    draw(p, second);
    assert.equal(view.frames.at(-1), second);
    assert.equal(puts(), 1, '2D drawing is skipped while 3D is on');

    await p.set3D({ depth: 2 });
    assert.equal(views.length, 1);
    assert.equal(view.options.touch, 'hole');
    assert.equal(view.options.depth, 2);
    p.reset3DView();
    assert(view.reset);

    assert.equal(await p.set3D(false), false);
    assert(view.disposed);
    assert.equal(p.canvas.style.visibility, '');
    assert.equal(puts(), 2, 'the current frame is redrawn in 2D');
    p.destroy();
}

// Option at construction, hidden until a grid exists and after the stream ends.
{
    const { p } = player({ view3d: true });
    await p._reliefLoading;
    const view = views.at(-1);
    assert.equal(view.canvas.style.display, 'none');
    start(p);
    assert.equal(view.canvas.style.display, 'block');
    p._finishStream('ENDED');
    assert.equal(view.canvas.style.display, 'none');
    assert.equal(p.canvas.style.visibility, '');
    p.destroy();
    assert(view.disposed);
}

// Turned off or destroyed while the module is still loading: nothing is attached.
{
    const before = views.length;
    const { p } = player();
    const off = p.set3D(true);
    p.set3D(false);
    assert.equal(await off, false);
    const gone = p.set3D(true);
    p.destroy();
    assert.equal(await gone, false);
    assert.equal(views.length, before);
}

// No WebGL2: resolves false and 2D playback keeps drawing.
{
    supported = false;
    const warn = console.warn;
    console.warn = () => {};
    const { p, puts } = player();
    start(p);
    assert.equal(await p.set3D(true), false);
    draw(p, new Uint8Array(6));
    assert.equal(puts(), 1);
    assert.equal(p.state, 'PLAYING');
    console.warn = warn;
    supported = true;
    p.destroy();
}

// <ascf-player> attributes map to 3D options; `touch` alone switches 3D on.
{
    const el = new AscfPlayerElement();
    assert.equal(el._view3dOptions(), false);
    el.attrs.set('touch', 'melt');
    assert.deepEqual(el._view3dOptions(), { style: 'columns', touch: 'melt', depth: 1 });
    el.attrs.set('view3d', 'floating');
    el.attrs.set('depth', '9');
    assert.deepEqual(el._view3dOptions(), { style: 'floating', touch: 'melt', depth: 4 });
}

console.log('PASS SDK 3D view: lazy load, frame routing, on/off, teardown, no-WebGL2 fallback, element attributes');
