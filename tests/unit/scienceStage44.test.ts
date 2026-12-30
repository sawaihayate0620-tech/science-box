import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_VERSION } from '../../src/lib/appVersion';

const source = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

describe('science stage 44 registration / intake / staged explanation / mistake draft', () => {
  it('版番号は47', () => expect(APP_VERSION).toBe(47));

  it('「設定なしで問題を入れる」は新規問題登録を開く（上へ戻るだけではない）', () => {
    const app = source('src/App.tsx');
    const handler = app.slice(app.indexOf('onCreateNewProblem={() => {'));
    expect(handler.slice(0, 400)).toContain("setMarkdownImportInitialMode('new')");
    expect(handler.slice(0, 400)).toContain('setIsMarkdownImportOpen(true)');
  });

  it('解説が無くても問題文だけで新規登録できる', () => {
    const modal = source('src/components/MarkdownExplanationImportModal.tsx');
    expect(modal).toContain('解説がまだ無くても、問題文だけで登録できます');
    const create = modal.slice(modal.indexOf('const handleCreateNewProblemClick'));
    expect(create.slice(0, 600)).not.toContain('Markdown解説本文を入力してください');
    expect(create.slice(0, 600)).toContain('解説は無くても登録できます');
    expect(modal).toContain('disabled={!newProblemText.trim() || isSaving}');
    expect(modal).toContain("analysisResult: cleanedText || ''");
  });

  it('写真・文章の取り込みはAPIキー未設定を先に示し、手入力登録へ進める', () => {
    const intake = source('src/components/ProblemIntakeModal.tsx');
    expect(intake).toContain('data-testid="intake-no-api-guide"');
    expect(intake).toContain('自動処理は始まりません');
    expect(intake).toContain('data-testid="intake-manual-create"');
    expect(intake).toContain('設定なしで問題文を入れる');
    // 案内は写真選択より前
    expect(intake.indexOf('intake-no-api-guide')).toBeLessThan(intake.indexOf('intake-photo-input'));
  });

  it('解説の段階表示は進み具合が分かり、1章戻れる', () => {
    const view = source('src/components/AnalysisSectionsView.tsx');
    expect(view).toContain('data-testid="explanation-stage-progress"');
    expect(view).toContain('自分の考えと分かれた所で止めて、ミスを残せます');
    expect(view).toContain('data-testid="explanation-stage-prev"');
    expect(view).toContain('前の章を閉じる');
    expect(view).toContain('data-testid="explanation-stage-next"');
  });

  it('ミス記録の下書きは同じ問題で開き直しても消えず、保存が分かる', () => {
    const dialog = source('src/components/StuckMemoDialog.tsx');
    expect(dialog).toContain('同じ問題で閉じて開き直しても下書きを消さない');
    expect(dialog).toContain('data-testid="stuck-memo-saved"');
    expect(dialog).toContain('ミス記録を保存しました');
    expect(dialog).not.toContain("useEffect(() => {\n    setDraft('');\n  }, [problem?.id]);");
  });

  it('問題編集は問題文が先で、出典・分野・フォルダは後', () => {
    const form = source('src/components/ProblemEditForm.tsx');
    expect(form.indexOf('id="edit-problem-text-textarea"')).toBeLessThan(form.indexOf('id="edit-title-input"'));
    expect(form.indexOf('id="edit-problem-text-textarea"')).toBeLessThan(form.indexOf('id="edit-university-input"'));
    expect(form.indexOf('id="edit-problem-text-textarea"')).toBeLessThan(form.indexOf('data-testid="problem-subject-payload-optional"'));
  });
});
