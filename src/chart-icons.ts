import { makeElement } from './dom.js';

// Paths share a 20-unit view box so a chart needs no icon font from the page.
const paths = {
    check: 'M3 10L8 15L17 5',
    candle: 'M4 4V8M4 14V17M2 8H6V14H2ZM10 1.5V4M10 11V15M8 4H12V11H8ZM16 6V10M16 15V18M14 10H18V15H14Z',
    bar: 'M4 4V17M2 12H4M4 7H6M10 2V14M8 9H10M10 5H12M16 6V18M14 11H16M16 14H18',
    line: 'M2 15L7 9L11 12L17 4',
    area: 'M2 12L7 6L11 10L18 3V17H2ZM6 16V12M10 16V13M14 16V11',
    heikin: 'M2 17V11H6V17ZM4 8V11M8 13V7H12V13ZM10 4V7M14 9V3H18V9ZM16 9V12',
    renko: 'M2 13H7V18H2ZM7 8H12V13H7ZM12 3H17V8H12Z',
    pf: 'M2 11L7 16M2 16L7 11M2 3L7 8M2 8L7 3M17 7a3 3 0 1 1-6 0 3 3 0 1 1 6 0M17 15a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
    indicators: 'M3 9H10M2 17C8 19 5 1 12 3M11 10L17 16M11 16L17 10',
    pane: 'M2 3H18V9H2ZM2 12H8V17H2ZM14 12V18M11 15H17',
    volume: 'M3 16V11H5V16ZM9 16V4H11V16ZM15 16V8H17V16Z',
    freehand: 'M3 17l1-4L14 3l3 3L7 16zM12 5l3 3',
    highlighter: 'M5 11l9-9 4 4-9 9zM6 12l-3 3h4l1-1M2 18h15',
    'trend-line': 'M5 14L15 6M2 13h3v3H2zM15 4h3v3h-3z',
    'horizontal-line': 'M2 10H8M12 10H18M8 8H12V12H8Z',
    'vertical-line': 'M10 2V8M10 12V18M8 8H12V12H8Z',
    ray: 'M5 14L18 4M2 13h3v3H2zM13 4h5v5',
    polyline: 'M2 16L7 6L12 12L18 3M5.5 4.5h3v3h-3zM10.5 10.5h3v3h-3z',
    'extended-line': 'M2 17L18 3M2 12V17H7M13 3H18V8',
    'cross-line': 'M10 2V18M2 10H18M13 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
    'angle-line': 'M17 3L2 16H18M8.8 10.1A9 9 0 0 1 11 16',
    'elliott-impulse': 'M1.5 17L5 10L8 13L12 5L15 8L18.5 2',
    'elliott-correction': 'M2 4L7 13L12 7L18 17M15 17H18V14',
    'elliott-triangle': 'M2 3L18 10L2 17M2 17L6 5L10 13.5L13 8L15 11',
    'elliott-double-combo': 'M2 5L6 15L10 7L14 15L18 5M8.5 5.5h3v3h-3z',
    'elliott-triple-combo': 'M1.5 6L4.5 15L7.5 6L10 14L13 5L16 13L18.5 4',
    'harmonic-xabcd': 'M2 16L6 3L10 12L14 6L18 16L10 12ZM6 3L14 6',
    'harmonic-abcd': 'M2 3L7 13L13 7L18 17M2 3L13 7M7 13L18 17',
    'parallel-channel': 'M2 11L17 3M3 17L18 9M3 14L5 13M9 11L11 10M15 8L17 7',
    'flat-channel': 'M2 5H18M2 17L18 9M2 11H4M7 11H9',
    'disjoint-channel': 'M2 12L13 3M7 17L18 8M2 9V12H5M15 8H18V11',
    'andrews-pitchfork': 'M2 18L15 5M4 5L15 16M4 5L7 2M15 16L18 13',
    'schiff-pitchfork': 'M2 16V10L15 4M4 5L10 17M4 5L10 2M10 17L18 13',
    'modified-schiff-pitchfork': 'M2 17L6 12L16 5M3 6L12 17M3 6L9 2M12 17L18 13M6 12H2',
    'inside-pitchfork': 'M2 18L17 3M6 7L13 14M6 7L11 2M13 14L18 9M2 18V11',
    pitchfan: 'M3 17L5 2M3 17L11 2M3 17L17 3M3 17L18 9M3 17L18 15',
    'fibonacci-retracement': 'M3 3H17M3 8H17M3 11H17M3 16H17M3 16L17 3',
    'fibonacci-skewed-retracement': 'M2 7L17 2M2 11L17 6M2 14L17 9M2 18L17 13',
    'fibonacci-extension': 'M2 17L7 8L11 13L17 3M9 3H18M10 7H18M12 10H18',
    'fibonacci-time-zone': 'M2 3V17M5 3V17M10 3V17M18 3V17M2 15H18',
    'fibonacci-arcs': 'M2 16A8 8 0 0 1 18 16M5 16A5 5 0 0 1 15 16M10 16L17 3',
    'fibonacci-circles': 'M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0M14 10a4 4 0 1 1-8 0 4 4 0 1 1 8 0M10 10L16 4',
    'fibonacci-wedge': 'M6 2L2 18L18 14M5.5 4A14 14 0 0 1 16 14.5M4 10A8 8 0 0 1 10 16',
    arc: 'M2 15Q10 -6 18 15M2 13V16M18 13V16M8.5 3h3v3h-3z',
    sector: 'M3 17V3A14 14 0 0 1 17 17ZM3 17L13 7',
    'cyclic-line': 'M3 4V16M10 4V16M17 4V16M2 10H18',
    'cyclic-arc': 'M2 15Q6 -4 10 15Q14 -4 18 15',
    measure: 'M2 13L13 2L18 7L7 18ZM5 10L7 12M8 7L11 10M11 4L13 6',
    'long-position': 'M3 3H17V17H3ZM3 12H17M10 15V6M7.5 8.5L10 6L12.5 8.5',
    'short-position': 'M3 3H17V17H3ZM3 8H17M10 5V14M7.5 11.5L10 14L12.5 11.5',
    rectangle: 'M2 4H18V16H2ZM2 7H5V4M15 16V13H18',
    text: 'M3 6V3H17V6M10 3V17M6 17H14',
    note: 'M3 3H17V13H10L5 17V13H3ZM6 7H14M6 10H11',
    tools: 'M2 2H8V8H2ZM17.5 5a3 3 0 1 1-6 0 3 3 0 1 1 6 0M5 11L8.5 17H1.5ZM11 14H18M14.5 10.5V17.5',
    undo: 'M7 3L2 8L7 13M3 8H11Q17 8 17 15V16',
    redo: 'M13 3L18 8L13 13M17 8H9Q3 8 3 15V16',
    eraser: 'M3 13L12 3L18 9L10 17H7ZM7 9L13 15M9 17H18',
    objects: 'M10 2L18 6L10 10L2 6ZM2 10L10 14L18 10M2 14L10 18L18 14',
    clear: 'M3 5H17M7 5V2H13V5M5 5L6 17H14L15 5M8.5 8V14M11.5 8V14',
    fit: 'M2 4V16M18 4V16M5 10H15M8 7L5 10L8 13M12 7L15 10L12 13',
    fullscreen: 'M3 8V3H8M12 3H17V8M17 12V17H12M8 17H3V12',
    restore: 'M3 8H8V3M12 3V8H17M17 12H12V17M8 17V12H3',
    close: 'M5 5L15 15M5 15L15 5',
};

export function chartIcon(name: keyof typeof paths): SVGSVGElement {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 20 20');
    svg.setAttribute('aria-hidden', 'true');
    const line = document.createElementNS(ns, 'path');
    line.setAttribute('d', paths[name]);
    svg.appendChild(line);
    return svg;
}

// The drawing registry is extensible. Unknown host tools keep their own label.
export function drawingIcon(type: string): SVGSVGElement {
    return chartIcon(Object.prototype.hasOwnProperty.call(paths, type) ? type as keyof typeof paths : 'tools');
}

export function chartButton(action: keyof typeof paths, title: string): HTMLButtonElement {
    return makeElement('button', 'chart-widget-button', {
        type: 'button', 'data-chart-action': action, 'aria-label': title, title,
    }, [chartIcon(action)]) as HTMLButtonElement;
}
