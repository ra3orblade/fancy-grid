import { lazy } from 'react';

/** The graph pulls in d3's zoom and drag and starts a pixi worker: loaded only when a graph view opens. */
export const GraphView = lazy(() => import('./graph-view').then((m) => ({ default: m.GraphView })));
