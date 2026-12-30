/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type DiagPhase = 'start' | 'end' | 'error' | 'info';

export interface DiagEvent {
  seq: number;
  ts: number;
  timeStr: string;
  kind: string;
  op: string;
  phase: DiagPhase;
  durationMs?: number;
  meta?: Record<string, any>;
}

export interface DiagStateSnapshot {
  lastSuccessOp: { op: string; ts: number; timeStr: string } | null;
  pendingOps: Array<{ id: string; op: string; startTs: number; meta?: Record<string, any> }>;
  renderCounts: Record<string, number>;
  memoMismatchCounts: {
    total: number;
    reasons: Record<string, number>;
  };
  events: DiagEvent[];
}

const STORAGE_KEY_LOG = 'science_diag_log_v1';
const STORAGE_KEY_ENABLED = 'science_diag_enabled';
const MAX_MEMORY_EVENTS = 200;
const MAX_STORAGE_BYTES = 200 * 1024; // ~200KB limit
const DEBOUNCE_SAVE_INTERVAL_MS = 500;

class DiagnosticsManager {
  private seq = 0;
  private events: DiagEvent[] = [];
  private pendingOps = new Map<string, { op: string; startTs: number; meta?: Record<string, any> }>();
  private lastSuccessOp: { op: string; ts: number; timeStr: string } | null = null;
  private renderCounts: Record<string, number> = {};
  private memoMismatchCounts: { total: number; reasons: Record<string, number> } = {
    total: 0,
    reasons: {},
  };
  private saveTimeout: ReturnType<typeof setTimeout> | null = null;
  private lastSaveTs = 0;
  private isEnabled = true;

  constructor() {
    this.init();
  }

