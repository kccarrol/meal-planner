// Web Worker: runs the planner off the main thread so the screen stays responsive during the search.
import { plan, type PlannerInput } from './engine';

self.onmessage = (ev: MessageEvent<PlannerInput>) => {
  try {
    const result = plan(ev.data);
    self.postMessage({ ok: true, result });
  } catch (err) {
    self.postMessage({ ok: false, error: err instanceof Error ? err.message : String(err) });
  }
};
