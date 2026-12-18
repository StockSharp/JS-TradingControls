import {
    chartUiEngine, createChart, priceSeries, type ChartOptions, type ChartTypePalette, type ChartTypeSwitcher,
    type ChartTypeSwitcherCandle, type ChartTypeValue, type ChartUi, type ChartUiHost, type HistogramData,
    type IChartApi, type ISeriesApi,
} from './chart-engine.js';
import { chartButton } from './chart-icons.js';
import { toolbarRoot, WidgetToolbar, type ChartToolbar, type ChartToolbarOptions, type StudyDialog } from './chart-toolbar.js';
export type { ChartToolbar, ChartToolbarOptions, ChartToolbarButton } from './chart-toolbar.js';
export type { ChartTypeSource } from './chart-type-menu.js';
import { ControlTypes } from './control-types.js';
import { makeElement } from './dom.js';
import type { DrawingToolbarWidget } from './drawing-toolbar-widget.js';
import { assertHost, type TradingHost } from './trading-host.js';

/// Unix seconds, OHLC and optional volume.
export type ChartBar = ChartTypeSwitcherCandle;

export interface ChartWidgetState {
    /// Scope drawings and indicator templates to this chart.
    storageKey: string;
    /// Passed to createChart, including the host's renderer choice.
    options?: ChartOptions;
    chartType?: ChartTypeValue;
    showVolume?: boolean;
    toolbar?: ChartToolbarOptions;
}

export interface ChartWidgetDeps {
    host: TradingHost;
}

export interface ChartToolbarDeps extends ChartWidgetDeps {
    chart: IChartApi;
    dialog?: StudyDialog;
}

function candleColors({ up, down }: ChartTypePalette) {
    return {
        upColor: up, downColor: down, borderUpColor: up, borderDownColor: down,
        wickUpColor: up, wickDownColor: down,
    };
}

/// A price chart with the chart UI and a drawing toolbar. Each instance owns
/// its chart, its current price series, and its own drawing history.
export class ChartWidget {
    static readonly TYPE = ControlTypes.Chart;
    readonly chart: IChartApi;
    readonly ui: ChartUi;
    readonly drawings: DrawingToolbarWidget;
    readonly volume: ISeriesApi<HistogramData>;
    private readonly _switcher: ChartTypeSwitcher;
    private readonly _palette: ChartTypePalette;
    private readonly _volumeButton: HTMLButtonElement;
    private readonly _toolbar: WidgetToolbar;
    private readonly _offSeries: () => void;
    private _bars: ChartBar[] = [];
    private _showVolume: boolean;
    private _disposed = false;

    static create(hostEl: HTMLElement, state: ChartWidgetState, deps: ChartWidgetDeps): ChartWidget {
        const host = assertHost(deps?.host, 'ChartWidget');
        if (typeof state?.storageKey !== 'string' || !state.storageKey.trim())
            throw new TypeError('ChartWidget requires a storageKey');
        const engine = chartUiEngine();
        if (state.chartType !== undefined && !engine.parseChartType(state.chartType))
            throw new TypeError('ChartWidget requires a supported chartType');
        const root = ChartWidget._buildRoot(host);
        hostEl.appendChild(root);
        try {
            return new ChartWidget(root, state, host);
        } catch (error) {
            root.remove();
            throw error;
        }
    }

