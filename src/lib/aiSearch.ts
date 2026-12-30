import type { MathProblem } from '../types';
import { parseProblemFields } from './tagUtils';
import { splitMetaSolutionRules } from './metaRules';

/**
 * ふわふわ検索まわり。
 * - suggestSearchTerms: 「もしかして」用。君の問題の中に実際にある言葉から、
 *   検索語に近いものを提案する（端末内のみ・AIなし）。
 * - pickAiSearchCandidates + runAiSearch: 「AIで探す」用。端末内で候補を絞ってから、
 *   生成AI（君のキー・無料枠）に選ばせる。
 */

export const AI_SEARCH_MODEL = 'gemini-3.1-flash-lite';
const GENERATE_ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${AI_SEARCH_MODEL}:generateContent`;

function normalize(str?: string | null): string {
  if (!str) return '';
  return str.normalize('NFKC').toLowerCase();
}

// ProblemList の検索と同じ「意味を持たない文字」を落とす
const LIGHT_CHARS_RE = /[するさされしすたてでのをにはがとへも\s、。・「」『』（）(){}:：;；!?！？]/g;
function stripLight(str: string): string {
  return str.replace(LIGHT_CHARS_RE, '');
}

function bigrams(str: string): Set<string> {
  const out = new Set<string>();
  for (let i = 0; i + 2 <= str.length; i++) out.add(str.slice(i, i + 2));
  return out;
}

/** a の2文字片のうち b にも現れる割合（0..1） */
function bigramOverlap(a: string, b: string): number {
  const ga = bigrams(a);
  if (ga.size === 0) return 0;
  const gb = bigrams(b);
  let hit = 0;
  for (const g of ga) if (gb.has(g)) hit++;
  return hit / ga.size;
}

// ---------------------------------------------------------------------------
// もしかして: 検索語に近い「実際にある言葉」を提案する
// ---------------------------------------------------------------------------

// v275: 語彙とヒット確認用テキストは problems 配列ごとに1回だけ作って使い回す。
// 以前は呼び出しのたびに全問題を走査し、候補ごとに解説全文へ助詞落とし
// 正規表現を回していたため、結果が薄い検索で数秒〜十数秒固まっていた。
// ヒット確認の対象からも解説全文（analysisResult）を外した。
type SuggestIndex = { vocab: string[]; texts: string[]; strippedTexts: string[] };
const suggestIndexCache = new WeakMap<MathProblem[], SuggestIndex>();

function getSuggestIndex(problems: MathProblem[]): SuggestIndex {
  const cached = suggestIndexCache.get(problems);
  if (cached) return cached;
  const vocabSet = new Set<string>();
  for (const p of problems) {
    for (const f of parseProblemFields(p.field)) {
      const t = (f || '').trim();
      if (t) vocabSet.add(t);
    }
    const univ = (p.university || '').trim();
    if (univ) vocabSet.add(univ);
    for (const r of splitMetaSolutionRules(p.metaSolutionRule || '')) {
      const t = (r.trigger || '').replace(/[\s　]+/g, ' ').trim();
      if (t.length >= 2 && t.length <= 24) vocabSet.add(t);
      // 行動側にも「ファクシミリの原理」のような技法名が入っているので、
      // 区切りで割った短い片も語彙に入れる
      const act = (r.action || '').replace(/[\s　]+/g, ' ').trim();
      for (const chunk of act.split(/[、。・「」『』（）()/:：]/)) {
        const c = chunk.trim();
        if (c.length >= 2 && c.length <= 16) vocabSet.add(c);
      }
    }
  }
  const texts = problems.map((p) =>
    normalize(
      [p.title, p.field, p.university, p.breakthroughPoint, p.problemText, p.metaSolutionRule]
        .filter(Boolean)
        .join(' ')
    )
  );
  const index: SuggestIndex = {
    vocab: [...vocabSet],
    texts,
    strippedTexts: texts.map((t) => stripLight(t)),
  };
  suggestIndexCache.set(problems, index);
  return index;
}

export function suggestSearchTerms(query: string, problems: MathProblem[], limit = 3): string[] {
  const tokens = normalize(query).split(/\s+/).map((t) => t.trim()).filter(Boolean);
  if (tokens.length === 0) return [];
  const { vocab, texts, strippedTexts } = getSuggestIndex(problems);

  type Cand = { term: string; overlap: number; hits: number };
  const rough: { term: string; overlap: number }[] = [];
  for (const term of vocab) {
    const nt = normalize(term);
    if (tokens.includes(nt)) continue;
    const st = stripLight(nt);
    if (st.length < 2) continue;
    let best = 0;
    for (const tok of tokens) {
      const sTok = stripLight(tok);
      if (sTok.length < 2) continue;
      let o = bigramOverlap(sTok, st);
      if (st.includes(sTok) || (sTok.length >= 3 && sTok.includes(st) && st.length >= 3)) {
        o = Math.max(o, 0.6);
      }
      // 「通過する範囲」と「通過領域」のように頭の2文字が同じで一部が重なる場合も拾う
      if (o >= 0.33 && sTok.slice(0, 2) === st.slice(0, 2)) {
        o = Math.max(o, 0.45);
      }
      if (o > best) best = o;
    }
    if (best >= 0.45) rough.push({ term, overlap: best });
  }
  rough.sort((a, b) => b.overlap - a.overlap);

  // 上位だけ実ヒット数を確認する（タイトル・分野・出典・突破口・問題文）
  const cands: Cand[] = [];
  for (const r of rough.slice(0, 10)) {
    const nt = normalize(r.term);
    const st = stripLight(nt);
    let hits = 0;
    for (let i = 0; i < texts.length; i++) {
      if (texts[i].includes(nt) || strippedTexts[i].includes(st)) hits++;
    }
    if (hits > 0) cands.push({ term: r.term, overlap: r.overlap, hits });
  }
  cands.sort((a, b) => b.overlap - a.overlap || b.hits - a.hits);
  return cands.slice(0, limit).map((c) => c.term);
}

// ---------------------------------------------------------------------------
// AIで探す: 端末内で候補を絞る
// ---------------------------------------------------------------------------

export interface AiSearchCandidate {
  problem: MathProblem;
  score: number;
}

const STOP_FRAGMENTS = new Set(['問題', 'やつ', '聞く', 'もの', 'こと', 'とき', 'ため', 'について', 'という', 'みたいな', '感じ']);

/** スペースで割った言葉に加えて、助詞で割った中身の言葉も取り出す（文で探す用） */
function contentTokens(query: string): string[] {
  const nq = normalize(query);
  const out = new Set<string>();
  for (const t of nq.split(/\s+/)) {
    const x = t.trim();
    if (x) out.add(x);
  }
  for (const frag of nq.split(/[がをにのはへとでや、。・「」『』（）()\s]+/)) {
    const f = frag.trim();
    if (f.length >= 2 && !STOP_FRAGMENTS.has(f)) out.add(f);
  }
  return [...out];
}

export function pickAiSearchCandidates(query: string, problems: MathProblem[], limit = 40): AiSearchCandidate[] {
  const nq = normalize(query);
  const effectiveTokens = contentTokens(query);
  const qStripped = stripLight(nq);
  const scored: AiSearchCandidate[] = [];
  for (const p of problems) {
    const title = normalize(p.title);
    const field = normalize(p.field);
    const univ = normalize(p.university);
    const bt = normalize(p.breakthroughPoint);
    const stmt = normalize(p.problemText);
    const btStripped = stripLight(bt);
    const stmtStripped = stripLight(stmt);
    let score = 0;
    for (const tok of effectiveTokens) {
      if (!tok) continue;
      if (title.includes(tok) || field.includes(tok) || univ.includes(tok)) score += 4;
      else if (bt.includes(tok)) score += 3;
      else if (stmt.includes(tok)) score += 2;
      const st = stripLight(tok);
      if (st.length >= 2 && st !== tok) {
        if (btStripped.includes(st) || stmtStripped.includes(st)) score += 1.5;
      }
      if (tok.length >= 4) {
        score += bigramOverlap(tok, bt + ' ' + stmt) * 2;
      }
    }
    if (qStripped.length >= 4) {
      score += bigramOverlap(qStripped, btStripped) * 3;
      score += bigramOverlap(qStripped, stmtStripped) * 1.5;
    }
    if (score > 0) scored.push({ problem: p, score });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit);
}

// ---------------------------------------------------------------------------
// AIで探す: 生成AIに候補から選ばせる
// ---------------------------------------------------------------------------

export interface AiSearchPick {
  problemId: string;
  reason: string;
}

export async function runAiSearch(
  apiKey: string,
  query: string,
  candidates: AiSearchCandidate[]
): Promise<AiSearchPick[]> {
  const lines = candidates.map((c, i) => {
    const p = c.problem;
    const bt = (p.breakthroughPoint || '').replace(/\s+/g, ' ').slice(0, 90);
    const stmt = (p.problemText || '').replace(/\s+/g, ' ').slice(0, 140);
    return `${i + 1}. 「${p.title || ''}」 分野:${p.field || ''} 出典:${p.university || ''} 突破口:${bt} 問題文:${stmt}`;
  });
  const prompt = [
    'あなたは理科の問題集の検索係です。ユーザーは探している問題をあいまいな言葉で説明します。',
    '候補の中から、説明に合う可能性が高い問題を最大8件、合う順に選んでください。',
    '理由は25字以内で、説明のどの部分に合うかを書いてください。合うものが無ければ picks は空にしてください。',
    '',
    `探している問題の説明: 「${query}」`,
    '',
    '候補:',
    ...lines,
    '',
    '出力は次のJSONだけにしてください: {"picks":[{"n":候補の番号,"reason":"理由"}]}',
  ].join('\n');

  let res: Response | null = null;
  try {
    res = await fetch(GENERATE_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0.2 },
      }),
    });
  } catch {
    res = null;
  }
  if (!res) throw new Error('通信に失敗しました。接続を確認して再試行してください。');
  if (res.status === 429) {
    throw new Error('無料枠の上限に達しました。少し時間をおいてから再試行してください。');
  }
  if (res.status === 400 || res.status === 401 || res.status === 403) {
    throw new Error('APIキーが使えませんでした。AI精査と同じキーが入っているか確認してください。');
  }
  if (!res.ok) throw new Error(`AI検索に失敗しました（${res.status}）。時間をおいて再試行してください。`);

  const data: any = await res.json().catch(() => null);
  const parts: any[] = data?.candidates?.[0]?.content?.parts || [];
  const text = parts.map((p) => (typeof p?.text === 'string' ? p.text : '')).join('');
  let parsed: any = null;
  try {
    parsed = JSON.parse(text.replace(/```json|```/g, '').trim());
  } catch {
    parsed = null;
  }
  const rawPicks: any[] = Array.isArray(parsed?.picks) ? parsed.picks : [];
  const picks: AiSearchPick[] = [];
  for (const rp of rawPicks) {
    const n = typeof rp?.n === 'number' ? rp.n : NaN;
    if (!Number.isFinite(n) || n < 1 || n > candidates.length) continue;
    picks.push({
      problemId: candidates[n - 1].problem.id,
      reason: typeof rp?.reason === 'string' ? rp.reason : '',
    });
  }
  return picks;
}
