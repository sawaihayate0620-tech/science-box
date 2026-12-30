import React, { useEffect, useState } from 'react';
import { BookOpen, Crosshair, ListPlus, NotebookPen, Play, RefreshCcw, Swords, Target, X } from 'lucide-react';
import type { MathProblem, MasteryStatus } from '../types';
import { extractEffectiveProblemText } from '../lib/problemUtils';
import { getMasteryStatus, MASTERY_CONFIGS } from '../lib/masteryUtils';
import { RenderMarkdown } from '../lib/math';

interface NextActionDialogProps {
  problem: MathProblem | null;
  /** メモ演習の予約ボックスに入っているか */
  inMemoBox: boolean;
  /** 実戦演習の予約ボックスに入っているか */
  inExamBox: boolean;
  /** 単問演習の予約ボックスに入っているか */
  inSingleBox?: boolean;
  /** 復習ボックス（自分の復習リスト）に入っているか */
  inReviewBox: boolean;
  /** 復習ボックスに入っている場合の理由（空文字=理由なし） */
  reviewReason?: string;
  onAddMemo: () => void;
  onRemoveMemo: () => void;
  onAddExam: () => void;
  onRemoveExam: () => void;
  /** 今すぐ単問演習を始める（成功したら窓を閉じるのは呼び出し側） */
  onStartSingle?: () => void;
  onAddSingle?: () => void;
  onRemoveSingle?: () => void;
  onAddReview: (reason: string) => void;
  onRemoveReview: () => void;
  /** ミス記録を書く（任意。渡された場合だけ窓に選択肢を出す。v161でカードから移設） */
  onWriteMistakeRecord?: () => void;
  /** 習得状況を付ける（任意。渡された場合だけ一番下に欄を出す。v190で追加） */
  onSetMasteryStatus?: (status: MasteryStatus) => void;
  /** 問題詳細・解説を開く（v347〜。全ての入口で出す） */
  onOpenProblem: () => void;
  onClose: () => void;
}

/**
 * 「次にどうする？」窓（2026-11-28 ユーザー設計・v140）。
 * 問題を見たその場で行き先を決める共通の窓。入口は巡回のMuseの
 * おすすめ・問題解説・問題一覧・定石カード集・ミス記録の画面。
 * 行き先は4つ:
 * - メモ演習の予約ボックス（演習タブから取りに行くまで入らない）
 * - 実戦演習の予約ボックス（同上）
 * - 復習ボックス（理由は任意。空なら問題タイトルが見出しになる）
 * - そのままにしておく（何も登録せず閉じる）
 * 入れる操作をしたら窓は閉じる。外す操作では窓は開いたままにする
 * （別の行き先へ移し替えられるように）。
 * v190: 一番下に「習得状況」欄を追加（本人の希望で最下段）。問題詳細の
 * 習得状況バーと同じ記録（masteryStatus）をその場で付け替えられる。
 * 押しても窓は閉じない（続けて行き先も選べる）。
 * v347: 一番下（そのままにしておくの上）に「問題・解説を開く」を追加。
 * ノートの紐づいた問題から解説へ直接飛ばなくなった分、ここが入口になる。
 */
