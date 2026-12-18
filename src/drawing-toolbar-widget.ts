import {
    drawingEngine, type DrawingController, type DrawingInstance, type IChartApi, type ICommandStack,
} from './chart-engine.js';
import { makeElement } from './dom.js';
import { DrawingEraser } from './drawing-eraser.js';
import { chartIcon } from './chart-icons.js';
import { ChartToolMenu } from './chart-tool-menu.js';
import { drawingButton, drawingEditor, quickStyle } from './drawing-properties.js';
import { assertHost, type TradingHost } from './trading-host.js';

/// Localized vocabulary for a tool registered by the chart or by the application.
export interface DrawingToolLabel {
    group: string;
    name: string;
    hint: string;
}

export interface DrawingToolbarDeps {
    host: TradingHost;
    chart: IChartApi;
    describeTool(type: string, name: string): DrawingToolLabel;
    requestText(prompt: string): string | null | Promise<string | null>;
}

export interface DrawingToolbarState {
    /// A preference key scoped by the host to this chart and instrument.
    storageKey: string;
    /// A parent widget manages this toolbar's lifetime and registers with the host.
    embedded?: boolean;
}

/// Mount in the focusable container that owns the chart. Undo, redo and storage
/// are private to the drawings, so restoring a layout cannot reset order history.
export class DrawingToolbarWidget {
    readonly controller: DrawingController;
    readonly commands: ICommandStack;
    private readonly _host: TradingHost;
    private readonly _chart: IChartApi;
    private readonly _picker: HTMLSelectElement | null;
    private readonly _menu?: ChartToolMenu;
    private readonly _status: HTMLElement;
    private readonly _undo: HTMLButtonElement;
    private readonly _redo: HTMLButtonElement;
    private readonly _remove: HTMLButtonElement;
    private readonly _clear: HTMLButtonElement;
    private readonly _finish: HTMLButtonElement;
    private readonly _cancel: HTMLButtonElement;
    private readonly _erase: HTMLButtonElement;
    private readonly _objects: HTMLButtonElement;
    private readonly _quick: HTMLElement;
    private readonly _inspector: HTMLElement;
    private _quickItem: DrawingInstance | undefined;
    private _editingId: string | null = null;
    private _eraser: DrawingEraser | null = null;
    private readonly _labels = new Map<string, DrawingToolLabel>();
    private readonly _primitive = drawingEngine().InteractiveDrawingPrimitive;
    private _writable = true;
    private _disposed = false;
    private _selection = 0;

    static create(hostEl: HTMLElement, state: DrawingToolbarState, deps: DrawingToolbarDeps): DrawingToolbarWidget {
        const host = assertHost(deps?.host, 'DrawingToolbarWidget');
        if (!deps.chart || typeof deps.describeTool !== 'function' || typeof deps.requestText !== 'function')
            throw new TypeError('DrawingToolbarWidget requires chart, describeTool and requestText');
        if (typeof state?.storageKey !== 'string' || !state.storageKey.trim())
            throw new TypeError('DrawingToolbarWidget requires a storageKey');
        const root = DrawingToolbarWidget._buildRoot(host, !!state.embedded);
        const widget = new DrawingToolbarWidget(root, hostEl, state.storageKey, deps, !state.embedded);
        hostEl.appendChild(root);
        return widget;
    }

    private static _buildRoot(host: TradingHost, embedded: boolean): HTMLElement {
        const button = (action: string, text: string) => makeElement('button', 'drawing-action', {
            type: 'button', 'data-action': action,
        }, [text]);
        const label = host.t('Drawing tools');
        const icon = (action: 'undo' | 'redo' | 'clear' | 'eraser' | 'objects' | 'tools', text: string) =>
            makeElement('button', 'chart-widget-button', {
                type: 'button', 'data-action': action, 'aria-label': text, title: text,
            }, [chartIcon(action)]);
        const finish = button('finish', host.t('Finish'));
        const cancel = button('cancel', host.t('Cancel'));
        const remove = button('delete', host.t('Delete selected'));
        const command = embedded ? icon : button;
        return makeElement('div', 'drawing-toolbar', { role: 'group', 'aria-label': label }, [
            embedded ? icon('tools', label) : makeElement('select', 'drawing-picker', { 'aria-label': label }, [
                makeElement('option', '', { value: '' }, [host.t('Choose a tool')]),
            ]),
            ...embedded ? [] : [finish, cancel],
            command('undo', host.t('Undo')),
            command('redo', host.t('Redo')),
            ...embedded ? [] : [remove],
            command('clear', host.t('Clear')),
            command('eraser', host.t('Eraser')),
            command('objects', host.t('Objects')),
            makeElement('div', 'drawing-context', {}, [
                makeElement('span', 'drawing-status', { role: 'status' }, []),
                makeElement('div', 'drawing-quick', {}, []),
                ...embedded ? [finish, cancel, remove] : [],
            ]),
            makeElement('section', 'drawing-inspector', { 'aria-label': host.t('Drawing tools'), hidden: '' }, []),
        ]);
    }

