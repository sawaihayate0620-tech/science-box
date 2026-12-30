/**
 * アイコン共通部品（v383、v387でテーマ対応）。
 * 「今のアプリ」テーマでは Pixel Grove 16bit のドット絵、
 * 「シンプル」テーマでは同じ意味の Lucide 線画を描く。
 * 名前はタブID（home / review / …）か部品名（search / inbox / …）。
 * tile を付けると角丸タイルに乗せる（今＝薄オレンジ、シンプル＝薄い青灰）。
 */
import {
  AlarmClock, Archive, Bell, BookMarked, BookOpen, Bookmark, Brain, Calendar,
  CloudUpload, Database, Dices, FileText, Flame, Folder, GraduationCap, Home,
  Hourglass, Inbox, KeyRound, Lightbulb, ListChecks, MessageCircle, NotebookPen,
  RefreshCw, Repeat, Search, Settings, Shapes, Sparkles, Timer, Trophy, Vault,
  type LucideIcon,
} from 'lucide-react';
import { PIXEL_TAB_ICONS } from '../lib/pixelTabIcons';
import { PIXEL_EXTRA_ICONS } from '../lib/pixelIcons';
import { useTheme } from '../lib/theme';

export function pixelIconSrc(name: string): string {
  const alias: Record<string,string> = { today: 'review', candidates: 'inbox', materials: 'catalog', notes: 'crossNotes' };
  return PIXEL_EXTRA_ICONS[name] ?? PIXEL_TAB_ICONS[name] ?? PIXEL_TAB_ICONS[alias[name]] ?? PIXEL_TAB_ICONS.home;
}

/** シンプルテーマの線画。ドット絵と同じ名前で引けるように全キー分を用意する。 */
const LINE_ICONS: Record<string, LucideIcon> = {
  // タブ
  home: Home,
  today: Calendar,
  candidates: Inbox,
  materials: Folder,
  review: Repeat,
  notes: NotebookPen,
  catalog: Folder,
  problems: BookOpen,
  memoExercise: NotebookPen,
  myRules: Bookmark,
  crossNotes: Lightbulb,
  examSet: Timer,
  examVault: Archive,
  vault: Vault,
  museNote: Sparkles,
  metaRules: Shapes,
  principles: GraduationCap,
  triggerCards: ListChecks,
  solutionDict: BookMarked,
  subconsciousMemo: Brain,
  // 部品
  search: Search,
  settings: Settings,
  cloudsync: CloudUpload,
  bell: Bell,
  inbox: Inbox,
  dice: Dices,
  flame: Flame,
  calendar: Calendar,
  key: KeyRound,
  chat: MessageCircle,
  database: Database,
  notebook: FileText,
  alarmclock: AlarmClock,
  archivebox: Archive,
  trophy: Trophy,
  refresh: RefreshCw,
  hourglass: Hourglass,
  owl: Sparkles,
};

interface PixelIconProps {
  name: string;
  /** 絵そのものの大きさ（px）。下タブと同じ28が既定 */
  size?: number;
  /** 角丸タイルに乗せるか */
  tile?: boolean;
  className?: string;
}

export default function PixelIcon({ name, size = 28, tile = false, className = '' }: PixelIconProps) {
  const theme = useTheme();
  const icon =
    theme === 'simple' ? (
      (() => {
        const Line = LINE_ICONS[name] ?? Home;
        return (
          <Line
            aria-hidden="true"
            className="shrink-0 text-blue-700"
            style={{ width: size, height: size }}
            strokeWidth={1.8}
          />
        );
      })()
    ) : (
      <img
        src={pixelIconSrc(name)}
        alt=""
        aria-hidden="true"
        draggable={false}
        className="shrink-0 object-contain select-none"
        style={{ width: size, height: size, imageRendering: 'pixelated' }}
      />
    );
  if (!tile) {
    return <span className={`inline-flex shrink-0 ${className}`}>{icon}</span>;
  }
  const tileSize = size + 16;
  const tileClass =
    theme === 'simple'
      ? 'rounded-lg bg-blue-50 border border-blue-100'
      : 'rounded-2xl bg-orange-50 border border-orange-100';
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center ${tileClass} ${className}`}
      style={{ width: tileSize, height: tileSize }}
    >
      {icon}
    </span>
  );
}
