/**
 * 北大過去問の取り込み口（v21、一括取り込みはv64）。
 * Markdownを貼る（または .md/.txt を複数、まとめた .zip を選ぶ）と、
 * 全部まとめて保存前に新規・重複・警告の
 * 件数と理由を出す。問題は問題一覧へ、小さい単位候補は候補箱へ行く。
 * 承認するまで小さい単位は本登録しない。実際の問題の中身はまだ入れない。
 * 入力中の文は外部更新（同期など）で消さない：文はこの画面の状態だけが持つ。
 */
import React, { useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { MathProblem } from '../types';
import type { AgentProposal } from '../lib/agentInbox';
import {
  buildHokudaiImport, HOKUDAI_IMPORT_TEMPLATE, planHokudaiImport,
  type HokudaiImportResult,
} from '../lib/hokudaiImport';
import { expandHokudaiImportFiles, joinHokudaiImportEntries } from '../lib/hokudaiImportFiles';

export interface HokudaiImportModalProps {
  open: boolean;
  problems: MathProblem[];
  proposals: AgentProposal[];
  /** 新規問題と候補箱行き提案を受け取る。保存・候補箱投入は App 側。成功したら true */
  onImport: (result: HokudaiImportResult) => Promise<boolean>;
  onClose: () => void;
}

export default function HokudaiImportModal({
  open, problems, proposals, onImport, onClose,
}: HokudaiImportModalProps) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [doneMessage, setDoneMessage] = useState('');
  const [fileNames, setFileNames] = useState<string[]>([]);
  const [fileMessages, setFileMessages] = useState<string[]>([]);
  const [readingFiles, setReadingFiles] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const plan = useMemo(
    () => (text.trim() ? planHokudaiImport(text, problems, proposals) : null),
    [text, problems, proposals],
  );
  const counts = plan?.counts;
  const canImport = !!counts && (counts.newMaterials > 0 || counts.newUnitCandidates > 0) && !busy && !readingFiles;

  if (!open) return null;

  const handleFiles = async (files: FileList | null) => {
    if (!files?.length || readingFiles) return;
    setReadingFiles(true);
    setDoneMessage('');
    try {
      const expanded = await expandHokudaiImportFiles(Array.from(files));
      const joined = joinHokudaiImportEntries(expanded.entries);
      if (joined) {
        setText((prev) => [prev.trim(), joined].filter(Boolean).join('\n\n'));
      }
      setFileNames((prev) => [
        ...prev,
        ...expanded.entries.map((entry) =>
          entry.sourceName === entry.name ? entry.name : `${entry.sourceName} の中の ${entry.name}`),
      ]);
      setFileMessages((prev) => [
        ...prev,
        ...expanded.errors,
        ...expanded.skipped.map((name) => `${name} は .md / .txt でないため読まなかった`),
      ]);
    } finally {
      setReadingFiles(false);
    }
  };

  const clearSelection = () => {
    setText('');
    setFileNames([]);
    setFileMessages([]);
    setDoneMessage('');
  };

  const handleImport = async () => {
    if (!plan || !canImport) return;
    setBusy(true);
    try {
      const result = buildHokudaiImport(plan);
      const ok = await onImport(result);
      if (ok) {
        setDoneMessage(
          `問題 ${result.problems.length}件を問題一覧へ、小さい単位候補 ${result.proposals.length}件を候補箱へ入れた。` +
          '候補は承認するまで今日の分に出ない。',
        );
        setText('');
        setFileNames([]);
        setFileMessages([]);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[120] bg-slate-950/50 flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-label="北大過去問の取り込み"
      data-testid="hokudai-import-modal"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[92dvh] overflow-y-auto bg-white rounded-t-3xl sm:rounded-3xl shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 bg-white border-b border-slate-100 px-5 py-4 flex items-center gap-2 z-10">
          <h3 className="flex-1 text-base font-extrabold text-slate-800">北大過去問を取り込む</h3>
          <button
            type="button"
            aria-label="閉じる"
            data-testid="hokudai-import-close"
            onClick={onClose}
            className="p-2 rounded-full hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5 text-slate-500" />
          </button>
        </div>
        <div className="px-5 py-4 space-y-3">
          <p className="text-sm font-bold text-slate-600">
            科目・年度・大問・問題文（と図）・小さい単位候補をMarkdownで一括で入れる。.md / .txt は複数まとめて、まとめた .zip もそのまま選べる。保存前の確認は全部まとめて1回出る。
            問題は問題一覧へ、小さい単位候補は候補箱へ行く。承認するまで本登録せず、今日のおすすめは巡回のおすすめと自分の復習リストで決まる。
            重複と、前に却下した候補は取り込まない。
          </p>
          <details>
            <summary className="text-sm font-extrabold text-indigo-700 cursor-pointer">
              取り込み形式の雛形を見る
            </summary>
            <pre className="mt-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs overflow-x-auto whitespace-pre-wrap">
              {HOKUDAI_IMPORT_TEMPLATE}
            </pre>
            <button
              type="button"
              data-testid="hokudai-import-template-btn"
              onClick={() => { setDoneMessage(''); setFileNames([]); setFileMessages([]); setText(HOKUDAI_IMPORT_TEMPLATE); }}
              className="mt-2 min-h-[44px] px-3 py-2 rounded-full bg-white border border-slate-300 text-xs font-extrabold cursor-pointer"
            >
              雛形を貼る
            </button>
          </details>
          <textarea
            data-testid="hokudai-import-text"
            value={text}
            onChange={(e) => { setDoneMessage(''); setText(e.target.value); if (!e.target.value.trim()) { setFileNames([]); setFileMessages([]); } }}
            placeholder="北大過去問のMarkdownをここへ貼る（複数問題可）"
            rows={10}
            className="min-h-[44px] w-full rounded-2xl border border-slate-300 px-3 py-2 text-sm font-mono"
          />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              data-testid="hokudai-import-file-btn"
              onClick={() => fileRef.current?.click()}
              className="min-h-[44px] px-4 py-2 rounded-full bg-white border border-slate-300 text-sm font-extrabold cursor-pointer"
            >
              {readingFiles ? '読んでいる…' : '.md / .txt / .zip をまとめて選ぶ（複数可）'}
            </button>
            {(fileNames.length > 0 || text.trim()) && (
              <button
                type="button"
                data-testid="hokudai-import-clear-btn"
                onClick={clearSelection}
                className="min-h-[44px] px-4 py-2 rounded-full bg-white border border-slate-300 text-sm font-extrabold cursor-pointer"
              >
                選んだ分を消す
              </button>
            )}
            <input
              ref={fileRef}
              type="file"
              accept=".md,.markdown,.txt,.zip,text/markdown,text/plain,application/zip"
              multiple
              className="hidden"
              onChange={(e) => { void handleFiles(e.target.files); e.target.value = ''; }}
            />
          </div>

          {fileNames.length > 0 && (
            <section data-testid="hokudai-import-files" className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
              <p className="text-sm font-extrabold text-slate-800">選んだファイル {fileNames.length}件（まとめて確認・反映する）</p>
              <ul className="mt-1 space-y-0.5 text-xs font-bold text-slate-700 max-h-40 overflow-y-auto">
                {fileNames.map((name, i) => (
                  <li key={i} className="break-words">{name}</li>
                ))}
              </ul>
            </section>
          )}
          {fileMessages.length > 0 && (
            <ul data-testid="hokudai-import-file-messages" className="space-y-0.5 text-xs font-bold text-amber-800">
              {fileMessages.map((message, i) => (
                <li key={i} className="break-words">{message}</li>
              ))}
            </ul>
          )}

          {doneMessage && (
            <p data-testid="hokudai-import-done" className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-sm font-bold text-emerald-800">
              {doneMessage}
            </p>
          )}

          {plan && counts && (
            <section data-testid="hokudai-import-plan" className="rounded-2xl border border-amber-200 bg-amber-50/60 px-4 py-3">
              <p className="text-sm font-extrabold text-slate-800">
                保存前の確認：新規問題 {counts.newMaterials}件・重複問題 {counts.duplicateMaterials}件・
                取り込めない問題 {counts.invalidMaterials}件／新規候補 {counts.newUnitCandidates}件・
                重複候補 {counts.duplicateUnitCandidates}件・却下済み候補 {counts.rejectedUnitCandidates}件・
                取り込めない候補 {counts.invalidUnitCandidates}件・警告 {counts.warnings}件
              </p>
              <ul className="mt-2 space-y-0.5 text-xs font-bold text-slate-700 max-h-64 overflow-y-auto">
                {plan.lines.map((line, i) => (
                  <li key={i} className="whitespace-pre-wrap break-words">{line}</li>
                ))}
              </ul>
            </section>
          )}

          <div className="flex flex-wrap gap-2 pb-2">
            <button
              type="button"
              data-testid="hokudai-import-confirm"
              disabled={!canImport}
              onClick={() => void handleImport()}
              className="min-h-[44px] px-5 py-2.5 rounded-full bg-teal-700 text-white text-sm font-extrabold shadow-2xs enabled:hover:bg-teal-800 disabled:opacity-40 enabled:cursor-pointer"
            >
              {busy ? '取り込み中…' : 'この内容で取り込む'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 py-2.5 rounded-full bg-white border border-slate-300 text-slate-600 text-sm font-extrabold cursor-pointer"
            >
              やめる
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
