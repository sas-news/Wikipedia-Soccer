import React, { useState, useEffect, useRef } from 'react';
import { Search, Play, RotateCcw, ArrowRight, Trophy, AlertCircle, Eye, EyeOff, Save, Dices, Globe, Loader2, HelpCircle, Lightbulb, LogOut, Share2 } from 'lucide-react';
import { io, Socket } from 'socket.io-client';
import ArticleInspector from './components/ArticleInspector';
import RulesModal from './components/RulesModal';
import HomeScreen from './components/HomeScreen';
import Handoff from './components/Handoff';
import GoalCard from './components/GoalCard';
import HintPanel from './components/HintPanel';
import MatchTrace from './components/MatchTrace';
import BackButton from './components/BackButton';
import SharedResultView from './components/SharedResult';
import { encodeResult, decodeResult, shareCodeToUrl, isSharedResult, type SharedResult } from './shared/result';
import { LEVEL_INFO, LEVEL_ORDER, type Level } from './shared/levels';
import { isPlayableTitle, normalizeTitle } from './shared/title';
import { isSameArticle, loadArticle, useArticle } from './lib/articles';

type Phase = 'settings' | 'handoff' | 'history' | 'setup' | 'confirm' | 'playing' | 'won' | 'online_setup' | 'online_waiting' | 'inspector' | 'result';

type HistoryEntry = { title: string; player: 1 | 2 };

export interface PastGameRecord {
  id: string;
  date: string;
  winner: 1 | 2;
  p1Target: string;
  p2Target: string;
  history: HistoryEntry[];
  startPage: string;
}

interface SavedGame {
  phase: Phase;
  startPageMode: 'random' | 'custom';
  customStartPage: string;
  movesPhase1: number;
  movesPhaseN: number;
  turnTimeLimit: number;
  moveTimeLimit: number;
  p1Target: string;
  p2Target: string;
  currentPlayer: 1 | 2;
  turnCount: number;
  movesMade: number;
  currentPage: string;
  turnHistory: string[];
  globalHistory: HistoryEntry[];
  timeLeft: number;
  hintLimit?: number;
  openGoals?: boolean;
  hintsUsed?: [number, number];
  hintTurn?: number;
}
const SAVE_KEY = 'wiki_soccer_save';
const HINT_LIMIT = 2; // 1試合で1人が使えるヒントの初期値
const LEVEL_KEY = 'wiki_soccer_level';
const RECENT_KEY = 'wiki_soccer_recent_goals';
const RECORDS_KEY = 'wiki_soccer_past_records';

/** 壊れた保存データで画面全体が落ちないように読む */
function readJson<T>(key: string, fallback: T): T {
  try {
    return (JSON.parse(localStorage.getItem(key) ?? 'null') as T | null) ?? fallback;
  } catch {
    return fallback;
  }
}

/** 口頭でも伝えやすい部屋ID（紛らわしい文字は使わない） */
function newRoomId(): string {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(6)), (n) => chars[n % chars.length]).join('');
}

