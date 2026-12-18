import type { ChartTypeValue, ChartUi, IChartApi } from './chart-engine.js';
import { ChartTypeMenu, type ChartTypeSource } from './chart-type-menu.js';
import { chartButton, chartIcon } from './chart-icons.js';
import { chartDrawingLabels } from './chart-drawing-labels.js';
import { makeElement } from './dom.js';
import { DrawingToolbarWidget } from './drawing-toolbar-widget.js';
import type { TradingHost } from './trading-host.js';

/// Use the host chart's indicator dialog when one is installed.
export type StudyDialog = Pick<ChartUi['dialog'], 'show' | 'showForPane'>;

const buttons = {
    chartType: '[data-chart-action="chart-type"]',
    indicators: '[data-chart-action="indicators"]',
    pane: '[data-chart-action="pane"]',
    volume: '[data-chart-action="volume"]',
    trendLine: '[data-chart-action="trend-line"]',
    fibonacciRetracement: '[data-chart-action="fibonacci-retracement"]',
    freehand: '[data-chart-action="freehand"]',
    highlighter: '[data-chart-action="highlighter"]',
    tools: '[data-action="tools"]',
    undo: '[data-action="undo"]',
    redo: '[data-action="redo"]',
    clear: '[data-action="clear"]',
    eraser: '[data-action="eraser"]',
    objects: '[data-action="objects"]',
    fit: '[data-chart-action="fit"]',
    fullscreen: '[data-chart-action="fullscreen"]',
} as const;

export type ChartToolbarButton = keyof typeof buttons;

export interface ChartToolbarOptions {
    /// Omitted buttons stay visible if their feature is available.
    buttons?: Partial<Record<ChartToolbarButton, boolean>>;
    /// Menu order and inclusion. An empty list hides the picker.
    chartTypes?: readonly ChartTypeValue[];
}

export interface ChartToolbar {
    readonly rootEl: HTMLElement;
    readonly drawings: DrawingToolbarWidget;
    setToolbarOptions(options: ChartToolbarOptions): void;
    setTypeSwitcher(source: ChartTypeSource | null): void;
    dispose(): void;
}

/// Shared rail for a price widget and for charts whose series belong to the host.
export function toolbarRoot(host: TradingHost, hasStudies: boolean, volume?: HTMLElement): HTMLElement {
    const type = makeElement('button', 'chart-widget-button chart-widget-type', {
        type: 'button', 'data-chart-action': 'chart-type', 'aria-haspopup': 'menu', hidden: '',
    }, []);
    const studies = hasStudies ? [
        chartButton('indicators', host.t('Indicators')),
        chartButton('pane', host.t('Add pane')),
    ] : [];
    const controls = [type, ...studies, ...volume ? [volume] : []];
    return makeElement('div', 'chart-widget', { role: 'region', 'aria-label': host.t('Price chart'), tabindex: '0' }, [
        makeElement('div', 'chart-widget-bar', { role: 'group', 'aria-label': host.t('Price chart') }, [
            makeElement('div', 'chart-widget-series', {}, controls),
            makeElement('div', 'chart-widget-shortcuts', { role: 'group', 'aria-label': host.t('Drawing tools') }, [
                chartButton('trend-line', host.t('Trend Line')),
                chartButton('fibonacci-retracement', host.t('Fibonacci Retracement')),
                chartButton('freehand', host.t('Freehand pen')),
                chartButton('highlighter', host.t('Highlighter')),
            ]),
            makeElement('div', 'chart-widget-view', {}, [
                chartButton('fit', host.t('Fit chart')),
                chartButton('fullscreen', host.t('Fullscreen')),
            ]),
        ]),
        makeElement('div', 'chart-widget-plot', {}, []),
        makeElement('dialog', 'chart-widget-label', { 'aria-label': host.t('Label text') }, [
            makeElement('form', '', { method: 'dialog' }, [
                makeElement('label', '', {}, [
                    host.t('Label text'), makeElement('input', 'drawing-value', {
                        type: 'text', required: '', autofocus: '', autocomplete: 'off',
                    }, []),
                ]),
                makeElement('button', 'drawing-action', { type: 'submit', value: 'place' }, [host.t('Place label')]),
                makeElement('button', 'drawing-action', { type: 'submit', value: '', formnovalidate: '' }, [host.t('Cancel')]),
            ]),
        ]),
    ]);
}

export class WidgetToolbar implements ChartToolbar {
    readonly drawings: DrawingToolbarWidget;
    private readonly _types: ChartTypeMenu;
    private _options: ChartToolbarOptions = {};
    private readonly _fullscreen: HTMLButtonElement;
    private readonly _shortcuts: HTMLButtonElement[];
    private readonly _label: HTMLDialogElement;
    private _disposed = false;

