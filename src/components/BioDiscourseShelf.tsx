import React, { useState } from 'react';
import type { DiscourseSubmission, MathProblem } from '../types';
import {
  attachDiscourseFeedback,
  createDiscourseSubmission,
  deleteDiscourseSubmission,
  latestMissedKeywords,
  maskDiscourseKeyword,
  repeatedMissedKeywords,
  requiredPiecesFromMissedKeywords,
  shouldShowDiscourseShelf,
  splitBioShelves,
  visibleDiscourseSubmissions,
} from '../lib/discourseShelf';
import { subjectPayloadEntries } from '../lib/subjectPayload';

/**
 * 生物の棚分け（v15）: 知識カード棚と論述棚を分けて出す。
 * 論述棚は提出記録（答案・日時・落としたキーワード）を履歴として積み、
 * AIフィードバックは候補箱と分け、本人の答案へのコメントとして付ける。
 */
export default function BioDiscourseShelf({
  problem,
  onChangeSubmissions,
  onProposeKnowledgeCards,
}: {
  problem: MathProblem;
  onChangeSubmissions: (problemId: string, submissions: DiscourseSubmission[]) => void;
  /** 同じ語を2回落としたら知識カード候補として候補箱へ入れる */
  onProposeKnowledgeCards?: (problem: MathProblem, keywords: string[]) => void;
}) {
  const [answerDraft, setAnswerDraft] = useState('');
  const [missedDraft, setMissedDraft] = useState('');
  const [feedbackDrafts, setFeedbackDrafts] = useState<Record<string, string>>({});
  const [revealedMasked, setRevealedMasked] = useState(false);
  // 採点観点・骨組み・模範解答は、まず書いて提出してから開く（v40）。
  // 提出が1件でもあれば答え合わせの段階なので最初から見せる。
  const [revealedGuide, setRevealedGuide] = useState(false);
  // 再提出中: 元の提出IDと伏せる語（落としたキーワードだけ）
  const [resubmitting, setResubmitting] = useState<{ ofId: string; masked: string[] } | null>(null);
  if (!shouldShowDiscourseShelf(problem)) return null;

  const shelves = splitBioShelves(problem);
  const submissions = visibleDiscourseSubmissions(problem.discourseSubmissions);
  const payloadEntries = subjectPayloadEntries(problem.subjectPayload).filter((e) =>
    ['difference', 'discourseKeywords', 'skeleton', 'scoringPoints', 'charLimit'].includes(e.key),
  );
  const modelAnswer = problem.subjectPayload?.modelAnswer;

  const latestMissed = latestMissedKeywords(problem.discourseSubmissions);
  const repeated = repeatedMissedKeywords(problem.discourseSubmissions);
  const submit = () => {
    if (!answerDraft.trim()) return;
    const missed = missedDraft.split(/[・、,\n]/).map((k) => k.trim()).filter(Boolean);
    const nextSubmissions = [
      ...(problem.discourseSubmissions || []),
      createDiscourseSubmission(answerDraft, missed, new Date().toISOString(),
        resubmitting ? { resubmissionOf: resubmitting.ofId, maskedKeywords: resubmitting.masked } : undefined),
    ];
    onChangeSubmissions(problem.id, nextSubmissions);
    const repeatedNow = repeatedMissedKeywords(nextSubmissions).map((entry) => entry.keyword);
    if (repeatedNow.length) onProposeKnowledgeCards?.(problem, repeatedNow);
    setRevealedMasked(false);
    setResubmitting(null);
    setAnswerDraft('');
    setMissedDraft('');
  };

  return (
    <section id="bio-discourse-anchor" className="rounded-2xl border border-emerald-200 bg-white p-4 space-y-4" data-testid="bio-discourse-shelf">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl bg-emerald-50 border border-emerald-100 px-3 py-2.5">
          <h3 className="text-sm font-extrabold text-emerald-900">知識カード棚 {shelves.knowledge.length}件</h3>
          <p className="mt-0.5 text-xs font-bold text-emerald-700">部位・用語の単位。今日の仕分けで回る。</p>
          {shelves.knowledge.slice(0, 5).map((u) => (
            <p key={u.id} className="mt-1 text-xs text-slate-700 truncate">・{u.prompt}</p>
          ))}
        </div>
        <div className="rounded-xl bg-teal-50 border border-teal-100 px-3 py-2.5">
          <h3 className="text-sm font-extrabold text-teal-900">論述棚 {shelves.discourse.length}件</h3>
          <p className="mt-0.5 text-xs font-bold text-teal-700">実験差・論述の単位。提出記録とセットで回る。今日の仕分け上限には入らない。</p>
          {shelves.discourse.slice(0, 5).map((u) => (
            <p key={u.id} className="mt-1 text-xs text-slate-700 truncate">・{u.prompt}</p>
          ))}
        </div>
      </div>

      {resubmitting ? (
        <div className="rounded-xl border border-teal-200 bg-teal-50 px-3 py-2.5" data-testid="discourse-white-output-skeleton">
          <p className="text-xs font-extrabold text-teal-800">白紙出力：骨組みだけ見て書く（前の答案・模範解答は見えない）</p>
          <p className="mt-1 text-sm text-slate-800 whitespace-pre-wrap">
            {problem.subjectPayload?.skeleton?.trim() || '骨組みは未記入。対照との差→因果の向き→結論の順で書く。'}
          </p>
          {requiredPiecesFromMissedKeywords(problem.discourseSubmissions) && (
            <p className="mt-1 text-xs font-bold text-rose-700">
              必須ピース（落とした語から）：{requiredPiecesFromMissedKeywords(problem.discourseSubmissions)!.join('・')}
            </p>
          )}
        </div>
      ) : (<>
      {(submissions.length > 0 || revealedGuide) ? (<>
      {payloadEntries.length > 0 && (
        <dl className="space-y-1.5">
          {payloadEntries.map((e) => (
            <div key={e.key} className="flex gap-2 text-sm">
              <dt className="shrink-0 font-extrabold text-slate-500">{e.label}</dt>
              <dd className="text-slate-800 whitespace-pre-wrap">{e.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {modelAnswer && (
        <details>
          <summary className="text-sm font-extrabold text-teal-700 cursor-pointer">模範解答を開く</summary>
          <p className="mt-2 text-sm text-slate-800 whitespace-pre-wrap">{modelAnswer}</p>
        </details>
      )}
      </>) : (
        <div className="rounded-xl border border-teal-200 bg-teal-50 px-3 py-2.5" data-testid="discourse-guide-folded">
          <p className="text-xs font-bold text-teal-800">
            まず対照との差と変数を分けて、自分の言葉で書いて提出する。骨組み・採点観点・模範解答は書いた後に開く。
          </p>
          <button type="button" onClick={() => setRevealedGuide(true)}
            data-testid="discourse-guide-reveal"
            className="min-h-[44px] mt-1 text-xs font-extrabold text-teal-700 underline cursor-pointer">
            書いたので採点観点・模範解答を開く
          </button>
        </div>
      )}
      </>)}

      {latestMissed.length > 0 && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5" data-testid="discourse-masked-keywords">
          <p className="text-xs font-extrabold text-rose-800">次回は前回落とした語だけ伏せる</p>
          <p className="mt-1 text-sm font-bold text-slate-800">
            {latestMissed.map((keyword) => revealedMasked ? keyword : maskDiscourseKeyword(keyword)).join('・')}
          </p>
          <button type="button" onClick={() => setRevealedMasked((v) => !v)}
            className="min-h-[44px] mt-1 text-xs font-extrabold text-rose-700 underline cursor-pointer">
            {revealedMasked ? '伏せ直す' : '答え合わせで開く'}
          </button>
        </div>
      )}
      {repeated.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5" data-testid="discourse-repeated-keywords">
          <p className="text-xs font-extrabold text-amber-900">
            2回以上落とした語: {repeated.map((entry) => `${entry.keyword}（${entry.count}回）`).join('・')}
          </p>
          <button type="button"
            onClick={() => onProposeKnowledgeCards?.(problem, repeated.map((entry) => entry.keyword))}
            className="mt-1.5 min-h-[44px] rounded-full bg-amber-600 px-3 py-1.5 text-xs font-extrabold text-white cursor-pointer">
            知識カード候補として候補箱へ
          </button>
        </div>
      )}

      {!resubmitting && requiredPiecesFromMissedKeywords(problem.discourseSubmissions) && (
        <p className="text-xs font-bold text-rose-700" data-testid="discourse-required-pieces">
          必須ピース（落とした語から）：{requiredPiecesFromMissedKeywords(problem.discourseSubmissions)!.join('・')}
        </p>
      )}
      <div className="space-y-2">
        <h4 className="text-sm font-extrabold text-slate-800">{resubmitting ? '白紙で再提出する（骨組みだけ）' : '論述を提出する'}</h4>
        {resubmitting && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5" data-testid="discourse-resubmit-masked">
            <p className="text-xs font-extrabold text-rose-800">伏せている語（前の答案は消さずに残る）</p>
            <p className="mt-1 text-sm font-bold text-slate-800">
              {resubmitting.masked.map((keyword) => maskDiscourseKeyword(keyword)).join('・') || 'なし'}
            </p>
            <button type="button" onClick={() => setResubmitting(null)}
              className="min-h-[44px] mt-1 text-xs font-extrabold text-rose-700 underline cursor-pointer">再提出をやめる</button>
          </div>
        )}
        <textarea
          value={answerDraft}
          onChange={(e) => setAnswerDraft(e.target.value)}
          rows={4}
          placeholder="答案を書く（字数は骨組み・採点観点を見て）"
          data-testid="discourse-answer-input"
          className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:border-teal-400"
        />
        <input
          value={missedDraft}
          onChange={(e) => setMissedDraft(e.target.value)}
          placeholder="落としたキーワード（因果を含む短い句を・で区切る）"
          data-testid="discourse-missed-input"
          className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:border-teal-400"
        />
        <button
          type="button"
          onClick={submit}
          disabled={!answerDraft.trim()}
          data-testid="discourse-submit"
          className="px-4 py-2 rounded-full bg-teal-600 text-white text-sm font-extrabold cursor-pointer disabled:opacity-40"
        >
          {resubmitting ? '再提出を記録する' : '提出を記録する'}
        </button>
      </div>

      {!resubmitting && submissions.length > 0 && (
        <div className="space-y-3">
          <h4 className="text-sm font-extrabold text-slate-800">提出記録 {submissions.length}件</h4>
          {submissions.map((s) => (
            <article key={s.id} className="rounded-xl border border-slate-200 px-3 py-2.5" data-testid={`discourse-submission-${s.id}`}>
              <p className="text-xs font-bold text-slate-500">
                {new Date(s.submittedAt).toLocaleString('ja-JP')}
                {s.resubmissionOf ? '・再提出' : ''}
                {s.maskedKeywords?.length ? `・伏せた語 ${s.maskedKeywords.map((k) => maskDiscourseKeyword(k)).join('・')}` : ''}
              </p>
              <p className="mt-1 text-sm text-slate-800 whitespace-pre-wrap">{s.answerText}</p>
              {s.missedKeywords && s.missedKeywords.length > 0 && (
                <p className="mt-1 text-xs font-bold text-rose-700">落とした語: {s.missedKeywords.join('・')}</p>
              )}
              {s.aiFeedback ? (
                <div className="mt-2 rounded-lg bg-indigo-50 border border-indigo-100 px-3 py-2">
                  <p className="text-xs font-extrabold text-indigo-800">AIフィードバック（答案へのコメント）</p>
                  <p className="mt-0.5 text-sm text-slate-800 whitespace-pre-wrap">{s.aiFeedback}</p>
                </div>
              ) : (
                <div className="mt-2 flex gap-2">
                  <input
                    value={feedbackDrafts[s.id] || ''}
                    onChange={(e) => setFeedbackDrafts((prev) => ({ ...prev, [s.id]: e.target.value }))}
                    placeholder="AIフィードバックを貼る"
                    className="min-h-[44px] flex-1 min-w-0 rounded-xl border border-slate-300 px-3 py-1.5 text-sm focus:outline-none focus:border-indigo-400"
                  />
                  <button
                    type="button"
                    disabled={!(feedbackDrafts[s.id] || '').trim()}
                    onClick={() =>
                      onChangeSubmissions(
                        problem.id,
                        attachDiscourseFeedback(problem.discourseSubmissions, s.id, feedbackDrafts[s.id] || ''),
                      )
                    }
                    className="min-h-[44px] shrink-0 px-3 py-1.5 rounded-full bg-indigo-600 text-white text-xs font-extrabold cursor-pointer disabled:opacity-40"
                  >
                    付ける
                  </button>
                </div>
              )}
              {(s.missedKeywords?.length || latestMissed.length > 0) && (
                <button
                  type="button"
                  data-testid={`discourse-resubmit-${s.id}`}
                  onClick={() => {
                    setResubmitting({ ofId: s.id, masked: s.missedKeywords?.length ? s.missedKeywords : latestMissed });
                    setAnswerDraft('');
                  }}
                  className="mt-2 mr-3 text-xs font-extrabold text-teal-700 underline cursor-pointer"
                >
                  白紙で再提出（骨組みだけ・落とした語は伏せる）
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  onChangeSubmissions(problem.id, deleteDiscourseSubmission(problem.discourseSubmissions, s.id))
                }
                className="mt-2 text-xs font-bold text-slate-400 hover:text-rose-600 cursor-pointer"
              >
                この提出を消す
              </button>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
