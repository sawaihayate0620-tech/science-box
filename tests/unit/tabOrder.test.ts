/**
 * Ported from testbed/test_tab_order.ts (25 checks): sanitize / localStorage
 * round trip / Gist round trip / merge (newer wins) / payload signature.
 * The custom check() helper became individual expect() assertions.
 */
import { describe, expect, it } from 'vitest';

// Minimal localStorage stub. The lib functions only touch localStorage when
// called, so installing the stub at module level (before any test runs) is
// equivalent to the testbed's pre-import stub.
const store = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
  key: (i: number) => Array.from(store.keys())[i] ?? null,
  get length() {
    return store.size;
  },
};

import {
  DEFAULT_HIDDEN_TABS,
  DEFAULT_TAB_ORDER,
  sanitizeHiddenTabs,
  sanitizeTabOrder,
  loadHiddenTabs,
  loadTabOrder,
  loadTabOrderUpdatedAt,
  saveHiddenTabs,
  saveTabOrder,
} from '../../src/lib/tabOrder';
import {
  buildMultiFileGistFiles,
  assembleMultiFileGist,
  mergeGistPayloadIntoLocal,
  computePayloadSignature,
  type GistBackupPayload,
} from '../../src/lib/githubGistSync';

describe('sanitizeTabOrder', () => {
  it('empty -> default', () => {
    expect(sanitizeTabOrder([])).toEqual(DEFAULT_TAB_ORDER);
  });
  it('null -> default', () => {
    expect(sanitizeTabOrder(null)).toEqual(DEFAULT_TAB_ORDER);
  });
  it('dedupes, drops unknown tabs and appends missing ones in default order', () => {
    const partial = sanitizeTabOrder(['vault', 'problems', 'vault', 'unknown-tab']);
    expect(partial[0]).toBe('vault');
    expect(partial[1]).toBe('materials');
    expect(partial.length).toBe(DEFAULT_TAB_ORDER.length);
    expect(partial.includes('unknown-tab')).toBe(false);
    expect(partial[2]).toBe('today');
  });
  it('maps legacy tabs to primary tabs and dedupes', () => {
    const pinned = sanitizeTabOrder(['vault', 'problems', 'catalog', 'crossNotes']);
    expect(pinned.slice(0, 3)).toEqual(['vault', 'materials', 'today']);
  });
});

describe('sanitizeHiddenTabs', () => {
  it('default constant', () => {
    expect(DEFAULT_HIDDEN_TABS).toEqual([]);
  });
  it('materials can never be hidden and legacy hidden does not hide a primary tab', () => {
    expect(sanitizeHiddenTabs(['materials', 'triggerCards', 'vault', 'nope', 'vault'])).toEqual(['vault']);
  });
  it('storage round trip', () => {
    saveHiddenTabs(['vault']);
    expect(loadHiddenTabs()).toEqual(['vault']);
  });
});

describe('tab order storage round trip', () => {
  it('saves and loads the order and its updatedAt', () => {
    const custom = ['materials', 'vault', ...DEFAULT_TAB_ORDER.filter((t) => t !== 'vault' && t !== 'materials')];
    saveTabOrder(custom, '2026-11-16T12:00:00.000Z');
    expect(loadTabOrder()).toEqual(custom);
    expect(loadTabOrderUpdatedAt()).toBe('2026-11-16T12:00:00.000Z');
  });
});

const basePayload: GistBackupPayload = {
  version: 4,
  appName: 'test',
  exportedAt: '2026-11-16T12:00:00.000Z',
  tags: [],
  folders: [],
  problems: [],
  crossNotes: [],
  triggerCards: [],
  solutionThemes: [],
};
const custom = ['materials', 'vault', ...DEFAULT_TAB_ORDER.filter((t) => t !== 'vault' && t !== 'materials')];
const withOrder: GistBackupPayload = {
  ...basePayload,
  tabOrder: custom,
  hiddenTabs: ['candidates', 'vault'],
  bottomBarTabs: ['materials', 'vault', 'today'],
  tabOrderUpdatedAt: '2026-11-16T12:00:00.000Z',
};

describe('Gist round trip (ui_settings.json)', () => {
  it('build writes ui_settings.json carrying order, updatedAt and hiddenTabs', () => {
    const files = buildMultiFileGistFiles(withOrder);
    const content = (files['ui_settings.json'] as any)?.content;
    expect(typeof content).toBe('string');
    const uiParsed = JSON.parse(content);
    expect(uiParsed.tabOrder[1]).toBe('vault');
    expect(uiParsed.tabOrderUpdatedAt).toBe('2026-11-16T12:00:00.000Z');
    expect(uiParsed.hiddenTabs).toEqual(['candidates', 'vault']);
    expect(uiParsed.bottomBarTabs).toEqual(['materials', 'vault', 'today']);
  });

  it('assemble reads tabOrder, updatedAt and hiddenTabs back', async () => {
    const files = buildMultiFileGistFiles(withOrder);
    const gistData = {
      files: Object.fromEntries(Object.entries(files).map(([name, f]) => [name, { content: (f as any).content }])),
    };
    const assembled = await assembleMultiFileGist(gistData as any);
    expect(assembled.tabOrder).toEqual(custom);
    expect(assembled.tabOrderUpdatedAt).toBe('2026-11-16T12:00:00.000Z');
    expect(assembled.hiddenTabs).toEqual(['candidates', 'vault']);
    // v230: assemble の戻り値から bottomBarTabs が漏れていた
    expect(assembled.bottomBarTabs).toEqual(['materials', 'vault', 'today']);
  });
});

