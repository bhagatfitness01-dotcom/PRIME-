import {
  runWinGoPredictionEngine,
  runWinGoPredictionFromCompact,
  type CompactSeriesPayload,
  type WinGoDraw,
  type WinGoInterval,
  type WinGoPredictionResult,
} from '../utils/wingoEngine';

export interface WinGoWorkerRequest {
  requestId: number;
  compact?: CompactSeriesPayload;
  draws?: WinGoDraw[];
  interval: WinGoInterval;
  nextIssue: string;
}

export interface WinGoWorkerResponse {
  requestId: number;
  result?: WinGoPredictionResult;
  error?: string;
}

self.onmessage = (event: MessageEvent<WinGoWorkerRequest>) => {
  const { requestId, compact, draws, interval, nextIssue } = event.data;
  try {
    const result = compact
      ? runWinGoPredictionFromCompact(compact, interval, nextIssue)
      : runWinGoPredictionEngine(draws || [], interval, nextIssue);
    const payload: WinGoWorkerResponse = { requestId, result };
    self.postMessage(payload);
  } catch (err) {
    const payload: WinGoWorkerResponse = {
      requestId,
      error: err instanceof Error ? err.message : 'Worker prediction calculation failed',
    };
    self.postMessage(payload);
  }
};
