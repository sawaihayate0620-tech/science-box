/**
 * ノート自体へのコメント（v322〜）。
 * 経験則ノート／マイルールを開いた画面の下に出す欄。
 * 「分かりにくい」ワンタップと、自由文を書いて付ける両方。
 * 保存は v321 の noteComments に scope:'note'・quoteText:'' で入れる
 * （本文の箇所へのコメントと区別でき、同期・マージ・削除伝播は同じ）。
 */
import React, { useCallback, useMemo, useState } from 'react';
import PixelIcon from './PixelIcon';
import { MessageCircle } from 'lucide-react';
import type { CrossProblemNote, NoteComment } from '../types';
import {
  activeWholeNoteComments,
  createNoteCommentId,
  manualNoteCommentResolution,
  sanitizeNoteComments,
} from '../lib/noteAnnotations';
import { confirmDialog } from './ui/confirm-dialog';

interface NoteWholeCommentsProps {
  note: CrossProblemNote;
  onSaveNote: (note: CrossProblemNote) => void;
  testIdPrefix: string;
}

export default function NoteWholeComments({
  note,
  onSaveNote,
  testIdPrefix,
}: NoteWholeCommentsProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');

  const comments = useMemo(() => activeWholeNoteComments(note), [note]);
  const openCount = comments.filter((c) => c.status === 'open').length;

  const saveComments = useCallback(
    (next: NoteComment[]) => {
      onSaveNote({ ...note, noteComments: next, updatedAt: new Date().toISOString() });
    },
    [note, onSaveNote]
  );

  const addComment = useCallback(
    (text: string) => {
      const now = new Date().toISOString();
      const comment: NoteComment = {
        id: createNoteCommentId(),
        scope: 'note',
        quoteText: '',
        text,
        status: 'open',
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      };
      saveComments([...sanitizeNoteComments(note.noteComments), comment]);
      setDraft(null);
    },
    [note.noteComments, saveComments]
  );

  const updateComment = useCallback(
    (id: string, patch: Partial<NoteComment>) => {
      const now = new Date().toISOString();
      saveComments(
        sanitizeNoteComments(note.noteComments).map((c) =>
          c.id === id ? { ...c, ...patch, updatedAt: now } : c
        )
      );
    },
    [note.noteComments, saveComments]
  );

  return (
    <section
      data-testid={`${testIdPrefix}-whole-comments`}
      className="border border-yellow-200 bg-yellow-50/50 rounded-2xl p-4 sm:p-5 space-y-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-extrabold text-slate-800 flex items-center gap-1.5">
          <MessageCircle className="w-4 h-4 text-amber-600" />
          <span>このノートへのコメント</span>
        </h3>
        {openCount > 0 && (
          <span className="text-[10px] font-extrabold text-amber-800 bg-yellow-100 border border-yellow-300 px-1.5 py-0.5 rounded">
            <span className="inline-flex items-center gap-1"><PixelIcon name="chat" size={14} />未対応{openCount}件</span>
          </span>
        )}
      </div>

      {comments.length === 0 ? (
        <p className="text-xs text-slate-500">
          ノート全体が分かりにくい時は、ここに付けられます。
        </p>
      ) : (
        <ul className="space-y-2">
          {comments.map((c) => (
            <li
              key={c.id}
              data-testid={`${testIdPrefix}-whole-comment`}
              data-comment-id={c.id}
              className={`bg-white border border-yellow-200 rounded-xl px-3 py-2.5 space-y-2 ${
                c.status === 'resolved' ? 'opacity-55' : ''
              }`}
            >
              {editingId === c.id ? (
                <>
                  <textarea
                    data-testid={`${testIdPrefix}-whole-comment-edit-input`}
                    autoFocus
                    value={editText}
                    onChange={(e) => setEditText(e.target.value)}
                    className="w-full min-h-[72px] border border-slate-300 rounded-xl p-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-amber-300"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      data-testid={`${testIdPrefix}-whole-comment-edit-save-btn`}
                      disabled={!editText.trim()}
                      onClick={() => {
                        updateComment(c.id, { text: editText.trim() });
                        setEditingId(null);
                      }}
                      className="px-3.5 py-2 rounded-xl bg-amber-400 disabled:bg-slate-200 disabled:text-slate-500 text-slate-900 text-xs font-extrabold cursor-pointer"
                    >
                      保存する
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="px-3.5 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold cursor-pointer"
                    >
                      やめる
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p className="text-sm leading-relaxed break-words whitespace-pre-wrap text-slate-800">
                    {c.text}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-bold text-slate-500">
                      {c.status === 'resolved' ? '対応済み' : '未対応'}
                    </span>
                    <button
                      type="button"
                      data-testid={`${testIdPrefix}-whole-comment-resolve-btn`}
                      onClick={() =>
                        updateComment(
                          c.id,
                          c.status === 'resolved'
                            ? { status: 'open' }
                            : {
                                status: 'resolved',
                                resolution: manualNoteCommentResolution(
                                  new Date().toISOString()
                                ),
                              }
                        )
                      }
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-extrabold cursor-pointer"
                    >
                      {c.status === 'resolved' ? '未対応に戻す' : '対応済みにする'}
                    </button>
                    <button
                      type="button"
                      data-testid={`${testIdPrefix}-whole-comment-edit-btn`}
                      onClick={() => {
                        setEditingId(c.id);
                        setEditText(c.text);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-extrabold cursor-pointer"
                    >
                      編集
                    </button>
                    <button
                      type="button"
                      data-testid={`${testIdPrefix}-whole-comment-delete-btn`}
                      onClick={async () => {
                        if (
                          await confirmDialog({
                            message: 'このコメントを削除しますか？',
                            confirmText: '削除する',
                            danger: true,
                          })
                        ) {
                          updateComment(c.id, { deletedAt: new Date().toISOString() });
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-extrabold cursor-pointer"
                    >
                      削除
                    </button>
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      )}

      {draft !== null ? (
        <div className="space-y-2">
          <textarea
            data-testid={`${testIdPrefix}-whole-comment-input`}
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="ノート全体のどこが分かりにくいか書く"
            className="w-full min-h-[80px] border border-slate-300 rounded-xl p-3 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-amber-300"
          />
          <div className="flex gap-2">
            <button
              type="button"
              data-testid={`${testIdPrefix}-whole-comment-save-btn`}
              disabled={!draft.trim()}
              onClick={() => addComment(draft.trim())}
              className="px-4 py-2.5 rounded-xl bg-amber-400 disabled:bg-slate-200 disabled:text-slate-500 text-slate-900 text-sm font-extrabold cursor-pointer"
            >
              コメントを付ける
            </button>
            <button
              type="button"
              onClick={() => setDraft(null)}
              className="px-4 py-2.5 rounded-xl bg-white border border-slate-200 text-slate-700 text-sm font-bold cursor-pointer"
            >
              やめる
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            data-testid={`${testIdPrefix}-whole-comment-wakaranai-btn`}
            onClick={() => addComment('分かりにくい')}
            className="px-4 py-2.5 rounded-full bg-amber-400 hover:bg-amber-300 text-slate-900 text-sm font-extrabold cursor-pointer active:scale-95"
          >
            分かりにくい
          </button>
          <button
            type="button"
            data-testid={`${testIdPrefix}-whole-comment-write-btn`}
            onClick={() => setDraft('')}
            className="px-4 py-2.5 rounded-full bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 text-sm font-extrabold cursor-pointer active:scale-95"
          >
            コメントを書く
          </button>
        </div>
      )}
    </section>
  );
}