export default function App() {
  const [phase, setPhase] = useState<Phase>('settings');
  
  // Game Settings State
  const [startPageMode, setStartPageMode] = useState<'random' | 'custom'>('random');
  const [customStartPage, setCustomStartPage] = useState('');
  const [movesPhase1, setMovesPhase1] = useState(1);
  const [movesPhaseN, setMovesPhaseN] = useState(2);
  const [turnTimeLimit, setTurnTimeLimit] = useState<number>(0); // 0 = unlimited
  const [moveTimeLimit, setMoveTimeLimit] = useState<number>(0); // 0 = unlimited
  
  // Setup
  const [p1Target, setP1Target] = useState('');
  const [p2Target, setP2Target] = useState('');

  const [isStarting, setIsStarting] = useState(false);
  const [level, setLevelState] = useState<Level>(() => {
    const saved = localStorage.getItem(LEVEL_KEY);
    return LEVEL_ORDER.find((l) => l === saved) ?? 'easy';
  });
  const setLevel = (l: Level) => {
    setLevelState(l);
    localStorage.setItem(LEVEL_KEY, l);
  };
  // 自動出題か、自分たちでゴールを入力するか
  const [goalMode, setGoalMode] = useState<'auto' | 'manual'>('auto');
  const [hintLimit, setHintLimit] = useState(HINT_LIMIT);
  const [openGoals, setOpenGoals] = useState(false); // お互いのゴールが見えるモード
  const [hintsUsed, setHintsUsed] = useState<[number, number]>([0, 0]);
  const [hintTurn, setHintTurn] = useState(0); // 最後にヒントを使ったターン
  const [hintNote, setHintNote] = useState<string[] | null>(null);
  const [showHint, setShowHint] = useState(false);
  const [fetchingPair, setFetchingPair] = useState(false);
  const [pairStart, setPairStart] = useState<{ a: string; b: string; start: string } | null>(null);

  // Game State
  const [currentPlayer, setCurrentPlayer] = useState<1 | 2>(1);
  const [turnCount, setTurnCount] = useState(1);
  const [movesMade, setMovesMade] = useState(0);
  const [currentPage, setCurrentPage] = useState('');
  const [turnHistory, setTurnHistory] = useState<string[]>([]);
  const [globalHistory, setGlobalHistory] = useState<HistoryEntry[]>([]);
  const [winner, setWinner] = useState<1 | 2 | null>(null);
  const [timeLeft, setTimeLeft] = useState<number>(0);
  
  // UI State
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [showTarget, setShowTarget] = useState(false);
  const [hasSaveData, setHasSaveData] = useState(false);

  // Online Multiplayer State
  const [isOnline, setIsOnline] = useState(false);
  const [roomId, setRoomId] = useState('');
  const [socket, setSocket] = useState<Socket | null>(null);
  const [myPlayerNum, setMyPlayerNum] = useState<1 | 2 | 'spectator' | null>(null);
  const [p1Ready, setP1Ready] = useState(false);
  const [p2Ready, setP2Ready] = useState(false);
  const [cursorPos, setCursorPos] = useState<{x: number, y: number} | null>(null);
  const [isSuspended, setIsSuspended] = useState(false);
  const [undoRequest, setUndoRequest] = useState<{fromPlayer: 1 | 2} | null>(null);
  const [setupTargetPlayer, setSetupTargetPlayer] = useState<1 | 2 | null>(null);
  const [navCounter, setNavCounter] = useState(0);
  const [pageLoaded, setPageLoaded] = useState(false);
  const [isJoining, setIsJoining] = useState(false);
  const [peerLeft, setPeerLeft] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [sharedResult, setSharedResult] = useState<SharedResult | null>(null);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const isFiringRandomMove = useRef(false);
  const randomMoveRetries = useRef(0);
  const pageLoadRetries = useRef(0);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const toastTimer = useRef<number | null>(null);
  const peekTimer = useRef<number | undefined>(undefined);
  const p1Info = useArticle(p1Target);
  const p2Info = useArticle(p2Target);
  const isGoalOf = (title: string, player: 1 | 2) =>
    player === 1 ? isSameArticle(title, p1Target, p1Info) : isSameArticle(title, p2Target, p2Info);

  // オンラインの部屋主は、対戦相手がそろった時点でお題を自動で引く
  const hintRef = useRef({ limit: hintLimit, used: hintsUsed, openGoals });
  hintRef.current = { limit: hintLimit, used: hintsUsed, openGoals };

  // socketハンドラ等の長寿命クロージャから最新状態を読むためのミラー
  const latest = useRef({
    phase, currentPlayer, myPlayerNum, isOnline, isSuspended, peerLeft,
    currentPage, currentTarget: '', movesMade, maxMoves: 0,
    turnHistory, globalHistory, timeLeft, turnTimeLimit, moveTimeLimit,
    p1Target, p2Target, socket, roomId, winner,
    startPageMode, customStartPage, movesPhase1, movesPhaseN, pageLoaded,
  });
  useEffect(() => {
    latest.current = {
      phase, currentPlayer, myPlayerNum, isOnline, isSuspended, peerLeft,
      currentPage, currentTarget, movesMade, maxMoves,
      turnHistory, globalHistory, timeLeft, turnTimeLimit, moveTimeLimit,
      p1Target, p2Target, socket, roomId, winner,
      startPageMode, customStartPage, movesPhase1, movesPhaseN, pageLoaded,
    };
  });

  useEffect(() => {
    setHasSaveData(!!localStorage.getItem(SAVE_KEY));
  }, [phase]);

  const iframeKey = `${currentPage}-${globalHistory.length}-${navCounter}`;

  useEffect(() => {
    setPageLoaded(false);
    setShowHint(false);
  }, [currentPage]);

  // 手番が変わったら、前の人のゴール表示とヒントを必ず閉じる
  useEffect(() => {
    setShowTarget(false);
    setShowHint(false);
    setHintNote(null);
  }, [currentPlayer, phase]);

  // Online Multiplayer Socket Logic
  // ハンドラはsocketの作成時に1度だけ登録し、可変の状態はlatest経由で読む
  useEffect(() => {
    if (!socket) return;

    socket.on('sync_state', (state: any) => {
      if (state.startPageMode !== undefined) setStartPageMode(state.startPageMode);
      if (state.customStartPage !== undefined) setCustomStartPage(state.customStartPage);
      if (state.movesPhase1 !== undefined) setMovesPhase1(state.movesPhase1);
      if (state.movesPhaseN !== undefined) setMovesPhaseN(state.movesPhaseN);
      if (state.turnTimeLimit !== undefined) setTurnTimeLimit(state.turnTimeLimit);
      if (state.moveTimeLimit !== undefined) setMoveTimeLimit(state.moveTimeLimit);
      if (state.hintLimit !== undefined) setHintLimit(state.hintLimit);
      if (state.openGoals !== undefined) setOpenGoals(!!state.openGoals);
      if (state.hintTurn !== undefined) setHintTurn(state.hintTurn);
      if (state.hintsUsed !== undefined) {
        const [a, b] = hintRef.current.used;
        const [na, nb] = state.hintsUsed as [number, number];
        // 途中参加の一括同期では出さず、相手がいま使ったときだけ知らせる
        if (state.phase === undefined && (na > a || nb > b)) showToast(`Player ${na > a ? 1 : 2} がヒントを使いました`);
        setHintsUsed([na, nb]);
      }
      // ペア抽選値は先に適用し、個別編集(p1Target等)は後に適用＝新しい方が勝つ。
      // サーバー側で無効化された席のエントリは undefined になるため各フィールドを確認
      if (state.pairTargets !== undefined) {
        if (state.pairTargets.a !== undefined) setP1Target(state.pairTargets.a);
        if (state.pairTargets.b !== undefined) setP2Target(state.pairTargets.b);
      }
      if (state.p1Target !== undefined) setP1Target(state.p1Target);
      if (state.p2Target !== undefined) setP2Target(state.p2Target);
      if (state.currentPlayer !== undefined) setCurrentPlayer(state.currentPlayer);
      if (state.turnCount !== undefined) setTurnCount(state.turnCount);
      if (state.movesMade !== undefined) setMovesMade(state.movesMade);
      if (state.currentPage !== undefined) setCurrentPage(state.currentPage);
      if (state.turnHistory !== undefined) setTurnHistory(state.turnHistory);
      if (state.globalHistory !== undefined) setGlobalHistory(state.globalHistory);
      if (state.timeLeft !== undefined) setTimeLeft(state.timeLeft);
      if (state.winner !== undefined) setWinner(state.winner);
      if (state.phase !== undefined) setPhase(state.phase);
      if (state.p1Ready !== undefined) setP1Ready(state.p1Ready);
      if (state.p2Ready !== undefined) setP2Ready(state.p2Ready);
      if (state.pageLoaded !== undefined) setPageLoaded(state.pageLoaded);

    });

    socket.on('sync_scroll', (data: { scrollY: number }) => {
      if (latest.current.myPlayerNum !== latest.current.currentPlayer) {
        iframeRef.current?.contentWindow?.postMessage({ type: 'SYNC_SCROLL', scrollY: data.scrollY }, '*');
      }
    });

    socket.on('sync_cursor', (data: { x: number, y: number }) => {
      if (latest.current.myPlayerNum !== latest.current.currentPlayer) {
        setCursorPos({ x: data.x, y: data.y });
      }
    });

    // プレイヤーの回線断: 復帰を待つ（観戦者の出入りでは来ない）
    socket.on('peer_left', () => {
      setPeerLeft(true);
      setUndoRequest(null);
      showToast('相手との通信が切れました。復帰を待っています...');
    });

    socket.on('peer_rejoined', () => {
      setPeerLeft(false);
      showToast('相手が復帰しました');
    });

    // 明示退出のみここに来る（回線断はpeer_left）
    socket.on('player_disconnected', () => {
      showToast('相手が退出しました。タイトルに戻ります。');
      // 残された側も同期済みの目標・ready・対戦状態を全リセットしないと、
      // ローカル対戦開始時に放棄されたオンライン対戦のconfirm画面が復活する
      exitOnlineToSettings();
    });

    socket.on('suspend', () => {
      setIsSuspended(true);
      showToast('相手が中断しました');
    });

    socket.on('resume', () => {
      setIsSuspended(false);
      showToast('相手が再開しました');
    });

    socket.on('undo_request', (data: { fromPlayer: 1 | 2 }) => {
      if (latest.current.myPlayerNum === 'spectator') return;
      setUndoRequest(data);
    });

    socket.on('undo_accept', () => {
      // 観戦者には、このあと届く同期で結果だけが反映される
      if (latest.current.myPlayerNum === 'spectator') return;
      executeUndo();
      setUndoRequest(null);
    });

    socket.on('undo_deny', () => {
      if (latest.current.myPlayerNum === 'spectator') return;
      setUndoRequest(null);
      showToast('戻るリクエストが拒否されました');
    });

    socket.on('sync_records', (records: PastGameRecord[]) => {
      // ルーム履歴で全置換するとローカル対戦の履歴が消えるため id でマージする
      const local = readJson<PastGameRecord[]>(RECORDS_KEY, []);
      const seen = new Set(local.map((r) => r.id));
      const merged = [...local, ...(records || []).filter((r) => r && !seen.has(r.id))]
        .sort((a, b) => Number(b.id) - Number(a.id))
        .slice(0, 50);
      localStorage.setItem(RECORDS_KEY, JSON.stringify(merged));
    });

    return () => {
      socket.off('sync_state');
      socket.off('sync_scroll');
      socket.off('sync_cursor');
      socket.off('peer_left');
      socket.off('peer_rejoined');
      socket.off('player_disconnected');
      socket.off('suspend');
      socket.off('resume');
      socket.off('undo_request');
      socket.off('undo_accept');
      socket.off('undo_deny');
      socket.off('sync_records');
    };
  }, [socket]);

  // ページを離れたら接続をすぐ閉じる。ブラウザがページを裏で保持すると接続だけが残り、
  // 相手に「切れた」と伝わるまで20秒ほどかかるため。「戻る」で復帰したら席に戻る
  useEffect(() => {
    if (!socket) return;
    const leave = () => socket.disconnect();
    const comeBack = (e: PageTransitionEvent) => { if (e.persisted) socket.connect(); };
    window.addEventListener('pagehide', leave);
    window.addEventListener('pageshow', comeBack);
    return () => {
      window.removeEventListener('pagehide', leave);
      window.removeEventListener('pageshow', comeBack);
    };
  }, [socket]);

  const emitStateUpdate = (newStatePart: any) => {
    const { isOnline: on, socket: s, roomId: r } = latest.current;
    if (on && s && r) {
      s.emit('sync_state', { roomId: r, state: newStatePart });
    }
  };

  const clearRoomParam = () => {
    window.history.replaceState(null, '', window.location.pathname);
  };

  // 退出通知が相手に届いてから切断する（ack 付き emit、タイムアウト付き）
  const disconnectSocket = (s: Socket | null, r: string) => {
    if (!s) return;
    s.timeout(1500).emit('leave_room', { roomId: r }, () => s.disconnect());
  };

  // 1試合ぶんの状態を白紙に戻す。お題・スタート指定・ready も必ず一緒に消す
  const resetMatch = () => {
    setP1Target('');
    setP2Target('');
    setPairStart(null);
    setP1Ready(false);
    setP2Ready(false);
    setWinner(null);
    setCurrentPage('');
    setGlobalHistory([]);
    setTurnHistory([]);
    setMovesMade(0);
    setTurnCount(1);
    setCurrentPlayer(1);
    setTimeLeft(0);
    setHintsUsed([0, 0]);
    setHintTurn(0);
    setHintNote(null);
  };

  // オンライン対戦から明示退出してトップへ戻る（相手には player_disconnected が届く）
  const exitOnlineToSettings = () => {
    const { socket: s, roomId: r } = latest.current;
    disconnectSocket(s, r);
    clearRoomParam();
    setSocket(null);
    setIsOnline(false);
    setMyPlayerNum(null);
    setPeerLeft(false);
    setIsSuspended(false);
    setUndoRequest(null);
    // ルームで同期された設定・対戦状態を初期値へ戻す
    resetMatch();
    setCustomStartPage('');
    setStartPageMode('random');
    setMovesPhase1(1);
    setMovesPhaseN(2);
    setTurnTimeLimit(0);
    setMoveTimeLimit(0);
    setHintLimit(HINT_LIMIT);
    setOpenGoals(false);
    setGoalMode('auto');
    setPhase('settings');
  };

  // 席の本人証明: 端末に保存するランダムトークンで回線断からの席復帰を可能にする
  const seatToken = () => {
    // localStorageにすることでタブを閉じても端末に身分が残り、URL再訪で席に復帰できる。
    // 同一ブラウザの別タブは同じ身分を共有するため、後から開いたタブは先のタブをevictする
    let t = localStorage.getItem('wiki_soccer_seat_token');
    if (!t) {
      // sessionStorage時代のトークンを一度だけ引き継ぐ（更新直後の対戦中復帰用）
      t = sessionStorage.getItem('wiki_soccer_seat_token');
      if (t) sessionStorage.removeItem('wiki_soccer_seat_token');
    }
    if (!t) t = crypto.randomUUID();
    localStorage.setItem('wiki_soccer_seat_token', t);
    return t;
  };

  const joinRoom = (idOverride?: string) => {
    if (isJoining) return;
    const raw = idOverride ?? roomId;
    if (!raw || !raw.trim()) {
      showToast('部屋IDを入力してください');
      return;
    }
    setIsJoining(true);
    const newSocket = io();
    setSocket(newSocket);

    // サーバー側と同じ正規化を行い、以後のemitは正規化後のIDで送る
    const rid = raw.trim().toLowerCase().slice(0, 64);
    setRoomId(rid);

    const joinTimeout = window.setTimeout(() => {
      if (!latest.current.isOnline) {
        newSocket.disconnect();
        setSocket(null);
        setIsJoining(false);
        showToast('接続がタイムアウトしました');
      }
    }, 15000);

    // 自動再接続（transport復帰）でも席を取り戻す。初回connectもここで送られる
    newSocket.on('connect', () => {
      newSocket.emit('join_room', { roomId: rid, token: seatToken() });
    });
    newSocket.on('connect_error', () => {
      showToast('サーバーに接続できません。再試行しています...');
    });
    // 席を他の接続に奪われたとき（サーバー側切断は自動再接続されない）
    newSocket.on('evicted', () => {
      window.clearTimeout(joinTimeout);
      clearRoomParam();
      setSocket(null);
      setIsOnline(false);
      setMyPlayerNum(null);
      latest.current.myPlayerNum = null;
      setPeerLeft(false);
      setIsSuspended(false);
      setPhase('settings');
      showToast('同じプレイヤーが別の接続で復帰したため切断されました');
    });
    newSocket.on('disconnect', (reason) => {
      if (reason !== 'io server disconnect') {
        showToast('通信が切れました。再接続しています...');
      }
    });
    newSocket.on('room_full', () => {
      window.clearTimeout(joinTimeout);
      showToast('この部屋は満員です');
      newSocket.disconnect();
      setSocket(null);
      setIsJoining(false);
    });
    newSocket.on('joined', (data: { playerNum: 1 | 2 | 'spectator'; roomId?: string }) => {
      window.clearTimeout(joinTimeout);
      setMyPlayerNum(data.playerNum);
      // 直後のsync_state(ownTarget)やgame_readyがlatest経由のロールを参照するため、
      // レンダーを待たずに即反映する
      latest.current.myPlayerNum = data.playerNum;
      latest.current.isOnline = true;
      latest.current.roomId = rid;
      setIsOnline(true);
      setIsJoining(false);
      if (data.roomId) setRoomId(data.roomId);
      window.history.replaceState(null, '', `${window.location.pathname}?room=${encodeURIComponent(rid)}`);
      // 別ルームへの入室では前ゲームの目標を持ち越さない（同室への復帰はsync_stateで即復元される）
      setP1Target('');
      setP2Target('');

      if (data.playerNum === 'spectator') {
        setPhase('online_waiting');
        showToast('観戦者として参加しました');
      } else {
        // ゲーム途中への復帰は sync_state がすぐフェーズを戻すので待機画面を挟まない
        const curPhase = latest.current.phase;
        if (curPhase === 'settings' || curPhase === 'online_setup' || curPhase === 'online_waiting') {
          setPhase('online_waiting');
        }
      }
    });
    newSocket.on('game_ready', () => {
      setPhase('setup');
      setP1Ready(false);
      setP2Ready(false);
      setPeerLeft(false);
      setWinner(null);
      const cur = latest.current;
      if (cur.myPlayerNum === 1 && cur.roomId) {
        newSocket.emit('sync_state', {
          roomId: cur.roomId,
          state: {
            startPageMode: cur.startPageMode,
            customStartPage: cur.customStartPage,
            movesPhase1: cur.movesPhase1,
            movesPhaseN: cur.movesPhaseN,
            turnTimeLimit: cur.turnTimeLimit,
            moveTimeLimit: cur.moveTimeLimit,
            hintLimit: hintRef.current.limit,
            openGoals: hintRef.current.openGoals,
            phase: 'setup',
            p1Ready: false,
            p2Ready: false
          }
        });
      }
    });
  };

  // 共有リンク ?room= で開いたらそのまま参加
  // StrictModeのマウント2回実行で二重join→自分のソケットをevictしないようrefで一度だけ
  const autoJoinAttempted = useRef(false);
  useEffect(() => {
    // /r/<id> リンクの本番ページはサーバーが結果をHTML埋め込みで返す
    const embedded = (window as unknown as { __SHARED_RESULT__?: unknown }).__SHARED_RESULT__;
    if (embedded) {
      if (isSharedResult(embedded)) {
        setSharedResult(embedded);
        setPhase('result');
      }
      return;
    }
    // 開発モード等でHTML埋め込みがない /r/ パスはAPIから結果を引く
    const rid = window.location.pathname.match(/^\/r\/([A-Za-z0-9_.-]+)$/);
    if (rid) {
      fetch(`/api/result/${rid[1]}`)
        .then(res => (res.ok ? res.json() : null))
        .then(res => {
          if (res && isSharedResult(res)) {
            setSharedResult(res);
            setPhase('result');
          } else {
            showToast('結果リンクが見つかりませんでした');
            window.history.replaceState(null, '', '/');
          }
        })
        .catch(() => {
          showToast('結果リンクが見つかりませんでした');
          window.history.replaceState(null, '', '/');
        });
      return;
    }
    const params = new URLSearchParams(window.location.search);
    // 結果共有リンク ?r= があればリザルト画面を最優先で表示
    const r = params.get('r');
    if (r) {
      decodeResult(r).then(res => {
        if (res) {
          setSharedResult(res);
          setPhase('result');
        } else {
          showToast('結果リンクを読み込めませんでした');
          clearRoomParam();
        }
      });
      return;
    }
    const q = params.get('room');
    if (q && !autoJoinAttempted.current) {
      autoJoinAttempted.current = true;
      setRoomId(q);
      setPhase('online_setup');
      joinRoom(q);
    }
  }, []);

  // 勝利画面に入ったら結果埋め込みURL (?r=) を生成してシェアに使う
  useEffect(() => {
    if (phase !== 'won' || !winner || globalHistory.length === 0) {
      setShareUrl(null);
      return;
    }
    const result: SharedResult = {
      v: 1,
      s: globalHistory[0].title,
      w: winner,
      g: [p1Target, p2Target],
      h: globalHistory.map(e => [e.title, e.player] as [string, 1 | 2]),
    };
    let alive = true;
    // encodeResult がサーバー受理上限に収まるまで履歴を自動間引きする（上限超過なら null）
    encodeResult(result).then(async code => {
      if (!code) return;
      const shortUrl = await shareCodeToUrl(code);
      if (alive) setShareUrl(shortUrl);
    });
    return () => { alive = false; };
  }, [phase, winner, globalHistory, p1Target, p2Target]);

  const maxMoves = turnCount === 1 ? movesPhase1 : movesPhaseN;
  const currentTarget = currentPlayer === 1 ? p1Target : p2Target;

  const showToast = (message: string) => {
    setToastMessage(message);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToastMessage(null), 4000);
  };

  /** 入力されたゴールを正式な記事名にそろえる。使えない場合は理由を表示して null */
  const resolveGoal = async (raw: string, who: string): Promise<string | null> => {
    const typed = normalizeTitle(raw);
    if (!typed) {
      showToast(`${who}のゴールを入力してください`);
      return null;
    }
    if (!isPlayableTitle(typed)) {
      showToast(`${who}: このページはゴールに使えません`);
      return null;
    }
    try {
      const info = await loadArticle(typed);
      if (!info.exists) {
        showToast(`${who}: 「${typed}」という記事はありません。候補から選んでください`);
        return null;
      }
      if (info.disambiguation) {
        showToast(`${who}: 「${info.title}」は意味が複数あるページです。もう少し具体的に指定してください`);
        return null;
      }
      return info.title;
    } catch {
      return typed; // 確認できないだけなら入力を尊重して続ける
    }
  };

  // オンライン: 自分のゴールを確定する
  const handleReady = async (player: 1 | 2) => {
    if (isStarting) return;
    setIsStarting(true);
    try {
      const goal = await resolveGoal(player === 1 ? p1Target : p2Target, 'あなた');
      if (!goal) return;
      const now = latest.current;
      if (goal === (player === 1 ? now.p2Target : now.p1Target)) {
        showToast('相手と同じゴールは使えません。別の記事にしてください');
        return;
      }
      if (player === 1) {
        setP1Target(goal);
        setP1Ready(true);
        emitStateUpdate({ p1Ready: true, p1Target: goal });
      } else {
        setP2Target(goal);
        setP2Ready(true);
        emitStateUpdate({ p2Ready: true, p2Target: goal });
      }
    } finally {
      setIsStarting(false);
    }
  };

  // 二人とも準備できたら部屋主が確認画面へ進める（同時に押しても取りこぼさない）
  useEffect(() => {
    if (isOnline && myPlayerNum === 1 && phase === 'setup' && p1Ready && p2Ready) {
      setPhase('confirm');
      emitStateUpdate({ phase: 'confirm' });
    }
  }, [isOnline, myPlayerNum, phase, p1Ready, p2Ready]);

  // 1台で遊ぶとき、入力した二人のゴールを確定する
  const handleLocalReady = async () => {
    if (isStarting) return;
    setIsStarting(true);
    try {
      const a = await resolveGoal(p1Target, 'Player 1');
      if (!a) return;
      const b = await resolveGoal(p2Target, 'Player 2');
      if (!b) return;
      if (a === b) {
        showToast('二人のゴールが同じです。どちらかを変えてください');
        return;
      }
      setP1Target(a);
      setP2Target(b);
      setP1Ready(true);
      setP2Ready(true);
      setPhase('confirm');
    } finally {
      setIsStarting(false);
    }
  };

  /** 二人から同じくらい遠いスタート記事を選ぶ */
  const fetchFairStart = async (a: string, b: string): Promise<string> => {
    const res = await fetch(`/api/start?a=${encodeURIComponent(a)}&b=${encodeURIComponent(b)}`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.title) throw new Error('start fetch failed');
    return data.title;
  };

  /** 模擬対戦で確認済みのお題（二人のゴールとスタート）を1つ引く */
  const drawPair = async (l: Level = level): Promise<boolean> => {
    setFetchingPair(true);
    try {
      const recent = readJson<string[]>(RECENT_KEY, []);
      const res = await fetch(`/api/match?difficulty=${l}&avoid=${encodeURIComponent(recent.join('|'))}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      localStorage.setItem(RECENT_KEY, JSON.stringify([data.a, data.b, ...recent].slice(0, 24)));
      setP1Target(data.a);
      setP2Target(data.b);
      setPairStart({ a: data.a, b: data.b, start: data.start });
      setP1Ready(false);
      setP2Ready(false);
      emitStateUpdate({ pairTargets: { a: data.a, b: data.b }, p1Ready: false, p2Ready: false });
      return true;
    } catch {
      showToast('お題を用意できませんでした。通信を確認して、もう一度お試しください');
      return false;
    } finally {
      setFetchingPair(false);
    }
  };

  const startLocal = async () => {
    if (startPageMode === 'custom' && !isPlayableTitle(normalizeTitle(customStartPage))) {
      showToast('スタート記事を指定してください');
      return;
    }
    setWinner(null);
    if (goalMode === 'manual') {
      setP1Ready(false);
      setP2Ready(false);
      setPhase('setup');
    } else if (await drawPair()) {
      setPhase('handoff');
    }
  };

  // オンラインの部屋主は、相手がそろったらお題を自動で引く（各自で書き換えもできる）
  useEffect(() => {
    if (isOnline && myPlayerNum === 1 && phase === 'setup' && goalMode === 'auto' && !p1Target && !fetchingPair) {
      void drawPair();
    }
  }, [isOnline, myPlayerNum, phase, goalMode, p1Target]);

  // 有効な移動先リンク(ns=0)が1件も無いページは対戦が詰むため弾く
  const pageHasLinks = async (title: string): Promise<boolean> => {
    try {
      const res = await fetch(`https://ja.wikipedia.org/w/api.php?action=query&prop=links&plnamespace=0&pllimit=1&format=json&origin=*&titles=${encodeURIComponent(title)}`);
      const data = await res.json();
      const page = Object.values(data?.query?.pages ?? {})[0] as { missing?: boolean; links?: unknown[] } | undefined;
      if (!page || page.missing) return false;
      return Array.isArray(page.links) && page.links.length > 0;
    } catch {
      return true; // 検証自体の失敗では開始を妨げない
    }
  };

  const startGame = async () => {
    if (isStarting) return;
    if (!p1Target || !p2Target) {
      showToast('ゴールがまだ決まっていません');
      return;
    }

    setIsStarting(true);
    try {
      let startPage = '';
      if (startPageMode === 'custom' && customStartPage) {
        startPage = await loadArticle(customStartPage).then((i) => (i.exists ? i.title : ''), () => normalizeTitle(customStartPage));
        if (!startPage || !(await pageHasLinks(startPage))) {
          showToast('スタート記事が見つからないか、リンクがありません。別の記事にしてください');
          return;
        }
        if (isGoalOf(startPage, 1) || isGoalOf(startPage, 2)) {
          showToast('スタートとゴールが同じ記事です。どちらかを変えてください');
          return;
        }
      } else if (pairStart && pairStart.a === p1Target && pairStart.b === p2Target) {
        startPage = pairStart.start;
      } else {
        startPage = await fetchFairStart(p1Target, p2Target);
      }

      const initialTimeLeft = turnTimeLimit > 0 ? turnTimeLimit : moveTimeLimit;
      setCurrentPage(startPage);
      setGlobalHistory([{ title: startPage, player: 1 }]);
      setTurnHistory([startPage]);
      setCurrentPlayer(1);
      setTurnCount(1);
      setHintsUsed([0, 0]);
      setHintTurn(0);
      setHintNote(null);
      setMovesMade(0);
      setWinner(null);
      setTimeLeft(initialTimeLeft);
      setPhase('playing');
      setNavCounter(c => c + 1);
      emitStateUpdate({
        currentPage: startPage,
        globalHistory: [{ title: startPage, player: 1 }],
        turnHistory: [startPage],
        currentPlayer: 1,
        turnCount: 1,
        movesMade: 0,
        winner: null,
        timeLeft: initialTimeLeft,
        phase: 'playing',
        hintLimit,
        openGoals,
        hintsUsed: [0, 0],
        hintTurn: 0,
        // pairTargets経由で共有しておくと、途中復帰したプレイヤーが
        // 自分のゴールも正しく復元できる（単独キーは自分の入力欄を守るためフィルタされる）
        pairTargets: { a: p1Target, b: p2Target },
        p1Target,
        p2Target
      });
    } catch (e) {
      showToast('スタート記事を用意できませんでした。もう一度お試しください');
    } finally {
      setIsStarting(false);
    }
  };

  /** ヒントを1回ぶん使ったことにする。内容は相手に送らず、使った事実だけを共有する */
  const spendHint = (note: string[] | null) => {
    if (hintTurn === turnCount) return;
    const used: [number, number] = currentPlayer === 1 ? [hintsUsed[0] + 1, hintsUsed[1]] : [hintsUsed[0], hintsUsed[1] + 1];
    setHintsUsed(used);
    setHintTurn(turnCount);
    setHintNote(note);
    emitStateUpdate({ hintsUsed: used, hintTurn: turnCount });
  };

  const finishGame = (won: 1 | 2, history: HistoryEntry[], page: string) => {
    isFiringRandomMove.current = false;
    randomMoveRetries.current = 0;
    setToastMessage(null); // 結果の上に古いお知らせを残さない
    setGlobalHistory(history);
    setWinner(won);
    setPhase('won');
    localStorage.removeItem(SAVE_KEY);
    setHasSaveData(false);

    const record: PastGameRecord = {
      id: Date.now().toString(),
      date: new Date().toLocaleString(),
      winner: won,
      p1Target,
      p2Target,
      history,
      startPage: history[0]?.title ?? page,
    };
    localStorage.setItem(RECORDS_KEY, JSON.stringify([record, ...readJson<PastGameRecord[]>(RECORDS_KEY, [])].slice(0, 50)));

    // サーバーは「終局後」の記録しか受け付けないので、必ず終局を先に伝える
    emitStateUpdate({ currentPage: page, globalHistory: history, winner: won, phase: 'won' });
    if (isOnline && socket && roomId) {
      socket.emit('sync_record', { roomId, record });
    }
  };

  const handleLinkClick = (rawTitle: string) => {
    if (phase !== 'playing') return;
    if (isSuspended || peerLeft) {
      showToast(isSuspended ? '中断中は操作できません' : '相手の復帰を待っています');
      return;
    }
    if (isOnline && myPlayerNum !== currentPlayer) {
      showToast('相手のターン中です');
      return;
    }

    const decodedTitle = normalizeTitle(rawTitle);

    // 今いる記事へのリンクは移動に数えない
    if (decodedTitle === currentPage) {
      return;
    }

    // ゴールへのリンクは、移動回数を使い切っていても・別名のリンクでも必ず踏める
    if (isGoalOf(decodedTitle, currentPlayer)) {
      setNavCounter(c => c + 1);
      setCurrentPage(currentTarget);
      finishGame(currentPlayer, [...globalHistory, { title: currentTarget, player: currentPlayer }], currentTarget);
      return;
    }
    
    // Normal limit check (if not winning)
    if (movesMade >= maxMoves) {
      showToast(`「${decodedTitle}」はゴールではありません。「ターン終了」を押してください`);
      return;
    }

    // Normal move
    setCurrentPage(decodedTitle);
    setMovesMade(m => m + 1);
    setNavCounter(c => c + 1);
    const newTimeLeft = moveTimeLimit > 0 ? moveTimeLimit : timeLeft;
    if (moveTimeLimit > 0) {
      setTimeLeft(moveTimeLimit);
    }
    const newGlobal = [...globalHistory, { title: decodedTitle, player: currentPlayer }];
    const newTurn = [...turnHistory, decodedTitle];
    setGlobalHistory(newGlobal);
    setTurnHistory(newTurn);
    isFiringRandomMove.current = false;
    // 移動履歴も同期する（相手側の履歴が腐らないよう毎手送る）
    emitStateUpdate({
      currentPage: decodedTitle,
      movesMade: movesMade + 1,
      timeLeft: newTimeLeft,
      globalHistory: newGlobal,
      turnHistory: newTurn,
    });
  };

  useEffect(() => {
    const handleMessage = (e: MessageEvent) => {
      if (!e.data) return;
      if (e.data.type === 'WIKI_LINK_CLICK') {
        handleLinkClick(e.data.title);
      } else if (e.data.type === 'WIKI_PAGE_INFO') {
        // 別名のリンクで着地した場合も、正式名がゴールなら勝ちにする（判定は手番の人の画面だけ）
        const canon = normalizeTitle(String(e.data.title || ''));
        const myTurn = !isOnline || myPlayerNum === currentPlayer;
        if (canon && canon !== currentPage && phase === 'playing' && myTurn && isGoalOf(canon, currentPlayer)) {
          handleLinkClick(canon);
        }
      } else if (e.data.type === 'WIKI_LINK_BLOCKED') {
        if (phase === 'playing') showToast('そのリンクは使えません（日本語版の記事だけ移動できます）');
      } else if (e.data.type === 'WIKI_RELOAD') {
        setNavCounter(c => c + 1);
      } else if (e.data.type === 'WIKI_PAGE_ERROR') {
        // 存在しない記事に入ってしまったら、その1手はなかったことにする
        if (e.data.kind === 'missing' && phase === 'playing' && turnHistory.length > 1 && (!isOnline || myPlayerNum === currentPlayer)) {
          showToast('記事が見つからなかったので、1つ前に戻しました');
          executeUndo();
        }
      } else if (e.data.type === 'HINT_RESULT') {
        setShowHint(false);
        if (!e.data.title) showToast('ページの中にリンクが見つかりませんでした（回数は減りません）');
        else spendHint(null);
        if (!e.data.title) return;
        showToast(`光っている「${e.data.label || e.data.title}」が近道です`);
      } else if (e.data.type === 'WIKI_SCROLL' && isOnline && myPlayerNum === currentPlayer) {
        socket?.emit('sync_scroll', { roomId, scrollY: e.data.scrollY });
      } else if (e.data.type === 'WIKI_CURSOR' && isOnline && myPlayerNum === currentPlayer) {
        socket?.emit('sync_cursor', { roomId, x: e.data.x, y: e.data.y });
      } else if (e.data.type === 'RANDOM_LINK_RESULT') {
        // 自動移動の発射に対する応答のみ処理（遅延到着の古い応答で勝手に動かない）
        if (!isFiringRandomMove.current) return;
        isFiringRandomMove.current = false;
        const randomTitle = normalizeTitle(String(e.data.title || ''));
        if (randomTitle && randomTitle !== currentPage) {
          randomMoveRetries.current = 0;
          handleLinkClick(e.data.title);
        } else if (randomMoveRetries.current < 3) {
          // 自己リンク/有効リンクなしページ: 上限まで引き直す
          randomMoveRetries.current += 1;
          const iframe = iframeRef.current;
          if (iframe && iframe.contentWindow) {
            isFiringRandomMove.current = true;
            iframe.contentWindow.postMessage({ type: 'GET_RANDOM_LINK', currentTitle: currentPage }, '*');
          }
        } else {
          // 有効リンクが尽きた → ターンを消費して交代（無限ループ防止）
          randomMoveRetries.current = 0;
          handleEndTurn();
        }
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [movesMade, maxMoves, currentTarget, currentPlayer, phase, isOnline, myPlayerNum, socket, roomId, currentPage, isSuspended, peerLeft, globalHistory, turnHistory, p1Info, p2Info, hintsUsed, hintTurn, turnCount]);

  const handleEndTurn = () => {
    isFiringRandomMove.current = false;
    randomMoveRetries.current = 0;
    if (isOnline && myPlayerNum !== currentPlayer) return;
    if (isSuspended || peerLeft) return;
    const nextPlayer = currentPlayer === 1 ? 2 : 1;
    // 相手のゴールの上で手番を終えたらオウンゴール
    if (isGoalOf(currentPage, nextPlayer)) {
      finishGame(nextPlayer, globalHistory, currentPage);
      return;
    }
    const newTimeLeft = turnTimeLimit > 0 ? turnTimeLimit : moveTimeLimit;
    setCurrentPlayer(nextPlayer);
    setTurnCount(c => c + 1);
    setMovesMade(0);
    setTurnHistory([currentPage]);
    setTimeLeft(newTimeLeft);
    emitStateUpdate({ currentPlayer: nextPlayer, turnCount: turnCount + 1, movesMade: 0, turnHistory: [currentPage], timeLeft: newTimeLeft });
  };

  useEffect(() => {
    if (phase !== 'playing' || isSuspended || peerLeft) return;
    if (!pageLoaded) return;

    const limit = turnTimeLimit > 0 ? turnTimeLimit : moveTimeLimit;
    if (limit === 0) return;
    
    if (timeLeft <= 0) {
      if (turnTimeLimit > 0) {
        handleEndTurn();
      } else if (moveTimeLimit > 0) {
        if (movesMade >= maxMoves) {
          handleEndTurn();
        } else if (!isOnline || myPlayerNum === currentPlayer) {
          if (!isFiringRandomMove.current) {
            // iframe が無いときにフラグだけ立つと以後の自動移動が全て死ぬため、送信できる時だけ立てる
            const iframe = iframeRef.current;
            if (iframe && iframe.contentWindow) {
              isFiringRandomMove.current = true;
              randomMoveRetries.current = 0;
              iframe.contentWindow.postMessage({ type: 'GET_RANDOM_LINK', currentTitle: currentPage }, '*');
            }
          }
        }
      }
      return;
    }
    
    const timerId = setTimeout(() => {
      if (timeLeft > 0) {
        setTimeLeft(t => Math.max(0, t - 1));
      }
    }, 1000);

    return () => clearTimeout(timerId);
  }, [timeLeft, phase, turnTimeLimit, moveTimeLimit, currentPage, currentPlayer, isSuspended, peerLeft, movesMade, maxMoves, pageLoaded, p1Info, p2Info]);

  // プロキシ応答なしでページがいつまでも読めないときの再読み込み
  useEffect(() => {
    if (phase !== 'playing' || pageLoaded) {
      pageLoadRetries.current = 0;
      return;
    }
    const t = window.setTimeout(() => {
      if (latest.current.pageLoaded) return;
      if (pageLoadRetries.current < 2) {
        pageLoadRetries.current += 1;
        setNavCounter((c) => c + 1);
      } else {
        showToast('ページの読み込みに失敗しました。ネットワークを確認してください');
      }
    }, 15000);
    return () => window.clearTimeout(t);
  }, [phase, pageLoaded, iframeKey]);

  // undo_acceptハンドラからも呼ばれるため、可変状態はlatest経由で読む
  const executeUndo = () => {
    isFiringRandomMove.current = false;
    const { turnHistory: th, globalHistory: gh, movesMade: mm, moveTimeLimit: mtl } = latest.current;
    if (th.length <= 1) return;
    const newHistory = th.slice(0, -1);
    const previousPage = newHistory[newHistory.length - 1];
    const newGlobal = gh.slice(0, -1);
    const newMoves = Math.max(0, mm - 1);

    setTurnHistory(newHistory);
    setGlobalHistory(newGlobal);
    setCurrentPage(previousPage);
    setMovesMade(newMoves);
    setNavCounter(c => c + 1);
    if (mtl > 0) setTimeLeft(mtl);

    emitStateUpdate({ currentPage: previousPage, turnHistory: newHistory, movesMade: newMoves, globalHistory: newGlobal });
  };

  const handleUndo = () => {
    if (isOnline && myPlayerNum !== currentPlayer) return;
    if (isSuspended || peerLeft) return;
    if (turnHistory.length <= 1) return;
    
    if (isOnline) {
      socket?.emit('undo_request', { roomId, fromPlayer: myPlayerNum });
      showToast('相手に「戻る」をリクエストしました...');
    } else {
      executeUndo();
    }
  };

  const handleSuspend = () => {
    if (isOnline) {
      setIsSuspended(true);
      socket?.emit('suspend', { roomId });
      showToast('ゲームを中断しました（相手は待機中です）');
    }
  };

  const handleResume = () => {
    if (isOnline) {
      setIsSuspended(false);
      socket?.emit('resume', { roomId });
      showToast('ゲームを再開しました');
    }
  };

  const handleSaveAndQuit = () => {
    const stateToSave: SavedGame = {
      phase: 'playing',
      startPageMode,
      customStartPage,
      movesPhase1,
      movesPhaseN,
      turnTimeLimit,
      moveTimeLimit,
      p1Target,
      p2Target,
      currentPlayer,
      turnCount,
      movesMade,
      currentPage,
      turnHistory,
      globalHistory,
      timeLeft,
      hintLimit,
      openGoals,
      hintsUsed,
      hintTurn
    };
    localStorage.setItem(SAVE_KEY, JSON.stringify(stateToSave));
    setHasSaveData(true);
    if (isOnline) {
      disconnectSocket(socket, roomId);
      clearRoomParam();
      setSocket(null);
      setIsOnline(false);
      setPeerLeft(false);
      setMyPlayerNum(null);
    }
    // 保存した試合の残りが次の新しい試合に混ざらないようにする
    resetMatch();
    setPhase('settings');
    showToast('保存しました。「続きから遊ぶ」で再開できます');
  };

  const loadGame = () => {
    const saved = localStorage.getItem(SAVE_KEY);
    if (saved) {
      try {
        const state: SavedGame = JSON.parse(saved);
        setStartPageMode(state.startPageMode);
        setCustomStartPage(state.customStartPage);
        setMovesPhase1(state.movesPhase1);
        setMovesPhaseN(state.movesPhaseN);
        setTurnTimeLimit(state.turnTimeLimit);
        setMoveTimeLimit(state.moveTimeLimit || 0);
        setP1Target(state.p1Target);
        setP2Target(state.p2Target);
        setCurrentPlayer(state.currentPlayer);
        setTurnCount(state.turnCount);
        setMovesMade(state.movesMade);
        setCurrentPage(state.currentPage);
        setTurnHistory(state.turnHistory);
        setGlobalHistory((state.globalHistory || []).map(entry => typeof entry === 'string' ? { title: entry, player: 1 } : entry));
        setTimeLeft(state.timeLeft);
        setHintLimit(state.hintLimit ?? HINT_LIMIT);
        setOpenGoals(state.openGoals ?? false);
        setHintsUsed(state.hintsUsed ?? [0, 0]);
        setHintTurn(state.hintTurn ?? 0);
        setNavCounter(c => c + 1);
        setPhase(state.phase);
      } catch(e) {
        showToast('セーブデータの読み込みに失敗しました');
      }
    }
  };

  const clearSave = () => {
    localStorage.removeItem(SAVE_KEY);
    setHasSaveData(false);
  };

  const isSpectator = myPlayerNum === 'spectator';

  const renderView = () => {
  // 共有結果の閲覧画面 (?r= で開いたとき)
  if (phase === 'result' && sharedResult) {
    const r = sharedResult;
    return (
      <SharedResultView
        result={r}
        onPlaySame={() => {
          // 同じスタート・ゴールで1台対戦を始める（/r/ や ?r= パスを消す）
          window.history.replaceState(null, '', '/');
          setSharedResult(null);
          resetMatch();
          setP1Target(r.g[0]);
          setP2Target(r.g[1]);
          setPairStart({ a: r.g[0], b: r.g[1], start: r.s });
          setP1Ready(true);
          setP2Ready(true);
          setPhase('confirm');
        }}
        onExit={() => {
          window.history.replaceState(null, '', '/');
          setSharedResult(null);
          setPhase('settings');
        }}
        onToast={showToast}
      />
    );
  }

  // Setup View Array
  if (phase === 'settings') {
    return (
      <HomeScreen
        level={level}
        onLevel={setLevel}
        onLocal={startLocal}
        onOnline={() => setPhase('online_setup')}
        busy={fetchingPair}
        canResume={hasSaveData}
        onResume={loadGame}
        onClearSave={clearSave}
        hasHistory={readJson<PastGameRecord[]>(RECORDS_KEY, []).length > 0}
        onHistory={() => setPhase('history')}
        onOdai={() => setPhase('inspector')}
        onRules={() => setShowRules(true)}
      >
            <div className="space-y-3">
              <span className="block text-sm font-bold text-gray-700">ゴール記事</span>
              <div className="flex gap-2">
                {([['auto', 'おまかせ'], ['manual', '自分たちで決める']] as const).map(([mode, label]) => (
                  <button
                    key={mode}
                    onClick={() => setGoalMode(mode)}
                    aria-pressed={goalMode === mode}
                    className={`flex-1 py-2 px-3 text-sm font-bold rounded-lg border ${goalMode === mode ? 'bg-gray-900 border-gray-900 text-white' : 'bg-white border-gray-300 text-gray-700 hover:bg-gray-50'}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-3">
              <label className="block text-sm font-bold text-gray-700">スタート記事</label>
              <div className="flex gap-2">
                <button
                  onClick={() => setStartPageMode('random')}
                  className={`flex-1 py-2 px-3 text-sm font-bold rounded-lg border ${startPageMode === 'random' ? 'bg-gray-900 border-gray-900 text-white' : 'bg-white border-gray-300 text-gray-700 hover:bg-gray-50'}`}
                >
                  おまかせ
                </button>
                <button
                  onClick={() => setStartPageMode('custom')}
                  className={`flex-1 py-2 px-3 text-sm font-bold rounded-lg border ${startPageMode === 'custom' ? 'bg-gray-900 border-gray-900 text-white' : 'bg-white border-gray-300 text-gray-700 hover:bg-gray-50'}`}
                >
                  指定する
                </button>
              </div>
              {startPageMode === 'custom' && (
                <div className="mt-2 text-sm font-medium">
                  <WikiAutocomplete 
                    value={customStartPage} 
                    onChange={setCustomStartPage} 
                    placeholder="例: Wikipedia または リンクをペースト" 
                  />
                </div>
              )}
            </div>

            <div className="space-y-3">
              <label className="block text-sm font-bold text-gray-700">1ターンの移動可能回数</label>
              <div className="flex gap-4">
                <div className="flex-1">
                  <span className="text-xs text-gray-500 mb-1 block">1ターン目</span>
                  <input type="number" min="1" max="10" value={movesPhase1} onChange={e => setMovesPhase1(Math.min(10, Math.max(1, Number(e.target.value) || 1)))} className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm font-medium focus:outline-none focus:ring-2 focus:ring-gray-900"/>
                </div>
                <div className="flex-1">
                  <span className="text-xs text-gray-500 mb-1 block">2ターン目以降</span>
                  <input type="number" min="1" max="10" value={movesPhaseN} onChange={e => setMovesPhaseN(Math.min(10, Math.max(1, Number(e.target.value) || 2)))} className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm font-medium focus:outline-none focus:ring-2 focus:ring-gray-900"/>
                </div>
              </div>
            </div>

            <div className="space-y-3">
              <label className="block text-sm font-bold text-gray-700">制限時間</label>
              <select 
                value={`${turnTimeLimit > 0 ? 'turn-' : moveTimeLimit > 0 ? 'move-' : 'none-'}${turnTimeLimit || moveTimeLimit}`}
                onChange={(e) => {
                  const [mode, valStr] = e.target.value.split('-');
                  const val = Number(valStr);
                  if (mode === 'turn') {
                    setTurnTimeLimit(val);
                    setMoveTimeLimit(0);
                  } else if (mode === 'move') {
                    setMoveTimeLimit(val);
                    setTurnTimeLimit(0);
                  } else {
                    setTurnTimeLimit(0);
                    setMoveTimeLimit(0);
                  }
                }}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm font-medium focus:outline-none focus:ring-2 focus:ring-gray-900 bg-white"
              >
                <option value="none-0">無制限</option>
                <option value="turn-15">ターン制限: 15秒</option>
                <option value="turn-30">ターン制限: 30秒</option>
                <option value="turn-60">ターン制限: 60秒</option>
                <option value="turn-120">ターン制限: 120秒</option>
                <option value="turn-180">ターン制限: 180秒</option>
                <option value="turn-300">ターン制限: 300秒</option>
                <option value="move-10">1移動制限: 10秒</option>
                <option value="move-15">1移動制限: 15秒</option>
                <option value="move-20">1移動制限: 20秒</option>
                <option value="move-30">1移動制限: 30秒</option>
                <option value="move-45">1移動制限: 45秒</option>
                <option value="move-60">1移動制限: 60秒</option>
                <option value="move-90">1移動制限: 90秒</option>
                <option value="move-120">1移動制限: 120秒</option>
              </select>
              <p className="text-xs text-gray-500">
                {moveTimeLimit > 0 ? '時間切れでランダムなリンクに自動移動します' : turnTimeLimit > 0 ? '時間切れでターンが交代します' : '時間制限なしでプレイします'}
              </p>
            </div>

            <div className="space-y-2">
              <span className="block text-sm font-bold text-gray-700">相手のゴール</span>
              <div className="flex gap-2">
                {([[false, 'ひみつ'], [true, 'お互いに見える']] as const).map(([v, label]) => (
                  <button
                    key={label}
                    onClick={() => setOpenGoals(v)}
                    aria-pressed={openGoals === v}
                    className={`flex-1 py-2 px-3 text-sm font-bold rounded-lg border ${openGoals === v ? 'bg-gray-900 border-gray-900 text-white' : 'bg-white border-gray-300 text-gray-700 hover:bg-gray-50'}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <p className="text-xs text-gray-500">{openGoals ? '相手を遠ざける妨害が、狙ってできます' : '相手の動きからゴールを読み合います'}</p>
            </div>
            <label className="flex items-center justify-between text-sm font-bold text-gray-700">
              ヒント（1人あたり）
              <select
                value={hintLimit}
                onChange={e => setHintLimit(Number(e.target.value))}
                className="px-3 py-2 border border-gray-300 rounded-lg bg-white font-medium"
              >
                {[0, 1, 2, 3].map(n => <option key={n} value={n}>{n === 0 ? 'なし' : `${n}回`}</option>)}
              </select>
            </label>
      </HomeScreen>
    );
  }

  if (phase === 'handoff') {
    return (
      <Handoff
        goals={[p1Target, p2Target]}
        open={openGoals}
        starting={isStarting}
        onStart={startGame}
        onRedraw={() => void drawPair()}
        onBack={() => { resetMatch(); setPhase('settings'); }}
      />
    );
  }

  if (phase === 'setup') {
    if (isOnline && myPlayerNum === 'spectator') {
      return (
        <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center gap-6 p-4">
          <div className="text-xl font-bold text-gray-600 animate-pulse">プレイヤーの設定を待っています...</div>
          <BackButton onClick={exitOnlineToSettings} label="部屋を出る" />
        </div>
      );
    }

    const isP1 = !isOnline || myPlayerNum === 1;
    const isP2 = !isOnline || myPlayerNum === 2;
    const showLocalTabs = !isOnline;

    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-2xl shadow-xl">
          <div className="p-6 text-white text-center bg-gray-900 rounded-t-2xl">
            <h1 className="text-3xl font-bold mb-2">Wikipedia Soccer</h1>
            <p className="text-white/90">{isOnline ? 'あなたのゴールを確認' : 'ゴール記事を決める'}</p>
          </div>
          
          <div className="p-6 space-y-6">
            {!isOnline && (
              <div className="bg-orange-50 text-orange-800 p-4 rounded-xl text-sm font-medium border border-orange-200">
                <AlertCircle className="w-5 h-5 inline-block mr-1" />
                自分のゴールを入力するときは、相手に画面を見せないでください
              </div>
            )}

            {isOnline && myPlayerNum === 1 && (
              <div className="flex gap-2">
                <select
                  value={level}
                  aria-label="むずかしさ"
                  onChange={(e) => { const l = e.target.value as Level; setLevel(l); void drawPair(l); }}
                  className="flex-1 min-w-0 px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white font-bold"
                >
                  {LEVEL_ORDER.map((l) => <option key={l} value={l}>{LEVEL_INFO[l].label}（{LEVEL_INFO[l].note}）</option>)}
                </select>
                <button
                  onClick={() => void drawPair()}
                  disabled={fetchingPair}
                  className="flex-none whitespace-nowrap px-3 py-2 bg-gray-100 hover:bg-gray-200 text-gray-800 font-bold rounded-lg text-sm disabled:opacity-50 flex items-center gap-1"
                >
                  {fetchingPair ? <Loader2 className="w-4 h-4 animate-spin" /> : <Dices className="w-4 h-4" />} 別のお題
                </button>
              </div>
            )}
            {isOnline && myPlayerNum === 2 && !p2Target && goalMode === 'auto' && (
              <p className="text-center font-bold text-gray-500 py-6">お題を用意しています…</p>
            )}

            {showLocalTabs && (
              <div className="flex gap-2">
                <button
                  onClick={() => setSetupTargetPlayer(prev => prev === 1 ? null : 1)}
                  className={`flex-1 py-2 rounded-lg font-bold text-sm ${setupTargetPlayer === 1 ? 'bg-red-600 text-white' : 'bg-gray-100 text-gray-600'}`}
                >
                  {setupTargetPlayer === 1 ? 'Player 1 を閉じる' : 'Player 1 を設定'}
                </button>
                <button
                  onClick={() => setSetupTargetPlayer(prev => prev === 2 ? null : 2)}
                  className={`flex-1 py-2 rounded-lg font-bold text-sm ${setupTargetPlayer === 2 ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-600'}`}
                >
                  {setupTargetPlayer === 2 ? 'Player 2 を閉じる' : 'Player 2 を設定'}
                </button>
              </div>
            )}

            {isP1 && (!showLocalTabs || setupTargetPlayer === 1) && (
              <div className={`p-4 rounded-xl border ${p1Ready ? 'bg-gray-100 border-gray-200 opacity-70' : 'bg-red-50 border-red-100'}`}>
                <div className="flex justify-between items-center mb-1">
                  <label className="block text-sm font-bold text-red-700">
                    Player 1
                  </label>
                </div>
                {p1Ready ? (
                  <div className="space-y-2">
                    <div className="py-3 px-3 font-medium text-gray-700 bg-white rounded border">
                      {p1Target} (準備完了)
                    </div>
                    <button
                      onClick={() => {
                        setP1Ready(false);
                        emitStateUpdate({ p1Ready: false });
                      }}
                      className="w-full py-2 px-4 bg-gray-200 hover:bg-gray-300 text-gray-800 font-bold rounded-lg text-sm transition-colors"
                    >
                      編集に戻る
                    </button>
                  </div>
                ) : (
                  isOnline && goalMode === 'auto'
                    ? p1Target && <GoalCard title={p1Target} player={1} />
                    : <WikiAutocomplete value={p1Target} onChange={setP1Target} placeholder="例: 織田信長" />
                )}
                {isOnline && !p1Ready && (
                  <button
                    onClick={() => void handleReady(1)}
                    disabled={!p1Target || isStarting || fetchingPair}
                    className="disabled:opacity-50 w-full mt-3 py-2 px-4 bg-red-600 hover:bg-red-700 text-white font-bold rounded-lg"
                  >
                    準備OK
                  </button>
                )}
              </div>
            )}

            {isP2 && (!showLocalTabs || setupTargetPlayer === 2) && (
              <div className={`p-4 rounded-xl border ${p2Ready ? 'bg-gray-100 border-gray-200 opacity-70' : 'bg-blue-50 border-blue-100'}`}>
                <div className="flex justify-between items-center mb-1">
                  <label className="block text-sm font-bold text-blue-700">
                    Player 2
                  </label>
                </div>
                {p2Ready ? (
                  <div className="space-y-2">
                    <div className="py-3 px-3 font-medium text-gray-700 bg-white rounded border">
                      {p2Target} (準備完了)
                    </div>
                    <button
                      onClick={() => {
                        setP2Ready(false);
                        emitStateUpdate({ p2Ready: false });
                      }}
                      className="w-full py-2 px-4 bg-gray-200 hover:bg-gray-300 text-gray-800 font-bold rounded-lg text-sm transition-colors"
                    >
                      編集に戻る
                    </button>
                  </div>
                ) : (
                  isOnline && goalMode === 'auto'
                    ? p2Target && <GoalCard title={p2Target} player={2} />
                    : <WikiAutocomplete value={p2Target} onChange={setP2Target} placeholder="例: 織田信長" />
                )}
                {isOnline && !p2Ready && (
                  <button
                    onClick={() => void handleReady(2)}
                    disabled={!p2Target || isStarting || fetchingPair}
                    className="disabled:opacity-50 w-full mt-3 py-2 px-4 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-lg"
                  >
                    準備OK
                  </button>
                )}
              </div>
            )}

            {!isOnline && (
              <button
                onClick={handleLocalReady}
                disabled={!p1Target || !p2Target || isStarting}
                className="w-full py-3 px-4 bg-gray-900 hover:bg-gray-800 disabled:bg-gray-300 disabled:cursor-not-allowed text-white font-bold rounded-xl shadow-lg transition-colors"
              >
                {isStarting ? '確認しています…' : '次へ'}
              </button>
            )}

            {isOnline && (myPlayerNum === 1 ? p1Ready && !p2Ready : p2Ready && !p1Ready) && (
              <div className="text-center font-bold text-gray-500 animate-pulse py-2">
                相手の準備を待っています...
              </div>
            )}
            {isOnline && (myPlayerNum === 1 ? !p1Ready : !p2Ready) && (
              <button
                onClick={() => setGoalMode(m => (m === 'auto' ? 'manual' : 'auto'))}
                className="w-full text-sm font-bold text-gray-500 hover:text-gray-800 underline"
              >
                {goalMode === 'auto' ? '自分でゴールを決める' : 'おまかせに戻す'}
              </button>
            )}

            <div className="flex justify-center">
              <BackButton
                onClick={() => isOnline ? exitOnlineToSettings() : setPhase('settings')}
                label={isOnline ? '部屋を出る' : 'トップへ戻る'}
              />
            </div>

          </div>
         </div>
      </div>
    );
  }

  if (phase === 'inspector') {
    return <ArticleInspector onBack={() => setPhase('settings')} />;
  }

  if (phase === 'online_setup') {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-2xl shadow-xl">
          <div className="p-6 text-white text-center bg-gray-900 rounded-t-2xl">
            <h1 className="text-3xl font-bold mb-2">オンライン対戦</h1>
            <p className="text-white/90">リンクを送るだけで始められます</p>
          </div>
          <div className="p-6 space-y-6">
            <button
              onClick={() => joinRoom(newRoomId())}
              disabled={isJoining}
              className="w-full py-4 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-lg font-bold rounded-xl flex items-center justify-center gap-2"
            >
              {isJoining ? <Loader2 className="w-5 h-5 animate-spin" /> : <Globe className="w-5 h-5" />} 新しい部屋を作る
            </button>
            <div className="space-y-3 border-t border-gray-200 pt-6">
              <label htmlFor="room-id" className="block text-sm font-bold text-gray-700">友だちの部屋に入る</label>
              <input
                id="room-id"
                type="text"
                value={roomId}
                onChange={e => setRoomId(e.target.value)}
                placeholder="部屋ID（例: k7m2xq）"
                onKeyDown={e => { if (e.key === 'Enter') joinRoom(); }}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm font-medium focus:outline-none focus:ring-2 focus:ring-gray-900"
              />
            </div>
            <button
              onClick={() => joinRoom()}
              disabled={isJoining}
              className="w-full py-3 px-4 border-2 border-gray-900 hover:bg-gray-50 disabled:opacity-50 text-gray-900 font-bold rounded-xl"
            >
              {isJoining ? '接続しています…' : 'この部屋に入る'}
            </button>
            <div className="flex justify-center pt-1">
              <BackButton onClick={() => setPhase('settings')} />
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (phase === 'online_waiting') {
    const inviteUrl = `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(roomId)}`;
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-2xl shadow-xl p-8 text-center space-y-6">
          <div className="space-y-2">
            <h1 className="text-2xl font-bold text-gray-900">{isSpectator ? '対戦の開始を待っています' : '友だちにリンクを送ろう'}</h1>
            <p className="text-gray-600 text-balance [word-break:auto-phrase]">{isSpectator ? '始まると自動で画面が切り替わります' : '相手が開くと、自動でゲームが始まります'}</p>
          </div>
          <button
            onClick={async () => {
              if (navigator.share) {
                try {
                  await navigator.share({ title: 'Wikipedia Soccer', text: 'Wikipedia Soccerで対戦しよう！', url: inviteUrl });
                  return;
                } catch {
                  // 共有をやめた場合はコピーに切り替える
                }
              }
              try {
                await navigator.clipboard.writeText(inviteUrl);
                showToast('招待リンクをコピーしました');
              } catch {
                window.prompt('このリンクを送ってください', inviteUrl);
              }
            }}
            className="w-full py-4 bg-emerald-600 hover:bg-emerald-700 text-white text-lg font-bold rounded-xl flex items-center justify-center gap-2"
          >
            <Share2 className="w-5 h-5" /> 招待リンクを送る
          </button>
          <p className="text-sm text-gray-600">部屋ID <span className="ml-1 font-mono text-lg font-bold text-gray-900">{roomId}</span></p>
          <p className="text-sm text-gray-500 flex items-center justify-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> 相手を待っています…</p>
          <BackButton onClick={exitOnlineToSettings} label="部屋を出る" />
        </div>
      </div>
    );
  }

  if (phase === 'history') {
    const pastRecords = readJson<PastGameRecord[]>(RECORDS_KEY, []);
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col p-4">
        <div className="max-w-2xl w-full mx-auto space-y-4 pt-10">
          <div className="flex items-center gap-4 mb-6">
             <BackButton onClick={() => setPhase('settings')} />
             <h1 className="text-2xl font-bold">プレイ履歴</h1>
          </div>
          {pastRecords.length === 0 ? (
             <div className="text-center text-gray-500 py-10 font-medium">履歴がありません</div>
          ) : (
             pastRecords.map(record => (
               <div key={record.id} className="bg-white rounded-xl shadow-sm p-5 border border-gray-100">
                 <div className="flex justify-between items-center mb-4 border-b pb-3">
                   <div className="font-bold text-sm text-gray-500">{record.date}</div>
                   <div className="font-bold text-lg flex items-center gap-1.5">
                     <Trophy className="w-5 h-5 text-yellow-500" />
                     Player {record.winner} の勝ち
                   </div>
                 </div>
                 <div className="space-y-3 mb-5 text-sm font-medium">
                   <div className="flex items-center gap-3">
                     <span className="font-bold text-red-600 w-20">P1 ゴール:</span>
                     <span>{record.p1Target}</span>
                   </div>
                   <div className="flex items-center gap-3">
                     <span className="font-bold text-blue-600 w-20">P2 ゴール:</span>
                     <span>{record.p2Target}</span>
                   </div>
                 </div>
                 <PastTrace record={record} />
               </div>
             ))
          )}
        </div>
      </div>
    );
  }

  if (phase === 'confirm') {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-2xl shadow-xl">
          <div className="p-6 text-white text-center bg-gray-900 rounded-t-2xl">
             <h1 className="text-3xl font-bold mb-2">最終確認</h1>
             <p className="text-white/90">ゲーム設定の確認</p>
          </div>
          <div className="p-6 space-y-5">
            <div className="bg-gray-50 p-4 rounded-xl border border-gray-200 text-sm space-y-3">
              <div className="flex justify-between">
                <span className="text-gray-500 font-bold">スタート:</span>
                <span className="font-bold text-gray-900">{startPageMode === 'custom' && customStartPage ? customStartPage : pairStart && pairStart.a === p1Target && pairStart.b === p2Target ? pairStart.start : 'おまかせ'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500 font-bold">制限時間:</span>
                <span className="font-bold text-gray-900">{moveTimeLimit > 0 ? `1移動制限: ${moveTimeLimit}秒` : turnTimeLimit > 0 ? `ターン制限: ${turnTimeLimit}秒` : '無制限 (なし)'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500 font-bold">移動回数:</span>
                <span className="font-bold text-gray-900">1手目 {movesPhase1}回 / 以降 {movesPhaseN}回</span>
              </div>
            </div>
            
            <div className="space-y-3">
              <div className="p-4 bg-red-50 border border-red-100 rounded-xl flex justify-between items-center">
                <span className="font-bold text-red-700">Player 1 のゴール:</span>
                {openGoals && p1Target ? <span className="font-bold text-gray-900">{p1Target}</span> : myPlayerNum === 'spectator' ? <span className="font-bold text-gray-400">????????</span> : (myPlayerNum === 1 || !isOnline) ? <HiddenTargetItem target={p1Target} /> : <span className="font-bold text-gray-400">????????</span>}
              </div>
              <div className="p-4 bg-blue-50 border border-blue-100 rounded-xl flex justify-between items-center">
                <span className="font-bold text-blue-700">Player 2 のゴール:</span>
                {openGoals && p2Target ? <span className="font-bold text-gray-900">{p2Target}</span> : myPlayerNum === 'spectator' ? <span className="font-bold text-gray-400">????????</span> : (myPlayerNum === 2 || !isOnline) ? <HiddenTargetItem target={p2Target} /> : <span className="font-bold text-gray-400">????????</span>}
              </div>
            </div>

            <button
               onClick={startGame}
               disabled={isStarting || (isOnline && myPlayerNum !== 1)}
               className="w-full mt-6 py-3 px-4 bg-green-600 hover:bg-green-700 text-white font-bold rounded-xl shadow-lg transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
            >
               {isStarting ? (
                  <div className="h-5 w-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                ) : (isOnline && myPlayerNum !== 1) ? (
                  <> Player 1 の開始を待っています…</>
                ) : (
                  <> <Play className="w-5 h-5" /> キックオフ！</>
                )}
            </button>
            <div className="flex gap-2 mt-2">
              <button
                 onClick={() => {
                   // オンライン中は退出処理を必ず通す（部屋に残ったままトップへ行くと
                   // 接続が生きたまま別操作できてしまう）
                   if (isOnline) exitOnlineToSettings();
                   else { resetMatch(); setPhase('settings'); }
                 }}
                 className="flex-1 py-3 text-gray-600 hover:text-gray-800 text-xs font-bold transition-colors bg-gray-100 hover:bg-gray-200 rounded-xl"
              >
                 {isOnline ? '部屋を出る' : 'トップへ戻る'}
              </button>
              <button
                 onClick={() => {
                   if (isOnline) {
                     if (myPlayerNum === 1) setP1Ready(false);
                     if (myPlayerNum === 2) setP2Ready(false);
                     setPhase('setup');
emitStateUpdate({
                        p1Ready: myPlayerNum === 1 ? false : p1Ready,
                        p2Ready: myPlayerNum === 2 ? false : p2Ready,
                        phase: 'setup'
                      });
                    } else {
                      setP1Ready(false);
                      setP2Ready(false);
                      setSetupTargetPlayer(null);
                      setPhase('setup');
                    }
                 }}
                 className="flex-1 py-3 text-indigo-600 hover:text-indigo-800 text-xs font-bold transition-colors bg-indigo-50 hover:bg-indigo-100 rounded-xl border border-indigo-100"
              >
                 ゴールを決め直す
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const isP1 = currentPlayer === 1;
  const isMyTurn = !isOnline || myPlayerNum === currentPlayer;
  return (
    <div className="ws-game-root w-full flex flex-col bg-slate-100 overflow-hidden relative">
      <div className="flex-none bg-white border-b shadow-sm z-10 w-full relative touch-none">
        <div className="absolute top-0 left-0 w-full h-1 bg-gray-200">
          <div 
            className={`h-full transition-all duration-300 ${isP1 ? 'bg-red-500' : 'bg-blue-500'}`} 
            style={{ width: `${(movesMade / maxMoves) * 100}%` }}
          />
        </div>
        
        <div className="max-w-full mx-auto px-4 py-3 flex flex-wrap sm:flex-nowrap items-center justify-between gap-4">
          
          <div className="flex flex-col flex-1 min-w-[200px]">
            <div className="flex items-center gap-2">
              <span className={`px-2 py-0.5 rounded text-xs font-bold ${isP1 ? 'bg-red-100 text-red-700' : 'bg-blue-100 text-blue-700'}`}>
                Player {currentPlayer} のターン
              </span>
              <span className="text-xs text-gray-500 font-medium tracking-tight">Turn {turnCount}</span>
              <span className="text-sm font-bold text-gray-700 ml-2">
                移動: {movesMade} / {maxMoves}
              </span>
              {(turnTimeLimit > 0 || moveTimeLimit > 0) && (
                <span className={`text-sm font-bold ml-2 flex items-center gap-1 ${timeLeft <= 5 ? 'text-red-600' : 'text-gray-700'}`}>
                  {moveTimeLimit > 0 ? '移動時間' : '残り時間'}: {timeLeft}秒
                  <span
                    className="inline-block"
                    style={{
                      display: 'inline-block',
                      width: '8px',
                      height: '8px',
                      borderRadius: '50%',
                      backgroundColor: timeLeft <= 5 ? '#dc2626' : '#6b7280',
                      transition: 'transform 0.9s cubic-bezier(0.4, 0, 0.2, 1), background-color 0.3s',
                      transform: timeLeft <= 5 ? 'scale(1.5)' : 'scale(1)',
                      WebkitTransform: timeLeft <= 5 ? 'scale(1.5)' : 'scale(1)',
                    }}
                  />
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 mt-2 text-sm min-w-0">
              {openGoals && p1Target && p2Target ? (
                <span className="font-bold min-w-0 flex flex-wrap gap-x-3">
                  <span className="text-red-700">{isOnline && myPlayerNum === 1 ? 'あなた' : isOnline && myPlayerNum === 2 ? '相手' : 'P1'}: {p1Target}</span>
                  <span className="text-blue-700">{isOnline && myPlayerNum === 2 ? 'あなた' : isOnline && myPlayerNum === 1 ? '相手' : 'P2'}: {p2Target}</span>
                </span>
              ) : isSpectator ? (
                <span className="text-gray-500">ゴールは決着までひみつです</span>
              ) : isOnline ? (
                // オンラインでは自分の画面を相手に見られないので、いつでも表示する
                <span className="font-bold text-gray-900 truncate">
                  <span className="text-gray-500">あなたのゴール:</span> {myPlayerNum === 1 ? p1Target : p2Target}
                </span>
              ) : (
                <button
                  onClick={() => {
                    window.clearTimeout(peekTimer.current);
                    setShowTarget(v => !v);
                    // 出しっぱなしで相手に見られないよう、自動で隠す
                    peekTimer.current = window.setTimeout(() => setShowTarget(false), 4000);
                  }}
                  className="flex items-center gap-1.5 bg-gray-100 hover:bg-gray-200 px-3 py-1.5 rounded-lg text-gray-700 font-bold max-w-full"
                >
                  {showTarget ? <Eye className="w-4 h-4 flex-none" /> : <EyeOff className="w-4 h-4 flex-none" />}
                  <span className="truncate">{showTarget ? currentTarget : '自分のゴールを見る'}</span>
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto justify-center">
            <button
              onClick={() => setShowRules(true)}
              className="px-3 py-2 flex items-center gap-1.5 text-sm font-medium border border-amber-200 rounded-lg bg-amber-50 hover:bg-amber-100 transition-colors text-amber-700"
              title="遊び方・ルール"
            >
              <HelpCircle className="w-4 h-4" /> <span className="hidden sm:inline">ルール</span>
            </button>
            {!isSpectator && (
              <>
                {isOnline ? (
                  isSuspended ? (
                    <button
                      onClick={handleResume}
                      className="px-3 py-2 flex items-center gap-1.5 text-sm font-medium border border-green-200 rounded-lg bg-green-50 hover:bg-green-100 transition-colors text-green-700"
                    >
                      <Play className="w-4 h-4" /> <span className="hidden sm:inline">再開</span>
                    </button>
                  ) : (
                    <button
                      onClick={handleSuspend}
                      className="px-3 py-2 flex items-center gap-1.5 text-sm font-medium border border-gray-200 rounded-lg bg-white hover:bg-gray-50 transition-colors text-gray-700"
                      title="ゲームを一時中断"
                    >
                      <Save className="w-4 h-4" /> <span className="hidden sm:inline">中断</span>
                    </button>
                  )
                ) : (
                  <button
                    onClick={handleSaveAndQuit}
                    className="px-3 py-2 flex items-center gap-1.5 text-sm font-medium border border-gray-200 rounded-lg bg-white hover:bg-gray-50 transition-colors text-gray-700"
                    title="中断してトップに戻る"
                  >
                    <Save className="w-4 h-4" /> <span className="hidden sm:inline">中断</span>
                  </button>
                )}
              </>
            )}
            {isOnline && (
              <button
                onClick={() => {
                  if (isSpectator || window.confirm('対戦を終了してトップへ戻りますか？（相手の画面も閉じられます）')) {
                    exitOnlineToSettings();
                  }
                }}
                className="px-3 py-2 flex items-center gap-1.5 text-sm font-medium border border-red-200 rounded-lg bg-white hover:bg-red-50 transition-colors text-red-600"
                title={isSpectator ? '観戦を終了してトップへ' : '対戦を終了してトップへ'}
              >
                <LogOut className="w-4 h-4" /> <span className="hidden sm:inline">退出</span>
              </button>
            )}
            {hintLimit > 0 && isMyTurn && !isSpectator && !isSuspended && phase === 'playing' && (
              <button
                onClick={() => setShowHint(v => !v)}
                className="px-3 py-2 flex items-center gap-1.5 text-sm font-bold rounded-lg bg-amber-500 hover:bg-amber-600 text-white"
              >
                <Lightbulb className="w-4 h-4" /> ヒント{Math.max(0, hintLimit - hintsUsed[currentPlayer - 1])}
              </button>
            )}
            {isMyTurn && !isSuspended && (
              <>
                <button
                  onClick={handleUndo}
                  disabled={movesMade === 0}
                  className="px-4 py-2 flex items-center gap-1.5 text-sm font-medium border border-gray-200 rounded-lg bg-white hover:bg-gray-50 disabled:opacity-40 disabled:hover:bg-white transition-colors"
                >
                  <RotateCcw className="w-4 h-4" /> 戻る
                </button>
                {movesMade >= maxMoves && (
                  <button
                    onClick={handleEndTurn}
                    className={`px-5 py-2 flex items-center gap-1.5 text-sm font-bold rounded-lg transition-transform animate-in fade-in zoom-in-95 shadow-sm
                      ${isP1 ? 'bg-red-600 hover:bg-red-700 text-white' : 'bg-blue-600 hover:bg-blue-700 text-white'}
                    `}
                  >
                    ターン終了 <ArrowRight className="w-4 h-4" />
                  </button>
                )}
              </>
            )}
          </div>

        </div>
        {phase === 'playing' && (
          <p className={`px-4 py-1.5 text-sm font-bold ${!isMyTurn || isSpectator ? 'bg-gray-100 text-gray-700' : isP1 ? 'bg-red-50 text-red-800' : 'bg-blue-50 text-blue-800'}`}>
            {isSpectator
              ? `観戦中: Player ${currentPlayer} の番です`
              : !isMyTurn
                ? '相手の番です。どこへ進むか見ておこう'
                : movesMade < maxMoves
                  ? `${isOnline ? 'あなたの番！ ' : ''}青いリンクを押して、ゴールに近づこう（あと${maxMoves - movesMade}回）`
                  : 'このページにゴールへのリンクがあれば押して勝ち！ なければ「ターン終了」'}
          </p>
        )}
      </div>
      
      {isSuspended && (
        <div className="absolute inset-0 z-40 bg-black/40 backdrop-blur-[2px] flex items-center justify-center">
          <div className="bg-white rounded-2xl shadow-2xl p-8 text-center space-y-4 max-w-sm mx-4">
            <div className="mx-auto w-16 h-16 bg-yellow-100 rounded-full flex items-center justify-center">
              <Save className="w-8 h-8 text-yellow-600" />
            </div>
            <h2 className="text-xl font-bold text-gray-900">ゲームが中断されています</h2>
            <p className="text-gray-600">相手の再開を待っています...</p>
            {isOnline && myPlayerNum !== 'spectator' && (
              <button
                onClick={handleResume}
                className="w-full py-2 px-4 bg-green-600 hover:bg-green-700 text-white font-bold rounded-lg"
              >
                自分で再開する
              </button>
            )}
          </div>
        </div>
      )}

      {peerLeft && (
        <div className="absolute inset-0 z-40 bg-black/40 backdrop-blur-[2px] flex items-center justify-center">
          <div className="bg-white rounded-2xl shadow-2xl p-8 text-center space-y-4 max-w-sm mx-4">
            <div className="mx-auto w-16 h-16 bg-red-100 rounded-full flex items-center justify-center">
              <Globe className="w-8 h-8 text-red-600 animate-pulse" />
            </div>
            <h2 className="text-xl font-bold text-gray-900">相手との通信が切れました</h2>
            <p className="text-gray-600">相手が同じ部屋に戻ると、続きから再開します</p>
            <button
              onClick={exitOnlineToSettings}
              className="w-full py-2 px-4 bg-gray-200 hover:bg-gray-300 text-gray-800 font-bold rounded-lg"
            >
              待たずにタイトルへ戻る
            </button>
          </div>
        </div>
      )}

      {undoRequest && !isSpectator && undoRequest.fromPlayer !== myPlayerNum && (
        <div className="absolute inset-0 z-40 bg-black/40 backdrop-blur-[2px] flex items-center justify-center">
          <div className="bg-white rounded-2xl shadow-2xl p-8 text-center space-y-4 max-w-sm mx-4">
            <div className="mx-auto w-16 h-16 bg-blue-100 rounded-full flex items-center justify-center">
              <RotateCcw className="w-8 h-8 text-blue-600" />
            </div>
            <h2 className="text-xl font-bold text-gray-900">Player {undoRequest.fromPlayer} が「戻る」をリクエストしています</h2>
            <p className="text-gray-600">1つ前のページに戻りますか？</p>
            <div className="flex gap-3">
              <button
                onClick={() => {
                  socket?.emit('undo_deny', { roomId });
                  setUndoRequest(null);
                }}
                className="flex-1 py-2 px-4 bg-gray-200 hover:bg-gray-300 text-gray-800 font-bold rounded-lg"
              >
                拒否
              </button>
              <button
                onClick={() => {
                  socket?.emit('undo_accept', { roomId });
                  executeUndo();
                  setUndoRequest(null);
                }}
                className="flex-1 py-2 px-4 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-lg"
              >
                許可
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Won View Overlay */}
      {phase === 'won' && (
        <div className="absolute inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="max-w-md w-full max-h-full overflow-y-auto bg-white rounded-2xl shadow-2xl p-6 text-center space-y-4">
            <div className="mx-auto w-14 h-14 bg-yellow-100 rounded-full flex items-center justify-center">
              <Trophy className="w-7 h-7 text-yellow-600" />
            </div>
            <h1 className="text-3xl font-bold text-gray-900">
              {isSpectator || !isOnline ? `Player ${winner} の勝ち！` : myPlayerNum === winner ? 'あなたの勝ち！' : '負けてしまった…'}
            </h1>
            <p className="text-gray-600 font-medium">
              {globalHistory[globalHistory.length - 1]?.player === winner
                ? `ゴール「${winner === 1 ? p1Target : p2Target}」に到達しました！`
                : `Player ${winner === 1 ? 2 : 1} が「${winner === 1 ? p1Target : p2Target}」でターンを終えて、オウンゴール！`}
            </p>
            <div className="space-y-4">
              <a 
                href={`https://ja.wikipedia.org/wiki/${encodeURIComponent(winner === 1 ? p1Target : p2Target)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full block py-2 px-4 border-2 border-yellow-500 text-yellow-600 font-bold rounded-xl hover:bg-yellow-50 transition-colors"
              >
                ゴールの記事を読む
              </a>
              
              <div className="text-sm p-3 bg-slate-50 border border-slate-200 rounded-lg text-slate-600 text-left">
                <span className="font-bold flex items-center gap-1"><AlertCircle className="w-4 h-4"/> もう一人のゴール</span>
                <p className="mt-1">Player {winner === 1 ? 2 : 1}: <a href={`https://ja.wikipedia.org/wiki/${encodeURIComponent(winner === 1 ? p2Target : p1Target)}`} target="_blank" rel="noopener noreferrer" className="font-bold text-blue-600 hover:underline">{winner === 1 ? p2Target : p1Target}</a></p>
              </div>
            </div>
            
            {winner && globalHistory[0] && <MatchTrace history={globalHistory} goals={[p1Target, p2Target]} winner={winner} />}

            {globalHistory[0] && <ShortRoutes start={globalHistory[0].title} goals={[p1Target, p2Target]} />}

            {(() => {
              const goal = winner === 1 ? p1Target : p2Target;
              const moves = globalHistory.length - 1;
              const shareText = isOnline
                ? `Wikipedia Soccer | 「${globalHistory[0]?.title ?? ''}」から ${moves}手で「${goal}」に到達 — Player ${winner} の勝利！`
                : `Wikipedia Soccer | 「${globalHistory[0]?.title ?? ''}」から ${moves}手で「${goal}」に到達！`;
              const url = shareUrl ?? '';
              return (
                <div className="flex gap-2">
                  <button
                    disabled={!shareUrl}
                    onClick={async () => {
                      if (navigator.share) {
                        try {
                          await navigator.share({ title: 'Wikipedia Soccer', text: shareText, url });
                          return;
                        } catch {
                          // キャンセル時はクリップボードへ
                        }
                      }
                      try {
                        await navigator.clipboard.writeText(`${shareText} ${url}`);
                        showToast('結果リンクをコピーしました');
                      } catch {
                        // クリップボードも使えない環境では選択可能なダイアログで渡す
                        window.prompt('以下をコピーしてください', `${shareText} ${url}`);
                      }
                    }}
                    className="flex-1 py-2 px-4 border-2 border-sky-500 text-sky-600 font-bold rounded-xl hover:bg-sky-50 transition-colors flex items-center justify-center gap-1.5 text-sm disabled:opacity-50 disabled:hover:bg-transparent"
                  >
                    <Share2 className="w-4 h-4" /> {shareUrl ? '結果をシェア' : 'リンクを準備中'}
                  </button>
                  <a
                    href={shareUrl ? `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(url)}` : undefined}
                    aria-disabled={!shareUrl}
                    onClick={e => { if (!shareUrl) e.preventDefault(); }}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`flex-1 py-2 px-4 border-2 border-gray-900 text-gray-900 font-bold rounded-xl hover:bg-gray-100 transition-colors flex items-center justify-center gap-1.5 text-sm ${!shareUrl ? 'opacity-50 pointer-events-none' : ''}`}
                  >
                    Xでポスト
                  </a>
                </div>
              );
            })()}

            <button
              onClick={() => {
                if (isOnline) {
                  if (isSpectator) {
                    // 観戦者が再戦を発火できないよう退出のみ許可
                    exitOnlineToSettings();
                    return;
                  }
                   resetMatch();
                   setPhase('setup');
                   // 前ゲームの残骸キー（winner/currentPage等）を残さないよう全面リセットして送る
                   emitStateUpdate({
                     p1Target: '', p2Target: '', pairTargets: { a: '', b: '' },
                     phase: 'setup', p1Ready: false, p2Ready: false,
                     winner: null, currentPage: '', globalHistory: [], turnHistory: [],
                     movesMade: 0, turnCount: 1, timeLeft: 0, pageLoaded: false,
                   });
                } else {
                   resetMatch();
                   void startLocal();
                }
              }}
              className="w-full py-3 px-4 bg-gray-900 hover:bg-gray-800 text-white font-bold rounded-xl transition-colors"
            >
              {isOnline && isSpectator ? '観戦を終了する' : '次のお題で遊ぶ'}
            </button>
            {!isSpectator && (
              <button
                onClick={() => { if (isOnline) exitOnlineToSettings(); else { resetMatch(); setPhase('settings'); } }}
                className="w-full py-2 text-sm text-gray-500 hover:text-gray-700 underline"
              >
                トップへ戻る
              </button>
            )}
          </div>
        </div>
      )}

      <div className="flex-1 w-full bg-white relative">
        {showHint && (
          <HintPanel
            page={currentPage}
            goal={currentTarget}
            secret={!isOnline && !openGoals}
            remaining={Math.max(0, hintLimit - hintsUsed[currentPlayer - 1])}
            usedThisTurn={hintTurn === turnCount}
            note={hintNote}
            onSpend={spendHint}
            onMessage={showToast}
            onShowLink={(links) => iframeRef.current?.contentWindow?.postMessage({ type: 'HIGHLIGHT_LINKS', candidates: links }, '*')}
            onClose={() => setShowHint(false)}
          />
        )}
        {!isMyTurn && isOnline && cursorPos && (
          <div
            className="absolute w-4 h-4 bg-red-500 rounded-full z-50 pointer-events-none opacity-60 transform -translate-x-1/2 -translate-y-1/2 transition-all duration-75 shadow-md border-2 border-white"
            style={{ left: `${cursorPos.x * 100}%`, top: `${cursorPos.y * 100}%` }}
          />
        )}
        <iframe
          key={iframeKey}
          ref={iframeRef}
          title="Wikipedia"
          // Wiki側スクリプトからlocalStorageや自オリジンを守る。注入スクリプトは動作する
          sandbox="allow-scripts"
          src={currentPage ? `/proxy/wiki/${encodeURIComponent(currentPage)}` : ''}
          onLoad={() => {
            setPageLoaded(true);
            if (isOnline && myPlayerNum === currentPlayer) {
              emitStateUpdate({ pageLoaded: true });
            }
          }}
          className="w-full h-full border-0 absolute inset-0"
        />
      </div>

    </div>
  );
  };

  // お知らせとルールは、どの画面にいても必ず見えるよう一番外側に置く
  return (
    <>
      {renderView()}
      {toastMessage && (
        <div role="status" className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[70] w-max max-w-[calc(100%-2rem)] bg-gray-900 text-white px-5 py-3 rounded-2xl shadow-xl flex items-center gap-2 text-sm font-medium">
          <AlertCircle className="w-5 h-5 flex-none text-amber-400" />
          {toastMessage}
        </div>
      )}
      <RulesModal open={showRules} onClose={() => setShowRules(false)} />
    </>
  );
}

/** 履歴の1試合ぶん。開いたときだけ近さを調べる */
function PastTrace({ record }: { record: PastGameRecord }) {
  const [open, setOpen] = useState(false);
  if (open) return <MatchTrace history={record.history} goals={[record.p1Target, record.p2Target]} winner={record.winner} />;
  return (
    <button onClick={() => setOpen(true)} className="w-full py-2.5 text-sm font-bold bg-gray-100 hover:bg-gray-200 text-gray-800 rounded-lg flex items-center justify-center gap-1.5">
      <Play className="w-4 h-4" /> 試合の流れを見る（{record.history.length - 1}手）
    </button>
  );
}

/** 結果画面: スタートから二人のゴールまでの近道の例 */
function ShortRoutes({ start, goals }: { start: string; goals: [string, string] }) {
  const [routes, setRoutes] = useState<Array<string[] | null>>([]);
  const [a, b] = goals;
  useEffect(() => {
    let alive = true;
    Promise.all([a, b].map((g) =>
      fetch(`/api/route?from=${encodeURIComponent(start)}&goal=${encodeURIComponent(g)}`)
        .then((r) => r.json()).then((d) => (d.route ?? null) as string[] | null, () => null)
    )).then((rs) => { if (alive) setRoutes(rs); });
    return () => { alive = false; };
  }, [start, a, b]);
  if (!routes.some(Boolean)) return null;
  return (
    <div className="text-left text-sm bg-emerald-50 border border-emerald-200 p-4 rounded-lg space-y-1.5">
      <p className="font-bold text-emerald-900">こんな近道もありました</p>
      {routes.map((r, i) => r && (
        <p key={i} className={i === 0 ? 'text-red-700' : 'text-blue-700'}>{r.join(' → ')}</p>
      ))}
    </div>
  );
}

// Simple Autocomplete Component
function WikiAutocomplete({ value, onChange, placeholder }: { value: string, onChange: (v: string) => void, placeholder: string }) {
  const [results, setResults] = useState<string[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const debounceRef = useRef<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    let val = e.target.value;
    try {
      if (val.includes('wikipedia.org/wiki/')) {
        const url = new URL(val);
        const titleMatch = url.pathname.match(/\/wiki\/(.+)/);
        if (titleMatch && titleMatch[1]) {
          val = decodeURIComponent(titleMatch[1]).replace(/_/g, ' ');
        }
      }
    } catch(err) {
      // ignore
    }
    onChange(val);
  };

  useEffect(() => {
    if (!value) {
      setResults([]);
      return;
    }
    
    if (debounceRef.current) window.clearTimeout(debounceRef.current);
    
    debounceRef.current = window.setTimeout(async () => {
      // 古い入力の応答が新しい入力を上書きしないよう abort する
      abortRef.current?.abort();
      const ac = new AbortController();
      abortRef.current = ac;
      try {
        const res = await fetch(`https://ja.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(value)}&limit=5&format=json&origin=*`, { signal: ac.signal });
        const data = await res.json();
        if (ac.signal.aborted) return;
        setResults(data[1] || []);
        // 抽選などで値が入っただけのときは候補を開かない
        if (data[1]?.length > 0 && document.activeElement === inputRef.current) setIsOpen(true);
      } catch (e) {
        if (!ac.signal.aborted) console.error('Search failed', e);
      }
    }, 300);
    
    return () => {
      if (debounceRef.current) window.clearTimeout(debounceRef.current);
    };
  }, [value]);

  return (
    <div className="relative">
      <div className="relative flex items-center">
        <Search className="w-4 h-4 absolute left-3 text-gray-400" />
        <input
          ref={inputRef}
          type="text"
          value={value}
          onChange={handleInputChange}
          onFocus={() => { if (results.length > 0) setIsOpen(true); }}
          onBlur={() => setTimeout(() => setIsOpen(false), 200)}
          placeholder={placeholder}
          className="w-full pl-9 pr-3 py-3 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium"
        />
      </div>
      {isOpen && results.length > 0 && (
        <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-gray-200 rounded-lg shadow-lg z-20 max-h-60 overflow-y-auto">
          {results.map((res) => (
            <div
              key={res}
              onClick={() => {
                onChange(res);
                setIsOpen(false);
              }}
              className="px-4 py-3 hover:bg-blue-50 border-b border-gray-50 last:border-0 cursor-pointer text-sm font-medium text-gray-700"
            >
              {res}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function HiddenTargetItem({ target }: { target: string }) {
  const [show, setShow] = useState(false);
  return (
    <div 
      className="flex items-center gap-2 cursor-pointer select-none px-2 py-1 bg-white rounded shadow-sm border border-gray-100"
      onMouseDown={() => setShow(true)}
      onMouseUp={() => setShow(false)}
      onMouseLeave={() => setShow(false)}
      onTouchStart={() => setShow(true)}
      onTouchEnd={() => setShow(false)}
    >
      {show ? <Eye className="w-4 h-4 text-gray-600" /> : <EyeOff className="w-4 h-4 text-gray-400" />}
      <span className={`font-bold transition-colors ${show ? 'text-gray-900' : 'text-gray-400 tracking-widest'}`}>
        {show ? target : '••••••••'}
      </span>
    </div>
  );
}

