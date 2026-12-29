import { useEffect, useState } from 'react';

export interface ArticleInfo {
  exists: boolean;
  title: string;
  aliases: string[];
  disambiguation: boolean;
  summary: string;
}

const cache = new Map<string, Promise<ArticleInfo>>();

/** 記事の正式名・別名・説明を取る。通信に失敗したら例外（次回は取り直す） */
export function loadArticle(title: string): Promise<ArticleInfo> {
  let p = cache.get(title);
  if (!p) {
    p = fetch(`/api/article?title=${encodeURIComponent(title)}`).then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json() as Promise<ArticleInfo>;
    });
    cache.set(title, p);
    p.catch(() => cache.delete(title));
  }
  return p;
}

export function useArticle(title: string): ArticleInfo | null {
  const [info, setInfo] = useState<{ for: string; data: ArticleInfo } | null>(null);
  useEffect(() => {
    if (!title) return;
    let alive = true;
    loadArticle(title).then((data) => { if (alive) setInfo({ for: title, data }); }, () => {});
    return () => { alive = false; };
  }, [title]);
  return info?.for === title ? info.data : null;
}

/** ゴール本人か、その別名（「アメリカ」→「アメリカ合衆国」）なら true */
export function isSameArticle(title: string, goal: string, info: ArticleInfo | null): boolean {
  return !!goal && (title === goal || !!info?.aliases.includes(title));
}
