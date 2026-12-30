/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect } from 'react';
import { 
  Bot, 
  User, 
  Sparkles, 
  Copy, 
  Check, 
  Trash2, 
  Edit2, 
  Save, 
  X, 
  AlertTriangle, 
  ChevronDown, 
  ChevronRight, 
  BookOpen, 
  ExternalLink,
  MessageSquare
} from 'lucide-react';
import { ChatMessage, FilePayload, SolutionTheme, MathProblem } from '../types';
import { RenderMarkdown, normalizeMathDelimiters } from '../lib/math';
import { copyToClipboard } from '../lib/selectionQuoteUtils';
import { 
  SOLUTION_DICT_QUESTION_TEMPLATES, 
  generateSolutionDictAiPrompt, 
  generateFreeCustomSolutionDictPrompt,
  EXTERNAL_AI_SERVICES 
} from '../lib/externalAiChatUtils';

export interface SolutionDictChatSectionProps {
  theme: SolutionTheme;
  relatedProblems?: MathProblem[];
  onAddExchange: (
    question: string,
    aiResponse: string,
    aiModelName?: string,
    attachedFile?: FilePayload | null,
    questionType?: 'doubt' | 'alternative_solution' | 'my_alternative_solution' | 'general'
  ) => void;
  onDeleteMessage: (messageId: string) => void;
  onEditMessage: (messageId: string, newText: string) => void;
  onClearHistory?: () => void;
  onOpenLightbox?: (data: string, title: string) => void;
  defaultOpen?: boolean;
}

interface ExchangeGroup {
  id: string;
  exchangeIndex: number;
  userMsg?: ChatMessage;
  modelMsg?: ChatMessage;
  extraMessages?: ChatMessage[];
}

function groupChatHistoryIntoExchanges(history: ChatMessage[]): ExchangeGroup[] {
  const exchanges: ExchangeGroup[] = [];
  let currentGroup: ExchangeGroup | null = null;
  let count = 0;

  for (let i = 0; i < history.length; i++) {
    const msg = history[i];
    if (msg.role === 'user') {
      if (currentGroup) {
        exchanges.push(currentGroup);
      }
      count++;
      currentGroup = {
        id: msg.id,
        exchangeIndex: count,
        userMsg: msg,
      };
    } else if (msg.role === 'model') {
      if (currentGroup && !currentGroup.modelMsg) {
        currentGroup.modelMsg = msg;
        exchanges.push(currentGroup);
        currentGroup = null;
      } else {
        count++;
        exchanges.push({
          id: msg.id,
          exchangeIndex: count,
          modelMsg: msg,
        });
      }
    } else {
      if (currentGroup) {
        if (!currentGroup.extraMessages) currentGroup.extraMessages = [];
        currentGroup.extraMessages.push(msg);
      } else {
        count++;
        exchanges.push({
          id: msg.id,
          exchangeIndex: count,
          extraMessages: [msg],
        });
      }
    }
  }

  if (currentGroup) {
    exchanges.push(currentGroup);
  }

  return exchanges;
}

