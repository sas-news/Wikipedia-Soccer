import express from 'express';
import compression from 'compression';
import path from 'path';
import fs from 'fs';
import { inflateRawSync } from 'zlib';
import { createServer } from 'http';
import { Server, Socket } from 'socket.io';
import { WIKI_UA } from './src/server/wiki-api';
import odaiRoutes from './src/server/routes/odai';
import { gameFrame, errorPage } from './src/server/game-frame';
import { base64UrlDecode, parseSharedResult, type SharedResult } from './src/shared/result';

/** プロキシのページキャッシュ（記事は頻繁に書き換わらない前提の短命キャッシュ） */
const WIKI_CACHE_TTL = 5 * 60 * 1000;
const WIKI_CACHE_MAX = 300;
const wikiCache = new Map<string, { body: Buffer | string; contentType: string; expiry: number }>();
const wikiInflight = new Map<string, Promise<void>>();

function wikiCacheGet(key: string) {
  const e = wikiCache.get(key);
  if (!e) return undefined;
  if (Date.now() > e.expiry) {
    wikiCache.delete(key);
    return undefined;
  }
  return e;
}
function wikiCacheSet(key: string, body: Buffer | string, contentType: string) {
  if (wikiCache.size >= WIKI_CACHE_MAX) {
    // 簡易LRU: 先頭（最も古い挿入順）を捨てる
    const oldest = wikiCache.keys().next().value;
    if (oldest !== undefined) wikiCache.delete(oldest);
  }
  wikiCache.set(key, { body, contentType, expiry: Date.now() + WIKI_CACHE_TTL });
}

/** 単純なIPレート制限（Render等のリバプロ配下で trust proxy=1 前提） */
function makeRateLimiter(maxPerMin: number) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  // 期限切れの記録を捨てる（長時間稼働でたまり続けるのを防ぐ）
  setInterval(() => {
    const now = Date.now();
    for (const [ip, e] of hits) if (now > e.resetAt) hits.delete(ip);
  }, 5 * 60_000).unref();
  return (ip: string): boolean => {
    const now = Date.now();
    const e = hits.get(ip);
    if (!e || now > e.resetAt) {
      hits.set(ip, { count: 1, resetAt: now + 60_000 });
      return true;
    }
    e.count += 1;
    return e.count <= maxPerMin;
  };
}
const proxyLimiter = makeRateLimiter(180);

