import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_VERSION } from '../../src/lib/appVersion';
import { splitAnalysisSections } from '../../src/lib/analysisSections';
import { initialVisibleSectionCount, usesStagedExplanation } from '../../src/lib/explanationStages';

const source = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

describe('v31 staged explanation, patrol reason, candidate lightness, train entry', () => {
  it('version is 44', () => { expect(APP_VERSION).toBe(55); });

  it('explanation starts with first move only and reveals chapter by chapter', () => {
    const sections = splitAnalysisSections('冒頭\n### 方針\nA\n### 分岐\nB\n### 詳細\nC');
    expect(usesStagedExplanation(sections)).toBe(true);
    expect(initialVisibleSectionCount(sections)).toBe(2); // 冒頭＋方針
    expect(usesStagedExplanation(splitAnalysisSections('### 方針\nA'))).toBe(false);
    const view = source('src/components/AnalysisSectionsView.tsx');
    expect(view).toContain('data-testid="explanation-stage-next"');
    expect(view).toContain('data-testid="explanation-stage-all"');
    expect(view).toContain('hidden={staged && i >= visibleCount}'); // DOMには残す
    // ジャンプ・検索・目印は畳んだ章へ飛ぶ前に全部開く
    expect(source('src/App.tsx')).toContain('requestExplanationOpenAll();');
    expect(source('src/components/ExplanationSearch.tsx')).toContain('requestExplanationOpenAll();');
    expect(source('src/components/SectionJumpNav.tsx')).toContain('requestExplanationOpenAll();');
    // 印刷では畳んだ章も出す
    expect(source('src/index.css')).toContain('[data-mistake-section-index][hidden]');
  });

  it('candidate box shows patrol reason in one line with big judgment buttons', () => {
    const inbox = source('src/components/AgentProposalInbox.tsx');
    expect(inbox).toContain('agent-proposal-reason-');
    expect(inbox).toContain('理由：');
    expect(inbox).toContain('truncate');
    expect(inbox).toContain('min-h-[44px]');
    // 理由の全文は中身を見る側に残る
    expect(inbox.indexOf('中身を見る')).toBeLessThan(inbox.lastIndexOf('理由：'));
  });

  it('train light entry: candidate judging one tap from startup list, only when waiting', () => {
    const catalog = source('src/components/ProblemCatalogTab.tsx');
    expect(catalog).toContain('data-testid="catalog-candidates-strip"');
    expect(catalog).toContain('candidateWaitingCount > 0');
    expect(catalog.indexOf('catalog-today-strip')).toBeLessThan(catalog.indexOf('catalog-candidates-strip'));
    expect(catalog.indexOf('catalog-candidates-strip')).toBeLessThan(catalog.indexOf('data-testid="catalog-subject-shelves"'));
    const app = source('src/App.tsx');
    expect(app).toContain('candidateWaitingCount={agentProposalWaitingCount}');
    expect(app).toContain("onOpenCandidates={() => handleTabChange('candidates')}");
  });
});
