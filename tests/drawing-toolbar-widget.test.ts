import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { asDom, el, installFakeDom } from './fake-dom.js';
import { fakeHost } from './fake-host.js';
import { drawingEngine, type IChartApi, type ISeriesApi, type ChartTypeValue } from '../src/chart-engine.js';
import { DrawingToolbarWidget, type DrawingToolbarDeps } from '../src/drawing-toolbar-widget.js';
import { ChartWidget } from '../src/chart-widget.js';

installFakeDom();

const line = [{ time: 100, price: 34 }, { time: 200, price: 38 }];
const key = 'chart:BTC:10';

function panel(host = fakeHost(), storageKey = key, embedded = false) {
    const parent = el('div');
    const attached = new Set<object>();
    const changes = new Set<() => void>();
    const clicks = new Set<unknown>();
    const moves = new Set<unknown>();
    let selected: { primitive: object } | null = null;
    const chart = {
        panes: () => [{
            id: () => 'main',
            timeScale: () => ({
                timeToCoordinate: (time: number) => time / 2,
                coordinateToTime: (x: number) => x * 2,
            }),
            series: () => [{
                priceScaleId: () => 'right',
                priceToCoordinate: (price: number) => 100 - price * 4,
                coordinateToPrice: (y: number) => (100 - y) / 4,
            }],
        }],
        attachPrimitive: (primitive: object) => attached.add(primitive),
        detachPrimitive: (primitive: object) => attached.delete(primitive),
        interactionState: () => ({ selected }),
        subscribeInteractionStateChange: (listener: () => void) => changes.add(listener),
        unsubscribeInteractionStateChange: (listener: () => void) => changes.delete(listener),
        subscribeClick: (listener: unknown) => clicks.add(listener),
        unsubscribeClick: (listener: unknown) => clicks.delete(listener),
        subscribeCrosshairMove: (listener: unknown) => moves.add(listener),
        unsubscribeCrosshairMove: (listener: unknown) => moves.delete(listener),
        beginDrawing() { selected = null; },
        finishDrawing(next: { primitive: object } | null = null) { selected = next; },
        commandStack() { throw new Error('the chart has its own unrelated history'); },
    } as unknown as IChartApi;
    const labels: string[] = [];
    let answer: ReturnType<DrawingToolbarDeps['requestText']> = null;
    const widget = DrawingToolbarWidget.create(asDom(parent), { storageKey, embedded }, {
        host, chart,
        describeTool: (type, name) => ({ group: 'Translated', name: 'Tool ' + name, hint: type }),
        requestText: label => { labels.push(label); return answer; },
    });
    const picker = parent.querySelector('select')!;
    const choose = (type: string) => {
        picker.value = type;
        picker.dispatchEvent({ type: 'change', target: picker });
    };
    const action = (name: string) => parent.querySelector(`[data-action="${name}"]`)!;
    const select = (primitive: object) => {
        selected = { primitive };
        changes.forEach(update => update());
    };
    const reply = (value: typeof answer) => { answer = value; };
    return { parent, widget, host, chart, picker, choose, action, select, attached, labels, changes, clicks, moves, reply };
}