/** ソケットイベントの簡易スロットル: 1秒あたりの発火上限 */
function makeSocketThrottle(perSec: number) {
  const buckets = new Map<string, { count: number; resetAt: number }>();
  const allow = (socketId: string): boolean => {
    const now = Date.now();
    const b = buckets.get(socketId);
    if (!b || now > b.resetAt) {
      buckets.set(socketId, { count: 1, resetAt: now + 1000 });
      return true;
    }
    b.count += 1;
    return b.count <= perSec;
  };
  return Object.assign(allow, { forget: (socketId: string) => buckets.delete(socketId) });
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(compression());
  app.use(express.json());

  const PORT = Number(process.env.PORT) || 3011;
  const httpServer = createServer(app);
  const io = new Server(httpServer, {
    cors: { origin: '*' },
    // 切断検知を早める（既定 interval 25s/timeout 20s → 最大45秒遅れを抑える）
    pingInterval: 10000,
    pingTimeout: 10000,
  });

  // ルームの座席管理: 席はクライアント提示の token に紐付け、socket.id は占有中のみ保持。
  // 回線断で席は「claims」に残り、同 token の復帰のみその席を取り戻せる（一定時間後は他人も可）。
  // 観戦者の出入りは対戦に影響させない。
  interface Seat { sid: string | null; token: string | null }
  interface RoomSeats { p1: Seat; p2: Seat }
  const roomSeats = new Map<string, RoomSeats>();
  const roomStates = new Map<string, Record<string, unknown>>();
  const roomRecords = new Map<string, unknown[]>();
  const roomSuspended = new Set<string>();
  const socketRoles = new Map<string, { roomId: string; role: 1 | 2 | 'spectator' }>();
  const explicitQuit = new Set<string>();
  // 回線断で空いているプレイヤー席（`${roomId}:p1` 形式。フェーズに関係なく復帰を検知するため）
  const goneSeats = new Set<string>();
  // 席の請求: 切断しても token を一定時間保持し、復帰を優先する。
  // キーは `${roomId}:${seat}` で席ごと独立（両者同時断で上書きされないよう）
  const SEAT_CLAIM_MS = 10 * 60 * 1000;
  const seatClaims = new Map<string, { token: string; until: number }>();
  const claimKey = (roomId: string, seat: 'p1' | 'p2') => `${roomId}:${seat}`;
  // 全員の回線が切れても、同じ Room ID で復帰できるよう少しの間は部屋を残す
  const emptyRoomTimers = new Map<string, NodeJS.Timeout>();
  const keepRoom = (roomId: string) => {
    clearTimeout(emptyRoomTimers.get(roomId));
    emptyRoomTimers.delete(roomId);
  };
  const destroyRoom = (roomId: string) => {
    keepRoom(roomId);
    roomSeats.delete(roomId);
    roomStates.delete(roomId);
    roomRecords.delete(roomId);
    roomSuspended.delete(roomId);
    for (const seat of ['p1', 'p2'] as const) {
      goneSeats.delete(claimKey(roomId, seat));
      seatClaims.delete(claimKey(roomId, seat));
    }
  };
  const newRoomSeats = (): RoomSeats => ({
    p1: { sid: null, token: null },
    p2: { sid: null, token: null },
  });

  /** sync_state を受信者ロール別にフィルタする。
   *  ゴールは観戦者には送らない。プレイヤー同士は両方のゴールを受け取る
   * （開始手続き・対称スタート選択・レコード作成が相手ゴールに依存するため）。
   *  UI上の秘匿はHiddenTargetItemのマスクで担保する。'won' では全公開。 */
  const TARGET_KEYS = ['p1Target', 'p2Target', 'pairTargets'];
  function filterStateForRole(
    roomId: string,
    state: Record<string, unknown>,
    role: 1 | 2 | 'spectator' | undefined
  ): Record<string, unknown> {
    const merged = roomStates.get(roomId) ?? {};
    const phase = (state.phase as string | undefined) ?? (merged.phase as string | undefined);
    if (phase === 'won') return { ...state }; // 終局後は観戦者にも公開（結果画面用）
    if (!role || role === 'spectator') {
      const out = { ...state };
      for (const k of TARGET_KEYS) delete out[k];
      return out;
    }
    return { ...state };
  }

  /** roomId 内の全ソケット（送信者除く）にロール別フィルタ済み sync_state を配信 */
  function relaySyncState(senderId: string, roomId: string, state: Record<string, unknown>) {
    const room = io.sockets.adapter.rooms.get(roomId);
    if (!room) return;
    // 終局時はマージ済みの全状態（両ゴール含む）を配って結果画面に使う
    if (state.phase === 'won') {
      const merged = roomStates.get(roomId) ?? state;
      for (const sid of room) {
        if (sid === senderId) continue;
        io.sockets.sockets.get(sid)?.emit('sync_state', merged);
      }
      return;
    }
    for (const sid of room) {
      if (sid === senderId) continue;
      const target = io.sockets.sockets.get(sid);
      if (!target) continue;
      target.emit('sync_state', filterStateForRole(roomId, state, socketRoles.get(sid)?.role));
    }
  }

  const throttleHigh = makeSocketThrottle(30); // scroll/cursor
  const throttleMid = makeSocketThrottle(10); // sync_state 等
  const throttleLow = makeSocketThrottle(5); // undo/suspend 等

  io.on('connection', (socket: Socket) => {
    const inRoom = (roomId: unknown): roomId is string =>
      typeof roomId === 'string' && socket.rooms.has(roomId);
    // 状態を変更するイベントはプレイヤー席のみ許可（観戦者は操作不可）
    const playerInRoom = (roomId: unknown): roomId is string => {
      const info = socketRoles.get(socket.id);
      return inRoom(roomId) && info?.roomId === roomId && info.role !== 'spectator';
    };

    socket.on('join_room', (payload: unknown) => {
      if (socketRoles.has(socket.id)) return; // 二重参加は無視
      const raw = typeof payload === 'string' ? payload : (payload as { roomId?: unknown })?.roomId;
      const token =
        typeof payload === 'object' && payload !== null
          ? String((payload as { token?: unknown }).token ?? '').slice(0, 64) || null
          : null;
      if (typeof raw !== 'string') return;
      const roomId = raw.trim().toLowerCase().slice(0, 64);
      if (!roomId) return;

      keepRoom(roomId);
      let seats = roomSeats.get(roomId);
      if (!seats) {
        seats = newRoomSeats();
        roomSeats.set(roomId, seats);
      }

      // 席の請求権: 同 token の復帰は常に優先、他人は claim 期限切れ後のみ着席可
      const tryTake = (seatKey: 'p1' | 'p2'): boolean => {
        const seat = seats![seatKey];
        const claim = seatClaims.get(claimKey(roomId, seatKey));
        const claimActive = !!claim && Date.now() < claim.until;
        // 席の token と一致すれば本人とみなす（claim 有無に関わらず奪還可。
        // 接続断の検知前に復帰した場合も元の席に戻れる）
        const tokenMatches = !!token && seat.token === token;
        const canReclaim = tokenMatches || (claimActive && !!token && claim!.token === token);
        if (claimActive && !canReclaim) return false; // 他人の請求が残る席は取れない
        if (seat.sid) return canReclaim; // 占有席は本人のみ奪還可
        seat.sid = socket.id;
        seat.token = token;
        return true;
      };

      let playerNum: 1 | 2 | 'spectator';
      if (tryTake('p1')) {
        playerNum = 1;
      } else if (tryTake('p2')) {
        playerNum = 2;
      } else {
        playerNum = 'spectator';
      }

      // 奪還で幽霊ソケットを追い出す（サーバー切断のため相手は自動再接続しない）
      if (playerNum !== 'spectator') {
        const seat = seats[playerNum === 1 ? 'p1' : 'p2'];
        if (seat.sid !== socket.id && seat.sid !== null) {
          const ghost = io.sockets.sockets.get(seat.sid);
          seat.sid = socket.id;
          if (ghost) {
            socketRoles.delete(ghost.id); // ghost の disconnecting で席を空け直さないよう先に消す
            ghost.emit('evicted');
            ghost.disconnect(true);
          }
        }
        seatClaims.delete(claimKey(roomId, playerNum === 1 ? 'p1' : 'p2'));
      }

      socket.join(roomId);
      socketRoles.set(socket.id, { roomId, role: playerNum });
      socket.emit('joined', { playerNum, roomId });

      const state = roomStates.get(roomId);
      // 開始済みフェーズへの復帰は game_ready を発火せず状態同期だけにする
      const inPlay = state?.phase === 'playing' || state?.phase === 'won' || state?.phase === 'confirm';
      if (playerNum !== 'spectator' && seats.p1.sid && seats.p2.sid && !inPlay) {
        // 両席が埋まった時だけ開始（観戦者参加では発火しない）
        io.to(roomId).emit('game_ready');
      }
      // 回線断で空いたプレイヤー席が同 token で復帰した → フェーズ問わず相手に復帰を通知
      if (playerNum !== 'spectator') {
        const [mine, other] = playerNum === 1 ? (['p1', 'p2'] as const) : (['p2', 'p1'] as const);
        if (goneSeats.delete(claimKey(roomId, mine))) socket.to(roomId).emit('peer_rejoined');
        // 二人とも切れていた場合、先に戻った側へ「相手はまだ不在」と伝える
        if (inPlay && goneSeats.has(claimKey(roomId, other))) socket.emit('peer_left');
      }
      if (state) socket.emit('sync_state', filterStateForRole(roomId, state, playerNum));
      const records = roomRecords.get(roomId);
      if (records) socket.emit('sync_records', records);
      if (roomSuspended.has(roomId)) socket.emit('suspend');
    });

    // 明示的な退出（保存して中断等）: 相手をタイトルへ戻す。観戦者の退出は通知しない
    socket.on('leave_room', (data: { roomId?: unknown } | undefined, ack?: unknown) => {
      explicitQuit.add(socket.id);
      const info = socketRoles.get(socket.id);
      if (info?.role !== 'spectator') {
        const roomId = info?.roomId ?? (typeof data?.roomId === 'string' ? data.roomId : undefined);
        if (roomId) socket.to(roomId).emit('player_disconnected', socket.id);
      }
      // ack でクライアントの即時 disconnect に先んじて通知を確実に届ける
      if (typeof ack === 'function') (ack as () => void)();
    });

    socket.on('sync_state', (data: { roomId?: unknown; state?: Record<string, unknown> } | undefined) => {
      if (!data || !playerInRoom(data.roomId)) return;
      if (!throttleMid(socket.id)) return;
      // 部分更新をマージして保持: 途中参加者・復帰者に完全な状態を届けるため
      const prev = roomStates.get(data.roomId) || {};
      const incoming = data.state || {};
      const next = { ...prev, ...incoming };
      // ゴールの新旧を整合: 新しいペア抽選は個別編集を打ち消し、個別編集は該当席のペア値を無効化
      const pt = next.pairTargets as { a?: string; b?: string } | undefined;
      if (incoming.pairTargets !== undefined) {
        delete next.p1Target;
        delete next.p2Target;
      } else if (pt) {
        if (incoming.p1Target !== undefined) delete pt.a;
        if (incoming.p2Target !== undefined) delete pt.b;
        if (pt.a === undefined && pt.b === undefined) delete next.pairTargets;
      }
      roomStates.set(data.roomId, next);
      relaySyncState(socket.id, data.roomId, incoming);
    });

    socket.on('sync_scroll', (data: { roomId?: unknown } | undefined) => {
      if (!playerInRoom(data?.roomId)) return;
      if (!throttleHigh(socket.id)) return;
      socket.to(data.roomId as string).emit('sync_scroll', data);
    });

    socket.on('sync_cursor', (data: { roomId?: unknown } | undefined) => {
      if (!playerInRoom(data?.roomId)) return;
      if (!throttleHigh(socket.id)) return;
      socket.to(data.roomId as string).emit('sync_cursor', data);
    });

    socket.on('suspend', (data: { roomId?: unknown } | undefined) => {
      if (!playerInRoom(data?.roomId)) return;
      if (!throttleLow(socket.id)) return;
      roomSuspended.add(data.roomId as string);
      socket.to(data.roomId as string).emit('suspend');
    });

    socket.on('resume', (data: { roomId?: unknown } | undefined) => {
      if (!playerInRoom(data?.roomId)) return;
      if (!throttleLow(socket.id)) return;
      roomSuspended.delete(data.roomId as string);
      socket.to(data.roomId as string).emit('resume');
    });

    socket.on('undo_request', (data: { roomId?: unknown; fromPlayer?: unknown } | undefined) => {
      if (!playerInRoom(data?.roomId)) return;
      if (!throttleLow(socket.id)) return;
      socket.to(data.roomId as string).emit('undo_request', { fromPlayer: data.fromPlayer });
    });

    socket.on('undo_accept', (data: { roomId?: unknown } | undefined) => {
      if (!playerInRoom(data?.roomId)) return;
      socket.to(data.roomId as string).emit('undo_accept');
    });

    socket.on('undo_deny', (data: { roomId?: unknown } | undefined) => {
      if (!playerInRoom(data?.roomId)) return;
      socket.to(data.roomId as string).emit('undo_deny');
    });

    socket.on('sync_record', (data: { roomId?: unknown; record?: unknown } | undefined) => {
      if (!data || !playerInRoom(data.roomId)) return;
      const merged = roomStates.get(data.roomId);
      // 終局前の記録送信は不正（ゴール漏洩・履歴汚染を防ぐため無視）
      if (merged?.phase !== 'won') return;
      // 欠損したゴール欄をルームの状態で補完する
      const rec = { ...(data.record as Record<string, unknown>) };
      const pt = (merged.pairTargets ?? {}) as { a?: string; b?: string };
      if (!rec.p1Target) rec.p1Target = pt.a ?? merged.p1Target ?? '';
      if (!rec.p2Target) rec.p2Target = pt.b ?? merged.p2Target ?? '';
      const records = roomRecords.get(data.roomId) || [];
      records.unshift(rec);
      roomRecords.set(data.roomId, records.slice(0, 50));
      io.to(data.roomId).emit('sync_records', records);
    });

    socket.on('disconnecting', () => {
      const info = socketRoles.get(socket.id);
      socketRoles.delete(socket.id);
      if (!info) return;
      const { roomId, role } = info;

      const seats = roomSeats.get(roomId);
      const seatKey = role === 1 ? 'p1' : role === 2 ? 'p2' : null;
      if (seats && seatKey) {
        const seat = seats[seatKey];
        if (seat.sid === socket.id) {
          // 席は空けるが token の請求は残し、同 token の復帰を優先する
          seatClaims.set(claimKey(roomId, seatKey), {
            token: seat.token ?? '',
            until: Date.now() + SEAT_CLAIM_MS,
          });
          seat.sid = null;
        }
      }
      // プレイヤーの切断は「復帰待ち」を通知（観戦者の出入りは何も送らない）
      if (role !== 'spectator' && !explicitQuit.has(socket.id)) {
        if (seatKey) goneSeats.add(claimKey(roomId, seatKey));
        socket.to(roomId).emit('peer_left');
      }
      const quit = explicitQuit.delete(socket.id);
      // 自分から退出したらこの部屋の対戦は終わり。席と途中経過を空けて、次の人が座れるようにする
      if (quit && seats && seatKey) {
        seatClaims.delete(claimKey(roomId, seatKey));
        seats[seatKey].token = null;
        roomStates.delete(roomId);
        roomSuspended.delete(roomId);
      }

      const room = io.sockets.adapter.rooms.get(roomId);
      if (!room || room.size <= 1) {
        if (quit || role === 'spectator' && !seatClaims.has(claimKey(roomId, 'p1')) && !seatClaims.has(claimKey(roomId, 'p2'))) {
          destroyRoom(roomId);
        } else {
          keepRoom(roomId);
          emptyRoomTimers.set(roomId, setTimeout(() => destroyRoom(roomId), SEAT_CLAIM_MS).unref());
        }
      }
    });

    socket.on('disconnect', () => {
      for (const t of [throttleHigh, throttleMid, throttleLow]) t.forget(socket.id);
    });
  });

  // ?r= 結果共有パラメータのサーバー側デコード（OGP注入用。ブラウザ側は DecompressionStream）
  const decodeShareResultParam = (param: string): SharedResult | null => {
    if (param.length > 64 * 1024) return null;
    const dot = param.indexOf('.');
    if (dot < 0) return null;
    const ver = param.slice(0, dot);
    const bytes = base64UrlDecode(param.slice(dot + 1));
    if (!bytes) return null;
    try {
      // 非信頼入力の解凍なので展開後サイズを制限（zip bomb対策）
      const buf =
        ver === 'd1' ? inflateRawSync(Buffer.from(bytes), { maxOutputLength: 512 * 1024 }) :
        ver === 'j1' ? Buffer.from(bytes) : null;
      if (!buf) return null;
      return parseSharedResult(buf.toString('utf8'));
    } catch {
      return null;
    }
  };

  // Wikipedia Proxy Route
  app.get('/proxy/wiki/*', async (req, res) => {
    try {
      const ip = req.ip || 'unknown';
      if (!proxyLimiter(ip)) {
        return res.status(429).type('html').send(errorPage('busy'));
      }
      const wikiPath = (req.params as Record<number, string>)[0] ?? '';
      const cacheKey = wikiPath;
      const cached = wikiCacheGet(cacheKey);
      if (cached) {
        res.set('Content-Type', cached.contentType);
        return res.send(cached.body);
      }
      // 同タイトルの同時取得を束ねる
      const pending = wikiInflight.get(cacheKey);
      if (pending) {
        await pending;
        const hit = wikiCacheGet(cacheKey);
        if (hit) {
          res.set('Content-Type', hit.contentType);
          return res.send(hit.body);
        }
      }

      let resolveInflight: () => void = () => {};
      wikiInflight.set(cacheKey, new Promise<void>((r) => { resolveInflight = r; }));
      try {
        const url = `https://ja.wikipedia.org/wiki/${encodeURIComponent(wikiPath)}`;

        const response = await fetch(url, {
          signal: AbortSignal.timeout(15000),
          headers: {
            'User-Agent': WIKI_UA,
          },
          redirect: 'manual',
        });

        // リダイレクト（改名・正規化）は追わず、最終タイトルをクライアントに返して
        // 進路側の再ナビゲーションに任せる（勝利判定・履歴のタイトル整合のため）
        if (response.status >= 300 && response.status < 400) {
          const loc = response.headers.get('location') || '';
          const m = loc.match(/\/wiki\/([^?#]+)/);
          if (m) {
            const finalTitle = decodeURIComponent(m[1]);
            return res.redirect(302, `/proxy/wiki/${encodeURIComponent(finalTitle)}`);
          }
          // /wiki/ 以外へのリダイレクト（外部ホスト等）は信用せず追わない
          return res.status(502).send('Unexpected redirect from Wikipedia');
        }

        // 開けなかったときに無関係な記事を出すと、画面とゲームの現在地がずれて詰む。正直に知らせる
        if (!response.ok) {
          const missing = response.status === 404;
          return res.status(missing ? 404 : 502).type('html').send(errorPage(missing ? 'missing' : 'busy'));
        }

        const contentType = response.headers.get('content-type');
        if (contentType && !contentType.includes('text/html')) {
          // Just pipe non-HTML resources if any somehow got here
          const arrayBuffer = await response.arrayBuffer();
          const body = Buffer.from(arrayBuffer);
          wikiCacheSet(cacheKey, body, contentType);
          res.set('Content-Type', contentType);
          return res.send(body);
        }

        const html = gameFrame(await response.text());

        // Important: Ensure no X-Frame-Options or CSP headers block our iframe
        const ct = 'text/html; charset=utf-8';
        wikiCacheSet(cacheKey, html, ct);
        res.set('Content-Type', ct);
        res.removeHeader('X-Frame-Options');
        res.removeHeader('Content-Security-Policy');

        res.send(html);
      } finally {
        resolveInflight();
        wikiInflight.delete(cacheKey);
      }
    } catch (e) {
      console.error('Proxy Error:', e);
      if (!res.headersSent) res.status(502).type('html').send(errorPage('busy'));
    }
  });

  app.use('/api', odaiRoutes);

  // 結果共有: エンコード済み結果コードを外部テキストホストに預け、自ドメインの短いID
  // (/r/<prov>.<id>) を発行する。自オリジン短縮を維持しつつURLを短くするための方式。
  // (サーバー保存はRenderのephemeral diskで消えるため外部ホスト利用)
  const shareLimiter = makeRateLimiter(30);
  const shareCache = new Map<string, string>(); // code -> 'rs.xxx' 等の key
  // 外部ホストの応答は64KBまでに制限（巨大レスポンスでのメモリ圧迫を防ぐ）
  const readCappedText = async (r: Response, maxBytes = 64 * 1024): Promise<string | null> => {
    const len = Number(r.headers.get('content-length') ?? 0);
    if (len > maxBytes || !r.body) return null;
    const reader = r.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    // ヘッダ到着後のfetchタイムアウトは効かないため、ボディ読み取りに別途期限を設ける
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      reader.cancel().catch(() => {});
    }, 10000);
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel();
          return null;
        }
        chunks.push(value);
      }
      if (timedOut) return null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
      reader.releaseLock();
    }
    const buf = new Uint8Array(total);
    let off = 0;
    for (const c of chunks) { buf.set(c, off); off += c.byteLength; }
    return new TextDecoder().decode(buf).trim();
  };
  const fetchText = async (url: string): Promise<string | null> => {
    const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!r.ok) return null;
    return readCappedText(r);
  };
  const shareProviders: { key: string; upload: (code: string) => Promise<string | null>; read: (id: string) => Promise<string | null> }[] = [
    {
      key: 'rs',
      upload: async (code) => {
        const r = await fetch('https://paste.rs', { method: 'POST', body: code, signal: AbortSignal.timeout(8000) });
        const u = (await r.text()).trim();
        const m = u.match(/^https:\/\/paste\.rs\/([A-Za-z0-9_-]+)$/);
        return m ? m[1] : null;
      },
      read: (id) => fetchText(`https://paste.rs/${id}`),
    },
    {
      key: 'bb',
      upload: async (code) => {
        const r = await fetch('https://bytebin.lucko.me/post', { method: 'POST', body: code, signal: AbortSignal.timeout(8000) });
        const data = await r.json().catch(() => null) as { key?: string } | null;
        return data?.key && /^[A-Za-z0-9_-]+$/.test(data.key) ? data.key : null;
      },
      read: (id) => fetchText(`https://bytebin.lucko.me/${id}`),
    },
    {
      key: 'cn',
      upload: async (code) => {
        const r = await fetch('https://paste.c-net.org', { method: 'POST', body: code, signal: AbortSignal.timeout(8000) });
        const u = (await r.text()).trim();
        const m = u.match(/^https:\/\/paste\.c-net\.org\/([A-Za-z0-9_-]+)$/);
        return m ? m[1] : null;
      },
      read: (id) => fetchText(`https://paste.c-net.org/${id}`),
    },
  ];

  // POST /api/share { code } -> { id: '<prov>.<id>' }
  app.post('/api/share', async (req, res) => {
    const code = typeof req.body?.code === 'string' ? req.body.code : '';
    if (!code || code.length > 20000 || !decodeShareResultParam(code)) {
      return res.status(400).json({ error: 'bad code' });
    }
    const cached = shareCache.get(code);
    if (cached) return res.json({ id: cached });
    if (!shareLimiter(req.ip || 'unknown')) {
      return res.json({ id: null });
    }
    for (const p of shareProviders) {
      try {
        const id = await p.upload(code);
        if (!id) continue;
        const key = `${p.key}.${id}`;
        if (shareCache.size >= 500) {
          const oldest = shareCache.keys().next().value;
          if (oldest !== undefined) shareCache.delete(oldest);
        }
        shareCache.set(code, key);
        return res.json({ id: key });
      } catch {
        // 次のプロバイダへ
      }
    }
    res.json({ id: null });
  });

  // GET /api/result/:key -> SharedResult JSON（/r/:key HTMLの裏側。開発時や直接API参照用）
  const resolveShareKey = async (key: string): Promise<SharedResult | null> => {
    const dot = key.indexOf('.');
    if (dot < 0) return null;
    const prov = shareProviders.find(p => p.key === key.slice(0, dot));
    const id = key.slice(dot + 1);
    if (!prov || !/^[A-Za-z0-9_-]+$/.test(id)) return null;
    try {
      const code = await prov.read(id);
      if (!code) return null;
      return decodeShareResultParam(code);
    } catch {
      return null;
    }
  };
  app.get('/api/result/:key', async (req, res) => {
    const result = await resolveShareKey(req.params.key);
    if (!result) return res.status(404).json({ error: 'not found' });
    res.json(result);
  });

  app.use('/api', (_req, res) => res.status(404).json({ error: 'not found' }));

  // Render etc. のヘルスチェック用（稼働中ルーム数も併記）
  app.get('/healthz', (_req, res) =>
    res.json({ ok: true, rooms: roomSeats.size, sockets: io.engine.clientsCount })
  );

  // Vite middleware for development
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    // Production static serving
    const distPath = path.join(process.cwd(), 'dist');
    // index:false にして '/' も下の catch-all に流し、結果リンクでOGPを動的注入する
    app.use(express.static(distPath, { maxAge: '1h', index: false }));
    let cachedIndexHtml: string | null = null;
    // 結果を埋め込んだ index.html を組み立てる（OGP差し替え＋window.__SHARED_RESULT__）
    const renderResultHtml = (result: SharedResult): string => {
      cachedIndexHtml ??= fs.readFileSync(path.join(distPath, 'index.html'), 'utf8');
      const esc = (t: string) =>
        t.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const goal = result.g[result.w - 1];
      const moves = result.m ?? result.h.length - 1;
      const desc = `「${result.s}」から${moves}手で「${goal}」に到達 — Player ${result.w} の勝利`;
      const json = JSON.stringify(result).replace(/</g, '\\u003c');
      return cachedIndexHtml
        .replace(/<meta name="description"[^>]*>/, `<meta name="description" content="${esc(desc)}">`)
        .replace(/<meta property="og:title"[^>]*>/, `<meta property="og:title" content="${esc(`Wikipedia Soccer — Player ${result.w} の勝利！`)}">`)
        .replace(/<meta property="og:description"[^>]*>/, `<meta property="og:description" content="${esc(desc)}">`)
        .replace('</head>', `<script>window.__SHARED_RESULT__=${json}</script></head>`);
    };
    // 短い結果リンク /r/<prov>.<id>
    app.get('/r/:key', async (req, res) => {
      const result = await resolveShareKey(req.params.key).catch(() => null);
      if (!result) {
        res.sendFile(path.join(distPath, 'index.html'));
        return;
      }
      res.type('html').send(renderResultHtml(result));
    });
    app.get('*', (req, res) => {
      const r = typeof req.query.r === 'string' ? req.query.r : null;
      const result = r ? decodeShareResultParam(r) : null;
      if (!result) {
        res.sendFile(path.join(distPath, 'index.html'));
        return;
      }
      res.type('html').send(renderResultHtml(result));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });

  const shutdown = () => {
    httpServer.close();
    process.exit(0);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

startServer();