    constructor(
        readonly rootEl: HTMLElement, storageKey: string, private readonly _host: TradingHost,
        private readonly _chart: IChartApi, private readonly _dialog?: StudyDialog,
        private readonly _toggleVolume?: () => void,
    ) {
        this._label = rootEl.querySelector('.chart-widget-label')!;
        this._shortcuts = Array.from(rootEl.querySelectorAll('.chart-widget-shortcuts button'));
        this._fullscreen = rootEl.querySelector('[data-chart-action="fullscreen"]')!;
        this._types = new ChartTypeMenu(rootEl.querySelector<HTMLButtonElement>(buttons.chartType)!, _host);
        this._syncFullscreen();
        this.drawings = DrawingToolbarWidget.create(rootEl, { storageKey, embedded: true }, {
            host: _host, chart: _chart, describeTool: chartDrawingLabels(_host), requestText: () => this._requestText(),
        });
        const bar = rootEl.querySelector('.chart-widget-bar')!;
        bar.insertBefore(this.drawings.rootEl, bar.querySelector('.chart-widget-view'));
        this.drawings.controller.subscribeCreation(this._syncShortcuts);
        this._syncShortcuts();
        rootEl.addEventListener('fullscreenchange', this._syncFullscreen);
        bar.addEventListener('click', this._action);
    }

    setTypeSwitcher(source: ChartTypeSource | null): void {
        if (this._disposed) return;
        this._types.bind(source);
        this._applyOptions();
    }

    setToolbarOptions(options: ChartToolbarOptions): void {
        if (this._disposed) return;
        this._options = { buttons: { ...options.buttons }, chartTypes: options.chartTypes?.slice() };
        this._applyOptions();
    }

    private _applyOptions(): void {
        const { buttons: visible, chartTypes } = this._options;
        this._types.configure(visible?.chartType !== false, chartTypes);
        const bar = this.rootEl.querySelector<HTMLElement>('.chart-widget-bar')!;
        for (const key of Object.keys(buttons) as ChartToolbarButton[]) {
            if (key === 'chartType') continue;
            const button = bar.querySelector<HTMLElement>(buttons[key]);
            if (button) button.hidden = visible?.[key] === false
                || (key === 'fullscreen' && !this.rootEl.ownerDocument.fullscreenEnabled);
        }
        let any = false;
        for (const name of ['.chart-widget-series', '.chart-widget-shortcuts', '.drawing-toolbar', '.chart-widget-view']) {
            const group = bar.querySelector<HTMLElement>(name)!;
            const shown = Array.from(group.children).some(child =>
                child.classList.contains('chart-widget-button') && !(child as HTMLElement).hidden);
            if (group !== this.drawings.rootEl) group.hidden = !shown;
            any ||= shown;
        }
        bar.hidden = !any;
    }

    private readonly _syncShortcuts = (): void => {
        const active = this.drawings.controller.creation()?.type;
        for (const shortcut of this._shortcuts)
            shortcut.setAttribute('aria-pressed', String(shortcut.dataset.chartAction === active));
    };

    private readonly _syncFullscreen = (): void => {
        const active = this.rootEl.ownerDocument.fullscreenElement === this.rootEl;
        const text = active ? this._host.t('Exit fullscreen') : this._host.t('Fullscreen');
        this._fullscreen.replaceChildren(chartIcon(active ? 'restore' : 'fullscreen'));
        this._fullscreen.title = text;
        this._fullscreen.setAttribute('aria-label', text);
        this._fullscreen.setAttribute('aria-pressed', String(active));
    };

    private readonly _action = (event: Event): void => {
        if (this._disposed) return;
        const action = (event.target as Element).closest<HTMLButtonElement>('[data-chart-action]')?.dataset.chartAction;
        if (!action) return;
        switch (action) {
            case 'chart-type':
                this.drawings.chooseTool('');
                this._types.toggle();
                break;
            case 'indicators': this._dialog?.show(); break;
            case 'pane': this._dialog?.showForPane('__new__'); break;
            case 'fit': this._chart.timeScale().fitContent(); break;
            case 'fullscreen': {
                const doc = this.rootEl.ownerDocument;
                const change = doc.fullscreenElement === this.rootEl ? doc.exitFullscreen() : this.rootEl.requestFullscreen();
                void change.catch(error => this._host.log(`ChartWidget: fullscreen unavailable (${String(error)})`));
                break;
            }
            case 'volume': this._toggleVolume?.(); break;
            default:
                this.drawings.chooseTool(this.drawings.controller.creation()?.type === action ? '' : action);
        }
    };

    private _requestText(): Promise<string | null> {
        const input = this._label.querySelector('input')!;
        input.value = '';
        this._label.returnValue = '';
        this._label.showModal();
        return new Promise(resolve => {
            this._label.addEventListener('close', () => resolve(this._label.returnValue === 'place' ? input.value : null),
                { once: true });
        });
    }

    dispose(): void {
        if (this._disposed) return;
        this._disposed = true;
        this.rootEl.removeEventListener('fullscreenchange', this._syncFullscreen);
        this.rootEl.querySelector('.chart-widget-bar')!.removeEventListener('click', this._action);
        this._types.dispose();
        if (this._label.open) this._label.close();
        this.drawings.controller.unsubscribeCreation(this._syncShortcuts);
        this.drawings.dispose();
    }
}
