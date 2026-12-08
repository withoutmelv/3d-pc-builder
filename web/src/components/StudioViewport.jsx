import { WebGLRenderer } from 'three';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { disposeSharedLoader, loadPartModels } from '../three/detailed-models.js';
import { createStudioStage } from '../three/studio-stage.js';

export const StudioViewport = forwardRef(function StudioViewport(
  { parts, audio, onStateChange },
  ref,
) {
  const containerRef = useRef(null);
  const stageRef = useRef(null);
  const rendererRef = useRef(null);
  const onStateRef = useRef(onStateChange);
  onStateRef.current = onStateChange;
  const latestParts = useRef(parts);
  latestParts.current = parts;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useImperativeHandle(
    ref,
    () => ({
      play: () => stageRef.current?.play(),
      pause: () => stageRef.current?.pause(),
      togglePlay: () => stageRef.current?.togglePlay(),
      stepForward: () => stageRef.current?.stepForward(),
      stepBackward: () => stageRef.current?.stepBackward(),
      toggleModule: (id) => stageRef.current?.toggleModule(id),
      installModule: (id) => stageRef.current?.installModule(id),
      removeModule: (id) => stageRef.current?.removeModule(id),
      setWorkflow: (mode) => stageRef.current?.setWorkflow(mode),
      setCameraFollow: (enabled) => stageRef.current?.setCameraFollow(enabled),
      focusCategory: (cat) => stageRef.current?.focusCategory(cat),
      togglePower: () => stageRef.current?.togglePower(),
      resetAll: (playAfter) => stageRef.current?.resetAll(playAfter),
      resetCamera: () => stageRef.current?.resetCamera(),
      screenshot: () => stageRef.current?.screenshot(),
    }),
    [],
  );

  // Wait until `/api/parts` has hydrated `parts` (at least 1 selected SKU) before mounting stage.
  const hasSelection = Object.keys(parts || {}).length > 0;
  const selectionKey = Object.entries(parts || {})
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, p]) => `${k}:${p?.id || ''}`)
    .join('|');

  useEffect(() => {
    if (!hasSelection) return undefined;
    let cancelled = false;
    let renderer = rendererRef.current;

    if (!stageRef.current) {
      setLoading(true);
      setError('');
      Promise.resolve()
        .then(() => {
          if (cancelled) return;
          renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
          rendererRef.current = renderer;
          return loadPartModels(renderer, latestParts.current);
        })
        .then(() => {
          if (cancelled) return;
          const stage = createStudioStage(containerRef.current, {
            assetRenderer: renderer,
            audio: audio?.current,
            initialParts: latestParts.current,
            onStateChange: (patch) => onStateRef.current?.(patch),
          });
          stageRef.current = stage;
          setLoading(false);
        })
        .catch((err) => {
          if (renderer) {
            disposeSharedLoader(renderer);
            renderer.dispose();
            rendererRef.current = null;
          }
          if (cancelled) return;
          console.error(err);
          setLoading(false);
          setError('3D 渲染初始化失败');
        });
    } else {
      // Dynamic on-demand fetch for any newly equipped SKU before hot-swapping on stage
      loadPartModels(rendererRef.current, latestParts.current)
        .then(() => {
          if (cancelled || !stageRef.current) return;
          const changedCat = stageRef.current.updateParts(latestParts.current);
          if (changedCat) stageRef.current.focusCategory(changedCat);
        })
        .catch((err) => {
          if (!cancelled) console.error(err);
        });
    }

    return () => {
      cancelled = true;
    };
  }, [hasSelection, selectionKey, audio]);

  useEffect(
    () => () => {
      if (stageRef.current) {
        stageRef.current.dispose();
        stageRef.current = null;
      }
      if (rendererRef.current) {
        disposeSharedLoader(rendererRef.current);
        rendererRef.current = null;
      }
    },
    [],
  );

  return (
    <div className="studio-viewport" ref={containerRef}>
      {loading && (
        <div className="studio-loader" role="status" aria-label="加载中">
          <span className="studio-spinner" />
        </div>
      )}
      {error && (
        <div className="studio-loader is-error" role="alert">
          <span>{error}</span>
        </div>
      )}
    </div>
  );
});