    private constructor(
        readonly rootEl: HTMLElement,
        private readonly _container: HTMLElement,
        private readonly _storageKey: string,
        private readonly _deps: DrawingToolbarDeps,
        private readonly _register: boolean,
    ) {
        this._host = _deps.host;
        this._chart = _deps.chart;
        const engine = drawingEngine();
        this.commands = new engine.CommandStack();
        this.controller = new engine.DrawingController({ chart: this._chart, commandStack: this.commands });
        this._picker = rootEl.querySelector('select');
        this._status = rootEl.querySelector('.drawing-status')!;
        this._quick = rootEl.querySelector('.drawing-quick')!;
        this._inspector = rootEl.querySelector('.drawing-inspector')!;
        this._inspector.hidden = true;
        const groups = new Map<string, HTMLElement>();
        for (const type of engine.getDrawingTypes()) {
            const label = _deps.describeTool(type, engine.getDrawingDefinition(type)!.name);
            this._labels.set(type, label);
            if (!this._picker) continue;
            let group = groups.get(label.group);
            if (!group) {
                group = makeElement('optgroup', '', { label: label.group }, []);
                groups.set(label.group, group);
                this._picker.appendChild(group);
            }
            group.appendChild(makeElement('option', '', { value: type }, [label.name]));
        }
        const action = (name: string, run: () => void) => {
            const button = rootEl.querySelector<HTMLButtonElement>(`[data-action="${name}"]`)!;
            button.addEventListener('click', () => { if (!this._disposed) run(); });
            return button;
        };
        if (!this._picker) {
            const toggle = action('tools', () => {
                if (this._menu?.open) { this._menu.close(); return; }
                this._cancelTool();
                this._closeInspector();
                this._menu?.show();
            });
            this._menu = new ChartToolMenu(this._host, toggle, this._labels, type => this.chooseTool(type));
        }
        this._finish = action('finish', () => this.controller.finishCreation());
        this._cancel = action('cancel', () => this._cancelTool());
        this._undo = action('undo', () => { this._cancelTool(); this._closeInspector(); this.commands.undo(); });
        this._redo = action('redo', () => { this._cancelTool(); this._closeInspector(); this.commands.redo(); });
        this._clear = action('clear', () => {
            this._cancelTool();
            const items = this.controller.drawings();
            if (!items.some(item => item.locked)) this.controller.clear();
            else this.commands.transaction(this._host.t('Clear'), () => {
                for (const item of items) if (!item.locked) this.controller.remove(item.id);
            });
        });
        this._remove = action('delete', () => {
            const item = this._selected();
            if (item && !item.locked) this.controller.remove(item.id);
        });
        this._erase = action('eraser', () => {
            if (this._eraser) { this._cancelTool(); return; }
            this._cancelTool();
            this._closeInspector();
            this._eraser = new DrawingEraser(this._container, this._chart, this.controller, this.commands,
                this._host.t('Eraser'), primitive => this._drawingFor(primitive));
            this._container.focus({ preventScroll: true });
            this._sync();
        });
        this._objects = action('objects', () => {
            this._cancelTool();
            if (this._inspector.hidden || this._editingId) this._showObjects();
            else this._closeInspector();
        });
        this._restore();
        this._refreshObjects(this.controller.drawings());
        this._picker?.addEventListener('change', this._choose);
        this._container.addEventListener('keydown', this._key);
        this._container.addEventListener('pointerdown', this._focusChart);
        this.controller.subscribeCreation(this._sync);
        this.commands.subscribe(this._committed);
        this._chart.subscribeInteractionStateChange(this._sync);
        if (this._register) this._host.register(this);
        this._sync();
    }

    private _selected(): DrawingInstance | undefined {
        return this._drawingFor(this._chart.interactionState().selected?.primitive);
    }

