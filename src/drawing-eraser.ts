import type { ChartClick, CrosshairEvent, DrawingController, DrawingInstance, IChartApi, ICommandStack } from './chart-engine.js';

type Point = { x: number; y: number };

/// A fast swipe can cross an entire pen stroke between two pointer samples.
/// Test the two segments, not the bounding rectangle of the entire drawing.
function crosses(a: Point, b: Point, c: Point, d: Point): boolean {
    const dx = b.x - a.x, dy = b.y - a.y;
    const sx = d.x - c.x, sy = d.y - c.y;
    const det = dx * sy - dy * sx;
    if (det === 0) return false;
    const t = ((c.x - a.x) * sy - (c.y - a.y) * sx) / det;
    const u = ((c.x - a.x) * dy - (c.y - a.y) * dx) / det;
    return t >= 0 && t <= 1 && u >= 0 && u <= 1;
}

export class DrawingEraser {
    private _pointer: number | null = null;
    private _last: Point | null = null;
    private _transaction = false;
    private _dragged = false;

    constructor(
        private readonly _container: HTMLElement,
        private readonly _chart: IChartApi,
        private readonly _tools: DrawingController,
        private readonly _commands: ICommandStack,
        private readonly _label: string,
        private readonly _resolve: (primitive: unknown) => DrawingInstance | undefined,
    ) {
        _chart.beginDrawing();
        _chart.subscribeClick(this._click);
        _chart.subscribeCrosshairMove(this._move);
        _container.addEventListener('pointerdown', this._start);
        _container.addEventListener('pointerup', this._end);
        _container.addEventListener('pointercancel', this._end);
        _container.addEventListener('lostpointercapture', this._end);
    }

    private readonly _click = (event: ChartClick): void => {
        // The chart can still emit a click if the pointer returns to its origin.
        const hit = event.hoveredObject;
        if (this._dragged || event.button !== 0 || hit?.type !== 'primitive') return;
        const drawing = this._resolve(hit.primitive);
        if (drawing?.visible && !drawing.locked) this._erase(drawing.id);
    };

    private readonly _start = (event: PointerEvent): void => {
        if (event.button !== 0 || !event.isPrimary || (event.target as HTMLElement).tagName !== 'CANVAS') return;
        this._finish(false);
        this._pointer = event.pointerId;
        this._last = { x: event.offsetX, y: event.offsetY };
        this._dragged = false;
    };

    private readonly _move = (event: CrosshairEvent): void => {
        const input = event.sourceEvent;
        const from = this._last, to = event.point;
        if (this._pointer === null || !input || !('pointerId' in input) || input.pointerId !== this._pointer
            || input.type !== 'pointermove' || !(input.buttons & 1) || !from || !to || !event.paneId) return;

        // Leave small press/release jitter to the engine's normal click hit test.
        const distance = Math.hypot(to.x - from.x, to.y - from.y);
        if (!this._dragged && distance <= 4) return;
        this._dragged = true;
        this._last = to;
        const hit = event.hoveredObject;
        const direct = hit?.type === 'primitive' ? this._resolve(hit.primitive) : undefined;
        if (direct?.visible && !direct.locked) this._erase(direct.id);
        if (distance <= 5) return;
        const pane = this._chart.panes().find(p => p.id() === event.paneId);
        const series = pane?.series().find(s => s.priceScaleId() === 'right');
        if (!pane || !series) return;
        const scale = pane.timeScale();
        for (const item of this._tools.drawings()) {
            if (item.paneId !== event.paneId || !item.visible || item.locked
                || (item.type !== 'freehand' && item.type !== 'highlighter')) continue;
            let prev: Point | null = null;
            for (const point of item.points) {
                const x = scale.timeToCoordinate(point.time);
                const y = series.priceToCoordinate(point.price);
                if (x === null || y === null) break;
                const current = { x, y };
                if (prev && crosses(from, to, prev, current)) {
                    this._erase(item.id);
                    break;
                }
                prev = current;
            }
        }
    };

    private _erase(id: string): void {
        if (this._dragged && !this._transaction) {
            this._commands.beginTransaction(this._label);
            this._transaction = true;
        }
        this._tools.remove(id);
    }

    private readonly _end = (event: PointerEvent): void => {
        if (event.pointerId === this._pointer) this._finish(event.type === 'pointerup');
    };

    private _finish(commit: boolean): void {
        this._pointer = null;
        this._last = null;
        if (!this._transaction) return;
        this._transaction = false;
        if (commit) this._commands.commitTransaction();
        else this._commands.rollbackTransaction();
    }

    dispose(): void {
        this._container.removeEventListener('pointerdown', this._start);
        this._container.removeEventListener('pointerup', this._end);
        this._container.removeEventListener('pointercancel', this._end);
        this._container.removeEventListener('lostpointercapture', this._end);
        this._chart.unsubscribeCrosshairMove(this._move);
        this._chart.unsubscribeClick(this._click);
        this._finish(false);
        this._chart.finishDrawing();
    }
}
