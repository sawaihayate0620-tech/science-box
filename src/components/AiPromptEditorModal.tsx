/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { confirmDialog } from './ui/confirm-dialog';
import { 
  X, 
  Sparkles, 
  Save, 
  RotateCcw, 
  Eye, 
  Edit3, 
  FileText, 
  Check, 
  AlertTriangle, 
  Layers, 
  BookOpen, 
  HelpCircle,
  Cloud,
  CheckCircle2
} from 'lucide-react';
import { 
  PromptSections, 
  StoredAiPromptData, 
  DEFAULT_PROMPT_SECTIONS, 
  getStoredAiPromptData, 
  saveStoredAiPromptData, 
  resetStoredAiPromptData,
  assemblePromptFromSections
} from '../lib/externalAiPromptUtils';
import { RenderMarkdown } from '../lib/math';

interface AiPromptEditorModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSavedNotify?: (msg: string) => void;
  onTriggerGistSync?: () => void;
}

type SectionKey = keyof PromptSections;

interface SectionMeta {
  key: SectionKey;
  label: string;
  badge: string;
  description: string;
}

const SECTION_METAS: SectionMeta[] = [
  {
    key: 'headerTitle',
    label: 'ヘッダータイトル',
    badge: '基本設定',
    description: 'プロンプトの冒頭に配置される文書名・宣言',
  },
  {
    key: 'roleAndBackground',
    label: '0. 役割 / 1. 指導方針',
    badge: '役割・方針',
    description: '専属講師としてのスタンスおよび北海道大学受験生の背景・指導方針',
  },
  {
    key: 'principles',
    label: '2. 最優先の原則',
    badge: '指導原則',
    description: '数学的正確性、解法選択の可視化、効率性、再利用可能な学習の4原則',
  },
  {
    key: 'outputRules',
    label: '3. 出力形式の絶対ルール',
    badge: '形式制約',
    description: '純粋Markdown出力、コードフェンス禁止、挨拶排除、アスキーアート禁止など',
  },
  {
    key: 'section1',
    label: '1. 問題の再掲',
    badge: '第1セクション',
    description: '問題文の全文・数式・小問構成を忠実に再掲する指示',
  },
  {
    key: 'section2',
    label: '2. 本番戦略と突破口',
    badge: '第2セクション',
    description: '戦況分析・条件翻訳・解法選択フロー・典型悪手の警告',
  },
  {
    key: 'section3',
    label: '3. 合格者の脳内実況 ★',
    badge: '第3セクション (核心)',
    description: '初見時の第一印象・試行錯誤・解法選択理由・計算目的・小手調べ・検算など最重要セクション',
  },
  {
    key: 'section4',
    label: '4. 別解研究と1分検算',
    badge: '第4セクション',
    description: '別角度のアプローチ・本番での優先度・1分でできる検算ルーティン',
  },
  {
    key: 'section5',
    label: '5. 減点を許さない模範解答',
    badge: '第5セクション',
    description: '採点官が満点をつけられる完璧な記述解答・減点トラップ・部分点ボーダー',
  },
  {
    key: 'section6',
    label: '6. 抽象化メタ解法ルール',
    badge: '第6セクション',
    description: '初見問題でも使い回せるIf-Then形式の普遍的思考フレームワーク抽出',
  },
  {
    key: 'mathRules',
    label: '5. 数式表記ルール',
    badge: 'KaTeX/LaTeX',
    description: 'インライン数式 ($...$) およびブロック数式 ($$...$$) の表記指示',
  },
  {
    key: 'checklist',
    label: '6. 出力直前の自己点検',
    badge: '品質チェック',
    description: 'AIが解説を出力する直前に自己検証するチェックリスト項目',
  },
];

