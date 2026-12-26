import React, { useState, useEffect, useRef } from 'react';
import type { DriverProfile, ClientProfile, DriverVerificationStatus } from '../types/auth';
import { 
  Users, Car, DollarSign, ShieldCheck, CheckCircle2, 
  XCircle, Clock, RefreshCw, 
  TrendingUp, Database, Image, AlertTriangle, Eye, X, Check,
  Settings, Bell, CreditCard, Sliders, Send, Save, Trash2,
  Calendar, Filter, Globe, Key, Radio, Power, MessageSquare, Edit3,
  EyeOff, LayoutDashboard, Star, ChevronDown, ChevronUp,
  Smartphone, Copy, CheckCheck, SendHorizontal, Banknote as IcBanknote, Car as IcCar, Check as IcCheck, CircleCheck as IcCircleCheck, Download as IcDownload, FileText as IcFileText, Hand as IcHand, IdCard as IcIdCard, Key as IcKey, Lightbulb as IcLightbulb, Mail as IcMail, MapPin as IcMapPin, Phone as IcPhone, Siren as IcSiren, Star as IcStar, TriangleAlert as IcTriangleAlert, Users as IcUsers, X as IcX } from 'lucide-react';
import { ShieldCheck as IcShieldCheck } from 'lucide-react';
import { PasswordInput } from './PasswordInput';
import { formatCurrency, formatCurrencyInput, parseCurrencyInput, formatPhone, formatCpf, formatPlate } from '../utils/formatters';
import { formatCep, fetchAddressByCep } from '../services/cepService';
import { 
  dbGetAllDrivers, 
  dbGetAllClients, 
  dbAdminUpdateDriverStatus, 
  dbAdminDeleteDriver, 
  dbAdminDeleteClient,
  dbAdminRestoreClient,
  dbAdminToggleDriverOnline,
  dbAdminUpdateDriverProfile,
  dbAdminUpdateClientProfile,
  dbGetRideReports, 
  dbUpdateRideReportStatus, 
  dbCreateRideReport,
  dbGetRatings,
  dbSaveUserDeviceToken,
  dbGetRecentDeviceTokens,
  dbSendManualNotification,
  type DbRide, 
  type RideReport,
  type DbRating,
  type DeviceTokenRecord
} from '../services/dbService';
import { testLocalPushNotification, requestWebPushTokenDetailed, type PushTestResult } from '../services/firebase';
import { clearUserDebtByAdmin } from '../services/walletService';
import { getDb } from '../db';
import { getSystemSettings, saveSystemSettings, fetchSystemSettingsFromDb, type SystemSettings } from '../services/settingsService';
import { testGatewayConnection, type GatewayHealthResult } from '../services/paymentGatewayService';
import { useSystemDialog } from './SystemDialog';

// Utilitário para verificar pendências documentais obrigatórias
export const getMissingDriverDocs = (d: DriverProfile): string[] => {
  const missing: string[] = [];
  if (!d.cnhUrl && !d.cnhNumber) missing.push('Foto da CNH (Habilitação)');
  if (!d.crlvUrl && !d.vehiclePlate) missing.push('Foto do CRLV (Doc. do Veículo)');
  if (!d.selfieUrl) missing.push('Selfie de Identificação com CNH');
  if (!d.cpf || d.cpf.replace(/\D/g, '').length < 11) missing.push('CPF Válido');
  if (!d.phone) missing.push('Telefone de Contato');
  if (!d.vehicleBrand || !d.vehicleModel) missing.push('Marca/Modelo do Veículo');
  if (!d.vehiclePlate) missing.push('Placa do Veículo');
  return missing;
};

