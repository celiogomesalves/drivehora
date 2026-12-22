import { useState } from 'react';
import { Star, ShieldAlert, CheckCircle2, MessageSquare, Heart, ThumbsUp, AlertCircle, Check as IcCheck, Star as IcStar } from 'lucide-react';
import { dbSubmitRating, type DbRide } from '../services/dbService';
import { triggerHaptic } from '../utils/haptics';

interface RatingModalProps {
  ride: DbRide;
  currentUserRole: 'client' | 'driver';
  currentUserId: string;
  isFavorite?: boolean;
  onToggleFavorite?: (driverId: string) => Promise<void> | void;
  onRatingCompleted: () => void;
}

export function RatingModal({
  ride,
  currentUserRole,
  currentUserId,
  isFavorite = false,
  onToggleFavorite,
  onRatingCompleted
}: RatingModalProps) {
  const [score, setScore] = useState<number>(5);
  const [hoverScore, setHoverScore] = useState<number>(0);
  const [comment, setComment] = useState<string>('');
  const [selectedChips, setSelectedChips] = useState<string[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [wantsToFavorite, setWantsToFavorite] = useState<boolean>(false);

  const positiveChips = [
    'Carro Super Limpo',
    'Ótima Conversa',
    'Direção Segura',
    '⏱️ Pontualidade 100%',
    'Clima Perfeito',
    'Música Agradável'
  ];

  const negativeChips = [
    'Atraso excessivo',
    'Veículo sujo ou com odor',
    'Direção imprudente/brusca',
    'Comportamento inadequado'
  ];

  const toggleChip = (chip: string) => {
    triggerHaptic('light');
    setSelectedChips(prev => {
      const exists = prev.includes(chip);
      const next = exists ? prev.filter(c => c !== chip) : [...prev, chip];
      // Atualiza o comentário automaticamente com os chips selecionados
      const customParts = comment.split(' • ').filter(part => !positiveChips.includes(part) && !negativeChips.includes(part));
      const cleanCustom = customParts.join(' ').trim();
      const combined = [...next, cleanCustom].filter(Boolean).join(' • ');
      setComment(combined);
      return next;
    });
  };

  const handleStarClick = (star: number) => {
    triggerHaptic('medium');
    setScore(star);
    setSelectedChips([]);
  };

  const isClient = currentUserRole === 'client';
  const targetUserName = isClient
    ? (ride.driverName || 'Motorista Parceiro')
    : (ride.clientName || 'Passageiro');

  const targetUserId = isClient ? (ride.driverId || '') : (ride.clientId || '');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    // Para notas 1, 2 ou 3 estrelas, a justificativa/comentário é obrigatória
    if (score <= 3 && comment.trim().length < 5) {
      triggerHaptic('warning');
      setErrorMessage('Para notas até 3 estrelas, por favor escreva uma breve justificativa para nossa equipe de qualidade.');
      return;
    }

    setIsSubmitting(true);
    try {
      // Se for passageiro e optou por favoritar motorista que ainda não é favorito
      if (isClient && wantsToFavorite && !isFavorite && onToggleFavorite && targetUserId) {
        try {
          await onToggleFavorite(targetUserId);
        } catch (e) {
          console.warn('Erro ao favoritar motorista no encerramento da avaliação:', e);
        }
      }

      await dbSubmitRating({
        id: 'rating_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        rideId: ride.id,
        fromUserId: currentUserId,
        toUserId: targetUserId,
        score,
        comment: comment.trim(),
        createdAt: Date.now()
      });
      triggerHaptic('success');
      onRatingCompleted();
    } catch (err: any) {
      console.warn('Erro ao registrar avaliação:', err);
      // Mesmo se houver inconsistência de conexão, avança para não travar o usuário
      triggerHaptic('medium');
      onRatingCompleted();
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 999999,
        background: 'rgba(11, 22, 40, 0.88)',
        backdropFilter: 'blur(12px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px'
      }}
    >
      <div
        className="glass-panel animate-modal-alert"
        style={{
          width: '100%',
          maxWidth: '460px',
          background: '#0b1120',
          border: '1.5px solid rgba(11, 22, 40, 0.4)',
          borderRadius: '8px',
          padding: '28px',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.8), 0 0 40px rgba(11, 22, 40, 0.25)',
          position: 'relative'
        }}
      >
        <div style={{ textAlign: 'center', marginBottom: '20px' }}>
          <div
            style={{
              width: '60px',
              height: '60px',
              borderRadius: '6px',
              background: 'rgba(185,134,0, 0.25)',
              border: '1px solid rgba(185,134,0, 0.4)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              margin: '0 auto 12px',
              color: '#058560'
            }}
          >
            <Star size={32} fill="#058560" />
          </div>

          <h3 style={{ fontSize: '1.25rem', fontWeight: 800, color: '#fff', margin: 0 }}>
            {isClient ? 'Avalie seu Motorista' : 'Avalie seu Passageiro'}
          </h3>
          <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginTop: '6px', lineHeight: 1.4 }}>
            Sua opinião é <strong>obrigatória e essencial</strong> para mantermos a qualidade e segurança da plataforma DriveHora.
          </p>
          <div
            style={{
              display: 'inline-block',
              marginTop: '8px',
              padding: '4px 12px',
              borderRadius: '6px',
              background: 'rgba(255, 255, 255, 0.05)',
              fontSize: '0.8rem',
              color: '#8A94A8',
              border: '1px solid rgba(255, 255, 255, 0.1)'
            }}
          >
            {isClient ? 'Motorista: ' : 'Passageiro: '} <strong>{targetUserName}</strong>
          </div>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {/* Seletor de Estrelas Interativo */}
          <div style={{ display: 'flex', justifyContent: 'center', gap: '10px', margin: '6px 0' }}>
            {[1, 2, 3, 4, 5].map(star => {
              const active = (hoverScore || score) >= star;
              return (
                <button
                  key={star}
                  type="button"
                  onClick={() => handleStarClick(star)}
                  onMouseEnter={() => setHoverScore(star)}
                  onMouseLeave={() => setHoverScore(0)}
                  style={{
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    padding: '6px',
                    transition: 'transform 0.15s ease'
                  }}
                  onMouseDown={e => (e.currentTarget.style.transform = 'scale(0.88)')}
                  onMouseUp={e => (e.currentTarget.style.transform = 'scale(1.15)')}
                >
                  <Star
                    size={38}
                    fill={active ? '#058560' : 'none'}
                    color={active ? '#058560' : 'rgba(255, 255, 255, 0.25)'}
                    style={{ transition: 'all 0.2s ease' }}
                  />
                </button>
              );
            })}
          </div>

          <div style={{ textAlign: 'center', fontSize: '0.85rem', fontWeight: 700 }}>
            {score === 5 && <span style={{ color: '#058560' }}><IcStar size={14} style={{ verticalAlign: '-2px', flexShrink: 0 }} /> Excelente! Superou as expectativas</span>}
            {score === 4 && <span style={{ color: '#8FA3C0' }}><IcStar size={14} style={{ verticalAlign: '-2px', flexShrink: 0 }} /> Muito bom! Atendimento de qualidade</span>}
            {score === 3 && <span style={{ color: '#058560' }}><IcStar size={14} style={{ verticalAlign: '-2px', flexShrink: 0 }} /> Regular (Justificativa obrigatória)</span>}
            {score === 2 && <span style={{ color: '#fb923c' }}><IcStar size={14} style={{ verticalAlign: '-2px', flexShrink: 0 }} /> Ruim (Justificativa obrigatória)</span>}
            {score === 1 && <span style={{ color: '#B3261E' }}><IcStar size={14} style={{ verticalAlign: '-2px', flexShrink: 0 }} /> Péssimo (A equipe avaliará o caso)</span>}
          </div>

          {/* Chips Interativos de Elogios e Motivos Rápidos */}
          <div style={{ margin: '4px 0' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                fontSize: '0.78rem',
                fontWeight: 600,
                color: score >= 4 ? '#4CC9A0' : '#fca5a5',
                marginBottom: '8px'
              }}
            >
              {score >= 4 ? (
                <>
                  <ThumbsUp size={13} />
                  <span>Destaques da experiência (toque para selecionar):</span>
                </>
              ) : (
                <>
                  <AlertCircle size={13} />
                  <span>O que motivou essa avaliação? (toque para selecionar):</span>
                </>
              )}
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
              {(score >= 4 ? positiveChips : negativeChips).map(chip => {
                const isSelected = selectedChips.includes(chip);
                return (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => toggleChip(chip)}
                    style={{
                      fontSize: '0.76rem',
                      fontWeight: isSelected ? 700 : 500,
                      padding: '6px 12px',
                      borderRadius: '8px',
                      border: isSelected
                        ? score >= 4
                          ? '1px solid #058560'
                          : '1px solid #B3261E'
                        : '1px solid rgba(255, 255, 255, 0.12)',
                      background: isSelected
                        ? score >= 4
                          ? 'rgba(62,142,90, 0.22)'
                          : 'rgba(179,38,30, 0.22)'
                        : 'rgba(255, 255, 255, 0.05)',
                      color: isSelected
                        ? score >= 4
                          ? '#B7E6D6'
                          : '#fca5a5'
                        : 'var(--text-secondary, #8A94A8)',
                      cursor: 'pointer',
                      transition: 'all 0.15s ease',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px'
                    }}
                  >
                    {isSelected && <span><IcCheck size={14} style={{ verticalAlign: '-2px', flexShrink: 0 }} /></span>}
                    <span>{chip}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Campo de Comentário */}
          <div>
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                fontSize: '0.8rem',
                color: 'var(--text-secondary)',
                marginBottom: '6px'
              }}
            >
              <MessageSquare size={14} />
              <span>
                {score <= 3 ? 'Motivo / O que aconteceu? (Obrigatório)' : 'Comentário ou elogio (Opcional)'}
              </span>
            </label>
            <textarea
              value={comment}
              onChange={e => {
                setComment(e.target.value);
                if (errorMessage) setErrorMessage(null);
              }}
              placeholder={
                score <= 3
                  ? 'Descreva o que ocorreu para que nossa equipe tome providências...'
                  : 'Deixe um comentário sobre a corrida ou educação do parceiro...'
              }
              rows={3}
              className="input-base"
              style={{
                width: '100%',
                resize: 'none',
                fontSize: '0.85rem',
                padding: '10px 12px',
                borderRadius: '6px',
                borderColor: score <= 3 && !comment.trim() ? '#058560' : undefined
              }}
            />
          </div>

          {/* Opção de Favoritar Motorista (se for passageiro avaliando motorista) */}
          {isClient && targetUserId && (
            <div
              style={{
                padding: '10px 14px',
                borderRadius: '6px',
                background: isFavorite ? 'rgba(179,38,30, 0.08)' : 'rgba(255, 255, 255, 0.04)',
                border: isFavorite ? '1px solid rgba(179,38,30, 0.3)' : '1px solid rgba(255, 255, 255, 0.08)',
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                cursor: isFavorite ? 'default' : 'pointer',
                transition: 'all 0.2s ease'
              }}
              onClick={() => {
                if (!isFavorite) {
                  setWantsToFavorite(!wantsToFavorite);
                }
              }}
            >
              {isFavorite ? (
                <>
                  <Heart size={20} fill="#B3261E" color="#B3261E" style={{ flexShrink: 0 }} />
                  <div style={{ fontSize: '0.82rem', color: '#fca5a5', lineHeight: 1.3 }}>
                    <strong>Motorista Favorito!</strong> Este parceiro já está na sua lista prioritária.
                  </div>
                </>
              ) : (
                <>
                  <input
                    type="checkbox"
                    id="favorite-driver-check"
                    checked={wantsToFavorite}
                    onChange={(e) => setWantsToFavorite(e.target.checked)}
                    style={{ width: '18px', height: '18px', accentColor: '#B3261E', cursor: 'pointer' }}
                  />
                  <label
                    htmlFor="favorite-driver-check"
                    style={{
                      fontSize: '0.82rem',
                      color: wantsToFavorite ? '#fff' : 'var(--text-secondary)',
                      cursor: 'pointer',
                      lineHeight: 1.3
                    }}
                  >
                    <span style={{ fontWeight: 700, color: wantsToFavorite ? '#f87171' : '#E2E8F0' }}>
                      <IcStar size={14} style={{ verticalAlign: '-2px', flexShrink: 0 }} /> Adicionar aos meus Motoristas Favoritos
                    </span>
                    <br />
                    Ele terá prioridade na busca das suas próximas corridas!
                  </label>
                </>
              )}
            </div>
          )}

          {errorMessage && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '10px 12px',
                borderRadius: '4px',
                background: 'rgba(179,38,30, 0.15)',
                border: '1px solid rgba(179,38,30, 0.35)',
                color: '#fca5a5',
                fontSize: '0.78rem'
              }}
            >
              <ShieldAlert size={18} style={{ flexShrink: 0 }} />
              <span>{errorMessage}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={isSubmitting}
            className="btn-primary"
            style={{
              width: '100%',
              padding: '14px',
              fontSize: '0.95rem',
              fontWeight: 800,
              background: '#058560',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
              marginTop: '4px'
            }}
          >
            <CheckCircle2 size={18} />
            <span>{isSubmitting ? 'Registrando Avaliação...' : 'Confirmar e Enviar Avaliação'}</span>
          </button>
        </form>
      </div>
    </div>
  );
}