export function AiPromptEditorModal({
  isOpen,
  onClose,
  onSavedNotify,
  onTriggerGistSync,
}: AiPromptEditorModalProps) {
  // 編集モード: 'sections' (セクション別) | 'full' (全文一括) | 'preview' (完成プレビュー)
  const [activeTab, setActiveTab] = useState<'sections' | 'full' | 'preview'>('sections');
  const [selectedSectionKey, setSelectedSectionKey] = useState<SectionKey>('section3');

  // 現在の編集用ローカルステート
  const [sections, setSections] = useState<PromptSections>({ ...DEFAULT_PROMPT_SECTIONS });
  const [fullPromptText, setFullPromptText] = useState<string>('');
  const [isFullTextModeOverride, setIsFullTextModeOverride] = useState<boolean>(false);

  // 初回ロード時のスナップショット（変更検知・取り消し用）
  const [initialSnapshot, setInitialSnapshot] = useState<{
    sections: PromptSections;
    fullText?: string;
  }>({
    sections: { ...DEFAULT_PROMPT_SECTIONS },
  });

  const [saveSuccessMessage, setSaveSuccessMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // 初期化ロード
  useEffect(() => {
    if (!isOpen) return;
    const stored = getStoredAiPromptData();
    setSections({ ...stored.sections });

    const sampleTargetSection = `【対象の問題】\n・志望大学・出典: 北海道大学 理科\n・分野/単元: 微積分・数列\n【問題文】\n（ここに実際の問題文が自動挿入されます）`;
    const assembled = stored.customFullText || assemblePromptFromSections(stored.sections, sampleTargetSection);
    setFullPromptText(assembled);
    setIsFullTextModeOverride(Boolean(stored.customFullText));

    setInitialSnapshot({
      sections: { ...stored.sections },
      fullText: stored.customFullText,
    });

    setSaveSuccessMessage(null);
    setErrorMessage(null);
  }, [isOpen]);

  // 未保存の変更があるかどうかの判定
  const isDirty = useMemo(() => {
    if (isFullTextModeOverride) {
      return fullPromptText !== (initialSnapshot.fullText || '');
    }
    const currentStr = JSON.stringify(sections);
    const initialStr = JSON.stringify(initialSnapshot.sections);
    return currentStr !== initialStr;
  }, [sections, fullPromptText, isFullTextModeOverride, initialSnapshot]);

  // 各セクションに変更があるか判定
  const sectionChangedMap = useMemo(() => {
    const map: Record<SectionKey, boolean> = {} as any;
    SECTION_METAS.forEach(({ key }) => {
      map[key] = sections[key] !== initialSnapshot.sections[key];
    });
    return map;
  }, [sections, initialSnapshot.sections]);

  // プレビュー用テキスト生成
  const previewAssembledText = useMemo(() => {
    if (isFullTextModeOverride && fullPromptText.trim()) {
      return fullPromptText;
    }
    const sampleProblem = `【対象の問題】\n・志望大学・出典: 北海道大学 理科\n・分野/単元: 数列・極限\n【問題文】\n$a_1 = 1, \\quad a_{n+1} = \\frac{a_n}{2a_n + 1} \\quad (n = 1, 2, \\dots)$\nで定められる数列 $\\{a_n\\}$ の一般項および極限 $\\lim_{n \\to \\infty} n a_n$ を求めよ。`;
    return assemblePromptFromSections(sections, sampleProblem);
  }, [sections, isFullTextModeOverride, fullPromptText]);

  // セクション個別更新
  const handleSectionTextChange = (key: SectionKey, val: string) => {
    setSections((prev) => ({
      ...prev,
      [key]: val,
    }));
    setSaveSuccessMessage(null);
  };

  // セクションをシステム標準デフォルトに戻す
  const handleResetSingleSection = async (key: SectionKey) => {
    if (await confirmDialog(`「${SECTION_METAS.find((m) => m.key === key)?.label}」をシステム標準の初期値に戻しますか？`)) {
      setSections((prev) => ({
        ...prev,
        [key]: DEFAULT_PROMPT_SECTIONS[key],
      }));
      setSaveSuccessMessage(null);
    }
  };

  // 編集前の状態に戻す（取り消し）
  const handleRevertChanges = async () => {
    if (await confirmDialog({ message: '編集前の状態に戻しますか？未保存の変更内容はすべて破棄されます。', confirmText: '戻す' })) {
      setSections({ ...initialSnapshot.sections });
      if (initialSnapshot.fullText) {
        setFullPromptText(initialSnapshot.fullText);
        setIsFullTextModeOverride(true);
      } else {
        setIsFullTextModeOverride(false);
      }
      setSaveSuccessMessage(null);
    }
  };

  // 全セクションを初期デフォルトにリセット
  const handleResetAllToDefault = async () => {
    if (await confirmDialog('AI解説プロンプト全体を初期デフォルト設定に戻しますか？\n（更新された第3セクションを含む最新の標準構成に復帰します）')) {
      const reset = resetStoredAiPromptData();
      setSections({ ...reset.sections });
      setIsFullTextModeOverride(false);
      setInitialSnapshot({
        sections: { ...reset.sections },
      });
      setSaveSuccessMessage('初期デフォルト設定に復旧・保存しました。');
      onSavedNotify?.('AIプロンプトをシステム標準にリセットしました');
      onTriggerGistSync?.();
    }
  };

  // 保存処理
  const handleSave = () => {
    try {
      const now = new Date().toISOString();
      const payload: StoredAiPromptData = {
        version: 1,
        updatedAt: now,
        customFullText: isFullTextModeOverride ? fullPromptText : undefined,
        sections: { ...sections },
      };

      saveStoredAiPromptData(payload);

      setInitialSnapshot({
        sections: { ...sections },
        fullText: payload.customFullText,
      });

      setSaveSuccessMessage('AI解説プロンプトを正常に保存しました！次回の解説作成から即座に適用されます。');
      onSavedNotify?.('AI解説プロンプトを保存しました（次回Gist同期にも反映されます）');
      
      // Gist同期フックへ自動通知
      onTriggerGistSync?.();

      setTimeout(() => {
        setSaveSuccessMessage(null);
      }, 4000);
    } catch (err: any) {
      setErrorMessage(`保存エラー: ${err?.message || 'ローカルストレージへの書き込みに失敗しました'}`);
    }
  };

  // モーダルを閉じる前の未保存チェック
  const handleSafeClose = async () => {
    if (isDirty) {
      if (!await confirmDialog({ message: '未保存の変更があります。変更を破棄して画面を閉じますか？', confirmText: '破棄する', danger: true })) {
        return;
      }
    }
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-60 flex items-center justify-center p-2 sm:p-4 bg-slate-900/70 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="bg-white w-full max-w-5xl h-[92vh] max-h-[92vh] rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden">
        
        {/* Header */}
        <div className="px-4 sm:px-6 py-3.5 bg-slate-900 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-blue-500/20 border border-blue-400/30 flex items-center justify-center text-cyan-300">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm sm:text-base font-extrabold flex items-center gap-1.5">
                  <span>AI解説プロンプト設定・編集</span>
                  <span className="text-[10px] bg-blue-500/30 text-cyan-200 border border-cyan-400/30 px-2 py-0.5 rounded-full font-mono">
                    Gist同期対応
                  </span>
                </h3>
              </div>
              <p className="text-[11px] text-blue-200/80 hidden sm:block">
                北海道大学 理科「思考回路インストール」専属講師 プロンプトの文章をWeb上で自由に変更・保存できます
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {isDirty && (
              <span className="text-[10px] bg-amber-400/20 text-amber-200 border border-amber-400/40 px-2 py-0.5 rounded-md font-bold flex items-center gap-1 animate-pulse">
                <AlertTriangle className="w-3 h-3 text-amber-300" />
                <span>未保存の変更あり</span>
              </span>
            )}
            <button
              type="button"
              onClick={handleSafeClose}
              className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
             aria-label="閉じる">
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Mode Switcher & Action Bar */}
        <div className="px-4 sm:px-6 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-1 bg-white p-1 rounded-xl border border-slate-200 text-xs font-bold shadow-2xs">
            <button
              type="button"
              onClick={() => setActiveTab('sections')}
              className={`px-3 py-1 rounded-lg transition-all cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'sections'
                  ? 'bg-blue-600 text-white font-extrabold shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>セクション別に編集</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('full')}
              className={`px-3 py-1 rounded-lg transition-all cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'full'
                  ? 'bg-blue-600 text-white font-extrabold shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>全文を一括編集</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('preview')}
              className={`px-3 py-1 rounded-lg transition-all cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'preview'
                  ? 'bg-blue-600 text-white font-extrabold shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              <span>完成プレビュー</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5 text-xs">
            {isDirty && (
              <button
                type="button"
                onClick={handleRevertChanges}
                className="px-2.5 py-1 text-slate-600 hover:text-slate-900 hover:bg-slate-200 rounded-lg transition-all font-bold flex items-center gap-1 cursor-pointer"
                title="編集前の状態に戻す"
              >
                <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
                <span className="hidden sm:inline">変更を</span>取り消す
              </button>
            )}
            <button
              type="button"
              onClick={handleResetAllToDefault}
              className="px-2.5 py-1 text-rose-600 hover:bg-rose-50 border border-rose-200 hover:border-rose-300 rounded-lg transition-all font-bold flex items-center gap-1 cursor-pointer"
              title="初期デフォルト構成にリセット"
            >
              <span>初期値に戻す</span>
            </button>
            <button
              type="button"
              onClick={handleSave}
              className={`px-4 py-1.5 rounded-xl font-extrabold text-white flex items-center gap-1.5 shadow-sm transition-all cursor-pointer active:scale-95 ${
                isDirty 
                  ? 'bg-blue-600 hover:bg-blue-700 ring-2 ring-blue-400/40' 
                  : 'bg-slate-700 hover:bg-slate-800'
              }`}
            >
              <Save className="w-3.5 h-3.5" />
              <span>プロンプトを保存</span>
            </button>
          </div>
        </div>

        {/* Notifications */}
        {saveSuccessMessage && (
          <div className="px-4 py-2 bg-emerald-50 border-b border-emerald-200 text-emerald-800 text-xs font-bold flex items-center gap-2 animate-in fade-in">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{saveSuccessMessage}</span>
          </div>
        )}
        {errorMessage && (
          <div className="px-4 py-2 bg-rose-50 border-b border-rose-200 text-rose-800 text-xs font-bold flex items-center gap-2 animate-in fade-in">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Modal Body */}
        <div className="flex-1 overflow-hidden flex flex-col md:flex-row">
          
          {/* TAB 1: セクション別編集 */}
          {activeTab === 'sections' && (
            <>
              {/* Section List Navigation */}
              <div className="w-full md:w-72 bg-slate-50/80 border-b md:border-b-0 md:border-r border-slate-200 overflow-y-auto p-2 sm:p-3 space-y-1 shrink-0 max-h-48 md:max-h-full">
                <div className="text-[11px] font-extrabold text-slate-500 uppercase tracking-wider px-2 py-1">
                  編集するセクションを選択
                </div>
                {SECTION_METAS.map((meta) => {
                  const isSelected = selectedSectionKey === meta.key;
                  const isModified = sectionChangedMap[meta.key];
                  return (
                    <button
                      key={meta.key}
                      type="button"
                      onClick={() => setSelectedSectionKey(meta.key)}
                      className={`w-full text-left p-2.5 rounded-xl transition-all cursor-pointer flex items-center justify-between gap-2 ${
                        isSelected 
                          ? 'bg-blue-600 text-white shadow-xs font-extrabold' 
                          : 'bg-white hover:bg-slate-100 text-slate-800 border border-slate-200/80'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-xs truncate flex items-center gap-1.5">
                          <span>{meta.label}</span>
                          {isModified && (
                            <span className={`w-2 h-2 rounded-full shrink-0 ${isSelected ? 'bg-amber-300' : 'bg-blue-600 animate-pulse'}`} />
                          )}
                        </div>
                        <div className={`text-[10px] truncate ${isSelected ? 'text-blue-100' : 'text-slate-500'}`}>
                          {meta.badge}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Section Editor Main */}
              <div className="flex-1 flex flex-col overflow-hidden bg-white p-3 sm:p-5 space-y-3">
                {(() => {
                  const currentMeta = SECTION_METAS.find((m) => m.key === selectedSectionKey)!;
                  const currentText = sections[selectedSectionKey];
                  const isModified = sectionChangedMap[selectedSectionKey];

                  return (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5 shrink-0">
                        <div>
                          <div className="flex items-center gap-2">
                            <h4 className="text-sm font-extrabold text-slate-900">
                              {currentMeta.label}
                            </h4>
                            <span className="text-[10px] bg-slate-100 text-slate-600 px-2 py-0.5 rounded-md font-bold">
                              {currentMeta.badge}
                            </span>
                            {isModified && (
                              <span className="text-[10px] bg-amber-50 text-amber-700 border border-amber-200 px-1.5 py-0.2 rounded font-bold">
                                編集済み
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-500 mt-0.5">
                            {currentMeta.description}
                          </p>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleResetSingleSection(selectedSectionKey)}
                            className="text-xs text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100 transition-colors cursor-pointer"
                            title="このセクションのみ初期値に戻す"
                          >
                            初期値にリセット
                          </button>
                        </div>
                      </div>

                      {/* Textarea */}
                      <div className="flex-1 flex flex-col min-h-0 relative">
                        <textarea
                          value={currentText}
                          onChange={(e) => handleSectionTextChange(selectedSectionKey, e.target.value)}
                          className="flex-1 w-full p-3 sm:p-4 rounded-xl border border-slate-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-100 font-mono text-xs sm:text-sm text-slate-800 resize-none leading-relaxed outline-hidden overflow-y-auto"
                          placeholder={`${currentMeta.label}の文章を入力してください...`}
                          spellCheck={false}
                        />
                      </div>

                      <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1 shrink-0">
                        <span>文字数: {currentText.length} 文字</span>
                        <span>※ MarkdownおよびLaTeX記法（$...$, $$...$$）に対応</span>
                      </div>
                    </>
                  );
                })()}
              </div>
            </>
          )}

          {/* TAB 2: 全文一括編集 */}
          {activeTab === 'full' && (
            <div className="flex-1 flex flex-col p-3 sm:p-5 space-y-3 bg-white overflow-hidden">
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-900 space-y-1 shrink-0">
                <div className="flex items-center gap-1.5 font-bold text-amber-950">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>全文直接編集モード</span>
                </div>
                <p className="text-[11px] text-amber-800 leading-relaxed">
                  プロンプト全体の文章を直接編集できます。対象問題が挿入される境界線（<code>----------------------------------------</code>）の書式は崩さないように注意してください。
                </p>
              </div>

              <div className="flex-1 flex flex-col min-h-0">
                <textarea
                  value={fullPromptText}
                  onChange={(e) => {
                    setFullPromptText(e.target.value);
                    setIsFullTextModeOverride(true);
                  }}
                  className="flex-1 w-full p-4 rounded-xl border border-slate-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-100 font-mono text-xs sm:text-sm text-slate-800 resize-none leading-relaxed outline-hidden overflow-y-auto"
                  placeholder="プロンプト全文を入力..."
                  spellCheck={false}
                />
              </div>

              <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1 shrink-0">
                <span>全体文字数: {fullPromptText.length} 文字</span>
                <span className="text-indigo-600 font-bold">
                  {isFullTextModeOverride ? 'カスタム全文適用中' : 'セクション自動連結'}
                </span>
              </div>
            </div>
          )}

          {/* TAB 3: 完成プレビュー */}
          {activeTab === 'preview' && (
            <div className="flex-1 flex flex-col p-3 sm:p-5 space-y-3 bg-slate-50/50 overflow-hidden">
              <div className="flex items-center justify-between text-xs font-bold text-slate-700 shrink-0 pb-1 border-b border-slate-200">
                <span className="flex items-center gap-1.5">
                  <Eye className="w-4 h-4 text-blue-600" />
                  <span>AI送信時の完成プロンプト リアルプレビュー（サンプル問題挿入時）</span>
                </span>
                <span className="text-[11px] text-slate-500 font-mono">
                  {previewAssembledText.length} 文字
                </span>
              </div>

              <div className="flex-1 bg-white p-4 sm:p-6 rounded-xl border border-slate-200 shadow-2xs overflow-y-auto font-mono text-xs leading-relaxed text-slate-800 whitespace-pre-wrap select-text">
                {previewAssembledText}
              </div>
            </div>
          )}

        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 text-xs text-slate-600">
            <Cloud className="w-4 h-4 text-indigo-600 shrink-0" />
            <span className="text-[11px] hidden sm:inline">
              保存したプロンプトは自動的にGist同期の対象となり、他端末でも同期できます
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleSafeClose}
              className="px-4 py-2 text-xs font-bold text-slate-600 hover:text-slate-900 hover:bg-slate-200 rounded-xl transition-all cursor-pointer"
            >
              閉じる
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="px-5 py-2 text-xs font-extrabold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-sm transition-all flex items-center gap-1.5 cursor-pointer active:scale-95"
            >
              <Save className="w-3.5 h-3.5" />
              <span>変更を保存する</span>
            </button>
          </div>
        </div>

      </div>
    </div>
  );
}