interface AdminDashboardProps {
  rides: DbRide[];
  onOpenDbConfig: () => void;
  dbConnected: boolean;
  onReloadRides?: () => void;
  onLogout?: () => void;
  theme?: 'dark' | 'light';
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({ 
  rides, 
  onOpenDbConfig, 
  dbConnected,
  onReloadRides,
  onLogout: _onLogout,
  theme = 'dark'
}) => {
  void _onLogout;
  const { showAlert, showConfirm, showToast } = useSystemDialog();
  const [activeSubTab, setActiveSubTab] = useState<'overview' | 'drivers' | 'clients' | 'rides' | 'reports' | 'ratings' | 'settings'>('overview');
  const [drivers, setDrivers] = useState<DriverProfile[]>([]);
  const [clients, setClients] = useState<ClientProfile[]>([]);
  const [reports, setReports] = useState<RideReport[]>([]);
  const [ratingsList, setRatingsList] = useState<DbRating[]>([]);
  const [ratingScoreFilter, setRatingScoreFilter] = useState<'all' | 'low' | 'high'>('all');
  const [ratingSearch, setRatingSearch] = useState<string>('');
  const [reportFilter, setReportFilter] = useState<'all' | 'pending' | 'in_review' | 'resolved'>('all');
  const [reportSearch, setReportSearch] = useState('');
  const [editingReportNoteId, setEditingReportNoteId] = useState<string | null>(null);
  const [tempReportNote, setTempReportNote] = useState<string>('');
  const [isLoading, setIsLoading] = useState(false);
  const [driverFilter, setDriverFilter] = useState<'all' | 'online' | 'offline' | 'under_review' | 'approved' | 'rejected' | 'pending_docs'>('all');
  const [previewDoc, setPreviewDoc] = useState<{ title: string; url: string } | null>(null);
  const [driverToDelete, setDriverToDelete] = useState<DriverProfile | null>(null);
  const [isDeletingDriver, setIsDeletingDriver] = useState(false);

  // Controle de expansão/recolhimento dos cards de motorista (Accordion)
  const [expandedDriverIds, setExpandedDriverIds] = useState<Record<string, boolean>>({});
  const toggleDriverExpand = (driverId: string) => {
    setExpandedDriverIds(prev => ({
      ...prev,
      [driverId]: !prev[driverId]
    }));
  };

  // Controle de expansão/recolhimento dos cards de clientes (Accordion)
  const [expandedClientIds, setExpandedClientIds] = useState<Record<string, boolean>>({});
  const toggleClientExpand = (clientId: string) => {
    setExpandedClientIds(prev => ({
      ...prev,
      [clientId]: !prev[clientId]
    }));
  };

  // Estados para Edição Cadastral de Motoristas pelo Admin
  const [editingDriver, setEditingDriver] = useState<DriverProfile | null>(null);
  const [editDriverForm, setEditDriverForm] = useState<{
    fullName: string;
    cpf: string;
    phone: string;
    cnhNumber: string;
    cnhCategory: string;
    vehicleBrand: string;
    vehicleModel: string;
    vehicleYear: string;
    vehiclePlate: string;
    vehicleColor: string;
    verificationStatus: DriverVerificationStatus;
  }>({
    fullName: '',
    cpf: '',
    phone: '',
    cnhNumber: '',
    cnhCategory: 'B',
    vehicleBrand: '',
    vehicleModel: '',
    vehicleYear: '',
    vehiclePlate: '',
    vehicleColor: '',
    verificationStatus: 'approved'
  });
  const [isSavingDriverEdit, setIsSavingDriverEdit] = useState(false);

  // Estados para Edição Cadastral de Passageiros pelo Admin
  const [editingClient, setEditingClient] = useState<ClientProfile | null>(null);
  const [editClientForm, setEditClientForm] = useState<{
    fullName: string;
    cpf: string;
    phone: string;
    cep: string;
    street: string;
    number: string;
    complement: string;
    neighborhood: string;
    city: string;
    state: string;
  }>({
    fullName: '',
    cpf: '',
    phone: '',
    cep: '',
    street: '',
    number: '',
    complement: '',
    neighborhood: '',
    city: '',
    state: ''
  });
  const [isSavingClientEdit, setIsSavingClientEdit] = useState(false);
  const [isLoadingClientCep, setIsLoadingClientCep] = useState(false);
  const clientNumberInputRef = useRef<HTMLInputElement>(null);

  // Estados para Exclusão e Gerenciamento de Passageiros pelo Admin
  const [clientToDelete, setClientToDelete] = useState<ClientProfile | null>(null);
  const [clientDeleteMode, setClientDeleteMode] = useState<'partial' | 'definitive'>('partial');
  const [isDeletingClient, setIsDeletingClient] = useState(false);
  const [clientTabFilter, setClientTabFilter] = useState<'active' | 'hidden'>('active');
  const [clientSearchQuery, setClientSearchQuery] = useState('');

  // Filtros de Data para Auditoria de Corridas (Padrão: Esta semana)
  const [rideDateFilter, setRideDateFilter] = useState<'all' | 'today' | 'week' | '15days' | '30days' | 'custom'>('week');
  const [rideCustomDate, setRideCustomDate] = useState<string>('');

  // Configurações Globais do Sistema
  const [systemSettings, setSystemSettings] = useState<SystemSettings>(getSystemSettings);
  const [isSavingSettings, setIsSavingSettings] = useState(false);
  const [testPushStatus, setTestPushStatus] = useState<string | null>(null);
  const [saveSuccessNotice, setSaveSuccessNotice] = useState(false);
  const [pushDiagnostic, setPushDiagnostic] = useState<PushTestResult | null>(null);

  // Estados para Device Tokens e Dispositivos Conectados
  const [recentTokens, setRecentTokens] = useState<DeviceTokenRecord[]>([]);
  const [isLoadingTokens, setIsLoadingTokens] = useState(false);
  const [copiedTokenId, setCopiedTokenId] = useState<string | null>(null);

  // Estados para Disparo Manual de Notificações
  const [manualTarget, setManualTarget] = useState<'all' | 'drivers' | 'clients' | string>('all');
  const [manualTitle, setManualTitle] = useState('DriveHora: Aviso da Central');
  const [manualBody, setManualBody] = useState('');
  const [manualSound, setManualSound] = useState<'new_ride_a' | 'accepted_a' | 'finished_a' | 'time_alert'>('new_ride_a');
  const [isSendingManual, setIsSendingManual] = useState(false);
  const [manualSendResult, setManualSendResult] = useState<{ success: boolean; message: string; count?: number } | null>(null);

  const loadRecentTokens = async () => {
    setIsLoadingTokens(true);
    try {
      const list = await dbGetRecentDeviceTokens();
      setRecentTokens(list);
    } catch (e) {
      console.warn('Erro ao carregar lista de tokens:', e);
    } finally {
      setIsLoadingTokens(false);
    }
  };

  const handleSaveAllSettings = async () => {
    setIsSavingSettings(true);
    await saveSystemSettings(systemSettings);
    setIsSavingSettings(false);
    setSaveSuccessNotice(true);
    setTimeout(() => setSaveSuccessNotice(false), 4000);
  };

  // Teste de Conexão com o Gateway de Pagamentos
  const [isTestingGateway, setIsTestingGateway] = useState(false);
  const [gatewayHealthResult, setGatewayHealthResult] = useState<GatewayHealthResult | null>(null);

  const handleTestGateway = async () => {
    setIsTestingGateway(true);
    try {
      const res = await testGatewayConnection({
        activeGateway: systemSettings.paymentGateway.activeGateway,
        environment: systemSettings.paymentGateway.environment,
        secretKey: systemSettings.paymentGateway.secretKey,
        publicKey: systemSettings.paymentGateway.publicKey
      });
      setGatewayHealthResult(res);
      if (res.operational) {
        await saveSystemSettings(systemSettings);
        showToast(`${res.message} Configurações salvas e ativadas!`, 'success');
      } else {
        showToast(res.message, 'error');
      }
    } finally {
      setIsTestingGateway(false);
    }
  };

  const [isRegisteringDevice, setIsRegisteringDevice] = useState(false);

  // Registro Manual Imediato do Aparelho Atual no banco de dados com Diagnóstico Completo
  const handleRegisterCurrentDevice = async () => {
    setIsRegisteringDevice(true);
    try {
      const detailed = await requestWebPushTokenDetailed(systemSettings.firebase.vapidKey);
      if (detailed.success && detailed.token) {
        await dbSaveUserDeviceToken(
          'admin_device_' + Date.now(),
          detailed.token,
          'admin',
          'Admin (Aparelho Atual)',
          'admin@drivehora.app'
        );
        await loadRecentTokens();
        showToast('Aparelho registrado com sucesso no Hub de Tokens do banco de dados!', 'success');
        showAlert(
          `Excelente! O Token FCM deste aparelho foi gerado e salvo no banco de dados com sucesso:\n\n${detailed.token.substring(0, 32)}...\n\nO aparelho agora receberá notificações push mesmo com o aplicativo fechado.`,
          'success',
          'Aparelho Registrado com Sucesso'
        );
      } else {
        showAlert(
          `Não foi possível registrar o token deste aparelho.\n\nDetalhes do Diagnóstico:\n• Permissão no Navegador: ${detailed.permission}\n• Erro Reportado: ${detailed.error || 'Nenhum token retornado pelo Firebase'}\n\nDica: Se você estiver no Chrome ou Safari, certifique-se de que não está em aba anônima e que as notificações estão em "Permitir".`,
          'warning',
          'Diagnóstico de Conexão'
        );
      }
    } catch (e: any) {
      showAlert(`Erro inesperado ao registrar aparelho: ${e?.message || e}`, 'error');
    } finally {
      setIsRegisteringDevice(false);
    }
  };

  // Teste Real e Diagnóstico Completo de Notificação Push FCM no Navegador
  const handleTestFirebasePush = async () => {
    setTestPushStatus('sending');
    setPushDiagnostic(null);
    try {
      const result = await testLocalPushNotification(systemSettings.firebase.vapidKey);
      setPushDiagnostic(result);

      if (result.success) {
        setTestPushStatus('success');

        // Se o navegador gerou token FCM, registra automaticamente na lista de tokens
        if (result.token) {
          await dbSaveUserDeviceToken(
            'admin_master',
            result.token,
            'admin',
            'Painel Administrador (Navegador Atual)',
            'admin@drivehora.app'
          );
          await loadRecentTokens();
          showToast('Notificação de teste exibida e Token FCM registrado com sucesso!', 'success');
        } else {
          showToast('Notificação local exibida! Mas o token FCM em segundo plano ainda não foi gerado.', 'warning');
          if (result.tokenError) {
            showAlert(
              `A notificação nativa apareceu na sua tela, mas a geração do Token FCM para entrega com o app FECHADO falhou:\n\n${result.tokenError}\n\nVerifique se o navegador está autorizado a receber Web Push em segundo plano.`,
              'warning',
              'Diagnóstico de Notificação em Background'
            );
          }
        }
      } else {
        setTestPushStatus('error');
        showAlert(result.error || 'Falha ao disparar teste de notificação.', 'error', 'Diagnóstico de Notificações');
      }
    } catch (err: any) {
      setTestPushStatus('error');
      setPushDiagnostic({
        success: false,
        permission: (typeof window !== 'undefined' && 'Notification' in window) ? Notification.permission : 'unsupported',
        error: err?.message || 'Erro inesperado durante o teste.'
      });
    }
  };

  // Disparo Manual de Notificações para Usuários Selecionados
  const handleSendManualNotification = async () => {
    if (!manualTitle.trim() || !manualBody.trim()) {
      showAlert('Por favor, informe o título e o conteúdo da mensagem antes de disparar.', 'warning', 'Campos Obrigatórios');
      return;
    }

    setIsSendingManual(true);
    setManualSendResult(null);
    try {
      const res = await dbSendManualNotification({
        target: manualTarget,
        title: manualTitle.trim(),
        body: manualBody.trim(),
        sound: manualSound,
        sentBy: 'Administrador'
      });

      setManualSendResult({ success: res.success, message: res.message, count: res.sentCount });

      if (res.success) {
        showToast(res.message, 'success');
        setManualBody('');
      } else {
        showAlert(res.message, 'error', 'Falha no Disparo');
      }
    } catch (err: any) {
      showAlert(`Erro: ${err?.message || 'Falha no envio'}`, 'error');
    } finally {
      setIsSendingManual(false);
    }
  };


  const loadAdminData = async () => {
    const [driverList, clientList, reportsList, ratingsData] = await Promise.all([
      dbGetAllDrivers(),
      dbGetAllClients(),
      dbGetRideReports(),
      dbGetRatings()
    ]);
    setDrivers(driverList);
    setClients(clientList);
    setReports(reportsList);
    setRatingsList(ratingsData);
  };

  useEffect(() => {
    setIsLoading(true);
    loadAdminData().finally(() => setIsLoading(false));
    loadRecentTokens();
    fetchSystemSettingsFromDb().then(dbSettings => {
      setSystemSettings(dbSettings);
    });

    const sb = getDb();
    let channel: any = null;
    if (sb) {
      channel = sb
        .channel('public:admin_realtime')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, () => loadAdminData())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'clients' }, () => loadAdminData())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'drivers' }, () => loadAdminData())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'ratings' }, () => loadAdminData())
        .subscribe();
    }

    const interval = setInterval(() => {
      loadAdminData();
    }, 3500);

    return () => {
      clearInterval(interval);
      if (channel && sb) sb.removeChannel(channel);
    };
  }, []);

  const handleUpdateStatus = async (driver: DriverProfile, status: DriverVerificationStatus) => {
    if (status === 'approved') {
      const missing = getMissingDriverDocs(driver);
      if (missing.length > 0) {
        showAlert(
          `Não é possível aprovar este motorista pois existem documentos/dados obrigatórios pendentes:\n\n• ${missing.join('\n• ')}\n\nO motorista precisa enviar todas as fotos e dados antes da liberação.`,
          'warning',
          'Aprovação Bloqueada'
        );
        return;
      }
    }

    const res = await dbAdminUpdateDriverStatus(driver.id, status);
    if (res.success) {
      setDrivers(prev => prev.map(d => (d.id === driver.id || d.userId === driver.userId) ? { ...d, verificationStatus: status } : d));
      if (status === 'approved') {
        showToast(`Motorista "${driver.driverName || driver.vehicleModel}" aprovado com sucesso!`, 'success');
      } else if (status === 'rejected') {
        showToast(`Motorista "${driver.driverName || driver.vehicleModel}" reprovado.`, 'warning');
      } else if (status === 'under_review') {
        showToast(`Motorista "${driver.driverName || driver.vehicleModel}" colocado em análise.`, 'info');
      }
    } else {
      showAlert(`Erro ao atualizar status: ${res.error || 'Falha de comunicação com o banco'}`, 'error', 'Erro');
    }
  };

  const handleDeleteDriverConfirm = async () => {
    if (!driverToDelete) return;
    setIsDeletingDriver(true);
    const res = await dbAdminDeleteDriver(driverToDelete.id, driverToDelete.userId);
    setIsDeletingDriver(false);
    if (res.success) {
      setDrivers(prev => prev.filter(d => d.id !== driverToDelete.id && d.userId !== driverToDelete.userId));
      showToast(`Motorista "${driverToDelete.driverName || driverToDelete.fullName || 'Parceiro'}" foi excluído com sucesso!`, 'success');
      setDriverToDelete(null);
    } else {
      showAlert(`Erro ao excluir motorista: ${res.error || 'Falha de comunicação com o banco'}`, 'error', 'Erro');
    }
  };

  // Alternar modo Online/Offline do Motorista pelo Administrador (Controle Emergencial Remoto)
  const handleAdminToggleDriverOnline = async (driver: DriverProfile, newOnlineStatus: boolean) => {
    const driverTargetId = driver.userId || driver.id;
    const driverName = driver.driverName || driver.fullName || 'Motorista';

    if (newOnlineStatus && driver.verificationStatus !== 'approved') {
      showAlert(
        `O motorista "${driverName}" não pode ser colocado em modo ONLINE porque o cadastro dele ainda não foi aprovado pela administração.`,
        'warning',
        'Cadastro Pendente de Aprovação'
      );
      return;
    }

    const actionText = newOnlineStatus ? 'Conectar (ONLINE)' : 'Desconectar (OFFLINE)';
    const reasonPrompt = newOnlineStatus
      ? `Deseja colocar o motorista "${driverName}" em modo ONLINE remotamente?\n\nEle passará a aparecer disponível no mapa de passageiros para receber solicitações de corridas.`
      : `Deseja DESCONECTAR o motorista "${driverName}" do modo online remotamente?\n\nO aplicativo do motorista será colocado em modo OFFLINE imediatamente (útil em caso de perda/furto de celular, suporte emergencial ou segurança).`;

    showConfirm(
      reasonPrompt,
      async () => {
        // Atualização otimista na interface do admin
        setDrivers(prev => prev.map(d => {
          if ((d.userId && d.userId === driverTargetId) || d.id === driverTargetId) {
            return { ...d, isOnline: newOnlineStatus };
          }
          return d;
        }));

        const res = await dbAdminToggleDriverOnline(driverTargetId, newOnlineStatus);
        if (res.success) {
          showToast(
            `Motorista "${driverName}" foi colocado em modo ${newOnlineStatus ? 'ONLINE' : 'OFFLINE'} com sucesso.`,
            newOnlineStatus ? 'success' : 'info'
          );
          loadAdminData();
        } else {
          showAlert(`Erro ao alterar status do motorista: ${res.error || 'Falha de comunicação'}`, 'error', 'Erro');
          loadAdminData();
        }
      },
      undefined,
      {
        title: `${actionText} Motorista Remotamente`,
        confirmLabel: newOnlineStatus ? 'Sim, Conectar' : 'Sim, Desconectar',
        cancelLabel: 'Cancelar',
        type: newOnlineStatus ? 'info' : 'warning'
      }
    );
  };

  // Handlers para Edição Cadastral de Motoristas
  const handleOpenEditDriver = (d: DriverProfile) => {
    setEditingDriver(d);
    setEditDriverForm({
      fullName: d.fullName || d.driverName || '',
      cpf: formatCpf(d.cpf || ''),
      phone: formatPhone(d.phone || ''),
      cnhNumber: d.cnhNumber || '',
      cnhCategory: d.cnhCategory || 'B',
      vehicleBrand: d.vehicleBrand || '',
      vehicleModel: d.vehicleModel || '',
      vehicleYear: d.vehicleYear || '',
      vehiclePlate: formatPlate(d.vehiclePlate || ''),
      vehicleColor: d.vehicleColor || '',
      verificationStatus: d.verificationStatus || 'approved'
    });
  };

  const handleSaveDriverEdit = async () => {
    if (!editingDriver) return;
    setIsSavingDriverEdit(true);
    const res = await dbAdminUpdateDriverProfile({
      id: editingDriver.id,
      userId: editingDriver.userId,
      fullName: editDriverForm.fullName.trim(),
      driverName: editDriverForm.fullName.trim(),
      cpf: editDriverForm.cpf.replace(/\D/g, ''),
      phone: editDriverForm.phone.replace(/\D/g, ''),
      cnhNumber: editDriverForm.cnhNumber.trim(),
      cnhCategory: editDriverForm.cnhCategory,
      vehicleBrand: editDriverForm.vehicleBrand.trim(),
      vehicleModel: editDriverForm.vehicleModel.trim(),
      vehicleYear: editDriverForm.vehicleYear.trim(),
      vehiclePlate: editDriverForm.vehiclePlate.trim().toUpperCase(),
      vehicleColor: editDriverForm.vehicleColor.trim(),
      verificationStatus: editDriverForm.verificationStatus
    });
    setIsSavingDriverEdit(false);
    if (res.success) {
      showToast('Dados do motorista atualizados e sincronizados em todo o sistema!', 'success');
      setEditingDriver(null);
      await loadAdminData();
    } else {
      showAlert(`Erro ao salvar motorista: ${res.error}`, 'error');
    }
  };

  // Handlers para Edição Cadastral de Clientes/Passageiros
  const handleOpenEditClient = (c: ClientProfile) => {
    setEditingClient(c);
    setEditClientForm({
      fullName: c.fullName || '',
      cpf: formatCpf(c.cpf || ''),
      phone: formatPhone(c.phone || ''),
      cep: formatCep(c.cep || ''),
      street: c.street || '',
      number: c.number || '',
      complement: c.complement || '',
      neighborhood: c.neighborhood || '',
      city: c.city || '',
      state: c.state || ''
    });
  };

  const handleAdminClientCepChange = async (value: string) => {
    const formatted = formatCep(value);
    setEditClientForm(prev => ({ ...prev, cep: formatted }));

    const clean = formatted.replace(/\D/g, '');
    if (clean.length === 8) {
      setIsLoadingClientCep(true);
      const result = await fetchAddressByCep(clean);
      setIsLoadingClientCep(false);
      if (result) {
        setEditClientForm(prev => ({
          ...prev,
          street: result.logradouro || prev.street,
          neighborhood: result.bairro || prev.neighborhood,
          city: result.localidade || prev.city,
          state: result.uf || prev.state
        }));
        setTimeout(() => {
          clientNumberInputRef.current?.focus();
        }, 80);
      }
    }
  };

  const handleSaveClientEdit = async () => {
    if (!editingClient) return;
    setIsSavingClientEdit(true);
    const res = await dbAdminUpdateClientProfile({
      id: editingClient.id,
      userId: editingClient.userId,
      fullName: editClientForm.fullName.trim(),
      cpf: editClientForm.cpf.replace(/\D/g, ''),
      phone: editClientForm.phone.replace(/\D/g, ''),
      cep: editClientForm.cep.replace(/\D/g, ''),
      street: editClientForm.street.trim(),
      number: editClientForm.number.trim(),
      complement: editClientForm.complement.trim(),
      neighborhood: editClientForm.neighborhood.trim(),
      city: editClientForm.city.trim(),
      state: editClientForm.state.trim().toUpperCase()
    });
    setIsSavingClientEdit(false);
    if (res.success) {
      showToast('Dados do passageiro atualizados e sincronizados em todo o sistema!', 'success');
      setEditingClient(null);
      await loadAdminData();
    } else {
      showAlert(`Erro ao salvar passageiro: ${res.error}`, 'error');
    }
  };

  // Handlers para Exclusão e Restauração de Clientes/Passageiros
  const handleDeleteClientConfirm = async () => {
    if (!clientToDelete) return;
    setIsDeletingClient(true);
    const res = await dbAdminDeleteClient(clientToDelete.id, clientToDelete.userId, clientDeleteMode);
    setIsDeletingClient(false);

    if (res.success) {
      if (clientDeleteMode === 'partial') {
        showToast(`Passageiro "${clientToDelete.fullName || 'Passageiro'}" ocultado da lista. As corridas e faturamento permanecem preservados no sistema!`, 'info');
      } else {
        showToast(`Passageiro "${clientToDelete.fullName || 'Passageiro'}" e todas as suas informações foram excluídos definitivamente do sistema!`, 'warning');
        if (onReloadRides) onReloadRides();
      }
      setClientToDelete(null);
      if (editingClient && editingClient.id === clientToDelete.id) {
        setEditingClient(null);
      }
      await loadAdminData();
    } else {
      showAlert(`Erro ao processar exclusão: ${res.error || 'Falha de comunicação'}`, 'error');
    }
  };

  const handleRestoreClient = async (c: ClientProfile) => {
    const res = await dbAdminRestoreClient(c.id, c.userId);
    if (res.success) {
      showToast(`Passageiro "${c.fullName || 'Passageiro'}" reativado na lista principal com sucesso!`, 'success');
      await loadAdminData();
    } else {
      showAlert(`Erro ao reativar passageiro: ${res.error}`, 'error');
    }
  };

  // Cálculos de métricas
  const finishedRides = rides.filter(r => r.status === 'finished');
  const totalVolume = finishedRides.reduce((acc, r) => acc + (r.total || 0), 0);
  const totalPlatformRevenue = finishedRides.reduce((acc, r) => acc + (r.commission || 0), 0);
  const totalDriverPayout = finishedRides.reduce((acc, r) => acc + (r.driverNet || 0), 0);
  const onlineDrivers = drivers.filter(d => d.isOnline);
  const offlineDrivers = drivers.filter(d => !d.isOnline);
  const pendingDrivers = drivers.filter(d => d.verificationStatus === 'under_review' || d.verificationStatus === 'pending_docs');
  const approvedDrivers = drivers.filter(d => d.verificationStatus === 'approved');

  const filteredDrivers = drivers.filter(d => {
    if (driverFilter === 'all') return true;
    if (driverFilter === 'online') return d.isOnline;
    if (driverFilter === 'offline') return !d.isOnline;
    return d.verificationStatus === driverFilter;
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      
      {/* Banner de Boas-Vindas do Admin */}
      <div style={{
        background: theme === 'light' 
          ? 'rgba(11, 22, 40, 0.08)' 
          : 'rgba(11, 22, 40, 0.2)',
        border: theme === 'light' ? '1px solid #CBD5E1' : '1px solid rgba(11, 22, 40, 0.3)',
        borderRadius: '6px',
        padding: '20px 24px',
        display: 'flex',
        alignItems: 'center',
        gap: '16px'
      }}>
        <div style={{
          background: 'var(--primary-gradient)',
          width: '48px',
          height: '48px',
          minWidth: '48px',
          borderRadius: '6px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: '#fff',
          boxShadow: '0 6px 20px rgba(11, 22, 40, 0.35)'
        }}>
          <ShieldCheck size={28} />
        </div>
        <div>
          <h2 style={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>
            Painel Geral de Administração
          </h2>
          <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginTop: '4px', margin: 0 }}>
            Gestão central de motoristas, clientes, aprovação de documentos e faturamento
          </p>
        </div>
      </div>

      {/* Navegação de Sub-Abas do Admin (Mobile Friendly com Scroll Lateral Suave) */}
      <div className="nav-scrollable admin-subnav-desktop" style={{
        background: undefined,
        padding: '6px',
        borderRadius: '6px',
        border: '1px solid var(--border-subtle)',
        width: '100%',
        maxWidth: '100%',
        boxSizing: 'border-box'
      }}>
        <button
          onClick={() => setActiveSubTab('overview')}
          style={{
            padding: '8px 16px',
            borderRadius: '4px',
            border: 'none',
            cursor: 'pointer',
            fontWeight: 700,
            fontSize: '0.85rem',
            background: activeSubTab === 'overview' ? 'var(--primary-gradient)' : 'transparent',
            color: activeSubTab === 'overview' ? '#fff' : 'var(--text-secondary)'
          }}
        >
          Visão Geral
        </button>

        <button
          onClick={() => setActiveSubTab('drivers')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            padding: '8px 16px',
            borderRadius: '4px',
            border: 'none',
            cursor: 'pointer',
            fontWeight: 700,
            fontSize: '0.85rem',
            background: activeSubTab === 'drivers' ? 'var(--secondary-gradient)' : 'transparent',
            color: activeSubTab === 'drivers' ? '#fff' : 'var(--text-secondary)'
          }}
        >
          <span>Motoristas ({drivers.length})</span>
          {pendingDrivers.length > 0 && (
            <span style={{ background: '#058560', color: '#000', fontSize: '0.7rem', padding: '1px 6px', borderRadius: '4px' }}>
              {pendingDrivers.length} pendentes
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveSubTab('clients')}
          style={{
            padding: '8px 16px',
            borderRadius: '4px',
            border: 'none',
            cursor: 'pointer',
            fontWeight: 700,
            fontSize: '0.85rem',
            background: activeSubTab === 'clients' ? 'var(--primary-gradient)' : 'transparent',
            color: activeSubTab === 'clients' ? '#fff' : 'var(--text-secondary)'
          }}
        >
          Clientes ({clients.length})
        </button>

        <button
          onClick={() => setActiveSubTab('rides')}
          style={{
            padding: '8px 16px',
            borderRadius: '4px',
            border: 'none',
            cursor: 'pointer',
            fontWeight: 700,
            fontSize: '0.85rem',
            background: activeSubTab === 'rides' ? 'var(--primary-gradient)' : 'transparent',
            color: activeSubTab === 'rides' ? '#fff' : 'var(--text-secondary)'
          }}
        >
          Corridas ({rides.length})
        </button>

        <button
          onClick={() => setActiveSubTab('reports')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            padding: '8px 16px',
            borderRadius: '4px',
            border: 'none',
            cursor: 'pointer',
            fontWeight: 700,
            fontSize: '0.85rem',
            background: activeSubTab === 'reports' ? '#B3261E' : 'transparent',
            color: activeSubTab === 'reports' ? '#fff' : '#f87171'
          }}
        >
          <AlertTriangle size={15} />
          <span>Ocorrências ({reports.length})</span>
          {reports.filter(r => r.status === 'pending').length > 0 && (
            <span style={{ background: '#B3261E', color: '#fff', fontSize: '0.7rem', padding: '1px 6px', borderRadius: '4px', fontWeight: 800 }}>
              {reports.filter(r => r.status === 'pending').length} pendente{reports.filter(r => r.status === 'pending').length > 1 ? 's' : ''}
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveSubTab('ratings')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            padding: '8px 16px',
            borderRadius: '4px',
            border: 'none',
            cursor: 'pointer',
            fontWeight: 700,
            fontSize: '0.85rem',
            background: activeSubTab === 'ratings' ? '#058560' : 'transparent',
            color: activeSubTab === 'ratings' ? '#000' : '#058560'
          }}
        >
          <Star size={15} />
          <span>Avaliações ({ratingsList.length})</span>
          {ratingsList.filter(r => r.score <= 3).length > 0 && (
            <span style={{ background: '#B3261E', color: '#fff', fontSize: '0.7rem', padding: '1px 6px', borderRadius: '4px', fontWeight: 800 }}>
              {ratingsList.filter(r => r.score <= 3).length} baixa{ratingsList.filter(r => r.score <= 3).length > 1 ? 's' : ''}
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveSubTab('settings')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            padding: '8px 16px',
            borderRadius: '4px',
            border: 'none',
            cursor: 'pointer',
            fontWeight: 700,
            fontSize: '0.85rem',
            background: activeSubTab === 'settings' ? '#058560' : 'transparent',
            color: activeSubTab === 'settings' ? '#000' : '#058560'
          }}
        >
          <Settings size={15} />
          <span>Configurações do Sistema</span>
        </button>
      </div>

      {/* SUB-ABA 1: VISÃO GERAL / MÉTRICAS */}
      {activeSubTab === 'overview' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          
          {/* Grid de 4 Cards de Métricas */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '16px' }}>
            
            {/* Faturamento da Plataforma (15%) */}
            <div className="glass-panel" style={{ padding: '20px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Receita da Plataforma (15%)</span>
                <div style={{ background: 'rgba(11, 22, 40, 0.2)', padding: '6px', borderRadius: '4px', color: '#55607A' }}>
                  <TrendingUp size={18} />
                </div>
              </div>
              <div style={{ fontSize: '1.6rem', fontWeight: 800, color: '#55607A', marginTop: '10px' }}>
                {formatCurrency(totalPlatformRevenue)}
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                Volume total: {formatCurrency(totalVolume)}
              </div>
            </div>

            {/* Repasse aos Motoristas (85%) */}
            <div className="glass-panel" style={{ padding: '20px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Repasse aos Motoristas (85%)</span>
                <div style={{ background: 'rgba(6,162,115, 0.2)', padding: '6px', borderRadius: '4px', color: '#058560' }}>
                  <DollarSign size={18} />
                </div>
              </div>
              <div style={{ fontSize: '1.6rem', fontWeight: 800, color: '#058560', marginTop: '10px' }}>
                {formatCurrency(totalDriverPayout)}
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                {finishedRides.length} viagens pagas
              </div>
            </div>

            {/* Motoristas Cadastrados */}
            <div className="glass-panel" style={{ padding: '20px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Motoristas Cadastrados</span>
                <div style={{ background: 'rgba(217,119,6, 0.2)', padding: '6px', borderRadius: '4px', color: '#058560' }}>
                  <Car size={18} />
                </div>
              </div>
              <div className="admin-stat-num">
                {drivers.length}
              </div>
              <div style={{ fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: '8px', marginTop: '4px', flexWrap: 'wrap' }}>
                <span style={{ color: '#058560' }}>{approvedDrivers.length} aptos</span>
                <span style={{ color: 'var(--text-muted)' }}>•</span>
                <span style={{
                  color: onlineDrivers.length > 0 ? '#058560' : '#8A94A8',
                  fontWeight: 700,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px'
                }}>
                  <span style={{
                    width: '6px',
                    height: '6px',
                    borderRadius: '50%',
                    background: onlineDrivers.length > 0 ? '#058560' : '#6B7690',
                    boxShadow: onlineDrivers.length > 0 ? '0 0 6px #058560' : undefined
                  }} className={onlineDrivers.length > 0 ? 'animate-pulse' : ''} />
                  {onlineDrivers.length} online agora
                </span>
              </div>
            </div>

            {/* Passageiros / Clientes */}
            <div className="glass-panel" style={{ padding: '20px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Passageiros / Clientes</span>
                <div style={{ background: 'rgba(30,58,95, 0.2)', padding: '6px', borderRadius: '4px', color: '#1E3A5F' }}>
                  <Users size={18} />
                </div>
              </div>
              <div className="admin-stat-num">
                {clients.length}
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                {rides.length} chamados registrados
              </div>
            </div>

          </div>

          {/* Chamadas Recentes em Tempo Real */}
          <div className="glass-panel" style={{ padding: '24px' }}>
            <h3 style={{ fontSize: '1.1rem', fontWeight: 700, marginBottom: '16px' }}>Últimas Corridas no Sistema</h3>
            {rides.length === 0 ? (
              <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>Nenhuma corrida realizada até o momento.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {rides.slice(0, 5).map(r => (
                  <div key={r.id} className="ride-history-card" style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '12px 16px',
                    borderRadius: '6px'
                  }}>
                    <div>
                      <strong className="ride-title-text" style={{ fontSize: '0.9rem', display: 'block' }}>{r.origin} → {r.destination}</strong>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
                        Passageiro: <strong>{r.clientName || r.clientId}</strong> • {r.hours} horas
                      </div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <div className="ride-price-text" style={{ fontWeight: 700 }}>{formatCurrency(r.total)}</div>
                      <span style={{
                        fontSize: '0.7rem',
                        textTransform: 'uppercase',
                        fontWeight: 700,
                        color: r.status === 'finished' ? '#058560' : r.status === 'in_progress' ? '#1E3A5F' : '#058560'
                      }}>
                        {r.status === 'finished' ? 'CONCLUÍDA' : r.status === 'in_progress' ? 'EM ANDAMENTO' : r.status === 'accepted' ? 'CONFIRMADA' : r.status === 'searching' ? 'BUSCANDO' : 'CANCELADA'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUB-ABA 2: GERENCIAMENTO DE MOTORISTAS & APROVAÇÃO */}
      {activeSubTab === 'drivers' && (
        <div className="glass-panel" style={{ padding: '24px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', flexWrap: 'wrap', gap: '12px' }}>
            <div>
              <h3 style={{ fontSize: '1.2rem', fontWeight: 700 }}>Motoristas Parceiros</h3>
              <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Valide e aprove a CNH e veículos para liberar atendimento</p>
            </div>

            {/* Filtros */}
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              {[
                { key: 'all', label: `Todos (${drivers.length})` },
                { key: 'online', label: `Online Agora (${onlineDrivers.length})` },
                { key: 'offline', label: `Offline (${offlineDrivers.length})` },
                { key: 'under_review', label: `Em Análise ⏳ (${pendingDrivers.length})` },
                { key: 'approved', label: `Aprovados (${approvedDrivers.length})` },
                { key: 'rejected', label: 'Reprovados' },
                { key: 'pending_docs', label: 'Sem Documentos' }
              ].map(f => (
                <button
                  key={f.key}
                  onClick={() => setDriverFilter(f.key as any)}
                  className={`filter-pill-btn ${driverFilter === f.key ? 'active' : ''}`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {filteredDrivers.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '40px 20px', color: 'var(--text-muted)' }}>
              Nenhum motorista encontrado com o filtro selecionado.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              {filteredDrivers.map(d => {
                const missingDocs = getMissingDriverDocs(d);
                const isReadyToApprove = missingDocs.length === 0;
                const isExpanded = !!expandedDriverIds[d.id];

                return (
                  <div key={d.id} className="glass-card" style={{
                    padding: '16px 20px',
                    borderRadius: '6px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: isExpanded ? '16px' : '10px',
                    boxShadow: theme === 'light' ? '0 4px 16px rgba(0, 0, 0, 0.06)' : '0 4px 16px rgba(0, 0, 0, 0.25)',
                    border: isExpanded 
                      ? (theme === 'light' ? '1px solid #0B1628' : '1px solid rgba(11, 22, 40, 0.5)')
                      : (theme === 'light' ? '1px solid #E2E8F0' : '1px solid var(--border-subtle)'),
                    transition: 'all 0.2s ease-in-out'
                  }}>
                    {/* CABEÇALHO PRINCIPAL DO CARD (Enxuto, com dados essenciais e botão de expandir) */}
                    <div style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: '12px'
                    }}>
                      <div style={{ flex: '1 1 280px', minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                          <strong style={{ fontSize: '1.05rem', color: 'var(--text-primary)' }}>
                            {d.driverName || (d.vehicleBrand ? `${d.vehicleBrand} ${d.vehicleModel}` : 'Motorista Parceiro')}
                          </strong>

                          {d.vehicleBrand && (
                            <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                              ({d.vehicleBrand} {d.vehicleModel} {d.vehicleYear ? `- ${d.vehicleYear}` : ''})
                            </span>
                          )}

                          {d.vehiclePlate && (
                            <span style={{
                              fontSize: '0.75rem',
                              padding: '2px 8px',
                              borderRadius: '4px',
                              background: theme === 'light' ? '#EAF0F7' : 'rgba(255, 255, 255, 0.08)',
                              border: theme === 'light' ? '1px solid #CBD5E1' : undefined,
                              fontWeight: 700,
                              color: theme === 'light' ? '#33415C' : '#8A94A8'
                            }}>
                              Placa: {formatPlate(d.vehiclePlate)}
                            </span>
                          )}

                          <span style={{
                            fontSize: '0.72rem',
                            padding: '2px 8px',
                            borderRadius: '4px',
                            fontWeight: 700,
                            background: d.verificationStatus === 'approved' 
                              ? 'rgba(62,142,90, 0.15)' 
                              : d.verificationStatus === 'under_review' 
                              ? 'rgba(185,134,0, 0.15)' 
                              : d.verificationStatus === 'rejected'
                              ? 'rgba(179,38,30, 0.25)'
                              : 'rgba(179,38,30, 0.15)',
                            color: d.verificationStatus === 'approved' 
                              ? '#058560' 
                              : d.verificationStatus === 'under_review' 
                              ? '#058560' 
                              : d.verificationStatus === 'rejected'
                              ? '#f87171'
                              : '#B3261E'
                          }}>
                            {d.verificationStatus === 'approved' 
                              ? 'Aprovado' 
                              : d.verificationStatus === 'under_review' 
                              ? 'Em Análise ⏳' 
                              : d.verificationStatus === 'rejected'
                              ? 'Reprovado'
                              : 'Pendente Docs'}
                          </span>

                          {/* Badge de Status Online em Tempo Real */}
                          {d.isOnline ? (
                            <span style={{
                              fontSize: '0.72rem',
                              padding: '2px 8px',
                              borderRadius: '4px',
                              fontWeight: 700,
                              background: 'rgba(6,162,115, 0.18)',
                              color: '#058560',
                              border: '1px solid rgba(62,142,90, 0.4)',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '5px'
                            }}>
                              <span style={{
                                width: '6px',
                                height: '6px',
                                borderRadius: '50%',
                                background: '#058560',
                                boxShadow: '0 0 6px #058560'
                              }} className="animate-pulse" />
                              ONLINE AGORA
                            </span>
                          ) : (
                            <span style={{
                              fontSize: '0.72rem',
                              padding: '2px 8px',
                              borderRadius: '4px',
                              fontWeight: 700,
                              background: theme === 'light' ? '#EAF0F7' : 'rgba(154,154,159, 0.12)',
                              color: '#6B7690',
                              border: theme === 'light' ? '1px solid #E2E8F0' : '1px solid rgba(154,154,159, 0.25)',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '5px'
                            }}>
                              <span style={{
                                width: '6px',
                                height: '6px',
                                borderRadius: '50%',
                                background: '#8A94A8'
                              }} />
                              OFFLINE
                            </span>
                          )}
                        </div>

                        {/* Linha Resumo Rápido */}
                        <div style={{ display: 'flex', gap: '10px', marginTop: '6px', fontSize: '0.78rem', color: 'var(--text-secondary)', flexWrap: 'wrap', alignItems: 'center' }}>
                          <span><IcStar size={14} style={{ verticalAlign: '-2px', flexShrink: 0 }} /> <strong>{d.rating || '5.0'}</strong></span>
                          <span>• <IcCar size={14} style={{ verticalAlign: '-2px', flexShrink: 0 }} /> <strong>{d.totalRides || 0}</strong> {d.totalRides === 1 ? 'corrida' : 'corridas'}</span>
                          {d.phone && (
                            <span>• <IcPhone size={14} style={{ verticalAlign: '-2px', flexShrink: 0 }} /> <strong style={{ color: 'var(--text-primary)' }}>{formatPhone(d.phone)}</strong></span>
                          )}
                        </div>
                      </div>

                      {/* Botões de Ação Rápida no Cabeçalho */}
                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                        {/* Botão de Controle Remoto Online/Offline */}
                        {d.isOnline ? (
                          <button
                            type="button"
                            onClick={() => handleAdminToggleDriverOnline(d, false)}
                            className="btn-outline"
                            title="Desconectar motorista remotamente"
                            style={{
                              padding: '6px 12px',
                              fontSize: '0.78rem',
                              color: '#B3261E',
                              borderColor: 'rgba(179,38,30, 0.4)',
                              background: 'rgba(179,38,30, 0.08)',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '5px',
                              borderRadius: '4px'
                            }}
                          >
                            <Power size={13} />
                            <span>Desconectar</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleAdminToggleDriverOnline(d, true)}
                            className="btn-outline"
                            title="Conectar motorista em modo online remotamente"
                            style={{
                              padding: '6px 12px',
                              fontSize: '0.78rem',
                              color: '#058560',
                              borderColor: 'rgba(62,142,90, 0.4)',
                              background: 'rgba(6,162,115, 0.08)',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '5px',
                              borderRadius: '4px'
                            }}
                          >
                            <Radio size={13} />
                            <span>Conectar</span>
                          </button>
                        )}

                        {/* Botão de Expandir / Recolher Accordion */}
                        <button
                          type="button"
                          onClick={() => toggleDriverExpand(d.id)}
                          className="btn-outline"
                          style={{
                            padding: '6px 14px',
                            fontSize: '0.8rem',
                            fontWeight: 700,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                            borderRadius: '4px',
                            cursor: 'pointer',
                            background: isExpanded 
                              ? (theme === 'light' ? '#EAF0F8' : 'rgba(11, 22, 40, 0.15)') 
                              : (theme === 'light' ? '#F4F7FC' : 'rgba(255, 255, 255, 0.05)'),
                            borderColor: isExpanded 
                              ? (theme === 'light' ? '#C3D0E3' : 'rgba(11, 22, 40, 0.4)') 
                              : (theme === 'light' ? '#CBD5E1' : 'rgba(255, 255, 255, 0.15)'),
                            color: isExpanded 
                              ? (theme === 'light' ? '#0B1628' : '#55607A') 
                              : 'var(--text-primary)'
                          }}
                        >
                          <span>{isExpanded ? 'Recolher' : 'Ver Detalhes'}</span>
                          {isExpanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                        </button>
                      </div>
                    </div>

                    {/* CORPO EXPANDIDO DO ACCORDION */}
                    {isExpanded && (
                      <div style={{
                        paddingTop: '14px',
                        borderTop: theme === 'light' ? '1px solid #E2E8F0' : '1px solid rgba(255, 255, 255, 0.08)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '14px'
                      }}>
                        {/* Grade de Dados Pessoais e Cadastrais com Contraste Alto em Modo Claro */}
                        <div style={{
                          display: 'grid',
                          gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                          gap: '10px',
                          padding: '12px 14px',
                          background: theme === 'light' ? '#F4F7FC' : 'rgba(255, 255, 255, 0.03)',
                          border: theme === 'light' ? '1px solid #E2E8F0' : '1px solid var(--border-subtle)',
                          borderRadius: '6px'
                        }}>
                          <div>
                            <span style={{ fontSize: '0.72rem', color: theme === 'light' ? '#55607A' : '#8A94A8', display: 'block', fontWeight: 600 }}>
                              <IcPhone size={14} style={{ verticalAlign: '-2px', flexShrink: 0 }} /> Telefone:
                            </span>
                            <strong style={{ fontSize: '0.86rem', color: 'var(--text-primary)' }}>
                              {formatPhone(d.phone) || 'Não informado'}
                            </strong>
                          </div>

                          <div>
                            <span style={{ fontSize: '0.72rem', color: theme === 'light' ? '#55607A' : '#8A94A8', display: 'block', fontWeight: 600 }}>
                              🆔 CPF:
                            </span>
                            <strong style={{ fontSize: '0.86rem', color: 'var(--text-primary)' }}>
                              {formatCpf(d.cpf) || 'Não informado'}
                            </strong>
                          </div>

                          <div>
                            <span style={{ fontSize: '0.72rem', color: theme === 'light' ? '#55607A' : '#8A94A8', display: 'block', fontWeight: 600 }}>
                              <IcIdCard size={14} style={{ verticalAlign: '-2px', flexShrink: 0 }} /> CNH (Habilitação):
                            </span>
                            <strong style={{ fontSize: '0.86rem', color: 'var(--text-primary)' }}>
                              {d.cnhNumber || 'Não informada'} <span style={{ fontSize: '0.75rem', fontWeight: 500, color: theme === 'light' ? '#55607A' : '#8A94A8' }}>(Cat. {d.cnhCategory || 'B'})</span>
                            </strong>
                          </div>

                          <div>
                            <span style={{ fontSize: '0.72rem', color: theme === 'light' ? '#55607A' : '#8A94A8', display: 'block', fontWeight: 600 }}>
                              <IcCar size={14} style={{ verticalAlign: '-2px', flexShrink: 0 }} /> Veículo & Cor:
                            </span>
                            <strong style={{ fontSize: '0.86rem', color: 'var(--text-primary)' }}>
                              {d.vehicleBrand ? `${d.vehicleBrand} ${d.vehicleModel}` : 'Não informado'} {d.vehicleColor ? `(${d.vehicleColor})` : ''}
                            </strong>
                          </div>
                        </div>

                        {/* Documentos Anexados & Miniaturas para Auditoria */}
                        <div className="admin-audit-card">
                          <div className="audit-title" style={{ color: theme === 'light' ? '#13233D' : 'var(--text-secondary)' }}>
                            Documentos para Auditoria:
                          </div>

                          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
                            {/* CNH */}
                            {d.cnhUrl ? (
                              <button
                                type="button"
                                onClick={() => setPreviewDoc({ title: `CNH - ${d.vehicleBrand} ${d.vehicleModel}`, url: d.cnhUrl! })}
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: '6px',
                                  padding: '6px 12px',
                                  borderRadius: '4px',
                                  background: theme === 'light' ? '#EAF0F8' : 'rgba(11, 22, 40, 0.15)',
                                  border: theme === 'light' ? '1px solid #DCE6F3' : '1px solid rgba(11, 22, 40, 0.4)',
                                  color: theme === 'light' ? '#0B1628' : '#55607A',
                                  fontSize: '0.75rem',
                                  fontWeight: 600,
                                  cursor: 'pointer'
                                }}
                              >
                                <Eye size={13} /> Ver Foto CNH
                              </button>
                            ) : (
                              <span style={{ fontSize: '0.75rem', color: '#B3261E', display: 'flex', alignItems: 'center', gap: '4px' }}>
                                <X size={13} /> CNH não enviada
                              </span>
                            )}

                            {/* CRLV */}
                            {d.crlvUrl ? (
                              <button
                                type="button"
                                onClick={() => setPreviewDoc({ title: `CRLV (Doc. Veículo) - Placa ${d.vehiclePlate}`, url: d.crlvUrl! })}
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: '6px',
                                  padding: '6px 12px',
                                  borderRadius: '4px',
                                  background: theme === 'light' ? '#EAF0F8' : 'rgba(11, 22, 40, 0.15)',
                                  border: theme === 'light' ? '1px solid #DCE6F3' : '1px solid rgba(11, 22, 40, 0.4)',
                                  color: theme === 'light' ? '#0B1628' : '#55607A',
                                  fontSize: '0.75rem',
                                  fontWeight: 600,
                                  cursor: 'pointer'
                                }}
                              >
                                <Eye size={13} /> Ver Doc. Veículo (CRLV)
                              </button>
                            ) : (
                              <span style={{ fontSize: '0.75rem', color: '#B3261E', display: 'flex', alignItems: 'center', gap: '4px' }}>
                                <X size={13} /> CRLV não enviado
                              </span>
                            )}

                            {/* Selfie */}
                            {d.selfieUrl ? (
                              <button
                                type="button"
                                onClick={() => setPreviewDoc({ title: `Selfie de Identificação - ${d.vehicleBrand} ${d.vehicleModel}`, url: d.selfieUrl! })}
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: '6px',
                                  padding: '6px 12px',
                                  borderRadius: '4px',
                                  background: theme === 'light' ? '#EAF0F8' : 'rgba(11, 22, 40, 0.15)',
                                  border: theme === 'light' ? '1px solid #DCE6F3' : '1px solid rgba(11, 22, 40, 0.4)',
                                  color: theme === 'light' ? '#0B1628' : '#55607A',
                                  fontSize: '0.75rem',
                                  fontWeight: 600,
                                  cursor: 'pointer'
                                }}
                              >
                                <Eye size={13} /> Ver Selfie / Rosto
                              </button>
                            ) : (
                              <span style={{ fontSize: '0.75rem', color: '#B3261E', display: 'flex', alignItems: 'center', gap: '4px' }}>
                                <X size={13} /> Selfie não enviada
                              </span>
                            )}
                          </div>

                          {/* Alerta de Documentos Faltantes ou Badge Completo */}
                          {!isReadyToApprove ? (
                            <div style={{
                              marginTop: '4px',
                              padding: '8px 12px',
                              borderRadius: '4px',
                              background: 'rgba(179,38,30, 0.12)',
                              border: '1px solid rgba(179,38,30, 0.3)',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '8px',
                              color: '#8E1B14',
                              fontSize: '0.75rem'
                            }}>
                              <AlertTriangle size={15} style={{ flexShrink: 0 }} />
                              <span>
                                <strong>Bloqueio de Aprovação ({missingDocs.length} pendências):</strong> Faltando {missingDocs.join(', ')}.
                              </span>
                            </div>
                          ) : (
                            <div style={{
                              marginTop: '4px',
                              padding: '6px 12px',
                              borderRadius: '4px',
                              background: 'rgba(6,162,115, 0.1)',
                              border: '1px solid rgba(62,142,90, 0.25)',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '8px',
                              color: '#058560',
                              fontSize: '0.75rem'
                            }}>
                              <Check size={14} />
                              <span><strong>Documentação completa e validada.</strong> Motorista pronto para aprovação.</span>
                            </div>
                          )}
                        </div>

                        {/* Barra de Ações Administrativas & Moderação */}
                        <div style={{
                          display: 'flex',
                          justifyContent: 'flex-end',
                          gap: '8px',
                          alignItems: 'center',
                          flexWrap: 'wrap',
                          paddingTop: '8px',
                          borderTop: theme === 'light' ? '1px solid #EAF0F7' : '1px solid rgba(255, 255, 255, 0.05)'
                        }}>
                          {d.verificationStatus !== 'approved' && (
                            <button
                              type="button"
                              onClick={() => handleUpdateStatus(d, 'approved')}
                              className={isReadyToApprove ? "btn-success" : "btn-outline"}
                              title={isReadyToApprove ? "Aprovar motorista" : `Faltam documentos: ${missingDocs.join(', ')}`}
                              style={{ 
                                padding: '7px 14px', 
                                fontSize: '0.8rem',
                                opacity: isReadyToApprove ? 1 : 0.65,
                                cursor: isReadyToApprove ? 'pointer' : 'not-allowed',
                                border: isReadyToApprove ? undefined : '1px dashed #B3261E',
                                color: isReadyToApprove ? '#fff' : '#f87171'
                              }}
                            >
                              <CheckCircle2 size={15} /> Aprovar Motorista
                            </button>
                          )}

                          {d.verificationStatus === 'approved' && (
                            <button
                              type="button"
                              onClick={() => handleUpdateStatus(d, 'under_review')}
                              className="btn-outline"
                              style={{ padding: '7px 12px', fontSize: '0.8rem', color: '#058560' }}
                            >
                              <Clock size={14} /> Suspender / Reavaliar
                            </button>
                          )}

                          {d.verificationStatus !== 'rejected' && (
                            <button
                              type="button"
                              onClick={() => handleUpdateStatus(d, 'rejected')}
                              className="btn-outline"
                              style={{ padding: '7px 12px', fontSize: '0.8rem', color: '#B3261E' }}
                              title="Reprovar cadastro do motorista"
                            >
                              <XCircle size={14} /> Reprovar
                            </button>
                          )}

                          {/* Botão de Editar Cadastro do Motorista */}
                          <button
                            type="button"
                            onClick={() => handleOpenEditDriver(d)}
                            className="btn-outline"
                            style={{
                              padding: '7px 12px',
                              fontSize: '0.8rem',
                              color: theme === 'light' ? '#050B16' : '#55607A',
                              borderColor: theme === 'light' ? 'rgba(11, 22, 40, 0.5)' : 'rgba(11, 22, 40, 0.4)',
                              background: theme === 'light' ? 'rgba(11, 22, 40, 0.08)' : 'rgba(11, 22, 40, 0.08)',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '6px'
                            }}
                            title="Editar dados cadastrais do motorista (Nome, CPF, Veículo, CNH)"
                          >
                            <Edit3 size={14} /> Editar
                          </button>

                          {/* Botão de Excluir Motorista com Confirmação */}
                          <button
                            type="button"
                            onClick={() => setDriverToDelete(d)}
                            className="btn-outline"
                            style={{
                              padding: '7px 12px',
                              fontSize: '0.8rem',
                              color: '#B3261E',
                              borderColor: 'rgba(179,38,30, 0.3)',
                              background: 'rgba(179,38,30, 0.08)'
                            }}
                            title="Excluir motorista permanentemente"
                          >
                            <Trash2 size={14} /> Excluir
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SUB-ABA 3: CLIENTES */}
      {activeSubTab === 'clients' && (() => {
        const activeClients = clients.filter(c => !c.isHidden);
        const hiddenClients = clients.filter(c => c.isHidden);
        const currentList = clientTabFilter === 'active' ? activeClients : hiddenClients;

        const filteredList = currentList.filter(c => {
          if (!clientSearchQuery.trim()) return true;
          const q = clientSearchQuery.trim().toLowerCase();
          return (
            (c.fullName || '').toLowerCase().includes(q) ||
            (c.email || '').toLowerCase().includes(q) ||
            (c.phone || '').includes(q) ||
            (c.cpf || '').includes(q) ||
            (c.city || '').toLowerCase().includes(q)
          );
        });

        return (
          <div className="glass-panel" style={{ padding: '24px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '12px' }}>
              <div>
                <h3 style={{ fontSize: '1.2rem', fontWeight: 700, margin: 0 }}>
                  Clientes / Passageiros ({clients.length})
                </h3>
                <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                  Gerencie, edite ou exclua passageiros cadastrados na plataforma.
                </span>
              </div>
              <button
                onClick={() => loadAdminData()}
                className="btn-outline"
                style={{ fontSize: '0.8rem', padding: '6px 12px', display: 'flex', alignItems: 'center', gap: '6px' }}
              >
                <RefreshCw size={14} className={isLoading ? 'animate-spin' : ''} /> Atualizar
              </button>
            </div>

            {/* Filtro de Abas (Ativos vs Ocultos) + Busca */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', marginBottom: '16px', flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <button
                  onClick={() => setClientTabFilter('active')}
                  className={`filter-pill-btn ${clientTabFilter === 'active' ? 'active' : ''}`}
                >
                  <Users size={14} /> Ativos ({activeClients.length})
                </button>
                <button
                  onClick={() => setClientTabFilter('hidden')}
                  className={`filter-pill-btn ${clientTabFilter === 'hidden' ? 'active' : ''}`}
                >
                  <EyeOff size={14} /> Ocultos / Excluídos Parcialmente ({hiddenClients.length})
                </button>
              </div>

              <div style={{ minWidth: '240px', flex: 1, maxWidth: '380px' }}>
                <input
                  type="text"
                  className="input-field"
                  placeholder="Buscar por nome, email, CPF ou telefone..."
                  value={clientSearchQuery}
                  onChange={(e) => setClientSearchQuery(e.target.value)}
                  style={{ width: '100%', padding: '8px 12px', fontSize: '0.85rem' }}
                />
              </div>
            </div>

            {clientTabFilter === 'hidden' && (
              <div style={{
                background: 'rgba(217,119,6, 0.1)',
                border: '1px solid rgba(255,199,0, 0.3)',
                borderRadius: '6px',
                padding: '12px 16px',
                marginBottom: '16px',
                fontSize: '0.82rem',
                color: '#7A4A00',
                display: 'flex',
                alignItems: 'center',
                gap: '10px'
              }}>
                <EyeOff size={18} style={{ flexShrink: 0 }} />
                <span>
                  <strong>Passageiros Ocultos (Exclusão Parcial):</strong> Estes passageiros não aparecem na lista ativa principal, mas <strong>todas as suas corridas, valores financeiros e relatórios continuam 100% contabilizados</strong> no sistema. Você pode reativá-los ou fazer a exclusão definitiva a qualquer momento.
                </span>
              </div>
            )}

            {filteredList.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '40px', color: 'var(--text-muted)' }}>
                {clientTabFilter === 'active' ? (
                  <>
                    <Users size={40} style={{ margin: '0 auto 10px', opacity: 0.5 }} />
                    <p>{clientSearchQuery ? 'Nenhum passageiro encontrado para esta busca.' : 'Nenhum passageiro ativo cadastrado.'}</p>
                  </>
                ) : (
                  <>
                    <CheckCircle2 size={40} style={{ margin: '0 auto 10px', opacity: 0.5, color: '#058560' }} />
                    <p>Nenhum passageiro ocultado no momento.</p>
                  </>
                )}
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                {filteredList.map(c => {
                  const isExpanded = !!expandedClientIds[c.id];

                  // Corridas do cliente vinculadas pelo ID ou nome
                  const clientRides = rides.filter(r => 
                    r.clientId === c.id || 
                    r.clientId === c.userId || 
                    (c.fullName && r.clientName?.trim().toLowerCase() === c.fullName?.trim().toLowerCase())
                  );
                  const totalClientRides = clientRides.length;

                  // Avaliações recebidas pelo cliente na plataforma
                  const clientRatings = ratingsList.filter(r => r.toUserId === c.id || r.toUserId === c.userId);
                  const clientRatingAvg = clientRatings.length > 0
                    ? (clientRatings.reduce((acc, curr) => acc + curr.score, 0) / clientRatings.length).toFixed(1)
                    : (c.rating ? Number(c.rating).toFixed(1) : '5.0');

                  return (
                    <div
                      key={c.id}
                      className="glass-card"
                      style={{
                        padding: '16px 20px',
                        borderRadius: '6px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: isExpanded ? '16px' : '10px',
                        background: c.isHidden ? (theme === 'light' ? 'rgba(255,199,0, 0.08)' : 'rgba(255,199,0, 0.06)') : undefined,
                        boxShadow: theme === 'light' ? '0 4px 16px rgba(0, 0, 0, 0.06)' : '0 4px 16px rgba(0, 0, 0, 0.25)',
                        border: isExpanded 
                          ? (theme === 'light' ? '1px solid #0B1628' : '1px solid rgba(11, 22, 40, 0.5)')
                          : c.isHidden
                          ? '1px solid rgba(255,199,0, 0.35)'
                          : (theme === 'light' ? '1px solid #E2E8F0' : '1px solid var(--border-subtle)'),
                        transition: 'all 0.2s ease-in-out'
                      }}
                    >
                      {/* CABEÇALHO PRINCIPAL DO CARD (Padrão Idêntico aos Motoristas) */}
                      <div style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: '12px'
                      }}>
                        <div style={{ flex: '1 1 280px', minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                            <strong style={{
                              fontSize: '1.05rem',
                              color: 'var(--text-primary)',
                              whiteSpace: 'normal',
                              wordBreak: 'break-word',
                              lineHeight: 1.3
                            }}>
                              {c.fullName || 'Passageiro DriveHora'}
                            </strong>

                            {c.isHidden ? (
                              <span style={{
                                fontSize: '0.72rem',
                                padding: '2px 8px',
                                borderRadius: '4px',
                                fontWeight: 700,
                                background: 'rgba(217,119,6, 0.2)',
                                color: '#7A4A00',
                                border: '1px solid rgba(255,199,0, 0.4)'
                              }}>
                                <span aria-hidden="true" style={{ display: 'inline-block', width: 8, height: 8, borderRadius: '50%', background: '#06A273', marginRight: 6 }} /> Oculto da Lista
                              </span>
                            ) : (
                              <span style={{
                                fontSize: '0.72rem',
                                padding: '2px 8px',
                                borderRadius: '4px',
                                fontWeight: 700,
                                background: 'rgba(6,162,115, 0.15)',
                                color: '#058560',
                                border: '1px solid rgba(62,142,90, 0.3)'
                              }}>
                                {c.isProfileComplete ? 'Perfil Ativo' : 'Cadastrado'}
                              </span>
                            )}
                          </div>

                          {/* Linha Resumo Rápido (Mesmo padrão do motorista com avaliação, corridas, telefone e email) */}
                          <div style={{
                            display: 'flex',
                            gap: '10px',
                            marginTop: '6px',
                            fontSize: '0.78rem',
                            color: 'var(--text-secondary)',
                            flexWrap: 'wrap',
                            alignItems: 'center'
                          }}>
                            <span><IcStar size={14} style={{ verticalAlign: '-2px', flexShrink: 0 }} /> <strong>{clientRatingAvg}</strong></span>
                            <span>• <IcCar size={14} style={{ verticalAlign: '-2px', flexShrink: 0 }} /> <strong>{totalClientRides}</strong> {totalClientRides === 1 ? 'corrida' : 'corridas'}</span>
                            {c.phone && (
                              <span>• <IcPhone size={14} style={{ verticalAlign: '-2px', flexShrink: 0 }} /> <strong style={{ color: 'var(--text-primary)' }}>{formatPhone(c.phone)}</strong></span>
                            )}
                            {c.email && (
                              <span>• <IcMail size={14} style={{ verticalAlign: '-2px', flexShrink: 0 }} /> <span style={{ color: 'var(--text-secondary)' }}>{c.email}</span></span>
                            )}
                          </div>
                        </div>

                        {/* Botões de Ação Rápida no Cabeçalho */}
                        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                          {c.isHidden ? (
                            <>
                              <button
                                type="button"
                                onClick={() => handleRestoreClient(c)}
                                className="btn-outline"
                                style={{
                                  padding: '6px 12px',
                                  fontSize: '0.78rem',
                                  color: '#058560',
                                  borderColor: 'rgba(62,142,90, 0.4)',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '5px',
                                  borderRadius: '4px'
                                }}
                                title="Reativar passageiro na lista principal"
                              >
                                <Check size={13} />
                                <span>Reativar</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => { setClientToDelete(c); setClientDeleteMode('definitive'); }}
                                className="btn-outline"
                                style={{
                                  padding: '6px 12px',
                                  fontSize: '0.78rem',
                                  color: '#B3261E',
                                  borderColor: 'rgba(179,38,30, 0.4)',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '5px',
                                  borderRadius: '4px'
                                }}
                                title="Excluir definitivamente este passageiro"
                              >
                                <Trash2 size={13} />
                                <span>Excluir Definitivo</span>
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => handleOpenEditClient(c)}
                                className="btn-outline"
                                style={{
                                  padding: '6px 12px',
                                  fontSize: '0.78rem',
                                  color: '#55607A',
                                  borderColor: 'rgba(11, 22, 40, 0.3)',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '5px',
                                  borderRadius: '4px'
                                }}
                                title="Editar dados cadastrais do passageiro"
                              >
                                <Edit3 size={13} />
                                <span>Editar</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => { setClientToDelete(c); setClientDeleteMode('partial'); }}
                                className="btn-outline"
                                style={{
                                  padding: '6px 12px',
                                  fontSize: '0.78rem',
                                  color: '#B3261E',
                                  borderColor: 'rgba(179,38,30, 0.35)',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '5px',
                                  borderRadius: '4px'
                                }}
                                title="Opções de exclusão do passageiro (parcial ou definitiva)"
                              >
                                <Trash2 size={13} />
                                <span>Excluir</span>
                              </button>
                            </>
                          )}

                          {/* Botão de Expandir / Recolher Accordion */}
                          <button
                            type="button"
                            onClick={() => toggleClientExpand(c.id)}
                            className="btn-outline"
                            style={{
                              padding: '6px 14px',
                              fontSize: '0.8rem',
                              fontWeight: 700,
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '6px',
                              borderRadius: '4px',
                              cursor: 'pointer',
                              background: isExpanded 
                                ? (theme === 'light' ? '#EAF0F8' : 'rgba(11, 22, 40, 0.15)') 
                                : (theme === 'light' ? '#F4F7FC' : 'rgba(255, 255, 255, 0.05)'),
                              borderColor: isExpanded 
                                ? (theme === 'light' ? '#C3D0E3' : 'rgba(11, 22, 40, 0.4)') 
                                : (theme === 'light' ? '#CBD5E1' : 'rgba(255, 255, 255, 0.15)'),
                              color: isExpanded 
                                ? (theme === 'light' ? '#0B1628' : '#55607A') 
                                : 'var(--text-primary)'
                            }}
                          >
                            <span>{isExpanded ? 'Recolher' : 'Ver Detalhes'}</span>
                            {isExpanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                          </button>
                        </div>
                      </div>

                      {/* CORPO EXPANDIDO DO ACCORDION (Dados cadastrais completos em grade com alto contraste) */}
                      {isExpanded && (
                        <div style={{
                          paddingTop: '14px',
                          borderTop: theme === 'light' ? '1px solid #E2E8F0' : '1px solid rgba(255, 255, 255, 0.08)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '12px'
                        }}>
                          <div style={{
                            display: 'grid',
                            gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                            gap: '12px',
                            padding: '14px 16px',
                            background: theme === 'light' ? '#F4F7FC' : 'rgba(255, 255, 255, 0.03)',
                            border: theme === 'light' ? '1px solid #E2E8F0' : '1px solid var(--border-subtle)',
                            borderRadius: '6px'
                          }}>
                            <div>
                              <span style={{ fontSize: '0.72rem', color: theme === 'light' ? '#55607A' : '#8A94A8', display: 'block', fontWeight: 600 }}>
                                🆔 CPF:
                              </span>
                              <strong style={{ fontSize: '0.86rem', color: 'var(--text-primary)' }}>
                                {formatCpf(c.cpf) || 'Não informado'}
                              </strong>
                            </div>

                            <div>
                              <span style={{ fontSize: '0.72rem', color: theme === 'light' ? '#55607A' : '#8A94A8', display: 'block', fontWeight: 600 }}>
                                <IcPhone size={14} style={{ verticalAlign: '-2px', flexShrink: 0 }} /> Telefone / WhatsApp:
                              </span>
                              <strong style={{ fontSize: '0.86rem', color: 'var(--text-primary)' }}>
                                {formatPhone(c.phone) || 'Não informado'}
                              </strong>
                            </div>

                            <div>
                              <span style={{ fontSize: '0.72rem', color: theme === 'light' ? '#55607A' : '#8A94A8', display: 'block', fontWeight: 600 }}>
                                <IcMail size={14} style={{ verticalAlign: '-2px', flexShrink: 0 }} /> Email de Contato:
                              </span>
                              <strong style={{ fontSize: '0.86rem', color: 'var(--text-primary)' }}>
                                {c.email || 'Não informado'}
                              </strong>
                            </div>

                            <div>
                              <span style={{ fontSize: '0.72rem', color: theme === 'light' ? '#55607A' : '#8A94A8', display: 'block', fontWeight: 600 }}>
                                <IcCar size={14} style={{ verticalAlign: '-2px', flexShrink: 0 }} /> Estatísticas de Viagens:
                              </span>
                              <span style={{ fontSize: '0.86rem', color: 'var(--text-primary)', fontWeight: 600 }}>
                                {totalClientRides} {totalClientRides === 1 ? 'corrida realizada' : 'corridas realizadas'} ({clientRatingAvg})
                              </span>
                            </div>
                          </div>

                          {/* Endereço Residencial do Passageiro */}
                          {(c.street || c.city || c.neighborhood || c.cep) && (
                            <div style={{
                              padding: '12px 16px',
                              background: theme === 'light' ? '#EAF0F7' : 'rgba(255, 255, 255, 0.02)',
                              border: theme === 'light' ? '1px solid #E2E8F0' : '1px solid var(--border-subtle)',
                              borderRadius: '4px',
                              fontSize: '0.82rem',
                              color: 'var(--text-secondary)'
                            }}>
                              <span style={{ fontWeight: 700, color: 'var(--text-primary)', display: 'block', marginBottom: '4px' }}>
                                <IcMapPin size={14} style={{ verticalAlign: '-2px', flexShrink: 0 }} /> Endereço Cadastral:
                              </span>
                              <span>
                                {c.street ? `${c.street}, ${c.number || 'S/N'}` : ''} 
                                {c.complement ? ` (${c.complement})` : ''} 
                                {c.neighborhood ? ` - ${c.neighborhood}` : ''} 
                                {c.city ? ` - ${c.city}/${c.state}` : ''} 
                                {c.cep ? ` • CEP: ${c.cep}` : ''}
                              </span>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })()}

      {/* SUB-ABA 4: AUDITORIA DE CORRIDAS */}
      {activeSubTab === 'rides' && (() => {
        const now = Date.now();
        const startOfToday = new Date();
        startOfToday.setHours(0, 0, 0, 0);

        const filteredRides = rides.filter(r => {
          const rideTime = r.createdAt || (r as any).created_at ? new Date(r.createdAt || (r as any).created_at).getTime() : now;
          if (rideDateFilter === 'today') {
            return rideTime >= startOfToday.getTime();
          }
          if (rideDateFilter === 'week') {
            const sevenDaysAgo = now - 7 * 24 * 60 * 60 * 1000;
            return rideTime >= sevenDaysAgo;
          }
          if (rideDateFilter === '15days') {
            const fifteenDaysAgo = now - 15 * 24 * 60 * 60 * 1000;
            return rideTime >= fifteenDaysAgo;
          }
          if (rideDateFilter === '30days') {
            const thirtyDaysAgo = now - 30 * 24 * 60 * 60 * 1000;
            return rideTime >= thirtyDaysAgo;
          }
          if (rideDateFilter === 'custom') {
            if (!rideCustomDate) return true;
            const targetDateStr = new Date(rideTime).toISOString().slice(0, 10);
            return targetDateStr === rideCustomDate;
          }
          return true;
        });

        const totalFilteredRevenue = filteredRides.reduce((acc, curr) => acc + (curr.total || 0), 0);
        const totalFilteredCommission = filteredRides.reduce((acc, curr) => acc + (curr.commission || 0), 0);
        const totalFilteredDriverNet = filteredRides.reduce((acc, curr) => acc + (curr.driverNet || 0), 0);

        return (
          <div className="glass-panel" style={{ padding: '24px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '14px', marginBottom: '20px' }}>
              <div>
                <h3 style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Calendar size={22} color="#0B1628" />
                  Histórico Geral de Corridas ({filteredRides.length})
                </h3>
                <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
                  Audite e filtre todas as corridas registradas na plataforma por período.
                </p>
              </div>

              {/* Resumo Financeiro do Período Selecionado */}
              <div style={{
                display: 'flex',
                gap: '12px',
                background: theme === 'light' ? '#F4F7FC' : 'rgba(11, 22, 40, 0.8)',
                border: theme === 'light' ? '1px solid #E2E8F0' : '1px solid var(--border-subtle)',
                padding: '10px 16px',
                borderRadius: '6px',
                boxShadow: theme === 'light' ? '0 1px 3px rgba(0,0,0,0.05)' : 'none'
              }}>
                <div>
                  <div style={{ fontSize: '0.7rem', color: theme === 'light' ? '#6B7690' : 'var(--text-muted)' }}>Faturamento</div>
                  <div style={{ fontSize: '0.95rem', fontWeight: 800, color: 'var(--text-primary)' }}>{formatCurrency(totalFilteredRevenue)}</div>
                </div>
                <div style={{ width: '1px', background: theme === 'light' ? '#E2E8F0' : 'var(--border-subtle)' }} />
                <div>
                  <div style={{ fontSize: '0.7rem', color: theme === 'light' ? '#0B1628' : '#55607A' }}>Plataforma (15%)</div>
                  <div style={{ fontSize: '0.95rem', fontWeight: 800, color: theme === 'light' ? '#050B16' : '#55607A' }}>{formatCurrency(totalFilteredCommission)}</div>
                </div>
                <div style={{ width: '1px', background: theme === 'light' ? '#E2E8F0' : 'var(--border-subtle)' }} />
                <div>
                  <div style={{ fontSize: '0.7rem', color: theme === 'light' ? '#046C4E' : '#058560' }}>Repasse Motoristas</div>
                  <div style={{ fontSize: '0.95rem', fontWeight: 800, color: theme === 'light' ? '#046C4E' : '#058560' }}>{formatCurrency(totalFilteredDriverNet)}</div>
                </div>
              </div>
            </div>

            {/* Barra de Filtros de Período Fixos e Personalizado */}
            <div style={{
              display: 'flex',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '8px',
              padding: '12px 16px',
              background: 'rgba(255, 255, 255, 0.03)',
              borderRadius: '6px',
              border: '1px solid var(--border-subtle)',
              marginBottom: '20px'
            }}>
              <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '6px', marginRight: '4px' }}>
                <Filter size={15} color="#55607A" />
                Filtrar por:
              </span>

              <button
                type="button"
                onClick={() => setRideDateFilter('all')}
                className={`filter-pill-btn ${rideDateFilter === 'all' ? 'active' : ''}`}
              >
                Todas
              </button>

              <button
                type="button"
                onClick={() => setRideDateFilter('today')}
                className={`filter-pill-btn ${rideDateFilter === 'today' ? 'active' : ''}`}
              >
                Hoje
              </button>

              <button
                type="button"
                onClick={() => setRideDateFilter('week')}
                className={`filter-pill-btn ${rideDateFilter === 'week' ? 'active' : ''}`}
              >
                7 dias
              </button>

              <button
                type="button"
                onClick={() => setRideDateFilter('15days')}
                className={`filter-pill-btn ${rideDateFilter === '15days' ? 'active' : ''}`}
              >
                15 dias
              </button>

              <button
                type="button"
                onClick={() => setRideDateFilter('30days')}
                className={`filter-pill-btn ${rideDateFilter === '30days' ? 'active' : ''}`}
              >
                30 dias
              </button>

              <button
                type="button"
                onClick={() => setRideDateFilter('custom')}
                className={`filter-pill-btn ${rideDateFilter === 'custom' ? 'active' : ''}`}
              >
                Data Específica
              </button>

              {rideDateFilter === 'custom' && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginLeft: 'auto' }}>
                  <input
                    type="date"
                    value={rideCustomDate}
                    onChange={(e) => setRideCustomDate(e.target.value)}
                    className="input-field"
                    style={{
                      padding: '5px 10px',
                      fontSize: '0.8rem',
                      background: theme === 'light' ? '#ffffff' : 'rgba(11, 22, 40, 0.9)',
                      color: 'var(--text-primary)',
                      border: theme === 'light' ? '1px solid #CBD5E1' : '1px solid #0B1628',
                      borderRadius: '4px'
                    }}
                  />
                  {rideCustomDate && (
                    <button
                      type="button"
                      onClick={() => setRideCustomDate('')}
                      style={{
                        background: 'none',
                        border: 'none',
                        color: 'var(--text-muted)',
                        cursor: 'pointer',
                        fontSize: '0.75rem'
                      }}
                      title="Limpar data"
                    >
                      <IcX size={14} style={{ verticalAlign: '-2px', flexShrink: 0 }} />
                    </button>
                  )}
                </div>
              )}
            </div>

            {filteredRides.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '36px', color: 'var(--text-muted)' }}>
                <Car size={36} style={{ margin: '0 auto 8px', opacity: 0.5 }} />
                <p style={{ fontWeight: 600 }}>Nenhuma corrida encontrada para o período selecionado.</p>
                <p style={{ fontSize: '0.8rem', marginTop: '4px' }}>Alterne os filtros acima para visualizar outros períodos.</p>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {filteredRides.map(r => {
                  const rideTime = r.createdAt || (r as any).created_at ? new Date(r.createdAt || (r as any).created_at) : null;
                  return (
                    <div key={r.id} className="ride-history-card" style={{
                      padding: '16px',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: '10px'
                    }}>
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                          <span className="ride-title-text" style={{ fontWeight: 700, fontSize: '0.95rem' }}>{r.origin} → {r.destination}</span>
                          <span style={{
                            fontSize: '0.7rem',
                            fontWeight: 700,
                            padding: '2px 8px',
                            borderRadius: '4px',
                            background: r.status === 'finished' ? 'rgba(62,142,90, 0.15)' : r.status === 'in_progress' ? 'rgba(34,80,107, 0.15)' : r.status === 'accepted' ? 'rgba(185,134,0, 0.15)' : 'rgba(179,38,30, 0.15)',
                            color: r.status === 'finished' ? '#058560' : r.status === 'in_progress' ? '#1E3A5F' : r.status === 'accepted' ? '#058560' : '#B3261E'
                          }}>
                            {r.status === 'finished' ? 'CONCLUÍDA' : r.status === 'in_progress' ? 'EM ANDAMENTO' : r.status === 'accepted' ? 'ACEITA' : r.status === 'searching' ? 'BUSCANDO' : 'CANCELADA'}
                          </span>
                        </div>
                        <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                          Passageiro: <strong>{r.clientName || r.clientId}</strong> • Motorista: <strong>{r.driverName || r.driverId || 'Aguardando'}</strong> • Horas: <strong>{r.hours}h</strong>
                        </div>
                        {rideTime && (
                          <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '3px' }}>
                            Data/Hora: {rideTime.toLocaleDateString('pt-BR')} às {rideTime.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                          </div>
                        )}
                      </div>

                      <div style={{ textAlign: 'right' }}>
                        <div className="ride-price-text" style={{ fontWeight: 800 }}>Total: {formatCurrency(r.total)}</div>
                        <div style={{ fontSize: '0.75rem', color: '#55607A' }}>Plataforma (15%): {formatCurrency(r.commission)}</div>
                        <div style={{ fontSize: '0.75rem', color: '#058560' }}>Motorista (85%): {formatCurrency(r.driverNet)}</div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })()}

      {/* SUB-ABA 4.5: OCORRÊNCIAS & PROBLEMAS REPORTADOS (CENTRAL DE MODERAÇÃO) */}
      {activeSubTab === 'reports' && (() => {
        const pendingCount = reports.filter(r => r.status === 'pending').length;
        const inReviewCount = reports.filter(r => r.status === 'in_review').length;
        const resolvedCount = reports.filter(r => r.status === 'resolved').length;

        const filteredReports = reports.filter(r => {
          if (reportFilter !== 'all' && r.status !== reportFilter) return false;
          if (reportSearch.trim()) {
            const query = reportSearch.toLowerCase();
            return (
              r.reporterName?.toLowerCase().includes(query) ||
              r.driverName?.toLowerCase().includes(query) ||
              r.categoryLabel?.toLowerCase().includes(query) ||
              r.description?.toLowerCase().includes(query) ||
              r.id.toLowerCase().includes(query) ||
              r.rideId.toLowerCase().includes(query)
            );
          }
          return true;
        });

        const handleUpdateReport = async (reportId: string, status: 'pending' | 'in_review' | 'resolved', notes?: string) => {
          const ok = await dbUpdateRideReportStatus(reportId, status, notes);
          if (ok) {
            setReports(prev => prev.map(rep => rep.id === reportId ? { ...rep, status, adminNotes: notes !== undefined ? notes : rep.adminNotes } : rep));
            showToast(`Ocorrência atualizada para status: ${status === 'resolved' ? 'Resolvida' : status === 'in_review' ? 'Em Análise' : 'Pendente'}`, 'success');
          } else {
            showToast('Erro ao atualizar ocorrência.', 'error');
          }
        };

        return (
          <div className="glass-panel" style={{ padding: '24px' }}>
            {/* Header da Central de Ocorrências */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '14px', marginBottom: '20px' }}>
              <div>
                <h3 style={{ fontSize: '1.25rem', fontWeight: 800, color: '#fff', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <AlertTriangle size={22} color="#B3261E" />
                  <span>Central de Ocorrências & Denúncias de Corridas</span>
                </h3>
                <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
                  Auditoria de queixas enviadas por usuários: esquecimento de objetos, segurança, conduta e divergências.
                </p>
              </div>

              <button
                type="button"
                onClick={() => dbGetRideReports().then(setReports)}
                className="btn-outline"
                style={{ padding: '8px 14px', fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '6px' }}
              >
                <RefreshCw size={14} />
                <span>Atualizar</span>
              </button>
            </div>

            {/* Cards de Métricas / Resumo */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px', marginBottom: '20px' }}>
              <div className="admin-metric-badge total">
                <span className="metric-badge-label">Total de Registros</span>
                <div className="metric-badge-val">{reports.length}</div>
              </div>

              <div className="admin-metric-badge pending">
                <span className="metric-badge-label"><IcSiren size={14} style={{ verticalAlign: '-2px', flexShrink: 0 }} /> Pendentes de Ação</span>
                <div className="metric-badge-val">{pendingCount}</div>
              </div>

              <div className="admin-metric-badge in-review">
                <span className="metric-badge-label">⏳ Em Análise / Contato</span>
                <div className="metric-badge-val">{inReviewCount}</div>
              </div>

              <div className="admin-metric-badge resolved">
                <span className="metric-badge-label"><IcCircleCheck size={14} style={{ verticalAlign: '-2px', flexShrink: 0 }} /> Casos Resolvidos</span>
                <div className="metric-badge-val">{resolvedCount}</div>
              </div>
            </div>

            {/* Filtros e Busca */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginBottom: '20px' }}>
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                {[
                  { key: 'all', label: `Todas (${reports.length})` },
                  { key: 'pending', label: `Pendentes (${pendingCount})` },
                  { key: 'in_review', label: `⏳ Em Análise (${inReviewCount})` },
                  { key: 'resolved', label: `Resolvidas (${resolvedCount})` }
                ].map(f => (
                  <button
                    key={f.key}
                    type="button"
                    onClick={() => setReportFilter(f.key as any)}
                    className={`filter-pill-btn ${reportFilter === f.key ? 'active' : ''}`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <div style={{ position: 'relative', minWidth: '240px' }}>
                <input
                  type="text"
                  placeholder="Buscar ocorrência..."
                  value={reportSearch}
                  onChange={(e) => setReportSearch(e.target.value)}
                  className="input-field"
                  style={{ width: '100%', fontSize: '0.85rem', padding: '8px 12px' }}
                />
              </div>
            </div>

            {/* Lista de Ocorrências */}
            {filteredReports.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '50px 20px', color: 'var(--text-muted)' }}>
                <ShieldCheck size={48} color="#058560" style={{ margin: '0 auto 12px', opacity: 0.6 }} />
                <p style={{ fontSize: '1rem', fontWeight: 700, color: '#fff' }}>Nenhuma ocorrência encontrada</p>
                <p style={{ fontSize: '0.8rem', marginTop: '4px' }}>
                  {reportFilter !== 'all' ? 'Não há registros com este filtro.' : 'Excelente! Nenhum problema reportado até o momento.'}
                </p>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                {filteredReports.map(rep => {
                  const repTime = new Date(rep.createdAt);
                  const isPending = rep.status === 'pending';
                  const isInReview = rep.status === 'in_review';

                  // Motorista associado
                  const driverObj = drivers.find(d => d.id === rep.driverId || d.userId === rep.driverId);
                  const driverCleanPhone = (rep.driverPhone || driverObj?.phone || '').replace(/\D/g, '');
                  const clientCleanPhone = (rep.reporterPhone || '').replace(/\D/g, '');

                  return (
                    <div
                      key={rep.id}
                      style={{
                        padding: '18px',
                        borderRadius: '6px',
                        background: 'rgba(255, 255, 255, 0.03)',
                        border: `1px solid ${isPending ? 'rgba(179,38,30, 0.4)' : isInReview ? 'rgba(185,134,0, 0.4)' : 'rgba(62,142,90, 0.3)'}`,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '12px'
                      }}
                    >
                      {/* Topo do Card */}
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                          <span style={{
                            fontSize: '0.74rem',
                            padding: '4px 10px',
                            borderRadius: '4px',
                            fontWeight: 800,
                            background: isPending ? 'rgba(179,38,30, 0.18)' : isInReview ? 'rgba(185,134,0, 0.18)' : 'rgba(62,142,90, 0.18)',
                            color: isPending ? '#B3261E' : isInReview ? '#058560' : '#058560',
                            border: `1px solid ${isPending ? 'rgba(179,38,30, 0.4)' : isInReview ? 'rgba(185,134,0, 0.4)' : 'rgba(62,142,90, 0.4)'}`
                          }}>
                            {isPending ? 'PENDENTE' : isInReview ? '⏳ EM ANÁLISE' : 'RESOLVIDA'}
                          </span>

                          <span style={{ fontSize: '0.85rem', fontWeight: 800, color: '#fff' }}>
                            {rep.categoryLabel}
                          </span>

                          <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                            Protocolo: #{rep.id.slice(-8)}
                          </span>
                        </div>

                        <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                          {repTime.toLocaleDateString('pt-BR')} às {repTime.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                        </div>
                      </div>

                      {/* Descrição do Problema Relatado */}
                      <div style={{
                        padding: '12px 14px',
                        borderRadius: '4px',
                        background: 'var(--bg-glass)',
                        border: '1px solid var(--border-subtle)',
                        fontSize: '0.85rem',
                        color: 'var(--text-primary)',
                        lineHeight: 1.5
                      }}>
                        <strong style={{ color: '#8A94A8', fontSize: '0.75rem', display: 'block', marginBottom: '4px' }}>
                          Relato enviado pelo passageiro:
                        </strong>
                        "{rep.description}"
                      </div>

                      {/* Dados das Partes Envolvidas */}
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '10px' }}>
                        {/* Passageiro */}
                        <div style={{ padding: '10px 12px', borderRadius: '4px', background: 'rgba(255, 255, 255, 0.02)', border: '1px solid rgba(255, 255, 255, 0.05)' }}>
                          <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase' }}>
                            Passageiro que Reportou
                          </div>
                          <div style={{ fontSize: '0.85rem', fontWeight: 700, color: '#fff', marginTop: '2px' }}>
                            {rep.reporterName}
                          </div>
                          <div style={{ fontSize: '0.75rem', color: '#8A94A8', marginTop: '2px' }}>
                            {rep.reporterPhone || 'Telefone não informado'} • {rep.reporterEmail || ''}
                          </div>
                          {clientCleanPhone && (
                            <a
                              href={`https://wa.me/55${clientCleanPhone}?text=Olá%20${encodeURIComponent(rep.reporterName)},%20sou%20da%20equipe%20de%20suporte%20da%20DriveHora%20sobre%20sua%20ocorrência%20${rep.id.slice(-6)}`}
                              target="_blank"
                              rel="noreferrer"
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                fontSize: '0.74rem',
                                color: '#22c55e',
                                marginTop: '6px',
                                textDecoration: 'none',
                                fontWeight: 700
                              }}
                            >
                              <MessageSquare size={13} />
                              <span>Falar com Passageiro no WhatsApp</span>
                            </a>
                          )}
                        </div>

                        {/* Motorista */}
                        <div style={{ padding: '10px 12px', borderRadius: '4px', background: 'rgba(255, 255, 255, 0.02)', border: '1px solid rgba(255, 255, 255, 0.05)' }}>
                          <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase' }}>
                            Motorista Envolvido
                          </div>
                          <div style={{ fontSize: '0.85rem', fontWeight: 700, color: '#fff', marginTop: '2px' }}>
                            {rep.driverName || 'Motorista Parceiro'}
                          </div>
                          <div style={{ fontSize: '0.75rem', color: '#8A94A8', marginTop: '2px' }}>
                            {rep.driverVehicle || driverObj?.vehicleModel || 'Veículo cadastrado'} {rep.driverPlate ? `• Placa: ${rep.driverPlate}` : driverObj?.vehiclePlate ? `• Placa: ${driverObj.vehiclePlate}` : ''}
                          </div>
                          {driverCleanPhone && (
                            <a
                              href={`https://wa.me/55${driverCleanPhone}?text=Olá%20${encodeURIComponent(rep.driverName || '')},%20sou%20da%20moderação%20da%20DriveHora%20sobre%20a%20corrida%20${rep.rideId.slice(-6)}`}
                              target="_blank"
                              rel="noreferrer"
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                fontSize: '0.74rem',
                                color: '#8FA3C0',
                                marginTop: '6px',
                                textDecoration: 'none',
                                fontWeight: 700
                              }}
                            >
                              <MessageSquare size={13} />
                              <span>Falar com Motorista no WhatsApp</span>
                            </a>
                          )}
                        </div>
                      </div>

                      {/* Anotações Internas do Administrador */}
                      <div style={{ background: 'rgba(255, 255, 255, 0.02)', padding: '10px 12px', borderRadius: '4px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                          <span style={{ fontSize: '0.72rem', color: '#CBD5E1', fontWeight: 700 }}>
                            <IcFileText size={14} style={{ verticalAlign: '-2px', flexShrink: 0 }} /> Parecer / Notas Internas da Moderação:
                          </span>
                          {editingReportNoteId !== rep.id && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingReportNoteId(rep.id);
                                setTempReportNote(rep.adminNotes || '');
                              }}
                              className="btn-outline"
                              style={{ padding: '3px 8px', fontSize: '0.7rem' }}
                            >
                              {rep.adminNotes ? 'Editar Parecer' : '+ Adicionar Parecer'}
                            </button>
                          )}
                        </div>

                        {editingReportNoteId === rep.id ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '6px' }}>
                            <textarea
                              rows={2}
                              value={tempReportNote}
                              onChange={(e) => setTempReportNote(e.target.value)}
                              placeholder="Ex: Motorista advertido verbalmente. Objeto devolvido no ponto de apoio. Passageiro orientado."
                              className="input-field"
                              style={{ width: '100%', fontSize: '0.8rem' }}
                            />
                            <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end' }}>
                              <button
                                type="button"
                                onClick={() => setEditingReportNoteId(null)}
                                className="btn-outline"
                                style={{ padding: '4px 10px', fontSize: '0.72rem' }}
                              >
                                Cancelar
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  handleUpdateReport(rep.id, rep.status, tempReportNote);
                                  setEditingReportNoteId(null);
                                }}
                                className="btn-primary"
                                style={{ padding: '4px 12px', fontSize: '0.72rem' }}
                              >
                                Salvar Parecer
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div style={{ fontSize: '0.78rem', color: rep.adminNotes ? '#CBD5E1' : 'var(--text-muted)', fontStyle: rep.adminNotes ? 'normal' : 'italic' }}>
                            {rep.adminNotes || 'Nenhum parecer ou anotação interna registrada ainda.'}
                          </div>
                        )}
                      </div>

                      {/* Barra de Ações Moderativas */}
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', paddingTop: '6px', borderTop: '1px solid rgba(255, 255, 255, 0.06)' }}>
                        <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
                          <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>Mudar Status:</span>
                          {rep.status !== 'pending' && (
                            <button
                              type="button"
                              onClick={() => handleUpdateReport(rep.id, 'pending')}
                              className="btn-outline"
                              style={{ padding: '5px 10px', fontSize: '0.72rem', color: '#B3261E', borderColor: 'rgba(179,38,30, 0.3)' }}
                            >
                              Marcar Pendente
                            </button>
                          )}
                          {rep.status !== 'in_review' && (
                            <button
                              type="button"
                              onClick={() => handleUpdateReport(rep.id, 'in_review')}
                              className="btn-outline"
                              style={{ padding: '5px 10px', fontSize: '0.72rem', color: '#058560', borderColor: 'rgba(185,134,0, 0.3)' }}
                            >
                              Marcar Em Análise
                            </button>
                          )}
                          {rep.status !== 'resolved' && (
                            <button
                              type="button"
                              onClick={() => handleUpdateReport(rep.id, 'resolved')}
                              className="btn-primary"
                              style={{ padding: '5px 12px', fontSize: '0.72rem', background: '#058560', borderColor: '#058560' }}
                            >
                              <IcCheck size={14} style={{ verticalAlign: '-2px', flexShrink: 0 }} /> Marcar como Resolvida
                            </button>
                          )}

                          {/* Ação de Quitação de Débito do Usuário pelo Administrador */}
                          {(rep.rideId === 'WALLET_DEBT' || rep.categoryLabel?.toLowerCase().includes('débito') || rep.description?.toLowerCase().includes('saldo devedor') || (rep as any).reason?.toLowerCase().includes('débito')) && (
                            <button
                              type="button"
                              onClick={() => {
                                showConfirm(
                                  'Deseja liquidar e quitar integralmente a pendência financeira deste usuário? A conta será imediatamente liberada para novas solicitações.',
                                  async () => {
                                    if (rep.reporterId) {
                                      try {
                                        await clearUserDebtByAdmin(rep.reporterId, 'Débito quitado pelo administrador na central');
                                        await handleUpdateReport(rep.id, 'resolved', 'Débito liquidado e conta liberada pelo suporte.');
                                        showToast('Débito liquidado com sucesso! Usuário liberado.', 'success');
                                      } catch (e) {
                                        showToast('Erro ao processar quitação.', 'error');
                                      }
                                    }
                                  },
                                  undefined,
                                  { title: 'Quitação de Débito do Passageiro', confirmLabel: 'Confirmar Quitação', cancelLabel: 'Voltar' }
                                );
                              }}
                              className="btn-primary"
                              style={{
                                padding: '5px 12px',
                                fontSize: '0.72rem',
                                fontWeight: 800,
                                background: '#058560',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '5px'
                              }}
                            >
                              <CreditCard size={12} />
                              <span><IcBanknote size={14} style={{ verticalAlign: '-2px', flexShrink: 0 }} /> Quitar Débito do Passageiro</span>
                            </button>
                          )}
                        </div>

                        {/* Ação Emergencial no Motorista */}
                        {driverObj && (
                          <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                            {driverObj.isOnline ? (
                              <button
                                type="button"
                                onClick={() => {
                                  showConfirm(
                                    `Deseja desconectar o motorista ${driverObj.fullName} preventivamente devido a esta ocorrência?`,
                                    () => handleAdminToggleDriverOnline(driverObj, false)
                                  );
                                }}
                                className="btn-outline"
                                style={{
                                  padding: '5px 10px',
                                  fontSize: '0.72rem',
                                  color: '#B3261E',
                                  borderColor: 'rgba(179,38,30, 0.4)',
                                  background: 'rgba(179,38,30, 0.08)',
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: '4px'
                                }}
                              >
                                <Power size={12} />
                                <span>Desconectar Motorista</span>
                              </button>
                            ) : (
                              <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                                Motorista já está Offline
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })()}

      {/* SUB-ABA: MONITORAMENTO DE AVALIAÇÕES & PADRÃO DE QUALIDADE */}
      {activeSubTab === 'ratings' && (() => {
        const totalRatings = ratingsList.length;
        const lowRatings = ratingsList.filter(r => r.score <= 3);
        const highRatings = ratingsList.filter(r => r.score >= 4);
        const avgScore = totalRatings > 0
          ? (ratingsList.reduce((acc, curr) => acc + curr.score, 0) / totalRatings).toFixed(2)
          : '5.0';

        const filtered = ratingsList.filter(r => {
          if (ratingScoreFilter === 'low' && r.score > 3) return false;
          if (ratingScoreFilter === 'high' && r.score < 4) return false;
          if (ratingSearch.trim()) {
            const q = ratingSearch.toLowerCase();
            return (
              r.fromUserName?.toLowerCase().includes(q) ||
              r.toUserName?.toLowerCase().includes(q) ||
              r.comment?.toLowerCase().includes(q) ||
              r.rideId?.toLowerCase().includes(q)
            );
          }
          return true;
        });

        return (
          <div className="glass-panel" style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
            {/* Header com Estatísticas de Avaliações */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
              <div>
                <h3 style={{ fontSize: '1.25rem', fontWeight: 800, color: '#fff', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Star size={22} color="#058560" fill="#058560" />
                  <span>Central de Avaliações & Qualidade Operacional</span>
                </h3>
                <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
                  Monitoramento de notas bilaterais (passageiros e motoristas) para preservação do padrão VIP e providências preventivas.
                </p>
              </div>

              <button
                type="button"
                onClick={() => dbGetRatings().then(setRatingsList)}
                className="btn-outline"
                style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '8px 14px', fontSize: '0.82rem' }}
              >
                <RefreshCw size={14} />
                <span>Atualizar</span>
              </button>
            </div>

            {/* Cards de Métricas Rápidas */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '16px' }}>
              <div style={{ padding: '16px', borderRadius: '6px', background: 'rgba(255, 255, 255, 0.03)', border: '1px solid rgba(255, 255, 255, 0.08)' }}>
                <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontWeight: 700 }}>MÉDIA GERAL DO SISTEMA</div>
                <div style={{ fontSize: '1.8rem', fontWeight: 800, color: '#058560', marginTop: '4px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span>{avgScore}</span>
                  <Star size={20} fill="#058560" color="#058560" />
                </div>
                <div style={{ fontSize: '0.74rem', color: '#8A94A8', marginTop: '2px' }}>Baseado em {totalRatings} avaliações</div>
              </div>

              <div style={{ padding: '16px', borderRadius: '6px', background: 'rgba(179,38,30, 0.06)', border: '1px solid rgba(179,38,30, 0.25)' }}>
                <div style={{ fontSize: '0.78rem', color: '#fca5a5', fontWeight: 700 }}>NOTAS BAIXAS (1 A 3 ESTRELAS)</div>
                <div style={{ fontSize: '1.8rem', fontWeight: 800, color: '#B3261E', marginTop: '4px' }}>
                  {lowRatings.length}
                </div>
                <div style={{ fontSize: '0.74rem', color: '#CBD5E1', marginTop: '2px' }}>
                  {lowRatings.length > 0 ? 'Requerem intervenção preventiva' : 'Nenhuma avaliação negativa'}
                </div>
              </div>

              <div style={{ padding: '16px', borderRadius: '6px', background: 'rgba(6,162,115, 0.06)', border: '1px solid rgba(62,142,90, 0.25)' }}>
                <div style={{ fontSize: '0.78rem', color: '#B7E6D6', fontWeight: 700 }}>EXCELÊNCIA (4 E 5 ESTRELAS)</div>
                <div style={{ fontSize: '1.8rem', fontWeight: 800, color: '#058560', marginTop: '4px' }}>
                  {highRatings.length}
                </div>
                <div style={{ fontSize: '0.74rem', color: '#CBD5E1', marginTop: '2px' }}>
                  {totalRatings > 0 ? `${((highRatings.length / totalRatings) * 100).toFixed(0)}% de aprovação` : '100%'}
                </div>
              </div>
            </div>

            {/* Filtros e Barra de Pesquisa */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => setRatingScoreFilter('all')}
                  className={ratingScoreFilter === 'all' ? 'btn-primary' : 'btn-outline'}
                  style={{ padding: '6px 14px', fontSize: '0.8rem', borderRadius: '4px' }}
                >
                  Todas ({totalRatings})
                </button>
                <button
                  type="button"
                  onClick={() => setRatingScoreFilter('low')}
                  className={ratingScoreFilter === 'low' ? 'btn-primary' : 'btn-outline'}
                  style={{
                    padding: '6px 14px',
                    fontSize: '0.8rem',
                    borderRadius: '4px',
                    color: ratingScoreFilter === 'low' ? '#fff' : '#B3261E',
                    borderColor: 'rgba(179,38,30, 0.4)',
                    background: ratingScoreFilter === 'low' ? '#B3261E' : undefined
                  }}
                >
                  Notas Baixas / Críticas ({lowRatings.length})
                </button>
                <button
                  type="button"
                  onClick={() => setRatingScoreFilter('high')}
                  className={ratingScoreFilter === 'high' ? 'btn-primary' : 'btn-outline'}
                  style={{ padding: '6px 14px', fontSize: '0.8rem', borderRadius: '4px' }}
                >
                  Excelentes ({highRatings.length})
                </button>
              </div>

              <input
                type="text"
                placeholder="Buscar por usuário, corrida ou comentário..."
                value={ratingSearch}
                onChange={(e) => setRatingSearch(e.target.value)}
                className="input-field"
                style={{ minWidth: '260px', fontSize: '0.85rem', padding: '8px 12px' }}
              />
            </div>

            {/* Lista de Avaliações */}
            {filtered.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '48px 20px', color: 'var(--text-muted)' }}>
                <Star size={44} color="#0B1628" style={{ margin: '0 auto 12px', opacity: 0.5 }} />
                <p style={{ fontSize: '1rem', fontWeight: 700, color: '#fff' }}>Nenhuma avaliação encontrada</p>
                <p style={{ fontSize: '0.82rem', marginTop: '4px' }}>
                  {ratingScoreFilter !== 'all' ? 'Não há registros com este filtro.' : 'As avaliações aparecerão aqui conforme as corridas forem concluídas.'}
                </p>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {filtered.map(item => {
                  const isLow = item.score <= 3;
                  const targetDriver = drivers.find(d => d.id === item.toUserId || d.userId === item.toUserId);

                  return (
                    <div
                      key={item.id}
                      style={{
                        padding: '18px',
                        borderRadius: '6px',
                        background: isLow ? 'rgba(179,38,30, 0.04)' : 'rgba(255, 255, 255, 0.02)',
                        border: `1px solid ${isLow ? 'rgba(179,38,30, 0.35)' : 'rgba(255, 255, 255, 0.08)'}`,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '12px'
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                          <div style={{ display: 'flex', gap: '3px' }}>
                            {[1, 2, 3, 4, 5].map(s => (
                              <Star
                                key={s}
                                size={17}
                                fill={s <= item.score ? (isLow ? '#B3261E' : '#058560') : 'transparent'}
                                color={s <= item.score ? (isLow ? '#B3261E' : '#058560') : '#55607A'}
                              />
                            ))}
                          </div>

                          <span style={{
                            fontSize: '0.78rem',
                            fontWeight: 800,
                            padding: '3px 8px',
                            borderRadius: '4px',
                            background: isLow ? 'rgba(179,38,30, 0.2)' : 'rgba(62,142,90, 0.2)',
                            color: isLow ? '#f87171' : '#4CC9A0'
                          }}>
                            {item.score}.0 / 5.0
                          </span>

                          <span style={{ fontSize: '0.78rem', color: '#8A94A8' }}>
                            Corrida #{item.rideId.slice(-6)}
                          </span>
                        </div>

                        <span style={{ fontSize: '0.76rem', color: '#6B7690' }}>
                          {new Date(item.createdAt).toLocaleString('pt-BR')}
                        </span>
                      </div>

                      {/* Relação Avaliador -> Avaliado */}
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '10px' }}>
                        <div style={{ padding: '8px 12px', borderRadius: '4px', background: 'rgba(255, 255, 255, 0.02)', border: '1px solid rgba(255, 255, 255, 0.04)' }}>
                          <div style={{ fontSize: '0.68rem', color: '#8A94A8', fontWeight: 700, textTransform: 'uppercase' }}>Avaliador</div>
                          <div style={{ fontSize: '0.85rem', fontWeight: 700, color: '#fff', marginTop: '2px' }}>{item.fromUserName}</div>
                        </div>

                        <div style={{ padding: '8px 12px', borderRadius: '4px', background: 'rgba(255, 255, 255, 0.02)', border: '1px solid rgba(255, 255, 255, 0.04)' }}>
                          <div style={{ fontSize: '0.68rem', color: '#8A94A8', fontWeight: 700, textTransform: 'uppercase' }}>Avaliado</div>
                          <div style={{ fontSize: '0.85rem', fontWeight: 700, color: '#8FA3C0', marginTop: '2px' }}>{item.toUserName}</div>
                        </div>
                      </div>

                      {/* Comentário */}
                      <div style={{
                        background: 'var(--bg-glass)',
                        border: '1px solid var(--border-subtle)',
                        borderRadius: '6px',
                        padding: '12px 14px',
                        fontSize: '0.86rem',
                        color: item.comment ? 'var(--text-primary)' : 'var(--text-muted)',
                        fontStyle: item.comment ? 'normal' : 'italic'
                      }}>
                        {item.comment ? `"${item.comment}"` : 'Sem comentário adicional por escrito.'}
                      </div>

                      {/* Ações Moderativas em caso de Nota Baixa */}
                      {isLow && (
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', paddingTop: '8px', borderTop: '1px solid rgba(179,38,30, 0.2)' }}>
                          <span style={{ fontSize: '0.74rem', color: '#fca5a5', fontWeight: 600 }}>
                            <IcTriangleAlert size={14} style={{ verticalAlign: '-2px', flexShrink: 0 }} /> Nota insatisfatória. Ações disciplinares disponíveis:
                          </span>

                          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              onClick={async () => {
                                await dbCreateRideReport({
                                  id: 'rep_' + Date.now(),
                                  rideId: item.rideId,
                                  reporterId: item.fromUserId,
                                  reporterName: item.fromUserName || 'Usuário',
                                  reporterRole: 'client',
                                  category: 'driver_behavior',
                                  categoryLabel: 'Padrão de Atendimento',
                                  description: `Nota Baixa (${item.score} Estrelas)\nFeedback: ${item.comment || 'Sem comentário'}\nAvaliado: ${item.toUserName}`,
                                  status: 'in_review',
                                  createdAt: Date.now()
                                });
                                showToast(`Ocorrência de advertência registrada com sucesso!`, 'info');
                                loadAdminData();
                              }}
                              className="btn-outline"
                              style={{ padding: '4px 10px', fontSize: '0.74rem', color: '#058560', borderColor: 'rgba(185,134,0, 0.4)' }}
                            >
                              Registrar Advertência
                            </button>

                            {targetDriver && (
                              <button
                                type="button"
                                onClick={() => {
                                  showConfirm(
                                    `Deseja suspender temporariamente o motorista ${targetDriver.fullName}? O cadastro ficará 'Em Revisão' para apuração de conduta.`,
                                    async () => {
                                      await dbAdminUpdateDriverStatus(targetDriver.id, 'under_review');
                                      showToast(`Motorista ${targetDriver.fullName} suspenso para revisão!`, 'warning');
                                      loadAdminData();
                                    },
                                    undefined,
                                    { title: 'Suspender Motorista Preventivamente', confirmLabel: 'Suspender', cancelLabel: 'Cancelar' }
                                  );
                                }}
                                className="btn-outline"
                                style={{ padding: '4px 10px', fontSize: '0.74rem', color: '#B3261E', borderColor: 'rgba(179,38,30, 0.4)' }}
                              >
                                Suspender Motorista
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })()}

      {/* SUB-ABA 5: CONFIGURAÇÕES DO SISTEMA (PUSH, GATEWAY, TARIFAS, REGRAS) */}
      {activeSubTab === 'settings' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
          
          {/* Header & Ação de Salvar */}
          <div className="glass-panel" style={{
            padding: '20px 24px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '14px',
            background: 'rgba(217,119,6, 0.1)',
            borderColor: 'rgba(185,134,0, 0.3)'
          }}>
            <div>
              <h3 style={{ fontSize: '1.25rem', fontWeight: 800, color: '#fff', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Settings size={22} color="#058560" />
                Configurações Gerais da Plataforma
              </h3>
              <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
                Gerencie notificações Push Firebase, regras de disparo, gateways de pagamento e comissões.
              </p>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              {saveSuccessNotice && (
                <span style={{
                  fontSize: '0.8rem',
                  color: '#058560',
                  background: 'rgba(6,162,115, 0.15)',
                  padding: '6px 12px',
                  borderRadius: '4px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  fontWeight: 700
                }}>
                  <CheckCircle2 size={16} /> Configurações salvas!
                </span>
              )}
              <button
                onClick={handleSaveAllSettings}
                disabled={isSavingSettings}
                className="btn-primary"
                style={{
                  padding: '10px 20px',
                  fontSize: '0.9rem',
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  background: '#058560',
                  color: '#000',
                  boxShadow: '0 4px 14px rgba(185,134,0, 0.4)'
                }}
              >
                <Save size={18} />
                <span>{isSavingSettings ? 'Salvando...' : 'Salvar Alterações'}</span>
              </button>
            </div>
          </div>

          {/* GRID: SEÇÃO 1 - NOTIFICAÇÕES PUSH FIREBASE & REGRAS */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: '20px' }}>
            
            {/* CARD 1: CREDENCIAIS FIREBASE FCM */}
            <div className="glass-panel" style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <div style={{
                    background: 'rgba(217,119,6, 0.15)',
                    padding: '8px',
                    borderRadius: '4px',
                    color: '#058560'
                  }}>
                    <Bell size={20} />
                  </div>
                  <div>
                    <h4 style={{ fontSize: '1rem', fontWeight: 700 }}>Push Notificações (Firebase FCM)</h4>
                    <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Envio em segundo plano para celulares e web</p>
                  </div>
                </div>

                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '0.8rem', fontWeight: 700 }}>
                  <input
                    type="checkbox"
                    checked={systemSettings.firebase.enabled}
                    onChange={(e) => setSystemSettings(prev => ({
                      ...prev,
                      firebase: { ...prev.firebase, enabled: e.target.checked }
                    }))}
                    style={{ width: '16px', height: '16px', accentColor: '#058560' }}
                  />
                  <span>{systemSettings.firebase.enabled ? 'Ativado' : 'Desativado'}</span>
                </label>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                {/* 1. Status do Admin SDK e do Projeto */}
                <div style={{
                  background: theme === 'light' ? 'rgba(62,142,90, 0.1)' : 'rgba(62,142,90, 0.08)',
                  border: theme === 'light' ? '1px solid rgba(62,142,90, 0.4)' : '1px solid rgba(62,142,90, 0.25)',
                  borderRadius: '6px',
                  padding: '12px 16px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '10px'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <div style={{
                      width: '32px',
                      height: '32px',
                      borderRadius: '4px',
                      background: 'rgba(6,162,115, 0.2)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: '#058560'
                    }}>
                      <CheckCircle2 size={18} />
                    </div>
                    <div>
                      <div style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                        Firebase Conectado • Projeto: <strong style={{ color: '#058560' }}>{systemSettings.firebase.projectId || 'drivehora'}</strong>
                      </div>
                      <div style={{ fontSize: '0.72rem', color: theme === 'light' ? '#55607A' : '#8A94A8' }}>
                        Admin SDK: firebase-adminsdk-fbsvc@drivehora.iam.gserviceaccount.com
                      </div>
                    </div>
                  </div>
                  <span style={{
                    fontSize: '0.7rem',
                    padding: '3px 10px',
                    borderRadius: '4px',
                    background: '#058560',
                    color: '#000',
                    fontWeight: 800
                  }}>
                    CREDENCIAIS ATIVAS <IcCircleCheck size={14} style={{ verticalAlign: '-2px', flexShrink: 0 }} />
                  </span>
                </div>

                {/* 2. Resumo das Chaves Já Integradas */}
                <div style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                  gap: '10px',
                  background: theme === 'light' ? '#F4F7FC' : 'rgba(255, 255, 255, 0.02)',
                  padding: '12px',
                  borderRadius: '6px',
                  border: theme === 'light' ? '1px solid #E2E8F0' : '1px solid rgba(255, 255, 255, 0.06)'
                }}>
                  <div>
                    <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', display: 'block' }}>Messaging Sender ID</span>
                    <strong style={{ fontSize: '0.8rem', color: 'var(--text-primary)' }}>
                      {systemSettings.firebase.messagingSenderId || '1017992679969'}
                    </strong>
                  </div>
                  <div>
                    <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', display: 'block' }}>Web API Key</span>
                    <strong style={{ fontSize: '0.8rem', color: 'var(--text-primary)' }}>
                      {systemSettings.firebase.apiKey ? `${systemSettings.firebase.apiKey.substring(0, 14)}...` : 'AIzaSyCXJFdo...'}
                    </strong>
                  </div>
                  <div>
                    <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', display: 'block' }}>App ID (Web)</span>
                    <strong style={{ fontSize: '0.8rem', color: 'var(--text-primary)' }}>
                      {systemSettings.firebase.appId ? `${systemSettings.firebase.appId.substring(0, 16)}...` : '1:1017992679969...'}
                    </strong>
                  </div>
                  <div>
                    <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', display: 'block' }}>Auth Domain</span>
                    <strong style={{ fontSize: '0.8rem', color: 'var(--text-primary)' }}>
                      {systemSettings.firebase.authDomain || 'drivehora.firebaseapp.com'}
                    </strong>
                  </div>
                </div>

                {/* 3. CAMPO PRINCIPAL: O QUE FALTA DEFINIR (VAPID KEY) */}
                <div style={{
                  background: !systemSettings.firebase.vapidKey 
                    ? (theme === 'light' ? '#fffbeb' : 'rgba(185,134,0, 0.08)') 
                    : (theme === 'light' ? '#F1FAF6' : 'rgba(62,142,90, 0.05)'),
                  border: !systemSettings.firebase.vapidKey 
                    ? (theme === 'light' ? '1px solid #fcd34d' : '1px solid rgba(185,134,0, 0.4)') 
                    : (theme === 'light' ? '1px solid #86efac' : '1px solid rgba(62,142,90, 0.3)'),
                  borderRadius: '6px',
                  padding: '14px 16px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px'
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <label style={{ fontSize: '0.8rem', fontWeight: 700, color: !systemSettings.firebase.vapidKey ? '#7A4423' : '#046C4E', display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <span>{!systemSettings.firebase.vapidKey ? 'PENDENTE:' : 'CONFIGURADO:'}</span>
                      <span>Chave VAPID (Web Push Certificate)</span>
                    </label>
                    <span style={{
                      fontSize: '0.68rem',
                      padding: '2px 8px',
                      borderRadius: '4px',
                      background: !systemSettings.firebase.vapidKey ? 'rgba(185,134,0, 0.2)' : 'rgba(62,142,90, 0.2)',
                      color: !systemSettings.firebase.vapidKey ? (theme === 'light' ? '#b45309' : '#058560') : '#058560',
                      fontWeight: 800
                    }}>
                      {!systemSettings.firebase.vapidKey ? 'Único Campo Faltante' : 'Pronto para Uso'}
                    </span>
                  </div>

                  <p style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', margin: 0, lineHeight: 1.4 }}>
                    Gere no Firebase Console em: <em>Configurações do Projeto &gt; Cloud Messaging &gt; Certificados do Web Push &gt; Gerar par de chaves</em> e cole o código abaixo:
                  </p>

                  <input
                    type="text"
                    placeholder="Cole aqui a chave pública (começa com BDx_... ou BN...)"
                    value={systemSettings.firebase.vapidKey}
                    onChange={(e) => setSystemSettings(prev => ({
                      ...prev,
                      firebase: { ...prev.firebase, vapidKey: e.target.value }
                    }))}
                    className="input-field"
                    style={{
                      width: '100%',
                      fontSize: '0.85rem',
                      borderColor: !systemSettings.firebase.vapidKey ? 'rgba(185,134,0, 0.5)' : 'rgba(62,142,90, 0.4)',
                      background: theme === 'light' ? '#ffffff' : 'rgba(0, 0, 0, 0.3)',
                      color: 'var(--text-primary)'
                    }}
                  />
                </div>

                {/* Botões de Ação */}
                <div style={{ display: 'flex', gap: '10px', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', paddingTop: '4px' }}>
                  <button
                    onClick={handleTestFirebasePush}
                    disabled={testPushStatus === 'sending'}
                    className="btn-outline"
                    style={{
                      fontSize: '0.8rem',
                      padding: '8px 16px',
                      borderColor: '#0B1628',
                      color: theme === 'light' ? '#0B1628' : '#8A94A8',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px'
                    }}
                  >
                    <Send size={14} />
                    <span>{testPushStatus === 'sending' ? 'Executando Diagnóstico & Disparo...' : 'Testar Envio de Notificação'}</span>
                  </button>

                  <button
                    onClick={handleSaveAllSettings}
                    disabled={isSavingSettings}
                    className="btn-primary"
                    style={{
                      fontSize: '0.8rem',
                      padding: '8px 20px',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px'
                    }}
                  >
                    <Save size={14} />
                    <span>{isSavingSettings ? 'Gravando no Banco...' : 'Salvar Configurações'}</span>
                  </button>
                </div>

                {/* PAINEL DE DIAGNÓSTICO DO TESTE PUSH */}
                {pushDiagnostic && (
                  <div style={{
                    borderRadius: '6px',
                    padding: '12px 14px',
                    background: pushDiagnostic.success
                      ? (theme === 'light' ? '#F1FAF6' : 'rgba(62,142,90, 0.1)')
                      : (theme === 'light' ? '#fef2f2' : 'rgba(179,38,30, 0.1)'),
                    border: pushDiagnostic.success
                      ? (theme === 'light' ? '1px solid #86efac' : '1px solid rgba(62,142,90, 0.35)')
                      : (theme === 'light' ? '1px solid #fca5a5' : '1px solid rgba(179,38,30, 0.35)'),
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px'
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        {pushDiagnostic.success ? (
                          <CheckCircle2 size={16} color="#058560" />
                        ) : (
                          <AlertTriangle size={16} color="#B3261E" />
                        )}
                        <strong style={{
                          fontSize: '0.82rem',
                          color: pushDiagnostic.success ? (theme === 'light' ? '#15803d' : '#B7E6D6') : '#B3261E'
                        }}>
                          {pushDiagnostic.success ? 'Diagnóstico Positivo: Notificação Enviada!' : 'Falha no Diagnóstico de Push'}
                        </strong>
                      </div>
                      <span style={{
                        fontSize: '0.7rem',
                        fontWeight: 700,
                        padding: '2px 8px',
                        borderRadius: '4px',
                        background: pushDiagnostic.permission === 'granted' ? 'rgba(62,142,90, 0.2)' : 'rgba(179,38,30, 0.2)',
                        color: pushDiagnostic.permission === 'granted' ? '#058560' : '#B3261E'
                      }}>
                        Permissão no Navegador: {pushDiagnostic.permission === 'granted' ? 'Concedida' : pushDiagnostic.permission}
                      </span>
                    </div>

                    {pushDiagnostic.error && (
                      <p style={{ fontSize: '0.74rem', color: theme === 'light' ? '#7A1812' : '#fca5a5', margin: 0, lineHeight: 1.4 }}>
                        {pushDiagnostic.error}
                      </p>
                    )}

                    {pushDiagnostic.token && (
                      <div style={{
                        background: theme === 'light' ? '#ffffff' : 'rgba(0, 0, 0, 0.3)',
                        borderRadius: '4px',
                        padding: '8px 10px',
                        border: theme === 'light' ? '1px solid #E2E8F0' : '1px solid rgba(255, 255, 255, 0.08)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '8px'
                      }}>
                        <div style={{ overflow: 'hidden' }}>
                          <span style={{ fontSize: '0.65rem', color: 'var(--text-secondary)', display: 'block' }}>
                            <IcKey size={14} style={{ verticalAlign: '-2px', flexShrink: 0 }} /> Device Token FCM Gerado para este Navegador:
                          </span>
                          <span style={{
                            fontSize: '0.72rem',
                            fontFamily: 'monospace',
                            color: theme === 'light' ? '#0B1628' : '#EAF0F7',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            display: 'block'
                          }}>
                            {pushDiagnostic.token.substring(0, 32)}...{pushDiagnostic.token.substring(pushDiagnostic.token.length - 12)}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            if (pushDiagnostic.token) {
                              navigator.clipboard.writeText(pushDiagnostic.token);
                              setCopiedTokenId('diagnostic');
                              setTimeout(() => setCopiedTokenId(null), 3000);
                            }
                          }}
                          className="btn-outline"
                          style={{
                            padding: '4px 10px',
                            fontSize: '0.72rem',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '4px',
                            flexShrink: 0
                          }}
                        >
                          {copiedTokenId === 'diagnostic' ? <CheckCheck size={12} color="#058560" /> : <Copy size={12} />}
                          <span>{copiedTokenId === 'diagnostic' ? 'Copiado!' : 'Copiar'}</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>

            </div>

            {/* CARD 2: REGRAS E MATRIZ DE EVENTOS NOTIFICÁVEIS */}
            <div className="glass-panel" style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div style={{
                  background: 'rgba(11, 22, 40, 0.15)',
                  padding: '8px',
                  borderRadius: '4px',
                  color: '#55607A'
                }}>
                  <Sliders size={20} />
                </div>
                <div>
                  <h4 style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--text-primary)' }}>Central de Regras de Notificação</h4>
                  <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Defina exatamente quais eventos disparam alertas</p>
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '6px' }}>
                {[
                  { key: 'notifyNewRideToDrivers', label: 'Nova solicitação de corrida para motoristas próximos', desc: 'Alerta com som e push para motoristas online' },
                  { key: 'notifyRideAcceptedToClient', label: 'Motorista aceitou a corrida para o passageiro', desc: 'Informa nome, veículo e previsão de chegada' },
                  { key: 'notifyDriverArrival', label: 'Motorista chegou ao local de embarque', desc: 'Notifica o passageiro que o carro está aguardando' },
                  { key: 'notifyRideFinished', label: 'Corrida finalizada com resumo financeiro', desc: 'Envia recibo para o passageiro e extrato para o motorista' },
                  { key: 'notifyNewDriverRegistered', label: 'Novo motorista cadastrado (Avisar Admin)', desc: 'Notifica administradores sobre documentos pendentes de análise' },
                  { key: 'notifyChatMessage', label: 'Novas mensagens no chat interno', desc: 'Alerta quando houver mensagem entre passageiro e condutor' },
                  { key: 'notifyScheduledRideReminder', label: '⏰ Lembrete de corrida agendada (30m / 15m)', desc: 'Disparo automático antes do horário da viagem' }
                ].map(rule => {
                  const isChecked = (systemSettings.notificationRules as any)[rule.key];
                  return (
                    <div
                      key={rule.key}
                      onClick={() => setSystemSettings(prev => ({
                        ...prev,
                        notificationRules: {
                          ...prev.notificationRules,
                          [rule.key]: !isChecked
                        }
                      }))}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '12px 16px',
                        borderRadius: '6px',
                        background: isChecked 
                          ? (theme === 'light' ? '#EAF0F8' : 'rgba(11, 22, 40, 0.12)') 
                          : (theme === 'light' ? '#F4F7FC' : 'rgba(255, 255, 255, 0.02)'),
                        border: isChecked 
                          ? (theme === 'light' ? '1px solid #C3D0E3' : '1px solid rgba(11, 22, 40, 0.35)') 
                          : (theme === 'light' ? '1px solid #E2E8F0' : '1px solid rgba(255, 255, 255, 0.06)'),
                        boxShadow: theme === 'light' ? '0 1px 3px rgba(0, 0, 0, 0.04)' : 'none',
                        cursor: 'pointer',
                        transition: 'all 0.15s'
                      }}
                    >
                      <div style={{ paddingRight: '10px' }}>
                        <div style={{ fontSize: '0.86rem', fontWeight: 700, color: 'var(--text-primary)' }}>{rule.label}</div>
                        <div style={{ fontSize: '0.74rem', color: theme === 'light' ? '#55607A' : '#8A94A8', marginTop: '2px' }}>{rule.desc}</div>
                      </div>
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => {}}
                        style={{ width: '18px', height: '18px', accentColor: '#0B1628', cursor: 'pointer', flexShrink: 0 }}
                      />
                    </div>
                  );
                })}
              </div>
            </div>

            {/* CARD 2.1: DISPARO MANUAL DE NOTIFICAÇÕES (PASSAGEIROS OU MOTORISTAS) */}
            <div className="glass-panel" style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <div style={{
                    background: 'rgba(11, 22, 40, 0.15)',
                    padding: '8px',
                    borderRadius: '4px',
                    color: '#55607A'
                  }}>
                    <SendHorizontal size={20} />
                  </div>
                  <div>
                    <h4 style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--text-primary)' }}>Disparo Manual de Notificações</h4>
                    <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                      Envie comunicados, avisos ou alertas em tempo real para grupos ou usuários específicos
                    </p>
                  </div>
                </div>

                <span style={{
                  fontSize: '0.72rem',
                  fontWeight: 700,
                  background: 'rgba(11, 22, 40, 0.1)',
                  color: '#55607A',
                  padding: '4px 10px',
                  borderRadius: '4px',
                  border: '1px solid rgba(11, 22, 40, 0.25)'
                }}>
                  Broadcast Realtime + Push FCM
                </span>
              </div>

              {/* Formulário de Disparo */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginTop: '4px' }}>
                
                {/* Seleção do Público Alvo */}
                <div>
                  <label style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-secondary)', display: 'block', marginBottom: '6px' }}>
                    Destinatários da Notificação:
                  </label>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '8px' }}>
                    {[
                      { key: 'all', label: 'Todos', desc: 'Passageiros e Motoristas' },
                      { key: 'drivers', label: 'Motoristas', desc: 'Apenas condutores' },
                      { key: 'clients', label: 'Passageiros', desc: 'Apenas clientes' }
                    ].map(targetOpt => (
                      <button
                        key={targetOpt.key}
                        type="button"
                        onClick={() => setManualTarget(targetOpt.key)}
                        style={{
                          padding: '8px 12px',
                          borderRadius: '4px',
                          border: manualTarget === targetOpt.key
                            ? '2px solid #0B1628'
                            : (theme === 'light' ? '1px solid #CBD5E1' : '1px solid rgba(255, 255, 255, 0.1)'),
                          background: manualTarget === targetOpt.key
                            ? (theme === 'light' ? '#e0e7ff' : 'rgba(11, 22, 40, 0.25)')
                            : (theme === 'light' ? '#F4F7FC' : 'rgba(255, 255, 255, 0.03)'),
                          cursor: 'pointer',
                          textAlign: 'left',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '2px',
                          transition: 'all 0.15s'
                        }}
                      >
                        <strong style={{ fontSize: '0.8rem', color: manualTarget === targetOpt.key ? '#0B1628' : 'var(--text-primary)' }}>
                          {targetOpt.label}
                        </strong>
                        <span style={{ fontSize: '0.68rem', color: 'var(--text-secondary)' }}>
                          {targetOpt.desc}
                        </span>
                      </button>
                    ))}
                  </div>

                  {/* Opção de Selecionar Usuário Específico */}
                  <div style={{ marginTop: '10px' }}>
                    <select
                      value={manualTarget}
                      onChange={(e) => setManualTarget(e.target.value)}
                      className="input-field"
                      style={{
                        width: '100%',
                        fontSize: '0.82rem',
                        padding: '8px 12px',
                        background: theme === 'light' ? '#ffffff' : 'rgba(0, 0, 0, 0.3)',
                        borderColor: manualTarget !== 'all' && manualTarget !== 'drivers' && manualTarget !== 'clients' ? '#0B1628' : undefined
                      }}
                    >
                      <option value="all"><IcUsers size={14} style={{ verticalAlign: '-2px', flexShrink: 0 }} /> Seleção Direta: Todos os Usuários</option>
                      <option value="drivers"><IcCar size={14} style={{ verticalAlign: '-2px', flexShrink: 0 }} /> Seleção Direta: Apenas Motoristas</option>
                      <option value="clients"><IcHand size={14} style={{ verticalAlign: '-2px', flexShrink: 0 }} /> Seleção Direta: Apenas Passageiros</option>
                      <optgroup label="── Destinatário Individual (Tokens Registrados) ──">
                        {recentTokens.map(tok => (
                          <option key={tok.userId} value={tok.userId}>
                            {tok.role === 'driver' ? '[Motorista]' : tok.role === 'admin' ? '[Admin]' : '[Passageiro]'} {tok.name} ({tok.email || tok.phone || tok.userId.substring(0, 8)})
                          </option>
                        ))}
                      </optgroup>
                    </select>
                  </div>
                </div>

                {/* Título e Som */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '10px' }}>
                  <div>
                    <label style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-secondary)', display: 'block', marginBottom: '4px' }}>
                      Título do Alerta:
                    </label>
                    <input
                      type="text"
                      placeholder="Ex: DriveHora: Aviso da Central"
                      value={manualTitle}
                      onChange={(e) => setManualTitle(e.target.value)}
                      className="input-field"
                      style={{ width: '100%', fontSize: '0.85rem' }}
                    />
                  </div>

                  <div>
                    <label style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-secondary)', display: 'block', marginBottom: '4px' }}>
                      Som de Alerta:
                    </label>
                    <select
                      value={manualSound}
                      onChange={(e) => setManualSound(e.target.value as any)}
                      className="input-field"
                      style={{ width: '100%', fontSize: '0.85rem' }}
                    >
                      <option value="new_ride_a">Som A: Nova Corrida (Oficial)</option>
                      <option value="accepted_a">Som B: Corrida Aceita</option>
                      <option value="finished_a">Som C: Corrida Finalizada</option>
                      <option value="time_alert">Som D: Alerta de Tempo</option>
                    </select>
                  </div>
                </div>

                {/* Mensagem / Conteúdo */}
                <div>
                  <label style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-secondary)', display: 'block', marginBottom: '4px' }}>
                    Conteúdo da Mensagem:
                  </label>
                  <textarea
                    rows={3}
                    placeholder="Digite a mensagem que será exibida na tela e no push dos usuários selecionados..."
                    value={manualBody}
                    onChange={(e) => setManualBody(e.target.value)}
                    className="input-field"
                    style={{ width: '100%', fontSize: '0.85rem', resize: 'vertical' }}
                  />
                </div>

                {/* Botão de Disparo */}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px', paddingTop: '4px' }}>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                    Alvo atual: <strong>{
                      manualTarget === 'all' ? 'Todos os usuários' :
                      manualTarget === 'drivers' ? 'Todos os motoristas' :
                      manualTarget === 'clients' ? 'Todos os passageiros' :
                      (recentTokens.find(t => t.userId === manualTarget)?.name || 'Usuário específico')
                    }</strong>
                  </div>

                  <button
                    type="button"
                    onClick={handleSendManualNotification}
                    disabled={isSendingManual || !manualTitle.trim() || !manualBody.trim()}
                    className="btn-primary"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      padding: '10px 22px',
                      fontSize: '0.85rem',
                      fontWeight: 700,
                      background: '#0B1628',
                      boxShadow: '0 4px 14px rgba(11, 22, 40, 0.4)'
                    }}
                  >
                    <SendHorizontal size={16} />
                    <span>{isSendingManual ? 'Disparando Notificações...' : 'Disparar Notificação Agora'}</span>
                  </button>
                </div>

                {manualSendResult && (
                  <div style={{
                    padding: '8px 12px',
                    borderRadius: '4px',
                    fontSize: '0.78rem',
                    fontWeight: 600,
                    background: manualSendResult.success ? 'rgba(62,142,90, 0.15)' : 'rgba(179,38,30, 0.15)',
                    color: manualSendResult.success ? '#058560' : '#B3261E',
                    border: manualSendResult.success ? '1px solid rgba(62,142,90, 0.3)' : '1px solid rgba(179,38,30, 0.3)'
                  }}>
                    {manualSendResult.success ? '' : ''} {manualSendResult.message}
                  </div>
                )}
              </div>
            </div>

            {/* CARD 2.2: DEVICE TOKENS RECENTES & DISPOSITIVOS CONECTADOS */}
            <div className="glass-panel" style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <div style={{
                    background: 'rgba(6,162,115, 0.15)',
                    padding: '8px',
                    borderRadius: '4px',
                    color: '#058560'
                  }}>
                    <Smartphone size={20} />
                  </div>
                  <div>
                    <h4 style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                      Device Tokens Recentes ({recentTokens.length})
                    </h4>
                    <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                      Dispositivos com Push FCM ativo registrados no banco de dados
                    </p>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={handleRegisterCurrentDevice}
                    disabled={isRegisteringDevice}
                    className="btn-primary"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      fontSize: '0.78rem',
                      padding: '6px 14px',
                      background: '#058560',
                      color: '#fff',
                      border: 'none',
                      borderRadius: '4px',
                      fontWeight: 700,
                      cursor: 'pointer'
                    }}
                  >
                    <Smartphone size={14} className={isRegisteringDevice ? 'spin' : ''} />
                    <span>{isRegisteringDevice ? 'Conectando...' : 'Conectar Este Aparelho'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={loadRecentTokens}
                    disabled={isLoadingTokens}
                    className="btn-outline"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      fontSize: '0.78rem',
                      padding: '6px 14px'
                    }}
                  >
                    <RefreshCw size={14} className={isLoadingTokens ? 'spin' : ''} />
                    <span>{isLoadingTokens ? 'Atualizando...' : 'Atualizar Lista'}</span>
                  </button>
                </div>
              </div>

              {recentTokens.length === 0 ? (
                <div style={{
                  padding: '30px 20px',
                  borderRadius: '6px',
                  background: theme === 'light' ? '#F4F7FC' : 'rgba(255, 255, 255, 0.02)',
                  border: theme === 'light' ? '1px dashed #CBD5E1' : '1px dashed rgba(255, 255, 255, 0.1)',
                  textAlign: 'center',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: '12px'
                }}>
                  <Smartphone size={36} style={{ opacity: 0.4, color: '#058560' }} />
                  <div>
                    <strong style={{ fontSize: '0.92rem', color: 'var(--text-primary)', display: 'block', marginBottom: '4px' }}>
                      Nenhum device token registrado ainda
                    </strong>
                    <p style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', maxWidth: '440px', margin: 0 }}>
                      Clique no botão abaixo para gerar o token FCM deste aparelho agora ou aguarde passageiros e motoristas logarem no sistema.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleRegisterCurrentDevice}
                    disabled={isRegisteringDevice}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '8px',
                      padding: '8px 18px',
                      borderRadius: '4px',
                      background: '#058560',
                      color: '#fff',
                      border: 'none',
                      fontWeight: 700,
                      fontSize: '0.82rem',
                      cursor: 'pointer'
                    }}
                  >
                    <Smartphone size={15} />
                    <span>{isRegisteringDevice ? 'Conectando Dispositivo...' : 'Conectar Este Aparelho Agora'}</span>
                  </button>
                </div>
              ) : (
                <div style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                  maxHeight: '360px',
                  overflowY: 'auto'
                }}>
                  {recentTokens.map((tok, idx) => (
                    <div
                      key={tok.userId || idx}
                      style={{
                        padding: '12px 14px',
                        borderRadius: '4px',
                        background: theme === 'light' ? '#ffffff' : 'rgba(255, 255, 255, 0.03)',
                        border: theme === 'light' ? '1px solid #E2E8F0' : '1px solid rgba(255, 255, 255, 0.06)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        flexWrap: 'wrap',
                        gap: '10px'
                      }}
                    >
                      {/* Dados do Usuário */}
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: '180px' }}>
                        <div style={{
                          width: '32px',
                          height: '32px',
                          borderRadius: '4px',
                          background: tok.role === 'driver' ? 'rgba(62,142,90, 0.15)' : tok.role === 'admin' ? 'rgba(139, 92, 246, 0.15)' : 'rgba(34,80,107, 0.15)',
                          color: tok.role === 'driver' ? '#058560' : tok.role === 'admin' ? '#8b5cf6' : '#1E3A5F',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontSize: '0.75rem',
                          fontWeight: 800
                        }}>
                          {tok.role === 'driver' ? <IcCar size={14} /> : tok.role === 'admin' ? <IcShieldCheck size={14} /> : <IcHand size={14} />}
                        </div>
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <strong style={{ fontSize: '0.82rem', color: 'var(--text-primary)' }}>
                              {tok.name}
                            </strong>
                            <span style={{
                              fontSize: '0.62rem',
                              fontWeight: 700,
                              textTransform: 'uppercase',
                              padding: '1px 6px',
                              borderRadius: '4px',
                              background: tok.role === 'driver' ? '#dcfce7' : tok.role === 'admin' ? '#f3e8ff' : '#dbeafe',
                              color: tok.role === 'driver' ? '#15803d' : tok.role === 'admin' ? '#7e22ce' : '#0B1628'
                            }}>
                              {tok.role === 'driver' ? 'Motorista' : tok.role === 'admin' ? 'Admin' : 'Passageiro'}
                            </span>
                          </div>
                          <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>
                            {tok.email || tok.deviceInfo}
                          </span>
                        </div>
                      </div>

                      {/* Token e Ações */}
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <div style={{
                          padding: '4px 8px',
                          borderRadius: '4px',
                          background: theme === 'light' ? '#EAF0F7' : 'rgba(0, 0, 0, 0.3)',
                          border: theme === 'light' ? '1px solid #CBD5E1' : '1px solid rgba(255, 255, 255, 0.08)',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px'
                        }}>
                          <span style={{
                            fontFamily: 'monospace',
                            fontSize: '0.7rem',
                            color: theme === 'light' ? '#0B1628' : '#CBD5E1'
                          }}>
                            {tok.token ? `${tok.token.substring(0, Math.min(16, tok.token.length))}...${tok.token.substring(Math.max(0, tok.token.length - 8))}` : 'Token Pendente'}
                          </span>
                          <button
                            type="button"
                            title="Copiar Token FCM Completo"
                            onClick={() => {
                              if (tok.token) {
                                navigator.clipboard.writeText(tok.token);
                                setCopiedTokenId(tok.userId);
                                setTimeout(() => setCopiedTokenId(null), 3000);
                              }
                            }}
                            style={{
                              background: 'transparent',
                              border: 'none',
                              cursor: 'pointer',
                              padding: '2px',
                              display: 'flex',
                              alignItems: 'center',
                              color: copiedTokenId === tok.userId ? '#058560' : 'var(--text-secondary)'
                            }}
                          >
                            {copiedTokenId === tok.userId ? <CheckCheck size={13} /> : <Copy size={13} />}
                          </button>
                        </div>

                        {/* Botão de Disparo Direto */}
                        <button
                          type="button"
                          onClick={() => {
                            setManualTarget(tok.userId);
                            showToast(`Destinatário definido para ${tok.name}. Preencha a mensagem acima!`, 'info');
                          }}
                          className="btn-outline"
                          style={{
                            fontSize: '0.72rem',
                            padding: '4px 10px',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '4px'
                          }}
                        >
                          <Send size={11} />
                          <span>Notificar</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

          </div>

          {/* GRID: SEÇÃO 2 - GATEWAYS DE PAGAMENTO & TARIFAS */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: '20px' }}>
            
            {/* CARD 3: GATEWAYS DE PAGAMENTO & SPLIT */}
            <div className="glass-panel" style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div style={{
                  background: 'rgba(6,162,115, 0.15)',
                  padding: '8px',
                  borderRadius: '4px',
                  color: '#058560'
                }}>
                  <CreditCard size={20} />
                </div>
                <div>
                  <h4 style={{ fontSize: '1rem', fontWeight: 700 }}>Gateway de Pagamentos & Split Automático</h4>
                  <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Cobrança Pix/Cartão e repasse automático</p>
                </div>
              </div>

              {/* Seletor de Gateway */}
              <div>
                <label style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block', marginBottom: '6px' }}>
                  Gateway Ativo
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
                  {[
                    { id: 'asaas', name: 'Asaas (Recomendado)' },
                    { id: 'mercadopago', name: 'Mercado Pago' },
                    { id: 'stripe', name: 'Stripe' }
                  ].map(gw => (
                    <button
                      key={gw.id}
                      type="button"
                      onClick={() => setSystemSettings(prev => ({
                        ...prev,
                        paymentGateway: { ...prev.paymentGateway, activeGateway: gw.id as any }
                      }))}
                      style={{
                        padding: '10px',
                        borderRadius: '4px',
                        border: systemSettings.paymentGateway.activeGateway === gw.id ? '2px solid #058560' : '1px solid var(--border-subtle)',
                        background: systemSettings.paymentGateway.activeGateway === gw.id ? 'rgba(62,142,90, 0.15)' : 'rgba(255, 255, 255, 0.03)',
                        color: systemSettings.paymentGateway.activeGateway === gw.id ? '#058560' : 'var(--text-secondary)',
                        fontWeight: 700,
                        fontSize: '0.75rem',
                        cursor: 'pointer'
                      }}
                    >
                      {gw.name}
                    </button>
                  ))}
                </div>
              </div>

              {/* Ambiente */}
              <div style={{ display: 'flex', gap: '10px' }}>
                <button
                  type="button"
                  onClick={() => setSystemSettings(prev => ({
                    ...prev,
                    paymentGateway: { ...prev.paymentGateway, environment: 'sandbox' }
                  }))}
                  style={{
                    flex: 1,
                    padding: '8px',
                    borderRadius: '4px',
                    fontSize: '0.75rem',
                    fontWeight: 700,
                    border: '1px solid var(--border-subtle)',
                    background: systemSettings.paymentGateway.environment === 'sandbox' ? '#058560' : 'transparent',
                    color: systemSettings.paymentGateway.environment === 'sandbox' ? '#000' : 'var(--text-secondary)',
                    cursor: 'pointer'
                  }}
                >
                  Ambiente Sandbox (Testes)
                </button>
                <button
                  type="button"
                  onClick={() => setSystemSettings(prev => ({
                    ...prev,
                    paymentGateway: { ...prev.paymentGateway, environment: 'production' }
                  }))}
                  style={{
                    flex: 1,
                    padding: '8px',
                    borderRadius: '4px',
                    fontSize: '0.75rem',
                    fontWeight: 700,
                    border: '1px solid var(--border-subtle)',
                    background: systemSettings.paymentGateway.environment === 'production' ? '#058560' : 'transparent',
                    color: systemSettings.paymentGateway.environment === 'production' ? '#fff' : 'var(--text-secondary)',
                    cursor: 'pointer'
                  }}
                >
                  Ambiente Produção (Real)
                </button>
              </div>

              {/* Chaves de API */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {systemSettings.paymentGateway.activeGateway === 'asaas' ? (
                  <div>
                    <label style={{ fontSize: '0.8rem', fontWeight: 700, color: '#E2E8F0', display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '6px' }}>
                      <Key size={15} color="#8FA3C0" />
                      <span>Chave de API do Asaas (API Key / Access Token)</span>
                    </label>
                    <input
                      type="text"
                      placeholder="Ex: $aact_YTU5YTE0M2M6N2Zm... (Cole sua chave de API aqui)"
                      value={systemSettings.paymentGateway.secretKey || systemSettings.paymentGateway.publicKey || ''}
                      onChange={(e) => {
                        const val = e.target.value.trim();
                        const updated = {
                          ...systemSettings,
                          paymentGateway: {
                            ...systemSettings.paymentGateway,
                            secretKey: val,
                            publicKey: val // Sincroniza ambos para compatibilidade total
                          }
                        };
                        setSystemSettings(updated);
                        saveSystemSettings(updated);
                      }}
                      className="input-field"
                      style={{ width: '100%', fontSize: '0.85rem' }}
                    />
                    <div style={{
                      marginTop: '6px',
                      padding: '8px 12px',
                      borderRadius: '4px',
                      background: 'rgba(30,58,95, 0.08)',
                      border: '1px solid rgba(34,80,107, 0.2)',
                      fontSize: '0.74rem',
                      color: '#1E3A5F',
                      lineHeight: 1.4
                    }}>
                      <IcLightbulb size={14} style={{ verticalAlign: '-2px', flexShrink: 0 }} /> <strong>Como obter:</strong> No Asaas, existe <strong>apenas uma chave única</strong> (inicia com <code>$aact_</code>). Acesse sua conta Asaas (Sandbox ou Real), vá em <strong>Minha Conta &gt; Integração &gt; Gerar chave de API</strong> e cole-a acima. Não são necessárias duas chaves para o Asaas.
                    </div>
                  </div>
                ) : (
                  <>
                    <div>
                      <label style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block', marginBottom: '4px' }}>
                        {systemSettings.paymentGateway.activeGateway === 'stripe' ? 'Publishable Key (pk_...)' : 'Public Key do Mercado Pago'}
                      </label>
                      <input
                        type="text"
                        placeholder="Chave pública ou identificador"
                        value={systemSettings.paymentGateway.publicKey}
                        onChange={(e) => setSystemSettings(prev => ({
                          ...prev,
                          paymentGateway: { ...prev.paymentGateway, publicKey: e.target.value.trim() }
                        }))}
                        className="input-field"
                        style={{ width: '100%', fontSize: '0.85rem' }}
                      />
                    </div>

                    <div>
                      <label style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block', marginBottom: '4px' }}>
                        {systemSettings.paymentGateway.activeGateway === 'stripe' ? 'Secret Key (sk_...)' : 'Access Token do Mercado Pago'}
                      </label>
                      <PasswordInput
                        
                        placeholder="Chave secreta ou access token"
                        value={systemSettings.paymentGateway.secretKey}
                        onChange={(e) => setSystemSettings(prev => ({
                          ...prev,
                          paymentGateway: { ...prev.paymentGateway, secretKey: e.target.value.trim() }
                        }))}
                        className="input-field"
                        style={{ width: '100%', fontSize: '0.85rem' }}
                      />
                    </div>
                  </>
                )}

                {/* Botões de Testar e Salvar Gateway */}
                <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap', marginTop: '4px' }}>
                  <button
                    type="button"
                    onClick={handleTestGateway}
                    disabled={isTestingGateway}
                    className="btn-outline"
                    style={{
                      padding: '8px 14px',
                      fontSize: '0.8rem',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      color: '#55607A',
                      borderColor: 'rgba(11, 22, 40, 0.4)'
                    }}
                  >
                    <RefreshCw size={14} className={isTestingGateway ? 'animate-spin' : ''} />
                    <span>{isTestingGateway ? 'Testando Conexão...' : 'Testar Conexão com Gateway'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={async () => {
                      await saveSystemSettings(systemSettings);
                      const res = await testGatewayConnection({
                        activeGateway: systemSettings.paymentGateway.activeGateway,
                        environment: systemSettings.paymentGateway.environment,
                        secretKey: systemSettings.paymentGateway.secretKey,
                        publicKey: systemSettings.paymentGateway.publicKey
                      });
                      setGatewayHealthResult(res);
                      if (res.operational) {
                        showToast('Gateway Asaas salvo e ativo em todo o sistema!', 'success');
                      } else {
                        showToast(res.message, 'warning');
                      }
                    }}
                    className="btn-primary"
                    style={{
                      padding: '8px 16px',
                      fontSize: '0.8rem',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px'
                    }}
                  >
                    <Save size={14} />
                    <span>Salvar e Ativar Gateway Imediatamente</span>
                  </button>
                </div>

                {/* Resultado do Teste de Integridade do Gateway */}
                {gatewayHealthResult && (
                  <div style={{
                    padding: '12px 14px',
                    borderRadius: '4px',
                    background: gatewayHealthResult.operational ? 'rgba(62,142,90, 0.12)' : 'rgba(179,38,30, 0.12)',
                    border: `1px solid ${gatewayHealthResult.operational ? 'rgba(62,142,90, 0.3)' : 'rgba(179,38,30, 0.3)'}`,
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '10px'
                  }}>
                    {gatewayHealthResult.operational ? (
                      <CheckCircle2 size={18} color="#058560" style={{ flexShrink: 0, marginTop: '2px' }} />
                    ) : (
                      <AlertTriangle size={18} color="#B3261E" style={{ flexShrink: 0, marginTop: '2px' }} />
                    )}
                    <div>
                      <strong style={{ fontSize: '0.85rem', color: gatewayHealthResult.operational ? '#058560' : '#f87171' }}>
                        {gatewayHealthResult.operational ? 'Gateway Operacional (Sistema Liberado)' : 'Gateway Inoperante (Bloqueio Preventivo Ativo)'}
                      </strong>
                      <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
                        {gatewayHealthResult.message}
                      </p>
                    </div>
                  </div>
                )}

                <div style={{
                  background: 'rgba(255, 255, 255, 0.03)',
                  padding: '10px 14px',
                  borderRadius: '4px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between'
                }}>
                  <div>
                    <strong style={{ fontSize: '0.8rem', color: '#fff' }}>Split Automático (Repasse Direto)</strong>
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>Divide a corrida no momento do pagamento via webhook</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={systemSettings.paymentGateway.enableAutoSplit}
                    onChange={(e) => setSystemSettings(prev => ({
                      ...prev,
                      paymentGateway: { ...prev.paymentGateway, enableAutoSplit: e.target.checked }
                    }))}
                    style={{ width: '16px', height: '16px', accentColor: '#058560' }}
                  />
                </div>
              </div>
            </div>

            {/* CARD 4: TARIFAS, COMISSÕES & BANCO DE DADOS */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              
              {/* Tarifas */}
              <div className="glass-panel" style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <div style={{
                    background: 'rgba(11, 22, 40, 0.15)',
                    padding: '8px',
                    borderRadius: '4px',
                    color: '#55607A'
                  }}>
                    <DollarSign size={20} />
                  </div>
                  <div>
                    <h4 style={{ fontSize: '1rem', fontWeight: 700 }}>Tarifas & Comissões da Plataforma</h4>
                    <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Definições financeiras de repasse</p>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                  <div>
                    <label style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block', marginBottom: '4px' }}>
                      Comissão da Plataforma (%)
                    </label>
                    <input
                      type="number"
                      value={systemSettings.rates.platformCommissionPercent}
                      onChange={(e) => setSystemSettings(prev => ({
                        ...prev,
                        rates: { ...prev.rates, platformCommissionPercent: Number(e.target.value) }
                      }))}
                      className="input-field"
                      style={{ width: '100%', fontSize: '0.85rem' }}
                    />
                  </div>

                  <div>
                    <label style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block', marginBottom: '4px' }}>
                      Tarifa Base Padrão/Hora
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={formatCurrencyInput(systemSettings.rates.defaultHourlyRate)}
                      onChange={(e) => setSystemSettings(prev => ({
                        ...prev,
                        rates: { ...prev.rates, defaultHourlyRate: parseCurrencyInput(e.target.value) }
                      }))}
                      className="input-field"
                      style={{ width: '100%', fontSize: '0.85rem' }}
                    />
                  </div>

                  <div>
                    <label style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block', marginBottom: '4px' }}>
                      Valor Mínimo de Corrida
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={formatCurrencyInput(systemSettings.rates.minRideRate)}
                      onChange={(e) => setSystemSettings(prev => ({
                        ...prev,
                        rates: { ...prev.rates, minRideRate: parseCurrencyInput(e.target.value) }
                      }))}
                      className="input-field"
                      style={{ width: '100%', fontSize: '0.85rem' }}
                    />
                  </div>

                  <div>
                    <label style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block', marginBottom: '4px' }}>
                      Cancelamento Grátis (Minutos)
                    </label>
                    <input
                      type="number"
                      value={systemSettings.rates.freeCancellationMinutes}
                      onChange={(e) => setSystemSettings(prev => ({
                        ...prev,
                        rates: { ...prev.rates, freeCancellationMinutes: Number(e.target.value) }
                      }))}
                      className="input-field"
                      style={{ width: '100%', fontSize: '0.85rem' }}
                    />
                  </div>
                </div>
              </div>

              {/* Domínio & URL do Aplicativo (QR Code & Acessos) */}
              <div className="glass-panel" style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <div style={{
                    background: 'rgba(11, 22, 40, 0.15)',
                    padding: '8px',
                    borderRadius: '4px',
                    color: '#55607A'
                  }}>
                    <Globe size={20} />
                  </div>
                  <div>
                    <h4 style={{ fontSize: '1rem', fontWeight: 700 }}>Domínio & URL do Aplicativo (QR Code)</h4>
                    <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Configuração da URL pública oficial utilizada para gerar o QR Code de acesso mobile</p>
                  </div>
                </div>

                <div>
                  <label style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block', marginBottom: '4px' }}>
                    URL Principal da Aplicação
                  </label>
                  <input
                    type="url"
                    placeholder="https://drivehora.agenc-ia.net"
                    value={systemSettings.appUrl || 'https://drivehora.agenc-ia.net'}
                    onChange={(e) => setSystemSettings(prev => ({
                      ...prev,
                      appUrl: e.target.value
                    }))}
                    className="input-field"
                    style={{ 
                      width: '100%', 
                      fontSize: '0.85rem',
                      background: theme === 'light' ? '#ffffff' : 'var(--bg-surface)',
                      color: 'var(--text-primary)',
                      border: theme === 'light' ? '1px solid #CBD5E1' : '1px solid var(--border-subtle)'
                    }}
                  />
                  <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: '4px', display: 'block' }}>
                    Padrão: <code>https://drivehora.agenc-ia.net</code> (ou qualquer outro domínio/subdomínio customizado).
                  </span>
                </div>
              </div>

              {/* Conexão com banco de dados */}
              <div className="glass-panel" style={{ padding: '20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <div style={{
                    background: dbConnected ? 'rgba(62,142,90, 0.15)' : 'rgba(179,38,30, 0.15)',
                    padding: '8px',
                    borderRadius: '4px',
                    color: dbConnected ? '#058560' : '#B3261E'
                  }}>
                    <Database size={20} />
                  </div>
                  <div>
                    <h5 style={{ fontSize: '0.9rem', fontWeight: 700 }}>Conexão com Banco de Dados</h5>
                    <p style={{ fontSize: '0.75rem', color: dbConnected ? '#058560' : '#B3261E' }}>
                      {dbConnected ? '● Banco em Nuvem Conectado & Operando' : '○ Banco desconectado (Modo local)'}
                    </p>
                  </div>
                </div>

                <button
                  onClick={onOpenDbConfig}
                  className="btn-outline"
                  style={{ fontSize: '0.75rem', padding: '6px 14px' }}
                >
                  Gerenciar conexão do banco
                </button>
              </div>

            </div>

          </div>

          {/* SEÇÃO 3: GESTÃO DE CATEGORIAS DE VEÍCULOS DEFINIDAS PELO ADMIN */}
          <div className="glass-panel" style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div style={{
                  background: 'rgba(11, 22, 40, 0.15)',
                  padding: '8px',
                  borderRadius: '4px',
                  color: '#55607A'
                }}>
                  <Car size={20} />
                </div>
                <div>
                  <h4 style={{ fontSize: '1rem', fontWeight: 700 }}>Categorias de Veículos da Plataforma</h4>
                  <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                    Defina as categorias disponíveis para enquadramento dos motoristas e multiplicador de preço
                  </p>
                </div>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '14px' }}>
              {(systemSettings.vehicleCategories || []).map((cat, idx) => (
                <div key={cat.id} style={{
                  background: 'rgba(11, 22, 40, 0.8)',
                  border: '1px solid var(--border-subtle)',
                  borderRadius: '6px',
                  padding: '16px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px'
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span style={{ fontSize: '1.4rem' }}>{cat.icon}</span>
                      <strong style={{ fontSize: '1rem', color: '#fff' }}>{cat.name}</strong>
                    </div>
                    <span style={{
                      fontSize: '0.75rem',
                      padding: '2px 8px',
                      borderRadius: '4px',
                      background: 'rgba(11, 22, 40, 0.2)',
                      color: '#55607A',
                      fontWeight: 700
                    }}>
                      Multiplicador: {cat.rateMultiplier}x
                    </span>
                  </div>

                  <div>
                    <label style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', display: 'block', marginBottom: '2px' }}>Descrição da Categoria</label>
                    <input
                      type="text"
                      className="input-field"
                      value={cat.description}
                      onChange={(e) => {
                        const updated = [...systemSettings.vehicleCategories];
                        updated[idx] = { ...updated[idx], description: e.target.value };
                        setSystemSettings(prev => ({ ...prev, vehicleCategories: updated }));
                      }}
                      style={{ fontSize: '0.8rem', padding: '8px 10px' }}
                    />
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', alignItems: 'center' }}>
                    <div>
                      <label style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', display: 'block', marginBottom: '2px' }}>Multiplicador</label>
                      <input
                        type="number"
                        step="0.05"
                        className="input-field"
                        value={cat.rateMultiplier}
                        onChange={(e) => {
                          const updated = [...systemSettings.vehicleCategories];
                          updated[idx] = { ...updated[idx], rateMultiplier: Number(e.target.value) };
                          setSystemSettings(prev => ({ ...prev, vehicleCategories: updated }));
                        }}
                        style={{ fontSize: '0.8rem', padding: '8px 10px' }}
                      />
                    </div>
                    <div>
                      <label style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', display: 'block', marginBottom: '2px' }}>Estimativa Base / Hora</label>
                      <div style={{
                        padding: '8px 10px',
                        background: 'rgba(6,162,115, 0.1)',
                        border: '1px solid rgba(62,142,90, 0.3)',
                        borderRadius: '4px',
                        color: '#058560',
                        fontWeight: 700,
                        fontSize: '0.85rem'
                      }}>
                        {formatCurrency(systemSettings.rates.defaultHourlyRate * (cat.rateMultiplier || 1))}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* SEÇÃO 4: GESTÃO DO SEGURO DA PLATAFORMA (SEGURO APP / LEI 13.640/2018) */}
          <div className="glass-panel" style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
            {/* Header da Seção */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <div style={{
                  background: systemSettings.insurance?.requireInsuranceToRequestRide ? 'rgba(62,142,90, 0.18)' : 'rgba(185,134,0, 0.18)',
                  padding: '10px',
                  borderRadius: '6px',
                  color: systemSettings.insurance?.requireInsuranceToRequestRide ? '#058560' : '#058560'
                }}>
                  <ShieldCheck size={24} />
                </div>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <h4 style={{ fontSize: '1.05rem', fontWeight: 800, margin: 0, color: 'var(--text-primary)' }}>
                      Gestão de Seguro da Plataforma (Seguro APP • Passageiros & Motoristas)
                    </h4>
                    <span style={{
                      fontSize: '0.68rem',
                      fontWeight: 700,
                      padding: '2px 8px',
                      borderRadius: '4px',
                      background: 'rgba(11, 22, 40, 0.15)',
                      color: '#55607A'
                    }}>
                      Lei Federal nº 13.640/2018
                    </span>
                  </div>
                  <p style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', margin: '3px 0 0' }}>
                    Defina a apólice de Acidentes Pessoais a Passageiros (APP) e controle a obrigatoriedade para realização de corridas
                  </p>
                </div>
              </div>

              {/* Botão Salvar Seguro Rápido */}
              <button
                type="button"
                onClick={handleSaveAllSettings}
                disabled={isSavingSettings}
                className="btn-primary"
                style={{
                  padding: '8px 16px',
                  fontSize: '0.82rem',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px'
                }}
              >
                <Save size={16} />
                <span>Salvar Configurações de Seguro</span>
              </button>
            </div>

            {/* BANNER PRINCIPAL DE DECISÃO DO ADMINISTRADOR (LIBERAR OU BLOQUEAR) */}
            <div style={{
              padding: '16px 20px',
              borderRadius: '6px',
              background: systemSettings.insurance?.requireInsuranceToRequestRide
                ? 'rgba(62,142,90, 0.08)'
                : 'rgba(185,134,0, 0.08)',
              border: `1.5px solid ${systemSettings.insurance?.requireInsuranceToRequestRide ? 'rgba(62,142,90, 0.35)' : 'rgba(185,134,0, 0.35)'}`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '16px'
            }}>
              <div style={{ maxWidth: '680px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                  <strong style={{
                    fontSize: '0.92rem',
                    color: systemSettings.insurance?.requireInsuranceToRequestRide ? '#058560' : '#058560'
                  }}>
                    {systemSettings.insurance?.requireInsuranceToRequestRide
                      ? 'Exigência Rigorosa Ativa: Seguro Obrigatório para Solicitar Corridas'
                      : 'Operação Liberada Sem Seguro Obrigatório (Decisão do Administrador)'}
                  </strong>
                </div>
                <p style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', margin: 0, lineHeight: 1.5 }}>
                  {systemSettings.insurance?.requireInsuranceToRequestRide
                    ? 'O sistema bloqueia novas solicitações de passageiros caso as informações da apólice não estejam cadastradas ou se a data de validade estiver expirada. Segurança jurídica total.'
                    : 'A plataforma permite que passageiros solicitem corridas livremente mesmo sem informações ou apólice ativa de seguro. Essa liberação é controlada por sua conta e risco.'}
                </p>
              </div>

              <label style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '10px',
                cursor: 'pointer',
                background: 'var(--bg-card)',
                padding: '8px 16px',
                borderRadius: '6px',
                border: '1px solid var(--border-subtle)'
              }}>
                <input
                  type="checkbox"
                  checked={Boolean(systemSettings.insurance?.requireInsuranceToRequestRide)}
                  onChange={(e) => setSystemSettings(prev => ({
                    ...prev,
                    insurance: {
                      ...prev.insurance,
                      requireInsuranceToRequestRide: e.target.checked
                    }
                  }))}
                  style={{ width: '18px', height: '18px', accentColor: '#058560', cursor: 'pointer' }}
                />
                <span style={{ fontSize: '0.82rem', fontWeight: 800, color: 'var(--text-primary)' }}>
                  {systemSettings.insurance?.requireInsuranceToRequestRide ? 'Exigência Ativada' : 'Permitir Sem Seguro'}
                </span>
              </label>
            </div>

            {/* CAMPOS DA APÓLICE DE SEGURO */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '16px' }}>
              {/* Seguradora */}
              <div>
                <label style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block', marginBottom: '4px' }}>
                  Companhia Seguradora (Credenciada SUSEP)
                </label>
                <input
                  type="text"
                  placeholder="Ex: Porto Seguro, Chubb, Mapfre, Kovr, Zurich"
                  value={systemSettings.insurance?.providerName || ''}
                  onChange={(e) => setSystemSettings(prev => ({
                    ...prev,
                    insurance: { ...prev.insurance, providerName: e.target.value }
                  }))}
                  className="input-field"
                  style={{ width: '100%', fontSize: '0.85rem' }}
                />
              </div>

              {/* Número da Apólice */}
              <div>
                <label style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block', marginBottom: '4px' }}>
                  Número da Apólice Coletiva / Bilhete Master
                </label>
                <input
                  type="text"
                  placeholder="Ex: APP-DRIVEHORA-2026-98214"
                  value={systemSettings.insurance?.policyNumber || ''}
                  onChange={(e) => setSystemSettings(prev => ({
                    ...prev,
                    insurance: { ...prev.insurance, policyNumber: e.target.value }
                  }))}
                  className="input-field"
                  style={{ width: '100%', fontSize: '0.85rem' }}
                />
              </div>

              {/* Data de Validade */}
              <div>
                <label style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block', marginBottom: '4px' }}>
                  Vigência / Data de Validade da Apólice
                </label>
                <input
                  type="date"
                  value={systemSettings.insurance?.validUntil || ''}
                  onChange={(e) => setSystemSettings(prev => ({
                    ...prev,
                    insurance: { ...prev.insurance, validUntil: e.target.value }
                  }))}
                  className="input-field"
                  style={{ width: '100%', fontSize: '0.85rem' }}
                />
              </div>

              {/* Telefone 0800 Emergência */}
              <div>
                <label style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block', marginBottom: '4px' }}>
                  Central 0800 / WhatsApp de Emergência da Seguradora
                </label>
                <input
                  type="text"
                  placeholder="Ex: 0800 727 2727"
                  value={systemSettings.insurance?.emergencyHotline || ''}
                  onChange={(e) => setSystemSettings(prev => ({
                    ...prev,
                    insurance: { ...prev.insurance, emergencyHotline: e.target.value }
                  }))}
                  className="input-field"
                  style={{ width: '100%', fontSize: '0.85rem' }}
                />
              </div>
            </div>

            {/* COBERTURAS CAPITAL SEGURADO */}
            <div style={{
              background: 'rgba(255, 255, 255, 0.02)',
              border: '1px solid var(--border-subtle)',
              borderRadius: '6px',
              padding: '16px'
            }}>
              <h5 style={{ margin: '0 0 12px', fontSize: '0.88rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                Limites de Cobertura por Ocupante (Passageiro & Condutor)
              </h5>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '14px' }}>
                <div>
                  <label style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', display: 'block', marginBottom: '4px' }}>
                    Morte Acidental (MA)
                  </label>
                  <input
                    type="number"
                    step="5000"
                    value={systemSettings.insurance?.coverageAmountMA || 100000}
                    onChange={(e) => setSystemSettings(prev => ({
                      ...prev,
                      insurance: { ...prev.insurance, coverageAmountMA: Number(e.target.value) }
                    }))}
                    className="input-field"
                    style={{ width: '100%', fontSize: '0.85rem' }}
                  />
                  <span style={{ fontSize: '0.7rem', color: '#058560', marginTop: '2px', display: 'block' }}>
                    {formatCurrency(systemSettings.insurance?.coverageAmountMA || 100000)}
                  </span>
                </div>

                <div>
                  <label style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', display: 'block', marginBottom: '4px' }}>
                    Invalidez Permanente (IPA)
                  </label>
                  <input
                    type="number"
                    step="5000"
                    value={systemSettings.insurance?.coverageAmountIPA || 100000}
                    onChange={(e) => setSystemSettings(prev => ({
                      ...prev,
                      insurance: { ...prev.insurance, coverageAmountIPA: Number(e.target.value) }
                    }))}
                    className="input-field"
                    style={{ width: '100%', fontSize: '0.85rem' }}
                  />
                  <span style={{ fontSize: '0.7rem', color: '#058560', marginTop: '2px', display: 'block' }}>
                    Até {formatCurrency(systemSettings.insurance?.coverageAmountIPA || 100000)}
                  </span>
                </div>

                <div>
                  <label style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', display: 'block', marginBottom: '4px' }}>
                    Despesas Médicas Hospitalares (DMHO)
                  </label>
                  <input
                    type="number"
                    step="1000"
                    value={systemSettings.insurance?.coverageAmountDMHO || 10000}
                    onChange={(e) => setSystemSettings(prev => ({
                      ...prev,
                      insurance: { ...prev.insurance, coverageAmountDMHO: Number(e.target.value) }
                    }))}
                    className="input-field"
                    style={{ width: '100%', fontSize: '0.85rem' }}
                  />
                  <span style={{ fontSize: '0.7rem', color: '#058560', marginTop: '2px', display: 'block' }}>
                    Até {formatCurrency(systemSettings.insurance?.coverageAmountDMHO || 10000)}
                  </span>
                </div>

                <div>
                  <label style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', display: 'block', marginBottom: '4px' }}>
                    Provisão de Custo / Hora (R$)
                  </label>
                  <input
                    type="number"
                    step="0.05"
                    value={systemSettings.insurance?.costPerHour || 0.40}
                    onChange={(e) => setSystemSettings(prev => ({
                      ...prev,
                      insurance: { ...prev.insurance, costPerHour: Number(e.target.value) }
                    }))}
                    className="input-field"
                    style={{ width: '100%', fontSize: '0.85rem' }}
                  />
                  <span style={{ fontSize: '0.7rem', color: '#8FA3C0', marginTop: '2px', display: 'block' }}>
                    {formatCurrency(systemSettings.insurance?.costPerHour || 0.40)} / hora
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE VISUALIZAÇÃO DE DOCUMENTO (CNH / CRLV / SELFIE) */}
      {previewDoc && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: 'rgba(0, 0, 0, 0.85)',
          backdropFilter: 'blur(8px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999,
          padding: '20px'
        }}>
          <div style={{
            background: 'var(--bg-card, #13233D)',
            border: '1px solid rgba(255, 255, 255, 0.1)',
            borderRadius: '6px',
            maxWidth: '700px',
            width: '100%',
            maxHeight: '90vh',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.7)'
          }}>
            <div style={{
              padding: '16px 20px',
              borderBottom: '1px solid rgba(255, 255, 255, 0.1)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center'
            }}>
              <strong style={{ fontSize: '1rem', color: '#fff', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Image size={18} color="#55607A" />
                {previewDoc.title}
              </strong>
              <button
                onClick={() => setPreviewDoc(null)}
                style={{
                  background: 'rgba(255, 255, 255, 0.1)',
                  border: 'none',
                  color: '#fff',
                  borderRadius: '50%',
                  width: '32px',
                  height: '32px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer'
                }}
              >
                <X size={18} />
              </button>
            </div>

            <div style={{
              padding: '20px',
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              background: '#0b0f19',
              minHeight: '300px'
            }}>
              {(() => {
                const isPdf = previewDoc.url.startsWith('data:application/pdf') || previewDoc.url.toLowerCase().includes('.pdf');
                if (isPdf) {
                  // Para PDFs base64, converter para Blob URL para melhor compatibilidade mobile
                  let pdfSrc = previewDoc.url;
                  if (previewDoc.url.startsWith('data:application/pdf;base64,')) {
                    try {
                      const base64 = previewDoc.url.split(',')[1];
                      const binary = atob(base64);
                      const bytes = new Uint8Array(binary.length);
                      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
                      const blob = new Blob([bytes], { type: 'application/pdf' });
                      pdfSrc = URL.createObjectURL(blob);
                    } catch (e) {
                      console.warn('Erro ao converter PDF base64 para Blob:', e);
                    }
                  }
                  return (
                    <>
                      <object
                        data={pdfSrc}
                        type="application/pdf"
                        style={{ width: '100%', height: '65vh', border: 'none', borderRadius: '4px', background: '#fff' }}
                      >
                        <iframe
                          src={pdfSrc}
                          title={previewDoc.title}
                          style={{ width: '100%', height: '65vh', border: 'none', borderRadius: '4px', background: '#fff' }}
                        />
                      </object>
                      <a
                        href={pdfSrc}
                        download={`${previewDoc.title.replace(/\s+/g, '_')}.pdf`}
                        className="btn-outline"
                        style={{
                          marginTop: '12px',
                          fontSize: '0.8rem',
                          padding: '8px 18px',
                          textDecoration: 'none',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                          color: '#55607A'
                        }}
                      >
                        <IcDownload size={14} style={{ verticalAlign: '-2px', flexShrink: 0 }} /> Baixar PDF
                      </a>
                    </>
                  );
                } else {
                  return (
                    <img
                      src={previewDoc.url}
                      alt={previewDoc.title}
                      style={{
                        maxWidth: '100%',
                        maxHeight: '65vh',
                        objectFit: 'contain',
                        borderRadius: '4px',
                        boxShadow: '0 8px 30px rgba(0, 0, 0, 0.5)',
                        cursor: 'pointer'
                      }}
                    />
                  );
                }
              })()}
            </div>

            <div style={{
              padding: '14px 20px',
              borderTop: '1px solid rgba(255, 255, 255, 0.1)',
              display: 'flex',
              justifyContent: 'flex-end',
              gap: '10px',
              background: 'rgba(11, 22, 40, 0.5)'
            }}>
              <a
                href={previewDoc.url}
                target="_blank"
                rel="noreferrer"
                className="btn-outline"
                style={{ fontSize: '0.8rem', padding: '6px 14px', textDecoration: 'none' }}
              >
                Abrir em Nova Aba
              </a>
              <button
                onClick={() => setPreviewDoc(null)}
                className="btn-primary"
                style={{ fontSize: '0.8rem', padding: '6px 16px' }}
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE CONFIRMAÇÃO DE EXCLUSÃO DE MOTORISTA */}
      {driverToDelete && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: 'rgba(0, 0, 0, 0.85)',
          backdropFilter: 'blur(8px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999,
          padding: '20px'
        }}>
          <div className="glass-panel" style={{
            maxWidth: '480px',
            width: '100%',
            background: '#0B1628',
            border: '1px solid rgba(179,38,30, 0.4)',
            borderRadius: '6px',
            padding: '24px',
            display: 'flex',
            flexDirection: 'column',
            gap: '16px',
            boxShadow: '0 20px 50px rgba(0,0,0,0.8)'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
              <div style={{
                width: '46px',
                height: '46px',
                borderRadius: '50%',
                background: 'rgba(179,38,30, 0.15)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#B3261E',
                flexShrink: 0
              }}>
                <AlertTriangle size={24} />
              </div>
              <div>
                <h4 style={{ fontSize: '1.15rem', fontWeight: 800, color: '#fff', margin: 0 }}>
                  Confirmar Exclusão
                </h4>
                <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', margin: '2px 0 0' }}>
                  Esta ação é irreversível e removerá o motorista do sistema.
                </p>
              </div>
            </div>

            <div style={{
              background: 'rgba(255, 255, 255, 0.03)',
              borderRadius: '6px',
              padding: '14px',
              border: '1px solid var(--border-subtle)',
              fontSize: '0.85rem',
              color: '#CBD5E1',
              display: 'flex',
              flexDirection: 'column',
              gap: '6px'
            }}>
              <div>Motorista: <strong>{driverToDelete.driverName || driverToDelete.fullName || 'Não informado'}</strong></div>
              <div>Veículo: <strong>{driverToDelete.vehicleBrand} {driverToDelete.vehicleModel} ({driverToDelete.vehiclePlate || 'Sem placa'})</strong></div>
              <div>Telefone: <strong>{formatPhone(driverToDelete.phone) || 'Não informado'}</strong></div>
            </div>

            <div style={{ display: 'flex', gap: '10px', marginTop: '8px' }}>
              <button
                type="button"
                disabled={isDeletingDriver}
                onClick={() => setDriverToDelete(null)}
                className="btn-outline"
                style={{ flex: 1, padding: '12px', fontSize: '0.85rem', justifyContent: 'center' }}
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isDeletingDriver}
                onClick={handleDeleteDriverConfirm}
                style={{
                  flex: 2,
                  padding: '12px',
                  fontSize: '0.85rem',
                  justifyContent: 'center',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  background: '#B3261E',
                  color: '#fff',
                  border: 'none',
                  borderRadius: '6px',
                  fontWeight: 700,
                  cursor: isDeletingDriver ? 'not-allowed' : 'pointer',
                  opacity: isDeletingDriver ? 0.7 : 1
                }}
              >
                {isDeletingDriver ? <RefreshCw size={15} className="animate-spin" /> : <Trash2 size={15} />}
                {isDeletingDriver ? 'Excluindo...' : 'Sim, Excluir Motorista'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE EDIÇÃO CADASTRAL DO MOTORISTA */}
      {editingDriver && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: 'rgba(0, 0, 0, 0.85)',
          backdropFilter: 'blur(8px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999,
          padding: '20px'
        }}>
          <div style={{
            background: 'var(--bg-card, #0B1628)',
            border: '1px solid rgba(11, 22, 40, 0.3)',
            borderRadius: '6px',
            maxWidth: '560px',
            width: '100%',
            maxHeight: '90vh',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.8)'
          }}>
            <div style={{
              padding: '16px 20px',
              borderBottom: '1px solid rgba(255, 255, 255, 0.1)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center'
            }}>
              <strong style={{ fontSize: '1.05rem', color: '#fff', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Edit3 size={18} color="#55607A" />
                Editar Cadastro do Motorista
              </strong>
              <button
                onClick={() => setEditingDriver(null)}
                style={{ background: 'rgba(255, 255, 255, 0.1)', border: 'none', color: '#fff', borderRadius: '50%', width: '32px', height: '32px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
              >
                <X size={18} />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSaveDriverEdit();
              }}
              style={{ padding: '20px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '14px' }}
            >
              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '4px' }}>
                  Nome Completo *
                </label>
                <input
                  type="text"
                  required
                  value={editDriverForm.fullName}
                  onChange={(e) => setEditDriverForm(prev => ({ ...prev, fullName: e.target.value }))}
                  placeholder="Nome e Sobrenome"
                  className="input-field"
                  style={{ width: '100%' }}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '4px' }}>
                    CPF
                  </label>
                  <input
                    type="text"
                    value={editDriverForm.cpf}
                    onChange={(e) => setEditDriverForm(prev => ({ ...prev, cpf: formatCpf(e.target.value) }))}
                    placeholder="000.000.000-00"
                    className="input-field"
                    style={{ width: '100%' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '4px' }}>
                    Telefone / WhatsApp
                  </label>
                  <input
                    type="text"
                    value={editDriverForm.phone}
                    onChange={(e) => setEditDriverForm(prev => ({ ...prev, phone: formatPhone(e.target.value) }))}
                    placeholder="(00) 00000-0000"
                    className="input-field"
                    style={{ width: '100%' }}
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '12px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '4px' }}>
                    Número da CNH
                  </label>
                  <input
                    type="text"
                    value={editDriverForm.cnhNumber}
                    onChange={(e) => setEditDriverForm(prev => ({ ...prev, cnhNumber: e.target.value }))}
                    placeholder="Número da CNH"
                    className="input-field"
                    style={{ width: '100%' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '4px' }}>
                    Cat. CNH
                  </label>
                  <select
                    value={editDriverForm.cnhCategory}
                    onChange={(e) => setEditDriverForm(prev => ({ ...prev, cnhCategory: e.target.value }))}
                    className="input-field"
                    style={{ width: '100%' }}
                  >
                    <option value="B">B</option>
                    <option value="AB">AB</option>
                    <option value="C">C</option>
                    <option value="D">D</option>
                    <option value="E">E</option>
                  </select>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '4px' }}>
                    Marca do Veículo
                  </label>
                  <input
                    type="text"
                    value={editDriverForm.vehicleBrand}
                    onChange={(e) => setEditDriverForm(prev => ({ ...prev, vehicleBrand: e.target.value }))}
                    placeholder="Ex: Toyota, Honda"
                    className="input-field"
                    style={{ width: '100%' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '4px' }}>
                    Modelo do Veículo
                  </label>
                  <input
                    type="text"
                    value={editDriverForm.vehicleModel}
                    onChange={(e) => setEditDriverForm(prev => ({ ...prev, vehicleModel: e.target.value }))}
                    placeholder="Ex: Corolla, Civic"
                    className="input-field"
                    style={{ width: '100%' }}
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '12px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '4px' }}>
                    Ano
                  </label>
                  <input
                    type="text"
                    value={editDriverForm.vehicleYear}
                    onChange={(e) => setEditDriverForm(prev => ({ ...prev, vehicleYear: e.target.value }))}
                    placeholder="Ex: 2022"
                    className="input-field"
                    style={{ width: '100%' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '4px' }}>
                    Placa
                  </label>
                  <input
                    type="text"
                    value={editDriverForm.vehiclePlate}
                    onChange={(e) => setEditDriverForm(prev => ({ ...prev, vehiclePlate: formatPlate(e.target.value) }))}
                    placeholder="ABC-1234"
                    className="input-field"
                    style={{ width: '100%' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '4px' }}>
                    Cor
                  </label>
                  <input
                    type="text"
                    value={editDriverForm.vehicleColor}
                    onChange={(e) => setEditDriverForm(prev => ({ ...prev, vehicleColor: e.target.value }))}
                    placeholder="Ex: Prata"
                    className="input-field"
                    style={{ width: '100%' }}
                  />
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '4px' }}>
                  Status de Verificação
                </label>
                <select
                  value={editDriverForm.verificationStatus}
                  onChange={(e) => setEditDriverForm(prev => ({ ...prev, verificationStatus: e.target.value as any }))}
                  className="input-field"
                  style={{ width: '100%' }}
                >
                  <option value="approved">Aprovado <IcCircleCheck size={14} style={{ verticalAlign: '-2px', flexShrink: 0 }} /> (Apto a fazer corridas)</option>
                  <option value="under_review">Em Análise ⏳</option>
                  <option value="pending_docs">Pendente de Documentos <IcTriangleAlert size={14} style={{ verticalAlign: '-2px', flexShrink: 0 }} /></option>
                  <option value="rejected">Reprovado <IcX size={14} style={{ verticalAlign: '-2px', flexShrink: 0 }} /></option>
                </select>
              </div>

              <div style={{ display: 'flex', gap: '10px', marginTop: '12px' }}>
                <button
                  type="button"
                  onClick={() => setEditingDriver(null)}
                  className="btn-outline"
                  style={{ flex: 1, padding: '12px', justifyContent: 'center' }}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSavingDriverEdit}
                  className="btn-primary"
                  style={{ flex: 2, padding: '12px', justifyContent: 'center', display: 'flex', alignItems: 'center', gap: '8px' }}
                >
                  {isSavingDriverEdit ? <RefreshCw size={16} className="animate-spin" /> : <Save size={16} />}
                  {isSavingDriverEdit ? 'Salvando...' : 'Salvar e Sincronizar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL DE EDIÇÃO CADASTRAL DO PASSAGEIRO */}
      {editingClient && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: 'rgba(0, 0, 0, 0.85)',
          backdropFilter: 'blur(8px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999,
          padding: '20px'
        }}>
          <div style={{
            background: 'var(--bg-card, #0B1628)',
            border: '1px solid rgba(11, 22, 40, 0.3)',
            borderRadius: '6px',
            maxWidth: '560px',
            width: '100%',
            maxHeight: '90vh',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.8)'
          }}>
            <div style={{
              padding: '16px 20px',
              borderBottom: '1px solid rgba(255, 255, 255, 0.1)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center'
            }}>
              <strong style={{ fontSize: '1.05rem', color: '#fff', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Edit3 size={18} color="#55607A" />
                Editar Cadastro do Passageiro
              </strong>
              <button
                onClick={() => setEditingClient(null)}
                style={{ background: 'rgba(255, 255, 255, 0.1)', border: 'none', color: '#fff', borderRadius: '50%', width: '32px', height: '32px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
              >
                <X size={18} />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSaveClientEdit();
              }}
              style={{ padding: '20px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '14px' }}
            >
              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '4px' }}>
                  Nome Completo *
                </label>
                <input
                  type="text"
                  required
                  value={editClientForm.fullName}
                  onChange={(e) => setEditClientForm(prev => ({ ...prev, fullName: e.target.value }))}
                  placeholder="Nome e Sobrenome"
                  className="input-field"
                  style={{ width: '100%' }}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '4px' }}>
                    CPF
                  </label>
                  <input
                    type="text"
                    value={editClientForm.cpf}
                    onChange={(e) => setEditClientForm(prev => ({ ...prev, cpf: formatCpf(e.target.value) }))}
                    placeholder="000.000.000-00"
                    className="input-field"
                    style={{ width: '100%' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '4px' }}>
                    Telefone / WhatsApp
                  </label>
                  <input
                    type="text"
                    value={editClientForm.phone}
                    onChange={(e) => setEditClientForm(prev => ({ ...prev, phone: formatPhone(e.target.value) }))}
                    placeholder="(00) 00000-0000"
                    className="input-field"
                    style={{ width: '100%' }}
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: '12px' }}>
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                    <label style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                      CEP
                    </label>
                    {isLoadingClientCep && (
                      <span style={{ fontSize: '0.68rem', color: '#8FA3C0', fontWeight: 600 }}>
                        Buscando...
                      </span>
                    )}
                  </div>
                  <div style={{ position: 'relative' }}>
                    <input
                      type="text"
                      maxLength={9}
                      value={editClientForm.cep}
                      onChange={(e) => handleAdminClientCepChange(e.target.value)}
                      placeholder="00000-000"
                      className="input-field"
                      style={{ width: '100%' }}
                    />
                    {isLoadingClientCep && (
                      <span style={{ position: 'absolute', right: '10px', top: '50%', transform: 'translateY(-50%)' }}>
                        <RefreshCw size={13} className="animate-spin" color="#8FA3C0" />
                      </span>
                    )}
                  </div>
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '4px' }}>
                    Rua / Logradouro
                  </label>
                  <input
                    type="text"
                    value={editClientForm.street}
                    onChange={(e) => setEditClientForm(prev => ({ ...prev, street: e.target.value }))}
                    placeholder="Rua, Avenida..."
                    className="input-field"
                    style={{ width: '100%' }}
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '4px' }}>
                    Número
                  </label>
                  <input
                    ref={clientNumberInputRef}
                    type="text"
                    value={editClientForm.number}
                    onChange={(e) => setEditClientForm(prev => ({ ...prev, number: e.target.value }))}
                    placeholder="Ex: 123"
                    className="input-field"
                    style={{ width: '100%' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '4px' }}>
                    Complemento
                  </label>
                  <input
                    type="text"
                    value={editClientForm.complement}
                    onChange={(e) => setEditClientForm(prev => ({ ...prev, complement: e.target.value }))}
                    placeholder="Apto, Bloco..."
                    className="input-field"
                    style={{ width: '100%' }}
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '2fr 2fr 1fr', gap: '12px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '4px' }}>
                    Bairro
                  </label>
                  <input
                    type="text"
                    value={editClientForm.neighborhood}
                    onChange={(e) => setEditClientForm(prev => ({ ...prev, neighborhood: e.target.value }))}
                    placeholder="Bairro"
                    className="input-field"
                    style={{ width: '100%' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '4px' }}>
                    Cidade
                  </label>
                  <input
                    type="text"
                    value={editClientForm.city}
                    onChange={(e) => setEditClientForm(prev => ({ ...prev, city: e.target.value }))}
                    placeholder="Cidade"
                    className="input-field"
                    style={{ width: '100%' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '4px' }}>
                    UF
                  </label>
                  <input
                    type="text"
                    maxLength={2}
                    value={editClientForm.state}
                    onChange={(e) => setEditClientForm(prev => ({ ...prev, state: e.target.value.toUpperCase() }))}
                    placeholder="SP"
                    className="input-field"
                    style={{ width: '100%' }}
                  />
                </div>
              </div>

              <div style={{ display: 'flex', gap: '10px', marginTop: '12px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => {
                    const c = editingClient;
                    setEditingClient(null);
                    setClientToDelete(c);
                    setClientDeleteMode('partial');
                  }}
                  className="btn-outline"
                  style={{
                    padding: '12px 14px',
                    borderColor: 'rgba(179,38,30, 0.4)',
                    color: '#B3261E',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px'
                  }}
                  title="Opções de exclusão do passageiro"
                >
                  <Trash2 size={16} /> Excluir
                </button>
                <button
                  type="button"
                  onClick={() => setEditingClient(null)}
                  className="btn-outline"
                  style={{ flex: 1, padding: '12px', justifyContent: 'center' }}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSavingClientEdit}
                  className="btn-primary"
                  style={{ flex: 2, padding: '12px', justifyContent: 'center', display: 'flex', alignItems: 'center', gap: '8px' }}
                >
                  {isSavingClientEdit ? <RefreshCw size={16} className="animate-spin" /> : <Save size={16} />}
                  {isSavingClientEdit ? 'Salvando...' : 'Salvar e Sincronizar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL DE CONFIRMAÇÃO DE EXCLUSÃO DE PASSAGEIRO (PARCIAL OU DEFINITIVA) */}
      {clientToDelete && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: 'rgba(0, 0, 0, 0.85)',
          backdropFilter: 'blur(8px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 10000,
          padding: '20px'
        }}>
          <div style={{
            background: '#0B1628',
            border: '1px solid ' + (clientDeleteMode === 'definitive' ? 'rgba(179,38,30, 0.5)' : 'rgba(255,199,0, 0.5)'),
            borderRadius: '6px',
            maxWidth: '540px',
            width: '100%',
            overflow: 'hidden',
            boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.9)'
          }}>
            {/* Header */}
            <div style={{
              padding: '18px 20px',
              borderBottom: '1px solid rgba(255, 255, 255, 0.1)',
              background: clientDeleteMode === 'definitive' ? 'rgba(179,38,30, 0.1)' : 'rgba(255,199,0, 0.1)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div style={{
                  width: '38px',
                  height: '38px',
                  borderRadius: '50%',
                  background: clientDeleteMode === 'definitive' ? 'rgba(179,38,30, 0.2)' : 'rgba(255,199,0, 0.2)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: clientDeleteMode === 'definitive' ? '#B3261E' : '#06A273'
                }}>
                  {clientDeleteMode === 'definitive' ? <Trash2 size={20} /> : <EyeOff size={20} />}
                </div>
                <div>
                  <h4 style={{ fontSize: '1.05rem', fontWeight: 800, color: '#fff', margin: 0 }}>
                    Excluir Passageiro
                  </h4>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                    {clientToDelete.fullName || 'Passageiro'} ({clientToDelete.email || clientToDelete.phone || 'Sem contato'})
                  </span>
                </div>
              </div>
              <button
                onClick={() => setClientToDelete(null)}
                style={{ background: 'rgba(255, 255, 255, 0.1)', border: 'none', color: '#fff', borderRadius: '50%', width: '32px', height: '32px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
              >
                <X size={18} />
              </button>
            </div>

            {/* Conteúdo */}
            <div style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', margin: 0 }}>
                Selecione o tipo de exclusão que deseja aplicar para este passageiro:
              </p>

              {/* Opção 1: Exclusão Parcial */}
              <div
                onClick={() => setClientDeleteMode('partial')}
                style={{
                  border: clientDeleteMode === 'partial' ? '2px solid #06A273' : '1px solid var(--border-subtle)',
                  background: clientDeleteMode === 'partial' ? 'rgba(255,199,0, 0.12)' : 'rgba(255, 255, 255, 0.02)',
                  borderRadius: '6px',
                  padding: '14px 16px',
                  cursor: 'pointer',
                  transition: 'all 0.2s',
                  display: 'flex',
                  gap: '12px',
                  alignItems: 'flex-start'
                }}
              >
                <input
                  type="radio"
                  name="clientDeleteMode"
                  checked={clientDeleteMode === 'partial'}
                  onChange={() => setClientDeleteMode('partial')}
                  style={{ marginTop: '3px', accentColor: '#06A273', cursor: 'pointer' }}
                />
                <div style={{ flex: 1 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                    <strong style={{ fontSize: '0.95rem', color: clientDeleteMode === 'partial' ? '#fde047' : '#fff' }}>
                      <span aria-hidden="true" style={{ display: 'inline-block', width: 8, height: 8, borderRadius: '50%', background: '#06A273', marginRight: 6 }} /> Exclusão Parcial (Ocultar da Lista)
                    </strong>
                    <span style={{ fontSize: '0.65rem', padding: '2px 8px', borderRadius: '4px', background: 'rgba(6,162,115, 0.2)', color: '#058560', fontWeight: 700 }}>
                      Recomendado
                    </span>
                  </div>
                  <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', margin: 0, lineHeight: 1.4 }}>
                    O passageiro é removido da lista ativa, mas o sistema <strong>continua contabilizando normalmente</strong> todo o histórico de corridas, relatórios gerais e valores financeiros. Poderá ser reativado pelo admin a qualquer momento.
                  </p>
                </div>
              </div>

              {/* Opção 2: Exclusão Definitiva */}
              <div
                onClick={() => setClientDeleteMode('definitive')}
                style={{
                  border: clientDeleteMode === 'definitive' ? '2px solid #B3261E' : '1px solid var(--border-subtle)',
                  background: clientDeleteMode === 'definitive' ? 'rgba(179,38,30, 0.12)' : 'rgba(255, 255, 255, 0.02)',
                  borderRadius: '6px',
                  padding: '14px 16px',
                  cursor: 'pointer',
                  transition: 'all 0.2s',
                  display: 'flex',
                  gap: '12px',
                  alignItems: 'flex-start'
                }}
              >
                <input
                  type="radio"
                  name="clientDeleteMode"
                  checked={clientDeleteMode === 'definitive'}
                  onChange={() => setClientDeleteMode('definitive')}
                  style={{ marginTop: '3px', accentColor: '#B3261E', cursor: 'pointer' }}
                />
                <div style={{ flex: 1 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                    <strong style={{ fontSize: '0.95rem', color: clientDeleteMode === 'definitive' ? '#f87171' : '#fff' }}>
                      <span aria-hidden="true" style={{ display: 'inline-block', width: 8, height: 8, borderRadius: '50%', background: '#B3261E', marginRight: 6 }} /> Exclusão Definitiva (Purga Total)
                    </strong>
                    <span style={{ fontSize: '0.65rem', padding: '2px 8px', borderRadius: '4px', background: 'rgba(179,38,30, 0.2)', color: '#B3261E', fontWeight: 700 }}>
                      Ação Irreversível
                    </span>
                  </div>
                  <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', margin: 0, lineHeight: 1.4 }}>
                    Apaga <strong>todas as informações existentes deste passageiro</strong>, inclusive seu cadastro, perfil, histórico de corridas, relatórios e dados financeiros. O passageiro terá que <strong>refazer o cadastro do zero</strong> como se nunca tivesse existido.
                  </p>
                </div>
              </div>

              {clientDeleteMode === 'definitive' && (
                <div style={{
                  background: 'rgba(179,38,30, 0.15)',
                  border: '1px solid rgba(179,38,30, 0.4)',
                  borderRadius: '4px',
                  padding: '10px 14px',
                  fontSize: '0.78rem',
                  color: '#8E1B14',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px'
                }}>
                  <AlertTriangle size={18} style={{ flexShrink: 0 }} />
                  <span>
                    Atenção: Ao confirmar a exclusão definitiva, as corridas associadas a este passageiro também serão removidas dos relatórios e contabilidade.
                  </span>
                </div>
              )}

              {/* Botões do Rodapé */}
              <div style={{ display: 'flex', gap: '10px', marginTop: '6px' }}>
                <button
                  type="button"
                  onClick={() => setClientToDelete(null)}
                  className="btn-outline"
                  style={{ flex: 1, padding: '12px' }}
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleDeleteClientConfirm}
                  disabled={isDeletingClient}
                  style={{
                    flex: 2,
                    padding: '12px',
                    borderRadius: '4px',
                    border: 'none',
                    fontWeight: 700,
                    fontSize: '0.9rem',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px',
                    color: '#fff',
                    background: clientDeleteMode === 'definitive' 
                      ? '#B3261E' 
                      : '#06A273'
                  }}
                >
                  {isDeletingClient ? (
                    <>
                      <RefreshCw size={16} className="animate-spin" />
                      <span>Processando...</span>
                    </>
                  ) : clientDeleteMode === 'definitive' ? (
                    <>
                      <Trash2 size={16} />
                      <span>Excluir Definitivamente</span>
                    </>
                  ) : (
                    <>
                      <EyeOff size={16} />
                      <span>Ocultar Passageiro</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Menu Inferior no Rodapé Mobile para o Administrador */}
      <div className="mobile-nav-spacer" />
      <nav className="mobile-bottom-nav admin-bottom-nav" aria-label="Menu Inferior do Administrador">
        <button
          onClick={() => {
            setActiveSubTab('overview');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          className={`mobile-nav-item ${activeSubTab === 'overview' ? 'active' : ''}`}
        >
          <div className="icon-wrapper">
            <LayoutDashboard size={17} />
          </div>
          <span>Geral</span>
        </button>

        <button
          onClick={() => {
            setActiveSubTab('drivers');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          className={`mobile-nav-item ${activeSubTab === 'drivers' ? 'active' : ''}`}
        >
          <div className="icon-wrapper" style={{ position: 'relative' }}>
            <Car size={17} />
            {pendingDrivers.length > 0 && (
              <span style={{
                position: 'absolute',
                top: '-3px',
                right: '-5px',
                background: '#058560',
                color: '#000',
                fontSize: '0.58rem',
                fontWeight: 800,
                width: '14px',
                height: '14px',
                borderRadius: '50%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}>
                {pendingDrivers.length}
              </span>
            )}
          </div>
          <span>Motoristas</span>
        </button>

        <button
          onClick={() => {
            setActiveSubTab('clients');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          className={`mobile-nav-item ${activeSubTab === 'clients' ? 'active' : ''}`}
        >
          <div className="icon-wrapper">
            <Users size={17} />
          </div>
          <span>Clientes</span>
        </button>

        <button
          onClick={() => {
            setActiveSubTab('rides');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          className={`mobile-nav-item ${activeSubTab === 'rides' ? 'active' : ''}`}
        >
          <div className="icon-wrapper">
            <Radio size={17} />
          </div>
          <span>Corridas</span>
        </button>

        <button
          onClick={() => {
            setActiveSubTab('reports');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          className={`mobile-nav-item ${activeSubTab === 'reports' ? 'active' : ''}`}
        >
          <div className="icon-wrapper" style={{ position: 'relative' }}>
            <AlertTriangle size={17} color={reports.filter(r => r.status === 'pending').length > 0 ? '#B3261E' : 'currentColor'} />
            {reports.filter(r => r.status === 'pending').length > 0 && (
              <span style={{
                position: 'absolute',
                top: '-3px',
                right: '-5px',
                background: '#B3261E',
                color: '#fff',
                fontSize: '0.58rem',
                fontWeight: 800,
                width: '14px',
                height: '14px',
                borderRadius: '50%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}>
                {reports.filter(r => r.status === 'pending').length}
              </span>
            )}
          </div>
          <span>Ocorrências</span>
        </button>

        <button
          onClick={() => {
            setActiveSubTab('ratings');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          className={`mobile-nav-item ${activeSubTab === 'ratings' ? 'active' : ''}`}
        >
          <div className="icon-wrapper" style={{ position: 'relative' }}>
            <Star size={17} color={ratingsList.filter(r => r.score <= 3).length > 0 ? '#058560' : 'currentColor'} />
            {ratingsList.filter(r => r.score <= 3).length > 0 && (
              <span style={{
                position: 'absolute',
                top: '-3px',
                right: '-5px',
                background: '#B3261E',
                color: '#fff',
                fontSize: '0.58rem',
                fontWeight: 800,
                width: '14px',
                height: '14px',
                borderRadius: '50%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}>
                {ratingsList.filter(r => r.score <= 3).length}
              </span>
            )}
          </div>
          <span>Avaliações</span>
        </button>

        <button
          onClick={() => {
            setActiveSubTab('settings');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          className={`mobile-nav-item ${activeSubTab === 'settings' ? 'active' : ''}`}
        >
          <div className="icon-wrapper">
            <Settings size={17} />
          </div>
          <span>Config</span>
        </button>
      </nav>
    </div>
  );
};
