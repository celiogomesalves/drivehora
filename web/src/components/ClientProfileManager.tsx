import React, { useState, useEffect, useRef } from 'react';
import { User, CheckCircle2, AlertCircle, Save, MapPin, FileText, Lock, X, RefreshCw, Camera, Crown as IcCrown, FileText as IcFileText } from 'lucide-react';
import type { UserProfile, ClientProfile } from '../types/auth';
import { formatCep, fetchAddressByCep } from '../services/cepService';
import { formatPhone, formatCpf, validateCpf, validatePhone } from '../utils/formatters';
import { dbSaveClientProfile } from '../services/dbService';

interface ClientProfileManagerProps {
  user: UserProfile;
  initialProfile?: ClientProfile | null;
  isApproved?: boolean;
  hasCompletedRides?: boolean;
  isUserAdmin?: boolean;
  onSaveSuccess: (updatedProfile: ClientProfile) => void;
}

export const ClientProfileManager: React.FC<ClientProfileManagerProps> = ({
  user,
  initialProfile,
  isApproved,
  hasCompletedRides,
  isUserAdmin,
  onSaveSuccess
}) => {
  const isPlaceholderName = (n?: string) => !n || n.trim() === 'Passageiro DriveHora';
  const [fullName, setFullName] = useState<string>((!isPlaceholderName(initialProfile?.fullName) ? initialProfile!.fullName : (!isPlaceholderName(user.fullName) ? user.fullName : '')) || '');
  const [email] = useState(user.email || '');
  const [phone, setPhone] = useState(formatPhone(user.phone || initialProfile?.phone || ''));
  const [cpf, setCpf] = useState(formatCpf(initialProfile?.cpf || ''));
  
  const [cep, setCep] = useState(formatCep(initialProfile?.cep || ''));
  const [street, setStreet] = useState(initialProfile?.street || '');
  const [number, setNumber] = useState(initialProfile?.number || '');
  const [complement, setComplement] = useState(initialProfile?.complement || '');
  const [neighborhood, setNeighborhood] = useState(initialProfile?.neighborhood || '');
  const [city, setCity] = useState(initialProfile?.city || '');
  const [state, setState] = useState(initialProfile?.state || '');

  const [isLoadingCep, setIsLoadingCep] = useState(false);
  const [cepNotFound, setCepNotFound] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState(false);

  const numberInputRef = useRef<HTMLInputElement>(null);

  // Modal de solicitação de alteração de dados
  const [showChangeRequest, setShowChangeRequest] = useState(false);
  const [changeRequestText, setChangeRequestText] = useState('');
  const [changeRequestSent, setChangeRequestSent] = useState(false);

  // Foto de perfil do passageiro
  const [profilePhotoUrl, setProfilePhotoUrl] = useState<string>(initialProfile?.profilePhotoUrl || '');
  const profilePhotoInputRef = useRef<HTMLInputElement>(null);

  // Apenas Nome e CPF são protegidos contra alteração direta após homologação; Endereço e Telefone são sempre editáveis
  const isNameLocked = Boolean(((isApproved || hasCompletedRides || initialProfile?.isProfileComplete) && !isUserAdmin) && !(isPlaceholderName(initialProfile?.fullName) && isPlaceholderName(user.fullName)));
  const isIdentityLocked = Boolean((isApproved || hasCompletedRides || initialProfile?.isProfileComplete) && !isUserAdmin);

  useEffect(() => {
    if (initialProfile) {
      if (initialProfile.fullName && initialProfile.fullName !== 'Passageiro DriveHora') setFullName(initialProfile.fullName);
      if (initialProfile.cpf) setCpf(formatCpf(initialProfile.cpf));
      if (initialProfile.phone) setPhone(formatPhone(initialProfile.phone));
      if (initialProfile.cep) setCep(formatCep(initialProfile.cep));
      if (initialProfile.street) setStreet(initialProfile.street);
      if (initialProfile.number) setNumber(initialProfile.number);
      if (initialProfile.complement) setComplement(initialProfile.complement);
      if (initialProfile.neighborhood) setNeighborhood(initialProfile.neighborhood);
      if (initialProfile.city) setCity(initialProfile.city);
      if (initialProfile.state) setState(initialProfile.state);
    } else if (user.fullName && user.fullName !== 'Passageiro DriveHora') {
      setFullName(user.fullName);
    }
  }, [initialProfile, user.fullName]);

  const handleCepChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setCepNotFound(false);
    const formatted = formatCep(e.target.value);
    setCep(formatted);

    const clean = formatted.replace(/\D/g, '');
    if (clean.length === 8) {
      setIsLoadingCep(true);
      const result = await fetchAddressByCep(clean);
      setIsLoadingCep(false);
      if (result) {
        setStreet(result.logradouro || '');
        setNeighborhood(result.bairro || '');
        setCity(result.localidade || '');
        setState(result.uf || '');
        setCepNotFound(false);
        // Foco automático no número após autocompletar
        setTimeout(() => {
          numberInputRef.current?.focus();
        }, 80);
      } else {
        // CEP sem endereço: limpa os campos preenchidos e avisa
        setStreet('');
        setNeighborhood('');
        setCity('');
        setState('');
        setComplement('');
        setCepNotFound(true);
      }
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    // 1. Validação de Nome
    if (!fullName.trim() || fullName.trim().split(' ').length < 2) {
      setErrorMessage('Por favor, informe seu Nome Completo (nome e sobrenome).');
      return;
    }

    // 2. Validação Real de CPF
    if (!validateCpf(cpf)) {
      setErrorMessage('CPF inválido. Para emissão de pagamentos Pix pelos Gateways, um CPF autêntico é obrigatório.');
      return;
    }

    // 3. Validação de Telefone
    if (!validatePhone(phone)) {
      setErrorMessage('Número de celular/WhatsApp inválido. Informe o DDD e o número com 9 dígitos.');
      return;
    }

    setIsSaving(true);
    try {
      const updatedClientProfile: ClientProfile = {
        id: initialProfile?.id || ('client_' + user.id),
        userId: user.id,
        fullName: fullName.trim(),
        phone: phone.replace(/\D/g, ''),
        cpf: cpf.replace(/\D/g, ''),
        cep: cep.replace(/\D/g, ''),
        street: street.trim(),
        number: number.trim(),
        complement: complement.trim(),
        neighborhood: neighborhood.trim(),
        city: city.trim(),
        state: state.trim().toUpperCase(),
        isProfileComplete: true,
        profilePhotoUrl: profilePhotoUrl || undefined
      };

      await dbSaveClientProfile(updatedClientProfile, user);
      onSaveSuccess(updatedClientProfile);
      setSuccessNotice(true);
      setTimeout(() => setSuccessNotice(false), 4000);
    } catch (err: any) {
      setErrorMessage(err.message || 'Erro ao salvar os dados. Tente novamente.');
    } finally {
      setIsSaving(false);
    }
  };

  const isCpfValid = validateCpf(cpf);
  const isPhoneValid = validatePhone(phone);

  return (
    <div className="glass-panel" style={{ padding: '18px 20px', maxWidth: '680px', margin: '0 auto' }}>
      {/* Cabeçalho Compacto da Aba Meus Dados */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px', marginBottom: '14px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <div style={{
            width: '36px',
            height: '36px',
            borderRadius: '4px',
            background: 'rgba(11, 22, 40, 0.15)',
            border: '1px solid rgba(11, 22, 40, 0.3)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#55607A',
            flexShrink: 0
          }}>
            <User size={18} />
          </div>
          <div>
            <h2 style={{ fontSize: '1.05rem', fontWeight: 700, color: '#fff', margin: 0 }}>
              Meus Dados Cadastrais
            </h2>
            <p style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', margin: '2px 0 0 0' }}>
              Dados cadastrais e fiscais utilizados nas faturas e corridas da plataforma.
            </p>
          </div>
        </div>

        {isUserAdmin && (
          <span style={{
            fontSize: '0.7rem',
            background: 'rgba(11, 22, 40, 0.06)',
            border: '1px solid rgba(11, 22, 40, 0.18)',
            color: '#058560',
            padding: '2px 8px',
            borderRadius: '4px',
            fontWeight: 700
          }}>
            <IcCrown size={14} style={{ verticalAlign: '-2px', flexShrink: 0 }} /> Painel Admin (Edição Livre)
          </span>
        )}
      </div>

      {/* Foto de Perfil do Passageiro */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        gap: '16px',
        marginBottom: '18px',
        padding: '14px 16px',
        background: 'rgba(11, 22, 40, 0.06)',
        border: '1px solid rgba(11, 22, 40, 0.2)',
        borderRadius: '6px'
      }}>
        <div
          onClick={() => profilePhotoInputRef.current?.click()}
          style={{
            width: '64px',
            height: '64px',
            borderRadius: '50%',
            background: profilePhotoUrl ? 'transparent' : '#0B1628',
            border: '2px solid rgba(11, 22, 40, 0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            overflow: 'hidden',
            flexShrink: 0,
            position: 'relative',
            transition: 'transform 0.2s ease'
          }}
          title="Clique para alterar sua foto de perfil"
        >
          {profilePhotoUrl ? (
            <img src={profilePhotoUrl} alt="Foto de perfil" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
          ) : (
            <Camera size={24} color="#fff" />
          )}
          <div style={{
            position: 'absolute',
            bottom: 0,
            left: 0,
            right: 0,
            height: '22px',
            background: 'rgba(0,0,0,0.55)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center'
          }}>
            <Camera size={12} color="#fff" />
          </div>
        </div>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--text-primary, #fff)' }}>
            Foto de Perfil
          </div>
          <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary, #8A94A8)', marginTop: '2px' }}>
            {profilePhotoUrl ? 'Toque para alterar sua foto' : 'Adicione uma foto para facilitar sua identificação'}
          </div>
        </div>
        <input
          ref={profilePhotoInputRef}
          type="file"
          accept="image/*"
          style={{ display: 'none' }}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            const reader = new FileReader();
            reader.onload = (ev) => {
              const img = new Image();
              img.onload = () => {
                const canvas = document.createElement('canvas');
                const maxSize = 400;
                let w = img.width;
                let h = img.height;
                if (w > maxSize || h > maxSize) {
                  if (w > h) { h = Math.round((h / w) * maxSize); w = maxSize; }
                  else { w = Math.round((w / h) * maxSize); h = maxSize; }
                }
                canvas.width = w;
                canvas.height = h;
                const ctx = canvas.getContext('2d');
                ctx?.drawImage(img, 0, 0, w, h);
                const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
                setProfilePhotoUrl(dataUrl);
              };
              img.src = ev.target?.result as string;
            };
            reader.readAsDataURL(file);
          }}
        />
      </div>

      {/* Banner de Cadastro Homologado (Nome e CPF Protegidos, Endereço Editável) */}
      {isIdentityLocked && (
        <div style={{
          background: 'rgba(6,162,115, 0.12)',
          border: '1px solid rgba(62,142,90, 0.35)',
          borderRadius: '6px',
          padding: '12px 14px',
          marginBottom: '16px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px',
          flexWrap: 'wrap'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div style={{
              width: '32px', height: '32px', borderRadius: '50%',
              background: 'rgba(6,162,115, 0.2)',
              display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0
            }}>
              <Lock size={16} color="#058560" />
            </div>
            <div>
              <p style={{ fontSize: '0.86rem', fontWeight: 800, color: '#058560', margin: 0 }}>
                Cadastro Homologado • Endereço Editável
              </p>
              <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', margin: '2px 0 0' }}>
                Endereço e celular podem ser atualizados livremente. Nome e CPF são mantidos por segurança fiscal.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => { setShowChangeRequest(true); setChangeRequestSent(false); setChangeRequestText(''); }}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: '6px',
              padding: '6px 12px', borderRadius: '4px',
              background: 'rgba(6,162,115, 0.2)',
              border: '1px solid rgba(62,142,90, 0.4)',
              color: '#058560', fontWeight: 700, fontSize: '0.78rem',
              cursor: 'pointer', flexShrink: 0,
              whiteSpace: 'nowrap'
            }}
          >
            <FileText size={13} />
            <span>Alterar Nome/CPF</span>
          </button>
        </div>
      )}

      {errorMessage && (
        <div style={{
          padding: '10px 14px',
          borderRadius: '4px',
          background: 'rgba(11, 22, 40, 0.06)',
          border: '1px solid rgba(179,38,30, 0.35)',
          color: '#8E1B14',
          fontSize: '0.8rem',
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          marginBottom: '14px'
        }}>
          <AlertCircle size={16} color="#B3261E" style={{ flexShrink: 0 }} />
          <span>{errorMessage}</span>
        </div>
      )}

      {successNotice && (
        <div style={{
          padding: '10px 14px',
          borderRadius: '4px',
          background: 'rgba(6,162,115, 0.15)',
          border: '1px solid rgba(62,142,90, 0.4)',
          color: '#046C4E',
          fontSize: '0.82rem',
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          marginBottom: '14px'
        }}>
          <CheckCircle2 size={16} color="#058560" style={{ flexShrink: 0 }} />
          <span>Dados cadastrais atualizados e validados com sucesso!</span>
        </div>
      )}

      <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        {/* Dados Pessoais & Fiscais Obrigatórios */}
        <div className="profile-section-card">
          <div className="profile-section-title">
            <FileText size={14} color="#55607A" />
            <span>1. Dados Pessoais Obrigatórios</span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '12px' }}>
            <div>
              <label className="profile-field-label">
                Nome Completo *
              </label>
              <input
                type="text"
                required
                disabled={isNameLocked}
                placeholder="Ex: Carlos Eduardo Silva"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="input-field"
                style={{
                  width: '100%',
                  fontSize: '0.82rem',
                  ...(isNameLocked ? { opacity: 0.75, cursor: 'not-allowed', background: 'rgba(255, 255, 255, 0.02)' } : {})
                }}
              />
            </div>

            <div>
              <label className="profile-field-label">
                CPF (Obrigatório para emissão Pix) *
              </label>
              <div style={{ position: 'relative' }}>
                <input
                  type="text"
                  required
                  disabled={isIdentityLocked}
                  placeholder="000.000.000-00"
                  maxLength={14}
                  value={cpf}
                  onChange={(e) => setCpf(formatCpf(e.target.value))}
                  className="input-field"
                  style={{
                    width: '100%',
                    fontSize: '0.82rem',
                    borderColor: cpf.length === 14 ? (isCpfValid ? '#058560' : '#B3261E') : undefined,
                    ...(isIdentityLocked ? { opacity: 0.75, cursor: 'not-allowed', background: 'rgba(255, 255, 255, 0.02)' } : {})
                  }}
                />
                {cpf.length === 14 && (
                  <span style={{
                    position: 'absolute',
                    right: '10px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    fontSize: '0.7rem',
                    fontWeight: 700,
                    color: isCpfValid ? '#058560' : '#B3261E'
                  }}>
                    {isCpfValid ? 'Válido' : 'Inválido'}
                  </span>
                )}
              </div>
            </div>

            <div>
              <label className="profile-field-label">
                Celular / WhatsApp com DDD *
              </label>
              <div style={{ position: 'relative' }}>
                <input
                  type="text"
                  required
                  placeholder="(11) 98765-4321"
                  maxLength={15}
                  value={phone}
                  onChange={(e) => setPhone(formatPhone(e.target.value))}
                  className="input-field"
                  style={{
                    width: '100%',
                    fontSize: '0.82rem',
                    borderColor: phone.length >= 14 ? (isPhoneValid ? '#058560' : '#B3261E') : undefined
                  }}
                />
                {phone.length >= 14 && (
                  <span style={{
                    position: 'absolute',
                    right: '10px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    fontSize: '0.7rem',
                    fontWeight: 700,
                    color: isPhoneValid ? '#058560' : '#B3261E'
                  }}>
                    {isPhoneValid ? 'Válido' : 'Inválido'}
                  </span>
                )}
              </div>
            </div>

            <div>
              <label className="profile-field-label">
                E-mail Cadastrado
              </label>
              <input
                type="email"
                disabled
                value={email}
                className="input-field"
                style={{ width: '100%', fontSize: '0.82rem', opacity: 0.6, cursor: 'not-allowed' }}
              />
            </div>
          </div>
        </div>

        {/* Endereço Residencial (Para Faturamento e Embarque) */}
        <div className="profile-section-card">
          <div className="profile-section-title">
            <MapPin size={14} color="#8FA3C0" />
            <span>2. Endereço Residencial (Busca Automática por CEP)</span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '10px' }}>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                <label className="profile-field-label" style={{ marginBottom: 0 }}>
                  CEP *
                </label>
                {isLoadingCep && (
                  <span style={{ fontSize: '0.7rem', color: '#8FA3C0', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '4px' }}>
                    <RefreshCw size={11} className="animate-spin" />
                    Buscando endereço...
                  </span>
                )}
              </div>
              <div style={{ position: 'relative' }}>
                <input
                  type="text"
                  placeholder="00000-000"
                  maxLength={9}
                  value={cep}
                  onChange={handleCepChange}
                  className="input-field"
                  style={{
                    width: '100%',
                    fontSize: '0.82rem',
                    borderColor: cepNotFound ? '#B3261E' : undefined
                  }}
                />
                {isLoadingCep && (
                  <span style={{ position: 'absolute', right: '10px', top: '50%', transform: 'translateY(-50%)' }}>
                    <RefreshCw size={14} className="animate-spin" color="#8FA3C0" />
                  </span>
                )}
              </div>
              {cepNotFound && (
                <p style={{ margin: '4px 0 0', fontSize: '0.7rem', color: '#B3261E' }}>
                  CEP não encontrado. Os campos de endereço foram limpos: confira o CEP ou preencha manualmente.
                </p>
              )}
            </div>

            <div style={{ gridColumn: 'span 2' }}>
              <label className="profile-field-label">
                Rua / Logradouro
              </label>
              <input
                type="text"
                placeholder="Nome da sua rua ou avenida"
                value={street}
                onChange={(e) => setStreet(e.target.value)}
                className="input-field"
                style={{
                  width: '100%',
                  fontSize: '0.82rem'
                }}
              />
            </div>

            <div>
              <label className="profile-field-label">
                Número
              </label>
              <input
                ref={numberInputRef}
                type="text"
                placeholder="Ex: 123"
                value={number}
                onChange={(e) => setNumber(e.target.value)}
                className="input-field"
                style={{
                  width: '100%',
                  fontSize: '0.82rem'
                }}
              />
            </div>

            <div>
              <label className="profile-field-label">
                Complemento
              </label>
              <input
                type="text"
                placeholder="Apto, Bloco..."
                value={complement}
                onChange={(e) => setComplement(e.target.value)}
                className="input-field"
                style={{
                  width: '100%',
                  fontSize: '0.82rem'
                }}
              />
            </div>

            <div>
              <label className="profile-field-label">
                Bairro
              </label>
              <input
                type="text"
                placeholder="Seu bairro"
                value={neighborhood}
                onChange={(e) => setNeighborhood(e.target.value)}
                className="input-field"
                style={{
                  width: '100%',
                  fontSize: '0.82rem'
                }}
              />
            </div>

            <div>
              <label className="profile-field-label">
                Cidade
              </label>
              <input
                type="text"
                placeholder="Sua cidade"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="input-field"
                style={{
                  width: '100%',
                  fontSize: '0.82rem'
                }}
              />
            </div>

            <div>
              <label className="profile-field-label">
                Estado (UF)
              </label>
              <input
                type="text"
                maxLength={2}
                placeholder="UF"
                value={state}
                onChange={(e) => setState(e.target.value.toUpperCase())}
                className="input-field"
                style={{
                  width: '100%',
                  fontSize: '0.82rem'
                }}
              />
            </div>
          </div>
        </div>

        {/* Rodapé de Ações */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '6px', flexWrap: 'wrap', gap: '10px' }}>
          {isIdentityLocked ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: '#058560', fontSize: '0.78rem', fontWeight: 600 }}>
              <Lock size={14} />
              <span>Nome e CPF protegidos • Endereço editável</span>
            </div>
          ) : <div />}
          <div style={{ display: 'flex', gap: '10px' }}>
            <button
              type="submit"
              disabled={isSaving || !isCpfValid || !isPhoneValid}
              className="btn-primary"
              style={{
                padding: '9px 22px',
                fontSize: '0.85rem',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                borderRadius: '4px',
                whiteSpace: 'nowrap'
              }}
            >
              {isSaving ? (
                <>
                  <RefreshCw size={14} className="animate-spin" />
                  <span>Salvando Dados...</span>
                </>
              ) : (
                <>
                  <Save size={15} />
                  <span>Salvar Dados Cadastrais</span>
                </>
              )}
            </button>
          </div>
        </div>
      </form>

      {/* MODAL DE SOLICITAÇÃO DE ALTERAÇÃO DE DADOS */}
      {showChangeRequest && (
        <div style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(0, 0, 0, 0.85)',
          backdropFilter: 'blur(10px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999,
          padding: '20px'
        }}>
          <div style={{
            background: 'var(--bg-secondary)',
            border: '1px solid var(--border-subtle)',
            borderRadius: '6px',
            padding: '24px 20px',
            maxWidth: '480px',
            width: '100%',
            display: 'flex',
            flexDirection: 'column',
            gap: '14px',
            boxShadow: '0 20px 40px rgba(0,0,0,0.3)'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div>
                <h3 style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>
                  <IcFileText size={14} style={{ verticalAlign: '-2px', flexShrink: 0 }} /> Solicitar Alteração de Dados
                </h3>
                <p style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '4px' }}>
                  Informe quais dados cadastrais ou endereço precisam ser corrigidos. A moderação analisará seu pedido.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowChangeRequest(false)}
                style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', flexShrink: 0 }}
              >
                <X size={20} />
              </button>
            </div>

            {changeRequestSent ? (
              <div style={{
                background: 'rgba(6,162,115, 0.12)',
                border: '1px solid rgba(62,142,90, 0.3)',
                borderRadius: '6px',
                padding: '18px',
                textAlign: 'center'
              }}>
                <CheckCircle2 size={32} color="#058560" style={{ margin: '0 auto 10px' }} />
                <p style={{ fontWeight: 700, color: '#058560', margin: 0, fontSize: '0.9rem' }}>Solicitação enviada com sucesso!</p>
                <p style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '4px' }}>
                  O suporte/administrador foi notificado e atualizará seus dados após a conferência.
                </p>
                <button
                  type="button"
                  onClick={() => setShowChangeRequest(false)}
                  className="btn-primary"
                  style={{ marginTop: '14px', padding: '7px 20px', fontSize: '0.82rem', borderRadius: '4px' }}
                >
                  Concluir
                </button>
              </div>
            ) : (
              <>
                <textarea
                  value={changeRequestText}
                  onChange={e => setChangeRequestText(e.target.value)}
                  placeholder="Descreva quais dados precisam ser alterados e o motivo. Ex: Troca de telefone para (11) 98765-4321 ou novo endereço na Rua XYZ, 100."
                  style={{
                    width: '100%',
                    minHeight: '120px',
                    background: 'var(--bg-primary)',
                    border: '1px solid var(--border-subtle)',
                    borderRadius: '4px',
                    padding: '12px',
                    color: 'var(--text-primary)',
                    fontSize: '0.85rem',
                    resize: 'vertical',
                    fontFamily: 'inherit',
                    boxSizing: 'border-box'
                  }}
                />
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => setShowChangeRequest(false)}
                    className="btn-outline"
                    style={{
                      flex: 1,
                      padding: '9px',
                      fontSize: '0.82rem',
                      justifyContent: 'center',
                      borderRadius: '4px',
                      color: 'var(--text-primary)',
                      borderColor: 'var(--border-subtle)'
                    }}
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={!changeRequestText.trim() || changeRequestText.trim().length < 10}
                    onClick={() => {
                      try {
                        const requests = JSON.parse(localStorage.getItem('drivehora_change_requests') || '[]');
                        requests.push({
                          role: 'client',
                          userId: user.id,
                          clientId: user.id,
                          userName: fullName || user.fullName,
                          userEmail: user.email,
                          userPhone: phone,
                          message: changeRequestText.trim(),
                          createdAt: new Date().toISOString(),
                          status: 'pending'
                        });
                        localStorage.setItem('drivehora_change_requests', JSON.stringify(requests));
                      } catch (e) {}
                      setChangeRequestSent(true);
                    }}
                    className="btn-primary"
                    style={{
                      flex: 1,
                      padding: '9px',
                      fontSize: '0.82rem',
                      justifyContent: 'center',
                      borderRadius: '4px',
                      opacity: (!changeRequestText.trim() || changeRequestText.trim().length < 10) ? 0.5 : 1
                    }}
                  >
                    Enviar ao Suporte
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
