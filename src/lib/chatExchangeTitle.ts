/**
 * 保存された質疑応答（外部AIへの質問 ＆ 質疑応答ログ保存）の
 * 折りたたみタイトルを作る（v361）。
 *
 * 閉じている時は君の質問だけをタイトルのように見せ、引用した
 * 疑問箇所は畳んで隠す。質問文の保存形式は
 *   【別解リクエスト】\n【疑問箇所】\n<引用>\n\n【質問】\n<質問>
 * のような形なので、【質問】より後ろだけを取り出す。
 */
export function chatExchangeTitle(userText: string | undefined | null): string {
  if (!userText) return '外部AIの返答';
  let text = userText.trim();
  text = text.replace(/^【別解リクエスト】\s*/, '');
  text = text.replace(/^【自分の別解検証】\s*/, '');
  const questionMatch = text.match(/^【疑問箇所】\n[\s\S]*?\n\n【質問】\n([\s\S]*)$/);
  if (questionMatch) {
    text = questionMatch[1].trim();
  } else if (text.startsWith('【疑問箇所】')) {
    // 【質問】が無い形は引用だけなので、タイトルには使わない
    return '疑問箇所についての質問';
  }
  const title = text
    .replace(/\$\$?([^$]*)\$\$?/g, '$1')
    .replace(/[*_`#>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return title || '外部AIへの質問';
}

/**
 * セクション移動メニューに出す、返答内の見出し名を整える（v361）。
 * 「1. 疑問の核心」のような番号や記号を外し、長すぎるものは切る。
 */
export function chatAnswerHeadingLabel(rawText: string): string {
  const label = rawText
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[^0-9０-９A-Za-zぁ-んァ-ヶ一-龠]*/, '')
    .replace(/^[0-9０-９]+[.．、)）]\s*/, '')
    .split(/[：:(（]/)[0]
    .trim();
  return label.slice(0, 24);
}