    /// Wrap an existing chart container with the same rail, keeping its series
    /// and chart lifetime under host control. Dispose before removing the chart.
    static attachToolbar(plotEl: HTMLElement, state: Pick<ChartWidgetState, 'storageKey' | 'toolbar'>, deps: ChartToolbarDeps): ChartToolbar {
        const host = assertHost(deps?.host, 'ChartWidget.attachToolbar');
        if (typeof state?.storageKey !== 'string' || !state.storageKey.trim())
            throw new TypeError('ChartWidget requires a storageKey');
        // createChartUi groups the plot, legend and secondary panes. Keep the
        // whole stack together so the legend and splitters never overlap the rail.
        const plot = plotEl.closest<HTMLElement>('.chart-panes-wrapper') ?? plotEl;
        const parent = plot.parentElement;
        if (!parent || !deps.chart || plotEl.closest('.chart-widget'))
            throw new TypeError('ChartWidget.attachToolbar requires a mounted chart without a toolbar');
        const rootEl = toolbarRoot(host, !!deps.dialog);
        parent.insertBefore(rootEl, plot);
        const restore = () => {
            if (rootEl.parentElement) rootEl.parentElement.insertBefore(plot, rootEl);
            rootEl.remove();
        };
        let toolbar: WidgetToolbar | undefined;
        try {
            rootEl.querySelector('.chart-widget-plot')!.appendChild(plot);
            toolbar = new WidgetToolbar(rootEl, state.storageKey, host, deps.chart, deps.dialog);
            toolbar.setToolbarOptions(state.toolbar ?? {});
            const view: ChartToolbar = {
                rootEl, drawings: toolbar.drawings,
                setToolbarOptions: options => toolbar?.setToolbarOptions(options),
                setTypeSwitcher: source => toolbar?.setTypeSwitcher(source),
                dispose() {
                    if (!toolbar) return;
                    toolbar.dispose();
                    toolbar = undefined;
                    host.unregister(view);
                    restore();
                },
            };
            host.register(view);
            return view;
        } catch (error) {
            toolbar?.dispose();
            restore();
            throw error;
        }
    }

    private static _buildRoot(host: TradingHost): HTMLElement {
        const root = toolbarRoot(host, true, chartButton('volume', host.t('Volume')));
        root.querySelector('.chart-widget-plot')!.appendChild(makeElement('div', 'chart-wrap', {}, []));
        return root;
    }

    private constructor(readonly rootEl: HTMLElement, state: ChartWidgetState, private readonly _host: TradingHost) {
        const engine = chartUiEngine();
        const series = priceSeries();
        const { up, down, grid } = _host.presentation.canvasPalette();
        this._palette = { ...engine.defaultChartTypePalette, up, down };
        this._showVolume = state.showVolume ?? true;
        this._volumeButton = rootEl.querySelector('[data-chart-action="volume"]')!;
        const wrap = rootEl.querySelector<HTMLElement>('.chart-wrap')!;
        const host: ChartUiHost = {
            translate: _host.t.bind(_host),
            formatters: engine.defaultChartFormatters,
            notify: message => _host.log(message),
        };
        this.chart = createChart(wrap, {
            ...state.options,
            layout: {
                background: { type: 'solid', color: 'transparent' }, textColor: grid, attributionLogo: false,
                ...state.options?.layout,
            },
        });
        let ui: ChartUi | undefined;
        let toolbar: WidgetToolbar | undefined;
        try {
            const price = this.chart.addSeries(series.CandlestickSeries, candleColors(this._palette));
            this.volume = this.chart.addSeries(series.HistogramSeries, {
                priceScaleId: '', priceFormat: { type: 'volume' }, color: this._palette.areaTop,
                priceLineVisible: false, lastValueVisible: false, visible: this._showVolume,
            });
            this.volume.priceScale().applyOptions({ scaleMargins: { top: 0.85, bottom: 0 } });
            this._switcher = new engine.ChartTypeSwitcher({
                chart: this.chart, series: price, initialType: 'candle', availableTypes: engine.allChartTypes,
                palette: this._palette, host,
            });
            this.ui = ui = engine.createChartUi(this.chart, {
                container: wrap, host, priceSource: price, chartTypes: [],
                storage: {
                    load: key => _host.preferences.get(`${state.storageKey}:${key}`, null),
                    save: (key, value) => _host.preferences.set(`${state.storageKey}:${key}`, value),
                },
            });
            this._toolbar = toolbar = new WidgetToolbar(rootEl, state.storageKey, _host, this.chart, ui.dialog, () => {
                this._showVolume = !this._showVolume;
                this.volume.applyOptions({ visible: this._showVolume });
                this._volumeButton.setAttribute('aria-pressed', String(this._showVolume));
            });
            this.drawings = toolbar.drawings;
            this._offSeries = this._switcher.onSeriesChanged(series => {
                this.ui.menu.setPriceSource(series);
                this._syncSeries();
            });
            toolbar.setTypeSwitcher(this._switcher);
            this.setToolbarOptions(state.toolbar ?? {});
            this._syncSeries();
            this.setChartType(state.chartType ?? 'candle');
            _host.register(this);
        } catch (error) {
            toolbar?.dispose();
            ui?.dispose();
            this.chart.remove();
            throw error;
        }
    }