describe('mergeGistPayloadIntoLocal (newer wins)', () => {
  const older: GistBackupPayload = {
    ...basePayload,
    tabOrder: [...DEFAULT_TAB_ORDER],
    hiddenTabs: [],
    tabOrderUpdatedAt: '2026-11-16T10:00:00.000Z',
  };
  const newer: GistBackupPayload = {
    ...basePayload,
    tabOrder: custom,
    hiddenTabs: ['vault'],
    tabOrderUpdatedAt: '2026-11-16T12:00:00.000Z',
  };

  it('newer cloud wins', () => {
    const merged = mergeGistPayloadIntoLocal(older, newer);
    expect(merged.tabOrder?.[1]).toBe('vault');
    expect(merged.tabOrderUpdatedAt).toBe('2026-11-16T12:00:00.000Z');
    expect(merged.hiddenTabs).toEqual(['vault']);
  });
  it('newer local wins', () => {
    const merged = mergeGistPayloadIntoLocal(newer, older);
    expect(merged.tabOrder?.[1]).toBe('vault');
    expect(merged.tabOrderUpdatedAt).toBe('2026-11-16T12:00:00.000Z');
    expect(merged.hiddenTabs).toEqual(['vault']);
  });
  it('materials stays first in the custom order after merge', () => {
    const merged = mergeGistPayloadIntoLocal(older, newer);
    expect(merged.tabOrder?.[0]).toBe('materials');
  });
  it('no data -> default order', () => {
    const merged = mergeGistPayloadIntoLocal(basePayload, basePayload);
    expect(merged.tabOrder).toEqual(DEFAULT_TAB_ORDER);
  });

  // v230: bottomBarTabs が合体結果から漏れていて、顔ぶれが違う端末間では
  // 印が永久に合わず「未同期あり」がピンポンしていた。
  describe('bottomBarTabs merge', () => {
    const at = '2026-12-11T12:00:00.000Z';
    const ipad: GistBackupPayload = {
      ...basePayload,
      tabOrder: [...DEFAULT_TAB_ORDER],
      hiddenTabs: [],
      bottomBarTabs: ['materials', 'today', 'vault'],
      tabOrderUpdatedAt: at,
    };
    const phone: GistBackupPayload = {
      ...basePayload,
      tabOrder: [...DEFAULT_TAB_ORDER],
      hiddenTabs: [],
      bottomBarTabs: ['materials', 'today', 'candidates'],
      tabOrderUpdatedAt: at,
    };

    it('propagates bottomBarTabs through merge (newer cloud wins)', () => {
      const merged = mergeGistPayloadIntoLocal(
        { ...ipad, tabOrderUpdatedAt: '2026-12-11T10:00:00.000Z' },
        phone
      );
      expect(merged.bottomBarTabs).toEqual(['materials', 'today', 'candidates']);
    });

    it('newer local wins', () => {
      const merged = mergeGistPayloadIntoLocal(phone, {
        ...ipad,
        tabOrderUpdatedAt: '2026-12-11T10:00:00.000Z',
      });
      expect(merged.bottomBarTabs).toEqual(['materials', 'today', 'candidates']);
    });

    it('tie: cloud wins deterministically', () => {
      expect(mergeGistPayloadIntoLocal(ipad, phone).bottomBarTabs).toEqual(['materials', 'today', 'candidates']);
      expect(mergeGistPayloadIntoLocal(phone, ipad).bottomBarTabs).toEqual(['materials', 'today', 'vault']);
    });

    it('after merge the signature matches the cloud signature (no ping-pong)', () => {
      const merged = mergeGistPayloadIntoLocal(ipad, phone);
      expect(computePayloadSignature(merged)).toBe(computePayloadSignature(phone));
      const mergedBack = mergeGistPayloadIntoLocal(phone, ipad);
      expect(computePayloadSignature(mergedBack)).toBe(computePayloadSignature(ipad));
    });

    it('undefined on the winning side falls back to the other side (old data)', () => {
      const oldCloud: GistBackupPayload = { ...phone, bottomBarTabs: undefined };
      expect(mergeGistPayloadIntoLocal(ipad, oldCloud).bottomBarTabs).toEqual(['materials', 'today', 'vault']);
    });
  });
});

describe('computePayloadSignature', () => {
  it('changes with tab order', () => {
    expect(computePayloadSignature(withOrder)).not.toBe(
      computePayloadSignature({ ...withOrder, tabOrder: [...DEFAULT_TAB_ORDER] }),
    );
  });
  it('changes with hiddenTabs', () => {
    expect(computePayloadSignature(withOrder)).not.toBe(computePayloadSignature({ ...withOrder, hiddenTabs: [] }));
  });
  it('changes with updatedAt', () => {
    expect(computePayloadSignature(withOrder)).not.toBe(
      computePayloadSignature({ ...withOrder, tabOrderUpdatedAt: '2026-11-16T13:00:00.000Z' }),
    );
  });
});
