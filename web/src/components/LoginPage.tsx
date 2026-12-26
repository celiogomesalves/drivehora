import React, { useState } from 'react';
import type { UserRole, UserProfile } from '../types/auth';
import { isSuperAdminEmail, CURRENT_TERMS_VERSION } from '../types/auth';
import { 
  Users, Car, LogIn, Mail, Lock, User, Phone, ShieldCheck, 
  Clock, DollarSign, LogOut, X, ShieldAlert, Lock as IcLock, TriangleAlert as IcTriangleAlert } from 'lucide-react';
import { DriveHoraLogo } from './DriveHoraLogo';
import { formatPhone } from '../utils/formatters';
import { 
  dbSaveProfile, dbFindProfileByEmail, generateUserIdFromEmail, 
  dbForceDisconnectOtherSessions, dbUpdateUserSession 
} from '../services/dbService';
import { 
  getLocalSessionToken, setLocalSessionToken, 
  generateSessionToken, formatDeviceName, getFullDeviceSignature,
  isSameDevice, isSessionInactive 
} from '../utils/sessionHelper';
import { TermsAndPrivacyModal } from './TermsAndPrivacyModal';
import { PasswordInput } from './PasswordInput';
import { authLogin, authEnviarCodigo, authConfirmarCodigoDefinirSenha, authTraduzErro } from '../services/authService';

interface LoginPageProps {
  onLoginSuccess: (user: UserProfile) => void;
  theme?: 'light' | 'dark';
}

