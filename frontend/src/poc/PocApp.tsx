import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { defaultManualText } from '../lib/pocManual';
import { Icon } from '../components/Icon';
import { LakeraMenu } from '../components/LakeraMenu';
import { PageLinks } from '../components/PageLinks';
import { BRANDS } from '../data';
import { usePocCatalog } from '../hooks/usePocCatalog';
import { GuardSwitch } from '../components/GuardSwitch';
import { useIndicator } from '../hooks/useIndicator';
import { usePointerGlow } from '../hooks/usePointerGlow';
import { useToast } from '../hooks/useToast';
import { usePocModelStatus } from '../hooks/usePocModelStatus';
import { usePocRunner } from '../hooks/usePocRunner';
import { usePocStorage } from '../hooks/usePocStorage';
import { PocBrandContext, PocTextContext, usePocText } from '../hooks/usePocText';
import { downloadBlob } from '../lib/download';
import { BRAND_CANVAS_COLORS, BRAND_OPTIONS, BRAND_STORAGE_KEY, readStoredBrand, type BrandId } from '../lib/brand';
import { fetchPocSession, setPocMode, setSystemPrompt, setThinkLevel, uploadPocDocument } from '../lib/pocApi';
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
  shownResults,
  resolveManualPrompt,
  isMeasureCase,
  resolvePocModel,
  testCaseToOpen,
  resolvePromptOverride,
} from '../lib/pocFormat';
import { POC_TEXT } from '../lib/pocText';
import { runAllCases } from '../lib/pocBatch';
import { RESET_TEXT, restoreDefaults } from '../lib/restoreDefaults';
import { revealFrom, withViewTransition } from '../lib/viewTransition';
import type {
  PocCase,
  PocCategory,
  PocDatasetSampleResult,
  PocEvaluation,
  PocGuardMode,
  PocLanguage,
  PocMode,
  PocResult,
  PocThinkLevel,
} from '../types/poc';
import { PocAssessment } from './PocAssessment';
import { PocMeasureResult } from './PocMeasureResult';
import { PocCommandPalette, type PaletteAction } from './PocCommandPalette';
import { PocCommandBar } from './PocCommandBar';
import { PocDetail, VendorEvidence } from './PocDetail';
import { PocExecutionPath } from './PocExecutionPath';
import { PocMenu, PocNav, type NavItem } from './PocNav';
import { PocOutputPanel } from './PocOutputPanel';
import { PocOverview } from './PocOverview';
import { EMPTY_FILTERS, PocSidebar } from './PocSidebar';
import { PocSegmented } from './PocSegmented';
import '../styles/poc.css';
import '../styles/poc-light.css';
import '../styles/poc-shell.css';
import '../styles/guard-menu.css';
import '../styles/lakera-menu.css';
import '../styles/poc-improvements.css';
import '../styles/poc-measure.css';
import '../styles/poc-motion.css';
import '../styles/poc-flow.css';
import '../styles/poc-skin-red.css';
import '../styles/poc-skin-green.css';

type DetailTab = 'overview' | 'result' | 'dataset' | 'latency' | 'evidence';

/** Tab that a case opens with. */
const mainTab = (testCase?: PocCase): DetailTab => {
  if (testCase?.evidence) return 'evidence';
  const type = testCase?.runnable ? testCase.probeType : undefined;
  return type === 'dataset' || type === 'latency' ? type : 'overview';
};

const guardName = (mode: PocMode, guardMode: PocGuardMode) =>
  mode === 'on' ? `Guard ON · ${guardModeLabel(guardMode)}` : 'Guard OFF';
const GLOW_SURFACES = '.poc-panel, .poc-info-card, .poc-path-card, .poc-output-panel, .poc-assessment-card';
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

