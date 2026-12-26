import { createContext, useContext, useState, type ReactNode } from 'react';
import { CheckCircle2, AlertTriangle, AlertOctagon, Info, X } from 'lucide-react';

export type DialogType = 'info' | 'success' | 'warning' | 'error' | 'confirm';

export interface DialogOptions {
  title?: string;
  message: string;
  type?: DialogType;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm?: () => void;
  onCancel?: () => void;
}

export interface ToastItem {
  id: string;
  message: string;
  type: 'info' | 'success' | 'warning' | 'error';
}

interface SystemDialogContextType {
  showAlert: (message: string, type?: DialogType, title?: string) => void;
  showConfirm: (message: string, onConfirm: () => void, onCancel?: () => void, options?: { title?: string; confirmLabel?: string; cancelLabel?: string; type?: DialogType }) => void;
  showToast: (message: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
}

const SystemDialogContext = createContext<SystemDialogContextType | undefined>(undefined);

export function SystemDialogProvider({ children }: { children: ReactNode }) {
  const [dialog, setDialog] = useState<DialogOptions | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const showAlert = (message: string, type: DialogType = 'info', title?: string) => {
    setDialog({
      message,
      type,
      title: title || (type === 'error' ? 'Atenção' : type === 'success' ? 'Sucesso' : type === 'warning' ? 'Aviso' : 'Informação'),
      confirmLabel: 'Entendido'
    });
  };

  const showConfirm = (
    message: string, 
    onConfirm: () => void, 
    onCancel?: () => void,
    options?: { title?: string; confirmLabel?: string; cancelLabel?: string; type?: DialogType }
  ) => {
    setDialog({
      message,
      type: options?.type || 'confirm',
      title: options?.title || 'Confirmação Necessária',
      confirmLabel: options?.confirmLabel || 'Sim, Confirmar',
      cancelLabel: options?.cancelLabel || 'Cancelar',
      onConfirm: () => {
        setDialog(null);
        onConfirm();
      },
      onCancel: () => {
        setDialog(null);
        if (onCancel) onCancel();
      }
    });
  };

  const showToast = (message: string, type: 'info' | 'success' | 'warning' | 'error' = 'info') => {
    const id = 'toast_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6);
    setToasts(prev => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id));
    }, 4000);
  };

  const closeDialog = () => setDialog(null);

  return (
    <SystemDialogContext.Provider value={{ showAlert, showConfirm, showToast }}>
      {children}

      {/* MODAL DE DIÁLOGO / CONFIRMAÇÃO DO SISTEMA (mesmo padrão dos demais modais: segue tema claro e escuro) */}
      {dialog && (() => {
        const danger = dialog.type === 'error' || dialog.type === 'confirm';
        const cor = danger ? '#B3261E' : dialog.type === 'warning' ? '#B98600' : dialog.type === 'success' ? '#058560' : '#55607A';
        const fundoIcone = danger ? 'rgba(179,38,30,0.12)' : dialog.type === 'warning' ? 'rgba(11, 22, 40, 0.18)' : dialog.type === 'success' ? 'rgba(5,133,96,0.12)' : 'rgba(85,96,122,0.14)';
        const fechar = dialog.onCancel || closeDialog;
        return (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(11, 22, 40, 0.75)',
            backdropFilter: 'blur(8px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 9999,
            padding: '12px'
          }}
        >
          <div
            className="modal-themed-surface"
            role="alertdialog"
            aria-modal="true"
            style={{
              maxWidth: '440px',
              width: '100%',
              borderRadius: '8px',
              overflow: 'hidden',
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.5), 0 0 0 1px rgba(11, 22, 40, 0.25)',
              animation: 'fadeInScale 0.2s ease-out'
            }}
          >
            {/* Cabeçalho */}
            <div
              className="modal-themed-header"
              style={{ padding: '18px 20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                <div style={{
                  width: '40px',
                  height: '40px',
                  borderRadius: '6px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                  background: fundoIcone,
                  border: `1px solid ${cor}55`,
                  color: cor
                }}>
                  {dialog.type === 'error' ? <AlertOctagon size={22} />
                    : dialog.type === 'success' ? <CheckCircle2 size={22} />
                    : dialog.type === 'info' ? <Info size={22} />
                    : <AlertTriangle size={22} />}
                </div>
                <div style={{ minWidth: 0 }}>
                  <h3 style={{ fontSize: '1.15rem', fontWeight: 800, margin: 0, color: 'var(--text-primary)' }}>
                    {dialog.title}
                  </h3>
                  <p style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', margin: '2px 0 0' }}>
                    DriveHora Sistema
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={fechar}
                aria-label="Fechar"
                style={{
                  background: 'var(--border-subtle)',
                  border: 'none',
                  borderRadius: '50%',
                  width: '36px',
                  height: '36px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'var(--text-secondary)',
                  cursor: 'pointer',
                  flexShrink: 0
                }}
              >
                <X size={18} />
              </button>
            </div>

            {/* Mensagem */}
            <div style={{ padding: '20px' }}>
              <p style={{
                fontSize: '0.92rem',
                color: 'var(--text-primary)',
                lineHeight: 1.5,
                margin: 0,
                whiteSpace: 'pre-line'
              }}>
                {dialog.message}
              </p>
            </div>

            {/* Ações */}
            <div
              className="modal-themed-footer"
              style={{ padding: '14px 20px', display: 'flex', gap: '10px', justifyContent: 'flex-end' }}
            >
              {dialog.onCancel && (
                <button
                  type="button"
                  onClick={dialog.onCancel}
                  className="btn-outline"
                  style={{ padding: '10px 18px', fontSize: '0.88rem', fontWeight: 600, borderRadius: '4px' }}
                >
                  {dialog.cancelLabel || 'Cancelar'}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (dialog.onConfirm) {
                    dialog.onConfirm();
                  } else {
                    closeDialog();
                  }
                }}
                className={danger ? 'btn-primary' : 'btn-success'}
                style={{
                  padding: '10px 20px',
                  fontSize: '0.88rem',
                  fontWeight: 700,
                  borderRadius: '4px',
                  background: danger ? '#B3261E' : undefined,
                  color: danger ? '#fff' : undefined
                }}
              >
                {dialog.confirmLabel || 'OK'}
              </button>
            </div>
          </div>
        </div>
        );
      })()}

      {/* TOASTS FLUTUANTES NO CANTO INFERIOR DIREITO */}
      {toasts.length > 0 && (
        <div style={{
          position: 'fixed',
          bottom: '20px',
          right: '20px',
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
          zIndex: 99999,
          maxWidth: '380px'
        }}>
          {toasts.map(t => (
            <div
              key={t.id}
              className="app-toast-item"
              style={{
                background: 'var(--bg-surface, #0B1628)',
                border: `1px solid ${
                  t.type === 'success' ? '#058560' : t.type === 'error' ? '#B3261E' : t.type === 'warning' ? '#058560' : '#0B1628'
                }`,
                borderRadius: '6px',
                padding: '12px 16px',
                boxShadow: '0 10px 30px rgba(11,22,40,0.25)',
                color: 'var(--text-primary)',
                fontSize: '0.85rem',
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                animation: 'slideIn 0.3s ease-out'
              }}
            >
              {t.type === 'success' ? <CheckCircle2 size={18} color="#058560" /> :
               t.type === 'error' ? <AlertOctagon size={18} color="#B3261E" /> :
               t.type === 'warning' ? <AlertTriangle size={18} color="#058560" /> :
               <Info size={18} color="#55607A" />}
              <span style={{ flex: 1, color: 'var(--text-primary)' }}>{t.message}</span>
              <button
                onClick={() => setToasts(prev => prev.filter(item => item.id !== t.id))}
                style={{ background: 'none', border: 'none', color: '#8A94A8', cursor: 'pointer', padding: 0 }}
              >
                <X size={14} />
              </button>
            </div>
          ))}
        </div>
      )}
    </SystemDialogContext.Provider>
  );
}

export function useSystemDialog() {
  const context = useContext(SystemDialogContext);
  if (!context) {
    // Fallback seguro caso usado fora do provider
    return {
      showAlert: (msg: string) => alert(msg),
      showConfirm: (msg: string, onConfirm: () => void) => {
        if (confirm(msg)) onConfirm();
      },
      showToast: (msg: string) => console.log(msg)
    };
  }
  return context;
}
