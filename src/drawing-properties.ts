import type { DrawingInstance, DrawingOptions, DrawingPoint } from './chart-engine.js';
import { makeElement } from './dom.js';
import type { TradingHost } from './trading-host.js';

type Value = DrawingOptions[string];

function captions(host: TradingHost): Record<string, string> {
    return {
        color: host.t('Color'), lineWidth: host.t('Width'), lineStyle: host.t('Line style'),
        text: host.t('Label text'), textColor: host.t('Text color'), fontSize: host.t('Font size'),
        fontFamily: host.t('Font family'), fillColor: host.t('Fill'), backgroundColor: host.t('Background'),
        borderColor: host.t('Border'), borderWidth: host.t('Border width'), padding: host.t('Padding'),
        labelsVisible: host.t('Show labels'), originVisible: host.t('Show origin'),
        levels: host.t('Levels (comma separated)'), extendRight: host.t('Extend right'),
        labelColor: host.t('Label color'), labelBackgroundColor: host.t('Label background'),
        entryColor: host.t('Entry color'), targetColor: host.t('Target color'), stopColor: host.t('Stop color'),
        targetFillColor: host.t('Target fill'), stopFillColor: host.t('Stop fill'),
        quantity: host.t('Quantity'), opacity: host.t('Opacity (0 to 1)'),
    };
}

export function drawingButton(action: string, label: string, click: () => void): HTMLButtonElement {
    const button = makeElement('button', 'drawing-action', {
        type: 'button', 'data-action': action,
    }, [label]) as HTMLButtonElement;
    button.addEventListener('click', click);
    return button;
}

function input(key: string, label: string, type: string, value: string): HTMLInputElement {
    const element = makeElement('input', 'drawing-value', {
        'data-field': key, 'aria-label': label, type,
    }, []) as HTMLInputElement;
    element.value = value;
    if (type === 'number') element.step = 'any';
    return element;
}

function row(label: string, ...children: HTMLElement[]): HTMLElement {
    return makeElement('div', 'drawing-field', {}, [
        makeElement('span', '', {}, [label]), ...children,
    ]);
}

// A colour input needs six hex digits. Keep the original alpha when changing
// just the hue of a translucent band, even for an rgba() default.
function splitColor(value: string): { rgb: string; alpha: string } | null {
    const hex = /^(#[\da-f]{6})([\da-f]{2})?$/i.exec(value);
    if (hex) return { rgb: hex[1], alpha: hex[2] ?? '' };
    const rgba = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)$/i.exec(value);
    if (!rgba || rgba.slice(1, 4).some(channel => Number(channel) > 255)) return null;
    const alpha = rgba[4] === undefined ? 1 : Number(rgba[4]);
    if (!Number.isFinite(alpha) || alpha < 0 || alpha > 1) return null;
    const byte = (n: number) => n.toString(16).padStart(2, '0');
    return {
        rgb: '#' + rgba.slice(1, 4).map(n => byte(Number(n))).join(''),
        alpha: rgba[4] === undefined ? '' : byte(Math.round(alpha * 255)),
    };
}

export function quickStyle(
    host: TradingHost, item: DrawingInstance, update: (patch: DrawingOptions) => void,
): HTMLElement[] {
    const fields: HTMLElement[] = [];
    const key = ['color', 'entryColor', 'textColor'].find(k => typeof item.options[k] === 'string');
    const color = key && splitColor(String(item.options[key]));
    if (key && color) {
        const picker = input('quick-color', host.t('Color'), 'color', color.rgb);
        picker.title = host.t('Color');
        picker.addEventListener('change', () => update({ [key]: picker.value + color.alpha }));
        fields.push(picker);
    }
    const widthKey = typeof item.options.lineWidth === 'number' ? 'lineWidth' : 'borderWidth';
    const width = item.options[widthKey];
    if (typeof width === 'number') {
        const field = input('quick-width', host.t('Width'), 'number', String(width));
        field.title = host.t('Width');
        field.step = '1';
        field.min = widthKey === 'borderWidth' ? '0' : '1';
        field.addEventListener('change', () => {
            const next = Number(field.value);
            field.value = String(width);
            if (Number.isFinite(next) && next !== width) update({ [widthKey]: next });
        });
        fields.push(field);
    }
    return fields;
}

