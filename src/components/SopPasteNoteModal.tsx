import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ClipboardPaste, FileArchive, FileText, FileUp, Trash2, X } from 'lucide-react';
import JSZip from 'jszip';
import { cleanAiNoteOutput, suggestNoteTitle } from '../lib/sopReturn';
import { confirmDialog } from './ui/confirm-dialog';

interface SopPasteNoteModalProps {
  isOpen: boolean;
  theme: string;
  onClose: () => void;
  onCreate: (title: string, content: string) => void;
  onCreateMany?: (notes: { title: string; content: string }[]) => void;
  /** 取り込むタイトルのうち、同タイトルの既存ノートを上書きすることになるものを返す（事前確認用） */
  getOverwriteTargets?: (titles: string[]) => { title: string; duplicate: boolean }[];
}

interface ZipNoteEntry {
  fileName: string;
  title: string;
  content: string;
}

/**
 * AI Studio 等で生成した SOP ノートの出力を貼り付けて、そのまま経験則ノート化するモーダル。
 * 前置き・全体フェンスは自動で取り除き、タイトルはテーマ or 最初の見出しから提案する。
 */
export const SopPasteNoteModal: React.FC<SopPasteNoteModalProps> = ({ isOpen, theme, onClose, onCreate, onCreateMany, getOverwriteTargets }) => {
  const [rawText, setRawText] = useState('');
  const [title, setTitle] = useState('');
  const [titleEdited, setTitleEdited] = useState(false);
  const [clipboardNote, setClipboardNote] = useState('');
  const [loadedFileName, setLoadedFileName] = useState('');
  const [fileTitleBase, setFileTitleBase] = useState('');
  const [fileNote, setFileNote] = useState('');
  const [zipNotes, setZipNotes] = useState<ZipNoteEntry[]>([]);
  const [zipSourceName, setZipSourceName] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setRawText('');
      setTitle(theme || '');
      setTitleEdited(false);
      setClipboardNote('');
      setLoadedFileName('');
      setFileTitleBase('');
      setFileNote('');
      setZipNotes([]);
      setZipSourceName('');
      setTimeout(() => textareaRef.current?.focus(), 60);
    }
  }, [isOpen, theme]);

  const cleaned = useMemo(() => cleanAiNoteOutput(rawText), [rawText]);
  const removedChars = rawText.trim().length - cleaned.length;

  // テーマが無く、タイトルをまだ手で直していない場合は、内容の見出し→ファイル名の順で自動提案
  useEffect(() => {
    if (!theme && !titleEdited && cleaned) {
      const suggested = suggestNoteTitle(cleaned, '');
      if (suggested) setTitle(suggested);
      else if (fileTitleBase) setTitle(fileTitleBase);
    }
  }, [cleaned, theme, titleEdited, fileTitleBase]);

  if (!isOpen) return null;

  const handleClipboardPaste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        setRawText(text);
        setLoadedFileName('');
        setFileTitleBase('');
        setClipboardNote('');
        setZipNotes([]);
        setZipSourceName('');
        return;
      }
      setClipboardNote('クリップボードが空でした。下の欄に直接貼り付けてください。');
    } catch {
      setClipboardNote('この環境では自動読み取りができません。下の欄に直接貼り付けてください。');
      textareaRef.current?.focus();
    }
  };

  const handleZipSelect = async (file: File) => {
    try {
      const zip = await JSZip.loadAsync(file);
      const names = Object.keys(zip.files)
        .filter((name) => {
          if (zip.files[name].dir) return false;
          if (name.startsWith('__MACOSX')) return false;
          if (name.split('/').some((seg) => seg.startsWith('.'))) return false;
          return /\.(md|markdown|txt)$/i.test(name);
        })
        .sort((a, b) => a.localeCompare(b, 'ja'));
      const entries: ZipNoteEntry[] = [];
      for (const name of names) {
        const text = await zip.files[name].async('string');
        const entryCleaned = cleanAiNoteOutput(text);
        if (!entryCleaned.trim()) continue;
        const baseName = name.split('/').pop() || name;
        const titleBase = baseName.replace(/\.(md|markdown|txt)$/i, '').trim();
        entries.push({
          fileName: baseName,
          title: suggestNoteTitle(entryCleaned, '') || titleBase || '新しいSOPノート',
          content: entryCleaned,
        });
      }
      if (!entries.length) {
        setFileNote('ZIPの中に、ノートにできる .md / .txt ファイルがありませんでした。');
        return;
      }
      setZipNotes(entries);
      setZipSourceName(file.name);
      setRawText('');
      setLoadedFileName('');
      setFileTitleBase('');
      setFileNote('');
      setClipboardNote('');
    } catch {
      setFileNote('ZIPファイルを読み込めませんでした。別のファイルで試してください。');
    }
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // 同じファイルを選び直せるよう、input の値は毎回リセットする
    e.target.value = '';
    if (!file) return;
    if (/\.zip$/i.test(file.name)) {
      await handleZipSelect(file);
      return;
    }
    if (!/\.(md|markdown|txt)$/i.test(file.name)) {
      setFileNote('Markdown（.md）かテキスト（.txt）、またはZIPファイルを選んでください。');
      return;
    }
    try {
      const text = await file.text();
      if (!text.trim()) {
        setFileNote('ファイルが空でした。中身のあるファイルを選んでください。');
        return;
      }
      setRawText(text);
      setLoadedFileName(file.name);
      setFileTitleBase(file.name.replace(/\.(md|markdown|txt)$/i, '').trim());
      setFileNote('');
      setClipboardNote('');
      setZipNotes([]);
      setZipSourceName('');
    } catch {
      setFileNote('ファイルを読み込めませんでした。別のファイルで試してください。');
    }
  };

  // 上書きになるタイトルがある時だけ、取り込み前にまとめて確認する（無ければ確認なし）
  const confirmOverwriteIfNeeded = async (titles: string[]): Promise<boolean> => {
    if (!getOverwriteTargets) return true;
    const targets = getOverwriteTargets(titles);
    if (!targets.length) return true;
    const lines: string[] = [
      '次のノートは同タイトルがあるため、上書き更新されます：',
      ...targets.map((t) => `・${t.title}`),
      '',
      '本文だけが置き換わり、分野タグ・大分類・関連問題は今のまま残ります。',
    ];
    targets
      .filter((t) => t.duplicate)
      .forEach((t) => lines.push(`※「${t.title}」は同タイトルが複数あるため、最も新しい1件を更新します`));
    return confirmDialog({
      title: '同タイトルのノートを上書きしますか？',
      message: lines.join('\n'),
      confirmText: '上書きして取り込む',
      cancelText: 'やめる',
    });
  };

  const handleCreateMany = async () => {
    const notes = zipNotes
      .filter((n) => n.content.trim())
      .map((n) => ({
        title: n.title.trim() || n.fileName.replace(/\.(md|markdown|txt)$/i, '').trim() || '新しいSOPノート',
        content: n.content,
      }));
    if (!notes.length) return;
    if (!(await confirmOverwriteIfNeeded(notes.map((n) => n.title)))) return;
    if (onCreateMany) {
      onCreateMany(notes);
    } else {
      notes.forEach((n) => onCreate(n.title, n.content));
    }
  };

  const handleCreate = async () => {
    if (!cleaned) return;
    const finalTitle = title.trim() || suggestNoteTitle(cleaned, theme) || fileTitleBase || '新しいSOPノート';
    if (!(await confirmOverwriteIfNeeded([finalTitle]))) return;
    onCreate(finalTitle, cleaned);
  };

  return (
    <div className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-0 sm:p-6" onClick={onClose}>
      <div
        className="bg-white w-full max-w-2xl max-h-[92vh] flex flex-col rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 bg-indigo-600 text-white shrink-0">
          <div className="min-w-0">
            <div className="font-extrabold text-sm flex items-center gap-2">
              <ClipboardPaste className="w-4 h-4 shrink-0" />
              <span>AIの出力を貼ってノート化</span>
            </div>
            <div className="text-[11px] text-indigo-100 mt-0.5 truncate">
              前置きや ``` の包みは自動で取り除きます{theme ? ` ／ テーマ: ${theme}` : ''}
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-white/20 transition-colors cursor-pointer shrink-0" aria-label="閉じる">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-3 overflow-y-auto">
          <div>
            <label className="text-[11px] font-extrabold text-slate-500 tracking-wide">ノートのタイトル</label>
            <input
              type="text"
              value={title}
              onChange={(e) => { setTitle(e.target.value); setTitleEdited(true); }}
              placeholder="例: はさみうち"
              className="mt-1 w-full border border-slate-300 rounded-xl px-3 py-2 text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-400"
            />
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <label className="text-[11px] font-extrabold text-slate-500 tracking-wide">AIの出力（Markdown）</label>
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="text-[11px] font-extrabold text-indigo-700 bg-white hover:bg-indigo-50 border-2 border-indigo-400 rounded-lg px-2.5 py-1 flex items-center gap-1 cursor-pointer transition-colors"
                >
                  <FileUp className="w-3.5 h-3.5" />
                  .md / ZIPファイルを選ぶ
                </button>
                <button
                  type="button"
                  onClick={handleClipboardPaste}
                  className="text-[11px] font-extrabold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-lg px-2.5 py-1 flex items-center gap-1 cursor-pointer transition-colors"
                >
                  <ClipboardPaste className="w-3.5 h-3.5" />
                  クリップボードから貼り付け
                </button>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".md,.markdown,.txt,.zip,text/markdown,text/plain,application/zip,application/x-zip-compressed"
                className="hidden"
                onChange={handleFileSelect}
              />
            </div>
            <textarea
              ref={textareaRef}
              value={rawText}
              onChange={(e) => { setRawText(e.target.value); setLoadedFileName(''); setZipNotes([]); setZipSourceName(''); }}
              placeholder="AI Studio でコピーした出力を、ここに貼り付けてください"
              className="mt-1 w-full h-56 sm:h-64 border border-slate-300 rounded-xl px-3 py-2 text-[13px] leading-relaxed font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-400 resize-y"
            />
            {clipboardNote && <div className="mt-1 text-[11px] text-amber-700 font-bold">{clipboardNote}</div>}
            {fileNote && <div className="mt-1 text-[11px] text-amber-700 font-bold">{fileNote}</div>}
            {loadedFileName && rawText.trim() && (
              <div className="mt-1.5 text-[11px] text-emerald-700 font-bold">✓ {loadedFileName} を読み込みました</div>
            )}
            {rawText.trim() && (
              <div className="mt-1.5 text-[11px] text-slate-500 font-bold flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5 text-slate-500" />
                <span>
                  整形後の本文: {cleaned.length.toLocaleString()} 字
                  {removedChars > 0 ? `（前置き等 ${removedChars.toLocaleString()} 字を除去）` : ''}
                </span>
              </div>
            )}
            {zipNotes.length > 0 && (
              <div className="mt-2 border border-indigo-200 rounded-xl bg-indigo-50/60 p-3 space-y-2">
                <div className="text-[11px] text-emerald-700 font-bold flex items-center gap-1.5">
                  <FileArchive className="w-3.5 h-3.5" />
                  <span>✓ {zipSourceName} から {zipNotes.length} 枚のノートを読み込みました</span>
                </div>
                {zipNotes.map((entry, idx) => (
                  <div key={`${entry.fileName}-${idx}`} className="flex items-center gap-2 bg-white border border-slate-200 rounded-lg px-2.5 py-2">
                    <div className="flex-1 min-w-0">
                      <input
                        type="text"
                        value={entry.title}
                        onChange={(e) => setZipNotes((prev) => prev.map((n, i) => (i === idx ? { ...n, title: e.target.value } : n)))}
                        className="w-full text-[13px] font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-400 rounded px-1 py-0.5"
                        aria-label={`ノート${idx + 1}のタイトル`}
                      />
                      <div className="text-[10px] text-slate-500 font-bold truncate px-1">
                        {entry.fileName} ／ {entry.content.length.toLocaleString()} 字
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setZipNotes((prev) => prev.filter((_, i) => i !== idx))}
                      className="p-1.5 rounded-lg text-slate-500 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer shrink-0"
                      aria-label={`${entry.fileName} を取り込まない`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
                <div className="text-[10px] text-slate-500 font-bold">タイトルはその場で直せます。いらないノートは右のボタンで外せます。</div>
              </div>
            )}
          </div>
        </div>

        <div className="px-4 sm:px-5 py-3 border-t border-slate-200 flex gap-2 shrink-0 bg-slate-50">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs font-extrabold cursor-pointer hover:bg-slate-100 transition-colors"
          >
            キャンセル
          </button>
          {zipNotes.length > 0 ? (
            <button
              type="button"
              onClick={handleCreateMany}
              disabled={zipNotes.some((n) => !n.title.trim())}
              className="flex-1 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-xs font-extrabold cursor-pointer transition-colors shadow-sm"
            >
              {zipNotes.length}枚のノートをまとめて作成
            </button>
          ) : (
            <button
              type="button"
              onClick={handleCreate}
              disabled={!cleaned}
              className="flex-1 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-xs font-extrabold cursor-pointer transition-colors shadow-sm"
            >
              この内容で経験則ノートを作成
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