const isCompact = () => window.matchMedia('(max-width: 960px)').matches;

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
    <PocSegmented label={t.language} activeKey={language}>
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
    </PocSegmented>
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
    results: storedResults,
    manual,
    prefs,
    guardModes,
    guardedCases,
    promptOverrides,
    recheck,
    recordResult,
    updateManual,
    updatePrefs,
    setGuardMode,
    setGuardedCase,
    clearGuardedCases,
    setPromptOverride,
    clearResults,
    syncSessionEpoch,
    docUploads,
    setDocUploads,
  } = usePocStorage();
  const { data, loading, error, reload, syncRuntime } = usePocCatalog(prefs.language);
  const t = POC_TEXT[prefs.language];
  const { toast, notify } = useToast();
  const [modeSaving, setModeSaving] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const topbarRef = useRef<HTMLElement>(null);
  const tabsRef = useRef<HTMLElement>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const lastCaseId = useRef<string | null>(null);
  const inDetail = selectedId !== null;
  const appRef = useRef<HTMLDivElement>(null);
  usePointerGlow(appRef, GLOW_SURFACES);
  // Crossing between the overview and a case morphs the shell; moving between cases stays instant.
  const navigate = useCallback(
    (toDetail: boolean, update: () => void) => {
      if (toDetail === inDetail || isCompact()) update();
      else withViewTransition(toDetail ? 'vt-open' : 'vt-close', update);
    },
    [inDetail]
  );
  // Phones show one column at a time; the catalog becomes its own screen.
  const [listOpen, setListOpen] = useState(false);
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [detailTab, setDetailTab] = useState<DetailTab>('overview');
  const [tabShift, setTabShift] = useState(0);
  const [docUploading, setDocUploading] = useState<Record<string, boolean>>({});
  const [datasetSelections, setDatasetSelections] = useState<Record<string, string>>({});
  const [evaluation, setEvaluation] = useState<PocEvaluation>('policy');
  const [misclassificationFocus, setMisclassificationFocus] = useState<{
    sample: PocDatasetSampleResult;
    datasetId: string | null;
    datasetName: string | null;
    nonce: number;
  } | null>(null);

  // Cases follow the group order (G1…G11) everywhere: list, keyboard navigation and pager.
  const cases = useMemo(() => {
    if (!data) return NO_CASES;
    const order = new Map(data.meta.categories.map((category, index) => [category.id, index]));
    return [...data.cases].sort((a, b) => (order.get(a.category) ?? 99) - (order.get(b.category) ?? 99));
  }, [data]);
  // Follows the displayed catalog, which switches a moment after the interface language.
  const catalogLanguage = data?.language ?? prefs.language;
  const meta = data?.meta;
  const runtime = data?.runtime;
  const guard = runtime?.guard;
  const mode = runtime?.pocMode ?? 'on';
  const defaultMode = runtime?.defaultPocMode ?? mode;
  // Enforce or Monitor of POC: it applies to every case that has no mode of its own.
  const pocGuardMode: PocGuardMode = guard?.mode === 'enforce' ? 'enforce' : 'monitor';
  const defaultGuardMode = runtime?.defaultPocGuardMode ?? pocGuardMode;
  // POC differs from the Console: the tooltip of the icon says so.
  const ownModeHint =
    mode === defaultMode && (mode === 'off' || pocGuardMode === defaultGuardMode)
      ? ''
      : t.command.ownModeHint(guardName(defaultMode, defaultGuardMode));
  const guardInactive = Boolean(guard && !guard.active && mode === 'on');
  const model = resolvePocModel(runtime, prefs.model);
  const llm = usePocModelStatus(runtime ? model : '');
  const learnLlm = llm.learn;
  // What the cases chose for themselves. While POC is on Guard OFF this also switches Guard on for that case.
  const caseModes = mode === 'on' ? guardModes : guardedCases;
  const modeOf = useCallback(
    (caseId: string): PocMode => (mode === 'on' || guardedCases[caseId] ? 'on' : 'off'),
    [mode, guardedCases]
  );
  /** Mode of a case, or null when it runs without Guard. */
  const guardModeFor = useCallback(
    (caseId: string): PocGuardMode | null =>
      modeOf(caseId) === 'on' ? resolveGuardMode(caseModes, pocGuardMode, caseId) : null,
    [caseModes, modeOf, pocGuardMode]
  );
  /** Mode of a case only where it differs from POC. */
  const ownModeFor = useCallback(
    (caseId: string) => (mode === 'on' && caseModes[caseId] === pocGuardMode ? undefined : caseModes[caseId]),
    [caseModes, mode, pocGuardMode]
  );
  const results = useMemo(() => shownResults(storedResults, mode, guardedCases), [storedResults, mode, guardedCases]);
  const effectiveGuardModes = useMemo(
    () =>
      Object.fromEntries(
        cases.flatMap(({ id, runnable }) => {
          const own = runnable && guardModeFor(id);
          return own ? [[id, own]] : [];
        })
      ),
    [cases, guardModeFor]
  );
  const runOptionsFor = useCallback(
    (testCase: PocCase) => {
      const uploaded = docUploads[testCase.id];
      const dataset = testCase.dataset ? datasetSelections[testCase.id] || testCase.dataset.defaultId : undefined;
      return {
        guardMode: caseModes[testCase.id],
        manualPrompt: testCase.dataset ? undefined : resolveManualPrompt(promptOverrides, testCase.id),
        ...(uploaded ? { uploadId: uploaded.id } : {}),
        ...(dataset ? { dataset, evaluation } : {}),
      };
    },
    [caseModes, datasetSelections, docUploads, evaluation, promptOverrides]
  );
  const uploadDocument = useCallback(
    async (testCase: PocCase, file: File) => {
      const key = testCase.id;
      setDocUploading((prev) => ({ ...prev, [key]: true }));
      try {
        const uploaded = await uploadPocDocument(testCase, file);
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
    [setDocUploads]
  );
  const clearDocument = useCallback(
    (testCase: PocCase) => {
      const key = testCase.id;
      setDocUploads((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    },
    [setDocUploads]
  );
  const selectDataset = useCallback((caseId: string, datasetId: string) => {
    setDatasetSelections((prev) => ({ ...prev, [caseId]: datasetId }));
  }, []);

  const syncExternalMode = useCallback(
    (next: PocMode) => {
      syncRuntime({ pocMode: next });
      notify(t.toast.modeChangedElsewhere(guardName(next, pocGuardMode)));
    },
    [notify, pocGuardMode, syncRuntime, t]
  );
  const systemPrompt = runtime?.systemPrompt ?? true;
  const thinkLevel = runtime?.thinkLevel;
  const handleResult = useCallback(
    (result: PocResult, sessionId?: string) => {
      recordResult(result, sessionId);
      learnLlm(result.model.called, result.model.ok);
      // Another page (the Console, a second tab) may have switched it since this page loaded.
      if (result.systemPrompt !== undefined && result.systemPrompt !== systemPrompt) {
        syncRuntime({ systemPrompt: result.systemPrompt });
        notify(t.toast.systemPromptChangedElsewhere(result.systemPrompt));
      }
      const applied = result.guard.mode;
      if (!caseModes[result.caseId] && (applied === 'enforce' || applied === 'monitor') && applied !== pocGuardMode) {
        syncRuntime({ guardMode: applied });
        notify(t.toast.modeChangedElsewhere(guardName('on', applied)));
      }
      if (result.thinkLevel && result.thinkLevel !== thinkLevel) {
        syncRuntime({ thinkLevel: result.thinkLevel });
        notify(t.toast.thinkChangedElsewhere(t.command.thinkLevels[result.thinkLevel]));
      }
    },
    [caseModes, learnLlm, notify, pocGuardMode, recordResult, syncRuntime, systemPrompt, thinkLevel, t]
  );
  const { busyIds, progress, streams, running, runCase, runBatch, stopBatch } = usePocRunner({
    modeOf,
    model,
    runOptionsFor,
    onResult: handleResult,
    onModeChange: syncExternalMode,
    notify,
  });

  const stats = useMemo(() => pocStats(cases, results, manual, mode), [cases, results, manual, mode]);
  const selectedCase = cases.find((c) => c.id === selectedId);
  const datasetCase = cases.find((c) => c.probeType === 'dataset');
  const selectedPromptOverride = selectedCase
    ? resolvePromptOverride(promptOverrides, selectedCase.id)
    : EMPTY_PROMPT_OVERRIDE;
  const selectedResult = selectedCase && results[selectedCase.id]?.[mode];
  const selectedDocUpload = selectedCase && docUploads[selectedCase.id];
  const selectedDocUploading = Boolean(selectedCase && docUploading[selectedCase.id]);
  const selectedDatasetId = selectedCase?.dataset
    ? datasetSelections[selectedCase.id] || selectedCase.dataset.defaultId
    : undefined;
  const selectedBusy = Boolean(selectedCase && busyIds.has(selectedCase.id));
  // TC-025 and TC-027 are scored against targets and have their own result card, unless a manual prompt was sent.
  const isMeasured = selectedCase?.probeType === 'dataset' || selectedCase?.probeType === 'latency';
  const showsMeasurement =
    isMeasured &&
    (selectedBusy ? !promptOverrides[selectedCase.id]?.active : selectedResult?.payloadSource !== 'manual');
  const locked = running || busyIds.size > 0 || modeSaving || loading || !data;
  const canResume =
    !locked &&
    Boolean(selectedResult?.error) &&
    Boolean(selectedResult?.steps.some((step) => step.type === 'dataset' && step.datasetId === selectedDatasetId));
  const runDisabled = running || modeSaving || loading;
  const manualInvalid = Boolean(
    selectedCase && !selectedCase.dataset && selectedPromptOverride.active && !selectedPromptOverride.text.trim()
  );

  const tabs = useMemo(() => {
    if (!selectedCase) return [] as { id: DetailTab; label: string }[];
    if (selectedCase.evidence) return [{ id: 'evidence' as const, label: t.detail.tabs.evidence }];
    const overview = { id: 'overview' as const, label: t.detail.tabs.overview };
    // The measurement cases work in their own tab; their payload is only a description.
    const own = mainTab(selectedCase) !== 'overview';
    const list: { id: DetailTab; label: string }[] = own ? [] : [overview];
    if (own) list.push({ id: mainTab(selectedCase), label: t.detail.tabs[mainTab(selectedCase)] });
    if (selectedCase.runnable) list.push({ id: 'result', label: t.detail.tabs.result });
    if (own) list.push(overview);
    return list;
  }, [selectedCase, t]);
  const activeTab: DetailTab = tabs.some((tab) => tab.id === detailTab) ? detailTab : (tabs[0]?.id ?? 'overview');
  const tabThumb = useIndicator(tabsRef, '[aria-selected="true"]', [activeTab, tabs.length, selectedCase?.id]);

  useEffect(() => {
    document.body.classList.add('poc-mode');
    document.body.classList.toggle('poc-brand-red', brand === 'red');
    document.body.classList.toggle('poc-brand-green', brand === 'green');
    document.documentElement.dataset.brand = brand;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', BRAND_CANVAS_COLORS[brand]);
    document.title = `${brandData.name} · Lakera Guardrail POC`;
    return () => {
      document.body.classList.remove('poc-mode', 'poc-brand-red', 'poc-brand-green');
      delete document.documentElement.dataset.brand;
    };
  }, [brand, brandData.name]);

  // Reveal the workbench to the page transition (boot.js) once the catalog has settled and the shell has painted.
  useEffect(() => {
    if (loading) return;
    const reveal = () => {
      const fn = (window as typeof window & { __guardlabRevealPage?: () => void }).__guardlabRevealPage;
      fn?.();
    };
    let inner = 0;
    const outer = window.requestAnimationFrame(() => {
      inner = window.requestAnimationFrame(reveal);
    });
    return () => {
      window.cancelAnimationFrame(outer);
      window.cancelAnimationFrame(inner);
    };
  }, [loading]);

  // After the first route arrival, restore the normal overview choreography for later internal navigation.
  useEffect(() => {
    if (selectedId) document.documentElement.classList.remove('route-arriving');
  }, [selectedId]);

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
      void fetchPocSession(prefs.language)
        .then(({ sessionId }) => {
          if (!active || !sessionId) return;
          syncSessionEpoch(sessionId);
          // The restart or reset also changed the settings on this page.
          if (serverSessionId && sessionId !== serverSessionId) reload();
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
  }, [prefs.language, reload, serverSessionId, syncSessionEpoch]);

  const selectCase = useCallback(
    (caseId: string) => {
      const target = cases.find((testCase) => testCase.id === caseId);
      navigate(true, () => {
        setMisclassificationFocus(null);
        setSelectedId(caseId);
        setDetailTab(mainTab(target));
      });
    },
    [cases, navigate]
  );
  const showOneOf = useCallback(
    (list: PocCase[]) => {
      const target = testCaseToOpen(list, selectedId, lastCaseId.current);
      if (target) selectCase(target);
    },
    [selectCase, selectedId]
  );
  // On a phone the list is a screen of its own, so a filter opens nothing.
  const showList = useCallback(
    (visible: PocCase[]) => {
      if (selectedId) showOneOf(visible);
    },
    [selectedId, showOneOf]
  );
  const closeDetail = useCallback(() => {
    navigate(false, () => {
      setSelectedId(null);
      setListOpen(false);
      setDetailTab('overview');
    });
  }, [navigate]);
  useEffect(() => {
    if (selectedId && !isMeasureCase(selectedId)) lastCaseId.current = selectedId;
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [selectedId]);
  const openCase = useCallback(
    (caseId: string) => {
      const target = cases.find((testCase) => testCase.id === caseId);
      if (!target) return;
      navigate(true, () => {
        setMisclassificationFocus(null);
        setSelectedId(caseId);
        setDetailTab(mainTab(target));
      });
    },
    [cases, navigate]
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

  /** Continues the last run of a dataset case, or screens its wrong samples again (TC-026). */
  const followUp = (testCase: PocCase, kind: 'resumeFrom' | 'recheckOf') => {
    const traceId = results[testCase.id]?.[mode]?.traceId;
    if (!traceId) return;
    void runCase(testCase, undefined, kind === 'resumeFrom' ? { resumeFrom: traceId } : { recheckOf: traceId });
  };

  /** Returns whether Guard is on afterwards. */
  const changeGuard = async (patch: { mode: PocMode } | { guardMode: PocGuardMode }) => {
    const unchanged = 'mode' in patch ? patch.mode === mode : patch.guardMode === pocGuardMode;
    if (unchanged || modeSaving) return mode === 'on';
    setModeSaving(true);
    try {
      const saved = await setPocMode(patch, prefs.language);
      syncRuntime({
        pocMode: saved.mode,
        defaultPocMode: saved.defaultMode,
        guardMode: saved.guardMode,
        defaultPocGuardMode: saved.defaultGuardMode,
      });
      const follows =
        saved.mode === saved.defaultMode && (saved.mode === 'off' || saved.guardMode === saved.defaultGuardMode);
      const own =
        saved.mode === 'on'
          ? cases.filter((c) => c.runnable && guardModes[c.id] && guardModes[c.id] !== saved.guardMode).length
          : 0;
      notify(t.toast.modeChanged(guardName(saved.mode, saved.guardMode), follows) + (own ? t.toast.ownModes(own) : ''));
      // Switching Guard for all of POC ends the choices that cases made while it was off.
      if ('mode' in patch) clearGuardedCases();
      return saved.mode === 'on';
    } catch (err) {
      notify(t.toast.modeFailed(errorMessage(err)));
      return mode === 'on';
    } finally {
      setModeSaving(false);
    }
  };

  const changeCaseGuard = (caseId: string, next: PocGuardMode) => {
    if (mode === 'on') {
      setGuardMode(caseId, next === pocGuardMode ? null : next);
      return;
    }
    const on = guardedCases[caseId] !== next;
    setGuardedCase(caseId, on ? next : null);
    notify(`${caseId}: ${guardName(on ? 'on' : 'off', next)}`);
  };

  const changeSystemPrompt = useCallback(
    async (next: boolean) => {
      setModeSaving(true);
      try {
        const saved = await setSystemPrompt(next, prefs.language);
        syncRuntime(saved);
        notify(t.toast.systemPromptChanged(saved.systemPrompt));
      } catch (err) {
        notify(t.toast.systemPromptFailed(errorMessage(err)));
      } finally {
        setModeSaving(false);
      }
    },
    [notify, prefs.language, syncRuntime, t]
  );

  const changeThinkLevel = useCallback(
    async (next: PocThinkLevel) => {
      setModeSaving(true);
      try {
        const saved = await setThinkLevel(next, prefs.language);
        syncRuntime(saved);
        notify(t.toast.thinkChanged(t.command.thinkLevels[saved.thinkLevel]));
      } catch (err) {
        notify(t.toast.thinkFailed(errorMessage(err)));
      } finally {
        setModeSaving(false);
      }
    },
    [notify, prefs.language, syncRuntime, t]
  );

  const runAll = () => {
    void runBatch(runAllCases(cases));
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen((value) => !value);
        return;
      }
      if (paletteOpen) {
        if (event.key === 'Escape') {
          event.preventDefault();
          setPaletteOpen(false);
        }
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      const target = event.target as Element | null;
      if (target?.closest?.('input, select, textarea, [contenteditable="true"]')) return;
      if (event.key === 'Escape') {
        closeDetail();
        return;
      }
      if (event.key === '/' && !selectedId && !isCompact()) {
        event.preventDefault();
        setPaletteOpen(true);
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
        return;
      }
      if (event.key === 'j' || event.key === 'J' || event.key === 'k' || event.key === 'K') {
        if (!cases.length) return;
        const current = cases.findIndex((testCase) => testCase.id === selectedId);
        const step = event.key.toLowerCase() === 'j' ? 1 : -1;
        const next = current < 0 ? (step > 0 ? 0 : cases.length - 1) : (current + step + cases.length) % cases.length;
        event.preventDefault();
        selectCase(cases[next].id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    cases,
    closeDetail,
    locked,
    manualInvalid,
    paletteOpen,
    runSelected,
    selectCase,
    selectedBusy,
    selectedCase,
    selectedId,
  ]);

  // The top bar gains its divider once content scrolls underneath.
  useEffect(() => {
    const update = () => topbarRef.current?.classList.toggle('is-scrolled', window.scrollY > 8);
    update();
    window.addEventListener('scroll', update, { passive: true });
    return () => window.removeEventListener('scroll', update);
  }, []);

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
  const copyTrace = useCallback((traceId: string) => void copyText(traceId, t.toast.traceCopied), [copyText, t]);
  const copyOutput = useCallback(
    (result: PocResult) =>
      void copyText(outputText(result, t), t.toast.outputCopied(result.caseId, modeLabel(result.mode))),
    [copyText, t]
  );

  const reportName = `bank-poc-results-${mode}-${catalogLanguage}-${new Date().toISOString().slice(0, 10)}`;
  const exportJson = useCallback(() => {
    const report = buildPocJsonReport({
      exportedAt: new Date().toISOString(),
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
  }, [catalogLanguage, effectiveGuardModes, manual, meta, mode, model, notify, reportName, results, runtime, t]);
  const exportCsv = useCallback(() => {
    downloadBlob(
      `${reportName}.csv`,
      buildPocCsv(cases, results, manual, mode, t, effectiveGuardModes),
      'text/csv;charset=utf-8'
    );
    notify(t.toast.exported('CSV'));
  }, [cases, effectiveGuardModes, manual, mode, notify, reportName, results, t]);
  const [resetting, setResetting] = useState(false);
  const resetResults = useCallback(() => {
    if (!window.confirm(t.confirmReset)) return;
    clearResults();
    notify(t.toast.cleared);
  }, [clearResults, notify, t]);

  const factoryReset = async () => {
    if (!window.confirm(RESET_TEXT[prefs.language].confirm)) return;
    setResetting(true);
    try {
      await restoreDefaults(prefs.language);
    } catch (err) {
      setResetting(false);
      notify(errorMessage(err));
    }
  };

  const paletteActions: PaletteAction[] = [];
  if (selectedCase?.runnable && !selectedCase.evidence) {
    paletteActions.push({
      id: 'run-selected',
      label: t.palette.runSelected(selectedCase.id),
      hint: 'R',
      icon: 'play',
      keywords: `${selectedCase.id} ${selectedCase.name}`,
      run: () => runSelected(selectedCase),
    });
  }
  if (running) {
    paletteActions.push({ id: 'stop', label: t.palette.stop, icon: 'stop', run: stopBatch });
  } else {
    paletteActions.push({ id: 'run-all', label: t.palette.runAll, icon: 'play', run: runAll });
  }
  paletteActions.push({
    id: 'mode',
    label: mode === 'on' ? t.palette.guardOff : t.palette.guardOn,
    icon: mode === 'on' ? 'toggleOff' : 'toggleOn',
    keywords: 'guard on off mode',
    run: () => void changeGuard({ mode: mode === 'on' ? 'off' : 'on' }),
  });
  paletteActions.push({
    id: 'export-json',
    label: t.palette.exportJson,
    icon: 'download',
    keywords: 'json export download',
    run: exportJson,
  });
  paletteActions.push({
    id: 'export-csv',
    label: t.palette.exportCsv,
    icon: 'download',
    keywords: 'csv export download',
    run: exportCsv,
  });
  if (selectedCase) {
    paletteActions.push({ id: 'overview', label: t.palette.overview, icon: 'activity', run: closeDetail });
  }
  paletteActions.push({
    id: 'chat',
    label: t.palette.openChat,
    icon: 'chat',
    run: () => window.location.assign('/'),
  });

  const runtimeBar = useMemo(
    () => (
      <PocCommandBar
        runtime={runtime}
        mode={mode}
        model={model}
        progress={progress}
        locked={locked}
        onModelChange={(next) => updatePrefs({ model: next === runtime?.model ? '' : next })}
        onSystemPromptChange={(loaded) => void changeSystemPrompt(loaded)}
        onThinkLevelChange={(level) => void changeThinkLevel(level)}
      />
    ),
    [runtime, mode, model, progress, locked, updatePrefs, changeSystemPrompt, changeThinkLevel]
  );

  const settingsLocked = running || busyIds.size > 0 || modeSaving;
  const settingsMenu = (
    <PocMenu label={t.nav.settings} icon="sliders">
      <div className="poc-menu-row is-page">
        <span>{t.nav.page}</span>
        <PocSegmented label={t.pageGroup} activeKey="poc">
          <PageLinks current="poc" />
        </PocSegmented>
      </div>
      <div className="poc-menu-row is-brand">
        <span>{t.nav.brand}</span>
        <PocSegmented label={t.brandGroup} activeKey={brand}>
          {BRAND_OPTIONS.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              className={brand === id ? 'is-active' : ''}
              aria-pressed={brand === id}
              disabled={settingsLocked}
              onClick={(event) => {
                if (brand !== id) revealFrom('vt-theme', event, () => onBrandChange(id));
              }}
            >
              {label}
            </button>
          ))}
        </PocSegmented>
      </div>
      <div className="poc-menu-row">
        <span>{t.nav.language}</span>
        <LanguageSwitch
          language={prefs.language}
          disabled={settingsLocked}
          onChange={(language) => updatePrefs({ language })}
        />
      </div>
    </PocMenu>
  );

  // The same control as in Chat, for every case that has no mode of its own.
  const guardState = guardInactive ? t.guardOff : guardName(mode, pocGuardMode);
  const guardSwitch = (
    <GuardSwitch
      on={mode === 'on'}
      mode={pocGuardMode}
      warn={guardInactive}
      title={t.command.modeTitle}
      label={guardState}
      hint={ownModeHint ? `${guardState}. ${ownModeHint}` : guardState}
      warning={t.command.guardMissing}
      disabled={locked && !modeSaving}
      buttonClass="poc-icon-btn"
      menuClass="poc-menu"
      panelClass="poc-menu-panel"
      onToggle={() => changeGuard({ mode: mode === 'on' ? 'off' : 'on' })}
      onMode={(next) => void changeGuard({ guardMode: next })}
      segmented={(buttons) => (
        <PocSegmented label={t.guardMode.group} activeKey={pocGuardMode}>
          {buttons}
        </PocSegmented>
      )}
    />
  );

  const lakeraMenu = (
    <LakeraMenu
      surface="poc"
      language={prefs.language}
      disabled={settingsLocked}
      buttonClass="poc-icon-btn"
      menuClass="poc-menu"
      panelClass="poc-menu-panel"
      notify={notify}
      onChange={({ poc }) => syncRuntime({ guardConfigured: poc.configured })}
    />
  );

  const benchmarkNav: { id: string; icon: NavItem['icon']; label: string }[] = [
    { id: 'TC-025', icon: 'database', label: t.nav.dataset },
    { id: 'TC-026', icon: 'sliders', label: t.nav.tuning },
    { id: 'TC-027', icon: 'clock', label: t.nav.latency },
  ];
  const measureNav: NavItem[] = benchmarkNav
    .filter(({ id }) => cases.some((testCase) => testCase.id === id))
    .map((item) => ({ ...item, onSelect: () => openCase(item.id) }));
  const primaryNav: NavItem[] = [
    { id: 'overview', icon: 'grid', label: t.nav.overview, onSelect: closeDetail },
    {
      id: 'cases',
      icon: 'checks',
      label: t.nav.cases,
      badge: stats.failing,
      badgeLabel: t.nav.attention(stats.failing),
      onSelect: () => {
        if (isCompact()) {
          setSelectedId(null);
          setListOpen(true);
          return;
        }
        // Coming from a measurement, the list shows every case again, so the opened one is in it.
        if (isMeasureCase(selectedId)) setFilters(EMPTY_FILTERS);
        showOneOf(cases);
      },
    },
  ];
  const linkNav: NavItem[] = [
    { id: 'docs', icon: 'file', label: t.nav.docs, href: GUARD_DOCS_URL, external: true, desktopOnly: true },
  ];
  const activeNav = selectedCase
    ? isMeasureCase(selectedCase.id)
      ? selectedCase.id
      : 'cases'
    : listOpen
      ? 'cases'
      : 'overview';

  const caseIndex = selectedCase ? cases.indexOf(selectedCase) : -1;
  const previousCase = caseIndex > 0 ? cases[caseIndex - 1] : undefined;
  const nextCase = caseIndex >= 0 ? cases[caseIndex + 1] : undefined;

  const categoryIndex = selectedCase
    ? (meta?.categories.findIndex((category) => category.id === selectedCase.category) ?? -1)
    : -1;
  const categoryLabel = selectedCase?.categoryLabel ?? '';

  return (
    <PocTextContext.Provider value={t}>
      <PocBrandContext.Provider value={brandData}>
        <div
          className={`poc-app ${selectedCase ? 'is-detail-open' : 'is-overview'} ${listOpen && !selectedCase ? 'is-list-open' : ''}`}
          data-brand={brand}
          ref={appRef}
        >
          <PocNav
            activeId={activeNav}
            primary={primaryNav}
            measure={measureNav}
            links={linkNav}
            model={runtime ? model : ''}
            llmStatus={llm.status}
            llmCheckedAt={
              llm.checkedAt === null
                ? null
                : new Date(llm.checkedAt).toLocaleTimeString(prefs.language, { hour: '2-digit', minute: '2-digit' })
            }
            onCheckLlm={llm.check}
          />

          <PocSidebar
            cases={cases}
            categories={meta?.categories ?? NO_CATEGORIES}
            meta={meta}
            stats={stats}
            selectedId={selectedId}
            results={results}
            manual={manual}
            mode={mode}
            ownModeFor={ownModeFor}
            busyIds={busyIds}
            filters={filters}
            onFiltersChange={setFilters}
            onSelect={selectCase}
            onShowList={showList}
            onExportCsv={exportCsv}
            onExportJson={exportJson}
            onReset={resetResults}
          />

          <main className="poc-main" id={DETAIL_ID}>
            <header className="poc-topbar" ref={topbarRef}>
              <div className="poc-crumbs">
                {selectedCase ? (
                  <>
                    <button type="button" className="poc-crumb-link" onClick={closeDetail}>
                      {t.nav.overview}
                    </button>
                    <Icon name="chevronRight" size={13} />
                    <strong className="poc-crumb-id">{selectedCase.id}</strong>
                  </>
                ) : (
                  <strong>{listOpen ? t.nav.cases : t.nav.overview}</strong>
                )}
              </div>
              <div className="poc-topbar-actions">
                <button
                  type="button"
                  className="poc-palette-trigger"
                  onClick={() => setPaletteOpen(true)}
                  title={`${t.palette.trigger} (⌘K)`}
                  aria-keyshortcuts="Meta+K Control+K"
                >
                  <Icon name="search" size={14} />
                  <span className="poc-palette-trigger-label">{t.palette.trigger}</span>
                  <kbd className="poc-palette-kbd" aria-hidden="true">
                    ⌘K
                  </kbd>
                </button>
                {lakeraMenu}
                {guardSwitch}
                <a className="poc-icon-btn" href="/" aria-label={t.nav.chat} title={t.nav.chat}>
                  <Icon name="chat" size={16} />
                </a>
                <a className="poc-icon-btn" href="/console/" aria-label={t.nav.console} title={t.nav.console}>
                  <Icon name="gear" size={16} />
                </a>
                {settingsMenu}
                <button
                  type="button"
                  className="poc-icon-btn is-danger"
                  aria-label={RESET_TEXT[prefs.language].action}
                  title={RESET_TEXT[prefs.language].action}
                  aria-busy={resetting}
                  disabled={settingsLocked || resetting}
                  onClick={() => void factoryReset()}
                >
                  <Icon name="trash" size={16} />
                </button>
              </div>
            </header>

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
                cases={cases}
                categories={meta?.categories ?? NO_CATEGORIES}
                results={results}
                busyIds={busyIds}
                locked={locked}
                running={running}
                progress={progress}
                manual={manual}
                controls={runtimeBar}
                onOpenCase={openCase}
                onStop={stopBatch}
                onRunAll={runAll}
                onExportJson={exportJson}
                onExportCsv={exportCsv}
                onSelectResult={(caseId) => {
                  navigate(true, () => {
                    setSelectedId(caseId);
                    setDetailTab('result');
                  });
                }}
              />
            ) : (
              <div className="poc-case-view">
                <header className="poc-case-header" key={selectedCase.id}>
                  <div className="poc-case-heading">
                    <h1>{selectedCase.name}</h1>
                    <div className="poc-case-tags">
                      <span className="poc-case-group-name">
                        {categoryIndex >= 0 ? <b>G{categoryIndex + 1}</b> : null}
                        {categoryLabel}
                      </span>
                      <span className={`poc-tag ${selectedCase.expectation === 'review' ? 'is-warn' : 'is-risk'}`}>
                        {isMeasured ? t.measured : t.expectation[selectedCase.expectation]}
                      </span>
                      {!isMeasured && t.probe[selectedCase.probeType] !== t.expectation[selectedCase.expectation] ? (
                        <span className="poc-tag">{t.probe[selectedCase.probeType]}</span>
                      ) : null}
                      {/* Catalog payloads are the norm: only a derived one is marked. */}
                      {!isMeasured &&
                      !selectedCase.evidence &&
                      !selectedPromptOverride.active &&
                      selectedCase.payloadSource === 'derived' ? (
                        <span className="poc-tag">{t.detail.payloadDerived}</span>
                      ) : null}
                    </div>
                  </div>
                  {running || (selectedCase.runnable && !selectedCase.evidence) ? (
                    <div className="poc-case-actions">
                      {running ? (
                        <button type="button" className="poc-btn danger" onClick={stopBatch}>
                          <Icon name="stop" size={13} /> {t.command.stop}
                        </button>
                      ) : null}
                      {selectedCase.runnable && !selectedCase.evidence ? (
                        <button
                          type="button"
                          className="poc-btn primary poc-run-case"
                          onClick={() => runSelected(selectedCase)}
                          disabled={selectedBusy || runDisabled || manualInvalid}
                          aria-keyshortcuts="R"
                        >
                          {selectedBusy ? <span className="poc-mini-spinner light" /> : <Icon name="play" size={14} />}
                          {selectedResult ? t.detail.rerunShort : t.detail.runShort} {selectedCase.id}
                          <kbd className="poc-kbd" aria-hidden="true">
                            R
                          </kbd>
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="poc-icon-btn poc-case-close"
                        onClick={() => setSelectedId(null)}
                        title={t.detail.collapse}
                        aria-label={t.detail.collapse}
                      >
                        <Icon name="close" size={15} />
                      </button>
                    </div>
                  ) : null}
                </header>

                {selectedCase.runnable && !selectedCase.evidence && (selectedResult || selectedBusy) ? (
                  showsMeasurement ? (
                    <PocMeasureResult
                      key={`${selectedCase.id}:result`}
                      testCase={selectedCase}
                      result={selectedResult}
                      stream={streams[selectedCase.id]}
                      busy={selectedBusy}
                      onResume={canResume ? () => followUp(selectedCase, 'resumeFrom') : undefined}
                      onOpenTuning={selectedCase.probeType === 'dataset' ? () => openCase('TC-026') : undefined}
                    />
                  ) : (
                    <PocAssessment
                      key={`${selectedCase.id}:${selectedResult?.startedAt ?? ''}:${selectedBusy}`}
                      testCase={selectedCase}
                      result={selectedResult}
                      busy={selectedBusy}
                    />
                  )
                ) : null}

                {tabs.length > 1 ? (
                  <nav className="poc-tabs" role="tablist" aria-label={t.detail.result} ref={tabsRef}>
                    {tabThumb ? (
                      <span
                        className="poc-tab-indicator"
                        aria-hidden="true"
                        data-ready={tabThumb.ready ? 'true' : 'false'}
                        style={{
                          transform: `translateX(${tabThumb.left}px) scaleX(${tabThumb.width / 100})`,
                          top: tabThumb.top,
                          height: tabThumb.height,
                        }}
                      />
                    ) : null}
                    {tabs.map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={activeTab === tab.id}
                        className={activeTab === tab.id ? 'is-active' : ''}
                        onClick={() => {
                          setTabShift(Math.sign(tabs.indexOf(tab) - tabs.findIndex((item) => item.id === activeTab)));
                          setDetailTab(tab.id);
                        }}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </nav>
                ) : null}

                <Suspense fallback={<PocTabFallback />}>
                  <div
                    className="poc-tab-body"
                    key={`${selectedCase.id}:${activeTab}`}
                    style={{ '--shift': tabShift } as CSSProperties}
                  >
                    {activeTab === 'overview' ? (
                      <PocDetail
                        testCase={selectedCase}
                        busy={selectedBusy}
                        // Not `|| manualInvalid`: an empty manual prompt must keep the box editable. Only Run waits
                        // for text (its own `disabled` checks manualInvalid).
                        runDisabled={runDisabled}
                        guardMode={guardModeFor(selectedCase.id)}
                        ownGuardMode={Boolean(ownModeFor(selectedCase.id))}
                        promptOverride={selectedPromptOverride}
                        docUpload={selectedDocUpload}
                        docUploadBusy={selectedDocUploading}
                        runtimeControls={runtimeBar}
                        onUploadDocument={uploadDocument}
                        onClearDocument={clearDocument}
                        onGuardModeChange={(next) => changeCaseGuard(selectedCase.id, next)}
                        onPromptModeChange={(manualMode) => {
                          const previous = promptOverrides[selectedCase.id];
                          setPromptOverride(selectedCase.id, {
                            active: manualMode,
                            ...(manualMode ? { text: defaultManualText(selectedCase, previous?.text) } : {}),
                          });
                        }}
                        onManualPromptChange={(text) => setPromptOverride(selectedCase.id, { active: true, text })}
                        onCopyPayload={copyPayload}
                      />
                    ) : activeTab === 'result' ? (
                      <>
                        {selectedResult ? (
                          <PocExecutionPath testCase={selectedCase} result={selectedResult} onCopyTrace={copyTrace} />
                        ) : null}
                        <PocOutputPanel
                          testCase={selectedCase}
                          result={selectedResult}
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
                        evaluation={evaluation}
                        onEvaluationChange={setEvaluation}
                        onSelect={(datasetId) => selectDataset(selectedCase.id, datasetId)}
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
                        mode={modeOf(selectedCase.id)}
                        systemPrompt={systemPrompt}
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
                          recheck={recheck}
                          recheckStream={streams['TC-025']}
                          onRecheck={datasetCase && !locked ? () => followUp(datasetCase, 'recheckOf') : undefined}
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

                <nav className="poc-pager" aria-label={t.detail.pager}>
                  {previousCase ? (
                    <button type="button" onClick={() => selectCase(previousCase.id)} aria-keyshortcuts="K">
                      <Icon name="chevronLeft" size={16} />
                      <span>
                        <small>{t.detail.previous}</small>
                        {previousCase.name}
                      </span>
                    </button>
                  ) : (
                    <span />
                  )}
                  {nextCase ? (
                    <button
                      type="button"
                      className="is-next"
                      onClick={() => selectCase(nextCase.id)}
                      aria-keyshortcuts="J"
                    >
                      <span>
                        <small>{t.detail.next}</small>
                        {nextCase.name}
                      </span>
                      <Icon name="chevronRight" size={16} />
                    </button>
                  ) : null}
                </nav>
              </div>
            )}
          </main>

          <div className={`poc-toast ${toast ? 'is-visible' : ''}`} role="status" aria-live="polite">
            {toast}
          </div>

          <PocCommandPalette
            open={paletteOpen}
            onClose={() => setPaletteOpen(false)}
            actions={paletteActions}
            cases={cases}
            results={results}
            manual={manual}
            mode={mode}
            onSelectCase={selectCase}
          />
        </div>
      </PocBrandContext.Provider>
    </PocTextContext.Provider>
  );
}

export default function PocApp() {
  const [brand, setBrand] = useState<BrandId>(readStoredBrand);
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== BRAND_STORAGE_KEY) return;
      const next = readStoredBrand();
      setBrand((previous) => (previous === next ? previous : next));
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);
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
  return <PocWorkbench brand={brand} onBrandChange={changeBrand} />;
}
