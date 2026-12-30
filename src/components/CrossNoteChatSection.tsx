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
  Paperclip, 
  X, 
  AlertTriangle, 
  ChevronDown, 
  ChevronRight, 
  BookOpen, 
  ExternalLink,
  MessageSquare,
  Maximize2
} from 'lucide-react';
import { ChatMessage, FilePayload, CrossProblemNote, MathProblem } from '../types';
import { RenderMarkdown, normalizeMathDelimiters } from '../lib/math';
import { compressAndResizeImage } from '../lib/imageUtils';
import { copyToClipboard } from '../lib/selectionQuoteUtils';
import { 
  CROSS_NOTE_QUESTION_TEMPLATES, 
  generateCrossNoteAiPrompt, 
  generateFreeCustomCrossNotePrompt,
  EXTERNAL_AI_SERVICES 
} from '../lib/externalAiChatUtils';

export interface CrossNoteChatSectionProps {
  note: CrossProblemNote;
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
  onOpenLightbox: (data: string, title: string) => void;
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

export function CrossNoteChatSection({
  note,
  relatedProblems = [],
  onAddExchange,
  onDeleteMessage,
  onEditMessage,
  onClearHistory,
  onOpenLightbox,
  defaultOpen = true,
}: CrossNoteChatSectionProps) {
  const [isOpen, setIsOpen] = useState(defaultOpen);
  const [promptMode, setPromptMode] = useState<'template' | 'free'>('template');
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('triggers');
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

  const fileInputRef = useRef<HTMLInputElement>(null);

  const chatHistory = note.chatHistory || [];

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
    const matched = CROSS_NOTE_QUESTION_TEMPLATES.find((t) => t.id === templateId);
    if (matched) {
      setQuestionText(matched.defaultQuestion);
      setFormError(null);
    }
  };

