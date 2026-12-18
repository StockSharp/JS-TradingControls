import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { asDom, asFake, el, installFakeDom, resizeObservers, type FakeElement } from './fake-dom.js';
import { fakeHost } from './fake-host.js';
import { allElements } from './panel-probe.js';
import { formatPrice } from '../src/formatters.js';
import { TradeFeedWidget } from '../src/tradefeed-widget.js';
import type { TradeRow } from '../src/trading-data.js';

installFakeDom();

const TAPE: TradeRow[] = [
    { id: 3, symbol: 'BTC/USDT@SS', side: 'Buy', price: 68420.5, quantity: 0.25, time: '2026-04-30T12:00:03Z' },
    { id: 2, symbol: 'BTC/USDT@SS', side: 'Sell', price: 68410.0, quantity: 0.1, time: '2026-04-30T12:00:02Z' },
    { id: 1, symbol: 'BTC/USDT@SS', side: 0, price: 68400.0, quantity: 1.5, time: '2026-04-30T12:00:01Z' },
];

interface Subscription {
    op: string;
    symbol: string;
    level: string;
}

function tradeFeedPanel(state: Record<string, unknown> = {}, ownTradesTab = true) {
    const parent = el('div');
    const host = fakeHost();
    const subscriptions: Subscription[] = [];
    const picked: ((symbol: string) => void)[] = [];
    host.trading.marketData.addSymbol = (symbol, level) => {
        subscriptions.push({ op: 'add', symbol, level });
        return Promise.resolve(true);
    };
    host.trading.marketData.removeSymbol = (symbol, level) => {
        subscriptions.push({ op: 'remove', symbol, level });
        return Promise.resolve(true);
    };
    host.trading.pickInstrument = (onPicked) => picked.push(onPicked);

    const widget = TradeFeedWidget.create(asDom(parent), state, { host, ownTradesTab });
    const root = parent.childNodes[0] as FakeElement;
    // Nothing lays anything out here, so the canvas is told how big it is —
    // otherwise every bubble lands in a one-pixel box.
    asFake(widget.bubbleCanvas).setRect({ left: 0, top: 0, width: 400, height: 200 });
    return { widget, root, host, subscriptions, picked };
}

function rows(root: FakeElement): FakeElement[] {
    const all = root.querySelector('.tf-market tbody')!.childNodes as FakeElement[];
    // The grid renders one "nothing here" row into an empty tape; these tests
    // count prints.
    return all.filter(tr => !(tr.childNodes as FakeElement[]).some(td => td.className.includes('grid-empty')));
}

/// The columns a row actually shows, by the key the grid stamps on each cell.
function cells(row: FakeElement): string[] {
    return (row.childNodes as FakeElement[]).map(c => c.getAttribute('data-col') || '');
}

function cell(row: FakeElement, col: string): FakeElement {
    return (row.childNodes as FakeElement[]).find(c => c.getAttribute('data-col') === col)!;
}

function button(root: FakeElement, selector: string): FakeElement {
    return root.querySelector(selector)!;
}

function click(element: FakeElement): void {
    element.dispatchEvent({ type: 'click', target: element });
}

function context(widget: TradeFeedWidget) {
    return asFake(widget.bubbleCanvas).getContext('2d')!;
}

function showBubbles(root: FakeElement): void {
    click(root.querySelectorAll('.tf-view-btn')[1]!);
}

