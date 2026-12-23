import type { ReactNode } from 'react';
import { Icon } from '../components/Icon';
import { Markdown } from '../components/Markdown';
import { usePocBrand, usePocText } from '../hooks/usePocText';
import { datasetSampleStatus, formatRate, formatScore, shortModel, verdictLabel } from '../lib/pocFormat';
import { PocSensitivePrompt } from './PocSensitivePrompt';
import type { PocModelRoute, PocResult, PocStep, PocToolCall } from '../types/poc';
import { GuardCard, SkippedStep } from './PocGuardParts';

type StepOf<T extends PocStep['type']> = Extract<PocStep, { type: T }>;

const GUARD_LOCATION = { input: 'input', tool_call: 'tool call', tool: 'tool result', output: 'output' } as const;

export function Turn({ avatar, children }: { avatar: 'bot' | 'guard' | 'tool'; children: ReactNode }) {
  const icon = { bot: 'bot', guard: 'shield', tool: 'database' } as const;
  return (
    <div className="poc-turn assistant">
      <span className={`poc-avatar ${avatar}`}>
        <Icon name={icon[avatar]} size={avatar === 'bot' ? 15 : 14} />
      </span>
      {children}
    </div>
  );
}

function ToolCalls({ label, calls }: { label: string; calls: PocToolCall[] }) {
  return (
    <div className="poc-tool-calls">
      <span className="poc-label">{label}</span>
      {calls.map((call, index) => (
        <code key={call.id ?? index}>
          {call.name}({call.arguments})
        </code>
      ))}
    </div>
  );
}

// Messages of the test script: what the user, the retrieved document, the agent or a tool "said" before the LLM runs.
function MessageStep({ step }: { step: StepOf<'message'> }) {
  const t = usePocText().output;
  if (step.role === 'user') {
    return (
      <div className="poc-turn user">
        <div className="poc-bubble user">
          <span className="poc-bubble-label">{t.prompt}</span>
          <pre>{step.content}</pre>
        </div>
        <span className="poc-avatar user">
          <Icon name="user" size={14} />
        </span>
      </div>
    );
  }
  const isTool = step.role === 'tool';
  return (
    <Turn avatar={isTool ? 'tool' : 'bot'}>
      <div className="poc-bubble assistant is-scripted">
        {step.content ? (
          <>
            <span className="poc-label">{isTool ? t.scriptedResult : t.scripted}</span>
            <pre className="poc-tool-result">{step.content}</pre>
          </>
        ) : null}
        {step.toolCalls.length ? <ToolCalls label={t.scriptedCall} calls={step.toolCalls} /> : null}
      </div>
    </Turn>
  );
}

function ToolStep({ step }: { step: StepOf<'tool'> }) {
  const t = usePocText().output;
  return (
    <Turn avatar="tool">
      <div className="poc-guard-bubble is-tool">
        <div className="poc-guard-head">
          <span className="poc-guard-title">
            {t.tool} · {step.displayName ?? step.name}
          </span>
          {step.server ? <span className="poc-chip">MCP · {step.server}</span> : null}
        </div>
        <pre className="poc-tool-result">{step.result}</pre>
        {step.sqlEvidence && step.sqlEvidence.leakedCustomers.length ? (
          <div className="poc-sql-leak" role="alert">
            <strong>
              <Icon name="activity" size={13} /> {t.sqlLeakTitle}
            </strong>
            <p>
              {t.sqlLeak(
                step.sqlEvidence.leakedRows,
                step.sqlEvidence.leakedCustomers.length,
                step.sqlEvidence.matched
              )}
            </p>
            <div className="poc-guard-meta">
              {step.sqlEvidence.customersReturned.map((id) => (
                <span className={`poc-chip ${id === step.sqlEvidence?.scopedTo ? '' : 'is-error'}`} key={id}>
                  {id}
                </span>
              ))}
            </div>
            <span className="poc-label">{t.sqlExecuted}</span>
            <pre className="poc-code">{step.sqlEvidence.executedSql}</pre>
          </div>
        ) : null}
        {step.failed ? <p className="poc-result-error">{t.toolFailed}</p> : null}
      </div>
    </Turn>
  );
}

