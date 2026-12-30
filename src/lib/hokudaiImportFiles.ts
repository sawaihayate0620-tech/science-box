/**
 * 北大過去問の一括取り込み用ファイル展開（v64）。
 *
 * 複数の .md/.txt を一度に選ぶ場合と、まとめた .zip 1つを選ぶ場合の
 * 両方を、取り込み形式のMarkdown本文の一覧へ展開する。
 * zipの中は .md/.markdown/.txt だけ読み、名前順に並べる。
 * 読めないファイルがあっても残りは読む。何も保存しない。
 */
import JSZip from 'jszip';

export interface HokudaiImportFileEntry {
  /** 中身のファイル名（zipの中なら中の名前） */
  name: string;
  /** 選んだファイル名（zipならzipの名前、単体なら同じ） */
  sourceName: string;
  text: string;
}

export interface HokudaiImportFilesResult {
  entries: HokudaiImportFileEntry[];
  /** 対象外で読まなかったもの（表示用） */
  skipped: string[];
  /** 読めなかったもの（表示用） */
  errors: string[];
}

/** File と同じ読み口だけ要求する（テストでも作れる形）。 */
export interface HokudaiImportFileLike {
  name: string;
  type?: string;
  text: () => Promise<string>;
  arrayBuffer: () => Promise<ArrayBuffer>;
}

const TEXT_EXT = /\.(md|markdown|txt)$/i;
const ZIP_EXT = /\.zip$/i;

function isZipFile(file: HokudaiImportFileLike): boolean {
  return ZIP_EXT.test(file.name) || file.type === 'application/zip' ||
    file.type === 'application/x-zip-compressed';
}

function isHiddenOrMacNoise(path: string): boolean {
  const parts = path.split('/').filter(Boolean);
  return parts.some((part) => part === '__MACOSX' || part.startsWith('.'));
}

async function expandZip(file: HokudaiImportFileLike, result: HokudaiImportFilesResult): Promise<void> {
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const names = Object.keys(zip.files)
    .filter((name) => !zip.files[name].dir)
    .sort((a, b) => a.localeCompare(b, 'ja', { numeric: true }));
  let read = 0;
  for (const name of names) {
    if (isHiddenOrMacNoise(name) || !TEXT_EXT.test(name)) {
      result.skipped.push(`${file.name} の中の ${name}`);
      continue;
    }
    const text = await zip.files[name].async('string');
    result.entries.push({ name, sourceName: file.name, text });
    read += 1;
  }
  if (read === 0) {
    result.errors.push(`${file.name}: 中に .md / .txt が無いため取り込めない`);
  }
}

/**
 * 選んだファイルを全部展開する。単体の .md/.txt と .zip を混ぜてもよい。
 * 順番は選んだ順、zipの中は名前順。
 */
export async function expandHokudaiImportFiles(
  files: readonly HokudaiImportFileLike[],
): Promise<HokudaiImportFilesResult> {
  const result: HokudaiImportFilesResult = { entries: [], skipped: [], errors: [] };
  for (const file of files) {
    try {
      if (isZipFile(file)) {
        await expandZip(file, result);
      } else if (TEXT_EXT.test(file.name)) {
        result.entries.push({ name: file.name, sourceName: file.name, text: await file.text() });
      } else {
        result.skipped.push(file.name);
      }
    } catch {
      result.errors.push(`${file.name}: 読めなかったため取り込めない`);
    }
  }
  return result;
}

/** 展開した本文を、保存前確認へそのまま渡せる1つのMarkdownへつなぐ。 */
export function joinHokudaiImportEntries(entries: readonly HokudaiImportFileEntry[]): string {
  return entries.map((entry) => entry.text.trim()).filter(Boolean).join('\n\n');
}