    private _drawingFor(primitive: unknown): DrawingInstance | undefined {
        if (!(primitive instanceof this._primitive)) return undefined;
        const { id } = primitive.instance();
        return this.controller.ownsPrimitive(id, primitive) ? this.controller.get(id) : undefined;
    }

    private _cancelTool(): void {
        this._menu?.close();
        this._selection++;
        this.controller.cancelCreation();
        if (this._eraser) {
            this._eraser.dispose();
            this._eraser = null;
            this._sync();
        }
    }

    private readonly _choose = (): void => this.chooseTool(this._picker!.value);

    /// Select a registered tool exactly as the picker does. An empty id exits drawing mode.
    chooseTool(type: string): void {
        if (this._disposed) return;
        this._cancelTool();
        this._closeInspector();
        if (!type) { this._sync(); return; }
        const definition = drawingEngine().getDrawingDefinition(type);
        if (!definition) { this._sync(); return; }
        if (typeof definition.defaultOptions.text === 'string') {
            const selection = this._selection;
            const place = (value: string | null) => {
                if (selection !== this._selection || this._disposed) return;
                const text = value?.trim();
                if (!text) { this._sync(); return; }
                this.controller.beginCreation(type, { options: { text } });
                this._container.focus({ preventScroll: true });
            };
            const answer = this._deps.requestText(this._host.t('Label text'));
            if (answer === null || typeof answer === 'string') place(answer);
            else answer.then(place, error => {
                place(null);
                this._host.log(`DrawingToolbarWidget: could not read label (${String(error)})`);
            });
            return;
        }
        this.controller.beginCreation(type);
        this._container.focus({ preventScroll: true });
    }

    private readonly _focusChart = (event: PointerEvent): void => {
        if ((event.target as HTMLElement)?.tagName === 'CANVAS') {
            this._menu?.close();
            this._closeInspector();
            this._container.focus({ preventScroll: true });
        }
    };

    private _select(id: string): void {
        this._cancelTool();
        this._closeInspector();
        this.controller.select(id);
        this._container.focus({ preventScroll: true });
        this._sync();
    }

    private _shift(item: DrawingInstance, dx: number, dy: number): boolean {
        const pane = this._chart.panes().find(p => p.id() === item.paneId);
        if (!pane) return false;
        const timeScale = pane.timeScale();
        const series = pane.series().find(s => s.priceScaleId() === 'right');
        const points = [];
        for (const point of item.points) {
            let { time, price } = point;
            if (dx) {
                const x = timeScale.timeToCoordinate(time);
                const shifted = x === null ? null : timeScale.coordinateToTime(x + dx);
                if (shifted === null || !Number.isFinite(shifted)) return false;
                time = shifted;
            }
            if (dy) {
                if (!series) return false;
                const y = series.priceToCoordinate(price);
                const shifted = y === null ? null : series.coordinateToPrice(y + dy);
                if (shifted === null || !Number.isFinite(shifted)) return false;
                price = shifted;
            }
            points.push({ time, price });
        }
        this.controller.update(item.id, { points });
        return true;
    }

    private _duplicate(id: string): void {
        let next = '';
        this.commands.transaction(this._host.t('Duplicate'), () => {
            const copy = this.controller.duplicate(id);
            next = copy.id;
            const shown = !copy.locked && copy.visible ? copy : this.controller.update(copy.id, { locked: false, visible: true });
            this._shift(shown, 12, 12);
        });
        this._select(next);
    }

    private _closeInspector(): void {
        if (this._inspector.hidden) return;
        this._inspector.hidden = true;
        this._editingId = null;
        this._objects.setAttribute('aria-expanded', 'false');
        this._inspector.replaceChildren();
        this._quick.hidden = false;
    }

    private _showInspector(title: string, panel: HTMLElement): void {
        this._objects.setAttribute('aria-expanded', 'true');
        this._inspector.hidden = false;
        this._inspector.replaceChildren(makeElement('div', 'drawing-heading', {}, [
            makeElement('strong', '', {}, [title]),
            drawingButton('close', this._host.t('Close'), () => this._closeInspector()),
        ]), panel);
    }

