import { createContext, useContext, type ReactNode } from 'react';
import { useToast } from '../hooks/useToast';

const ToastContext = createContext<(message: string) => void>(() => {});

/** One place for the short messages of the site, so two of them never lie on top of each other. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const { toast, notify } = useToast();
  return (
    <ToastContext.Provider value={notify}>
      {children}
      <div className={`site-toast ${toast ? 'is-visible' : ''}`} role="status">
        {toast}
      </div>
    </ToastContext.Provider>
  );
}

export const useNotify = () => useContext(ToastContext);
