/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * 添削への質問欄（問題解説ページのQ&Aと同じ形式）:
 * 質問を書く → 文脈つきプロンプトをコピーして外部AIに聞く → 返信を貼って保存。
 * ログは添削レコード（セクション単位／レコード単位）に ChatMessage 形式で蓄積される。
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  Bot,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Edit2,
  MessageSquare,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { ChatMessage } from '../types';
import { RenderMarkdown } from '../lib/math';
import { copyToClipboard } from '../lib/selectionQuoteUtils';
import { EXTERNAL_AI_SERVICES, CorrectionQuestionTemplate, formatQuoteBlocks } from '../lib/externalAiChatUtils';

export interface CorrectionQASectionProps {
  /** 見出し（例: この添削への質問 / 全体への質問） */
  title: string;
  qaLog?: ChatMessage[];
  templates: CorrectionQuestionTemplate[];
  /** 質問文とテンプレのバッジ・引用から、文脈つきプロンプトを組み立てる */
  buildPrompt: (question: string, templateBadge?: string, quotes?: string[]) => string;
  /** 添削本文・書き起こしから範囲選択された引用（疑問箇所）。複数ためられる */
  quotes?: string[];
  onRemoveQuote?: (index: number) => void;
  onClearQuotes?: () => void;
  onAddExchange: (question: string, aiResponse: string, aiModelName?: string) => void;
  onDeleteMessage: (messageId: string) => void;
  onEditMessage: (messageId: string, newText: string) => void;
  testIdPrefix: string;
}

function formatTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export const CorrectionQASection: React.FC<CorrectionQASectionProps> = ({
  title,
  qaLog = [],
  templates,
  buildPrompt,
  quotes = [],
  onRemoveQuote,
  onClearQuotes,
  onAddExchange,
  onDeleteMessage,
  onEditMessage,
  testIdPrefix,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [question, setQuestion] = useState('');
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [aiResponse, setAiResponse] = useState('');
  const [aiModelName, setAiModelName] = useState<string>('Google AI Studio');
  const [copied, setCopied] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);

  // 引用が追加されたら自動で開く（選択→引用の直後に質問を書けるように）
  const prevQuoteCountRef = useRef(0);
  useEffect(() => {
    if (quotes.length > prevQuoteCountRef.current) setIsOpen(true);
    prevQuoteCountRef.current = quotes.length;
  }, [quotes.length]);

  const exchangeCount = qaLog.filter((m) => m.role === 'user').length;
  const activeTemplate = templates.find((t) => t.id === templateId) || null;
  const canSave = question.trim().length > 0 && aiResponse.trim().length > 0;

  const handleCopyPrompt = async () => {
    const prompt = buildPrompt(question, activeTemplate?.badge, quotes.length > 0 ? quotes : undefined);
    const ok = await copyToClipboard(prompt);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleSave = () => {
    if (!canSave) return;
    // 問題解説ページと同じ保存形式: 引用つきの質問は「疑問箇所＋質問」で1件として残す
    const quoteBlocks = formatQuoteBlocks(quotes);
    const finalQuestion = quoteBlocks
      ? `${quoteBlocks}\n\n【質問】\n${question.trim()}`
      : question.trim();
    onAddExchange(finalQuestion, aiResponse.trim(), aiModelName);
    setQuestion('');
    setAiResponse('');
    setTemplateId(null);
    onClearQuotes?.();
  };

  const handleCopyMessage = async (msg: ChatMessage) => {
    const ok = await copyToClipboard(msg.text);
    if (ok) {
      setCopiedMsgId(msg.id);
      setTimeout(() => setCopiedMsgId(null), 1500);
    }
  };

  return (
    <div
      data-testid={`${testIdPrefix}-qa-root`}
      className="rounded-xl border border-teal-200/80 bg-teal-50/40 overflow-hidden"
    >
      <button
        type="button"
        data-testid={`${testIdPrefix}-qa-toggle`}
        onClick={() => setIsOpen((v) => !v)}
        aria-expanded={isOpen}
        className="w-full flex items-center gap-2 px-3 py-2.5 min-h-[44px] text-left cursor-pointer hover:bg-teal-50 transition-colors"
      >
        <MessageSquare className="w-4 h-4 text-teal-600 shrink-0" />
        <span className="text-xs font-black text-teal-800">{title}</span>
        {exchangeCount > 0 && (
          <span className="text-[10px] font-bold text-teal-700 bg-teal-100 border border-teal-200 px-1.5 py-0.5 rounded-full">
            {exchangeCount}件
          </span>
        )}
        <span className="ml-auto text-[10px] font-bold text-slate-500">
          {isOpen ? '' : '質問を書いて外部AIに聞き、返信を保存できます'}
        </span>
        {isOpen ? (
          <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" />
        ) : (
          <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
        )}
      </button>

      {isOpen && (
        <div className="px-3 pb-3 pt-1 space-y-3 border-t border-teal-100">
          {/* Saved Q&A log */}
          {qaLog.length > 0 && (
            <div className="space-y-2">
              {qaLog.map((msg) => {
                const isUser = msg.role === 'user';
                const isEditing = editingId === msg.id;
                return (
                  <div
                    key={msg.id}
                    data-testid={`${testIdPrefix}-qa-message`}
                    data-role={msg.role}
                    className={`rounded-xl border p-3 space-y-1.5 ${
                      isUser ? 'bg-white border-teal-200' : 'bg-white border-slate-200'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {isUser ? (
                        <User className="w-3.5 h-3.5 text-teal-600" />
                      ) : (
                        <Bot className="w-3.5 h-3.5 text-indigo-500" />
                      )}
                      <span className="text-[11px] font-black text-slate-700">
                        {isUser ? '質問' : 'AIの回答'}
                      </span>
                      {!isUser && msg.aiModelName && (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
                          {msg.aiModelName}
                        </span>
                      )}
                      <span className="text-[10px] text-slate-500">{formatTimestamp(msg.timestamp)}</span>
                      <span className="ml-auto flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleCopyMessage(msg)}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-slate-600 hover:bg-slate-100 cursor-pointer"
                          title="本文をコピー"
                        >
                          {copiedMsgId === msg.id ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          type="button"
                          data-testid={`${testIdPrefix}-qa-edit`}
                          onClick={() => {
                            setEditingId(msg.id);
                            setEditText(msg.text);
                          }}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-slate-600 hover:bg-slate-100 cursor-pointer"
                          title="編集" aria-label="編集"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          data-testid={`${testIdPrefix}-qa-delete`}
                          onClick={() => onDeleteMessage(msg.id)}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                          title="削除" aria-label="削除"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </span>
                    </div>
                    {isEditing ? (
                      <div className="space-y-2">
                        <textarea
                          value={editText}
                          onChange={(e) => setEditText(e.target.value)}
                          rows={5}
                          className="w-full rounded-lg border border-slate-300 p-2 text-xs leading-relaxed focus:outline-none focus:ring-2 focus:ring-teal-400"
                        />
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              if (editText.trim()) onEditMessage(msg.id, editText.trim());
                              setEditingId(null);
                            }}
                            className="px-3 py-1.5 min-h-[44px] rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[11px] font-black cursor-pointer active:scale-95"
                          >
                            保存
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="px-3 py-1.5 min-h-[44px] rounded-lg bg-white border border-slate-300 text-slate-600 text-[11px] font-black cursor-pointer active:scale-95 flex items-center gap-1"
                          >
                            <X className="w-3 h-3" />
                            やめる
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="text-xs text-slate-700 leading-relaxed">
                        <RenderMarkdown text={msg.text} />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* New question form */}
          <div className="space-y-2">
            <div className="flex flex-wrap gap-1.5">
              {templates.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  data-testid={`${testIdPrefix}-qa-template`}
                  data-template-id={tpl.id}
                  onClick={() => {
                    setTemplateId(tpl.id);
                    setQuestion(tpl.defaultQuestion);
                  }}
                  className={`px-2.5 py-1.5 min-h-[44px] rounded-full border text-[11px] font-bold cursor-pointer active:scale-95 transition-all ${
                    templateId === tpl.id
                      ? 'bg-teal-600 border-teal-600 text-white'
                      : 'bg-white border-teal-300 text-teal-700 hover:bg-teal-50'
                  }`}
                  title={tpl.description}
                >
                  {tpl.badge}
                </button>
              ))}
            </div>
            {quotes.length > 0 && (
              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-black text-teal-800">引用箇所（疑問箇所）{quotes.length}件</span>
                  {onClearQuotes && (
                    <button
                      type="button"
                      data-testid={`${testIdPrefix}-qa-quote-clear`}
                      onClick={onClearQuotes}
                      className="ml-auto inline-flex items-center gap-1 px-2 py-1 min-h-[44px] rounded-lg bg-white border border-teal-300 text-teal-700 text-[10px] font-black cursor-pointer active:scale-95"
                    >
                      <X className="w-3 h-3" />
                      <span>引用をすべて外す</span>
                    </button>
                  )}
                </div>
                {quotes.map((q, idx) => (
                  <div
                    key={idx}
                    data-testid={`${testIdPrefix}-qa-quote`}
                    className="rounded-xl border border-teal-300 bg-teal-100/60 p-2.5 space-y-1.5"
                  >
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-black text-teal-800">箇所{idx + 1}</span>
                      {onRemoveQuote && (
                        <button
                          type="button"
                          data-testid={`${testIdPrefix}-qa-quote-remove`}
                          data-index={idx}
                          onClick={() => onRemoveQuote(idx)}
                          className="ml-auto inline-flex items-center gap-1 px-2 py-1 min-h-[44px] rounded-lg bg-white border border-teal-300 text-teal-700 text-[10px] font-black cursor-pointer active:scale-95"
                        >
                          <X className="w-3 h-3" />
                          <span>外す</span>
                        </button>
                      )}
                    </div>
                    <div className="text-xs text-slate-700 leading-relaxed max-h-40 overflow-y-auto">
                      <RenderMarkdown text={q} />
                    </div>
                  </div>
                ))}
              </div>
            )}
            <textarea
              data-testid={`${testIdPrefix}-qa-question`}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              rows={3}
              placeholder="添削への質問を書く（例: この改善点は具体的にどう直せばいい？）"
              className="w-full rounded-xl border border-slate-300 bg-white p-2.5 text-xs leading-relaxed focus:outline-none focus:ring-2 focus:ring-teal-400"
            />
            <button
              type="button"
              data-testid={`${testIdPrefix}-qa-copy-prompt`}
              onClick={handleCopyPrompt}
              disabled={question.trim().length === 0}
              className="w-full py-2.5 min-h-[44px] rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-xs font-black transition-all cursor-pointer flex items-center justify-center gap-1.5 active:scale-95"
            >
              {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
              <span>{copied ? 'コピーしました！' : '質問プロンプトをコピー（問題文・メモ・添削つき）'}</span>
            </button>
            <p className="text-[10px] text-slate-500 leading-relaxed">
              コピーしたプロンプトを ChatGPT / Claude / AI Studio などに貼って質問し、返ってきた回答を下に貼って保存してください。
            </p>
            <textarea
              data-testid={`${testIdPrefix}-qa-response`}
              value={aiResponse}
              onChange={(e) => setAiResponse(e.target.value)}
              rows={4}
              placeholder="AIの回答をここに貼り付け"
              className="w-full rounded-xl border border-slate-300 bg-white p-2.5 text-xs leading-relaxed focus:outline-none focus:ring-2 focus:ring-teal-400"
            />
            <div className="flex flex-wrap items-center gap-2">
              <select
                data-testid={`${testIdPrefix}-qa-model`}
                value={aiModelName}
                onChange={(e) => setAiModelName(e.target.value)}
                className="px-2.5 py-2 min-h-[44px] rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-700 cursor-pointer"
              >
                {EXTERNAL_AI_SERVICES.map((s) => (
                  <option key={s.id} value={s.name}>
                    {s.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                data-testid={`${testIdPrefix}-qa-save`}
                onClick={handleSave}
                disabled={!canSave}
                className="flex-1 py-2.5 min-h-[44px] rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-40 text-white text-xs font-black transition-all cursor-pointer active:scale-95"
              >
                Q&Aを保存する
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default CorrectionQASection;
