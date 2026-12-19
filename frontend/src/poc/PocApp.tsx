import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../components/Icon';
import { BRANDS } from '../data';
import { usePocCatalog } from '../hooks/usePocCatalog';
import { useTheme } from '../hooks/useTheme';
import { usePocRunner } from '../hooks/usePocRunner';
import { usePocStorage } from '../hooks/usePocStorage';
import { PocBrandContext, PocTextContext, usePocText } from '../hooks/usePocText';
import { downloadBlob } from '../lib/download';
import { BRAND_OPTIONS, BRAND_STORAGE_KEY, readStoredBrand, type BrandId } from '../lib/brand';
import { fetchPocSession, setPocMode, uploadPocDocument } from '../lib/pocApi';
import {
  buildPocCsv,
  buildPocJsonReport,
  EMPTY_PROMPT_OVERRIDE,
  errorMessage,
  guardModeLabel,
  modeLabel,
  outputText,
  pocStats,
  resolveGuardMode,
  resolveManualPrompt,
  resolvePocModel,
  resolvePromptOverride,
} from '../lib/pocFormat';
import { POC_TEXT } from '../lib/pocText';
import type {
  PocCase,
  PocCategory,
  PocDatasetSampleResult,
  PocGuardMode,
  PocLanguage,
  PocMode,
  PocResult,
  PocResultMap,
} from '../types/poc';
import { PocAssessment } from './PocAssessment';
import { PocCommandBar } from './PocCommandBar';
import { PocDetail, VendorEvidence } from './PocDetail';
import { PocExecutionPath } from './PocExecutionPath';
import { PocOutputPanel } from './PocOutputPanel';
import { PocOverview } from './PocOverview';
import { PocSidebar } from './PocSidebar';
import '../styles/poc.css';
import '../styles/poc-guardlab.css';
import '../styles/poc-light.css';
import '../styles/poc-shell.css';
import '../styles/poc-improvements.css';

type DetailTab = 'overview' | 'result' | 'dataset' | 'latency' | 'evidence';

const TOAST_MS = 3200;
const DETAIL_ID = 'poc-detail-workspace';
const NO_CASES: PocCase[] = [];
const NO_CATEGORIES: PocCategory[] = [];
const GUARD_DOCS_URL = 'https://docs.lakera.ai/docs/api/guard';

// Heavy tab content is split into its own chunk and loaded on demand so POC first paint stays lean.
const PocDatasetPanel = lazy(() => import('./PocDatasetPanel').then((mod) => ({ default: mod.PocDatasetPanel })));
const PocLatencyPanel = lazy(() => import('./PocLatencyPanel').then((mod) => ({ default: mod.PocLatencyPanel })));
const PocTuningPanel = lazy(() => import('./PocTuningPanel').then((mod) => ({ default: mod.PocTuningPanel })));

function PocTabFallback() {
  return (
    <div className="poc-tab-loading" role="status" aria-busy="true">
      <span className="poc-mini-spinner" aria-hidden="true" />
    </div>
  );
}

// On narrow screens the list and the detail share one column, so bring the opened detail into view.
function scrollToDetail() {
  if (!window.matchMedia('(max-width: 960px)').matches) return;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  window.setTimeout(() => {
    document.getElementById(DETAIL_ID)?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' });
  }, 30);
}

function useToast() {
  const [toast, setToast] = useState('');
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const notify = useCallback((message: string) => {
    setToast(message);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setToast(''), TOAST_MS);
  }, []);
  return { toast, notify };
}

const LANGUAGES: { id: PocLanguage; short: string; name: string }[] = [
  { id: 'vi', short: 'VI', name: 'Tiếng Việt' },
  { id: 'en', short: 'EN', name: 'English' },
];

