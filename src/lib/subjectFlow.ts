import type { MathProblem, ScienceSubject } from '../types';
import { subjectOfProblem } from './subjectPayload';

/**
 * 科目ごとの「解く順」（v40）。
 * 化学の計算・反応、生物の実験・論述、物理の図、地学の図表で、
 * 問題文の直後に次の一手だけを示す。答え・解説・採点観点は出さない。
 * 図と小さい単位は補助のままで、ここは問題を解く導線だけを整える。
 */
export const SUBJECT_SOLVING_STEPS: Record<ScienceSubject, string[]> = {
  '化学': ['反応式と係数を書く', '物質量に直す', '条件と生成物を確かめる', '単位・有効数字で検算する'],
  '生物': ['対照との差を見る', '変えた条件／そろえた条件／測ったものを分ける', '因果の向きを言葉にする', '論述は書いてから採点観点と比べる'],
  '物理': ['白図に力・軸・電流を描く', '法則の適用条件を確かめる', '向きを決めて立式する', '単位・次元で検算する'],
  '地学': ['図表の題と軸・凡例を見る', '読み始めを決める', '順序の根拠を拾う', '結論を根拠とセットで言う'],
};

/** 問題の図が無い時に、止まらず紙・手書きで進めるための1行。 */
export const SUBJECT_FIGURE_MISSING_NOTICE: Record<ScienceSubject, string> = {
  '化学': '装置図・グラフが未登録でも、反応式と物質量の表を紙に書いて進める。図を入れれば問題文の下に出る。',
  '生物': '実験図・経路図が未登録でも、対照と変数の表を紙に書いて進める。図を入れれば問題文の下に出る。',
  '物理': '問題の図が未登録でも、白図を紙・手書きに描いて進める。図を入れれば問題文の下に出て、白図と正解図を重ねられる。',
  '地学': '図表が未登録でも、軸・凡例・読み始めを紙に写して進める。図表を入れれば問題文の下に出る。',
};

export interface SubjectSolvingFlow {
  subject: ScienceSubject;
  steps: string[];
  hasFigure: boolean;
  figureMissingNotice?: string;
  /** 地学だけ: 登録済みの図表の型名（罠や結論は出さない） */
  chartType?: string;
}

export function subjectSolvingFlow(
  problem: Pick<MathProblem, 'field' | 'subjectPayload' | 'problemFile'> | undefined,
): SubjectSolvingFlow | undefined {
  const subject = subjectOfProblem(problem);
  if (!subject) return undefined;
  const hasFigure = !!problem?.problemFile?.data;
  return {
    subject,
    steps: SUBJECT_SOLVING_STEPS[subject],
    hasFigure,
    figureMissingNotice: hasFigure ? undefined : SUBJECT_FIGURE_MISSING_NOTICE[subject],
    chartType: subject === '地学' ? problem?.subjectPayload?.earthChartType : undefined,
  };
}
