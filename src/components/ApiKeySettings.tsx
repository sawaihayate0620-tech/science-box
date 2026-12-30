/**
 * APIキー管理の一本化（v296）。管理画面（データ管理）の中に置く。
 *
 * キーは2つだけ:
 * - 理科判定用（判定・検索・解説生成・文字起こし）
 * - 理科添削用（添削）
 * 保存先（localStorageキー名）は従来のままなので、既に入っているキーは
 * そのまま使える。端末内保存・同期対象外。値は全文表示せず末尾だけ伏せる。
 */
import React, { useState } from 'react';
import { KeyRound } from 'lucide-react';
import {
  clearStoredDecisionApiKey,
  getStoredDecisionApiKey,
  setStoredDecisionApiKey,
} from '../lib/decisionClient';
import { loadExamGradingApiKey, saveExamGradingApiKey } from '../lib/examGradingApi';

/** 散らばった旧キー欄から管理画面へ誘導するためのイベント */
export const OPEN_API_KEY_SETTINGS_EVENT = 'shisou:open-api-key-settings';

export function openApiKeySettings(): void {
  window.dispatchEvent(new CustomEvent(OPEN_API_KEY_SETTINGS_EVENT));
}

export function maskApiKey(key: string): string {
  if (!key) return '';
  return `••••${key.slice(-4)}`;
}

function KeyRow({
  testId,
  title,
  description,
  storedKey,
  onSave,
  onDelete,
}: {
  testId: string;
  title: string;
  description: string;
  storedKey: string;
  onSave: (key: string) => void;
  onDelete: () => void;
}) {
  const [input, setInput] = useState('');
  const [saved, setSaved] = useState(false);
  return (
    <div className="border border-slate-200 rounded-xl p-3 space-y-2 bg-white" data-testid={testId}>
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <p className="text-sm font-extrabold text-slate-800">{title}</p>
        <span
          className={`text-[11px] font-extrabold rounded-full px-2 py-0.5 ${
            storedKey
              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
              : 'bg-slate-100 text-slate-500 border border-slate-200'
          }`}
          data-testid={`${testId}-status`}
        >
          {storedKey ? `設定済み ${maskApiKey(storedKey)}` : '未設定'}
        </span>
      </div>
      <p className="text-[11px] text-slate-500 leading-relaxed">{description}</p>
      <div className="flex gap-2">
        <input
          type="password"
          autoComplete="off"
          value={input}
          onChange={(e) => {
            setInput(e.target.value);
            setSaved(false);
          }}
          placeholder={storedKey ? '新しいキーを貼り付けて貼り替え' : 'AI Studioで発行したキーを貼り付け'}
          data-testid={`${testId}-input`}
          className="flex-1 min-w-0 min-h-[44px] rounded-xl border border-slate-300 focus:border-blue-500 outline-none px-3 py-2 text-base sm:text-xs font-mono"
        />
        <button
          type="button"
          disabled={!input.trim()}
          data-testid={`${testId}-save`}
          onClick={() => {
            onSave(input.trim());
            setInput('');
            setSaved(true);
          }}
          className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-white text-xs font-extrabold cursor-pointer active:scale-95 transition-all"
        >
          保存
        </button>
        {storedKey && (
          <button
            type="button"
            data-testid={`${testId}-delete`}
            onClick={() => {
              onDelete();
              setSaved(false);
            }}
            className="min-h-[44px] px-3 py-2 rounded-xl bg-white border border-rose-200 text-rose-600 text-xs font-extrabold cursor-pointer active:scale-95 transition-all"
          >
            削除
          </button>
        )}
      </div>
      {saved && <p className="text-[11px] font-bold text-emerald-700">保存しました。</p>}
    </div>
  );
}

export const ApiKeySettings: React.FC = () => {
  const [, setTick] = useState(0);
  const refresh = () => setTick((n) => n + 1);
  return (
    <div
      className="border border-slate-200 rounded-2xl p-4 space-y-3 bg-gradient-to-b from-blue-50/30 to-white"
      data-testid="api-key-settings"
    >
      <div className="space-y-0.5">
        <h4 className="font-extrabold text-slate-900 text-sm flex items-center gap-1.5">
          <KeyRound className="w-4 h-4 text-blue-600" />
          APIキー
        </h4>
        <p className="text-[11px] text-slate-500 leading-relaxed">
          キーはこの端末の中だけに保存され、同期には載りません。端末ごとに設定が必要です。
          <a
            href="https://aistudio.google.com/apikey"
            target="_blank"
            rel="noopener noreferrer"
            className="text-blue-700 font-bold underline ml-1"
          >
            AI Studioでキーを発行
          </a>
        </p>
      </div>
      <KeyRow
        testId="api-key-math"
        title="理科判定用"
        description="判定（AI精査）・AIで探す・解説生成・文字起こしで使います。"
        storedKey={getStoredDecisionApiKey() || ''}
        onSave={(key) => {
          setStoredDecisionApiKey(key);
          refresh();
        }}
        onDelete={() => {
          clearStoredDecisionApiKey();
          refresh();
        }}
      />
      <KeyRow
        testId="api-key-grading"
        title="理科添削用（添削）"
        description="本番セットのメモ評価・採点で使います。"
        storedKey={loadExamGradingApiKey()}
        onSave={(key) => {
          saveExamGradingApiKey(key);
          refresh();
        }}
        onDelete={() => {
          saveExamGradingApiKey('');
          refresh();
        }}
      />
    </div>
  );
};

/** 旧キー欄の代わりに置く誘導（入力欄は管理画面だけ） */
export const ApiKeySettingsGuide: React.FC<{ label?: string }> = ({
  label = 'APIキーは管理画面で設定してください',
}) => (
  <button
    type="button"
    data-testid="api-key-settings-guide"
    onClick={openApiKeySettings}
    className="inline-flex min-h-[44px] items-center gap-1.5 px-3 py-2 bg-white border border-slate-300 text-slate-700 text-xs font-extrabold rounded-lg cursor-pointer active:scale-95 transition-all"
  >
    <KeyRound className="w-3.5 h-3.5" />
    {label}
  </button>
);
