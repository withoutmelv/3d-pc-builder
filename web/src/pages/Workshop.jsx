import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Backpack,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  LockOpen,
  Pause,
  Play,
  Power,
  RotateCcw,
  Video,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { request } from '../api';
import { readDraftSelection, writeDraftSelection } from '../api/build-draft.js';
import { preset } from '../components/ui';
import { StudioViewport } from '../components/StudioViewport';
import { createWorkshopAudio } from '../audio/workshop-audio';
import { MODULE_DEFS, getWorkflowOrder } from '../three/studio-timeline';
import '../styles/workshop.css';

export default function Workshop() {
  const navigate = useNavigate();
  const viewportRef = useRef(null);
  const audioRef = useRef(null);

  const [catalogue, setCatalogue] = useState([]);
  const [selection, setSelection] = useState(() => readDraftSelection() || preset);
  const [muted, setMuted] = useState(false);
  const [hoverModule, setHoverModule] = useState(null);

  const [stageState, setStageState] = useState(() => ({
    playing: true,
    autoPlaying: true,
    activeModule: 'unbox',
    workflow: 'bench',
    isAio: false,
    cameraFollow: true,
    userOrbiting: false,
    order: getWorkflowOrder('bench', false),
    progress: Object.fromEntries(Object.keys(MODULE_DEFS).map((k) => [k, 0])),
    totalProgress: 0,
    darkMode: false,
    powered: false,
    bootFault: false,
    hoverHint: '',
  }));

  useEffect(() => {
    audioRef.current = createWorkshopAudio();
    return () => audioRef.current?.dispose();
  }, []);

  useEffect(() => {
    let active = true;
    request('/parts')
      .then((allParts) => {
        if (!active) return;
        setCatalogue(allParts);
        const validIds = new Set(allParts.map((p) => p.id));
        const draft = readDraftSelection();
        const merged = { ...preset };
        if (draft) {
          for (const [cat, pid] of Object.entries(draft)) {
            if (validIds.has(pid)) merged[cat] = pid;
          }
        }
        setSelection(merged);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const partsMap = useMemo(() => {
    const map = {};
    for (const [cat, pid] of Object.entries(selection)) {
      const found = catalogue.find((p) => p.id === pid);
      if (found) map[cat] = found;
    }
    return map;
  }, [catalogue, selection]);

  const openBackpack = useCallback(() => {
    writeDraftSelection(selection);
    navigate('/backpack');
  }, [navigate, selection]);

  const handleStateChange = useCallback((patch) => {
    setStageState((prev) => ({ ...prev, ...patch }));
  }, []);

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      audioRef.current?.setMuted(next);
      return next;
    });
  }, []);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
      if (e.code === 'Space') {
        e.preventDefault();
        viewportRef.current?.togglePlay();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        viewportRef.current?.stepForward();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        viewportRef.current?.stepBackward();
      } else if ((e.key === 'b' || e.key === 'B') && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        openBackpack();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [openBackpack]);

  const isFinished = !stageState.playing && stageState.totalProgress >= 0.99;
  const anyInstalled = stageState.totalProgress > 0.02;
  const allInstalled = stageState.order.every((k) => (stageState.progress[k] ?? 0) >= 0.999);

  return (
    <div className={`studio-shell ${stageState.darkMode ? 'is-dark' : 'is-day'}`}>
      <StudioViewport
        ref={viewportRef}
        parts={partsMap}
        audio={audioRef}
        onStateChange={handleStateChange}
      />

      {/* Top-right compact tools */}
      <div className="studio-corner-tools">
        {stageState.userOrbiting && stageState.cameraFollow && (
          <button
            className="studio-icon-btn"
            aria-label="回归运镜"
            title="回归跟随视角"
            onClick={() => viewportRef.current?.resetCamera()}
          >
            <Crosshair size={15} />
          </button>
        )}

        <button
          className={`studio-icon-btn ${!stageState.cameraFollow ? 'is-active' : ''}`}
          aria-label={stageState.cameraFollow ? '切换自由视角锁定' : '开启运镜跟随'}
          title={
            stageState.cameraFollow
              ? '镜头自动跟随（点击锁定自由视角）'
              : '自由视角已锁定（点击开启运镜跟随）'
          }
          onClick={() => viewportRef.current?.setCameraFollow(!stageState.cameraFollow)}
        >
          {stageState.cameraFollow ? <Video size={15} /> : <LockOpen size={15} />}
        </button>

        <button
          className="studio-icon-btn"
          aria-label={muted ? '开启音效' : '静音'}
          title={muted ? '开启音效' : '静音'}
          onClick={toggleMute}
        >
          {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
        </button>

        <button
          className="studio-backpack-btn"
          aria-label="打开仓库"
          title="仓库 (B)"
          onClick={openBackpack}
        >
          <Backpack size={14} strokeWidth={1.9} />
          <span>仓库</span>
        </button>
      </div>

      {/* Subtle 3D hover micro-hint (only appears while hovering an interactive 3D object) */}
      {stageState.hoverHint && (
        <div className="studio-hover-chip" role="status">
          {stageState.hoverHint}
        </div>
      )}

      {/* Bottom interactive module & cinema playback dock */}
      <div className="studio-dock">
        <button
          className="dock-play-btn"
          aria-label={isFinished ? '重播' : stageState.playing ? '暂停' : '播放'}
          title={isFinished ? '重播全流程' : stageState.playing ? '暂停' : '自动播放剩余步骤'}
          onClick={() => viewportRef.current?.togglePlay()}
        >
          {isFinished ? (
            <RotateCcw size={15} />
          ) : stageState.playing ? (
            <Pause size={15} />
          ) : (
            <Play size={15} />
          )}
        </button>

        <button
          className="dock-step-btn"
          aria-label="撤回一步"
          title="拆回上一步"
          disabled={!anyInstalled}
          onClick={() => viewportRef.current?.stepBackward()}
        >
          <ChevronLeft size={15} />
        </button>

        <div className="dock-timeline" role="group" aria-label="装机模块">
          {hoverModule && (
            <span className="dock-tooltip" style={{ left: `${hoverModule.x}%` }}>
              {hoverModule.label}
            </span>
          )}
          <div className="dock-segments">
            {stageState.order.map((modId, idx) => {
              const fill = stageState.progress[modId] ?? 0;
              const label = MODULE_DEFS[modId]?.label || modId;
              const isCurrent = stageState.activeModule === modId;
              return (
                <button
                  key={modId}
                  type="button"
                  aria-label={label}
                  className={`dock-seg ${isCurrent ? 'is-current' : ''} ${fill > 0.99 ? 'is-done' : ''}`}
                  onMouseEnter={() =>
                    setHoverModule({
                      x: ((idx + 0.5) / stageState.order.length) * 100,
                      label: `${fill > 0.6 ? '拆下' : '安装'} · ${label}`,
                    })
                  }
                  onMouseLeave={() => setHoverModule(null)}
                  onClick={() => viewportRef.current?.toggleModule(modId)}
                >
                  <i style={{ transform: `scaleX(${fill})` }} />
                </button>
              );
            })}
          </div>
        </div>

        <button
          className="dock-step-btn"
          aria-label="前进一步"
          title="执行下一步"
          disabled={allInstalled}
          onClick={() => viewportRef.current?.stepForward()}
        >
          <ChevronRight size={15} />
        </button>

        {anyInstalled && !isFinished && !stageState.playing && (
          <button
            className="dock-step-btn"
            aria-label="重置工作台"
            title="全部拆回初始状态"
            onClick={() => viewportRef.current?.resetAll(false)}
          >
            <RotateCcw size={14} />
          </button>
        )}

        <span className="dock-sep" />

        <button
          className={`dock-power-btn ${stageState.powered ? (stageState.bootFault ? 'is-fault' : 'is-on') : ''}`}
          aria-label="电源开关"
          title={stageState.powered ? '关闭整机电源' : '点亮整机'}
          onClick={() => viewportRef.current?.togglePower()}
        >
          <Power size={15} />
        </button>
      </div>
    </div>
  );
}
