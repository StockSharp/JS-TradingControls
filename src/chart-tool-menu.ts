import { chartIcon, drawingIcon } from './chart-icons.js';
import { makeElement } from './dom.js';
import type { DrawingToolLabel } from './drawing-toolbar-widget.js';
import type { TradingHost } from './trading-host.js';

// A menu per chart. Groups and search both use the same localized registry
// that supplies the standalone toolbar's select.
export class ChartToolMenu {
    private readonly _panel: HTMLElement;
    private readonly _search: HTMLInputElement;
    private readonly _list: HTMLElement;
    private readonly _empty: HTMLElement;
    private readonly _groups = new Map<string, HTMLDetailsElement>();

    constructor(host: TradingHost, private readonly _toggle: HTMLButtonElement,
        labels: ReadonlyMap<string, DrawingToolLabel>, choose: (type: string) => void) {
        const title = host.t('Drawing tools');
        const search = host.t('Search drawing tools');
        this._search = makeElement('input', 'drawing-value', {
            type: 'search', placeholder: search, 'aria-label': search, autocomplete: 'off',
        }, []) as HTMLInputElement;
        this._list = makeElement('div', 'chart-tool-list', {}, []);
        this._empty = makeElement('div', 'chart-tool-empty', { hidden: '' }, [host.t('No matching tools')]);
        const close = makeElement('button', 'chart-widget-button', {
            type: 'button', 'aria-label': host.t('Close'), title: host.t('Close'),
        }, [chartIcon('close')]);
        this._panel = makeElement('section', 'chart-tool-menu', { hidden: '', 'aria-label': title }, [
            makeElement('div', 'drawing-heading', {}, [this._search, close]), this._list, this._empty,
        ]);
        this.close();
        _toggle.parentElement!.appendChild(this._panel);
        for (const [type, label] of labels) {
            let group = this._groups.get(label.group);
            if (!group) {
                const summary = makeElement('summary', '', {}, [drawingIcon(type), label.group]);
                group = makeElement('details', '', {}, [summary]) as HTMLDetailsElement;
                this._list.appendChild(group);
                this._groups.set(label.group, group);
            }
            const item = makeElement('button', 'chart-tool-item', {
                type: 'button', 'data-drawing': type, title: label.hint || label.name,
            }, [drawingIcon(type), label.name]);
            item.addEventListener('click', () => choose(type));
            group.appendChild(item);
        }
        close.addEventListener('click', () => this.close(true));
        this._search.addEventListener('input', () => this._filter());
        this._panel.addEventListener('keydown', e => {
            if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                this.close(true);
            } else if (e.key === 'Enter' && e.target === this._search && this._search.value.trim()) {
                e.preventDefault();
                this._list.querySelector<HTMLButtonElement>('details:not([hidden]) button:not([hidden])')?.click();
            }
        });
        this._panel.addEventListener('focusout', e => {
            const next = e.relatedTarget as Node | null;
            if (next && !this._panel.contains(next) && next !== _toggle) this.close();
        });
    }

    get open(): boolean { return !this._panel.hidden; }

    show(): void {
        this._panel.hidden = false;
        this._toggle.setAttribute('aria-expanded', 'true');
        this._search.value = '';
        this._filter();
        this._search.focus({ preventScroll: true });
    }

    close(restoreFocus = false): void {
        this._panel.hidden = true;
        this._toggle.setAttribute('aria-expanded', 'false');
        if (restoreFocus) this._toggle.focus({ preventScroll: true });
    }

    private _filter(): void {
        const term = this._search.value.trim().toLocaleLowerCase();
        let any = false;
        for (const [title, group] of this._groups) {
            const match = title.toLocaleLowerCase().includes(term);
            let visible = false;
            for (const item of group.querySelectorAll('button')) {
                item.hidden = !match && !item.textContent!.toLocaleLowerCase().includes(term);
                if (!item.hidden) visible = true;
            }
            if (visible) any = true;
            group.hidden = !visible;
            group.open = !!term && visible;
        }
        this._empty.hidden = any;
        this._list.scrollTop = 0;
    }
}