describe('TradeFeedWidget builds its own panel', () => {
    it('renders the shell a host stylesheet and a docking host both read', () => {
        const { root } = tradeFeedPanel();
        assert.equal(root.className, 'terminal-panel tradefeed-panel tf-tab-market tf-view-list');
        assert.equal(root.getAttribute('role'), 'region');
        assert.equal(root.getAttribute('aria-label'), 'TradeFeed');
        assert.equal(root.querySelector('.panel-header')!.childNodes[0].textContent, 'MarketTrades');
        // The two panes and the canvas the stylesheet shows one of at a time.
        assert.equal(root.querySelector('.tf-market')!.getAttribute('aria-live'), 'polite');
        assert.notEqual(root.querySelector('.tf-my'), null);
        assert.equal(asFake(root.querySelector('.tf-bubbles')).tagName, 'CANVAS');
        // The extras ribbon exists from the start and says it is empty.
        assert.equal(root.querySelector('.tf-extras')!.getAttribute('hidden'), '');
    });

    it('carries the chrome the Razor template never rendered, so both gestures are live', () => {
        const { root } = tradeFeedPanel();
        const header = root.querySelector('.panel-header')!;
        assert.deepStrictEqual(
            header.querySelectorAll('button').map(b => b.getAttribute('title')),
            ['AddInstrument', 'Add trade feed', 'ListView', 'BubbleChart', 'ClosePanel']);
        assert.deepStrictEqual(
            header.querySelectorAll('button').map(b => (b.childNodes[0] as FakeElement).className),
            ['bi bi-plus-lg', 'bi bi-window-plus', 'bi bi-list-ul', 'bi bi-circle-fill', 'bi bi-x']);

        const tabs = root.querySelector('.tf-tabs')!;
        assert.equal(tabs.getAttribute('role'), 'tablist');
        assert.deepStrictEqual(tabs.querySelectorAll('.tf-tab').map(t => t.textContent), ['MarketTrades', 'My trades']);
        assert.deepStrictEqual(tabs.querySelectorAll('.tf-tab').map(t => t.getAttribute('aria-selected')), ['true', 'false']);
    });

    it('wires its chrome through the port — nothing it renders carries an onclick', () => {
        const { widget, root, host, picked } = tradeFeedPanel();
        for (const element of allElements(root))
            assert.equal(element.getAttribute('onclick'), null, `${element.tagName} carries an onclick`);

        click(button(root, '.panel-add-btn'));
        assert.deepStrictEqual(host.calls.spawned, [{ extras: [] }]);

        click(button(root, '.tf-add-symbol-btn'));
        assert.equal(picked.length, 1, 'the + asks the host to run its own picker');

        click(button(root, '.panel-close-btn'));
        assert.equal(host.calls.closed, 1);
        assert.equal(root.parentNode, null, 'and takes itself off the page first');
        assert.equal(widget.rootEl, root);
    });

    it('refuses to wire up without a host, before it renders a single caption', () => {
        assert.throws(
            () => TradeFeedWidget.create(asDom(el('div')), {}, { host: undefined } as never),
            /TradeFeedWidget: host is required/);
        assert.throws(
            () => TradeFeedWidget.create(asDom(el('div')), {}, { host: { isPrimary: true } } as never),
            /TradeFeedWidget: host\.t is required/);
    });
});

describe('TradeFeedWidget: without its own-trades tab', () => {
    // A host that lists the account's own fills beside its orders and positions keeps them out of the feed.
    it('builds the tape alone: no tabs, no own-trades table', () => {
        const { root } = tradeFeedPanel({}, false);

        assert.equal(root.querySelector('.tf-tabs'), null);
        assert.equal(root.querySelector('.tf-my'), null);
    });

    it('still paints every print it is given', () => {
        const { widget, root } = tradeFeedPanel({}, false);

        widget.setTrades([...TAPE]);

        assert.equal(rows(root).length, TAPE.length);
    });
});

