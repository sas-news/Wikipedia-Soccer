/** 記事名まわりの共通処理（サーバー・画面・記事ページ内スクリプトで同じ判定を使う） */

/** ゲームの対象外にする名前空間。「:」を含むだけの普通の記事（Re:ゼロ… など）は通す */
export const NAMESPACES = [
  '特別', 'Special', 'メディア', 'Media', 'ノート', 'トーク', 'Talk', '利用者', 'User', '利用者‐会話', '利用者・トーク', 'User talk',
  'Wikipedia', 'WP', 'Project', 'Wikipedia‐ノート', 'Wikipedia・トーク', 'Wikipedia talk', 'ファイル', '画像', 'File', 'Image',
  'ファイル‐ノート', 'ファイル・トーク', 'File talk', 'MediaWiki', 'MediaWiki‐ノート', 'MediaWiki talk', 'Template', 'テンプレート', 'Template‐ノート',
  'Template talk', 'Help', 'ヘルプ', 'Help‐ノート', 'Help talk', 'Category', 'カテゴリ', 'Category‐ノート', 'Category talk',
  'Portal', 'ポータル', 'Portal‐ノート', 'Portal talk', 'プロジェクト', 'プロジェクト‐ノート', 'Module', 'モジュール', 'モジュール‐ノート',
  'Module talk', 'TimedText', 'Gadget', 'Event',
];
const NS = new Set(NAMESPACES.map((n) => n.toLowerCase()));

export const MAIN_PAGE = 'メインページ';

/** URLやリンクの表記を、画面に出る記事名へそろえる */
export function normalizeTitle(raw: string): string {
  let t = raw;
  try {
    t = decodeURIComponent(raw);
  } catch {
    // 「100%」のような生の記事名はそのまま使う
  }
  t = t.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  return t ? t[0].toUpperCase() + t.slice(1) : t;
}

/** 記事として移動してよい名前か */
export function isPlayableTitle(title: string): boolean {
  if (!title || title === MAIN_PAGE) return false;
  const colon = title.indexOf(':');
  return colon <= 0 || !NS.has(title.slice(0, colon).trim().toLowerCase());
}