export const LoginPage: React.FC<LoginPageProps> = ({ onLoginSuccess, theme = 'dark' }) => {
  const [selectedRole, setSelectedRole] = useState<UserRole>('client');
  const [isSignUp, setIsSignUp] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  // Estados de Aceite Obrigatório dos Termos de Uso e LGPD
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [showTermsModal, setShowTermsModal] = useState(false);
  const [termsModalTab, setTermsModalTab] = useState<'terms' | 'privacy'>('terms');
  const [termsError, setTermsError] = useState(false);
  const [formError, setFormError] = useState('');
  // Passo do código por e-mail (cadastro, primeiro acesso ou esqueci a senha)
  const [codeStep, setCodeStep] = useState<null | { userId: string; email: string; mode: 'signup' | 'recover' }>(null);
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');

  // Estado para detecção de sessão concorrente em outro aparelho
  const [concurrentSessionData, setConcurrentSessionData] = useState<{
    user: UserProfile;
    existingDevice: string;
    keepRole: boolean;
  } | null>(null);

  const completeLogin = async (user: UserProfile, sessionToken: string, deviceName: string, keepRole = false) => {
    user.activeSessionToken = sessionToken;
    user.activeDeviceName = deviceName;
    user.lastActiveAt = new Date().toISOString();

    setLocalSessionToken(sessionToken);
    localStorage.setItem('drivehora_current_user', JSON.stringify(user));
    setIsLoading(false);
    onLoginSuccess(user);

    // Salva no banco de dados em segundo plano com timeout para não atrasar a renderização da interface
    try {
      await Promise.allSettled([
        dbSaveProfile(user, { keepStoredRole: keepRole }),
        dbUpdateUserSession(user.id, sessionToken, deviceName)
      ]);
    } catch (e) {
      console.warn('Erro ao sincronizar sessão com o banco:', e);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    // VALIDAÇÃO RIGOROSA LGPD: Login só permitido se aceitar os Termos e Privacidade
    if (!acceptedTerms) {
      setTermsError(true);
      setTermsModalTab('terms');
      setShowTermsModal(true);
      return;
    }
    setTermsError(false);
    setIsLoading(true);

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) {
      setFormError('Informe seu e-mail.');
      setIsLoading(false);
      return;
    }
    const isAdmin = isSuperAdminEmail(cleanEmail);

    // Buscar se o usuário já possui cadastro prévio no banco
    const existingProfile = await dbFindProfileByEmail(cleanEmail);

    // ETAPA 2: código recebido por e-mail + nova senha
    if (codeStep) {
      if (newPassword.length < 8) {
        setFormError('A senha precisa ter no mínimo 8 caracteres.');
        setIsLoading(false);
        return;
      }
      try {
        await authConfirmarCodigoDefinirSenha(codeStep.userId, code, newPassword, codeStep.mode === 'signup' ? fullName.trim() : undefined);
      } catch (err) {
        setFormError(authTraduzErro(err));
        setIsLoading(false);
        return;
      }
      setFormError('');
      await finishLogin(cleanEmail, existingProfile, codeStep.mode === 'signup');
      setCodeStep(null); setCode(''); setNewPassword('');
      return;
    }

    // Nome obrigatório: nenhum cadastro novo pode nascer sem nome real (nunca "Passageiro DriveHora")
    if (isSignUp && !isAdmin) {
      if (fullName.trim().split(/\s+/).filter(Boolean).length < 2 || /^passageiro drivehora$/i.test(fullName.trim())) {
        setFormError('Informe seu nome completo (nome e sobrenome) para criar a conta.');
        setIsLoading(false);
        return;
      }
      if (existingProfile) {
        setFormError('Este e-mail já tem cadastro. Volte para "Entrar" e use "Primeiro acesso ou esqueci minha senha".');
        setIsLoading(false);
        return;
      }
    }

    // ENTRAR: e-mail e senha de verdade
    if (!isSignUp) {
      if (!existingProfile && !isAdmin) {
        setFormError('Este e-mail ainda não tem cadastro. Clique em "Cadastre-se gratuitamente" e informe seu nome completo.');
        setIsLoading(false);
        return;
      }
      try {
        await authLogin(cleanEmail, password);
      } catch (err) {
        setFormError(authTraduzErro(err) + ' Se este é seu primeiro acesso ou você esqueceu a senha, use o link abaixo.');
        setIsLoading(false);
        return;
      }
      setFormError('');
      await finishLogin(cleanEmail, existingProfile, false);
      return;
    }

    // CADASTRO: confirma o e-mail por código antes de criar a senha
    try {
      const userId = existingProfile?.id || generateUserIdFromEmail(cleanEmail);
      await authEnviarCodigo(userId, cleanEmail);
      setCodeStep({ userId, email: cleanEmail, mode: 'signup' });
      setFormError('');
    } catch (err) {
      setFormError(authTraduzErro(err));
    }
    setIsLoading(false);
  };

  // PRIMEIRO ACESSO / ESQUECI A SENHA: manda o código para o e-mail do perfil existente
  const handleRecover = async () => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) { setFormError('Digite seu e-mail acima e clique de novo.'); return; }
    setIsLoading(true);
    try {
      const profile = await dbFindProfileByEmail(cleanEmail);
      if (!profile && !isSuperAdminEmail(cleanEmail)) {
        setFormError('Este e-mail ainda não tem cadastro. Clique em "Cadastre-se gratuitamente".');
        setIsLoading(false);
        return;
      }
      const userId = profile?.id || generateUserIdFromEmail(cleanEmail);
      await authEnviarCodigo(userId, cleanEmail);
      setCodeStep({ userId, email: cleanEmail, mode: 'recover' });
      setFormError('');
    } catch (err) {
      setFormError(authTraduzErro(err));
    }
    setIsLoading(false);
  };

  // Depois de autenticado: monta o perfil, confere sessão única e conclui o login
  const finishLogin = async (cleanEmail: string, existingProfile: any, isNewSignUp: boolean) => {
    const isAdmin = isSuperAdminEmail(cleanEmail);
    const userId = existingProfile?.id || generateUserIdFromEmail(cleanEmail);
    const localToken = getLocalSessionToken();
    const deviceSignature = getFullDeviceSignature();

    const user: UserProfile = {
      id: userId,
      email: cleanEmail,
      fullName: (fullName.trim() || existingProfile?.fullName) || (isAdmin ? 'Administrador DriveHora' : selectedRole === 'client' ? 'Passageiro DriveHora' : 'Motorista Parceiro'),
      role: selectedRole === 'client' ? 'client' : (existingProfile?.role || (isAdmin ? 'driver' : selectedRole)),
      phone: (phone.trim() ? formatPhone(phone) : existingProfile?.phone) || '',
      isAdmin: isAdmin,
      createdAt: existingProfile?.createdAt || new Date().toISOString(),
      termsAcceptedAt: new Date().toISOString(),
      termsVersion: CURRENT_TERMS_VERSION
    };

    // VERIFICAÇÃO DE SESSÃO ÚNICA (Single Device Session):
    // Só bloqueia se:
    // 1. O perfil já tiver sessão ativa registrada no banco;
    // 2. A sessão registrada NÃO pertencer a este mesmo aparelho;
    // 3. A sessão anterior NÃO estiver inativa/expirada (> 15 minutos sem batimento cardíaco);
    // 4. Não for um novo cadastro.
    const isAnotherDevice = Boolean(
      existingProfile?.activeSessionToken && 
      !isSameDevice(existingProfile?.activeDeviceName) &&
      !isSessionInactive(existingProfile?.lastActiveAt, 15) &&
      existingProfile.activeSessionToken !== localToken &&
      !isNewSignUp
    );

    if (isAnotherDevice) {
      setIsLoading(false);
      setConcurrentSessionData({
        user,
        existingDevice: formatDeviceName(existingProfile?.activeDeviceName),
        keepRole: Boolean(existingProfile)
      });
      return;
    }

    // Se for o mesmo aparelho, sessão expirada ou novo login, segue o login direto e renova a sessão
    await completeLogin(user, localToken, deviceSignature, Boolean(existingProfile));
  };

  // Forçar desconexão do outro aparelho e assumir acesso neste dispositivo
  const handleConfirmDisconnectAndLogin = async () => {
    if (!concurrentSessionData) return;
    setIsLoading(true);

    const newToken = generateSessionToken();
    const deviceSignature = getFullDeviceSignature();

    await dbForceDisconnectOtherSessions(
      concurrentSessionData.user.id, 
      newToken, 
      deviceSignature, 
      concurrentSessionData.user.role
    );

    const sessionUser = concurrentSessionData.user;
    setConcurrentSessionData(null);
    await completeLogin(sessionUser, newToken, deviceSignature, concurrentSessionData.keepRole);
  };

  return (
    <div style={{
      minHeight: '100vh',
      display: 'flex',
      flexDirection: 'column',
      justifyContent: 'space-between',
      padding: '24px 16px',
      position: 'relative',
      overflow: 'hidden'
    }}>
      {/* Top Navbar Limpa (Sem opções administrativas públicas) */}
      <header style={{
        maxWidth: '1200px',
        margin: '0 auto',
        width: '100%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '12px 0',
        zIndex: 10
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <DriveHoraLogo size={44} />
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--text-primary)' }}>DriveHora</span>
              <span style={{
                fontSize: '0.65rem',
                textTransform: 'uppercase',
                fontWeight: 700,
                letterSpacing: '0.05em',
                background: 'var(--verde)',
                color: '#ffffff',
                padding: '2px 8px',
                borderRadius: '6px',
                border: 'none'
              }}>Oficial</span>
            </div>
            <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Motorista particular sob demanda por hora</p>
          </div>
        </div>
      </header>

      {/* Container Central com Grid */}
      <main style={{
        maxWidth: '1100px',
        margin: '30px auto',
        width: '100%',
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))',
        gap: '40px',
        alignItems: 'center',
        zIndex: 10
      }}>
        
        {/* Lado Esquerdo: Apresentação e Benefícios */}
        <div>
          <div style={{
            fontSize: '0.85rem',
            fontWeight: 700,
            color: 'var(--verde-esc)',
            textTransform: 'uppercase',
            letterSpacing: '0.06em',
            marginBottom: '16px'
          }}>
            A Revolução do Transporte por Hora
          </div>

          <h1 style={{ fontSize: '2.5rem', fontWeight: 800, lineHeight: 1.15, marginBottom: '16px', letterSpacing: '-0.03em' }}>
            Contrate motoristas pelo tempo que precisar.
          </h1>

          <p style={{ fontSize: '1rem', color: 'var(--text-secondary)', lineHeight: 1.6, marginBottom: '28px' }}>
            Diferente dos aplicativos convencionais cobrados por km, no <strong>DriveHora</strong> você contrata por bloco de horas (1h a 24h) com preço transparente e atendimento exclusivo.
          </p>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
              <div style={{ background: 'var(--verde-cl)', padding: '8px', borderRadius: '6px', color: 'var(--verde-esc)' }}>
                <Clock size={18} />
              </div>
              <div>
                <strong style={{ fontSize: '0.95rem' }}>Tempo exclusivo dedicado a você</strong>
                <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>O motorista aguarda suas reuniões, compras ou eventos sem cobranças extras.</p>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
              <div style={{ background: 'var(--verde-cl)', padding: '8px', borderRadius: '6px', color: 'var(--verde-esc)' }}>
                <DollarSign size={18} />
              </div>
              <div>
                <strong style={{ fontSize: '0.95rem' }}>Preço transparente e sem surpresas</strong>
                <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Tarifa combinada por hora com paradas ilimitadas, sem tarifas dinâmicas abusivas.</p>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
              <div style={{ background: 'var(--verde-cl)', padding: '8px', borderRadius: '6px', color: 'var(--verde-esc)' }}>
                <ShieldCheck size={18} />
              </div>
              <div>
                <strong style={{ fontSize: '0.95rem' }}>Validação documental rigorosa</strong>
                <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Checagem de CNH com EAR, CRLV do veículo e biometria facial antifraude.</p>
              </div>
            </div>
          </div>
        </div>

        {/* Lado Direito: Card de Login e Cadastro */}
        <div className="glass-panel" style={{ padding: '36px', boxShadow: 'var(--shadow-lg)' }}>
          
          {/* Seletor de Perfil */}
          <div style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: '8px',
            background: 'var(--fundo-2)',
            padding: '6px',
            borderRadius: '6px',
            marginBottom: '24px',
            border: '1px solid var(--border-subtle)'
          }}>
            <button
              type="button"
              onClick={() => setSelectedRole('client')}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                padding: '12px',
                borderRadius: '6px',
                border: 'none',
                cursor: 'pointer',
                fontWeight: 700,
                fontSize: '0.9rem',
                background: selectedRole === 'client' ? 'var(--primary-gradient)' : 'transparent',
                color: selectedRole === 'client' ? '#fff' : 'var(--text-secondary)',
                transition: 'all 0.2s'
              }}
            >
              <Users size={18} />
              <span>Sou Passageiro</span>
            </button>

            <button
              type="button"
              onClick={() => setSelectedRole('driver')}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                padding: '12px',
                borderRadius: '6px',
                border: 'none',
                cursor: 'pointer',
                fontWeight: 700,
                fontSize: '0.9rem',
                background: selectedRole === 'driver' ? 'var(--verde)' : 'transparent',
                color: selectedRole === 'driver' ? '#fff' : 'var(--text-secondary)',
                transition: 'all 0.2s'
              }}
            >
              <Car size={18} />
              <span>Sou Motorista</span>
            </button>
          </div>

          <div style={{ marginBottom: '20px' }}>
            <h2 style={{ fontSize: '1.3rem', fontWeight: 800 }}>
              {isSignUp ? `Cadastro de ${selectedRole === 'client' ? 'Passageiro' : 'Motorista Parceiro'}` : `Entrar como ${selectedRole === 'client' ? 'Passageiro' : 'Motorista'}`}
            </h2>
            <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginTop: '4px' }}>
              {isSignUp ? 'Preencha seus dados para começar' : 'Informe suas credenciais para acessar sua conta'}
            </p>
          </div>

          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            {isSignUp && (
              <>
                <div className="input-group">
                  <label>Nome Completo</label>
                  <div style={{ position: 'relative' }}>
                    <User size={18} style={{ position: 'absolute', left: '12px', top: '13px', color: 'var(--text-muted)' }} />
                    <input
                      type="text"
                      className="custom-input"
                      style={{ paddingLeft: '38px' }}
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Seu nome completo"
                      required
                    />
                  </div>
                </div>

                <div className="input-group">
                  <label>Celular / WhatsApp</label>
                  <div style={{ position: 'relative' }}>
                    <Phone size={18} style={{ position: 'absolute', left: '12px', top: '13px', color: 'var(--text-muted)' }} />
                    <input
                      type="tel"
                      className="custom-input"
                      style={{ paddingLeft: '38px' }}
                      value={phone}
                      onChange={(e) => setPhone(formatPhone(e.target.value))}
                      placeholder="(00) 00000-0000"
                      maxLength={15}
                      required
                    />
                  </div>
                </div>
              </>
            )}

            <div className="input-group">
              <label>E-mail</label>
              <div style={{ position: 'relative' }}>
                <Mail size={18} style={{ position: 'absolute', left: '12px', top: '13px', color: 'var(--text-muted)' }} />
                <input
                  type="email"
                  className="custom-input"
                  style={{ paddingLeft: '38px' }}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={!!codeStep}
                  placeholder="seu.email@exemplo.com"
                  required
                />
              </div>
            </div>

            {codeStep ? (
              <>
                <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', lineHeight: 1.4 }}>
                  Enviamos um código de 6 dígitos para <strong>{codeStep.email}</strong>. Digite o código e crie sua senha.
                </div>
                <div className="input-group">
                  <label>Código recebido por e-mail</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    className="custom-input"
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="000000"
                    maxLength={6}
                    required
                  />
                </div>
                <div className="input-group">
                  <label>Crie sua senha (mínimo 8 caracteres)</label>
                  <div style={{ position: 'relative' }}>
                    <Lock size={18} style={{ position: 'absolute', left: '12px', top: '13px', color: 'var(--text-muted)' }} />
                    <PasswordInput
                      
                      autoComplete="new-password"
                      className="custom-input"
                      style={{ paddingLeft: '38px' }}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="••••••••"
                      minLength={8}
                      required
                    />
                  </div>
                </div>
                <button type="button" onClick={() => { setCodeStep(null); setCode(''); setNewPassword(''); setFormError(''); }}
                  style={{ background: 'none', border: 'none', color: 'var(--text-muted)', fontSize: '0.8rem', cursor: 'pointer', textDecoration: 'underline', padding: 0, textAlign: 'left' }}>
                  Voltar
                </button>
              </>
            ) : (
              <div className="input-group">
                <label>Senha</label>
                <div style={{ position: 'relative' }}>
                  <Lock size={18} style={{ position: 'absolute', left: '12px', top: '13px', color: 'var(--text-muted)' }} />
                  <PasswordInput
                    
                    autoComplete={isSignUp ? 'new-password' : 'current-password'}
                    className="custom-input"
                    style={{ paddingLeft: '38px' }}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    required={!isSignUp}
                    disabled={isSignUp}
                  />
                </div>
                {isSignUp && (
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                    Você criará a senha no próximo passo, depois de confirmar o e-mail.
                  </div>
                )}
                {!isSignUp && (
                  <button type="button" onClick={handleRecover} disabled={isLoading}
                    style={{ background: 'none', border: 'none', color: 'var(--verde, #058560)', fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer', textDecoration: 'underline', padding: 0, marginTop: '6px', textAlign: 'left' }}>
                    Primeiro acesso ou esqueci minha senha
                  </button>
                )}
              </div>
            )}

            {/* Aceite Obrigatório dos Termos de Uso e LGPD */}
            <div style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: '10px',
              padding: '12px 14px',
              borderRadius: '6px',
              background: acceptedTerms 
                ? (theme === 'light' ? '#EAF0F8' : 'rgba(11, 22, 40, 0.12)') 
                : (termsError ? (theme === 'light' ? '#fef2f2' : 'rgba(179,38,30, 0.12)') : (theme === 'light' ? '#F4F7FC' : 'rgba(255, 255, 255, 0.03)')),
              border: acceptedTerms 
                ? (theme === 'light' ? '1px solid #C3D0E3' : '1px solid rgba(11, 22, 40, 0.35)') 
                : (termsError ? '1px solid #B3261E' : (theme === 'light' ? '1px solid #CBD5E1' : '1px solid var(--border-subtle)')),
              fontSize: '0.8rem',
              color: 'var(--text-secondary)',
              transition: 'all 0.2s'
            }}>
              <input
                type="checkbox"
                id="loginTermsCheckbox"
                checked={acceptedTerms}
                onChange={(e) => {
                  setAcceptedTerms(e.target.checked);
                  if (e.target.checked) setTermsError(false);
                }}
                style={{
                  width: '18px',
                  height: '18px',
                  accentColor: '#1E3A5F',
                  marginTop: '2px',
                  cursor: 'pointer',
                  flexShrink: 0
                }}
                required
              />
              <label htmlFor="loginTermsCheckbox" style={{ cursor: 'pointer', lineHeight: 1.45 }}>
                Declaro que li e concordo expressamente com os{' '}
                <button
                  type="button"
                  onClick={() => {
                    setTermsModalTab('terms');
                    setShowTermsModal(true);
                  }}
                  style={{
                    background: 'none',
                    border: 'none',
                    padding: 0,
                    color: theme === 'light' ? '#0B1628' : '#55607A',
                    fontWeight: 700,
                    textDecoration: 'underline',
                    cursor: 'pointer'
                  }}
                >
                  Termos de Uso
                </button>
                {' '}e com a{' '}
                <button
                  type="button"
                  onClick={() => {
                    setTermsModalTab('privacy');
                    setShowTermsModal(true);
                  }}
                  style={{
                    background: 'none',
                    border: 'none',
                    padding: 0,
                    color: theme === 'light' ? '#0B1628' : '#55607A',
                    fontWeight: 700,
                    textDecoration: 'underline',
                    cursor: 'pointer'
                  }}
                >
                  Política de Privacidade & Proteção de Dados (LGPD)
                </button>.
                {termsError && (
                  <span style={{ color: '#B3261E', display: 'block', fontWeight: 700, marginTop: '4px' }}>
                    <IcTriangleAlert size={14} style={{ verticalAlign: '-2px', flexShrink: 0 }} /> O aceite dos termos é obrigatório para acessar o aplicativo.
                  </span>
                )}
              </label>
            </div>

            {formError && (
              <div role="alert" style={{ background: 'rgba(179,38,30,0.12)', border: '1px solid #B3261E', color: '#B3261E', borderRadius: '6px', padding: '10px 12px', fontSize: '0.82rem', fontWeight: 600 }}>
                {formError}
              </div>
            )}

            <button
              type="submit"
              disabled={isLoading}
              className={selectedRole === 'driver' ? 'btn-success' : 'btn-primary'}
              style={{ width: '100%', padding: '14px', marginTop: '6px', fontSize: '1rem' }}
            >
              <LogIn size={18} />
              <span>{codeStep ? 'Confirmar e entrar' : (isSignUp ? 'Enviar código por e-mail' : 'Entrar no Sistema')}</span>
            </button>
          </form>

          {/* Alternar Cadastro / Login */}
          <div style={{ textAlign: 'center', marginTop: '16px' }}>
            <button
              type="button"
              onClick={() => setIsSignUp(!isSignUp)}
              style={{
                background: 'none',
                border: 'none',
                color: '#55607A',
                fontSize: '0.85rem',
                cursor: 'pointer',
                fontWeight: 600
              }}
            >
              {isSignUp ? 'Já tem uma conta? Clique aqui para entrar' : 'Ainda não tem conta? Cadastre-se gratuitamente'}
            </button>
          </div>
        </div>

      </main>

      {/* MODAL DE SESSÃO ATIVA EM OUTRO DISPOSITIVO */}
      {concurrentSessionData && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: 'rgba(0, 0, 0, 0.85)',
          backdropFilter: 'blur(10px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999,
          padding: '20px'
        }}>
          <div className="glass-panel" style={{
            maxWidth: '480px',
            width: '100%',
            padding: '32px 24px',
            borderRadius: '8px',
            border: '1px solid rgba(185,134,0, 0.4)',
            boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.8)',
            textAlign: 'center',
            display: 'flex',
            flexDirection: 'column',
            gap: '16px'
          }}>
            <div style={{
              width: '64px',
              height: '64px',
              borderRadius: '6px',
              background: 'rgba(217,119,6, 0.15)',
              border: '1px solid rgba(185,134,0, 0.3)',
              color: '#058560',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              margin: '0 auto'
            }}>
              <ShieldAlert size={34} />
            </div>

            <div>
              <h3 style={{ fontSize: '1.25rem', fontWeight: 800, color: '#fff', margin: '0 0 6px' }}>
                Sessão Ativa em Outro Dispositivo
              </h3>
              <p style={{ fontSize: '0.85rem', color: '#8A94A8', margin: 0, lineHeight: 1.5 }}>
                Esta conta já está conectada em <strong style={{ color: '#058560' }}>{concurrentSessionData.existingDevice}</strong>.
              </p>
            </div>

            <div style={{
              background: 'rgba(255, 255, 255, 0.03)',
              border: '1px solid rgba(255, 255, 255, 0.08)',
              borderRadius: '6px',
              padding: '12px 16px',
              fontSize: '0.8rem',
              color: 'var(--text-secondary)',
              textAlign: 'left',
              lineHeight: 1.5
            }}>
              <IcLock size={14} style={{ verticalAlign: '-2px', flexShrink: 0 }} /> <strong>Regra de Segurança:</strong> Para evitar o compartilhamento de contas e garantir a segurança das viagens, o DriveHora permite apenas <strong>1 dispositivo conectado por vez</strong>.
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '6px' }}>
              <button
                type="button"
                onClick={handleConfirmDisconnectAndLogin}
                disabled={isLoading}
                className="btn-primary"
                style={{
                  width: '100%',
                  padding: '12px',
                  fontSize: '0.9rem',
                  fontWeight: 700,
                  justifyContent: 'center',
                  background: '#058560',
                  color: '#000'
                }}
              >
                <LogOut size={16} />
                <span>Desconectar Outro Aparelho e Entrar Aqui</span>
              </button>

              <button
                type="button"
                onClick={() => setConcurrentSessionData(null)}
                disabled={isLoading}
                className="btn-outline"
                style={{
                  width: '100%',
                  padding: '10px',
                  fontSize: '0.85rem',
                  justifyContent: 'center'
                }}
              >
                <X size={15} />
                <span>Cancelar e Manter no Outro Aparelho</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Footer com Links Legais */}
      <footer style={{
        maxWidth: '1100px',
        margin: '0 auto',
        width: '100%',
        textAlign: 'center',
        fontSize: '0.8rem',
        color: 'var(--text-muted)',
        paddingTop: '20px',
        borderTop: '1px solid var(--border-subtle)',
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
        alignItems: 'center'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap', justifyContent: 'center' }}>
          <button
            type="button"
            onClick={() => {
              setTermsModalTab('terms');
              setShowTermsModal(true);
            }}
            style={{
              background: 'none',
              border: 'none',
              padding: 0,
              fontSize: '0.78rem',
              color: theme === 'light' ? '#1E3A5F' : '#55607A',
              cursor: 'pointer',
              textDecoration: 'underline'
            }}
          >
            Termos de Uso
          </button>
          <span>•</span>
          <button
            type="button"
            onClick={() => {
              setTermsModalTab('privacy');
              setShowTermsModal(true);
            }}
            style={{
              background: 'none',
              border: 'none',
              padding: 0,
              fontSize: '0.78rem',
              color: theme === 'light' ? '#1E3A5F' : '#55607A',
              cursor: 'pointer',
              textDecoration: 'underline'
            }}
          >
            Política de Privacidade & Proteção de Dados (LGPD)
          </button>
        </div>
        <div>
          © 2026 DriveHora — Plataforma de Motoristas Particulares por Hora. Todos os direitos reservados.
        </div>
      </footer>

      {/* Modal Interativo de Termos de Uso e LGPD */}
      <TermsAndPrivacyModal
        isOpen={showTermsModal}
        onClose={() => setShowTermsModal(false)}
        initialTab={termsModalTab}
        theme={theme}
        mustAccept={false}
        onAccept={() => {
          setAcceptedTerms(true);
          setTermsError(false);
        }}
      />
    </div>
  );
};
