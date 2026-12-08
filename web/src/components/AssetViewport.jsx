import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { createAssetViewer } from '../three/asset-viewer.js';

export const AssetViewport = forwardRef(function AssetViewport(
  { asset, quality = 'low', darkMode = false, wireframe = false, autoRotate = false, onStatus },
  ref,
) {
  const containerRef = useRef(null);
  const viewerRef = useRef(null);
  const onStatusRef = useRef(onStatus);
  onStatusRef.current = onStatus;

  useImperativeHandle(
    ref,
    () => ({
      resetCamera: () => viewerRef.current?.resetCamera(),
      reload: () => {
        if (asset) viewerRef.current?.loadAsset(asset, { quality });
      },
    }),
    [asset, quality],
  );

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return undefined;
    const viewer = createAssetViewer(el, {
      onStatus: (status) => onStatusRef.current?.(status),
    });
    viewerRef.current = viewer;
    return () => {
      viewer.dispose();
      viewerRef.current = null;
    };
  }, []);

  useEffect(() => {
    viewerRef.current?.setDarkMode(darkMode);
  }, [darkMode]);

  useEffect(() => {
    viewerRef.current?.setWireframe(wireframe);
  }, [wireframe]);

  useEffect(() => {
    viewerRef.current?.setAutoRotate(autoRotate);
  }, [autoRotate]);

  useEffect(() => {
    viewerRef.current?.loadAsset(asset, { quality });
  }, [asset, quality]);

  return <div className="bp-stage-canvas" ref={containerRef} />;
});