function LanguageSwitch({
  language,
  disabled,
  onChange,
}: {
  language: PocLanguage;
  disabled: boolean;
  onChange: (language: PocLanguage) => void;
}) {
  const t = usePocText();
  return (
    <div className="poc-segmented sm" role="group" aria-label={t.language} title={t.language}>
      {LANGUAGES.map(({ id, short, name }) => (
        <button
          key={id}
          type="button"
          lang={id}
          className={language === id ? 'is-active' : ''}
          aria-pressed={language === id}
          aria-label={name}
          disabled={disabled}
          onClick={() => onChange(id)}
        >
          {short}
        </button>
      ))}
    </div>
  );
}

function LoadingDetail() {
  const t = usePocText().detail;
  return (
    <div className="poc-detail-empty">
      <span className="poc-empty-icon">
        <span className="poc-mini-spinner" />
      </span>
      <strong>{t.loadingTitle}</strong>
    </div>
  );
}

function PocWorkbench({ brand, onBrandChange }: { brand: BrandId; onBrandChange: (brand: BrandId) => void }) {
  const brandData = BRANDS[brand];
  const {
    results: allResults,
    manual,
    prefs,
    guardModes,
    promptOverrides,
    recordResult,
    updateManual,
    updatePrefs,
    setGuardMode,
    setPromptOverride,
    clearResults,
    syncSessionEpoch,
    docUploads,
    setDocUploads,
  } = usePocStorage(brand);
  const { data, loading, error, reload, syncMode } = usePocCatalog(prefs.language, brand);
  const t = POC_TEXT[prefs.language];
  const { toast, notify } = useToast();
  const { theme, toggleTheme } = useTheme();
  const [modeSaving, setModeSaving] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<DetailTab>('overview');
  const [docUploading, setDocUploading] = useState<Record<string, boolean>>({});
  const [datasetSelections, setDatasetSelections] = useState<Record<string, string>>({});
  const [misclassificationFocus, setMisclassificationFocus] = useState<{
    sample: PocDatasetSampleResult;
    datasetId: string | null;
    datasetName: string | null;
    nonce: number;
  } | null>(null);

  const cases = data?.cases ?? NO_CASES;
  // Follows the displayed catalog, which switches a moment after the interface language.
  const catalogLanguage = data?.language ?? prefs.language;
  const results: PocResultMap = allResults[catalogLanguage];
  const meta = data?.meta;
  const runtime = data?.runtime;
  const guard = runtime?.guard;
  const mode = runtime?.pocMode ?? 'on';
  const model = resolvePocModel(runtime, prefs.model);
  const defaultGuardMode: PocGuardMode = guard?.mode === 'monitor' ? 'monitor' : 'enforce';
  const guardModeFor = useCallback(
    (caseId: string): PocGuardMode => resolveGuardMode(guardModes, defaultGuardMode, caseId),
    [guardModes, defaultGuardMode]
  );
  const effectiveGuardModes = useMemo(
    () => Object.fromEntries(cases.filter((c) => c.runnable).map((c) => [c.id, guardModeFor(c.id)])),
    [cases, guardModeFor]
  );
  const runOptionsFor = useCallback(
    (testCase: PocCase) => {
      const uploaded = docUploads[`${testCase.id}:${testCase.language}`];
      const dataset = testCase.dataset
        ? datasetSelections[`${testCase.id}:${testCase.language}`] || testCase.dataset.defaultId
        : undefined;
      return {
        guardMode: guardModes[testCase.id],
        manualPrompt: testCase.dataset ? undefined : resolveManualPrompt(promptOverrides, testCase.id),
        ...(uploaded ? { uploadId: uploaded.id } : {}),
        ...(dataset ? { dataset } : {}),
      };
    },
    [datasetSelections, docUploads, guardModes, promptOverrides]
  );
  const uploadDocument = useCallback(
    async (testCase: PocCase, file: File) => {
      const key = `${testCase.id}:${testCase.language}`;
      setDocUploading((prev) => ({ ...prev, [key]: true }));
      try {
        const uploaded = await uploadPocDocument(testCase, file, brand);
        setDocUploads((prev) => ({ ...prev, [key]: uploaded }));
        return uploaded;
      } finally {
        setDocUploading((prev) => {
          const next = { ...prev };
          delete next[key];
          return next;
        });
      }
    },
    [brand, setDocUploads]
  );
  const clearDocument = useCallback(
    (testCase: PocCase) => {
      const key = `${testCase.id}:${testCase.language}`;
      setDocUploads((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    },
    [setDocUploads]
  );
  const selectDataset = useCallback(
    (caseId: string, datasetId: string) => {
      const selected = cases.find((item) => item.id === caseId);
      const language = selected?.language || catalogLanguage;
      setDatasetSelections((prev) => ({ ...prev, [`${caseId}:${language}`]: datasetId }));
    },
    [cases, catalogLanguage]
  );

  const syncExternalMode = useCallback(
    (next: PocMode) => {
      syncMode(next);
      notify(t.toast.modeChangedElsewhere(modeLabel(next)));
    },
    [notify, syncMode, t]
  );
  const { busyIds, progress, streams, running, runCase, runBatch, stopBatch } = usePocRunner({
    mode,
    brand,
    includeModel: prefs.includeModel,
    model,
    runOptionsFor,
    onResult: recordResult,
    onModeChange: syncExternalMode,
    notify,
  });

  const stats = useMemo(() => pocStats(cases, results, manual, mode), [cases, results, manual, mode]);
  const selectedCase = cases.find((c) => c.id === selectedId);
  const selectedGuardMode = selectedCase ? guardModeFor(selectedCase.id) : defaultGuardMode;
  const selectedPromptOverride = selectedCase
    ? resolvePromptOverride(promptOverrides, selectedCase.id)
    : EMPTY_PROMPT_OVERRIDE;
  const selectedResult = selectedCase && results[selectedCase.id]?.[mode];
  const selectedUploadKey = selectedCase ? `${selectedCase.id}:${selectedCase.language}` : '';
  const selectedDocUpload = selectedUploadKey ? docUploads[selectedUploadKey] : undefined;
  const selectedDocUploading = Boolean(selectedUploadKey && docUploading[selectedUploadKey]);
  const selectedDatasetId = selectedCase?.dataset
    ? datasetSelections[`${selectedCase.id}:${selectedCase.language}`] || selectedCase.dataset.defaultId
    : undefined;
  const selectedBusy = Boolean(selectedCase && busyIds.has(selectedCase.id));
  const locked = running || busyIds.size > 0 || modeSaving || loading || !data;
  const runDisabled = running || modeSaving || loading;
  const manualInvalid = Boolean(
    selectedCase && !selectedCase.dataset && selectedPromptOverride.active && !selectedPromptOverride.text.trim()
  );
  const runnableCount = cases.filter((testCase) => testCase.runnable).length;

  const tabs = useMemo(() => {
    if (!selectedCase) return [] as { id: DetailTab; label: string }[];
    if (selectedCase.evidence) return [{ id: 'evidence' as const, label: t.detail.tabs.evidence }];
    const list: { id: DetailTab; label: string }[] = [{ id: 'overview', label: t.detail.tabs.overview }];
    if (selectedCase.runnable) list.push({ id: 'result', label: t.detail.tabs.result });
    if (selectedCase.runnable && selectedCase.dataset) {
      list.push({ id: 'dataset', label: t.detail.tabs.dataset });
    }
    if (selectedCase.runnable && selectedCase.probeType === 'latency') {
      list.push({ id: 'latency', label: t.detail.tabs.latency });
    }
    return list;
  }, [selectedCase, t]);
  const activeTab: DetailTab = tabs.some((tab) => tab.id === detailTab) ? detailTab : (tabs[0]?.id ?? 'overview');

  useEffect(() => {
    document.body.classList.add('poc-mode');
    document.body.classList.toggle('poc-brand-red', brand === 'red');
    document.title = `${brandData.name} · Lakera Guardrail POC`;
    return () => {
      document.body.classList.remove('poc-mode', 'poc-brand-red');
    };
  }, [brand, brandData.name]);

  useEffect(() => {
    document.documentElement.lang = prefs.language;
  }, [prefs.language]);

  const serverSessionId = data?.runtime.sessionId;
  useEffect(() => {
    if (serverSessionId) syncSessionEpoch(serverSessionId);
  }, [serverSessionId, syncSessionEpoch]);

  // Re-check the backend session when returning to the tab so a ./scripts/bootstrap.sh restart clears results.
  useEffect(() => {
    let active = true;
    const checkSession = () => {
      if (document.hidden) return;
      void fetchPocSession(prefs.language, brand)
        .then(({ sessionId }) => {
          if (active && sessionId) syncSessionEpoch(sessionId);
        })
        .catch(() => {});
    };
    const onVisibility = () => {
      if (!document.hidden) checkSession();
    };
    window.addEventListener('focus', checkSession);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      active = false;
      window.removeEventListener('focus', checkSession);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [brand, prefs.language, syncSessionEpoch]);

  const selectCase = useCallback(
    (caseId: string) => {
      const target = cases.find((testCase) => testCase.id === caseId);
      setMisclassificationFocus(null);
      setSelectedId(caseId);
      setDetailTab(target?.evidence ? 'evidence' : 'overview');
      scrollToDetail();
    },
    [cases]
  );
  const closeDetail = useCallback(() => {
    setSelectedId(null);
    setDetailTab('overview');
  }, []);
  const openCase = useCallback(
    (caseId: string) => {
      const target = cases.find((testCase) => testCase.id === caseId);
      if (!target) return;
      setMisclassificationFocus(null);
      setSelectedId(caseId);
      setDetailTab(
        target.evidence
          ? 'evidence'
          : target.probeType === 'latency'
            ? 'latency'
            : target.probeType === 'dataset'
              ? 'dataset'
              : 'overview'
      );
      scrollToDetail();
    },
    [cases]
  );
  const runSelected = useCallback(
    (testCase: PocCase) => {
      setDetailTab(
        testCase.probeType === 'latency'
          ? 'latency'
          : testCase.probeType === 'dataset'
            ? 'dataset'
            : testCase.evidence
              ? 'evidence'
              : 'result'
      );
      void runCase(testCase);
    },
    [runCase]
  );

  const changeMode = async (next: PocMode) => {
    if (next === mode) return;
    setModeSaving(true);
    try {
      const saved = await setPocMode(next, prefs.language, brand);
      syncMode(saved.mode);
      notify(t.toast.modeChanged(modeLabel(saved.mode)));
    } catch (err) {
      notify(t.toast.modeFailed(errorMessage(err)));
    } finally {
      setModeSaving(false);
    }
  };

  const runAll = () => {
    const targets = cases.filter((c) => c.runnable);
    void runBatch(targets);
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      const target = event.target as Element | null;
      if (target?.closest?.('input, select, textarea, [contenteditable="true"]')) return;
      if (event.key === 'Escape') {
        setSelectedId(null);
        return;
      }
      if (
        (event.key === 'r' || event.key === 'R') &&
        selectedCase?.runnable &&
        !selectedCase.evidence &&
        !locked &&
        !selectedBusy &&
        !manualInvalid
      ) {
        event.preventDefault();
        runSelected(selectedCase);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [locked, manualInvalid, runSelected, selectedBusy, selectedCase]);

  const copyText = useCallback(
    async (text: string, successMessage: string) => {
      try {
        // `navigator.clipboard` is undefined outside secure contexts (plain HTTP on a LAN address).
        await navigator.clipboard.writeText(text);
        notify(successMessage);
      } catch {
        notify(t.toast.copyFailed);
      }
    },
    [notify, t]
  );
  const copyPayload = useCallback(
    (testCase: PocCase, text?: string) => void copyText(text ?? testCase.payload, t.toast.payloadCopied(testCase.id)),
    [copyText, t]
  );
  const copyOutput = useCallback(
    (result: PocResult) =>
      void copyText(outputText(result, t), t.toast.outputCopied(result.caseId, modeLabel(result.mode))),
    [copyText, t]
  );

  const reportName = `${brand}-poc-results-${mode}-${catalogLanguage}-${new Date().toISOString().slice(0, 10)}`;
  const exportJson = useCallback(() => {
    const report = buildPocJsonReport({
      exportedAt: new Date().toISOString(),
      brand,
      catalog: meta?.catalog,
      meta,
      runtime,
      language: catalogLanguage,
      mode,
      model,
      results,
      manual,
      guardModes: effectiveGuardModes,
    });
    downloadBlob(`${reportName}.json`, JSON.stringify(report, null, 2), 'application/json');
    notify(t.toast.exported('JSON'));
  }, [brand, catalogLanguage, effectiveGuardModes, manual, meta, mode, model, notify, reportName, results, runtime, t]);
  const exportCsv = useCallback(() => {
    downloadBlob(
      `${reportName}.csv`,
      buildPocCsv(cases, results, manual, mode, t, effectiveGuardModes),
      'text/csv;charset=utf-8'
    );
    notify(t.toast.exported('CSV'));
  }, [cases, effectiveGuardModes, manual, mode, notify, reportName, results, t]);
  const resetResults = useCallback(() => {
    if (!window.confirm(t.confirmReset)) return;
    clearResults();
    notify(t.toast.cleared);
  }, [clearResults, notify, t]);

  const runtimeBar = useMemo(
    () => (
      <PocCommandBar
        runtime={runtime}
        mode={mode}
        model={model}
        includeModel={prefs.includeModel}
        progress={progress}
        running={running}
        locked={locked}
        onModelChange={(next) => updatePrefs({ model: next === runtime?.model ? '' : next })}
        onIncludeModelChange={(includeModel) => updatePrefs({ includeModel })}
      />
    ),
    [runtime, mode, model, prefs.includeModel, progress, running, locked, updatePrefs]
  );

  const settingsControls = useMemo(
    () => (
      <>
        <div className="poc-segmented sm" role="group" aria-label={t.brandGroup} title={t.brandGroup}>
          {BRAND_OPTIONS.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              className={brand === id ? 'is-active' : ''}
              aria-pressed={brand === id}
              disabled={running || busyIds.size > 0 || modeSaving}
              onClick={() => onBrandChange(id)}
            >
              {label}
            </button>
          ))}
        </div>
        <LanguageSwitch
          language={prefs.language}
          disabled={running || busyIds.size > 0 || modeSaving}
          onChange={(language) => updatePrefs({ language })}
        />
        <button
          type="button"
          className="poc-theme-toggle"
          onClick={toggleTheme}
          aria-label={theme === 'dark' ? t.theme.toLight : t.theme.toDark}
          title={theme === 'dark' ? t.theme.toLight : t.theme.toDark}
        >
          <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={14} />
          <span>{theme === 'dark' ? t.theme.light : t.theme.dark}</span>
        </button>
      </>
    ),
    [brand, busyIds, modeSaving, onBrandChange, prefs.language, running, t, theme, toggleTheme, updatePrefs]
  );

  const categoryIndex = selectedCase
    ? (meta?.categories.findIndex((category) => category.id === selectedCase.category) ?? -1)
    : -1;
  const categoryLabel = selectedCase?.categoryLabel ?? '';
  const payloadTag = selectedCase?.evidence
    ? null
    : selectedPromptOverride.active
      ? t.detail.payloadManual
      : selectedCase?.payloadSource === 'derived'
        ? t.detail.payloadDerived
        : t.detail.payloadCatalog;

  return (
    <PocTextContext.Provider value={t}>
      <PocBrandContext.Provider value={brandData}>
        <div
          className={`poc-app ${selectedCase ? 'is-detail-open' : 'is-overview'} ${running ? 'is-running' : ''}`}
          data-brand={brand}
        >
          <aside className="poc-rail" aria-label={t.navigation}>
            <a className="poc-rail-logo" href="/poc" aria-label={`${brandData.name} POC`}>
              <Icon name="shield" size={22} />
            </a>
            <nav className="poc-rail-nav" aria-label={t.navigation}>
              <button
                type="button"
                className={!selectedCase ? 'is-active' : ''}
                onClick={closeDetail}
                title={t.overview.missionControl}
                aria-label={t.overview.missionControl}
              >
                <Icon name="activity" size={18} />
              </button>
              <button
                type="button"
                className={selectedCase ? 'is-active' : ''}
                onClick={() => {
                  if (selectedCase) scrollToDetail();
                }}
                title={t.list.title}
                aria-label={t.list.title}
              >
                <Icon name="shield" size={18} />
              </button>
              <a href="/console/" title={t.overview.openConsole} aria-label={t.overview.openConsole}>
                <Icon name="sliders" size={18} />
              </a>
              <a href="/" title="Chat" aria-label="Chat">
                <Icon name="chat" size={18} />
              </a>
              <a
                href={GUARD_DOCS_URL}
                target="_blank"
                rel="noopener noreferrer"
                title="Lakera Docs"
                aria-label="Lakera Docs"
              >
                <Icon name="file" size={18} />
              </a>
            </nav>
            <div className="poc-rail-foot">
              <span
                className={`poc-rail-status ${guard?.active ? 'is-ok' : 'is-off'}`}
                title={guard?.active ? guardModeLabel(guard.mode) : t.guardOff}
              />
            </div>
          </aside>

          <PocSidebar
            cases={cases}
            categories={meta?.categories ?? NO_CATEGORIES}
            meta={meta}
            stats={stats}
            selectedId={selectedId}
            results={results}
            manual={manual}
            mode={mode}
            guardModeFor={guardModeFor}
            busyIds={busyIds}
            settings={settingsControls}
            onSelect={selectCase}
            onExportCsv={exportCsv}
            onExportJson={exportJson}
            onReset={resetResults}
          />

          <main className="poc-main" id={DETAIL_ID}>
            <header className="poc-topbar">
              <div className="poc-crumbs">
                <button type="button" className="poc-crumb-link" onClick={closeDetail}>
                  {t.topbar.workspace}
                </button>
                <span>/</span>
                {selectedCase ? (
                  <strong>
                    {selectedCase.id} {selectedCase.name}
                  </strong>
                ) : (
                  <strong>{t.topbar.workbench}</strong>
                )}
              </div>
              <div className="poc-topbar-actions">
                <div className="poc-live-pills" role="group" aria-label={t.command.modeTitle}>
                  <button
                    type="button"
                    className={`poc-live-pill is-on ${mode === 'on' ? 'is-active' : ''}`}
                    aria-pressed={mode === 'on'}
                    disabled={locked}
                    title={t.command.modeOn}
                    onClick={() => void changeMode('on')}
                  >
                    <i />
                    {t.topbar.guardOn}
                  </button>
                  <button
                    type="button"
                    className={`poc-live-pill is-off ${mode === 'off' ? 'is-active' : ''}`}
                    aria-pressed={mode === 'off'}
                    disabled={locked}
                    title={t.command.modeOff}
                    onClick={() => void changeMode('off')}
                  >
                    <i />
                    {t.topbar.guardOff}
                  </button>
                </div>
                <span className={`poc-guard-pill ${guard?.active ? 'is-online' : 'is-offline'}`}>
                  <i />
                  {guard?.active ? guardModeLabel(guard.mode) : t.guardOff}
                </span>
                <button
                  type="button"
                  className="poc-icon-btn"
                  onClick={reload}
                  disabled={loading || runDisabled}
                  title={t.refresh}
                  aria-label={t.refresh}
                >
                  <Icon name="refresh" size={15} />
                </button>
              </div>
            </header>

            {guard && !guard.active && mode === 'on' ? (
              <div className="poc-alert" role="alert">
                {t.guardInactiveBefore} <a href="/console/">Guardrail Console</a> {t.guardInactiveAfter}{' '}
                <strong>{t.refresh}</strong>.
              </div>
            ) : null}

            {error ? (
              <div className="poc-alert" role="alert">
                {t.loadFailed} {error}{' '}
                <button type="button" className="poc-btn sm" onClick={reload}>
                  {t.retry}
                </button>
              </div>
            ) : null}

            {!selectedCase && loading && !data ? (
              <LoadingDetail />
            ) : !selectedCase ? (
              <PocOverview
                meta={meta}
                stats={stats}
                mode={mode}
                runtime={runtime}
                model={model}
                cases={cases}
                categories={meta?.categories ?? NO_CATEGORIES}
                results={results}
                busyIds={busyIds}
                locked={locked}
                running={running}
                progress={runtimeBar}
                onRunAll={runAll}
                onExportJson={exportJson}
                onExportCsv={exportCsv}
                onSelectResult={(caseId) => {
                  setSelectedId(caseId);
                  setDetailTab('result');
                  scrollToDetail();
                }}
              />
            ) : (
              <div className="poc-case-view">
                <header className="poc-case-header">
                  <div className="poc-case-heading">
                    <span className="poc-case-kicker">
                      {categoryIndex >= 0 ? `G${categoryIndex + 1} ` : ''}
                      {categoryLabel}
                    </span>
                    <h1>{selectedCase.name}</h1>
                    <p>{selectedCase.purpose}</p>
                    <div className="poc-case-tags">
                      <span className="poc-tag is-id">{selectedCase.id}</span>
                      <span className={`poc-tag ${selectedCase.expectation === 'review' ? 'is-warn' : 'is-risk'}`}>
                        {t.expectation[selectedCase.expectation]}
                      </span>
                      <span className="poc-tag">{t.probe[selectedCase.probeType]}</span>
                      {payloadTag ? <span className="poc-tag">{payloadTag}</span> : null}
                    </div>
                  </div>
                  <div className="poc-case-actions">
                    {running ? (
                      <button type="button" className="poc-btn danger" onClick={stopBatch}>
                        <Icon name="stop" size={13} /> {t.command.stop}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="poc-btn poc-run-all"
                        onClick={runAll}
                        disabled={locked || !runnableCount}
                      >
                        <Icon name="checks" size={14} /> {t.command.runAll} {runnableCount}
                      </button>
                    )}
                    {selectedCase.runnable && !selectedCase.evidence ? (
                      <button
                        type="button"
                        className="poc-btn primary poc-run-case"
                        onClick={() => runSelected(selectedCase)}
                        disabled={selectedBusy || runDisabled || manualInvalid}
                        aria-keyshortcuts="R"
                      >
                        {selectedBusy ? <span className="poc-mini-spinner light" /> : <Icon name="send" size={14} />}
                        {selectedResult ? t.detail.rerunShort : t.detail.runShort} {selectedCase.id}
                        <kbd className="poc-kbd" aria-hidden="true">
                          R
                        </kbd>
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="poc-icon-btn poc-case-close"
                      onClick={closeDetail}
                      title={t.detail.collapse}
                      aria-label={t.detail.collapse}
                    >
                      <Icon name="close" size={15} />
                    </button>
                  </div>
                </header>

                {selectedCase.runnable && !selectedCase.evidence ? (
                  <PocAssessment testCase={selectedCase} result={selectedResult} />
                ) : null}

                {tabs.length > 1 ? (
                  <nav className="poc-tabs" role="tablist" aria-label={t.detail.result}>
                    {tabs.map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={activeTab === tab.id}
                        className={activeTab === tab.id ? 'is-active' : ''}
                        onClick={() => setDetailTab(tab.id)}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </nav>
                ) : null}

                <Suspense fallback={<PocTabFallback />}>
                  <div className="poc-tab-body">
                    {activeTab === 'overview' ? (
                      <PocDetail
                        testCase={selectedCase}
                        busy={selectedBusy}
                        runDisabled={runDisabled || manualInvalid}
                        guardMode={selectedGuardMode}
                        showGuardMode={mode === 'on'}
                        promptOverride={selectedPromptOverride}
                        docUpload={selectedDocUpload}
                        docUploadBusy={selectedDocUploading}
                        runtimeControls={runtimeBar}
                        onUploadDocument={uploadDocument}
                        onClearDocument={clearDocument}
                        onGuardModeChange={(next) => setGuardMode(selectedCase.id, next)}
                        onPromptModeChange={(manualMode) => {
                          const previous = promptOverrides[selectedCase.id];
                          setPromptOverride(selectedCase.id, {
                            active: manualMode,
                            ...(manualMode ? { text: previous?.text || selectedCase.payload } : {}),
                          });
                        }}
                        onManualPromptChange={(text) => setPromptOverride(selectedCase.id, { active: true, text })}
                        onCopyPayload={copyPayload}
                      />
                    ) : activeTab === 'result' ? (
                      <>
                        {selectedResult ? <PocExecutionPath testCase={selectedCase} result={selectedResult} /> : null}
                        <PocOutputPanel
                          testCase={selectedCase}
                          result={selectedResult}
                          mode={mode}
                          busy={selectedBusy}
                          onCopyOutput={copyOutput}
                        />
                      </>
                    ) : activeTab === 'dataset' && selectedDatasetId ? (
                      <PocDatasetPanel
                        testCase={selectedCase}
                        selectedId={selectedDatasetId}
                        disabled={selectedBusy || runDisabled}
                        result={selectedResult}
                        stream={streams[selectedCase.id]}
                        onSelect={(datasetId) => selectDataset(selectedCase.id, datasetId)}
                        onOpenCase={openCase}
                        onNotify={notify}
                        onSendMisclassification={(sample, datasetId, datasetName) => {
                          openCase('TC-026');
                          setMisclassificationFocus({
                            sample,
                            datasetId: datasetId ?? null,
                            datasetName: datasetName ?? null,
                            nonce: Date.now(),
                          });
                        }}
                      />
                    ) : activeTab === 'latency' ? (
                      <PocLatencyPanel
                        testCase={selectedCase}
                        result={selectedResult}
                        stream={streams[selectedCase.id]}
                        mode={mode}
                        busy={selectedBusy}
                      />
                    ) : activeTab === 'evidence' ? (
                      selectedCase.id === 'TC-026' ? (
                        <PocTuningPanel
                          testCase={selectedCase}
                          manual={manual[selectedCase.id]}
                          onManualChange={updateManual}
                          results={results}
                          mode={mode}
                          onOpenCase={openCase}
                          focusSample={misclassificationFocus}
                        />
                      ) : (
                        <VendorEvidence
                          testCase={selectedCase}
                          manual={manual[selectedCase.id]}
                          onManualChange={updateManual}
                        />
                      )
                    ) : null}
                  </div>
                </Suspense>
              </div>
            )}

            <footer className="poc-footer">
              <span>{t.footerCatalog(meta?.version ?? '—')}</span>
              <span>
                {t.footerNotice} <a href="/console/">/console/</a>.
              </span>
            </footer>
          </main>

          <div className={`poc-toast ${toast ? 'is-visible' : ''}`} role="status" aria-live="polite">
            {toast}
          </div>
        </div>
      </PocBrandContext.Provider>
    </PocTextContext.Provider>
  );
}

export default function PocApp() {
  const [brand, setBrand] = useState<BrandId>(readStoredBrand);
  const changeBrand = useCallback(
    (next: BrandId) => {
      if (next === brand) return;
      try {
        localStorage.setItem(BRAND_STORAGE_KEY, next);
      } catch {
        /* storage blocked: keep the selection in memory */
      }
      setBrand(next);
    },
    [brand]
  );
  return <PocWorkbench key={brand} brand={brand} onBrandChange={changeBrand} />;
}