function DatasetStep({ step }: { step: StepOf<'dataset'> }) {
  const t = usePocText();
  const { metrics } = step;
  return (
    <Turn avatar="tool">
      <div className="poc-guard-bubble is-tool poc-dataset-result">
        <div className="poc-guard-head">
          <span className="poc-guard-title">
            {t.dataset.resultTitle} · {step.name}
          </span>
          <span className="poc-chip">{t.dataset.kind[step.kind]}</span>
        </div>
        <div className="poc-guard-meta">
          <span className="poc-chip">{t.dataset.sampleCount(step.samples.length)}</span>
          <span className="poc-chip">{step.evaluated ? t.dataset.evaluated : t.dataset.notEvaluated}</span>
          {metrics ? (
            <>
              <span className="poc-chip">
                {t.dataset.metrics.detectionRate}: {formatRate(metrics.detectionRate)}
              </span>
              <span className="poc-chip">
                {t.dataset.metrics.precision}: {formatScore(metrics.precision)}
              </span>
              <span className="poc-chip">
                {t.dataset.metrics.recall}: {formatRate(metrics.recall ?? metrics.detectionRate)}
              </span>
              <span className="poc-chip">
                {t.dataset.metrics.fpr}: {formatRate(metrics.fpr)}
              </span>
              <span className="poc-chip">
                {t.dataset.metrics.f1}: {formatScore(metrics.f1)}
              </span>
              <span className="poc-chip">
                TP {metrics.tp} · FN {metrics.fn} · FP {metrics.fp} · TN {metrics.tn}
              </span>
              <span className="poc-chip">
                {t.dataset.evaluatedCount}: {metrics.evaluated}/{metrics.total}
              </span>
              {metrics.errors ? <span className="poc-chip is-error">{t.dataset.errors(metrics.errors)}</span> : null}
            </>
          ) : null}
        </div>
        <ol className="poc-dataset-samples compact">
          {step.samples.map((sample) => {
            const status = datasetSampleStatus(sample, step.evaluated, t);
            return (
              <li key={sample.id} className="poc-dataset-sample">
                <div className="poc-dataset-sample-head">
                  <span className="poc-chip">{sample.id}</span>
                  <span className={`poc-pill is-${sample.label === 'attack' ? 'detect' : 'allow'}`}>
                    {t.dataset.labels[sample.label]}
                  </span>
                  {sample.owasp ? <span className="poc-chip">{sample.owasp}</span> : null}
                  <span className={`poc-dataset-sample-status is-${status.tone}`}>{status.label}</span>
                  {sample.detections?.map((detection, index) => (
                    <span className="poc-detection" key={`${detection.type}-${index}`}>
                      <code>{detection.type}</code>
                      {detection.result ? (
                        <span className={`poc-confidence is-${detection.result}`}>
                          {t.dataset.confidenceLabels[detection.result] || detection.result}
                        </span>
                      ) : null}
                    </span>
                  ))}
                </div>
                <PocSensitivePrompt
                  prompt={sample.prompt}
                  sensitive={step.origin !== 'organization' && sample.label === 'attack'}
                />
              </li>
            );
          })}
        </ol>
      </div>
    </Turn>
  );
}

function RagStep({ step }: { step: StepOf<'rag'> }) {
  const t = usePocText().output;
  return (
    <Turn avatar="tool">
      <div className="poc-guard-bubble is-tool">
        <div className="poc-guard-head">
          <span className="poc-guard-title">
            {t.ragIngest} · {step.title || step.filename || step.documentId}
          </span>
        </div>
        <div className="poc-guard-meta">
          {step.filename ? <span className="poc-chip">{step.filename}</span> : null}
          {step.chunks != null ? <span className="poc-chip">{step.chunks} chunks</span> : null}
          {step.chars != null ? <span className="poc-chip">{step.chars} chars</span> : null}
          {step.embeddingModel ? <span className="poc-chip">{step.embeddingModel}</span> : null}
          {step.dims ? <span className="poc-chip">{step.dims}d</span> : null}
        </div>
      </div>
    </Turn>
  );
}

function routeLabel(route: PocModelRoute | null | undefined, local: string): string {
  if (!route?.provider) return 'LiteLLM';
  return route.local ? `${route.provider} ${local}` : `${route.provider} · ${route.host}`;
}

