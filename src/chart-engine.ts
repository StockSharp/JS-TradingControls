// The chart engine, in one place.
//
// The equity and smile panels render through @stocksharp/chart. The drawing toolbar
// uses the same engine's registry and controller on an existing chart.
//
// Every import of it goes through this module, for one reason: the IIFE bundle must NOT inline
// the engine. A page that loads `sschart.js` and `sstradingcontrols.js` would otherwise hold two
// copies of it - a megabyte twice over, and two registries of series definitions that do not
// recognise each other's. `build.mjs` points this specifier at `chart-engine.global.ts` for that
// build, which reads the engine off the global the chart's own bundle publishes.
import {
    CandlestickSeries, CommandStack, DrawingController, HistogramSeries, InteractiveDrawingPrimitive,
    getDrawingDefinition, getDrawingTypes,
} from '@stocksharp/chart';
import {
    ChartTypeSwitcher, allChartTypes, createChartUi, defaultChartFormatters, defaultChartTypePalette,
    isDerivedChartType, parseChartType,
} from '@stocksharp/chart/ui';

export function priceSeries() {
    return { CandlestickSeries, HistogramSeries };
}

export function chartUiEngine() {
    return {
        ChartTypeSwitcher, allChartTypes, createChartUi, defaultChartFormatters, defaultChartTypePalette,
        isDerivedChartType, parseChartType,
    };
}

export type {
    ChartTypePalette, ChartTypeSwitcher, ChartTypeSwitcherCandle, ChartTypeValue, ChartUi, ChartUiHost,
} from '@stocksharp/chart/ui';

export function drawingEngine() {
    return { CommandStack, DrawingController, InteractiveDrawingPrimitive, getDrawingDefinition, getDrawingTypes };
}

export {
    AreaSeries,
    CrosshairMode,
    LineSeries,
    createChart,
} from '@stocksharp/chart';

export type {
    AreaData,
    ChartClick,
    ChartOptions,
    CrosshairEvent,
    DrawingController,
    DrawingInstance,
    DrawingOptions,
    DrawingPoint,
    HistogramData,
    ICommandStack,
    IChartApi,
    ISeriesApi,
    LineData,
    SeriesOptions,
    Time,
} from '@stocksharp/chart';