  private init() {
    try {
      if (typeof window === 'undefined') return;

      // Read enabled flag (default: true)
      try {
        const flag = window.localStorage.getItem(STORAGE_KEY_ENABLED);
        this.isEnabled = flag !== 'false';
      } catch {
        this.isEnabled = true;
      }

      // Restore previous state if present
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY_LOG);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && Array.isArray(parsed.events)) {
            this.events = parsed.events.slice(-MAX_MEMORY_EVENTS);
            this.seq = this.events.length > 0 ? this.events[this.events.length - 1].seq : 0;
          }
          if (parsed && parsed.lastSuccessOp) {
            this.lastSuccessOp = parsed.lastSuccessOp;
          }
          if (parsed && Array.isArray(parsed.pendingOps)) {
            parsed.pendingOps.forEach((item: any) => {
              if (item && item.id) {
                this.pendingOps.set(item.id, item);
              }
            });
          }
          if (parsed && parsed.renderCounts && typeof parsed.renderCounts === 'object') {
            this.renderCounts = { ...parsed.renderCounts };
          }
          if (parsed && parsed.memoMismatchCounts && typeof parsed.memoMismatchCounts === 'object') {
            this.memoMismatchCounts = {
              total: typeof parsed.memoMismatchCounts.total === 'number' ? parsed.memoMismatchCounts.total : 0,
              reasons: parsed.memoMismatchCounts.reasons && typeof parsed.memoMismatchCounts.reasons === 'object'
                ? { ...parsed.memoMismatchCounts.reasons }
                : {},
            };
          }
        }
      } catch (e) {
        console.warn('[Diagnostics] Failed to parse existing log from localStorage:', e);
      }

      // Record app_start
      this.info('app_start');

      // Window error & unhandledrejection monitoring
      window.addEventListener('error', (event) => {
        try {
          const msg = (event.message || 'Script error').toString().substring(0, 200);
          const errorName = event.error?.name || 'Error';
          this.error('window_error', {
            name: String(errorName).substring(0, 50),
            message: msg,
          });
        } catch {
          // Keep safe
        }
      });

      window.addEventListener('unhandledrejection', (event) => {
        try {
          const reason = event.reason;
          const msg = (reason?.message || String(reason) || 'Unhandled rejection').substring(0, 200);
          const name = reason?.name || 'UnhandledRejection';
          this.error('unhandled_rejection', {
            name: String(name).substring(0, 50),
            message: msg,
          });
        } catch {
          // Keep safe
        }
      });
    } catch (err) {
      console.warn('[Diagnostics] init error:', err);
    }
  }

  public setEnabled(enabled: boolean) {
    try {
      this.isEnabled = enabled;
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(STORAGE_KEY_ENABLED, String(enabled));
      }
    } catch {
      // Keep safe
    }
  }

  public getIsEnabled(): boolean {
    return this.isEnabled;
  }

  public countRender(componentName: string): void {
    if (!this.isEnabled) return;
    try {
      this.renderCounts[componentName] = (this.renderCounts[componentName] || 0) + 1;
    } catch {
      // Keep safe
    }
  }

  public countMemoCheck(): void {
    if (!this.isEnabled) return;
    try {
      this.memoMismatchCounts.total = (this.memoMismatchCounts.total || 0) + 1;
    } catch {
      // Keep safe
    }
  }

  public countMemoMismatch(reason: string): void {
    if (!this.isEnabled) return;
    try {
      this.memoMismatchCounts.reasons[reason] = (this.memoMismatchCounts.reasons[reason] || 0) + 1;
    } catch {
      // Keep safe
    }
  }

  public start(op: string, meta?: Record<string, any>): string {
    const id = `${op}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    if (!this.isEnabled) return id;

    try {
      const now = Date.now();
      const safeMeta = this.sanitizeMeta(meta);
      this.pendingOps.set(id, { op, startTs: now, meta: safeMeta });

      this.recordEvent({
        seq: ++this.seq,
        ts: now,
        timeStr: new Date(now).toLocaleTimeString(),
        kind: 'operation',
        op,
        phase: 'start',
        meta: safeMeta,
      });
    } catch (err) {
      console.warn('[Diagnostics] start error:', err);
    }

    return id;
  }

  public end(id: string, meta?: Record<string, any>): void {
    if (!this.isEnabled) {
      this.pendingOps.delete(id);
      return;
    }

    try {
      const now = Date.now();
      const pending = this.pendingOps.get(id);
      this.pendingOps.delete(id);

      const op = pending ? pending.op : (meta?.op || 'unknown_op');
      const durationMs = pending ? now - pending.startTs : undefined;
      const combinedMeta = this.sanitizeMeta({
        ...(pending?.meta || {}),
        ...(meta || {}),
      });

      this.lastSuccessOp = {
        op,
        ts: now,
        timeStr: new Date(now).toLocaleTimeString(),
      };

      this.recordEvent({
        seq: ++this.seq,
        ts: now,
        timeStr: new Date(now).toLocaleTimeString(),
        kind: 'operation',
        op,
        phase: 'end',
        durationMs,
        meta: combinedMeta,
      });

      this.scheduleSave();
    } catch (err) {
      console.warn('[Diagnostics] end error:', err);
    }
  }

  public info(op: string, meta?: Record<string, any>): void {
    if (!this.isEnabled) return;
    try {
      const now = Date.now();
      this.recordEvent({
        seq: ++this.seq,
        ts: now,
        timeStr: new Date(now).toLocaleTimeString(),
        kind: 'info',
        op,
        phase: 'info',
        meta: this.sanitizeMeta(meta),
      });
    } catch (err) {
      console.warn('[Diagnostics] info error:', err);
    }
  }

  public error(op: string, error: any, meta?: Record<string, any>): void {
    if (!this.isEnabled) return;
    try {
      const now = Date.now();
      let errorInfo: Record<string, any> = {};

      if (error instanceof Error) {
        errorInfo = {
          errorName: error.name.substring(0, 50),
          errorMessage: error.message.substring(0, 200),
        };
      } else if (typeof error === 'string') {
        errorInfo = {
          errorMessage: error.substring(0, 200),
        };
      } else if (error && typeof error === 'object') {
        errorInfo = {
          errorName: String(error.name || 'ObjectError').substring(0, 50),
          errorMessage: String(error.message || JSON.stringify(error)).substring(0, 200),
        };
      }

      this.recordEvent({
        seq: ++this.seq,
        ts: now,
        timeStr: new Date(now).toLocaleTimeString(),
        kind: 'error',
        op,
        phase: 'error',
        meta: this.sanitizeMeta({
          ...errorInfo,
          ...(meta || {}),
        }),
      });

      this.scheduleSave();
    } catch (err) {
      console.warn('[Diagnostics] error logging error:', err);
    }
  }

  private recordEvent(event: DiagEvent) {
    this.events.push(event);
    if (this.events.length > MAX_MEMORY_EVENTS) {
      this.events.shift();
    }
  }

  private sanitizeMeta(meta?: Record<string, any>): Record<string, any> | undefined {
    if (!meta || typeof meta !== 'object') return undefined;
    const sanitized: Record<string, any> = {};

    for (const [key, val] of Object.entries(meta)) {
      if (val === null || val === undefined) continue;
      // Allow only numbers, booleans, short IDs/strings (under 60 chars)
      if (typeof val === 'number' || typeof val === 'boolean') {
        sanitized[key] = val;
      } else if (typeof val === 'string') {
        // Enforce no text bodies, only short keys/IDs/codes
        sanitized[key] = val.length > 80 ? val.substring(0, 80) + '...' : val;
      } else if (Array.isArray(val)) {
        sanitized[key + 'Length'] = val.length;
      }
    }

    return sanitized;
  }

  private scheduleSave() {
    if (this.saveTimeout) return;
    const now = Date.now();
    const elapsed = now - this.lastSaveTs;

    if (elapsed >= DEBOUNCE_SAVE_INTERVAL_MS) {
      this.persistToLocalStorage();
    } else {
      this.saveTimeout = setTimeout(() => {
        this.saveTimeout = null;
        this.persistToLocalStorage();
      }, DEBOUNCE_SAVE_INTERVAL_MS - elapsed);
    }
  }

  public persistToLocalStorage(): void {
    if (typeof window === 'undefined' || !window.localStorage) return;
    try {
      this.lastSaveTs = Date.now();
      const snapshot = this.getSnapshot();

      let json = JSON.stringify(snapshot);
      // If exceeds MAX_STORAGE_BYTES (~200KB), drop older events until under limit
      while (json.length > MAX_STORAGE_BYTES && snapshot.events.length > 20) {
        snapshot.events.splice(0, 20);
        json = JSON.stringify(snapshot);
      }

      window.localStorage.setItem(STORAGE_KEY_LOG, json);
    } catch (err) {
      console.warn('[Diagnostics] persistToLocalStorage failed:', err);
    }
  }

  public getSnapshot(): DiagStateSnapshot {
    const pendingList: Array<{ id: string; op: string; startTs: number; meta?: Record<string, any> }> = [];
    this.pendingOps.forEach((val, id) => {
      pendingList.push({ id, ...val });
    });

    return {
      lastSuccessOp: this.lastSuccessOp,
      pendingOps: pendingList,
      renderCounts: { ...this.renderCounts },
      memoMismatchCounts: {
        total: this.memoMismatchCounts.total,
        reasons: { ...this.memoMismatchCounts.reasons },
      },
      events: [...this.events],
    };
  }

  public clear(): void {
    try {
      this.events = [];
      this.pendingOps.clear();
      this.lastSuccessOp = null;
      this.renderCounts = {};
      this.memoMismatchCounts = {
        total: 0,
        reasons: {},
      };
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem(STORAGE_KEY_LOG);
      }
    } catch {
      // Keep safe
    }
  }
}

export const diagnostics = new DiagnosticsManager();

// Public helper functions requested by spec
export const diagStart = (op: string, meta?: Record<string, any>): string => diagnostics.start(op, meta);
export const diagEnd = (id: string, meta?: Record<string, any>): void => diagnostics.end(id, meta);
export const diagInfo = (op: string, meta?: Record<string, any>): void => diagnostics.info(op, meta);
export const diagError = (op: string, error: any, meta?: Record<string, any>): void => diagnostics.error(op, error, meta);
export const countRender = (componentName: string): void => diagnostics.countRender(componentName);
export const countMemoCheck = (): void => diagnostics.countMemoCheck();
export const countMemoMismatch = (reason: string): void => diagnostics.countMemoMismatch(reason);