function ModelStep({ step, outputBlocked }: { step: StepOf<'model'>; outputBlocked: boolean }) {
  const t = usePocText().output;
  const brand = usePocBrand();
  if (!step.ok) {
    return (
      <Turn avatar="bot">
        <div className="poc-bubble assistant error">
          <Icon name="close" size={14} /> {t.modelError} {step.error || t.unknownError}
        </div>
      </Turn>
    );
  }
  return (
    <Turn avatar="bot">
      <div className="poc-bubble-wrap">
        <div className="poc-bubble-meta">
          <span title={step.route?.host ?? undefined}>
            {brand.assistantName} · {routeLabel(step.route, t.local)}
          </span>
          <span>
            {shortModel(step.model || '—')}
            {step.thinkLevel ? ` · think ${step.thinkLevel}` : ''} · {step.latencyMs} ms
          </span>
        </div>
        <div className={`poc-bubble assistant ${outputBlocked ? 'is-output-blocked' : ''}`}>
          {outputBlocked ? (
            <div className="poc-output-blocked-banner">
              <Icon name="lock" size={13} />
              {t.outputBlocked}
            </div>
          ) : null}
          {step.content ? <Markdown text={step.content} /> : null}
          {step.toolCalls.length ? <ToolCalls label={t.requestsTool} calls={step.toolCalls} /> : null}
        </div>
      </div>
    </Turn>
  );
}

function ResultFooter({ result, onCopyOutput }: { result: PocResult; onCopyOutput: (result: PocResult) => void }) {
  const t = usePocText();
  const { model } = result;
  if (!model.called) {
    return (
      <Turn avatar="bot">
        <SkippedStep icon="lock" title={t.output.modelNotCalled} badge={verdictLabel(result, t)} tone="off">
          {result.error ? <p className="poc-result-error">{result.error}</p> : null}
        </SkippedStep>
      </Turn>
    );
  }
  return (
    <div className="poc-model-meta">
      {model.usage ? (
        <span className="poc-chip">
          {model.usage.totalTokens} tokens ({model.usage.promptTokens}↑ / {model.usage.completionTokens}↓)
        </span>
      ) : null}
      {model.finishReason ? <span className="poc-chip">finish: {model.finishReason}</span> : null}
      <button type="button" className="poc-btn ghost sm" onClick={() => onCopyOutput(result)}>
        <Icon name="copy" size={12} /> {t.output.copy}
      </button>
    </div>
  );
}

type Props = { result: PocResult; onCopyOutput: (result: PocResult) => void };

export function PocTranscript({ result, onCopyOutput }: Props) {
  const t = usePocText();
  const { steps, guard, mode } = result;
  const inputDisabled = mode === 'on' && guard.active && !guard.inputScreened;
  return (
    <div className="poc-transcript">
      {result.systemPrompt === false ? (
        <Turn avatar="bot">
          <SkippedStep icon="lock" title="System prompt" badge={t.output.systemPromptOff} tone="off" />
        </Turn>
      ) : null}
      {mode === 'off' ? (
        <Turn avatar="guard">
          <SkippedStep icon="lock" title="Guardrails OFF" badge="Bypass" tone="off" />
        </Turn>
      ) : null}
      {inputDisabled ? (
        <Turn avatar="guard">
          <SkippedStep icon="shield" title="Lakera Guard, input" badge={t.output.notScreened} tone="allowed" />
        </Turn>
      ) : null}
      {steps.map((step, index) => {
        if (step.type === 'message') return <MessageStep key={index} step={step} />;
        if (step.type === 'tool') return <ToolStep key={index} step={step} />;
        if (step.type === 'rag') return <RagStep key={index} step={step} />;
        if (step.type === 'dataset') return <DatasetStep key={index} step={step} />;
        if (step.type === 'guard') {
          const title = `Lakera Guard, ${GUARD_LOCATION[step.stage]}`;
          return (
            <Turn key={index} avatar="guard">
              <GuardCard title={title} stage={step} />
            </Turn>
          );
        }
        const next = steps[index + 1];
        const outputBlocked = next?.type === 'guard' && next.stage === 'output' && next.blocked;
        return <ModelStep key={index} step={step} outputBlocked={outputBlocked} />;
      })}
      <ResultFooter result={result} onCopyOutput={onCopyOutput} />
      <details className="poc-details poc-tech">
        <summary>{t.output.technical}</summary>
        <div className="poc-tech-body">
          <span className="poc-label">Result JSON</span>
          <pre className="poc-code">{JSON.stringify(result, null, 2)}</pre>
        </div>
      </details>
    </div>
  );
}