describe('TradeFeedWidget: the tape', () => {
    it('paints a print per row through the grid, coloured by the direction the HOST read', () => {
        const { widget, root } = tradeFeedPanel();
        widget.setTrades(TAPE);

        assert.equal(rows(root).length, 3);
        // No second instrument pinned, so the symbol column is hidden.
        assert.deepStrictEqual(cells(rows(root)[0]!), ['time', 'price', 'quantity', 'side']);
        assert.deepStrictEqual(rows(root).map(r => r.className.split(' ')[0]), ['side-buy', 'side-sell', 'side-buy']);
        // The numeric 0 on the last row is the same buy as the string on the
        // first: normalising the wire's spellings is the host's job, and the
        // control never inspects the value it passes through.
        assert.equal(cell(rows(root)[2]!, 'side').textContent, 'Buy');
        assert.equal(cell(rows(root)[0]!, 'price').textContent, formatPrice(68420.5));
        assert.equal(cell(rows(root)[0]!, 'quantity').textContent, '0.25');
    });

    it('flashes exactly the print that just landed — the grid marks it, nobody hand-patches', () => {
        const { widget, root } = tradeFeedPanel();
        widget.setActiveSymbol('BTC/USDT@SS');
        widget.setTrades(TAPE);

        widget.addTrade({ symbol: 'BTC/USDT@SS', side: 'Buy', price: 68500, quantity: 2, time: '2026-04-30T12:00:04Z' });

        assert.equal(rows(root).length, 4);
        assert.deepStrictEqual(rows(root).map(r => r.classList.contains('flash-new')), [true, false, false, false]);
    });

    it('replaces the tape without flashing — a new instrument is history, not news', () => {
        const { widget, root } = tradeFeedPanel();
        widget.setActiveSymbol('BTC/USDT@SS');
        widget.setTrades(TAPE);

        widget.setTrades([
            { symbol: 'ETH/USDT@SS', side: 'Buy', price: 3500, quantity: 1, time: '2026-04-30T12:01:00Z' },
            { symbol: 'ETH/USDT@SS', side: 'Sell', price: 3499, quantity: 2, time: '2026-04-30T12:01:01Z' },
        ]);

        assert.equal(rows(root).length, 2);
        assert.deepStrictEqual(rows(root).map(r => r.classList.contains('flash-new')), [false, false]);
    });

    it('marks a print well above the recent average', () => {
        const { widget, root } = tradeFeedPanel();
        widget.setActiveSymbol('BTC/USDT@SS');
        widget.setTrades([{ symbol: 'BTC/USDT@SS', side: 'Buy', price: 100, quantity: 1, time: '2026-04-30T12:00:01Z' }]);
        widget.addTrade({ symbol: 'BTC/USDT@SS', side: 'Buy', price: 100, quantity: 50, time: '2026-04-30T12:00:02Z' });
        assert.equal(rows(root)[0]!.classList.contains('large-trade'), true);
        assert.equal(rows(root)[1]!.classList.contains('large-trade'), false);
    });

    it('ignores a print for a symbol it does not watch, and keeps the list capped', () => {
        const { widget, root } = tradeFeedPanel();
        widget.setActiveSymbol('BTC/USDT@SS');
        widget.addTrade({ symbol: 'ETH/USDT@SS', side: 'Buy', price: 3500, quantity: 1, time: '2026-04-30T12:00:01Z' });
        assert.equal(rows(root).length, 0, 'a host fans every tick to every feed; each one decides');

        for (let i = 0; i < TradeFeedWidget.MAX_ROWS + 10; i++)
            widget.addTrade({ symbol: 'BTC/USDT@SS', side: 'Buy', price: 100 + i, quantity: 1, time: '2026-04-30T12:00:01Z' });
        assert.equal(rows(root).length, TradeFeedWidget.MAX_ROWS);
        assert.equal(widget.trades.length, TradeFeedWidget.MAX_ROWS);
    });
});

