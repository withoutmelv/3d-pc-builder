import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  Backpack as BackpackIcon,
  Box,
  Check,
  ChevronLeft,
  ChevronRight,
  CircuitBoard,
  Cpu,
  Fan,
  GalleryHorizontal,
  Grid3x3,
  HardDrive,
  LayoutGrid,
  MemoryStick,
  Moon,
  RefreshCw,
  RotateCcw,
  Search,
  Sun,
  TriangleAlert,
  X,
  Zap,
} from 'lucide-react';
import { request } from '../api';
import { readDraftSelection, writeDraftSelection } from '../api/build-draft.js';
import { preset } from '../components/ui';
import { AssetViewport } from '../components/AssetViewport';
import {
  ASSET_CATEGORIES,
  formatDimensionsMm,
  formatTriangleCount,
} from '../../../shared/asset-catalog.js';
import '../styles/backpack.css';

const CATEGORY_ICONS = {
  case: Box,
  motherboard: CircuitBoard,
  cpu: Cpu,
  cooler: Fan,
  memory: MemoryStick,
  gpu: GalleryHorizontal,
  storage: HardDrive,
  psu: Zap,
};

const PAGE_SIZE = 48;

export default function Backpack() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const viewportRef = useRef(null);
  const gridScrollRef = useRef(null);

  const [selection, setSelection] = useState(() => readDraftSelection() || preset);
  const [category, setCategory] = useState(() => searchParams.get('category') || 'all');
  const [queryInput, setQueryInput] = useState(() => searchParams.get('q') || '');
  const [debouncedQuery, setDebouncedQuery] = useState(() => searchParams.get('q') || '');
  const [page, setPage] = useState(() => Math.max(1, Number(searchParams.get('page')) || 1));

  const [assetData, setAssetData] = useState({
    items: [],
    total: 0,
    totalAll: 0,
    page: 1,
    pageSize: PAGE_SIZE,
    totalPages: 1,
    categories: [],
  });
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState('');

  const [selectedAsset, setSelectedAsset] = useState(null);
  const [quality, setQuality] = useState('low');
  const [darkMode, setDarkMode] = useState(false);
  const [wireframe, setWireframe] = useState(false);
  const [autoRotate, setAutoRotate] = useState(false);
  const [viewerStatus, setViewerStatus] = useState({ loading: false, error: '', stats: null });

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(queryInput.trim());
    }, 160);
    return () => clearTimeout(timer);
  }, [queryInput]);

  useEffect(() => {
    let active = true;
    request('/parts')
      .then((allParts) => {
        if (!active) return;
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

  const initialAssetIdRef = useRef(searchParams.get('asset') || '');
  useEffect(() => {
    const targetId = initialAssetIdRef.current;
    if (!targetId) return;
    initialAssetIdRef.current = '';
    request(`/assets/${encodeURIComponent(targetId)}`)
      .then((asset) => {
        if (asset) setSelectedAsset(asset);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setListLoading(true);
    setListError('');
    const params = new URLSearchParams();
    params.set('category', category);
    if (debouncedQuery) params.set('q', debouncedQuery);
    params.set('page', String(page));
    params.set('pageSize', String(PAGE_SIZE));

    request(`/assets?${params.toString()}`, { signal: controller.signal })
      .then((data) => {
        setAssetData(data);
        setListLoading(false);
        setSelectedAsset((prev) => prev || data.items[0] || null);
      })
      .catch((err) => {
        if (err.name === 'AbortError') return;
        setListError(err.message || '加载失败');
        setListLoading(false);
      });

    return () => controller.abort();
  }, [category, debouncedQuery, page]);

  const selectAsset = useCallback(
    (asset) => {
      if (!asset) return;
      setSelectedAsset(asset);
      if (!asset.hasHigh) setQuality('low');
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set('asset', asset.id);
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const handleCategoryChange = (nextCategory) => {
    setCategory(nextCategory);
    setPage(1);
    gridScrollRef.current?.scrollTo({ top: 0 });
  };

  const handlePageChange = (nextPage) => {
    const bounded = Math.min(Math.max(1, nextPage), assetData.totalPages);
    setPage(bounded);
    gridScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleEquipSelected = () => {
    if (!selectedAsset?.partId) return;
    const isAlreadyEquipped = selection[selectedAsset.category] === selectedAsset.partId;
    if (isAlreadyEquipped) {
      navigate('/workbench');
      return;
    }
    const next = { ...selection, [selectedAsset.category]: selectedAsset.partId };
    setSelection(next);
    writeDraftSelection(next);
  };

  useEffect(() => {
    const onKeyDown = (e) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
      if (e.key === 'Escape') {
        navigate('/workbench');
        return;
      }
      if (!selectedAsset || assetData.items.length === 0) return;
      const idx = assetData.items.findIndex((item) => item.id === selectedAsset.id);
      if (idx === -1) return;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        if (idx + 1 < assetData.items.length) {
          e.preventDefault();
          selectAsset(assetData.items[idx + 1]);
        }
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        if (idx - 1 >= 0) {
          e.preventDefault();
          selectAsset(assetData.items[idx - 1]);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [assetData.items, navigate, selectAsset, selectedAsset]);

  const telemetryLine = useMemo(() => {
    const out = [];
    const dims = formatDimensionsMm(viewerStatus.stats?.dimensionsMm || selectedAsset?.dimensions);
    if (dims) out.push(dims);
    if (viewerStatus.stats?.triangles) out.push(formatTriangleCount(viewerStatus.stats.triangles));
    return out.join(' · ');
  }, [selectedAsset?.dimensions, viewerStatus.stats]);

  const isSelectedEquipped = Boolean(
    selectedAsset?.partId && selection[selectedAsset.category] === selectedAsset.partId,
  );

  return (
    <div className={`bp-page ${darkMode ? 'is-dark' : 'is-day'}`}>
      {/* Slim monochrome category icon rail */}
      <nav className="bp-nav" aria-label="核心部件">
        <button
          type="button"
          className="bp-nav-btn"
          aria-label="返回工作台"
          title="返回工作台 (Esc)"
          onClick={() => navigate('/workbench')}
        >
          <ArrowLeft size={16} />
        </button>

        <span className="bp-nav-sep" aria-hidden="true" />

        <button
          type="button"
          className={`bp-nav-btn ${category === 'all' ? 'is-active' : ''}`}
          aria-label="全部"
          title="全部"
          onClick={() => handleCategoryChange('all')}
        >
          <LayoutGrid size={15} strokeWidth={1.75} />
        </button>

        {ASSET_CATEGORIES.map((cat) => {
          const Icon = CATEGORY_ICONS[cat.id] || Box;
          return (
            <button
              key={cat.id}
              type="button"
              className={`bp-nav-btn ${category === cat.id ? 'is-active' : ''}`}
              aria-label={cat.label}
              title={cat.label}
              onClick={() => handleCategoryChange(cat.id)}
            >
              <Icon size={15} strokeWidth={1.75} />
            </button>
          );
        })}
      </nav>

      {/* Clean asset list */}
      <aside className="bp-list" aria-label="资产列表">
        <div className="bp-list-head">
          <label className="bp-search">
            <Search size={13} />
            <input
              type="text"
              aria-label="搜索部件"
              placeholder="搜索"
              value={queryInput}
              onChange={(e) => {
                setQueryInput(e.target.value);
                setPage(1);
              }}
            />
            {queryInput && (
              <button
                type="button"
                className="bp-search-clear"
                aria-label="清空搜索"
                onClick={() => {
                  setQueryInput('');
                  setPage(1);
                }}
              >
                <X size={12} />
              </button>
            )}
          </label>
        </div>

        <div className="bp-grid-scroll" ref={gridScrollRef}>
          {listError ? (
            <div className="bp-empty">
              <TriangleAlert size={18} strokeWidth={1.6} />
              <span>{listError}</span>
            </div>
          ) : listLoading && assetData.items.length === 0 ? (
            <div className="bp-empty">
              <span className="studio-spinner" />
            </div>
          ) : assetData.items.length === 0 ? (
            <div className="bp-empty">
              <BackpackIcon size={20} strokeWidth={1.5} />
              <span>无匹配部件</span>
            </div>
          ) : (
            <div className={`bp-asset-grid ${listLoading ? 'is-fetching' : ''}`}>
              {assetData.items.map((item) => {
                const Icon = CATEGORY_ICONS[item.category] || Box;
                const isSelected = selectedAsset?.id === item.id;
                const isEquipped = Boolean(item.partId && selection[item.category] === item.partId);

                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`bp-card ${isSelected ? 'is-selected' : ''}`}
                    onClick={() => selectAsset(item)}
                  >
                    <div className="bp-card-visual">
                      <Icon size={19} strokeWidth={1.45} />
                      {isEquipped && (
                        <span className="bp-card-check" aria-label="已装备">
                          <Check size={9} strokeWidth={2.8} />
                        </span>
                      )}
                    </div>
                    <strong className="bp-card-name">{item.name}</strong>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {assetData.totalPages > 1 && (
          <div className="bp-pager" aria-label="分页">
            <button
              type="button"
              className="bp-pager-btn"
              disabled={page <= 1}
              aria-label="上一页"
              onClick={() => handlePageChange(page - 1)}
            >
              <ChevronLeft size={14} />
            </button>
            <span className="bp-pager-info">
              {assetData.page} / {assetData.totalPages}
            </span>
            <button
              type="button"
              className="bp-pager-btn"
              disabled={page >= assetData.totalPages}
              aria-label="下一页"
              onClick={() => handlePageChange(page + 1)}
            >
              <ChevronRight size={14} />
            </button>
          </div>
        )}
      </aside>

      {/* Expansive Studio 3D Stage */}
      <main className="bp-stage" aria-label="3D 预览">
        <AssetViewport
          ref={viewportRef}
          asset={selectedAsset}
          quality={quality}
          darkMode={darkMode}
          wireframe={wireframe}
          autoRotate={autoRotate}
          onStatus={setViewerStatus}
        />

        <div className="bp-stage-tools">
          {selectedAsset?.hasHigh && (
            <div className="bp-quality-toggle" role="group" aria-label="模型精度">
              <button
                type="button"
                className={quality === 'low' ? 'is-active' : ''}
                onClick={() => setQuality('low')}
              >
                LOW
              </button>
              <button
                type="button"
                className={quality === 'high' ? 'is-active' : ''}
                onClick={() => setQuality('high')}
              >
                HIGH
              </button>
            </div>
          )}

          <button
            type="button"
            className={`bp-tool-btn ${autoRotate ? 'is-active' : ''}`}
            aria-label="自动旋转"
            title="自动旋转"
            onClick={() => setAutoRotate((v) => !v)}
          >
            <RefreshCw size={15} />
          </button>

          <button
            type="button"
            className={`bp-tool-btn ${wireframe ? 'is-active' : ''}`}
            aria-label="线框模式"
            title="线框模式"
            onClick={() => setWireframe((v) => !v)}
          >
            <Grid3x3 size={15} />
          </button>

          <button
            type="button"
            className="bp-tool-btn"
            aria-label={darkMode ? '浅色棚景' : '暗色棚景'}
            title={darkMode ? '浅色棚景' : '暗色棚景'}
            onClick={() => setDarkMode((v) => !v)}
          >
            {darkMode ? <Sun size={15} /> : <Moon size={15} />}
          </button>

          <button
            type="button"
            className="bp-tool-btn"
            aria-label="重置视角"
            title="重置视角"
            onClick={() => viewportRef.current?.resetCamera()}
          >
            <RotateCcw size={15} />
          </button>
        </div>

        {selectedAsset && (
          <div className="bp-stage-caption">
            <h1>{selectedAsset.name}</h1>
            {telemetryLine && <span>{telemetryLine}</span>}
          </div>
        )}

        {selectedAsset?.partId && (
          <div className="bp-stage-action">
            <button
              type="button"
              className={`bp-equip-btn ${isSelectedEquipped ? 'is-equipped' : ''}`}
              onClick={handleEquipSelected}
            >
              {isSelectedEquipped ? <Check size={14} strokeWidth={2.4} /> : null}
              <span>{isSelectedEquipped ? '已装备 · 去工作台' : '装备到工作台'}</span>
            </button>
          </div>
        )}

        {viewerStatus.loading && (
          <div className="bp-stage-overlay" role="status" aria-label="加载中">
            <span className="studio-spinner" />
          </div>
        )}

        {viewerStatus.error && !viewerStatus.loading && (
          <div className="bp-stage-overlay is-error" role="alert">
            <TriangleAlert size={18} />
            <span>{viewerStatus.error}</span>
            <button
              type="button"
              className="bp-retry-btn"
              onClick={() => viewportRef.current?.reload()}
            >
              重试
            </button>
          </div>
        )}
      </main>
    </div>
  );
}
