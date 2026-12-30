/**
 * Google AI Studio の新規チャットへのリンク（v325）。
 * 飛び先はアプリ既存の AI Studio ボタン（App.tsx 等）と同じアカウントの新規チャット。
 * 新しいタブで開き、アプリの画面はそのまま残す。
 */
export const AI_STUDIO_NEW_CHAT_URL = 'https://aistudio.google.com/u/2/prompts/new_chat';

export function openAiStudioNewChat(): void {
  window.open(AI_STUDIO_NEW_CHAT_URL, '_blank', 'noopener,noreferrer');
}

/**
 * v382: ?prompt= でプロンプトを入力済みにして開く。
 * 上限の目安は約12000字（プロンプト文字数で判定する。エンコード後URL長では
 * 判定しない）。超えたら null を返し、呼び出し側が文字コピーへ切り替える。
 */
export const AI_STUDIO_PROMPT_MAX_CHARS = 12000;

export function buildAiStudioPromptUrl(promptText: string): string | null {
  if (!promptText || promptText.length > AI_STUDIO_PROMPT_MAX_CHARS) return null;
  return `${AI_STUDIO_NEW_CHAT_URL}?prompt=${encodeURIComponent(promptText)}`;
}

/** プロンプト入力済みで開けたら true、長すぎて開けなかったら false（何も開かない） */
export function openAiStudioWithPrompt(promptText: string): boolean {
  const url = buildAiStudioPromptUrl(promptText);
  if (!url) return false;
  window.open(url, '_blank', 'noopener,noreferrer');
  return true;
}
