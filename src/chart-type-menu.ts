import type { ChartTypeSwitcher, ChartTypeValue } from './chart-engine.js';
import { chartIcon } from './chart-icons.js';
import { makeElement } from './dom.js';
import type { TradingHost } from './trading-host.js';

/// The series stays with its owner. A host can provide the chart engine's
/// ChartTypeSwitcher directly or implement this subset for an existing chart.
export type ChartTypeSource = Pick<ChartTypeSwitcher,
    'getCurrentType' | 'getAvailableTypes' | 'switchType' | 'onSeriesChanged'>;

export class ChartTypeMenu {
    private readonly _title: string;
    private readonly _names: Record<ChartTypeValue, string>;
    private readonly _menu: HTMLElement;
    private readonly _items = new Map<ChartTypeValue, HTMLElement>();
    private _source: ChartTypeSource | null = null;
    private _unsubscribe?: () => void;

    constructor(private readonly _toggle: HTMLButtonElement, host: TradingHost) {
        this._title = host.t('Chart type');
        this._names = {
            candle: host.t('Candles'), bar: host.t('Bars'), line: host.t('Line'), area: host.t('Area'),
            heikin: host.t('Heikin-Ashi'), renko: host.t('Renko'), pf: host.t('Point & figure'),
        };
        this._menu = makeElement('div', 'chart-type-menu', { role: 'menu', 'aria-label': this._title }, []);
        _toggle.parentElement!.appendChild(this._menu);
        this.close();
        _toggle.addEventListener('keydown', this._openWithKey);
        this._menu.addEventListener('keydown', this._navigate);
        this._menu.addEventListener('focusout', event => {
            if (event.relatedTarget !== _toggle && !this._menu.contains(event.relatedTarget as Node | null)) this.close();
        });
    }

    bind(source: ChartTypeSource | null): void {
        this._unsubscribe?.();
        this._source = source;
        this._unsubscribe = source?.onSeriesChanged(this._sync);
    }

    configure(visible: boolean, requested?: readonly ChartTypeValue[]): void {
        this.close();
        this._items.clear();
        this._menu.replaceChildren();
        const available = this._source?.getAvailableTypes() ?? [];
        for (const type of requested ?? available) {
            if (!available.includes(type) || this._items.has(type)) continue;
            const item = makeElement('button', 'chart-type-item', {
                type: 'button', role: 'menuitemradio', 'data-chart-type': type, tabindex: '-1',
            }, [chartIcon(type), makeElement('span', '', {}, [this._names[type]]), chartIcon('check')]);
            item.addEventListener('click', () => {
                if (this._toggle.hidden || this._menu.hidden) return;
                this.close(true);
                if (this._source?.getCurrentType() !== type) this._source?.switchType(type);
            });
            this._items.set(type, item);
            this._menu.appendChild(item);
        }
        this._toggle.hidden = !visible || !this._items.size;
        this._sync();
    }

    private readonly _sync = (): void => {
        const type = this._source?.getCurrentType();
        if (!type) return;
        this._toggle.replaceChildren(chartIcon(type));
        this._toggle.title = this._title + ' · ' + this._names[type];
        this._toggle.setAttribute('aria-label', this._toggle.title);
        for (const [value, item] of this._items)
            item.setAttribute('aria-checked', String(value === type));
    };

    toggle(): void {
        if (!this._menu.hidden) { this.close(true); return; }
        if (!this._source || this._toggle.hidden) return;
        this._menu.hidden = false;
        this._toggle.setAttribute('aria-expanded', 'true');
        (this._items.get(this._source.getCurrentType()) ?? this._menu.firstElementChild as HTMLElement).focus();
    }

    close(restoreFocus = false): void {
        this._menu.hidden = true;
        this._toggle.setAttribute('aria-expanded', 'false');
        if (restoreFocus) this._toggle.focus({ preventScroll: true });
    }

    private readonly _openWithKey = (event: KeyboardEvent): void => {
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
        event.preventDefault();
        event.stopPropagation();
        this.toggle();
    };

    private readonly _navigate = (event: KeyboardEvent): void => {
        const items = [...this._items.values()];
        const index = items.indexOf(event.target as HTMLElement);
        if (index < 0) return;
        switch (event.key) {
            case 'ArrowDown': items[(index + 1) % items.length].focus(); break;
            case 'ArrowUp': items[(index + items.length - 1) % items.length].focus(); break;
            case 'Home': items[0].focus(); break;
            case 'End': items[items.length - 1].focus(); break;
            case 'Escape': this.close(true); break;
            default: return;
        }
        event.preventDefault();
        event.stopPropagation();
    };

    dispose(): void {
        this.bind(null);
        this._toggle.removeEventListener('keydown', this._openWithKey);
        this._menu.remove();
    }
}