export function SolutionDictChatSection({
  theme,
  relatedProblems = [],
  onAddExchange,
  onDeleteMessage,
  onEditMessage,
  onClearHistory,
  defaultOpen = true,
}: SolutionDictChatSectionProps) {
  const [isOpen, setIsOpen] = useState(defaultOpen);
  const [promptMode, setPromptMode] = useState<'template' | 'free'>('template');
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('rigor_check');
  const [questionText, setQuestionText] = useState('');
  const [freeCustomPrompt, setFreeCustomPrompt] = useState('');
  const [responseText, setResponseText] = useState('');
  const [selectedAiService, setSelectedAiService] = useState<string>('ChatGPT');
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const promptCopyTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Editing state for existing message
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');

  // Copied message state
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null);
  const messageCopyTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // In-app deletion confirmations
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const chatHistory = theme.chatHistory || [];

  // Cleanup timers on unmount
  useEffect(() => {
    return () => {
      if (promptCopyTimeoutRef.current) clearTimeout(promptCopyTimeoutRef.current);
      if (messageCopyTimeoutRef.current) clearTimeout(messageCopyTimeoutRef.current);
    };
  }, []);

  // Handle template selection
  const handleSelectTemplate = (templateId: string) => {
    setSelectedTemplateId(templateId);
    const matched = SOLUTION_DICT_QUESTION_TEMPLATES.find((t) => t.id === templateId);
    if (matched) {
      setQuestionText(matched.defaultQuestion);
      setFormError(null);
    }
  };

  // Generate and copy prompt for external AI
  const handleCopyPrompt = async () => {
    let fullPrompt = '';

    if (promptMode === 'free') {
      fullPrompt = generateFreeCustomSolutionDictPrompt({
        theme,
        customPrompt: freeCustomPrompt,
      });
    } else {
      const effectiveQuestion = questionText.trim() || 
        SOLUTION_DICT_QUESTION_TEMPLATES.find(t => t.id === selectedTemplateId)?.defaultQuestion || 
        'この典型解法について、記述の減点チェックや適用条件、別解との使い分けを教えてください。';

      fullPrompt = generateSolutionDictAiPrompt({
        theme,
        question: effectiveQuestion,
        relatedProblems,
        templateTheme: selectedTemplateId,
      });
    }

    const success = await copyToClipboard(fullPrompt);
    if (success) {
      if (promptCopyTimeoutRef.current) clearTimeout(promptCopyTimeoutRef.current);
      setCopiedPrompt(true);
      promptCopyTimeoutRef.current = setTimeout(() => setCopiedPrompt(false), 2500);
    }
  };

  // Save exchange
  const handleSaveExchange = () => {
    const rawAnswer = responseText.trim();
    if (!rawAnswer) {
      setFormError('外部AIからの返答テキストを貼り付けてください。');
      return;
    }

    setFormError(null);

    const effectiveQuestion = promptMode === 'free'
      ? (freeCustomPrompt.trim() || '（自由手入力での相談）')
      : (questionText.trim() || 
         SOLUTION_DICT_QUESTION_TEMPLATES.find(t => t.id === selectedTemplateId)?.defaultQuestion || 
         '（解法定石についての相談）');

    // Normalize LaTeX delimiters
    const cleanedResponse = normalizeMathDelimiters(rawAnswer);

    onAddExchange(
      effectiveQuestion,
      cleanedResponse,
      selectedAiService,
      null,
      'general'
    );

    // Reset inputs
    setQuestionText('');
    setFreeCustomPrompt('');
    setResponseText('');
  };

  // Copy individual message
  const handleCopyMessage = async (id: string, text: string) => {
    const ok = await copyToClipboard(text);
    if (ok) {
      if (messageCopyTimeoutRef.current) clearTimeout(messageCopyTimeoutRef.current);
      setCopiedMessageId(id);
      messageCopyTimeoutRef.current = setTimeout(() => setCopiedMessageId(null), 2000);
    }
  };

  // Start editing message
  const handleStartEdit = (msg: ChatMessage) => {
    setEditingMessageId(msg.id);
    setEditingText(msg.text);
  };

  // Save edited message
  const handleSaveEdit = () => {
    if (!editingMessageId) return;
    if (!editingText.trim()) return;

    onEditMessage(editingMessageId, editingText.trim());
    setEditingMessageId(null);
    setEditingText('');
  };

  // Cancel edit
  const handleCancelEdit = () => {
    setEditingMessageId(null);
    setEditingText('');
  };

  const exchangeGroups = groupChatHistoryIntoExchanges(chatHistory);

  return (
    <div className="bg-white rounded-xl border border-slate-200/90 shadow-2xs overflow-hidden mt-4">
      {/* Accordion Header */}
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className="w-full px-4 py-3 bg-gradient-to-r from-amber-50/60 to-orange-50/40 border-b border-amber-200/50 flex items-center justify-between gap-3 text-left transition-colors hover:from-amber-100/60 hover:to-orange-100/40 cursor-pointer"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-amber-500 text-white flex items-center justify-center shadow-2xs shrink-0">
            <Sparkles className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-xs sm:text-sm font-black text-slate-900 tracking-tight flex items-center gap-1.5">
                <span>💬 外部AIとの対話・解法検証ログ</span>
                <span className="text-[10px] font-bold text-amber-700 bg-amber-100 px-2 py-0.2 rounded-full border border-amber-200/60">
                  ChatGPT / Claude 連携
                </span>
              </h3>
              {chatHistory.length > 0 && (
                <span className="text-[11px] font-bold text-slate-500 bg-white px-2 py-0.5 rounded-full border border-slate-200">
                  {exchangeGroups.length}往復のログ
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-500 truncate">
              この典型解法の手順・落とし穴・難関大パターンを外部AIに投げて検証・洗練したログを記録
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0 text-slate-500">
          {isOpen ? <ChevronDown className="w-4 h-4 text-slate-600" /> : <ChevronRight className="w-4 h-4 text-slate-600" />}
        </div>
      </button>

      {/* Accordion Content */}
      {isOpen && (
        <div className="p-3 sm:p-4 space-y-4">
          
          {/* 1. Prompt Generation & Copy Section */}
          <div className="p-3.5 bg-slate-50/80 rounded-xl border border-slate-200/80 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap pb-1 border-b border-slate-100">
              <label className="text-xs font-black text-slate-900 flex items-center gap-1.5">
                <span className="w-4 h-4 rounded-full bg-amber-600 text-white text-[10px] font-black flex items-center justify-center">1</span>
                <span>外部AI（ChatGPT / Claude / Gemini）へ質問プロンプトを作成</span>
              </label>

              {/* Mode Switcher: 定石テンプレート vs 自由入力（手入力＋解法辞典のみ） */}
              <div className="flex items-center bg-slate-100 p-0.5 rounded-lg text-xs font-bold">
                <button
                  type="button"
                  onClick={() => setPromptMode('template')}
                  className={`px-2.5 py-1 rounded-md transition-all flex items-center gap-1.5 cursor-pointer ${
                    promptMode === 'template'
                      ? 'bg-white text-amber-800 shadow-2xs font-black'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                  <span>🎯 定石・厳密性検証</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPromptMode('free')}
                  className={`px-2.5 py-1 rounded-md transition-all flex items-center gap-1.5 cursor-pointer ${
                    promptMode === 'free'
                      ? 'bg-white text-emerald-700 shadow-2xs font-black'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Edit2 className="w-3.5 h-3.5 text-emerald-600" />
                  <span>✍️ 自由入力（手入力＋解法辞典のみ）</span>
                </button>
              </div>

              {/* External AI Direct Links */}
              <div className="flex items-center gap-1 text-[11px] text-slate-500">
                <span className="text-[10px] font-bold text-slate-500 hidden sm:inline">AIを開く:</span>
                {EXTERNAL_AI_SERVICES.filter(s => s.url).map(service => (
                  <a
                    key={service.id}
                    href={service.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-1.5 py-0.5 rounded text-[10px] font-bold text-amber-700 hover:text-amber-900 hover:bg-amber-50 border border-amber-200/60 transition-colors inline-flex items-center gap-0.5"
                  >
                    <span>{service.name}</span>
                    <ExternalLink className="w-2.5 h-2.5" />
                  </a>
                ))}
              </div>
            </div>

            {promptMode === 'template' ? (
              <>
                {/* Template Chips */}
                <div className="space-y-1.5">
                  <div className="text-[11px] font-extrabold text-slate-700">
                    ワンタップで質問テーマを選択:
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {SOLUTION_DICT_QUESTION_TEMPLATES.map((tpl) => {
                      const isSelected = selectedTemplateId === tpl.id;
                      return (
                        <button
                          key={tpl.id}
                          type="button"
                          onClick={() => handleSelectTemplate(tpl.id)}
                          className={`p-2 rounded-lg border text-left transition-all cursor-pointer flex flex-col gap-0.5 ${
                            isSelected
                              ? 'bg-amber-50 border-amber-300 text-amber-950 ring-1 ring-amber-300/60 shadow-2xs'
                              : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50 hover:border-slate-300'
                          }`}
                        >
                          <span className="text-[11px] font-black leading-tight flex items-center gap-1">
                            <span>{tpl.label}</span>
                          </span>
                          <span className="text-[10px] text-slate-500 font-sans">
                            {tpl.description}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Question Textarea */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-slate-500">
                    <span className="font-bold">質問・相談内容（編集可能）:</span>
                  </div>
                  <textarea
                    value={questionText}
                    onChange={(e) => {
                      setQuestionText(e.target.value);
                      setFormError(null);
                    }}
                    placeholder={SOLUTION_DICT_QUESTION_TEMPLATES.find(t => t.id === selectedTemplateId)?.defaultQuestion || 'AIに相談したい内容を入力してください...'}
                    rows={2}
                    className="w-full text-xs p-2.5 rounded-lg border border-slate-200 bg-slate-50/50 text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 transition-all font-sans resize-y"
                  />
                </div>

                {/* Step 1 Action: Copy Prompt Button */}
                <div className="flex items-center justify-between flex-wrap gap-2 pt-1">
                  <p className="text-[10px] text-slate-500 font-sans">
                    💡 この解法テーマ、定石本文、関連問題リスト、KaTeX数式指示が自動で添付されます。
                  </p>
                  <button
                    type="button"
                    onClick={handleCopyPrompt}
                    className="px-3.5 py-1.5 bg-amber-600 hover:bg-amber-700 active:scale-95 text-white rounded-lg text-xs font-black shadow-2xs flex items-center gap-1.5 transition-all cursor-pointer"
                  >
                    {copiedPrompt ? (
                      <>
                        <Check className="w-3.5 h-3.5 stroke-[3] text-emerald-300" />
                        <span>プロンプトをコピー完了！</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>外部AI用プロンプトをコピー</span>
                      </>
                    )}
                  </button>
                </div>
              </>
            ) : (
              /* Free Custom Prompt Mode */
              <div className="space-y-2.5">
                <div className="p-2.5 bg-emerald-50/60 rounded-lg border border-emerald-200/70 text-[11px] text-emerald-950 space-y-1">
                  <div className="font-extrabold flex items-center gap-1 text-emerald-900">
                    <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                    <span>手入力プロンプト ＋ この解法辞典エントリー本文だけをシンプルに送信</span>
                  </div>
                  <p className="text-[10px] text-emerald-800 font-sans leading-relaxed">
                    余計な関連問題リストや定型フォーマットは除外され、<strong>「あなたの自由な手入力プロンプト」</strong>と<strong>「この解法辞典のテーマ名・手順本文」</strong>だけが外部AIに送られます。
                  </p>
                </div>

                {/* Inspiration Quick Chips */}
                <div className="space-y-1">
                  <span className="text-[10px] font-bold text-slate-500">ワンタップで定型リクエストをセット:</span>
                  <div className="flex flex-wrap gap-1">
                    {[
                      { label: '🎯 類題・練習問題の作成', text: 'この典型解法を使って解くべき実践的な入試良問・練習問題を1問作成し、模範解答を解説してください。' },
                      { label: '📋 記述満点答案の骨格', text: 'この解法を実際の大学入試記述答案で書く場合の、満点答案テンプレート（記述の骨格と減点されない同値条件）を作成してください。' },
                      { label: '⚡ 別解との短所・長所', text: 'この解法と競合する別解（例えば反応式から追う vs 物質量で追う、運動方程式 vs 保存量など）とのメリット・デメリットと計算量を比較してください。' },
                      { label: '🏫 難関大の典型誘導例', text: '難関大（東大・京大等）でこの解法を使わせるために、問題文や小問(1)(2)でどのような偽装や誘導がつくことが多いか教えてください。' },
                    ].map((chip, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => {
                          setFreeCustomPrompt(chip.text);
                          setFormError(null);
                        }}
                        className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 hover:bg-emerald-50 hover:text-emerald-800 hover:border-emerald-200 border border-slate-200 text-slate-700 transition-colors cursor-pointer"
                      >
                        {chip.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Free Textarea */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-slate-500">
                    <span className="font-bold text-slate-800">自由入力プロンプト（AIへの自由な指示・質問）:</span>
                  </div>
                  <textarea
                    value={freeCustomPrompt}
                    onChange={(e) => {
                      setFreeCustomPrompt(e.target.value);
                      setFormError(null);
                    }}
                    placeholder="外部AI（ChatGPT / Claude / AI Studio等）へ自由に送りたい質問・指示を入力してください...&#10;（例: この解法について、旧帝大レベルの演習問題と、別解との計算量比較を教えてください）"
                    rows={3}
                    className="w-full text-xs p-2.5 rounded-lg border border-emerald-200 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all font-sans resize-y"
                  />
                </div>

                {/* Free Prompt Copy Action */}
                <div className="flex items-center justify-between flex-wrap gap-2 pt-1">
                  <p className="text-[10px] text-slate-500 font-sans">
                    💡 手入力プロンプト ＋ 解法辞典本文のみ（＋数式KaTeX表示ルール）がコピーされます。
                  </p>
                  <button
                    type="button"
                    onClick={handleCopyPrompt}
                    className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white rounded-lg text-xs font-black shadow-2xs flex items-center gap-1.5 transition-all cursor-pointer"
                  >
                    {copiedPrompt ? (
                      <>
                        <Check className="w-3.5 h-3.5 stroke-[3] text-emerald-200" />
                        <span>自由プロンプトをコピー完了！</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>自由プロンプトをコピー</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}

            <hr className="border-slate-200/60 my-1" />

            {/* Step 2: Paste AI Response */}
            <div className="space-y-2 pt-1">
              <label className="text-xs font-black text-slate-900 flex items-center gap-1.5">
                <span className="w-4 h-4 rounded-full bg-emerald-600 text-white text-[10px] font-black flex items-center justify-center">2</span>
                <span>外部AIからの返答を貼り付けて保存</span>
              </label>

              {/* AI Service Selector */}
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="text-[11px] font-bold text-slate-600">使用したAI:</span>
                {EXTERNAL_AI_SERVICES.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setSelectedAiService(s.name)}
                    className={`px-2 py-0.5 rounded-md text-[11px] font-bold border transition-colors cursor-pointer ${
                      selectedAiService === s.name
                        ? `${s.badgeBg} ${s.badgeText} ${s.badgeBorder} shadow-2xs font-black`
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {s.name}
                  </button>
                ))}
              </div>

              {/* Response Textarea */}
              <textarea
                value={responseText}
                onChange={(e) => {
                  setResponseText(e.target.value);
                  setFormError(null);
                }}
                placeholder="外部AI（ChatGPT / Claude等）の返答テキストをここにペーストしてください（数式 $...$, $$...$$ は自動で綺麗に整形されます）"
                rows={4}
                className="w-full text-xs p-2.5 rounded-lg border border-slate-200 bg-slate-50/50 text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all font-sans resize-y"
              />

              {formError && (
                <div className="p-2 bg-rose-50 border border-rose-200 rounded-lg text-xs font-bold text-rose-700 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              {/* Save Button */}
              <div className="flex items-center justify-end pt-1">
                <button
                  type="button"
                  onClick={handleSaveExchange}
                  className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white rounded-lg text-xs font-black shadow-2xs flex items-center gap-1.5 transition-all cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Q&Aログとして保存する</span>
                </button>
              </div>
            </div>
          </div>

          {/* 2. Chat Log History Section */}
          {chatHistory.length > 0 && (
            <div className="space-y-3 pt-2">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <div className="flex items-center gap-2">
                  <MessageSquare className="w-4 h-4 text-slate-600" />
                  <span className="text-xs font-extrabold text-slate-800">
                    保存された検証・対話ログ一覧（全{exchangeGroups.length}往復）
                  </span>
                </div>

                {onClearHistory && (
                  <div>
                    {confirmClearAll ? (
                      <div className="flex items-center gap-1.5 text-xs">
                        <span className="text-[11px] text-rose-600 font-bold">全ログを削除？</span>
                        <button
                          type="button"
                          onClick={() => {
                            onClearHistory();
                            setConfirmClearAll(false);
                          }}
                          className="px-2 py-0.5 bg-rose-600 text-white rounded text-[11px] font-bold cursor-pointer"
                        >
                          削除
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmClearAll(false)}
                          className="px-2 py-0.5 bg-slate-200 text-slate-700 rounded text-[11px] font-bold cursor-pointer"
                        >
                          戻る
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmClearAll(true)}
                        className="text-[11px] text-slate-500 hover:text-rose-600 font-bold flex items-center gap-1 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>ログを全消去</span>
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Exchange Cards */}
              <div className="space-y-3">
                {exchangeGroups.map((group) => {
                  return (
                    <div
                      key={group.id}
                      className="bg-slate-50/70 rounded-xl border border-slate-200/80 p-3 sm:p-3.5 space-y-3"
                    >
                      {/* Header Badge */}
                      <div className="flex items-center justify-between text-[11px] text-slate-500 border-b border-slate-200/50 pb-1.5">
                        <div className="flex items-center gap-1.5 font-mono font-bold">
                          <span className="px-1.5 py-0.2 bg-slate-200 text-slate-700 rounded-sm">
                            #{group.exchangeIndex}
                          </span>
                          <span>{group.userMsg?.timestamp || ''}</span>
                        </div>
                      </div>

                      {/* User Question */}
                      {group.userMsg && (
                        <div className="flex gap-2.5 items-start">
                          <div className="w-6 h-6 rounded-full bg-amber-600 text-white flex items-center justify-center shrink-0 text-xs font-black shadow-2xs">
                            <User className="w-3.5 h-3.5" />
                          </div>
                          <div className="flex-1 min-w-0 bg-white rounded-lg p-2.5 border border-amber-100 shadow-2xs">
                            <div className="text-[11px] font-bold text-amber-900 mb-1">
                              あなたからの相談:
                            </div>
                            {editingMessageId === group.userMsg.id ? (
                              <div className="space-y-2">
                                <textarea
                                  value={editingText}
                                  onChange={(e) => setEditingText(e.target.value)}
                                  rows={2}
                                  className="w-full text-xs p-2 rounded border border-slate-300 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                                />
                                <div className="flex justify-end gap-1.5">
                                  <button
                                    type="button"
                                    onClick={handleCancelEdit}
                                    className="px-2 py-0.5 rounded text-xs text-slate-600 hover:bg-slate-100 cursor-pointer"
                                  >
                                    キャンセル
                                  </button>
                                  <button
                                    type="button"
                                    onClick={handleSaveEdit}
                                    className="px-2.5 py-0.5 rounded text-xs bg-amber-600 text-white font-bold cursor-pointer"
                                  >
                                    保存
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div className="text-xs text-slate-800 whitespace-pre-wrap font-sans">
                                {group.userMsg.text}
                              </div>
                            )}

                            {/* User Msg Actions */}
                            {editingMessageId !== group.userMsg.id && (
                              <div className="flex items-center justify-end gap-1.5 mt-1.5 pt-1 border-t border-slate-50 text-[10px] text-slate-500">
                                <button
                                  type="button"
                                  onClick={() => handleCopyMessage(group.userMsg!.id, group.userMsg!.text)}
                                  className="hover:text-slate-700 flex items-center gap-0.5 cursor-pointer"
                                >
                                  {copiedMessageId === group.userMsg.id ? (
                                    <>
                                      <Check className="w-3 h-3 text-emerald-600" />
                                      <span className="text-emerald-600 font-bold">コピー済</span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="w-3 h-3" />
                                      <span>コピー</span>
                                    </>
                                  )}
                                </button>
                                <span>・</span>
                                <button
                                  type="button"
                                  onClick={() => handleStartEdit(group.userMsg!)}
                                  className="hover:text-amber-700 flex items-center gap-0.5 cursor-pointer"
                                >
                                  <Edit2 className="w-3 h-3" />
                                  <span>編集</span>
                                </button>
                                <span>・</span>
                                {confirmDeleteId === group.userMsg.id ? (
                                  <span className="flex items-center gap-1 text-rose-600 font-bold">
                                    <span>削除?</span>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        onDeleteMessage(group.userMsg!.id);
                                        setConfirmDeleteId(null);
                                      }}
                                      className="underline hover:text-rose-800 cursor-pointer"
                                    >
                                      はい
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteId(null)}
                                      className="hover:text-slate-600 cursor-pointer"
                                    >
                                      いいえ
                                    </button>
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(group.userMsg!.id)}
                                    className="hover:text-rose-600 flex items-center gap-0.5 cursor-pointer"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                    <span>削除</span>
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      )}

                      {/* Model Response */}
                      {group.modelMsg && (
                        <div className="flex gap-2.5 items-start">
                          <div className="w-6 h-6 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0 text-xs font-black shadow-2xs">
                            <Bot className="w-3.5 h-3.5" />
                          </div>
                          <div className="flex-1 min-w-0 bg-white rounded-lg p-2.5 sm:p-3 border border-emerald-100 shadow-2xs">
                            <div className="flex items-center justify-between text-[11px] font-bold text-emerald-900 mb-1.5 pb-1 border-b border-emerald-50">
                              <span className="flex items-center gap-1">
                                <Sparkles className="w-3 h-3 text-emerald-600" />
                                <span>{group.modelMsg.aiModelName || '外部AI'} の返答:</span>
                              </span>
                            </div>

                            {editingMessageId === group.modelMsg.id ? (
                              <div className="space-y-2">
                                <textarea
                                  value={editingText}
                                  onChange={(e) => setEditingText(e.target.value)}
                                  rows={5}
                                  className="w-full text-xs p-2 rounded border border-slate-300 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 font-sans"
                                />
                                <div className="flex justify-end gap-1.5">
                                  <button
                                    type="button"
                                    onClick={handleCancelEdit}
                                    className="px-2 py-0.5 rounded text-xs text-slate-600 hover:bg-slate-100 cursor-pointer"
                                  >
                                    キャンセル
                                  </button>
                                  <button
                                    type="button"
                                    onClick={handleSaveEdit}
                                    className="px-2.5 py-0.5 rounded text-xs bg-emerald-600 text-white font-bold cursor-pointer"
                                  >
                                    保存
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div className="text-xs text-slate-800 leading-relaxed overflow-x-auto">
                                <RenderMarkdown text={group.modelMsg.text} />
                              </div>
                            )}

                            {/* Model Msg Actions */}
                            {editingMessageId !== group.modelMsg.id && (
                              <div className="flex items-center justify-end gap-1.5 mt-2 pt-1 border-t border-slate-50 text-[10px] text-slate-500">
                                <button
                                  type="button"
                                  onClick={() => handleCopyMessage(group.modelMsg!.id, group.modelMsg!.text)}
                                  className="hover:text-slate-700 flex items-center gap-0.5 cursor-pointer"
                                >
                                  {copiedMessageId === group.modelMsg.id ? (
                                    <>
                                      <Check className="w-3 h-3 text-emerald-600" />
                                      <span className="text-emerald-600 font-bold">コピー済</span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="w-3 h-3" />
                                      <span>コピー</span>
                                    </>
                                  )}
                                </button>
                                <span>・</span>
                                <button
                                  type="button"
                                  onClick={() => handleStartEdit(group.modelMsg!)}
                                  className="hover:text-emerald-700 flex items-center gap-0.5 cursor-pointer"
                                >
                                  <Edit2 className="w-3 h-3" />
                                  <span>編集</span>
                                </button>
                                <span>・</span>
                                {confirmDeleteId === group.modelMsg.id ? (
                                  <span className="flex items-center gap-1 text-rose-600 font-bold">
                                    <span>削除?</span>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        onDeleteMessage(group.modelMsg!.id);
                                        setConfirmDeleteId(null);
                                      }}
                                      className="underline hover:text-rose-800 cursor-pointer"
                                    >
                                      はい
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteId(null)}
                                      className="hover:text-slate-600 cursor-pointer"
                                    >
                                      いいえ
                                    </button>
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(group.modelMsg!.id)}
                                    className="hover:text-rose-600 flex items-center gap-0.5 cursor-pointer"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                    <span>削除</span>
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

        </div>
      )}
    </div>
  );
}