describe('DrawingToolbarWidget', () => {
    it('attaches the shared rail to a host chart and restores its place on disposal', () => {
        const { parent, widget, host, chart, changes } = panel();
        widget.dispose();
        const plot = el('div');
        const status = el('div');
        parent.appendChild(plot);
        parent.appendChild(status);
        const mount = () => ChartWidget.attachToolbar(asDom(plot), { storageKey: key }, { host, chart });
        const rail = mount();
        assert.equal(parent.querySelectorAll('.chart-widget-bar').length, 1);
        assert.equal(parent.querySelector('.chart-widget-type')!.hidden, true);
        assert.equal(parent.querySelector('[data-chart-action="indicators"]'), null);
        assert.ok(parent.querySelector('[data-chart-action="freehand"]'));
        assert.equal(parent.querySelectorAll('.chart-tool-item').length, drawingEngine().getDrawingTypes().length);
        assert.throws(mount, /without a toolbar/);
        rail.dispose();
        rail.dispose();
        assert.equal(changes.size, 0);
        assert.equal(parent.children.length, 2);
        assert.equal(parent.children[0], plot);
        assert.equal(parent.children[1], status);
    });

    it('configures an attached toolbar without replacing the chart, history or owner of its series', () => {
        const { parent, widget, host, chart } = panel();
        widget.dispose();
        const plot = el('div');
        parent.appendChild(plot);
        const rail = ChartWidget.attachToolbar(asDom(plot), {
            storageKey: key, toolbar: {
                buttons: { clear: false, freehand: false, fit: false },
                chartTypes: ['line', 'candle', 'line', 'renko'],
            },
        }, { host, chart });
        const picker = parent.querySelector('.chart-widget-type')!;
        assert.ok(picker.hidden);
        const listeners = new Set<(series: ISeriesApi, type: ChartTypeValue) => void>();
        const series = {} as ISeriesApi;
        let current: ChartTypeValue = 'candle';
        const switchType = (type: ChartTypeValue) => {
            current = type;
            listeners.forEach(listener => listener(series, current));
            return series;
        };
        rail.setTypeSwitcher({
            getCurrentType: () => current, getAvailableTypes: () => ['candle', 'bar', 'line'],
            onSeriesChanged(handler) { listeners.add(handler); return () => listeners.delete(handler); },
            switchType,
        });
        const types = () => parent.querySelectorAll('.chart-type-item').map(el => el.dataset.chartType);
        assert.deepEqual(types(), ['line', 'candle']);
        assert.equal(picker.hidden, false);
        assert.ok(parent.querySelector('[data-chart-action="freehand"]')!.hidden);
        assert.ok(parent.querySelector('[data-chart-action="fit"]')!.hidden);
        const selected = () => parent.querySelectorAll('.chart-type-item')
            .find(item => item.getAttribute('aria-checked') === 'true')?.dataset.chartType;
        assert.equal(selected(), 'candle');
        picker.click();
        assert.equal(picker.getAttribute('aria-expanded'), 'true');
        const option = parent.querySelector('[data-chart-type="line"]')!;
        assert.ok(option.querySelector('svg path'));
        option.click();
        assert.equal(current, 'line');
        assert.equal(selected(), 'line');
        assert.equal(picker.getAttribute('aria-expanded'), 'false');
        switchType('candle');
        assert.equal(selected(), 'candle');
        const drawing = rail.drawings.controller.create('trend-line', line);
        assert.ok(parent.querySelector('[data-action="clear"]')!.hidden);
        rail.setToolbarOptions({ chartTypes: [] });
        assert.ok(picker.hidden);
        rail.setToolbarOptions({});
        assert.deepEqual(types(), ['candle', 'bar', 'line']);
        assert.ok(!parent.querySelector('[data-chart-action="freehand"]')!.hidden);
        assert.deepEqual(rail.drawings.controller.drawings(), [drawing]);
        assert.equal(rail.drawings.commands.snapshot().undoCount, 1);
        rail.setTypeSwitcher(null);
        assert.ok(picker.hidden);
        assert.equal(listeners.size, 0);
        rail.dispose();
    });

    it('validates the host and the required ports before mounting', () => {
        const parent = el('div');
        const mount = (deps: unknown) => DrawingToolbarWidget.create(asDom(parent), { storageKey: key }, deps as DrawingToolbarDeps);
        assert.throws(() => mount({}), /host/i);
        assert.throws(() => mount({ host: fakeHost() }), /chart/);
        assert.equal(parent.children.length, 0);
    });

    it('groups the current engine registry using host vocabulary and cancels empty text', () => {
        const { widget, host, picker, choose, labels } = panel();
        assert.equal(host.calls.registered[0], widget);
        assert.equal(picker.querySelectorAll('option').length, drawingEngine().getDrawingTypes().length + 1);
        assert.equal(picker.querySelector('optgroup')!.getAttribute('label'), 'Translated');
        assert.match(picker.querySelector('optgroup')!.textContent, /^Tool /);
        choose('text');
        assert.deepEqual(labels, ['Label text']);
        assert.equal(picker.value, '');
        assert.equal(widget.controller.creation(), null);
        assert.equal(host.preferences.get(key, null), null);
        widget.dispose();
    });

    it('shares one tool between shortcuts, eraser and picker without registering an embedded toolbar twice', () => {
        const { widget, host, parent, action } = panel(fakeHost(), key, true);
        assert.deepEqual(host.calls.registered, []);
        action('eraser').click();
        widget.chooseTool('fibonacci-retracement');
        assert.equal(action('eraser').getAttribute('aria-pressed'), 'false');
        assert.equal(widget.controller.creation()?.type, 'fibonacci-retracement');
        assert.equal(parent.querySelector('select'), null);
        action('tools').click();
        assert.equal(parent.querySelector('.chart-tool-menu')!.hidden, false);
        assert.equal(parent.querySelectorAll('.chart-tool-item').length, drawingEngine().getDrawingTypes().length);
        parent.querySelector('[data-drawing="freehand"]')!.click();
        assert.equal(widget.controller.creation()?.type, 'freehand');
        assert.equal(parent.querySelector('.chart-tool-menu')!.hidden, true);
        widget.chooseTool('');
        assert.equal(widget.controller.creation(), null);
        widget.dispose();
    });

    it('awaits label entry and ignores answers after switching tools or closing the chart', async () => {
        const { widget, choose, reply, picker, clicks } = panel();
        reply(Promise.resolve('  Support  '));
        choose('text');
        assert.equal(widget.controller.creation(), null);
        await Promise.resolve();
        assert.equal(widget.controller.creation()?.type, 'text');
        reply(Promise.resolve(null));
        choose('note');
        await Promise.resolve();
        assert.equal(picker.value, '');
        reply(Promise.resolve('Late answer'));
        choose('text');
        widget.chooseTool('trend-line');
        await Promise.resolve();
        assert.equal(widget.controller.creation()?.type, 'trend-line');
        choose('text');
        widget.dispose();
        await Promise.resolve();
        assert.equal(clicks.size, 0);
    });

    it('uses drag placement for pen and highlighter and cancels without adding a stroke', () => {
        const { widget, parent, choose, action } = panel();
        for (const type of ['freehand', 'highlighter']) {
            choose(type);
            assert.equal(widget.controller.creation()?.type, type);
            assert.equal(parent.querySelector('.drawing-status')!.textContent, 'Drag to draw. Release to finish.');
            assert.equal(action('finish').hidden, true);
            action('cancel').click();
            assert.equal(widget.controller.creation(), null);
            assert.equal(widget.commands.snapshot().canUndo, false);
        }
        widget.dispose();
    });

    it('selects the actual chart object and ignores a different controller with the same drawing id', () => {
        const a = panel();
        const b = panel();
        const item = a.widget.controller.create('trend-line', line);
        b.widget.controller.replaceAll([item]);
        a.action('objects').click();
        a.action('select').click();
        assert.equal(a.chart.interactionState().selected?.primitive, [...a.attached][0]);
        assert.equal(a.action('delete').disabled, false);
        a.select([...b.attached][0]);
        assert.equal(a.action('delete').disabled, true);
        a.widget.dispose();
        b.widget.dispose();
    });

    it('saves committed drawings by instrument, restores them without undo and ignores drafts', () => {
        const { widget, host, choose, parent } = panel();
        const item = widget.controller.create('trend-line', line);
        const saved = host.preferences.get(key, null)!;
        assert.equal(JSON.parse(saved)[0].id, item.id);
        choose('trend-line');
        assert.equal(widget.controller.creation()?.type, 'trend-line');
        parent.dispatchEvent({ type: 'keydown', key: 'Escape', target: parent });
        assert.equal(widget.controller.creation(), null);
        assert.equal(host.preferences.get(key, null), saved);
        widget.dispose();
        const next = panel(host);
        assert.equal(next.attached.size, 1);
        assert.deepEqual(next.widget.controller.drawings(), [item]);
        assert.equal(next.action('undo').disabled, true);
        const other = panel(host, 'chart:ETH:10');
        assert.equal(other.attached.size, 0);
        next.widget.dispose();
        other.widget.dispose();
    });

    it('limits keyboard commands to this chart and excludes text fields and locked drawings', () => {
        const { widget, host, parent, select, attached, action } = panel();
        const item = widget.controller.create('trend-line', line);
        const input = parent.appendChild(el('input'));
        input.dispatchEvent({ type: 'keydown', target: input, key: 'z', ctrlKey: true });
        assert.equal(attached.size, 1);
        const shortcut = (key: string, ctrlKey = false, shiftKey = false) =>
            parent.dispatchEvent({ type: 'keydown', target: parent, key, ctrlKey, shiftKey });
        shortcut('z', true);
        assert.equal(host.preferences.get(key, null), '[]');
        shortcut('z', true, true);
        assert.equal(attached.size, 1);
        select([...attached][0]);
        assert.equal(action('delete').disabled, false);
        widget.controller.setLocked(item.id, true);
        shortcut('Delete');
        assert.equal(attached.size, 1);
        widget.controller.setLocked(item.id, false);
        shortcut('Delete');
        assert.equal(attached.size, 0);
        widget.dispose();
    });

    it('preserves unreadable or newer preferences instead of overwriting them', () => {
        const host = fakeHost();
        const first = panel(host);
        const item = first.widget.controller.create('trend-line', line);
        first.widget.dispose();
        for (const raw of ['{', JSON.stringify([{ ...item, type: 'future-tool' }])]) {
            host.preferences.set(key, raw);
            const { widget } = panel(host);
            assert.match(host.calls.logged.at(-1)!, /restore/);
            widget.controller.create('trend-line', line);
            assert.equal(host.preferences.get(key, null), raw);
            widget.dispose();
        }
    });

    it('saves a transaction once and leaves the other chart undo history alone', () => {
        const host = fakeHost();
        const left = panel(host);
        const right = panel(host, 'chart:ETH:10');
        right.widget.controller.create('trend-line', line);
        const write = host.preferences.set;
        const saved: string[] = [];
        host.preferences.set = (key, value) => { saved.push(key); write(key, value); };
        left.widget.commands.transaction('Two drawings', () => {
            left.widget.controller.create('trend-line', line);
            left.widget.controller.create('rectangle', line);
            assert.deepEqual(saved, []);
        });
        assert.deepEqual(saved, [key]);
        assert.equal(JSON.parse(host.preferences.get(key, null)!).length, 2);
        left.parent.dispatchEvent({ type: 'keydown', target: left.parent, key: 'z', metaKey: true });
        assert.equal(left.attached.size, 0);
        assert.equal(right.attached.size, 1);
        assert.equal(right.action('undo').disabled, false);
        left.widget.dispose();
        right.widget.dispose();
    });

    it('keeps editing usable and logs failed writes through the host', () => {
        const host = fakeHost();
        host.preferences.set = () => { throw new Error('quota exceeded'); };
        const { widget, action } = panel(host);
        widget.controller.create('trend-line', line);
        assert.match(host.calls.logged.at(-1)!, /quota exceeded/);
        action('undo').click();
        assert.equal(widget.controller.drawings().length, 0);
        widget.dispose();
    });

    it('moves a selected drawing by pixels on the pane scales and respects locks', () => {
        const { widget, parent, select, attached, action } = panel();
        const item = widget.controller.create('trend-line', line);
        select([...attached][0]);
        const move = (key: string, shiftKey = false) =>
            parent.dispatchEvent({ type: 'keydown', key, shiftKey, target: parent });
        move('ArrowRight');
        move('ArrowUp', true);
        assert.deepEqual(widget.controller.get(item.id)?.points, [
            { time: 102, price: 36.5 }, { time: 202, price: 40.5 },
        ]);
        action('undo').click();
        action('undo').click();
        assert.deepEqual(widget.controller.get(item.id)?.points, line);
        action('toggle-lock').click();
        move('ArrowDown');
        assert.deepEqual(widget.controller.get(item.id)?.points, line);
        widget.dispose();
    });

    it('lists drawings, hides them, duplicates with an offset and clears only unlocked items', () => {
        const { widget, action, attached, parent } = panel();
        const item = widget.controller.create('trend-line', line);
        action('objects').click();
        assert.equal(parent.querySelectorAll('.drawing-object').length, 1);
        action('visible').click();
        assert.equal(attached.size, 0);
        action('visible').click();
        action('lock').click();
        assert.equal(action('remove').disabled, true);
        action('copy').click();
        assert.equal(attached.size, 2);
        const copy = widget.controller.drawings()[1];
        assert.equal(copy.locked, false);
        assert.deepEqual(copy.points[0], { time: 124, price: 31 });
        action('undo').click();
        assert.equal(attached.size, 1);
        action('redo').click();
        action('clear').click();
        assert.deepEqual(widget.controller.drawings().map(it => it.id), [item.id]);
        widget.dispose();
    });

    it('cycles over visible items only and leaves history unchanged on an untouched form', () => {
        const { widget, parent, action } = panel();
        const first = widget.controller.create('trend-line', line);
        widget.controller.create('rectangle', line, { visible: false });
        const third = widget.controller.create('rectangle', line);
        const key = (key: string) => parent.dispatchEvent({ type: 'keydown', key, target: parent });
        key('n');
        action('toggle-lock').click();
        assert.equal(widget.controller.get(first.id)?.locked, true);
        key('p');
        action('properties').click();
        action('apply').click();
        action('undo').click();
        assert.equal(widget.controller.get(first.id)?.locked, false);
        action('toggle-lock').click();
        assert.equal(widget.controller.get(third.id)?.locked, true);
        widget.dispose();
    });

    it('applies quick styles and the complete property form through undoable changes', () => {
        const { widget, parent, attached, select, action } = panel();
        const item = widget.controller.create('fibonacci-retracement', line);
        const field = (name: string) => parent.querySelector(`[data-field="${name}"]`)!;
        select([...attached][0]);
        const width = field('quick-width');
        width.value = '4';
        width.dispatchEvent({ type: 'change', target: width });
        assert.equal(widget.controller.get(item.id)?.options.lineWidth, 4);
        action('properties').click();
        field('levels').value = '0, nope';
        field('lineWidth').value = '6';
        action('apply').click();
        assert.ok(parent.querySelector('.drawing-error')!.textContent.length > 0);
        assert.equal(widget.controller.get(item.id)?.options.lineWidth, 4);
        field('levels').value = '0, 0.5, 1';
        field('price').value = '39';
        action('apply').click();
        assert.deepEqual(widget.controller.get(item.id)?.options.levels, [0, 0.5, 1]);
        assert.equal(widget.controller.get(item.id)?.points[0].price, 39);
        assert.equal(widget.controller.get(item.id)?.options.lineWidth, 6);
        action('undo').click();
        assert.deepEqual(widget.controller.get(item.id)?.points, line);
        assert.equal(widget.controller.get(item.id)?.options.lineWidth, 4);
        action('properties').click();
        field('lineWidth').value = '9';
        action('discard').click();
        assert.equal(widget.controller.get(item.id)?.options.lineWidth, 4);
        widget.dispose();
    });

    it('erases repeated clicks in one session, skips locked and unrelated objects, and exits on Escape', (t) => {
        const { widget, parent, attached, action, clicks, chart } = panel();
        widget.controller.create('trend-line', line);
        widget.controller.create('rectangle', line, { locked: true });
        widget.controller.create('rectangle', line);
        const [first, locked, third] = [...attached];
        const start = t.mock.method(chart, 'beginDrawing');
        action('eraser').click();
        const erase = (primitive: object) => {
            for (const listener of clicks) (listener as (ev: unknown) => void)({
                button: 0, hoveredObject: { type: 'primitive', primitive },
            });
        };
        erase(first);
        erase(locked);
        erase({});
        erase(third);
        assert.deepEqual([...attached], [locked]);
        assert.equal(start.mock.callCount(), 1);
        parent.dispatchEvent({ type: 'keydown', target: parent, key: 'Escape' });
        assert.equal(clicks.size, 0);
        action('undo').click();
        assert.equal(attached.size, 2);
        widget.dispose();
    });

    it('erases fast pen crossings in one undo step, ignoring hover, foreign pointers, hidden and locked strokes', () => {
        const { widget, parent, moves, action } = panel();
        const canvas = el('canvas');
        const stroke = (price: number) => [{ time: 100, price }, { time: 200, price }];
        const pen = widget.controller.create('freehand', stroke(20));
        const marker = widget.controller.create('highlighter', stroke(15));
        const locked = widget.controller.create('freehand', stroke(19), { locked: true });
        const hidden = widget.controller.create('freehand', stroke(18), { visible: false });
        const missed = widget.controller.create('freehand', stroke(10));
        const before = widget.commands.snapshot().undoCount;
        const move = (pointerId: number, buttons: number) => {
            for (const listener of moves) (listener as (ev: unknown) => void)({
                sourceEvent: { type: 'pointermove', pointerId, buttons },
                paneId: 'main', point: { x: 70, y: 50 }, hoveredObject: null,
            });
        };
        action('eraser').click();
        move(1, 1);
        parent.dispatchEvent({ type: 'pointerdown', target: canvas, button: 0, pointerId: 1, isPrimary: true,
            offsetX: 70, offsetY: 10 });
        move(1, 0);
        move(2, 1);
        assert.equal(widget.controller.drawings().length, 5);
        move(1, 1);
        assert.equal(widget.commands.snapshot().transactionActive, true);
        parent.dispatchEvent({ type: 'pointerup', target: canvas, pointerId: 1 });
        assert.deepEqual(widget.controller.drawings(), [locked, hidden, missed]);
        assert.equal(widget.commands.snapshot().undoCount, before + 1);
        action('undo').click();
        assert.deepEqual(widget.controller.drawings(), [pen, marker, locked, hidden, missed]);
        assert.equal(moves.size, 0);
        widget.dispose();
    });

    it('rolls back a cancelled eraser drag and releases its listeners', () => {
        const { widget, parent, moves, action, attached } = panel();
        const canvas = el('canvas');
        widget.controller.create('trend-line', line);
        const primitive = [...attached][0];
        action('eraser').click();
        parent.dispatchEvent({ type: 'pointerdown', target: canvas, isPrimary: true, button: 0,
            pointerId: 3, offsetX: 12, offsetY: 18 });
        for (const listener of moves) (listener as (ev: unknown) => void)({
            sourceEvent: { type: 'pointermove', pointerId: 3, buttons: 1 },
            paneId: 'main', point: { x: 12, y: 27 }, hoveredObject: { type: 'primitive', primitive },
        });
        assert.equal(attached.size, 0);
        parent.dispatchEvent({ type: 'pointercancel', target: canvas, pointerId: 3 });
        assert.equal(attached.size, 1);
        assert.equal(widget.commands.snapshot().transactionActive, false);
        widget.dispose();
        assert.equal(moves.size, 0);
        for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'lostpointercapture'])
            assert.equal(parent.listenersFor(type).length, 0);
    });

    it('releases chart subscriptions, input handlers and primitives on disposal', () => {
        const { parent, widget, choose, attached, changes, moves, clicks } = panel();
        widget.controller.create('trend-line', line);
        choose('trend-line');
        assert.deepEqual([changes.size, clicks.size, moves.size], [1, 1, 1]);
        widget.dispose();
        widget.dispose();
        assert.deepEqual([changes.size, clicks.size, moves.size, attached.size], [0, 0, 0, 0]);
        assert.equal(parent.children.length, 0);
        assert.equal(parent.listenersFor('keydown').length, 0);
        assert.equal(parent.listenersFor('pointerdown').length, 0);
    });
});