    /// The current price series. Switching chart types replaces it.
    get series(): ISeriesApi { return this._switcher.getCurrentSeries(); }

    get chartType(): ChartTypeValue { return this._switcher.getCurrentType(); }

    setChartType(type: ChartTypeValue): void {
        if (this._disposed) return;
        this._switcher.switchType(type);
    }

    /// Replace the button and menu settings without rebuilding the chart or changing its data.
    setToolbarOptions(options: ChartToolbarOptions): void {
        this._toolbar.setToolbarOptions(options);
    }

    /// Subscribe to price series changes from both the UI and setChartType.
    onSeriesChanged(handler: (series: ISeriesApi, type: ChartTypeValue) => void): () => void {
        return this._switcher.onSeriesChanged(handler);
    }

    /// Replace the window. Live updates never mutate the caller's array or bars.
    setData(bars: readonly ChartBar[]): void {
        if (this._disposed) return;
        this._bars = bars.map(bar => ({ ...bar }));
        this._switcher.setRawCandles(this._bars);
        this._syncSeries();
        this.chart.timeScale().fitContent();
    }

    private _syncSeries(): void {
        // Renko and P&F use a transformed timeline. Raw time-based volume
        // would put the original timestamps back on the horizontal axis.
        const derived = chartUiEngine().isDerivedChartType(this.chartType);
        this._volumeButton.disabled = derived;
        this._volumeButton.setAttribute('aria-pressed', String(!derived && this._showVolume));
        this.volume.setData(derived ? [] : this._bars.map(bar => ({ time: bar.time, value: bar.volume ?? 0 })));
        const candles = this._switcher.getIndicatorCandles();
        this.ui.engine.setCandles(candles, { rewindableTail: derived });
        this.ui.legend.setRawCandles(candles);
    }

    /// Replace the current candle or append a new one. Use setData for historical edits.
    update(bar: ChartBar): void {
        if (this._disposed) return;
        const last = this._bars[this._bars.length - 1];
        if (!last) { this.setData([bar]); return; }
        if (bar.time < last.time) throw new RangeError('ChartWidget.update requires the latest or a newer bar');
        const next = { ...bar };
        if (next.time === last.time) this._bars[this._bars.length - 1] = next;
        else this._bars.push(next);
        this._switcher.updatePrice(next);
        if (!chartUiEngine().isDerivedChartType(this.chartType))
            this.volume.update({ time: next.time, value: next.volume ?? 0 });
        this.ui.engine.onLiveUpdate();
        this.ui.legend.setRawCandles(this._switcher.getIndicatorCandles());
    }

    /// Re-read the host's candle colors after a theme change.
    refreshTheme(): void {
        if (this._disposed) return;
        const { up, down } = this._host.presentation.canvasPalette();
        Object.assign(this._palette, { up, down });
        if (this.chartType !== 'line' && this.chartType !== 'area')
            this.series.applyOptions(candleColors(this._palette));
    }

    dispose(): void {
        if (this._disposed) return;
        this._disposed = true;
        this._offSeries();
        this._toolbar.dispose();
        this.ui.dialog.hide();
        this.ui.dispose();
        this.chart.remove();
        this._host.unregister(this);
        this.rootEl.remove();
    }
}
