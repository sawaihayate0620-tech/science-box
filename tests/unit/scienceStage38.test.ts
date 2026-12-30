import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { APP_VERSION } from '../../src/lib/appVersion';
const read=(p:string)=>readFileSync(new URL(`../../${p}`,import.meta.url),'utf8');
describe('science stage 38 main flow',()=>{
 it('版番号は50',()=>expect(APP_VERSION).toBe(51));
 it('今日のおすすめでは補助を畳む',()=>{const s=read('src/components/ReviewTab.tsx');expect(s).toContain('data-testid="review-small-units"');expect(s).toContain('<details');expect(s).toContain('補助：小さい単位を仕分ける');expect(s).toContain('補助：今日やる論述');expect(s).not.toContain('素材を追加する');});
 it('候補箱では一括承認と座標調整を畳む',()=>{const s=read('src/components/AgentProposalInbox.tsx');expect(s).toContain('agent-proposal-bulk-fold');expect(s).toContain('補助：隠す場所をずらす');expect(s).toContain('補助：読み始めピンをずらす');});
 it('問題詳細では類題と質問履歴を畳み、空状態から一覧へ戻れる',()=>{const s=read('src/App.tsx');expect(s).toContain('problem-recommendations-fold');expect(s).toContain('problem-chat-fold');expect(s).toContain('問題一覧へ');expect(s).toContain('設計図の記録');expect(s).not.toContain('演習タブのメモ演習モード');});
 it('検索と質問例は理科の言葉',()=>{expect(read('src/components/ProblemCatalogTab.tsx')).toContain('解説・読み始め');expect(read('src/components/ChatSection.tsx')).not.toContain('幾何的アプローチ');});
});
