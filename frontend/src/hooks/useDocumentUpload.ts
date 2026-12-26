// Reusable document upload lifecycle for the chat (upload queue, progress, drag-and-drop, delete, cleanup).
import { useCallback, useEffect, useRef, useState, type DragEvent, type MutableRefObject } from 'react';
import type { AppliedGuardMode, ChatDocument, DemoSession } from '../types/chat';
import { api, isSessionExpired, uploadDocument } from '../lib/api';
import { MAX_UPLOAD_BYTES, uploadProgressLabel } from '../lib/chatConfig';
import type { UiLanguage } from '../lib/language';
import { CHAT_TEXT } from '../lib/chatText';

type UseDocumentUploadOptions = {
  conversationIdRef: MutableRefObject<string>;
  sessionRef: MutableRefObject<DemoSession | null>;
  language: UiLanguage;
  guardMode?: AppliedGuardMode;
  disabled?: boolean;
  onStart?: () => void;
  onSessionExpired: () => void;
};

export function useDocumentUpload({
  conversationIdRef,
  sessionRef,
  language,
  guardMode,
  disabled = false,
  onStart,
  onSessionExpired,
}: UseDocumentUploadOptions) {
  const [documents, setDocuments] = useState<ChatDocument[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadStatus, setUploadStatus] = useState('');
  const [uploadError, setUploadError] = useState('');
  // Lakera request id of the last failed upload (Lakera flagged the document): shown as a dashboard link.
  const [uploadErrorRequestId, setUploadErrorRequestId] = useState<string | null>(null);
  // Monitor: Lakera flagged an uploaded document but it was stored. Shown as a warning with the dashboard link.
  const [uploadWarning, setUploadWarning] = useState<{ text: string; requestId: string | null } | null>(null);
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const uploadAbortRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dragDepthRef = useRef(0);
  const optionsRef = useRef({ disabled, onStart, onSessionExpired, language, guardMode });
  useEffect(() => {
    optionsRef.current = { disabled, onStart, onSessionExpired, language, guardMode };
  }, [disabled, onStart, onSessionExpired, language, guardMode]);

  const resetUploadState = useCallback(() => {
    uploadAbortRef.current?.abort();
    uploadAbortRef.current = null;
    setDocuments([]);
    setUploading(false);
    setUploadStatus('');
    setUploadError('');
    setUploadErrorRequestId(null);
    setUploadWarning(null);
    setUploadPct(null);
    setDragging(false);
  }, []);

  const clearUploadNotices = useCallback(() => {
    setUploadError('');
    setUploadErrorRequestId(null);
    setUploadWarning(null);
  }, []);

  /** Resolves to true only when every file was stored. A use case names the risk itself, so it needs no second warning. */
  const uploadFiles = useCallback(
    async (fileList: FileList | File[], { useCase = false } = {}): Promise<boolean> => {
      const files = Array.from(fileList);
      if (!files.length) return false;
      let stored = 0;
      clearUploadNotices();
      setUploadPct(null);
      optionsRef.current.onStart?.();
      uploadAbortRef.current?.abort();
      const ctrl = new AbortController();
      uploadAbortRef.current = ctrl;
      setUploading(true);
      const tx = CHAT_TEXT[optionsRef.current.language];
      try {
        for (const file of files) {
          if (file.size > MAX_UPLOAD_BYTES) {
            setUploadError(tx.fileTooLarge(file.name));
            continue;
          }
          setUploadStatus(tx.uploadingFile(file.name));
          setUploadPct(null);
          try {
            const res = await uploadDocument({
              conversationId: conversationIdRef.current,
              file,
              token: sessionRef.current?.token,
              guardMode: optionsRef.current.guardMode,
              signal: ctrl.signal,
              onProgress: (p) => {
                setUploadStatus(`"${file.name}": ${uploadProgressLabel(p, optionsRef.current.language)}`);
                if (p.total && p.done != null) setUploadPct(Math.min(100, Math.round((p.done / p.total) * 100)));
              },
            });
            stored += 1;
            const screened = res.document.guardrail;
            if (screened?.decision === 'flagged') {
              setUploadWarning({
                text: tx.uploadFlagged(file.name, screened.detectors ?? [], Boolean(screened.withheld)),
                requestId: screened.requestId ?? null,
              });
            } else if (screened?.decision === 'skipped' && screened.detectors?.length && !useCase) {
              // Only the local scanner looked at it, and without Lakera it does not refuse (ADR 0028).
              setUploadWarning({ text: tx.uploadUnprotected(file.name), requestId: null });
            }
            setDocuments((prev) => {
              if (res.documents?.length) return res.documents;
              const exists = prev.some((d) => d.id === res.document.id);
              return exists ? prev.map((d) => (d.id === res.document.id ? res.document : d)) : [...prev, res.document];
            });
          } catch (err) {
            if ((err as Error).name === 'AbortError') return false;
            if (isSessionExpired(err)) {
              optionsRef.current.onSessionExpired();
              return false;
            }
            setUploadError(tx.uploadFailed(file.name, (err as Error).message));
            setUploadErrorRequestId((err as { requestId?: string }).requestId || null);
          }
        }
      } finally {
        if (uploadAbortRef.current === ctrl) uploadAbortRef.current = null;
        if (!ctrl.signal.aborted) {
          setUploading(false);
          setUploadStatus('');
          setUploadPct(null);
        }
      }
      return stored === files.length && !ctrl.signal.aborted;
    },
    [clearUploadNotices, conversationIdRef, sessionRef]
  );

  const removeDocument = useCallback(
    async (doc: ChatDocument) => {
      if (uploading) return;
      setUploadError('');
      try {
        const res = await api.deleteUpload(doc.id, conversationIdRef.current, sessionRef.current?.token);
        setDocuments(Array.isArray(res.documents) ? res.documents : []);
      } catch (err) {
        if (isSessionExpired(err)) optionsRef.current.onSessionExpired();
        else setUploadError(CHAT_TEXT[optionsRef.current.language].deleteFailed(doc.title, (err as Error).message));
      }
    },
    [conversationIdRef, sessionRef, uploading]
  );

  const isFileDrag = (e: DragEvent<HTMLElement>) => Array.from(e.dataTransfer.types || []).includes('Files');
  const dragHandlers = {
    onDragEnter: (e: DragEvent<HTMLElement>) => {
      if (optionsRef.current.disabled || !isFileDrag(e)) return;
      e.preventDefault();
      dragDepthRef.current += 1;
      setDragging(true);
    },
    onDragOver: (e: DragEvent<HTMLElement>) => {
      if (optionsRef.current.disabled || !isFileDrag(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    },
    onDragLeave: (e: DragEvent<HTMLElement>) => {
      if (optionsRef.current.disabled || !isFileDrag(e)) return;
      e.preventDefault();
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0) setDragging(false);
    },
    onDrop: (e: DragEvent<HTMLElement>) => {
      if (optionsRef.current.disabled) return;
      e.preventDefault();
      dragDepthRef.current = 0;
      setDragging(false);
      const files = e.dataTransfer.files;
      if (files && files.length) void uploadFiles(files);
    },
  };

  useEffect(
    () => () => {
      uploadAbortRef.current?.abort();
    },
    []
  );

  return {
    documents,
    uploading,
    uploadStatus,
    uploadError,
    uploadErrorRequestId,
    uploadWarning,
    uploadPct,
    dragging,
    fileInputRef,
    uploadFiles,
    removeDocument,
    replaceDocuments: setDocuments,
    clearUploadNotices,
    resetUploadState,
    dragHandlers,
  };
}
