import { TriggerCard } from '../types';

export function parseTriggerCardsFromFlexibleText(text: string): TriggerCard[] {
  const trimmed = text.trim();
  if (!trimmed) return [];

  const cards: TriggerCard[] = [];

  // Try splitting by standard Markdown section dividers or card dividers
  const chunks = trimmed.split(/(?:\n\s*---\s*\n|\n\s*===\s*\n|\n\s*_{3,}\s*\n|\n\s*【カード\s*\d+】|\n\s*###\s*カード\s*\d+)/);

  for (const chunk of chunks) {
    const sec = chunk.trim();
    if (!sec) continue;

    // Check for TRIGGER / ACTION / TRAP in headers or key-value format
    const triggerMatch = sec.match(/(?:###\s*(?:🎯|1\.)?\s*(?:トリガー|TRIGGER|Trigger)|(?:^|\n)\s*(?:🎯\s*)?(?:TRIGGER|Trigger|トリガー)\s*[:：])\s*([^\n]+(?:\n(?!(?:###|ACTION|Action|💎|⚠️|TRAP|Trap|鉄則|初手|定石|落とし穴|悪手|(?:^|\n)\s*(?:TRIGGER|Trigger|トリガー)\s*[:：]))[^\n]+)*)/i);
    const actionMatch = sec.match(/(?:###\s*(?:💎|2\.)?\s*(?:初手|鉄則|アクション|定石|ACTION|Action)|(?:^|\n)\s*(?:💎\s*)?(?:ACTION|Action|アクション|初手|鉄則|定石)\s*[:：])\s*([^\n]+(?:\n(?!(?:###|TRIGGER|Trigger|🎯|⚠️|TRAP|Trap|悪手|落とし穴|注意点|(?:^|\n)\s*(?:ACTION|Action|初手)\s*[:：]))[^\n]+)*)/i);
    const trapMatch = sec.match(/(?:###\s*(?:⚠️|3\.)?\s*(?:悪手|落とし穴|注意点|TRAP|PITFALL|Trap|Pitfall)|(?:^|\n)\s*(?:⚠️\s*)?(?:TRAP|Trap|PITFALL|Pitfall|落とし穴|悪手|注意点)\s*[:：])\s*([^\n]+(?:\n(?!(?:###|TRIGGER|Trigger|🎯|💎|ACTION|Action|初手|鉄則|(?:^|\n)\s*(?:TRAP|Trap|落とし穴)\s*[:：]))[^\n]+)*)/i);

    if (triggerMatch || actionMatch) {
      const now = new Date().toISOString();
      const trig = triggerMatch ? triggerMatch[1].trim() : sec.slice(0, 60);
      const act = actionMatch ? actionMatch[1].trim() : '（アクション未指定）';
      const trp = trapMatch ? trapMatch[1].trim() : '';

      cards.push({
        id: `tc-imported-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`,
        trigger: trig,
        action: act,
        trap: trp,
        category: 'その他',
        categories: ['その他'],
        mastered: false,
        createdAt: now,
        updatedAt: now,
      });
      continue;
    }

    // Also check for arrow bullet lines: ・「...」を見たら → ...
    const arrowLines = sec.split('\n').map((l) => l.trim()).filter((l) => l.includes('→') || l.includes('⇒') || l.includes('->'));
    for (const arrowLine of arrowLines) {
      const parts = arrowLine.split(/[→⇒]|->/);
      if (parts.length >= 2) {
        const trig = parts[0].replace(/^[・\-\*\s]+/, '').replace(/【[^】]*】/g, '').trim();
        const act = parts.slice(1).join('→').replace(/【[^】]*】/g, '').trim();
        if (trig && act) {
          const now = new Date().toISOString();
          cards.push({
            id: `tc-imported-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`,
            trigger: trig,
            action: act,
            trap: '',
            category: 'その他',
            categories: ['その他'],
            mastered: false,
            createdAt: now,
            updatedAt: now,
          });
        }
      }
    }
  }

  return cards;
}
