/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect } from 'react';
import PixelIcon from './PixelIcon';
import { createPortal } from 'react-dom';
import { 
  Paperclip, 
  X, 
  Maximize2, 
  Minimize2, 
  Sparkles, 
  Copy, 
  Check, 
  Bot, 
  User, 
  Trash2, 
  Edit2, 
  Save, 
  FileQuestion, 
  BookOpen, 
  HelpCircle,
  AlertTriangle,
  Lightbulb,
  CheckCircle2,
  Compass,
  ChevronRight,
  ChevronUp
} from 'lucide-react';
import { ChatMessage, FilePayload, MathProblem } from '../types';
import { RenderMarkdown, normalizeMathDelimiters } from '../lib/math';
import { compressAndResizeImage } from '../lib/imageUtils';
import { chatExchangeTitle } from '../lib/chatExchangeTitle';
import { copyToClipboard, getSelectedMarkdownWithMath } from '../lib/selectionQuoteUtils';
import { 
  generateExternalAiQuestionPrompt, 
  EXTERNAL_AI_SERVICES,
  formatQuoteBlocks,
  markQuoteInText,
  QuestionIntent
} from '../lib/externalAiChatUtils';

export interface ChatSectionProps {
  chatHistory: ChatMessage[];
  problem?: MathProblem | null;
  questionQuotes?: string[];
  onAddQuestionQuote?: (quote: string) => void;
  onRemoveQuestionQuote?: (index: number) => void;
  onClearQuestionQuotes?: () => void;
  onAddExternalExchange?: (
    question: string,
    aiResponse: string,
    aiModelName?: string,
    attachedFile?: FilePayload | null,
    questionType?: QuestionIntent
  ) => void;
  onDeleteMessage?: (messageId: string) => void;
  onEditMessage?: (messageId: string, newText: string) => void;
  onClearHistory?: () => void;
  onOpenLightbox?: (data: string, title: string) => void;
  problemTitle?: string;
}

const ALTERNATIVE_CHIPS = [
  { icon: 'metaRules', label: '図・図表からのアプローチ', text: '本解説とは異なる図・図表から読むアプローチによる別解はありますか？発想の糸口から教えてください。' },
  { label: '⚡ 計算量を減らす別解', text: '現在の解説よりも計算ステップを短縮できる、本番で計算ミスが起きにくい別解を教えてください。' },
  { icon: 'search', label: '図・保存量の導入', text: '図への書き込みや保存量（または反応式・物質量の表）を導入して解く別解は可能でしょうか？完答までの流れを解説してください。' },
  { icon: 'solutionDict', label: '別分野の法則・考え方', text: '別分野の法則や考え方（保存量、対照実験、図表の読み順など）を活用した別解があれば教えてください。' },
  { icon: 'examSet', label: '初見で思いつきやすい別解', text: '試験本番で最も思いつきやすく、汎用性が高い標準的な別解アプローチを提示してください。' },
];

const MY_ALTERNATIVE_CHIPS = [
  { icon: 'search', label: 'この方針で解き切れますか？', text: '解説とは違って〇〇という方針で解こうと考えたのですが、この方針で最後まで解き切ることはできますか？' },
  { label: '⚠️ 論理の穴や落とし穴の指摘', text: 'この別解アイデアで進める場合、論理の飛躍や同値性の崩れ、見落としやすい落とし穴はありますか？' },
  { label: '⚖️ 本解説との比較', text: '本解説の解法と私の考えた方針を比べた場合、どちらが入試本番で推奨されますか？' },
];

interface ExchangeGroup {
  id: string;
  exchangeIndex: number;
  userMsg?: ChatMessage;
  modelMsg?: ChatMessage;
  extraMessages?: ChatMessage[];
}

/**
 * Groups chat messages into structured Q&A exchanges so questions and their corresponding replies
 * are grouped together without layout breaking or width overflows.
 */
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

