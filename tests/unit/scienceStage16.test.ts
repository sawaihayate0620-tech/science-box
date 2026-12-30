import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_VERSION } from '../../src/lib/appVersion';
import { primaryTabFor } from '../../src/lib/tabOrder';

const source = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

describe('v27 plan steps 2-3 check', () => {
  it('lights the bottom tab for internal screen ids', () => {
    expect(APP_VERSION).toBe(61);
    expect(primaryTabFor('catalog')).toBe('materials');
    expect(primaryTabFor('problems')).toBe('materials');
    expect(primaryTabFor('review')).toBe('today');
    const nav = source('src/components/BottomNav.tsx');
    expect(nav).toContain('primaryTabFor(activeTab)');
    expect(nav).toContain('activePrimaryTab === id');
  });

  it('shows today problems at the front of the startup problem list', () => {
    const catalog = source('src/components/ProblemCatalogTab.tsx');
    const strip = catalog.indexOf('data-testid="catalog-today-strip"');
    const shelves = catalog.indexOf('data-testid="catalog-subject-shelves"');
    expect(strip).toBeGreaterThan(-1);
    expect(strip).toBeLessThan(shelves);
    expect(catalog).toContain('今日解く・解き直す問題');
    expect(catalog).toContain('aria-label="科目で絞る"');
    const app = source('src/App.tsx');
    expect(app).toContain("useState<AppTab>('catalog')");
    expect(app).toContain('todayRecommendationCount={recommendationCount}');
    expect(app).toContain("onOpenToday={() => handleTabChange('today')}");
  });

  it('keeps one-problem flow and auxiliary demotion', () => {
    const app = source('src/App.tsx');
    const statement = app.indexOf('Prominent Problem Statement');
    const figure = app.indexOf('問題の図（図/写真）');
    const explanation = app.indexOf('data-testid="problem-explanation-section"');
    const mistakes = app.indexOf('ミス記録（解説から選んだ段落');
    const talk = app.indexOf('data-testid="problem-talk-box"');
    const auxiliary = app.indexOf('data-testid="problem-auxiliary-section"');
    expect(statement).toBeLessThan(figure);
    expect(figure).toBeLessThan(explanation);
    expect(explanation).toBeLessThan(mistakes);
    expect(mistakes).toBeLessThan(talk);
    expect(talk).toBeLessThan(auxiliary);
    expect(app).toContain('id="active-problem-single-exercise-btn"');
    expect(app).toContain('id="active-problem-write-stuck-btn"');
    const review = source('src/components/ReviewTab.tsx');
    expect(review).not.toContain('素材を開いて');
  });
});
