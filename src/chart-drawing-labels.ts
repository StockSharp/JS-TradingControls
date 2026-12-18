import { drawingEngine } from './chart-engine.js';
import type { DrawingToolLabel } from './drawing-toolbar-widget.js';
import type { TradingHost } from './trading-host.js';

// The engine owns registration and geometry. A chart supplies a localized
// picker for the standard tools and keeps extensions under their own names.
export function chartDrawingLabels(host: TradingHost): (type: string, name: string) => DrawingToolLabel {
    const tools = new Map<string, { group: string; name: string; hint?: string }>();
    const group = (title: string, entries: [string, string, string?][]) => {
        for (const [type, name, hint] of entries) tools.set(type, { group: title, name, hint });
    };
    group(host.t('Freehand'), [
        ['freehand', host.t('Freehand pen')],
        ['highlighter', host.t('Highlighter')],
    ]);
    group(host.t('Elliott waves'), [
        ['elliott-impulse', host.t('Elliott impulse (12345)')],
        ['elliott-correction', host.t('Elliott correction (ABC)')],
        ['elliott-triangle', host.t('Elliott triangle (ABCDE)')],
        ['elliott-double-combo', host.t('Elliott double combo (WXY)')],
        ['elliott-triple-combo', host.t('Elliott triple combo (WXYXZ)')],
    ]);
    group(host.t('Harmonic patterns'), [
        ['harmonic-xabcd', host.t('Harmonic XABCD'), host.t('Place X, A, B, C and D at price swings.')],
        ['harmonic-abcd', host.t('Harmonic ABCD'), host.t('Place A, B, C and D at price swings.')],
    ]);
    group(host.t('Channels'), [
        ['parallel-channel', host.t('Parallel channel'), host.t('Set the trend, then the opposite edge.')],
        ['flat-channel', host.t('Flat top / bottom channel'), host.t('Set the trend, then the horizontal edge.')],
        ['disjoint-channel', host.t('Disjoint channel'), host.t('Set the trend, then start the parallel line.')],
    ]);
    group(host.t('Pitchforks'), [
        ['andrews-pitchfork', host.t('Andrews pitchfork'), host.t('Set the pivot, then two opposing swings.')],
        ['schiff-pitchfork', host.t('Schiff pitchfork')],
        ['modified-schiff-pitchfork', host.t('Modified Schiff pitchfork')],
        ['inside-pitchfork', host.t('Inside pitchfork')],
        ['pitchfan', host.t('Pitchfan')],
    ]);
    group(host.t('Fibonacci'), [
        ['fibonacci-retracement', host.t('Fibonacci Retracement')],
        ['fibonacci-skewed-retracement', host.t('Sloped Fibonacci retracement'), host.t('Draw the baseline, then place the parallel at 100%.')],
        ['fibonacci-extension', host.t('Fibonacci extension'), host.t('Set the move, then the projection origin.')],
        ['fibonacci-time-zone', host.t('Fibonacci time zones')],
        ['fibonacci-arcs', host.t('Fibonacci arcs')],
        ['fibonacci-circles', host.t('Fibonacci circles')],
        ['fibonacci-wedge', host.t('Fibonacci wedge')],
    ]);
    group(host.t('Curves and cycles'), [
        ['arc', host.t('Three-point arc'), host.t('Set both ends, then a point on the curve.')],
        ['sector', host.t('Sector')],
        ['cyclic-line', host.t('Cyclic lines')],
        ['cyclic-arc', host.t('Cyclic arcs')],
    ]);
    group(host.t('Measure and risk'), [
        ['measure', host.t('Measure')],
        ['long-position', host.t('Long Position')],
        ['short-position', host.t('Short Position')],
    ]);
    group(host.t('Lines'), [
        ['horizontal-line', host.t('Horizontal Line')],
        ['vertical-line', host.t('Vertical Line')],
        ['trend-line', host.t('Trend Line')],
        ['ray', host.t('Ray')],
        ['polyline', host.t('Polyline'), host.t('Click each vertex. Press Enter to finish.')],
        ['extended-line', host.t('Extended line')],
        ['cross-line', host.t('Cross line')],
        ['angle-line', host.t('Trend angle')],
    ]);
    group(host.t('Shapes and text'), [
        ['rectangle', host.t('Rectangle')],
        ['text', host.t('Text')],
        ['note', host.t('Note')],
    ]);
    return (type, name) => {
        const tool = tools.get(type);
        const points = drawingEngine().getDrawingDefinition(type)?.points;
        const fixed = points && points.min === points.max;
        return {
            group: tool?.group ?? host.t('Drawing tools'),
            name: tool?.name ?? host.t('{0}', name),
            hint: tool?.hint ?? (fixed ? host.t('Place {0} points in one pane.', points.min) : ''),
        };
    };
}