describe('TradeFeedWidget: pinned extras', () => {
    it('subscribes a pinned instrument to the tape and nothing heavier', async () => {
        const { widget, root, subscriptions, host } = tradeFeedPanel();
        widget.setActiveSymbol('BTC/USDT@SS');
        await widget.addExtraSymbol('eth/usdt@ss');

        assert.deepStrictEqual(subscriptions, [{ op: 'add', symbol: 'ETH/USDT@SS', level: 'tape' }]);
        assert.deepStrictEqual(widget.getExtraSymbols(), ['ETH/USDT@SS']);
        assert.equal(root.querySelector('.tf-extras')!.getAttribute('hidden'), null);
        assert.deepStrictEqual(
            root.querySelectorAll('.tf-extra-sym').map(s => s.textContent), ['ETH/USDT@SS']);
        // Pinning is worth remembering, and worth writing out now.
        assert.deepStrictEqual(host.calls.persisted, [{ extras: ['ETH/USDT@SS'] }]);
        assert.equal(host.calls.saved, 1);
    });

    it('shows a symbol column once a second instrument is in the feed', async () => {
        const { widget, root } = tradeFeedPanel();
        widget.setActiveSymbol('BTC/USDT@SS');
        await widget.addExtraSymbol('ETH/USDT@SS');
        widget.setTrades(TAPE);

        assert.deepStrictEqual(cells(rows(root)[0]!), ['time', 'symbol', 'price', 'quantity', 'side']);
        assert.equal(cell(rows(root)[0]!, 'symbol').textContent, 'BTC/USDT@SS');
    });

    it('unpins from the chip, dropping the subscription and the prints with it', async () => {
        const { widget, root, subscriptions } = tradeFeedPanel();
        widget.setActiveSymbol('BTC/USDT@SS');
        await widget.addExtraSymbol('ETH/USDT@SS');
        widget.setTrades([...TAPE, { symbol: 'ETH/USDT@SS', side: 'Buy', price: 3500, quantity: 1, time: '2026-04-30T12:00:00Z' }]);
        subscriptions.length = 0;

        click(button(root, '.tf-extra-rm'));
        await Promise.resolve();

        assert.deepStrictEqual(subscriptions, [{ op: 'remove', symbol: 'ETH/USDT@SS', level: 'tape' }]);
        assert.deepStrictEqual(widget.getExtraSymbols(), []);
        assert.equal(root.querySelector('.tf-extras')!.getAttribute('hidden'), '');
        assert.equal(widget.trades.some(t => t.symbol === 'ETH/USDT@SS'), false);
    });

    it('resubscribes what it was persisted with, so a reload streams what it shows', () => {
        const { widget, subscriptions } = tradeFeedPanel({ extras: ['ETH/USDT@SS', 'SOL/USDT@SS'] });
        assert.deepStrictEqual(subscriptions, [
            { op: 'add', symbol: 'ETH/USDT@SS', level: 'tape' },
            { op: 'add', symbol: 'SOL/USDT@SS', level: 'tape' },
        ]);
        assert.deepStrictEqual(widget.getExtraSymbols(), ['ETH/USDT@SS', 'SOL/USDT@SS']);
    });

    it('releases every subscription when it goes away', () => {
        const { widget, subscriptions } = tradeFeedPanel({ extras: ['ETH/USDT@SS'] });
        subscriptions.length = 0;
        widget.dispose();
        assert.deepStrictEqual(subscriptions, [{ op: 'remove', symbol: 'ETH/USDT@SS', level: 'tape' }]);
        assert.equal(resizeObservers.at(-1)!.disconnected, true);
    });
});

describe('TradeFeedWidget: the two tabs', () => {
    it('moves the tab state onto the root, where the stylesheet reads it', () => {
        const { root } = tradeFeedPanel();
        const tabs = root.querySelectorAll('.tf-tab');

        click(tabs[1]!);
        assert.equal(root.classList.contains('tf-tab-my'), true);
        assert.equal(root.classList.contains('tf-tab-market'), false);
        assert.deepStrictEqual(tabs.map(t => t.getAttribute('aria-selected')), ['false', 'true']);
        assert.deepStrictEqual(tabs.map(t => t.classList.contains('active')), [false, true]);

        click(tabs[0]!);
        assert.equal(root.classList.contains('tf-tab-market'), true);
    });

    it('pulls the account\'s own fills through the port, per portfolio and symbol', async () => {
        const { widget, root, host } = tradeFeedPanel();
        const asked: unknown[][] = [];
        host.trading.portfolioId = () => 7;
        host.trading.api.getExecutions = (portfolioId, symbol, limit) => {
            asked.push([portfolioId, symbol, limit]);
            return Promise.resolve([{ symbol: 'BTC/USDT@SS', side: 'Sell', price: 68000, quantity: 0.5, executedAt: '2026-04-30T11:00:00Z' }]);
        };
        widget.setActiveSymbol('BTC/USDT@SS');

        await widget.loadMyTrades(7, 'BTC/USDT@SS');

        assert.deepStrictEqual(asked, [[7, 'BTC/USDT@SS', TradeFeedWidget.MAX_ROWS]]);
        const myRows = root.querySelector('.tf-my tbody')!.childNodes as FakeElement[];
        assert.equal(myRows.length, 1);
        assert.equal(myRows[0]!.classList.contains('side-sell'), true);
    });

    it('says so when the account has no fills, and reports a failed load to the host', async () => {
        const { widget, root, host } = tradeFeedPanel();
        await widget.loadMyTrades(null, null);
        assert.equal(root.querySelector('.tf-my .grid-empty')!.textContent, 'No trades yet');

        host.trading.api.getExecutions = () => Promise.reject(new Error('history is down'));
        await widget.loadMyTrades(7, 'BTC/USDT@SS');
        assert.match(host.calls.logged[0]!, /TradeFeedWidget: failed to load own trades: .*history is down/);
        assert.equal(root.querySelector('.tf-my .grid-empty')!.textContent, 'No trades yet');
    });
});