export default function NextActionDialog({
  problem,
  inMemoBox,
  inExamBox,
  inSingleBox = false,
  inReviewBox,
  reviewReason = '',
  onAddMemo,
  onRemoveMemo,
  onAddExam,
  onRemoveExam,
  onStartSingle,
  onAddSingle,
  onRemoveSingle,
  onAddReview,
  onRemoveReview,
  onWriteMistakeRecord,
  onSetMasteryStatus,
  onOpenProblem,
  onClose,
}: NextActionDialogProps) {
  const [reasonDraft, setReasonDraft] = useState('');

  useEffect(() => {
    setReasonDraft('');
  }, [problem?.id]);

  useEffect(() => {
    if (!problem) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [problem, onClose]);

  if (!problem) return null;
  const problemText = (extractEffectiveProblemText(problem) || problem.problemText || '').trim();
  const curMastery = getMasteryStatus(problem);

  const inClass =
    'px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-300 text-emerald-700 text-xs font-extrabold';
  const addBtnClass =
    'px-3.5 py-2 rounded-lg text-white text-xs font-extrabold cursor-pointer active:scale-95 transition-all';
  const removeBtnClass =
    'px-3 py-2 rounded-lg bg-white border border-slate-300 text-slate-500 hover:text-rose-600 hover:border-rose-300 text-xs font-extrabold cursor-pointer active:scale-95';

  return (
    <div
      data-testid="next-action-dialog"
      className="fixed inset-0 z-[95] flex items-end sm:items-center justify-center bg-slate-900/50 p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="次にどうする？"
        className="bg-white w-full max-w-3xl max-h-[92vh] flex flex-col rounded-t-2xl sm:rounded-2xl shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-2 px-4 pt-4 pb-3 border-b border-slate-100">
          <div className="flex-1 min-w-0">
            <h3 className="flex items-center gap-1.5 font-extrabold text-slate-900 text-sm sm:text-base">
              <ListPlus className="w-4.5 h-4.5 text-indigo-600 shrink-0" />
              次にどうする？
            </h3>
            <p className="text-xs font-bold text-slate-500 mt-1 truncate">{problem.title || '（タイトルなし）'}</p>
            <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
              行き先を選んでください。「今すぐ単問演習」はその場で始まります。予約ボックスに入れた問題は、演習のタブから取りに行くまで演習には入りません。
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 p-1.5 text-slate-500 hover:text-slate-600 cursor-pointer"
            aria-label="閉じる"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
          {problemText && (
            <div className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-base leading-relaxed text-slate-800">
              <RenderMarkdown text={problemText} />
            </div>
          )}

          {/* 今すぐ単問演習＋単問予約（一番上） */}
          {(onStartSingle || onAddSingle) && (
            <div className="rounded-xl border border-violet-200 bg-violet-50/60 px-3.5 py-3 space-y-2">
              <div className="flex items-center gap-1.5 font-extrabold text-sm text-slate-800">
                <Play className="w-4 h-4 text-violet-600" />
                単問演習
              </div>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                この問題1問だけで演習します。初期は答案まで・20分で、タイマーは自動では始まりません。
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {onStartSingle && (
                  <button
                    type="button"
                    onClick={onStartSingle}
                    className={`${addBtnClass} bg-violet-600 hover:bg-violet-700`}
                    data-testid="next-action-single-start"
                  >
                    今すぐ単問演習
                  </button>
                )}
                {inSingleBox ? (
                  <>
                    <span className={inClass} data-testid="next-action-single-in">単問演習の予約ボックスに入ってる</span>
                    {onRemoveSingle && (
                      <button type="button" onClick={onRemoveSingle} className={removeBtnClass} data-testid="next-action-single-remove">
                        外す
                      </button>
                    )}
                  </>
                ) : onAddSingle ? (
                  <button
                    type="button"
                    onClick={onAddSingle}
                    className="px-3.5 py-2 rounded-lg bg-white border border-violet-300 text-violet-700 text-xs font-extrabold cursor-pointer active:scale-95"
                    data-testid="next-action-single-add"
                  >
                    単問演習の予約ボックスに入れる
                  </button>
                ) : null}
              </div>
            </div>
          )}

          {/* メモ演習に回す */}
          <div className="rounded-xl border border-slate-200 px-3.5 py-3 space-y-2">
            <div className="flex items-center gap-1.5 font-extrabold text-sm text-slate-800">
              <NotebookPen className="w-4 h-4 text-sky-600" />
              メモ演習に回す
            </div>
            <p className="text-[11px] text-slate-500 leading-relaxed">
              メモ演習の予約ボックスに入ります。メモ演習のタブで「セットに入れる」を押した時だけ、セットに入ります。
            </p>
            {inMemoBox ? (
              <div className="flex items-center gap-2 flex-wrap">
                <span className={inClass} data-testid="next-action-memo-in">メモ演習の予約ボックスに入ってる</span>
                <button type="button" onClick={onRemoveMemo} className={removeBtnClass} data-testid="next-action-memo-remove">
                  外す
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={onAddMemo}
                className={`${addBtnClass} bg-sky-600 hover:bg-sky-700`}
                data-testid="next-action-memo-add"
              >
                メモ演習の予約ボックスに入れる
              </button>
            )}
          </div>

          {/* 実戦演習に回す */}
          <div className="rounded-xl border border-slate-200 px-3.5 py-3 space-y-2">
            <div className="flex items-center gap-1.5 font-extrabold text-sm text-slate-800">
              <Swords className="w-4 h-4 text-rose-600" />
              実戦演習に回す
            </div>
            <p className="text-[11px] text-slate-500 leading-relaxed">
              本番セットの予約ボックスに入ります。本番セットのタブで「セットに入れる」を押した時だけ、セットに入ります。
            </p>
            {inExamBox ? (
              <div className="flex items-center gap-2 flex-wrap">
                <span className={inClass} data-testid="next-action-exam-in">実戦演習の予約ボックスに入ってる</span>
                <button type="button" onClick={onRemoveExam} className={removeBtnClass} data-testid="next-action-exam-remove">
                  外す
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={onAddExam}
                className={`${addBtnClass} bg-rose-600 hover:bg-rose-700`}
                data-testid="next-action-exam-add"
              >
                実戦演習の予約ボックスに入れる
              </button>
            )}
          </div>

          {/* 復習ボックスに入れる */}
          <div className="rounded-xl border border-slate-200 px-3.5 py-3 space-y-2">
            <div className="flex items-center gap-1.5 font-extrabold text-sm text-slate-800">
              <RefreshCcw className="w-4 h-4 text-teal-600" />
              復習ボックスに入れる
            </div>
            <p className="text-[11px] text-slate-500 leading-relaxed">
              「今日の復習」の自分の復習リストに入ります。理由は書かなくても大丈夫です（書けば、それがリストの見出しになります）。
            </p>
            {inReviewBox ? (
              <div className="flex items-center gap-2 flex-wrap">
                <span className={inClass} data-testid="next-action-review-in">
                  復習ボックスに入ってる{reviewReason ? `（理由：${reviewReason}）` : '（理由なし）'}
                </span>
                <button type="button" onClick={onRemoveReview} className={removeBtnClass} data-testid="next-action-review-remove">
                  外す
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                <textarea
                  data-testid="next-action-review-reason"
                  value={reasonDraft}
                  onChange={(e) => setReasonDraft(e.target.value)}
                  placeholder="理由（書かなくてもOK）例：場合分けの境界の決め方があやふや"
                  rows={2}
                  className="w-full text-base sm:text-sm leading-relaxed border border-teal-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-teal-300 focus:border-teal-300"
                />
                <button
                  type="button"
                  onClick={() => onAddReview(reasonDraft.trim())}
                  className={`${addBtnClass} bg-teal-600 hover:bg-teal-700`}
                  data-testid="next-action-review-add"
                >
                  復習ボックスに入れる
                </button>
              </div>
            )}
          </div>

          {/* ミス記録を書く（カードのボタンから移設。v161） */}
          {onWriteMistakeRecord && (
            <div className="rounded-xl border border-slate-200 px-3.5 py-3 space-y-2">
              <div className="flex items-center gap-1.5 font-extrabold text-sm text-slate-800">
                <Crosshair className="w-4 h-4 text-amber-600" />
                ミス記録を書く
              </div>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                この問題で自分がどこを間違えたかを記録します。書いた記録はミス記録側に並びます。
              </p>
              <button
                type="button"
                onClick={onWriteMistakeRecord}
                className={`${addBtnClass} bg-amber-600 hover:bg-amber-700`}
                data-testid="next-action-mistake-add"
              >
                ミス記録を書く
              </button>
            </div>
          )}

          {/* 習得状況（一番下。v190で追加） */}
          {onSetMasteryStatus && (
            <div className="rounded-xl border border-slate-200 px-3.5 py-3 space-y-2" data-testid="next-action-mastery">
              <div className="flex items-center gap-1.5 font-extrabold text-sm text-slate-800">
                <Target className="w-4 h-4 text-slate-600" />
                習得状況
              </div>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                この問題が今どれくらい出来るかを付けます。問題詳細で付けるのと同じ記録です。押しても窓は閉じません。
              </p>
              <div className="flex flex-wrap gap-1.5">
                {(['unattempted', 'failed', 'mastered'] as const).map((st) => {
                  const cfg = MASTERY_CONFIGS[st];
                  const isCurrent = curMastery === st;
                  return (
                    <button
                      key={st}
                      type="button"
                      data-testid={`next-action-mastery-${st}`}
                      onClick={() => onSetMasteryStatus(st)}
                      className={`px-3 py-2 rounded-lg border text-xs font-extrabold cursor-pointer active:scale-95 transition-all flex items-center gap-1.5 ${
                        isCurrent ? cfg.activePillClass : cfg.inactivePillClass
                      }`}
                      title={cfg.description}
                    >
                      <span className="font-mono font-black">{cfg.symbol}</span>
                      <span>{cfg.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* 問題・解説を開く（v347〜） */}
          <button
            type="button"
            onClick={onOpenProblem}
            className="w-full px-3.5 py-3 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-sm font-extrabold cursor-pointer active:scale-[0.99] flex items-center justify-center gap-1.5"
            data-testid="next-action-open-problem"
          >
            <BookOpen className="w-4 h-4" />
            問題・解説を開く
          </button>

          {/* そのままにしておく */}
          <button
            type="button"
            onClick={onClose}
            className="w-full px-3.5 py-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 text-sm font-extrabold cursor-pointer active:scale-[0.99]"
            data-testid="next-action-leave"
          >
            そのままにしておく
          </button>
        </div>
      </div>
    </div>
  );
}