    private _refreshObjects(drawings: readonly DrawingInstance[]): void {
        this._clear.disabled = !drawings.some(d => !d.locked);
        const title = this._host.t('Objects ({0})', drawings.length);
        if (this._menu) {
            this._objects.title = title;
            this._objects.setAttribute('aria-label', title);
        } else this._objects.textContent = title;
        if (this._inspector.hidden) return;
        if (this._editingId) {
            if (!this.controller.has(this._editingId)) this._closeInspector();
        } else this._showObjects(drawings);
    }

    private _name(item: DrawingInstance): string {
        const tool = this._labels.get(item.type)?.name ?? item.type;
        return typeof item.options.text === 'string' ? tool + ' · ' + item.options.text : tool;
    }

    private _showObjects(drawings = this.controller.drawings()): void {
        const host = this._host;
        const list = makeElement('div', 'drawing-list', {}, []);
        const top = this._inspector.querySelector('.drawing-list')?.scrollTop ?? 0;
        this._editingId = null;
        this._quick.hidden = false;
        if (!drawings.length) list.textContent = host.t('No drawings');
        for (const item of [...drawings].reverse()) {
            const { id, locked, visible } = item;
            const select = drawingButton('select', this._name(item), () => this._select(id));
            select.disabled = !visible;
            select.title = id;
            const edit = drawingButton('edit', host.t('Edit'), () => this._edit(item));
            const remove = drawingButton('remove', host.t('Delete'), () => this.controller.remove(id));
            edit.disabled = remove.disabled = locked;
            list.appendChild(makeElement('div', 'drawing-object', { 'data-id': id }, [
                select,
                drawingButton('visible', visible ? host.t('Hide') : host.t('Show'),
                    () => this.controller.setVisible(id, !visible)),
                drawingButton('lock', locked ? host.t('Unlock') : host.t('Lock'),
                    () => this.controller.setLocked(id, !locked)),
                edit,
                drawingButton('copy', host.t('Duplicate'), () => this._duplicate(id)),
                remove,
            ]));
        }
        this._showInspector(host.t('Objects ({0})', drawings.length), list);
        list.scrollTop = top;
    }

    private _edit(item: DrawingInstance): void {
        if (item.locked) return;
        const fromList = !this._inspector.hidden && !this._editingId;
        const done = () => fromList ? this._showObjects() : this._closeInspector();
        this._editingId = item.id;
        this._quick.hidden = true;
        this._showInspector(this._name(item), drawingEditor(this._host, item, (options, points) => {
            const current = this.controller.get(item.id);
            if (!current || current.locked) return;
            if (JSON.stringify(options) !== JSON.stringify(current.options) ||
                points.some((p, i) => p.time !== current.points[i]?.time || p.price !== current.points[i]?.price))
                this.controller.update(item.id, { options, points });
            done();
        }, done));
    }

    private _showQuick(item: DrawingInstance | undefined): void {
        if (this._quickItem === item) return;
        this._quickItem = item;
        if (!item) { this._quick.replaceChildren(); return; }
        const host = this._host;
        const controls = item.locked ? [] : [
            ...quickStyle(host, item, patch => {
                try { this.controller.updateOptions(item.id, patch); }
                catch (error) {
                    host.log(`Drawing style: ${String(error)}`);
                    this._status.textContent = host.t('Check the values and try again');
                }
            }),
            drawingButton('properties', host.t('Properties'), () => this._edit(item)),
        ];
        this._quick.replaceChildren(...controls,
            drawingButton('toggle-lock', item.locked ? host.t('Unlock') : host.t('Lock'),
                () => this.controller.setLocked(item.id, !item.locked)),
            drawingButton('duplicate', host.t('Duplicate'), () => this._duplicate(item.id)),
        );
    }