describe('TradeFeedWidget: the bubble chart', () => {
    it('keeps which rendering is showing on the root, and remembers it for the page', () => {
        const { widget, root, host } = tradeFeedPanel();
        assert.equal(widget.view, 'list');

        showBubbles(root);

        assert.equal(widget.view, 'bubbles');
        assert.equal(root.classList.contains('tf-view-bubbles'), true);
        assert.equal(root.classList.contains('tf-view-list'), false);
        assert.equal(host.preferences.get(TradeFeedWidget.VIEW_KEY, null), 'bubbles');
        assert.deepStrictEqual(
            root.querySelectorAll('.tf-view-btn').map(b => b.getAttribute('aria-pressed')), ['false', 'true']);
    });

    it('opens in the rendering the store already held', () => {
        const first = tradeFeedPanel();
        showBubbles(first.root);
        // A second feed on the same page reads the same preference store.
        const second = TradeFeedWidget.create(asDom(el('div')), {}, { host: first.host, ownTradesTab: true });
        assert.equal(second.view, 'bubbles');
    });

    it('sizes its backing store to the display before it paints', () => {
        const { widget, root } = tradeFeedPanel();
        showBubbles(root);
        const canvas = asFake(widget.bubbleCanvas);
        assert.equal(canvas.width, 400, 'a canvas left at its default size draws nothing at the right scale');
        assert.equal(canvas.height, 200);
        assert.deepStrictEqual(context(widget).opsOf('setTransform')[0]!.args, [1, 0, 0, 1, 0, 0]);
    });

    it('paints every print in the palette the HOST answered with', () => {
        const { widget, root } = tradeFeedPanel();
        widget.setActiveSymbol('BTC/USDT@SS');
        widget.setTrades(TAPE);
        showBubbles(root);

        const ctx = context(widget);
        const circles = ctx.opsOf('arc');
        assert.equal(circles.length, 3, 'one bubble per print while the lane has room');
        // `test-up` / `test-down` are the fake host's answer, not colours this
        // package could have written: a literal here would fail on sight.
        assert.deepStrictEqual([...new Set(circles.map(c => c.fillStyle))].sort(), ['test-down', 'test-up']);
        assert.equal(ctx.opsOf('fillText').every(c => c.fillStyle === 'test-grid'), true);
        assert.equal(ctx.font, 'test-font');
        // Opacity is the chart's own business; the hue is never the package's.
        assert.equal(circles.every(c => c.globalAlpha < 1), true);
    });

    it('labels a lane per pinned symbol and draws none when the feed follows one', async () => {
        const { widget, root } = tradeFeedPanel();
        widget.setActiveSymbol('BTC/USDT@SS');
        widget.setTrades(TAPE);
        showBubbles(root);
        const single = context(widget).opsOf('fillText').map(c => c.text);
        assert.equal(single.includes('BTC/USDT@SS'), false, 'naming the only lane says nothing');

        await widget.addExtraSymbol('ETH/USDT@SS');
        widget.addTrade({ symbol: 'ETH/USDT@SS', side: 'Buy', price: 3500, quantity: 1, time: '2026-04-30T12:00:05Z' });
        const split = context(widget).opsOf('fillText').map(c => c.text);
        assert.equal(split.includes('BTC/USDT@SS'), true);
        assert.equal(split.includes('ETH/USDT@SS'), true);
    });

    it('repaints when its box changes, without being told a window exists', () => {
        const { widget, root } = tradeFeedPanel();
        widget.setActiveSymbol('BTC/USDT@SS');
        widget.setTrades(TAPE);
        showBubbles(root);
        const ctx = context(widget);
        const painted = ctx.opsOf('arc').length;

        asFake(widget.bubbleCanvas).setRect({ left: 0, top: 0, width: 800, height: 400 });
        resizeObservers.at(-1)!.callback();

        assert.equal(asFake(widget.bubbleCanvas).width, 800);
        assert.equal(ctx.opsOf('arc').length > painted, true);
    });

    it('shows the print under the cursor, and hides again when there is none', () => {
        const { widget, root } = tradeFeedPanel();
        widget.setActiveSymbol('BTC/USDT@SS');
        widget.setTrades(TAPE);
        showBubbles(root);

        const target = widget._bubbleHits[0]!;
        const canvas = asFake(widget.bubbleCanvas);
        canvas.dispatchEvent({ type: 'mousemove', clientX: target.x, clientY: target.y });

        const tooltip = root.querySelector('.tf-bubble-tooltip')!;
        assert.equal(tooltip.getAttribute('hidden'), null);
        assert.deepStrictEqual(
            tooltip.querySelectorAll('.tf-bbtt-label').map(l => l.textContent), ['Time', 'Price', 'Qty', 'Side']);
        // One print, so its own price — a bucket of several reads VWAP instead.
        assert.equal(tooltip.querySelectorAll('.tf-bbtt-value')[1]!.textContent, formatPrice(target.bubble.price));
        // The direction is worded and coloured by the host, here as everywhere.
        assert.equal(tooltip.querySelectorAll('.tf-bbtt-value')[3]!.className, 'tf-bbtt-value side-buy');

        canvas.dispatchEvent({ type: 'mousemove', clientX: 5, clientY: 5 });
        assert.equal(tooltip.getAttribute('hidden'), '');
    });

    it('reads a bucket of prints as a volume-weighted one', () => {
        const { widget, root } = tradeFeedPanel();
        widget.setActiveSymbol('BTC/USDT@SS');
        // Well past the per-side bucket budget, so the lane compacts.
        widget.setTrades(Array.from({ length: 200 }, (_, i) => ({
            symbol: 'BTC/USDT@SS', side: 'Buy', price: 100 + i, quantity: 1, time: '2026-04-30T12:00:00Z',
        })));
        showBubbles(root);

        const bucket = widget._bubbleHits.find(hit => hit.bubble.count > 1)!;
        assert.notEqual(bucket, undefined, 'a busy lane has to compact, or it draws a wall');
        const canvas = asFake(widget.bubbleCanvas);
        canvas.dispatchEvent({ type: 'mousemove', clientX: bucket.x, clientY: bucket.y });

        const tooltip = root.querySelector('.tf-bubble-tooltip')!;
        assert.deepStrictEqual(
            tooltip.querySelectorAll('.tf-bbtt-label').map(l => l.textContent),
            ['Time', 'VWAP', 'Total qty', 'Side', 'Trades']);
    });
});

