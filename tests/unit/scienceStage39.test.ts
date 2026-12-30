import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { APP_VERSION } from '../../src/lib/appVersion';
import { selectSmallUnitsForReview } from '../../src/lib/smallUnits';
import { selectTodayDiscourse } from '../../src/lib/discourseShelf';
import { sanitizeAgentInboxDoc } from '../../src/lib/agentInbox';
const read=(p:string)=>readFileSync(new URL(`../../${p}`,import.meta.url),'utf8');
const unit=(id:string,kind:any,answer:string)=>({id,prompt:id,answer,status:'unseen',kind,createdAt:'2026-01-01T00:00:00Z',updatedAt:'2026-01-01T00:00:00Z'} as any);
describe('science stage 39 stuck points',()=>{
 it('版番号は50',()=>expect(APP_VERSION).toBe(59));
 it('裏が空の単位と論述は仕分け上限に入らない',()=>{
  const problems=[{id:'p1',title:'p',field:'生物',smallUnits:[unit('empty',undefined,''),unit('ok',undefined,'答え'),unit('disc','discourse','骨組み')]}] as any;
  expect(selectSmallUnitsForReview(problems,20,new Date('2026-01-02')).map(x=>x.unit.id)).toEqual(['ok']);
  expect(selectTodayDiscourse(problems,5,new Date('2026-01-02'),'').map(x=>x.unit.id)).toEqual(['disc']);
 });
 it('候補箱は中身を最初から開く',()=>{const s=read('src/components/AgentProposalInbox.tsx');expect(s).toContain('agent-proposal-preview-');expect(s).toContain('中身（承認前に確認）');});
 it('却下と同じ提案は別IDでも再提案されない',()=>{
  const base={kind:'small-unit',problemId:'p1',unitPrompt:'問い',unitAnswer:'答え',proposer:'巡回',createdAt:'2026-01-01T00:00:00Z'};
  const doc=sanitizeAgentInboxDoc({versionId:'x',updatedAt:'2026-01-01T00:00:00Z',proposals:[{...base,id:'a',status:'rejected'},{...base,id:'b',status:'pending'}],prunedProposalIds:[]});
  expect(doc?.proposals.map(p=>p.id)).toEqual(['a']);
 });
});