export default function ChatSection({
  chatHistory,
  problem,
  questionQuotes,
  onAddQuestionQuote,
  onRemoveQuestionQuote,
  onClearQuestionQuotes,
  onAddExternalExchange,
  onDeleteMessage,
  onEditMessage,
  onClearHistory,
  onOpenLightbox,
  problemTitle,
}: ChatSectionProps) {
  const quotes = questionQuotes ?? [];
  const hasQuotes = quotes.length > 0;
  // External AI Recording State
  const [externalQuestion, setExternalQuestion] = useState('');
  const [externalResponse, setExternalResponse] = useState('');
  const [selectedAiService, setSelectedAiService] = useState<string>('ChatGPT');
  const [questionIntent, setQuestionIntent] = useState<QuestionIntent>('doubt');
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const promptCopyTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Fullscreen expansion state
  const [isExpanded, setIsExpanded] = useState(false);

  // Editing state for existing message
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');

  // Copied message state
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null);
  const messageCopyTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // In-app deletion confirmations (safe in iframes, no window.confirm)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  // Form validation error
  const [formError, setFormError] = useState<string | null>(null);

  // 質疑応答の折りたたみ（v361）: 最初は全部閉じて、君の質問だけを
  // タイトルのように見せる（引用・返答は畳む）。開閉は表示だけの状態で
  // 保存・同期しない。問題を替えたら閉じた状態に戻す。
  const [openExchangeIds, setOpenExchangeIds] = useState<Set<string>>(new Set());
  // 質問フォームの折りたたみ（v362）: 最初は「外部AIに質問する」の1行だけ。
  // 疑問箇所を選んで来た時は自動で開く。書きかけは畳んでも消えない。
  const [isFormOpen, setIsFormOpen] = useState(false);
  const openProblemIdRef = useRef<string | null>(problem?.id ?? null);
  useEffect(() => {
    const pid = problem?.id ?? null;
    if (openProblemIdRef.current !== pid) {
      openProblemIdRef.current = pid;
      setOpenExchangeIds(new Set());
      setIsFormOpen(false);
    }
  }, [problem?.id]);
  const prevQuotesLenRef = useRef(quotes.length);
  useEffect(() => {
    if (quotes.length > prevQuotesLenRef.current) setIsFormOpen(true);
    prevQuotesLenRef.current = quotes.length;
  }, [quotes.length]);

  const toggleExchange = (exchangeId: string, cardEl: HTMLElement | null) => {
    const isOpen = openExchangeIds.has(exchangeId);
    setOpenExchangeIds((prev) => {
      const next = new Set(prev);
      if (next.has(exchangeId)) next.delete(exchangeId);
      else next.add(exchangeId);
      return next;
    });
    // 閉じる時は、読んでいた場所から離れないよう、そのセットの題へ戻す
    // （題が画面内にある時は動かさない）。
    if (isOpen && cardEl) {
      const top = cardEl.getBoundingClientRect().top;
      if (top < 84) {
        requestAnimationFrame(() => {
          cardEl.style.scrollMarginTop = '84px';
          cardEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
      }
    }
  };

  const fileInputRef = useRef<HTMLInputElement>(null);
  const expandedFileInputRef = useRef<HTMLInputElement>(null);
  const expandedScrollRef = useRef<HTMLDivElement>(null);

  // 質疑応答欄のスクロールは、ページ全体を動かさない（v244）。
  // 以前は開いた時に最新の質疑応答まで scrollIntoView していたため、
  // 質疑応答がある問題だけ解説の一番下へ飛んでいた。
  // 問題を開いた時・切り替えた時は動かさず、同じ問題で質疑応答を
  // 新しく追加した時だけ、拡大表示の欄の中を最新へ送る。
  // 通常表示には欄内スクロールが無いので、ページは動かさない。
  const scrollExpandedToBottom = (behavior: ScrollBehavior = 'smooth') => {
    const el = expandedScrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior });
  };

  const prevChatRef = useRef<{ problemId: string | null; length: number } | null>(null);
  useEffect(() => {
    const problemId = problem?.id ?? null;
    const prev = prevChatRef.current;
    prevChatRef.current = { problemId, length: chatHistory.length };
    if (prev && prev.problemId === problemId && chatHistory.length > prev.length) {
      scrollExpandedToBottom('smooth');
    }
  }, [chatHistory.length, problem?.id]);

  useEffect(() => {
    if (!isExpanded) return;
    const timer = setTimeout(() => {
      scrollExpandedToBottom('auto');
    }, 60);
    return () => clearTimeout(timer);
  }, [isExpanded]);

  useEffect(() => {
    if (!isExpanded) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsExpanded(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isExpanded]);

  useEffect(() => {
    return () => {
      if (promptCopyTimeoutRef.current) clearTimeout(promptCopyTimeoutRef.current);
      if (messageCopyTimeoutRef.current) clearTimeout(messageCopyTimeoutRef.current);
    };
  }, []);

  // Capture whatever is currently selected on the page
  const handleCaptureSelection = () => {
    const { text } = getSelectedMarkdownWithMath();
    if (text && text.trim()) {
      if (onAddQuestionQuote) {
        onAddQuestionQuote(text.trim());
      }
      setFormError(null);
      window.getSelection()?.removeAllRanges();
    } else {
      setFormError('解説や問題文のわからない数式・文章を指でなぞって選んでからタップしてください。');
    }
  };

  // Generate & copy question prompt for external AI
  const handleCopyExternalPrompt = async () => {
    if (!problem) return;
    let defaultQ = '';
    if (questionIntent === 'alternative_solution') {
      defaultQ = hasQuotes
        ? '選択したこの箇所とは異なる別解（別のアプローチ・別解法）があれば、発想の糸口から完答まで詳しく教えてください。本解説とのメリット・デメリットの比較もお願いします。'
        : '現在手元にある解説に記載されていない別解（別のアプローチ・別解法）があれば、発想の糸口から完答まで詳しく教えてください。本解説との比較もお願いします。';
    } else if (questionIntent === 'my_alternative_solution') {
      defaultQ = '解説とは異なる自分の方針（別解アイデア）が理科として正しく成立するかを検証・添削してください。';
    } else {
      defaultQ = hasQuotes
        ? 'この選択箇所について、式変形の理由や背景、注意すべき点、考え方を分かりやすく教えてください。'
        : 'この問題の解説について式変形や解法の背景をより詳しく教えてください。';
    }

    const questionText = externalQuestion.trim() || defaultQ;
    const fullPrompt = generateExternalAiQuestionPrompt({
      problem,
      question: questionText,
      quotes: hasQuotes ? quotes : undefined,
      intent: questionIntent,
    });

    const success = await copyToClipboard(fullPrompt);
    if (success) {
      if (promptCopyTimeoutRef.current) clearTimeout(promptCopyTimeoutRef.current);
      setCopiedPrompt(true);
      promptCopyTimeoutRef.current = setTimeout(() => setCopiedPrompt(false), 2500);
    }
  };

  // Save external AI exchange into problem chat history
  const handleSaveExternalExchange = () => {
    const questionText = externalQuestion.trim();
    const responseText = externalResponse.trim();

    if (!responseText) {
      setFormError('外部AIからの返答テキストを貼り付けてください。');
      return;
    }

    setFormError(null);

    let prefix = '';
    if (questionIntent === 'alternative_solution') {
      prefix = '【別解リクエスト】\n';
    } else if (questionIntent === 'my_alternative_solution') {
      prefix = '【自分の別解検証】\n';
    }

    let defaultText = '（解説についての質問）';
    if (questionIntent === 'alternative_solution') defaultText = '解説にない別解の提示と解説';
    if (questionIntent === 'my_alternative_solution') defaultText = '自分の別解アイデアの検証・添削';

    const quoteBlocks = formatQuoteBlocks(quotes);
    const finalQuestionText = quoteBlocks
      ? `${prefix}${quoteBlocks}\n\n【質問】\n${questionText || defaultText}`
      : `${prefix}${questionText || defaultText}`;

    // Normalize LaTeX formula delimiters so formulas appear crystal clear in the viewer
    const cleanedResponse = normalizeMathDelimiters(responseText);

    if (onAddExternalExchange) {
      onAddExternalExchange(
        finalQuestionText,
        cleanedResponse,
        selectedAiService,
        null,
        questionIntent
      );
    }

    // Reset inputs
    setExternalQuestion('');
    setExternalResponse('');
    onClearQuestionQuotes?.();
    // 保存したら畳んで、保存した題がすぐ見える形にする（v362）
    setIsFormOpen(false);
  };

  // Copy individual message text
  const handleCopyMessage = async (id: string, text: string) => {
    const ok = await copyToClipboard(text);
    if (ok) {
      if (messageCopyTimeoutRef.current) clearTimeout(messageCopyTimeoutRef.current);
      setCopiedMessageId(id);
      messageCopyTimeoutRef.current = setTimeout(() => setCopiedMessageId(null), 2000);
    }
  };

  // Start editing a message
  const handleStartEdit = (chat: ChatMessage) => {
    setEditingMessageId(chat.id);
    setEditingText(chat.text);
  };

  // Save edited message
  const handleSaveEdit = (id: string) => {
    if (onEditMessage && editingText.trim()) {
      onEditMessage(id, normalizeMathDelimiters(editingText.trim()));
    }
    setEditingMessageId(null);
    setEditingText('');
  };

  // Helper for model badge
  const getModelBadge = (modelName?: string) => {
    if (!modelName) return null;
    const matched = EXTERNAL_AI_SERVICES.find(s => s.name.toLowerCase() === modelName.toLowerCase());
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

  // Helper to parse question text into doubt location and user question with KaTeX math
  const renderUserQuestionContent = (rawText: string, questionType?: string) => {
    let cleanText = rawText;
    let badgeType: 'doubt' | 'alternative_solution' | 'my_alternative_solution' | null = 
      (questionType as any) || null;

    if (cleanText.startsWith('【別解リクエスト】\n')) {
      badgeType = 'alternative_solution';
      cleanText = cleanText.replace(/^【別解リクエスト】\n/, '');
    } else if (cleanText.startsWith('【自分の別解検証】\n')) {
      badgeType = 'my_alternative_solution';
      cleanText = cleanText.replace(/^【自分の別解検証】\n/, '');
    }

    const quoteMatch = cleanText.match(/^【疑問箇所】\n([\s\S]*?)\n\n【質問】\n([\s\S]*)$/);
    if (quoteMatch) {
      const quote = quoteMatch[1].trim();
      const question = quoteMatch[2].trim();
      return (
        <div className="space-y-2.5 w-full min-w-0 max-w-full">
          {badgeType === 'alternative_solution' && (
            <div className="inline-flex items-center gap-1.5 text-[11px] font-black px-2.5 py-0.5 rounded-full bg-indigo-100 text-indigo-900 border border-indigo-200">
              <Lightbulb className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
              <span>別解リクエスト（解説外の解法アプローチ）</span>
            </div>
          )}
          {badgeType === 'my_alternative_solution' && (
            <div className="inline-flex items-center gap-1.5 text-[11px] font-black px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-900 border border-emerald-200">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span>自分の別解アイデア検証・添削</span>
            </div>
          )}
          {quote && (
            <div className="p-3 bg-white/95 border border-indigo-200/90 rounded-xl space-y-1 w-full min-w-0 max-w-full shadow-2xs">
              <div className="flex items-center gap-1 text-[11px] font-black text-indigo-950">
                {badgeType === 'alternative_solution' ? (
                  <>
                    <Lightbulb className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                    <span>別解を考える上で注目・比較したい箇所:</span>
                  </>
                ) : (
                  <>
                    <HelpCircle className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                    <span>疑問箇所として指定した部分:</span>
                  </>
                )}
              </div>
              <div className="text-xs text-slate-800 overflow-x-auto max-w-full font-sans">
                <RenderMarkdown text={quote} />
              </div>
            </div>
          )}
          <div className="text-xs sm:text-sm font-bold text-slate-900 overflow-x-auto max-w-full leading-relaxed">
            <RenderMarkdown text={question} />
          </div>
        </div>
      );
    }

    return (
      <div className="space-y-2 w-full min-w-0 max-w-full">
        {badgeType === 'alternative_solution' && (
          <div className="inline-flex items-center gap-1.5 text-[11px] font-black px-2.5 py-0.5 rounded-full bg-indigo-100 text-indigo-900 border border-indigo-200">
            <Lightbulb className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
            <span>別解リクエスト（解説外の解法アプローチ）</span>
          </div>
        )}
        {badgeType === 'my_alternative_solution' && (
          <div className="inline-flex items-center gap-1.5 text-[11px] font-black px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-900 border border-emerald-200">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <span>自分の別解アイデア検証・添削</span>
          </div>
        )}
        <div className="text-xs sm:text-sm text-slate-900 overflow-x-auto max-w-full leading-relaxed">
          <RenderMarkdown text={cleanText} />
        </div>
      </div>
    );
  };

  // Render a single message (Question or Reply) inside an exchange card
  const renderSingleMessage = (chat: ChatMessage, isUser: boolean, exchangeIndex: number) => {
    const isEditing = editingMessageId === chat.id;
    const isConfirmingDelete = confirmDeleteId === chat.id;

    return (
      <div
        key={chat.id}
        {...(!isUser ? { 'data-chat-answer': true } : {})}
        className={`w-full min-w-0 max-w-full p-4 sm:p-5 ${
          isUser 
            ? 'bg-gradient-to-r from-blue-50/70 via-indigo-50/40 to-blue-50/70 border-b border-blue-100/90' 
            : 'bg-white'
        }`}
      >
        {/* Message Header */}
        <div className="flex items-center justify-between flex-wrap gap-2 mb-2.5">
          <div className="flex items-center gap-2 flex-wrap">
            <span className={`text-xs font-black flex items-center gap-1.5 ${isUser ? 'text-blue-900' : 'text-slate-800'}`}>
              {isUser ? (
                <>
                  <User className="w-4 h-4 text-blue-600" />
                  <span>あなたの質問</span>
                </>
              ) : (
                <>
                  <Bot className="w-4 h-4 text-emerald-600" />
                  <span>{chat.aiModelName || '外部AI'} の回答・解説</span>
                </>
              )}
            </span>
            {isUser && (chat.questionType === 'alternative_solution' || chat.text.includes('【別解リクエスト】')) && (
              <span className="inline-flex items-center gap-1 text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 border border-indigo-200">
                <Lightbulb className="w-3 h-3 text-indigo-600" />
                別解
              </span>
            )}
            {isUser && (chat.questionType === 'my_alternative_solution' || chat.text.includes('【自分の別解検証】')) && (
              <span className="inline-flex items-center gap-1 text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200">
                <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                検証
              </span>
            )}
            <span className="text-[10px] text-slate-500 font-mono">{chat.timestamp}</span>
          </div>

          {/* Action buttons (Copy, Edit, Delete) - Always visible and clean */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleCopyMessage(chat.id, chat.text)}
              className="min-h-[44px] px-2 py-1 text-[11px] font-bold text-slate-500 hover:text-blue-700 bg-white hover:bg-blue-50 border border-slate-200/90 rounded-lg transition-colors flex items-center gap-1 cursor-pointer shadow-2xs"
              title="本文をコピー"
            >
              {copiedMessageId === chat.id ? (
                <>
                  <Check className="w-3 h-3 text-emerald-600" />
                  <span className="text-emerald-700">コピー済み</span>
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3" />
                  <span>コピー</span>
                </>
              )}
            </button>

            {onEditMessage && !isEditing && (
              <button
                type="button"
                onClick={() => handleStartEdit(chat)}
                className="min-h-[44px] px-2 py-1 text-[11px] font-bold text-slate-500 hover:text-slate-800 bg-white hover:bg-slate-50 border border-slate-200/90 rounded-lg transition-colors flex items-center gap-1 cursor-pointer shadow-2xs"
                title="内容を編集"
              >
                <Edit2 className="w-3 h-3" />
                <span>編集</span>
              </button>
            )}

            {onDeleteMessage && (
              <button
                type="button"
                onClick={() => setConfirmDeleteId(chat.id)}
                className="min-h-[44px] px-2 py-1 text-[11px] font-bold text-slate-500 hover:text-rose-600 bg-white hover:bg-rose-50 border border-slate-200/90 hover:border-rose-200 rounded-lg transition-colors flex items-center gap-1 cursor-pointer shadow-2xs"
                title={isUser ? '質問を削除' : '返答を削除'}
              >
                <Trash2 className="w-3 h-3 text-rose-500" />
                <span>削除</span>
              </button>
            )}
          </div>
        </div>

        {/* Inline Delete Confirmation Prompt */}
        {isConfirmingDelete && (
          <div className="mb-3 p-2.5 bg-rose-50 border border-rose-200 rounded-xl flex items-center justify-between flex-wrap gap-2 text-xs text-rose-800 animate-fadeIn">
            <div className="flex items-center gap-1.5 font-bold">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>この{isUser ? '質問' : '返答'}を削除しますか？</span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  onDeleteMessage?.(chat.id);
                  setConfirmDeleteId(null);
                }}
                className="min-h-[44px] px-3 py-1 bg-rose-600 hover:bg-rose-700 text-white font-black rounded-lg shadow-2xs transition-colors cursor-pointer"
              >
                削除する
              </button>
              <button
                type="button"
                onClick={() => setConfirmDeleteId(null)}
                className="min-h-[44px] px-2.5 py-1 bg-white hover:bg-slate-100 text-slate-600 font-bold rounded-lg border border-slate-200 transition-colors cursor-pointer"
              >
                キャンセル
              </button>
            </div>
          </div>
        )}



        {/* Content or Editing Area */}
        {isEditing ? (
          <div className="space-y-2 w-full min-w-0 max-w-full">
            <textarea
              value={editingText}
              onChange={(e) => setEditingText(e.target.value)}
              rows={5}
              className="w-full max-w-full min-w-0 box-border text-xs sm:text-sm p-3 rounded-xl border border-slate-300 text-slate-900 bg-white focus:ring-2 focus:ring-blue-500 font-sans resize-y"
            />
            <div className="flex justify-end gap-1.5">
              <button
                type="button"
                onClick={() => setEditingMessageId(null)}
                className="min-h-[44px] px-3 py-1 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                キャンセル
              </button>
              <button
                type="button"
                onClick={() => handleSaveEdit(chat.id)}
                className="min-h-[44px] px-3 py-1 text-xs font-black bg-blue-600 text-white hover:bg-blue-700 rounded-lg flex items-center gap-1 shadow-2xs cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>保存する</span>
              </button>
            </div>
          </div>
        ) : isUser ? (
          renderUserQuestionContent(chat.text, chat.questionType)
        ) : (
          <div className="w-full min-w-0 max-w-full overflow-x-auto break-words font-sans text-sm sm:text-base leading-relaxed text-slate-900 pt-1">
            <RenderMarkdown 
              text={chat.text} 
              className="space-y-3 font-sans text-sm sm:text-base leading-relaxed text-slate-900 w-full"
            />
          </div>
        )}
      </div>
    );
  };

  // Render Q&A exchange cards list
  const renderMessageList = (isExpandedView = false) => {
    if (chatHistory.length === 0) {
      return (
        <p className="text-[11px] text-slate-500 font-bold px-1">
          保存された質疑応答はまだありません
        </p>
      );
    }

    const exchanges = groupChatHistoryIntoExchanges(chatHistory);

    return (
      // 保存された質疑応答ノートの引用コンテナ（v212〜）: 文字選択で
      // ミス記録・付箋メモのツールバーを出す。通常表示・拡大表示の両方に効く
      // （拡大表示はポータルで #explanation-section の外に出るため data-quote-container が要る）。
      <div
        data-quote-container
        data-chat-quote
        data-problem-id={problem?.id || ''}
        className={`space-y-4 w-full min-w-0 max-w-full ${isExpandedView ? 'max-w-4xl mx-auto' : ''}`}
      >
        {exchanges.map((exchange) => {
          const isAlternative =
            exchange.userMsg?.questionType === 'alternative_solution' ||
            exchange.userMsg?.text.includes('【別解リクエスト】') ||
            exchange.modelMsg?.questionType === 'alternative_solution';

          const isMyAlternative =
            exchange.userMsg?.questionType === 'my_alternative_solution' ||
            exchange.userMsg?.text.includes('【自分の別解検証】') ||
            exchange.modelMsg?.questionType === 'my_alternative_solution';

          // 折りたたみ（v361）: 最初は閉じて君の質問だけをタイトルに出す。
          // 開いている間は上の1行が画面上に残り、どこまで読んでも
          // ワンタップで閉じられる（スマホでも邪魔にならない細さ）。
          const isOpen = openExchangeIds.has(exchange.id);
          const title = chatExchangeTitle(exchange.userMsg?.text);

          return (
            <div
              key={exchange.id}
              data-chat-exchange-card
              data-exchange-index={exchange.exchangeIndex}
              className="w-full min-w-0 max-w-full bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-x-clip"
            >
              {/* Exchange title bar: tap to open / close */}
              <div
                className={`bg-slate-100/95 border-b border-slate-200 flex items-stretch ${
                  isOpen
                    ? `sticky ${isExpandedView ? 'top-0' : 'top-[84px]'} z-10 shadow-2xs`
                    : 'rounded-t-2xl'
                }`}
              >
                <button
                  type="button"
                  data-testid="chat-exchange-toggle"
                  data-exchange-index={exchange.exchangeIndex}
                  aria-expanded={isOpen}
                  onClick={(e) =>
                    toggleExchange(
                      exchange.id,
                      (e.currentTarget.closest('[data-chat-exchange-card]') as HTMLElement | null)
                    )
                  }
                  className="min-h-[44px] flex-1 min-w-0 text-left px-3 py-2 flex items-center gap-2 cursor-pointer"
                  title={isOpen ? 'このQ&Aを閉じる' : 'このQ&Aを開く'}
                >
                  {isOpen ? (
                    <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" />
                  ) : (
                    <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" />
                  )}
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-blue-600 text-white shadow-2xs shrink-0">
                    Q&A #{exchange.exchangeIndex}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span
                      className={`block text-[13px] sm:text-sm font-bold text-slate-900 leading-snug ${
                        isOpen ? 'truncate' : 'line-clamp-2'
                      }`}
                    >
                      {title}
                    </span>
                    {!isOpen && (
                      <span className="mt-0.5 flex items-center gap-1.5 flex-wrap">
                        {isAlternative ? (
                          <span className="px-1.5 py-px rounded-full text-[10px] font-extrabold bg-indigo-100 text-indigo-900 border border-indigo-200">
                            別解・別アプローチ
                          </span>
                        ) : isMyAlternative ? (
                          <span className="px-1.5 py-px rounded-full text-[10px] font-extrabold bg-emerald-100 text-emerald-900 border border-emerald-200">
                            自分の別解検証
                          </span>
                        ) : null}
                        {exchange.modelMsg && getModelBadge(exchange.modelMsg.aiModelName)}
                        <span className="text-[10px] text-slate-500 font-mono">
                          {exchange.userMsg?.timestamp || exchange.modelMsg?.timestamp}
                        </span>
                      </span>
                    )}
                  </span>
                  {isOpen && (
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-black bg-white text-slate-600 border border-slate-300 shrink-0">
                      閉じる
                    </span>
                  )}
                </button>

                {/* Batch delete for whole exchange if both question and answer exist */}
                {exchange.userMsg && exchange.modelMsg && onDeleteMessage && (
                  <div className="shrink-0 self-center pr-2">
                    {confirmDeleteId === `exchange_${exchange.id}` ? (
                      <div className="flex items-center gap-1.5 p-1 bg-rose-50 border border-rose-200 rounded-lg text-[11px] text-rose-800 animate-fadeIn">
                        <span className="font-bold">このQ&Aセット（質問と返答）を削除？</span>
                        <button
                          type="button"
                          onClick={() => {
                            onDeleteMessage(exchange.userMsg!.id);
                            onDeleteMessage(exchange.modelMsg!.id);
                            setConfirmDeleteId(null);
                          }}
                          className="px-2 py-0.5 bg-rose-600 hover:bg-rose-700 text-white font-extrabold rounded cursor-pointer"
                        >
                          削除
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2 py-0.5 bg-white text-slate-600 rounded border border-slate-200 cursor-pointer"
                        >
                          キャンセル
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(`exchange_${exchange.id}`)}
                        className="min-h-[44px] text-[11px] font-bold text-slate-500 hover:text-rose-600 px-1.5 py-1 rounded hover:bg-rose-50 flex items-center gap-0.5 transition-colors cursor-pointer"
                        title="この質問と返答の両方を一括削除"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span className={isOpen ? 'hidden sm:inline' : ''}>削除</span>
                      </button>
                    )}
                  </div>
                )}
              </div>

              {isOpen && (
                <>
                  {/* Question Message */}
                  {exchange.userMsg && renderSingleMessage(exchange.userMsg, true, exchange.exchangeIndex)}

                  {/* AI Reply Message */}
                  {exchange.modelMsg && renderSingleMessage(exchange.modelMsg, false, exchange.exchangeIndex)}

                  {/* Any extra messages */}
                  {exchange.extraMessages?.map(msg => renderSingleMessage(msg, msg.role === 'user', exchange.exchangeIndex))}

                  <button
                    type="button"
                    data-testid="chat-exchange-close-bottom"
                    data-exchange-index={exchange.exchangeIndex}
                    onClick={(e) =>
                      toggleExchange(
                        exchange.id,
                        (e.currentTarget.closest('[data-chat-exchange-card]') as HTMLElement | null)
                      )
                    }
                    className="w-full py-2.5 text-xs font-black text-slate-500 hover:text-slate-800 hover:bg-slate-50 border-t border-slate-200 flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <ChevronUp className="w-3.5 h-3.5" />
                    <span>このQ&Aを閉じる</span>
                  </button>
                </>
              )}
            </div>
          );
      })}

      </div>
    );
  };

  // Render the external AI Recording Form
  const renderExternalRecordingForm = (isExpandedView = false) => {
    const detectedLocations = quotes.map((q) =>
      problem?.analysisResult ? markQuoteInText(problem.analysisResult, q) : null
    );

    if (!isFormOpen) {
      const hasDraft = externalQuestion.trim().length > 0 || externalResponse.trim().length > 0;
      return (
        <button
          type="button"
          data-testid="external-ai-form-open"
          aria-expanded={false}
          onClick={() => setIsFormOpen(true)}
          className="w-full min-w-0 max-w-full box-border flex items-center gap-2 px-4 py-3 rounded-2xl border border-blue-200/90 bg-gradient-to-r from-blue-50/60 to-white shadow-2xs text-left cursor-pointer hover:bg-blue-50"
          title="外部AIへの質問フォームを開く"
        >
          <ChevronRight className="w-4 h-4 text-blue-600 shrink-0" />
          <span className="flex-1 min-w-0 text-sm font-black text-slate-900">外部AIに質問する</span>
          {quotes.length > 0 && (
            <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-indigo-600 text-white shrink-0">
              疑問箇所 {quotes.length}件
            </span>
          )}
          {hasDraft && (
            <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-100 text-amber-800 border border-amber-200 shrink-0">
              書きかけあり
            </span>
          )}
        </button>
      );
    }

    return (
      <div className="bg-gradient-to-b from-blue-50/40 via-indigo-50/20 to-white p-4 sm:p-5 rounded-2xl border border-blue-200/90 shadow-2xs space-y-3.5 w-full min-w-0 max-w-full box-border">
        <div className="flex items-center justify-between">
          <span className="text-xs font-black text-slate-700">外部AIに質問する</span>
          <button
            type="button"
            data-testid="external-ai-form-close"
            aria-expanded={true}
            onClick={() => setIsFormOpen(false)}
            className="px-2 py-0.5 rounded-full text-[11px] font-black bg-white text-slate-600 border border-slate-300 flex items-center gap-0.5 cursor-pointer"
            title="質問フォームを畳む（書きかけは消えません）"
          >
            <ChevronUp className="w-3.5 h-3.5" />
            <span>畳む</span>
          </button>
        </div>
        {/* Step 1: Question & Copy Prompt */}
        <div className="space-y-2.5 w-full min-w-0 max-w-full">
          <div className="flex items-center justify-between flex-wrap gap-1.5">
            <label className="text-xs font-black text-slate-900 flex items-center gap-1.5">
              <span className="w-4 h-4 rounded-full bg-blue-600 text-white text-[10px] font-black flex items-center justify-center">1</span>
              外部AIへ送る質問・別解リクエストの作成
            </label>

            {/* Quick Capture Button if text is highlighted */}
              <button
                type="button"
                onClick={handleCaptureSelection}
                className="text-[10px] font-bold text-indigo-700 hover:text-indigo-900 bg-white hover:bg-indigo-50 border border-indigo-200/90 px-2 py-0.5 rounded-lg flex items-center gap-1 transition-all shadow-2xs cursor-pointer active:scale-95"
                title="現在画面上でドラッグ選択しているテキストを疑問・比較箇所として追加"
              >
                <Sparkles className="w-3 h-3 text-indigo-600" />
                <span>選択テキストを取り込む</span>
              </button>
          </div>

          {/* Question Intent Mode Tabs (疑問解消 / 解説にない別解 / 自分の別解検証) */}
          <div className="space-y-1 w-full min-w-0 max-w-full">
            <div className="text-[11px] font-extrabold text-slate-700 flex items-center gap-1">
              <span>質問の目的・テーマを選択:</span>
            </div>
            <div className="flex items-center gap-1.5 p-1 bg-slate-100/90 rounded-xl w-fit flex-wrap border border-slate-200/80">
              <button
                type="button"
                id="tab-doubt"
                onClick={() => {
                  setQuestionIntent('doubt');
                  setFormError(null);
                }}
                className={`min-h-[44px] px-3 py-1.5 rounded-lg text-xs font-black transition-all flex items-center gap-1.5 cursor-pointer ${
                  questionIntent === 'doubt'
                    ? 'bg-white text-blue-700 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <HelpCircle className="w-3.5 h-3.5" />
                <span>解説の疑問・式変形</span>
              </button>

              <button
                type="button"
                id="tab-alternative-solution"
                onClick={() => {
                  setQuestionIntent('alternative_solution');
                  setFormError(null);
                }}
                className={`min-h-[44px] px-3 py-1.5 rounded-lg text-xs font-black transition-all flex items-center gap-1.5 cursor-pointer ${
                  questionIntent === 'alternative_solution'
                    ? 'bg-indigo-600 text-white shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Lightbulb className="w-3.5 h-3.5" />
                <span>解説にない別解を聞く</span>
              </button>

              <button
                type="button"
                id="tab-my-alternative"
                onClick={() => {
                  setQuestionIntent('my_alternative_solution');
                  setFormError(null);
                }}
                className={`min-h-[44px] px-3 py-1.5 rounded-lg text-xs font-black transition-all flex items-center gap-1.5 cursor-pointer ${
                  questionIntent === 'my_alternative_solution'
                    ? 'bg-emerald-600 text-white shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>自分の別解アイデアを検証</span>
              </button>
            </div>
          </div>

          {/* Mode-specific guidance and quick templates */}
          {questionIntent === 'alternative_solution' && (
            <div className="p-3 bg-indigo-50/90 border border-indigo-200 rounded-xl space-y-2 text-xs text-indigo-950 animate-fadeIn w-full min-w-0 max-w-full">
              <div className="flex items-center gap-1.5 font-black text-indigo-900">
                <Lightbulb className="w-4 h-4 text-indigo-600 shrink-0" />
                <span>💡 【解説に載っていない別解アプローチの質問】</span>
              </div>
              <p className="text-[11px] leading-relaxed text-indigo-900/90 font-sans">
                現在の解説（思考プロセス・模範解答）の全文をプロンプトに添付し、外部AIに対して<strong>「現在の解説で使われている解法とは異なる別のアプローチ」</strong>をリクエストします。発想の糸口、計算量、本解説とのメリット・デメリット比較も自動で要求されます。
              </p>
              <div className="pt-1">
                <div className="text-[10px] font-extrabold text-indigo-800 mb-1">ワンタップで別解テーマを選択:</div>
                <div className="flex flex-wrap gap-1.5">
                  {ALTERNATIVE_CHIPS.map((chip) => (
                    <button
                      key={chip.label}
                      type="button"
                      onClick={() => {
                        setExternalQuestion(chip.text);
                        setFormError(null);
                      }}
                      className="min-h-[44px] px-2 py-1 bg-white hover:bg-indigo-100/80 text-indigo-900 font-bold text-[10px] rounded-lg border border-indigo-200 transition-colors cursor-pointer shadow-2xs inline-flex items-center gap-1"
                    >
                      {'icon' in chip && chip.icon ? <PixelIcon name={chip.icon} size={14} /> : null}
                      {chip.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {questionIntent === 'my_alternative_solution' && (
            <div className="p-3 bg-emerald-50/90 border border-emerald-200 rounded-xl space-y-2 text-xs text-emerald-950 animate-fadeIn w-full min-w-0 max-w-full">
              <div className="flex items-center gap-1.5 font-black text-emerald-900">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>✍️ 【自分の別解アイデアの検証・添削】</span>
              </div>
              <p className="text-[11px] leading-relaxed text-emerald-900/90 font-sans">
                「自分はこの方針（別解）で解こうと考えたが合っているか？」「この方針で完答できるか？」を質問できます。AIに論理の穴や注意すべき落とし穴の指摘、正しい完答プロセスの作成を依頼するプロンプトが生成されます。
              </p>
              <div className="pt-1">
                <div className="text-[10px] font-extrabold text-emerald-800 mb-1">おすすめの質問テンプレート:</div>
                <div className="flex flex-wrap gap-1.5">
                  {MY_ALTERNATIVE_CHIPS.map((chip) => (
                    <button
                      key={chip.label}
                      type="button"
                      onClick={() => {
                        setExternalQuestion(chip.text);
                        setFormError(null);
                      }}
                      className="min-h-[44px] px-2 py-1 bg-white hover:bg-emerald-100/80 text-emerald-900 font-bold text-[10px] rounded-lg border border-emerald-200 transition-colors cursor-pointer shadow-2xs inline-flex items-center gap-1"
                    >
                      {'icon' in chip && chip.icon ? <PixelIcon name={chip.icon} size={14} /> : null}
                      {chip.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Display selected doubt or comparison locations（複数ためられる） */}
          {hasQuotes ? (
            <div data-testid="question-quotes" className="p-3 bg-gradient-to-r from-indigo-50/90 via-blue-50/80 to-indigo-50/90 border border-indigo-200 rounded-xl space-y-2 animate-fadeIn w-full min-w-0 max-w-full">
              <div className="flex items-center justify-between text-xs flex-wrap gap-1">
                <div className="flex items-center gap-1.5 font-black text-indigo-950">
                  {questionIntent === 'alternative_solution' ? (
                    <>
                      <Lightbulb className="w-4 h-4 text-indigo-600" />
                      <span>📌 別解と比較したい箇所として選択中:</span>
                    </>
                  ) : (
                    <>
                      <HelpCircle className="w-4 h-4 text-indigo-600" />
                      <span>📌 疑問箇所として選択中:</span>
                    </>
                  )}
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-indigo-600 text-white font-extrabold">
                    {quotes.length}件
                  </span>
                </div>
                <button
                  type="button"
                  onClick={onClearQuestionQuotes}
                  className="text-[11px] font-bold text-slate-500 hover:text-rose-600 px-1.5 py-0.5 rounded-md hover:bg-rose-50 flex items-center gap-0.5 transition-colors cursor-pointer"
                  title="選択をすべて解除"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>すべて外す</span>
                </button>
              </div>
              <div className="space-y-2">
                {quotes.map((q, idx) => (
                  <div key={idx} data-testid="question-quote-item" className="text-xs bg-white/95 p-2.5 rounded-lg border border-indigo-100/90 text-slate-800 leading-relaxed font-sans shadow-2xs max-w-full">
                    <div className="flex items-center gap-1.5 mb-1">
                      <span className="text-[10px] font-black text-indigo-700">箇所{idx + 1}</span>
                      {detectedLocations[idx]?.sectionTitle && (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-indigo-100/90 text-indigo-800 font-extrabold border border-indigo-200">
                          {detectedLocations[idx]?.sectionTitle} 内
                        </span>
                      )}
                      <button
                        type="button"
                        data-testid="question-quote-remove"
                        data-index={idx}
                        onClick={() => onRemoveQuestionQuote?.(idx)}
                        className="ml-auto text-[11px] font-bold text-slate-500 hover:text-rose-600 px-1.5 py-0.5 rounded-md hover:bg-rose-50 flex items-center gap-0.5 transition-colors cursor-pointer"
                        title="この引用を外す"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>外す</span>
                      </button>
                    </div>
                    <div className="max-h-36 overflow-y-auto overflow-x-auto">
                      <RenderMarkdown text={q} />
                    </div>
                  </div>
                ))}
              </div>
              <p className="text-[10px] text-indigo-700/90 font-sans leading-relaxed">
                💡 プロンプト内の解説全文の各該当位置に『<strong>▼▼▼ 【★ここが質問者の疑問箇所です】 ▼▼▼</strong>』が自動挿入され、前後の文脈や全体のどの位置かが外部AIに一目で伝わります。別の箇所も選んで「疑問箇所として質問」を押すと、ここに追加されます。
              </p>
            </div>
          ) : (
            <div className="p-2.5 bg-blue-50/50 border border-dashed border-blue-200/80 rounded-xl text-[11px] text-slate-500 flex items-start gap-2 w-full min-w-0 max-w-full">
              <HelpCircle className="w-4 h-4 text-blue-500 shrink-0 mt-0.5" />
              <div>
                <span>
                  💡 <strong>特定箇所の指定方法:</strong> 上の解説文や問題文の特定の数式・行を指でなぞって選ぶと、フロートバーの「<strong className="text-indigo-700 font-extrabold">❓ 疑問箇所として質問</strong>」ボタンから自動でここにセットできます。複数箇所を繰り返し選んで、まとめて質問することもできます。
                </span>
              </div>
            </div>
          )}

          <textarea
            id={isExpandedView ? "expanded-external-ai-question-input" : "external-ai-question-input"}
            value={externalQuestion}
            onChange={(e) => {
              setExternalQuestion(e.target.value);
              setFormError(null);
            }}
            placeholder={
              questionIntent === 'alternative_solution'
                ? (hasQuotes 
                    ? "例: 図・条件・手順のどこを見れば、この問題の最初の一手が決まりますか？"
                    : "例: 本解説に書かれていない別のアプローチ（図から読む、保存量、物質量の表など）による別解はありますか？発想の糸口から教えてください。")
                : questionIntent === 'my_alternative_solution'
                ? "例: 自分は〇〇という方針（別解アイデア）で解こうと考えたのですが、この方針で最後まで解き切ることはできますか？論理の飛躍や注意点はありますか？"
                : hasQuotes 
                ? "例: この条件の切り分けが分かりません。なぜここでこの法則・反応・対照を使うのですか？"
                : "例: 解説のこの手順で、図・条件・単位のどこを見て次へ進むのかを詳しく教えてください..."
            }
            rows={2}
            className="w-full max-w-full min-w-0 box-border text-base sm:text-sm p-3 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white font-sans placeholder:text-slate-500 resize-y"
          />

          {/* Prompt copy button */}
          <div className="flex items-center justify-between flex-wrap gap-2">
            <span className="text-[10px] text-slate-500 font-sans">
              ※コピーすると問題文・解説全文・疑問箇所・別解リクエストが統合されたプロンプトが生成されます
            </span>

            <button
              type="button"
              id="copy-external-ai-prompt-btn"
              onClick={handleCopyExternalPrompt}
              className={`min-h-[44px] px-4 py-2 text-white font-black text-xs rounded-xl shadow-xs transition-all flex items-center gap-1.5 cursor-pointer active:scale-95 ${
                questionIntent === 'alternative_solution'
                  ? 'bg-indigo-600 hover:bg-indigo-700'
                  : questionIntent === 'my_alternative_solution'
                  ? 'bg-emerald-600 hover:bg-emerald-700'
                  : 'bg-blue-600 hover:bg-blue-700'
              }`}
            >
              {copiedPrompt ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-300" />
                  <span>✅ プロンプトをクリップボードにコピーしました！</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>
                    {questionIntent === 'alternative_solution'
                      ? '📋 別解リクエストのプロンプトをコピー'
                      : questionIntent === 'my_alternative_solution'
                      ? '📋 別解検証プロンプトをコピー'
                      : '📋 質問プロンプトをコピー'}
                  </span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Step 2: Paste External AI Response & Save */}
        <div className="pt-3 border-t border-blue-100/80 space-y-2.5 w-full min-w-0 max-w-full">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <label className="text-xs font-black text-slate-900 flex items-center gap-1.5">
              <span className="w-4 h-4 rounded-full bg-emerald-600 text-white text-[10px] font-black flex items-center justify-center">2</span>
              外部AIの返答を貼り付けて保存
            </label>

            {/* AI Model Selector */}
            <div className="flex items-center gap-1">
              <span className="text-[10px] font-bold text-slate-500">回答元:</span>
              <div className="flex items-center gap-1">
                {['ChatGPT', 'Claude', 'AI Studio', 'Gemini'].map((aiName) => (
                  <button
                    key={aiName}
                    type="button"
                    onClick={() => setSelectedAiService(aiName)}
                    className={`text-[10px] font-extrabold px-2 py-0.5 rounded-md border transition-all cursor-pointer ${
                      selectedAiService === aiName
                        ? 'bg-emerald-700 text-white border-emerald-700 shadow-2xs'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {aiName}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <textarea
            value={externalResponse}
            onChange={(e) => {
              setExternalResponse(e.target.value);
              setFormError(null);
            }}
            placeholder="外部AI（ChatGPT / Claude / AI Studioなど）の回答テキストをここに貼り付け（本解説と同じように数式がハッキリ美麗に自動整形・保存されます）..."
            rows={isExpandedView ? 6 : 4}
            className="w-full max-w-full min-w-0 box-border text-xs sm:text-sm p-3 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 bg-white font-sans placeholder:text-slate-500 resize-y"
          />
          <p className="text-[10px] text-emerald-800 font-sans flex items-center gap-1">
            <Sparkles className="w-3 h-3 text-emerald-600 shrink-0" />
            <span>数式・変数（$...$, $$...$$、連立式やaligned変形）は本解説と同じく高コントラスト・明瞭サイズで自動整形されます。</span>
          </p>

          {/* Validation Error Banner */}
          {formError && (
            <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 font-bold flex items-center gap-1.5 animate-fadeIn">
              <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          <div className="flex items-center justify-between flex-wrap gap-2 pt-1">
            <div className="flex items-center gap-2">
              {externalResponse.trim().length > 0 && (
                <span className="text-[10px] text-emerald-700 font-bold bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                  {externalResponse.trim().length} 文字入力中
                </span>
              )}
            </div>

            <button
              type="button"
              id="save-external-response-btn"
              disabled={!externalResponse.trim()}
              onClick={handleSaveExternalExchange}
              className="min-h-[44px] px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white font-black text-xs rounded-xl shadow-xs transition-all flex items-center gap-1.5 cursor-pointer shrink-0 active:scale-95"
            >
              <Save className="w-3.5 h-3.5" />
              <span>対話ログに保存する</span>
            </button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <>
      {/* Standard Inline View */}
      <div 
        id="external-ai-chat-section" 
        className="scroll-mt-24 bg-white rounded-2xl border border-slate-200/90 shadow-2xs p-4 sm:p-5 space-y-4 w-full min-w-0 max-w-full overflow-x-clip"
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-slate-100 flex-wrap gap-2">
          <div className="flex items-center space-x-2 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
              <FileQuestion className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h4 className="font-black text-slate-900 text-xs sm:text-sm">
                  外部AIへの質問 ＆ 質疑応答ログ保存
                </h4>
                {chatHistory.length > 0 && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-blue-50 text-blue-700 border border-blue-200">
                    {chatHistory.length}件のメッセージ
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {/* Clear All History Button with safe inline confirmation */}
            {chatHistory.length > 0 && onClearHistory && (
              <div>
                {confirmClearAll ? (
                  <div className="flex items-center gap-1.5 p-1 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800 animate-fadeIn">
                    <span className="font-bold text-[11px]">ログ全削除？</span>
                    <button
                      type="button"
                      onClick={() => {
                        onClearHistory();
                        setConfirmClearAll(false);
                      }}
                      className="px-2 py-0.5 bg-rose-600 hover:bg-rose-700 text-white font-extrabold text-[11px] rounded cursor-pointer"
                    >
                      全削除
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearAll(false)}
                      className="px-2 py-0.5 bg-white text-slate-600 text-[11px] rounded border border-slate-200 cursor-pointer"
                    >
                      キャンセル
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmClearAll(true)}
                    className="min-h-[44px] text-[11px] text-slate-500 hover:text-rose-600 px-2.5 py-1 rounded-lg hover:bg-rose-50 transition-colors font-bold flex items-center gap-1 cursor-pointer border border-transparent hover:border-rose-200"
                    title="この問題の対話ログを全削除"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>ログ全削除</span>
                  </button>
                )}
              </div>
            )}

            {/* Expand Button */}
            <button
              type="button"
              onClick={() => setIsExpanded(true)}
              className="p-1.5 bg-slate-100 hover:bg-blue-50 text-slate-700 hover:text-blue-700 border border-slate-200/80 hover:border-blue-200 rounded-xl transition-all text-xs font-bold flex items-center gap-1 cursor-pointer"
              title="質疑応答ログを全画面に拡大表示" aria-label="質疑応答ログを全画面に拡大表示"
            >
              <Maximize2 className="w-3.5 h-3.5 text-slate-600" />
            </button>
          </div>
        </div>

        {/* External AI Q&A Recording Form */}
        {renderExternalRecordingForm(false)}

        {/* Chat Messages Log (Grouped Q&A Timeline) */}
        <div className="space-y-4 w-full min-w-0 max-w-full">
          {chatHistory.length > 0 && (
            <div className="flex items-center justify-between">
              <h5 className="text-xs font-black text-slate-700 flex items-center gap-1.5">
                <span>📚 保存された質疑応答ノート</span>
                <span className="text-[10px] text-slate-500 font-normal">
                  （質問の題をタップで開閉できます）
                </span>
              </h5>
            </div>
          )}

          <div className="w-full min-w-0 max-w-full overflow-x-clip">
            {renderMessageList(false)}
          </div>
        </div>
      </div>

      {/* Fullscreen Expanded Modal */}
      {isExpanded && typeof document !== 'undefined' && createPortal(
        <div 
          className="fixed inset-0 z-40 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 md:p-6 animate-fadeIn"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsExpanded(false);
          }}
        >
          <div className="w-full max-w-5xl h-[94vh] max-h-[980px] bg-white rounded-3xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden animate-scaleUp">
            {/* Expanded Header */}
            <div className="px-5 py-4 border-b border-slate-200/90 flex items-center justify-between bg-slate-50/80 shrink-0">
              <div className="flex items-center space-x-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center shrink-0">
                  <FileQuestion className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-black text-slate-900 text-sm sm:text-base">
                      外部AI質疑応答アーカイブ（拡大表示）
                    </h3>
                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-blue-100 text-blue-800">
                      対話ログ {chatHistory.length}件
                    </span>
                  </div>
                  {problemTitle && (
                    <p className="text-xs text-slate-500 font-sans truncate mt-0.5">
                      対象問題: <strong className="text-slate-700">{problemTitle}</strong>
                    </p>
                  )}
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center gap-1.5 shrink-0 ml-2">
                <button
                  type="button"
                  onClick={() => setIsExpanded(false)}
                  className="min-h-[44px] px-3 py-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-xl transition-all text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-2xs"
                  title="元のサイズに戻す (Esc)"
                >
                  <Minimize2 className="w-3.5 h-3.5 text-slate-600" />
                  <span className="hidden sm:inline">縮小</span>
                  <span className="text-[10px] text-slate-500 font-normal hidden md:inline">(Esc)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsExpanded(false)}
                  className="p-1.5 text-slate-500 hover:text-slate-700 hover:bg-slate-100 rounded-xl transition-all cursor-pointer"
                  title="閉じる" aria-label="閉じる"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Expanded Content Scroll Area */}
            <div ref={expandedScrollRef} className="flex-1 overflow-y-auto p-4 sm:p-6 bg-slate-50/40 space-y-4">
              <div className="max-w-4xl mx-auto space-y-4">
                {/* Recording Form in Expanded View */}
                {renderExternalRecordingForm(true)}

                {/* Message List */}
                {renderMessageList(true)}
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