describe('TradeFeedWidget', () => {
    it('registers itself, or a host would fan every tick to nobody', () => {
        const panel = tradeFeedPanel();
        assert.deepStrictEqual(panel.host.calls.registered, [panel.widget]);
        panel.widget.dispose();
        // A second dispose is a no-op, which is what lets a host dispose
        // unconditionally after the control already did.
        panel.widget.dispose();
    });
});

describe('TradeFeedWidget prices', () => {
    it('writes each print to its instrument\'s step', () => {
        const { widget, root, host } = tradeFeedPanel();
        host.trading.priceStep = symbol => (symbol === 'BTC/USDT@SS' ? 0.01 : null);
        widget.setActiveSymbol('BTC/USDT@SS');

        widget.addTrade({ symbol: 'BTC/USDT@SS', side: 'Buy', price: 82146.12, quantity: 1, time: '2026-04-30T12:00:04Z' });

        assert.equal(cell(rows(root)[0]!, 'price').textContent, '82146.12');
    });
});

describe('TradeFeedWidget subscriptions on close', () => {
    it('gives back each pinned instrument once when closed from its own button, as a host that disposes on close does', async () => {
        const { widget, root, host, subscriptions } = tradeFeedPanel();
        host.close = () => widget.dispose();
        await widget.addExtraSymbol('ETH/USDT@SS');

        click(button(root, '.panel-close-btn'));

        assert.deepStrictEqual(subscriptions.filter(s => s.op === 'remove').map(s => s.symbol), ['ETH/USDT@SS'],
            'a second release took the reference another panel holds');
    });
});