    private readonly _key = (event: KeyboardEvent): void => {
        const target = event.target as HTMLElement;
        if (event.key === 'Escape' && !this._inspector.hidden) {
            this._closeInspector();
            this._container.focus({ preventScroll: true });
            event.preventDefault();
            event.stopPropagation();
            return;
        }
        if (event.defaultPrevented || target.isContentEditable || /^(INPUT|SELECT|TEXTAREA)$/.test(target.tagName)) return;
        if (this._editingId) return;
        const item = this._selected();
        if (!this._eraser && !this.controller.creation() && !event.ctrlKey && !event.metaKey && !event.altKey
            && (event.key === 'n' || event.key === 'p')) {
            const items = this.controller.drawings().filter(drawing => drawing.visible);
            if (!items.length) return;
            const index = items.findIndex(drawing => drawing.id === item?.id);
            const next = event.key === 'n' ? index + 1 : (index <= 0 ? items.length : index) - 1;
            this._select(items[next % items.length].id);
            event.preventDefault();
            event.stopPropagation();
            return;
        }
        if (item && !this._eraser && !this.controller.creation()) {
            const step = event.shiftKey ? 10 : 1;
            const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0;
            const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0;
            if ((dx || dy) && !event.altKey && !event.ctrlKey && !event.metaKey) {
                event.preventDefault();
                event.stopPropagation();
                if (!item.locked) this._shift(item, dx, dy);
                return;
            }
        }
        let action: HTMLButtonElement;
        if (event.key === 'Escape') action = this._cancel;
        else if (event.key === 'Enter' && target.tagName !== 'BUTTON') action = this._finish;
        else if (event.key === 'Delete') action = this._remove;
        else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z')
            action = event.shiftKey ? this._redo : this._undo;
        else return;
        if (action.disabled || action.hidden) return;
        event.preventDefault();
        event.stopPropagation();
        action.click();
    };

    private readonly _sync = (): void => {
        const active = this.controller.creation();
        const busy = !!active || !!this._eraser;
        const selected = busy ? undefined : this._selected();
        this._showQuick(selected);
        const history = this.commands.snapshot();
        this._undo.disabled = !history.canUndo;
        this._redo.disabled = !history.canRedo;
        this._remove.disabled = !selected || selected.locked;
        const type = active?.type ?? '';
        if (this._picker) {
            if (this._picker.value !== type) this._picker.value = type;
            const title = this._labels.get(type)?.name ?? this._picker.getAttribute('aria-label')!;
            if (this._picker.title !== title) this._picker.title = title;
        } else {
            this._status.parentElement!.hidden = !busy && !selected;
        }
        this._finish.disabled = !active || active.points.length < active.minimumPoints;
        const def = active && drawingEngine().getDrawingDefinition(active.type);
        const stroke = def?.placement === 'stroke';
        this._cancel.hidden = !busy;
        this._finish.hidden = !active || stroke || active.minimumPoints === active.maximumPoints;
        this._remove.hidden = busy || (!!this._menu && this._remove.disabled);
        if (!this._menu) this._clear.hidden = busy;
        this._erase.setAttribute('aria-pressed', String(!!this._eraser));
        const label = this._labels.get(active?.type ?? selected?.type ?? '');
        const status = this._eraser ? this._host.t('Click or drag to erase drawings. Esc to stop.')
            : stroke ? this._host.t('Drag to draw. Release to finish.')
            : active
            ? this._host.t('{0} points placed. {1}', active.points.length, label?.hint || this._host.t('Click to place a point'))
            : label?.name ?? this._host.t('Select a tool, then click on the chart');
        if (this._status.textContent !== status) {
            this._status.textContent = status;
            this._status.title = status;
        }
    };

    private _restore(): void {
        try {
            const raw = this._host.preferences.get(this._storageKey, null);
            if (raw !== null) this.controller.replaceAll(JSON.parse(raw), { unknownType: 'error' });
        } catch (error) {
            // Preserve the saved layout if parsing or restoring any drawing failed.
            this._writable = false;
            this._host.log(`DrawingToolbarWidget: could not restore drawings (${String(error)})`);
        }
    }

    private readonly _committed = (): void => {
        if (this.commands.snapshot().transactionActive) return;
        // DrawingController sorts a copy. Do that once per edit, outside pointer previews.
        const drawings = this.controller.drawings();
        this._refreshObjects(drawings);
        this._sync();
        if (!this._writable) return;
        try {
            this._host.preferences.set(this._storageKey, JSON.stringify(drawings));
        } catch (error) {
            this._host.log(`DrawingToolbarWidget: could not save drawings (${String(error)})`);
        }
    };

    dispose(): void {
        if (this._disposed) return;
        this._disposed = true;
        this._cancelTool();
        this._container.removeEventListener('keydown', this._key);
        this._container.removeEventListener('pointerdown', this._focusChart);
        this._picker?.removeEventListener('change', this._choose);
        this._chart.unsubscribeInteractionStateChange(this._sync);
        this.commands.unsubscribe(this._committed);
        this.controller.unsubscribeCreation(this._sync);
        this.controller.dispose();
        this.commands.clear();
        if (this._register) this._host.unregister(this);
        this.rootEl.remove();
    }
}