// The editor stages a complete patch. A rejected option or coordinate never
// leaves half an edit in history, and Cancel makes no changes.
export function drawingEditor(
    host: TradingHost, item: DrawingInstance,
    save: (options: DrawingOptions, points: readonly DrawingPoint[]) => void, cancel: () => void,
): HTMLElement {
    const names = captions(host);
    const readers = new Map<string, () => Value>();
    const body = makeElement('div', 'drawing-fields', {}, []);
    for (const [key, value] of Object.entries(item.options)) {
        const name = names[key];
        if (!name) continue;
        if (key === 'lineStyle') {
            const options = [host.t('Solid'), host.t('Dotted'), host.t('Dashed'), host.t('Large dash'), host.t('Sparse dots')];
            const select = makeElement('select', 'drawing-value', { 'aria-label': name, 'data-field': key },
                options.map((label, index) => makeElement('option', '', { value: String(index) }, [label])));
            const lineStyle = select as HTMLSelectElement;
            lineStyle.value = String(value);
            readers.set(key, () => Number(lineStyle.value));
            body.appendChild(row(name, select));
        } else if (typeof value === 'boolean') {
            const box = input(key, name, 'checkbox', '');
            box.checked = value;
            readers.set(key, () => box.checked);
            body.appendChild(row(name, box));
        } else if (typeof value === 'number') {
            const field = input(key, name, 'number', String(value));
            readers.set(key, () => field.value === '' ? NaN : Number(field.value));
            body.appendChild(row(name, field));
        } else if (key === 'levels' && Array.isArray(value)) {
            const field = input(key, name, 'text', value.join(', '));
            readers.set(key, () => field.value.split(',').map(s => s.trim() === '' ? NaN : Number(s)));
            body.appendChild(row(name, field));
        } else if (typeof value === 'string') {
            const field = input(key, name, 'text', value);
            const color = /color$/i.test(key) && splitColor(value);
            if (color) {
                const swatch = input(key + '-swatch', name, 'color', color.rgb);
                swatch.addEventListener('input', () => {
                    field.value = swatch.value + (splitColor(field.value)?.alpha ?? color.alpha);
                });
                field.addEventListener('input', () => {
                    const next = splitColor(field.value);
                    if (next) swatch.value = next.rgb;
                });
                body.appendChild(row(name, field, swatch));
            } else body.appendChild(row(name, field));
            readers.set(key, () => {
                if (color && field.value !== value && !splitColor(field.value)) throw new Error('Invalid color');
                return field.value;
            });
        }
    }

    // One pair of coordinate inputs works for both a two-point line and a long pen stroke.
    const points = item.points.map(p => ({ ...p }));
    const pointLabel = host.t('Point');
    const index = makeElement('select', 'drawing-value', { 'aria-label': pointLabel, 'data-field': 'point' },
        points.map((_, i) => makeElement('option', '', { value: String(i) }, [String(i + 1)]))) as HTMLSelectElement;
    index.value = '0';
    const timeLabel = host.t('Time (Unix seconds)');
    const priceLabel = host.t('Price');
    const time = input('time', timeLabel, 'number', String(points[0].time));
    const price = input('price', priceLabel, 'number', String(points[0].price));
    let current = 0;
    const record = () => {
        points[current] = {
            time: time.value === '' ? NaN : Number(time.value),
            price: price.value === '' ? NaN : Number(price.value),
        };
    };
    index.addEventListener('change', () => {
        record();
        current = Number(index.value);
        time.value = String(points[current].time);
        price.value = String(points[current].price);
    });
    body.appendChild(row(pointLabel, index));
    body.appendChild(row(timeLabel, time));
    body.appendChild(row(priceLabel, price));

    const error = makeElement('div', 'drawing-error', { role: 'alert' }, []);
    const apply = drawingButton('apply', host.t('Apply'), () => {
        try {
            record();
            const options: Record<string, Value> = { ...item.options };
            for (const [key, read] of readers) options[key] = read();
            save(options, points);
        } catch (reason) {
            error.textContent = host.t('Check the values and try again');
            host.log(`Drawing properties: ${String(reason)}`);
        }
    });
    return makeElement('div', 'drawing-form', {}, [
        body, error,
        makeElement('div', 'drawing-footer', {}, [drawingButton('discard', host.t('Cancel'), cancel), apply]),
    ]);
}