  // Generate and copy prompt for external AI
  const handleCopyPrompt = async () => {
    let fullPrompt = '';

    if (promptMode === 'free') {
      fullPrompt = generateFreeCustomCrossNotePrompt({
        note,
        customPrompt: freeCustomPrompt,
      });
    } else {
      const effectiveQuestion = questionText.trim() || 
        CROSS_NOTE_QUESTION_TEMPLATES.find(t => t.id === selectedTemplateId)?.defaultQuestion || 
        'この経験則について、想起トリガーや落とし穴、撤退基準、他分野への転用を教えてください。';

      fullPrompt = generateCrossNoteAiPrompt({
        note,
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
         CROSS_NOTE_QUESTION_TEMPLATES.find(t => t.id === selectedTemplateId)?.defaultQuestion || 
         '（経験則についての相談）');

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

  // Start edit
  const handleStartEdit = (chat: ChatMessage) => {
    setEditingMessageId(chat.id);
    setEditingText(chat.text);
  };

  // Save edit
  const handleSaveEdit = (id: string) => {
    if (editingText.trim()) {
      onEditMessage(id, normalizeMathDelimiters(editingText.trim()));
    }
    setEditingMessageId(null);
    setEditingText('');
  };

  // Model badge helper
  const getModelBadge = (modelName?: string) => {
    if (!modelName) return null;
    const matched = EXTERNAL_AI_SERVICES.find((s) => s.name.toLowerCase() === modelName.toLowerCase());
    const bg = matched ? matched.badgeBg : 'bg-slate-100';
    const text = matched ? matched.badgeText : 'text-slate-800';
    const border = matched ? matched.badgeBorder : 'border-slate-200';

    return (
      <span className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full border ${bg} ${text} ${border}`}>
        <Bot className="w-3 h-3" />
        {modelName}の返答
      </span>
    );
  };

  const exchanges = groupChatHistoryIntoExchanges(chatHistory);

  return (
    <div className="border border-slate-200 rounded-xl overflow-hidden bg-white shadow-2xs">
      {/* Accordion Toggle Header */}
      <div className="w-full px-3.5 py-2.5 bg-gradient-to-r from-blue-50/70 via-indigo-50/40 to-white flex items-center justify-between gap-2 border-b border-slate-200/80">
        <button
          type="button"
          onClick={() => setIsOpen(!isOpen)}
          className="flex-1 flex items-center justify-between text-left cursor-pointer"
        >
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 rounded-lg bg-blue-600 text-white flex items-center justify-center shrink-0 shadow-2xs">
              <MessageSquare className="w-3.5 h-3.5" />
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs sm:text-sm font-black text-slate-900">
                外部AIと磨くQ&A・例外検証ログ
              </span>
              <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full border ${
                chatHistory.length > 0 
                  ? 'bg-blue-100 text-blue-800 border-blue-200' 
                  : 'bg-slate-100 text-slate-500 border-slate-200'
              }`}>
                {exchanges.length}件のQ&A
              </span>
            </div>
          </div>
          <div className="flex items-center gap-1 text-slate-500">
            {isOpen ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
          </div>
        </button>
      </div>

      {isOpen && (
        <div className="p-3.5 sm:p-4 space-y-4 bg-slate-50/30">
          
          {/* ================= Step 1 & 2: Recording / Prompt Generation Card ================= */}
          <div className="bg-white rounded-xl border border-blue-200/80 p-3.5 sm:p-4 shadow-2xs space-y-3.5">
            
            {/* Header / Intro */}
            <div className="flex items-center justify-between flex-wrap gap-2 pb-2 border-b border-slate-100">
              <label className="text-xs font-black text-slate-900 flex items-center gap-1.5">
                <span className="w-4 h-4 rounded-full bg-blue-600 text-white text-[10px] font-black flex items-center justify-center">1</span>
                <span>外部AI（ChatGPT / Claude / Gemini）へ質問プロンプトを作成</span>
              </label>
            </div>

            {/* Mode Switcher: 定石テンプレート vs 自由入力（手入力＋ノートのみ） */}
            <div className="flex items-center justify-between flex-wrap gap-2 pb-1 border-b border-slate-100">
              <div className="flex items-center bg-slate-100 p-0.5 rounded-lg text-xs font-bold">
                <button
                  type="button"
                  onClick={() => setPromptMode('template')}
                  className={`px-2.5 py-1 rounded-md transition-all flex items-center gap-1.5 cursor-pointer ${
                    promptMode === 'template'
                      ? 'bg-white text-blue-700 shadow-2xs font-black'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5 text-blue-600" />
                  <span>🎯 思考定石・If-Then検証</span>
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
                  <span>✍️ 自由入力（手入力＋ノートのみ）</span>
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
                    className="px-1.5 py-0.5 rounded text-[10px] font-bold text-blue-600 hover:text-blue-800 hover:bg-blue-50 border border-blue-100 transition-colors inline-flex items-center gap-0.5"
                  >
                    <span>{service.name}</span>
                    <ExternalLink className="w-2.5 h-2.5" />
                  </a>
                ))}
              </div>
            </div>

            {promptMode === 'template' ? (
              <>
                {/* Template Chips for Cross-Problem Notes */}
                <div className="space-y-1.5">
                  <div className="text-[11px] font-extrabold text-slate-700">
                    ワンタップで思考検証テーマを選択:
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {CROSS_NOTE_QUESTION_TEMPLATES.map((tpl) => {
                      const isSelected = selectedTemplateId === tpl.id;
                      return (
                        <button
                          key={tpl.id}
                          type="button"
                          onClick={() => handleSelectTemplate(tpl.id)}
                          className={`p-2 rounded-lg border text-left transition-all cursor-pointer flex flex-col gap-0.5 ${
                            isSelected
                              ? 'bg-blue-50 border-blue-300 text-blue-950 ring-1 ring-blue-300/60 shadow-2xs'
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
                    placeholder={CROSS_NOTE_QUESTION_TEMPLATES.find(t => t.id === selectedTemplateId)?.defaultQuestion || 'AIに相談したい内容を入力してください...'}
                    rows={2}
                    className="w-full text-xs p-2.5 rounded-lg border border-slate-200 bg-slate-50/50 text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-sans resize-y"
                  />
                </div>

                {/* Step 1 Action: Copy Prompt Button */}
                <div className="flex items-center justify-between flex-wrap gap-2 pt-1">
                  <p className="text-[10px] text-slate-500 font-sans">
                    💡 この経験則タイトル、教訓本文、関連問題リスト、KaTeX数式指示が最適化されて添付されます。
                  </p>
                  <button
                    type="button"
                    onClick={handleCopyPrompt}
                    className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 active:scale-95 text-white rounded-lg text-xs font-black shadow-2xs flex items-center gap-1.5 transition-all cursor-pointer"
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
                    <span>手入力プロンプト ＋ この経験則ノート本文だけをシンプルに送信</span>
                  </div>
                  <p className="text-[10px] text-emerald-800 font-sans leading-relaxed">
                    余計な関連問題リストや定型フォーマットは除外され、<strong>「あなたの自由な手入力プロンプト」</strong>と<strong>「この経験則ノートのタイトル・本文」</strong>だけが外部AIに送られます。
                  </p>
                </div>

                {/* Inspiration Quick Chips */}
                <div className="space-y-1">
                  <span className="text-[10px] font-bold text-slate-500">ワンタップで定型リクエストをセット:</span>
                  <div className="flex flex-wrap gap-1">
                    {[
                      { label: '🎯 練習用問題の作問', text: 'この経験則（思考の型）を使って解くべき実践的な良問・練習問題を1問作成し、解説してください。' },
                      { label: '📌 1行スローガン要約', text: 'この経験則を、入試本番で一瞬で想起できるキャッチーな「1行の標語・スローガン」に要約してください。' },
                      { label: '❓ 思考を深める逆質問', text: 'この経験則をさらに鋭く洗練させるために、私が考えるべき「鋭い問いかけや疑問点」を3つ投げかけてください。' },
                      { label: '🔬 数学的背景・根拠', text: 'この思考ルールの根底にある数学的な背景や定理、なぜこれでうまくいくのかの論理的根拠を教えてください。' },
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
                    placeholder="外部AI（ChatGPT / Claude / AI Studio等）へ自由に送りたい質問・指示を入力してください...&#10;（例: この経験則を北大理系レベルの問題に適用するとしたら、どのような誘導がつきますか？）"
                    rows={3}
                    className="w-full text-xs p-2.5 rounded-lg border border-emerald-200 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all font-sans resize-y"
                  />
                </div>

                {/* Free Prompt Copy Action */}
                <div className="flex items-center justify-between flex-wrap gap-2 pt-1">
                  <p className="text-[10px] text-slate-500 font-sans">
                    💡 手入力プロンプト ＋ 経験則ノート本文のみ（＋数式KaTeX表示ルール）がコピーされます。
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

            <hr className="border-slate-100 my-1" />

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

          {/* ================= Q&A Exchange History List ================= */}
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs text-slate-600 font-extrabold px-1">
              <span>蓄積されたQ&Aログ ({exchanges.length}件)</span>
              {exchanges.length > 0 && onClearHistory && (
                <div>
                  {confirmClearAll ? (
                    <div className="flex items-center gap-1.5 p-1 bg-rose-50 border border-rose-200 rounded-lg text-[11px] text-rose-800">
                      <span>全Q&Aログを消去？</span>
                      <button
                        type="button"
                        onClick={() => {
                          onClearHistory();
                          setConfirmClearAll(false);
                        }}
                        className="px-2 py-0.5 bg-rose-600 text-white rounded font-bold"
                      >
                        消去
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClearAll(false)}
                        className="px-1.5 py-0.5 bg-white border border-slate-200 rounded"
                      >
                        戻る
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmClearAll(true)}
                      className="text-[11px] font-bold text-slate-500 hover:text-rose-600 transition-colors"
                    >
                      全ログ消去
                    </button>
                  )}
                </div>
              )}
            </div>

            {exchanges.length === 0 ? (
              <div className="text-center py-8 px-4 bg-white rounded-xl border border-dashed border-slate-200 space-y-1.5">
                <BookOpen className="w-8 h-8 text-slate-300 mx-auto stroke-1" />
                <p className="text-xs font-bold text-slate-700">まだ外部AIとの質疑応答ログはありません</p>
                <p className="text-[11px] text-slate-500 max-w-sm mx-auto font-sans leading-relaxed">
                  上のフォームから例外の指摘やブラッシュアップの質問プロンプトを作成し、回答を貼り付けるとここに蓄積されます。
                </p>
              </div>
            ) : (
              exchanges.map((exchange) => (
                <div
                  key={exchange.id}
                  className="bg-white rounded-xl border border-slate-200/90 shadow-2xs overflow-hidden"
                >
                  {/* Exchange Header */}
                  <div className="px-3.5 py-1.5 bg-slate-100/90 border-b border-slate-200 flex items-center justify-between flex-wrap gap-2">
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-black bg-blue-600 text-white shadow-2xs">
                        Q&A #{exchange.exchangeIndex}
                      </span>
                      {exchange.modelMsg && getModelBadge(exchange.modelMsg.aiModelName)}
                      <span className="text-[10px] text-slate-500 font-mono">
                        {exchange.userMsg?.timestamp || exchange.modelMsg?.timestamp}
                      </span>
                    </div>

                    {/* Batch delete for whole exchange */}
                    {exchange.userMsg && exchange.modelMsg && (
                      <div>
                        {confirmDeleteId === `exchange_${exchange.id}` ? (
                          <div className="flex items-center gap-1.5 p-1 bg-rose-50 border border-rose-200 rounded-lg text-[11px] text-rose-800">
                            <span className="font-bold">このQ&Aセットを削除？</span>
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteMessage(exchange.userMsg!.id);
                                onDeleteMessage(exchange.modelMsg!.id);
                                setConfirmDeleteId(null);
                              }}
                              className="px-2 py-0.5 bg-rose-600 text-white font-bold rounded"
                            >
                              削除
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-1.5 py-0.5 bg-white text-slate-600 rounded border border-slate-200"
                            >
                              キャンセル
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(`exchange_${exchange.id}`)}
                            className="text-[11px] font-bold text-slate-500 hover:text-rose-600 px-1.5 py-0.5 rounded hover:bg-rose-50 flex items-center gap-1 transition-colors cursor-pointer"
                            title="このQ&Aセットを一括削除"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>Q&Aを一括削除</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {/* User Question */}
                  {exchange.userMsg && (
                    <div className="p-3.5 bg-gradient-to-r from-blue-50/60 via-indigo-50/30 to-blue-50/60 border-b border-blue-100">
                      <div className="flex items-center justify-between flex-wrap gap-2 mb-1.5">
                        <span className="text-xs font-black text-blue-900 flex items-center gap-1.5">
                          <User className="w-3.5 h-3.5 text-blue-600" />
                          <span>あなたの質問・相談</span>
                        </span>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleCopyMessage(exchange.userMsg!.id, exchange.userMsg!.text)}
                            className="px-2 py-0.5 text-[10px] font-bold text-slate-500 hover:text-blue-700 bg-white border border-slate-200 rounded transition-colors flex items-center gap-1"
                          >
                            {copiedMessageId === exchange.userMsg.id ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                            <span>{copiedMessageId === exchange.userMsg.id ? 'コピー済' : 'コピー'}</span>
                          </button>

                          {editingMessageId !== exchange.userMsg.id && (
                            <button
                              type="button"
                              onClick={() => handleStartEdit(exchange.userMsg!)}
                              className="px-2 py-0.5 text-[10px] font-bold text-slate-500 hover:text-slate-800 bg-white border border-slate-200 rounded transition-colors flex items-center gap-1"
                            >
                              <Edit2 className="w-3 h-3" />
                              <span>編集</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(exchange.userMsg!.id)}
                            className="p-1 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded transition-colors"
                            title="質問を削除" aria-label="質問を削除"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>

                      {confirmDeleteId === exchange.userMsg.id && (
                        <div className="mb-2 p-2 bg-rose-50 border border-rose-200 rounded-lg flex items-center justify-between gap-2 text-xs text-rose-800">
                          <span className="font-bold">この質問を削除しますか？</span>
                          <div className="flex gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteMessage(exchange.userMsg!.id);
                                setConfirmDeleteId(null);
                              }}
                              className="px-2 py-0.5 bg-rose-600 text-white font-bold rounded"
                            >
                              削除
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-0.5 bg-white border border-slate-200 rounded"
                            >
                              戻る
                            </button>
                          </div>
                        </div>
                      )}



                      {editingMessageId === exchange.userMsg.id ? (
                        <div className="space-y-1.5">
                          <textarea
                            value={editingText}
                            onChange={(e) => setEditingText(e.target.value)}
                            rows={3}
                            className="w-full text-xs p-2 rounded border border-slate-300 text-slate-900 bg-white"
                          />
                          <div className="flex justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => setEditingMessageId(null)}
                              className="px-2 py-0.5 text-xs text-slate-600 rounded hover:bg-slate-100"
                            >
                              キャンセル
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSaveEdit(exchange.userMsg!.id)}
                              className="px-2.5 py-0.5 text-xs font-bold bg-blue-600 text-white rounded"
                            >
                              保存
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="text-xs sm:text-sm text-slate-900 font-medium leading-relaxed">
                          <RenderMarkdown text={exchange.userMsg.text} />
                        </div>
                      )}
                    </div>
                  )}

                  {/* AI Response */}
                  {exchange.modelMsg && (
                    <div className="p-3.5 sm:p-4 bg-white">
                      <div className="flex items-center justify-between flex-wrap gap-2 mb-2">
                        <span className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                          <Bot className="w-3.5 h-3.5 text-emerald-600" />
                          <span>{exchange.modelMsg.aiModelName || '外部AI'} の回答・アドバイス</span>
                        </span>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleCopyMessage(exchange.modelMsg!.id, exchange.modelMsg!.text)}
                            className="px-2 py-0.5 text-[10px] font-bold text-slate-500 hover:text-blue-700 bg-white border border-slate-200 rounded transition-colors flex items-center gap-1"
                          >
                            {copiedMessageId === exchange.modelMsg.id ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                            <span>{copiedMessageId === exchange.modelMsg.id ? 'コピー済' : 'コピー'}</span>
                          </button>

                          {editingMessageId !== exchange.modelMsg.id && (
                            <button
                              type="button"
                              onClick={() => handleStartEdit(exchange.modelMsg!)}
                              className="px-2 py-0.5 text-[10px] font-bold text-slate-500 hover:text-slate-800 bg-white border border-slate-200 rounded transition-colors flex items-center gap-1"
                            >
                              <Edit2 className="w-3 h-3" />
                              <span>編集</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(exchange.modelMsg!.id)}
                            className="p-1 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded transition-colors"
                            title="返答を削除" aria-label="返答を削除"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>

                      {confirmDeleteId === exchange.modelMsg.id && (
                        <div className="mb-2 p-2 bg-rose-50 border border-rose-200 rounded-lg flex items-center justify-between gap-2 text-xs text-rose-800">
                          <span className="font-bold">この返答を削除しますか？</span>
                          <div className="flex gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteMessage(exchange.modelMsg!.id);
                                setConfirmDeleteId(null);
                              }}
                              className="px-2 py-0.5 bg-rose-600 text-white font-bold rounded"
                            >
                              削除
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-0.5 bg-white border border-slate-200 rounded"
                            >
                              戻る
                            </button>
                          </div>
                        </div>
                      )}

                      {editingMessageId === exchange.modelMsg.id ? (
                        <div className="space-y-1.5">
                          <textarea
                            value={editingText}
                            onChange={(e) => setEditingText(e.target.value)}
                            rows={6}
                            className="w-full text-xs p-2 rounded border border-slate-300 text-slate-900 bg-white font-mono"
                          />
                          <div className="flex justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => setEditingMessageId(null)}
                              className="px-2 py-0.5 text-xs text-slate-600 rounded hover:bg-slate-100"
                            >
                              キャンセル
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSaveEdit(exchange.modelMsg!.id)}
                              className="px-2.5 py-0.5 text-xs font-bold bg-blue-600 text-white rounded"
                            >
                              保存
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="text-xs sm:text-sm text-slate-900 leading-relaxed font-sans overflow-x-auto">
                          <RenderMarkdown text={exchange.modelMsg.text} />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
