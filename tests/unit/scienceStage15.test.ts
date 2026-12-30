import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_VERSION } from '../../src/lib/appVersion';
import {
  BOTTOM_BAR_TAB_IDS,
  DEFAULT_BOTTOM_BAR_TABS,
  DEFAULT_TAB_ORDER,
  PRIMARY_TAB_ORDER,
  TAB_LABELS,
  primaryTabFor,
  sanitizeBottomBarTabs,
  sanitizeTabOrder,
} from '../../src/lib/tabOrder';

const source = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

describe('v26 math-app shape', () => {
  it('puts problem list and today recommendations at the entrance', () => {
    expect(APP_VERSION).toBeGreaterThanOrEqual(26);
    expect(PRIMARY_TAB_ORDER).toEqual(['materials', 'today', 'candidates', 'vault']);
    expect(DEFAULT_TAB_ORDER).toEqual(PRIMARY_TAB_ORDER);
    expect(DEFAULT_BOTTOM_BAR_TABS).toEqual(PRIMARY_TAB_ORDER);
    expect(BOTTOM_BAR_TAB_IDS).toEqual(PRIMARY_TAB_ORDER);
    expect(TAB_LABELS.materials).toBe('問題一覧');
    expect(TAB_LABELS.today).toBe('今日のおすすめ');
    expect(TAB_LABELS.catalog).toBe('問題一覧');
    expect(TAB_LABELS.problems).toBe('問題・解説');
  });

  it('keeps old saved tab settings readable', () => {
    expect(sanitizeTabOrder(['today', 'candidates', 'materials', 'vault']))
      .toEqual(['today', 'candidates', 'materials', 'vault']);
    expect(sanitizeTabOrder(['home', 'review', 'notes', 'examVault']))
      .toEqual(['materials', 'today', 'vault', 'candidates']);
    expect(sanitizeBottomBarTabs(['home', 'review', 'notes', 'vault']))
      .toEqual(['materials', 'today', 'vault', 'candidates']);
    expect(primaryTabFor('home')).toBe('materials');
    expect(primaryTabFor('review')).toBe('today');
    expect(primaryTabFor('crossNotes')).toBe('materials');
  });

  it('opens on the problem list and keeps patrol proposals separate', () => {
    const app = source('src/App.tsx');
    expect(app).toContain("useState<AppTab>('catalog')");
    expect(app).toContain('catalog: true');
    expect(app).toContain("rawTab === 'home' || rawTab === 'materials' || rawTab === 'notes' ? 'catalog'");
    expect(app).toContain('候補箱（巡回の提案');
  });

  it('orders today as recommended problems first and sorting as auxiliary', () => {
    const review = source('src/components/ReviewTab.tsx');
    const rec = review.indexOf('data-testid="review-recommendations"');
    const own = review.indexOf('data-testid="review-own-list"');
    const small = review.indexOf('data-testid="review-small-units"');
    const discourse = review.indexOf('data-testid="review-today-discourse"');
    expect(rec).toBeGreaterThan(-1);
    expect(rec).toBeLessThan(own);
    expect(own).toBeLessThan(small);
    expect(small).toBeLessThan(discourse);
    expect(review).toContain('今日のおすすめ問題');
    expect(review).not.toContain('巡回のおすすめ素材');
  });

  it('orders problem detail as problem, figure, explanation, mistakes, auxiliary', () => {
    const app = source('src/App.tsx');
    const statement = app.indexOf('Prominent Problem Statement');
    const figure = app.indexOf('問題の図（図/写真）');
    const explanation = app.indexOf('data-testid="problem-explanation-section"');
    const mistakes = app.indexOf('ミス記録（解説から選んだ段落');
    const auxiliary = app.indexOf('data-testid="problem-auxiliary-section"');
    expect(statement).toBeGreaterThan(-1);
    expect(statement).toBeLessThan(figure);
    expect(figure).toBeLessThan(explanation);
    expect(explanation).toBeLessThan(mistakes);
    expect(mistakes).toBeLessThan(auxiliary);
    expect(app).not.toContain('>解説を開く</summary>');
    expect(app).not.toContain('>素材そのもの</h3>');
  });
});
