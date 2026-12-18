import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { asDom, el, installFakeDom } from './fake-dom.js';
import { fakeHost } from './fake-host.js';
import { ChartWidget, ControlTypes, createChart, type ChartWidgetDeps, type ChartWidgetState } from '../src/index.js';
import { chartDrawingLabels } from '../src/chart-drawing-labels.js';
import { drawingEngine } from '../src/chart-engine.js';
import { drawingIcon } from '../src/chart-icons.js';

installFakeDom();

describe('ChartWidget', () => {
    it('keeps the plain factory and validates the composed control before touching the DOM', () => {
        const parent = el('div');
        const host = fakeHost();
        const mount = (state: ChartWidgetState) => ChartWidget.create(asDom(parent), state, { host });
        assert.equal(typeof createChart, 'function');
        assert.equal(ChartWidget.TYPE, ControlTypes.Chart);
        assert.throws(() => ChartWidget.create(asDom(parent), { storageKey: 'one' }, {} as ChartWidgetDeps), /host/i);
        assert.throws(() => mount({ storageKey: '  ' }), /storageKey/);
        assert.throws(() => mount({ storageKey: 'one', chartType: 'missing' } as unknown as ChartWidgetState), /chartType/);
        assert.equal(parent.children.length, 0);
        assert.deepEqual(host.calls.registered, []);
    });

    it('uses the installed registry and localizes the picker through the host', () => {
        const host = fakeHost();
        const tools = drawingEngine();
        const describeTool = chartDrawingLabels(host);
        for (const type of tools.getDrawingTypes()) {
            const name = tools.getDrawingDefinition(type)!.name;
            const label = describeTool(type, name);
            assert.ok(label.group, type);
            assert.equal(label.name, name);
        }
        assert.equal(describeTool('my-tool', 'Custom').name, 'Custom');
        host.t = key => 'translated ' + key;
        const localized = chartDrawingLabels(host);
        assert.equal(localized('fibonacci-retracement', '').group, 'translated Fibonacci');
        assert.equal(localized('freehand', '').name, 'translated Freehand pen');
        assert.match(localized('trend-line', '').hint, /^translated Place/);
        assert.match(localized('arc', '').hint, /^translated Set/);
    });

    it('has a distinct vector icon for every built-in drawing and a fallback for extensions', () => {
        const path = (type: string) => {
            const svg = drawingIcon(type);
            assert.equal(svg.getAttribute('aria-hidden'), 'true');
            const shape = svg.children[0].getAttribute('d');
            assert.ok(shape, type);
            return shape;
        };
        const types = drawingEngine().getDrawingTypes();
        const paths = new Set(types.map(path));
        assert.equal(paths.size, types.length);
        assert.ok(!paths.has(path('custom-tool')));
        assert.equal(path('custom-tool'), path('toString'));
    });

    it('offers the picker and its hints in all terminal languages', () => {
        const context = { window: {} as { SSDemoText: Record<string, { controls: Record<string, string> }> } };
        runInNewContext(readFileSync('demo/i18n.js', 'utf8'), context);
        const tools = drawingEngine();
        for (const lang of ['en', 'ru', 'zh']) {
            const { controls } = context.window.SSDemoText[lang];
            const host = fakeHost();
            host.t = key => {
                assert.ok(controls[key], lang + ' missing ' + key);
                return controls[key];
            };
            const describeTool = chartDrawingLabels(host);
            for (const type of tools.getDrawingTypes()) describeTool(type, tools.getDrawingDefinition(type)!.name);
            for (const key of ['Indicators', 'Add pane', 'Volume', 'Fit chart', 'Fullscreen', 'Exit fullscreen'])
                assert.ok(controls[key], key);
        }
    });
});
