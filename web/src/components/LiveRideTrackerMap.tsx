import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { Car, Clock, Navigation, Crosshair } from 'lucide-react';
import type { DbRide } from '../services/dbService';
import { dbGetDriverProfile, dbSubscribeToDrivers } from '../services/dbService';
import { fetchRouteGeometry } from '../services/gpsService';
import { formatCurrency } from '../utils/formatters';

interface LiveRideTrackerMapProps {
  ride: DbRide;
}

export function LiveRideTrackerMap({ ride }: LiveRideTrackerMapProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const driverMarkerRef = useRef<L.Marker | null>(null);
  const originMarkerRef = useRef<L.Marker | null>(null);
  const destMarkerRef = useRef<L.Marker | null>(null);
  const routeLineRef = useRef<L.Polyline | null>(null);
  const lastRouteFetchCoordsRef = useRef<{ startLat: number; startLng: number; endLat: number; endLng: number } | null>(null);

  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [realDriverCoords, setRealDriverCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [routeCoordinates, setRouteCoordinates] = useState<[number, number][]>([]);
  const [lastGpsPingTime, setLastGpsPingTime] = useState<number>(0);
  const [secondsSincePing, setSecondsSincePing] = useState<number | null>(null);
  const [isAutoFollow, setIsAutoFollow] = useState(true);

  // Fases: 'to_pickup' = motorista a caminho do passageiro; 'in_progress' = corrida iniciada até o destino
  const isToPickup = ride.status === 'to_pickup' || ride.status === 'accepted';
  const isArrived = ride.status === 'arrived_at_pickup';
  const isInProgress = ride.status === 'in_progress';

  // Coordenadas reais da corrida
  const originLat = ride.originLat;
  const originLng = ride.originLng;
  const destLat = ride.destLat;
  const destLng = ride.destLng;

  // 1. Cronômetro da Viagem: A corrida de fato SÓ começa a ser contabilizada quando o motorista inicia a corrida até o destino!
  useEffect(() => {
    if (!isInProgress || !ride.startedAt) {
      setElapsedSeconds(0);
      return;
    }
    const timer = setInterval(() => {
      const sec = Math.floor((Date.now() - (ride.startedAt || Date.now())) / 1000);
      setElapsedSeconds(sec > 0 ? sec : 0);
    }, 1000);
    return () => clearInterval(timer);
  }, [ride.startedAt, isInProgress]);

  // 2. Contador de segundos desde o último ping do GPS
  useEffect(() => {
    if (!lastGpsPingTime) {
      setSecondsSincePing(null);
      return;
    }
    const updateElapsed = () => {
      const diff = Math.max(0, Math.floor((Date.now() - lastGpsPingTime) / 1000));
      setSecondsSincePing(diff);
    };
    updateElapsed();
    const interval = setInterval(updateElapsed, 1000);
    return () => clearInterval(interval);
  }, [lastGpsPingTime]);

  // 3. Monitoramento em Tempo Real do GPS Real do Motorista (Eventos Locais + Realtime + Polling Rápido)
  useEffect(() => {
    const targetDriverId = ride.driverId;
    if (!targetDriverId) return;

    let isMounted = true;

    // A) Checagem inicial no cache local de GPS rápido
    try {
      const cached = localStorage.getItem(`drivehora_live_driver_gps_${targetDriverId}`);
      if (cached) {
        const parsed = JSON.parse(cached);
        const cLat = Number(parsed.latitude ?? parsed.lat);
        const cLng = Number(parsed.longitude ?? parsed.lng);
        if (!isNaN(cLat) && !isNaN(cLng) && cLat !== 0) {
          setRealDriverCoords({ lat: cLat, lng: cLng });
          setLastGpsPingTime(parsed.updatedAt || Date.now());
        }
      }
    } catch {}

    // Função de busca no banco de dados
    const fetchDriverGps = async () => {
      try {
        const dp = await dbGetDriverProfile(targetDriverId);
        if (dp && dp.currentLat && dp.currentLng && isMounted) {
          const lat = Number(dp.currentLat);
          const lng = Number(dp.currentLng);
          if (!isNaN(lat) && !isNaN(lng) && lat !== 0) {
            setRealDriverCoords({ lat, lng });
            setLastGpsPingTime(Date.now());
          }
        }
      } catch {}
    };

    fetchDriverGps();

    // B) Ouvir eventos de GPS do motorista disparados na mesma janela/navegador (Cross-component)
    const handleDriverGpsEvent = (e: any) => {
      if (!isMounted) return;
      const detail = e.detail;
      if (detail && (detail.userId === targetDriverId || detail.driverId === targetDriverId)) {
        const lat = Number(detail.coords?.latitude ?? detail.coords?.lat);
        const lng = Number(detail.coords?.longitude ?? detail.coords?.lng);
        if (!isNaN(lat) && !isNaN(lng) && lat !== 0) {
          setRealDriverCoords({ lat, lng });
          setLastGpsPingTime(Date.now());
        }
      }
    };
    window.addEventListener('drivehora_driver_gps_updated', handleDriverGpsEvent);

    // C) Ouvir mudanças no localStorage de outras abas (Cross-tab)
    const handleStorageChange = (e: StorageEvent) => {
      if (!isMounted) return;
      if (e.key === `drivehora_live_driver_gps_${targetDriverId}` && e.newValue) {
        try {
          const parsed = JSON.parse(e.newValue);
          const lat = Number(parsed.latitude ?? parsed.lat);
          const lng = Number(parsed.longitude ?? parsed.lng);
          if (!isNaN(lat) && !isNaN(lng) && lat !== 0) {
            setRealDriverCoords({ lat, lng });
            setLastGpsPingTime(parsed.updatedAt || Date.now());
          }
        } catch {}
      }
    };
    window.addEventListener('storage', handleStorageChange);

    // D) Canal Realtime na tabela 'drivers'
    const unsubscribeDb = dbSubscribeToDrivers(() => {
      if (isMounted) fetchDriverGps();
    });

    // E) Polling de alta frequência como garantia sólida (a cada 2.5s)
    const interval = setInterval(fetchDriverGps, 2500);

    return () => {
      isMounted = false;
      window.removeEventListener('drivehora_driver_gps_updated', handleDriverGpsEvent);
      window.removeEventListener('storage', handleStorageChange);
      unsubscribeDb();
      clearInterval(interval);
    };
  }, [ride.driverId]);

  // 4. Inicialização única do Leaflet Map (NÃO recriar em cada re-render)
  useEffect(() => {
    if (!mapContainerRef.current) return;
    if (mapInstanceRef.current) return;

    const initialLat = originLat || -19.9245;
    const initialLng = originLng || -43.9352;

    const map = L.map(mapContainerRef.current, {
      center: [initialLat, initialLng],
      zoom: 15,
      zoomControl: true,
      fadeAnimation: true
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19
    }).addTo(map);

    mapInstanceRef.current = map;

    // Tratar renderização inicial e redimensionamento de container
    const resizeTimer = setTimeout(() => {
      map.invalidateSize();
    }, 250);

    return () => {
      clearTimeout(resizeTimer);
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
      driverMarkerRef.current = null;
      originMarkerRef.current = null;
      destMarkerRef.current = null;
      routeLineRef.current = null;
    };
  }, []);

  // 5. Atualização Incremental e Fluida dos Marcadores (Embarque, Destino e Carro do Motorista)
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    // A) Marcador do Ponto de Embarque
    if (originLat && originLng) {
      if (!originMarkerRef.current) {
        const originIcon = L.divIcon({
          className: 'origin-marker',
          html: `
            <div style="background: #0B1628; color: #fff; width: 36px; height: 36px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 17px; border: 2.5px solid #fff; box-shadow: 0 4px 14px rgba(11, 22, 40, 0.75);">
              <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-3px"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>
            </div>
          `,
          iconSize: [36, 36],
          iconAnchor: [18, 18]
        });
        originMarkerRef.current = L.marker([originLat, originLng], { icon: originIcon })
          .bindPopup(`<strong>Ponto de Embarque:</strong><br/>${ride.origin}`)
          .addTo(map);
      } else {
        originMarkerRef.current.setLatLng([originLat, originLng]);
      }
    }

    // B) Marcador do Destino Final (Apenas quando a corrida estiver iniciada até o destino)
    if (destLat && destLng && isInProgress) {
      if (!destMarkerRef.current) {
        const destIcon = L.divIcon({
          className: 'dest-marker',
          html: `
            <div style="background: #058560; color: #fff; width: 36px; height: 36px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 17px; border: 2.5px solid #fff; box-shadow: 0 4px 14px rgba(62,142,90, 0.75);">
              <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-3px"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" x2="4" y1="22" y2="15"/></svg>
            </div>
          `,
          iconSize: [36, 36],
          iconAnchor: [18, 18]
        });
        destMarkerRef.current = L.marker([destLat, destLng], { icon: destIcon })
          .bindPopup(`<strong>Destino Final:</strong><br/>${ride.destination}`)
          .addTo(map);
      } else {
        destMarkerRef.current.setLatLng([destLat, destLng]);
      }
    } else if (!isInProgress && destMarkerRef.current) {
      destMarkerRef.current.remove();
      destMarkerRef.current = null;
    }

    // C) Marcador do Motorista (Carro com Brilho Dinâmico e Posicionamento Exato em Tempo Real)
    // Prioridade máxima: coordenada GPS REAL transmitida pelo aparelho do motorista com precisão métrica
    const effectiveDriverCoords = realDriverCoords
      ? realDriverCoords
      : isArrived && originLat && originLng
      ? { lat: originLat, lng: originLng }
      : originLat && originLng
      ? { lat: originLat, lng: originLng }
      : null;

    if (effectiveDriverCoords) {
      const carBg = isToPickup ? '#058560' : isArrived ? '#0B1628' : '#058560';
      const carGlow = isToPickup ? 'rgba(185,134,0, 0.95)' : isArrived ? 'rgba(11, 22, 40, 0.95)' : 'rgba(62,142,90, 0.95)';

      const carIcon = L.divIcon({
        className: 'live-driver-car',
        html: `
          <div style="
            background: ${carBg};
            color: #fff;
            width: 44px;
            height: 44px;
            border-radius: 50%;
            display: flex;
            align-items: center;
            justify-content: center;
            font-size: 24px;
            box-shadow: 0 0 22px ${carGlow};
            border: 2.5px solid #fff;
            transition: transform 0.4s ease;
          ">
            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-3px"><path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2"/><circle cx="7" cy="17" r="2"/><path d="M9 17h6"/><circle cx="17" cy="17" r="2"/></svg>
          </div>
        `,
        iconSize: [44, 44],
        iconAnchor: [22, 22]
      });

      const popupText = `<strong>${ride.driverName || 'Motorista Parceiro'}</strong><br/>` +
        (isArrived ? 'Aguardando embarque no ponto de partida' : isToPickup ? 'Em deslocamento até o passageiro' : 'Corrida em andamento com passageiro');

      if (!driverMarkerRef.current) {
        driverMarkerRef.current = L.marker([effectiveDriverCoords.lat, effectiveDriverCoords.lng], { icon: carIcon })
          .bindPopup(popupText)
          .addTo(map);

        // Primeiro enquadramento inteligente
        if (originLat && originLng) {
          const bounds = L.latLngBounds([
            [effectiveDriverCoords.lat, effectiveDriverCoords.lng],
            [originLat, originLng]
          ]);
          map.fitBounds(bounds, { padding: [60, 60], maxZoom: 16 });
        } else {
          map.setView([effectiveDriverCoords.lat, effectiveDriverCoords.lng], 15);
        }
      } else {
        driverMarkerRef.current.setLatLng([effectiveDriverCoords.lat, effectiveDriverCoords.lng]);
        driverMarkerRef.current.setIcon(carIcon);
        driverMarkerRef.current.setPopupContent(popupText);

        if (isAutoFollow) {
          map.panTo([effectiveDriverCoords.lat, effectiveDriverCoords.lng], { animate: true, duration: 0.8 });
        }
      }
    }
  }, [realDriverCoords, isToPickup, isArrived, isInProgress, originLat, originLng, destLat, destLng, ride.driverName, ride.origin, ride.destination, isAutoFollow]);

  // 6. Atualização Inteligente da Rota por Ruas OSRM
  useEffect(() => {
    let isMounted = true;

    const loadRealRoute = async () => {
      let start: { latitude: number; longitude: number } | null = null;
      let end: { latitude: number; longitude: number } | null = null;

      if (isToPickup) {
        // Rota: Posição do motorista -> Ponto de Embarque
        if (realDriverCoords) {
          start = { latitude: realDriverCoords.lat, longitude: realDriverCoords.lng };
        } else if (originLat && originLng) {
          start = { latitude: originLat - 0.005, longitude: originLng - 0.005 };
        }
        if (originLat && originLng) {
          end = { latitude: originLat, longitude: originLng };
        }
      } else if (isInProgress) {
        // Rota: Posição atual do motorista -> Destino Final
        if (realDriverCoords) {
          start = { latitude: realDriverCoords.lat, longitude: realDriverCoords.lng };
        } else if (originLat && originLng) {
          start = { latitude: originLat, longitude: originLng };
        }
        if (destLat && destLng) {
          end = { latitude: destLat, longitude: destLng };
        }
      }

      if (!start || !end) return;

      // Otimização: evitar requisições repetidas se as coordenadas não mudaram mais de ~30 metros
      const last = lastRouteFetchCoordsRef.current;
      if (last) {
        const dLat = Math.abs(last.startLat - start.latitude);
        const dLng = Math.abs(last.startLng - start.longitude);
        if (dLat < 0.0003 && dLng < 0.0003 && last.endLat === end.latitude && last.endLng === end.longitude && routeCoordinates.length > 0) {
          return;
        }
      }

      lastRouteFetchCoordsRef.current = {
        startLat: start.latitude,
        startLng: start.longitude,
        endLat: end.latitude,
        endLng: end.longitude
      };

      try {
        const streetPoints = await fetchRouteGeometry(start, end);
        if (isMounted && streetPoints.length > 0) {
          setRouteCoordinates(streetPoints);
        }
      } catch (e) {
        console.warn('Erro ao carregar traçado OSRM:', e);
      }
    };

    loadRealRoute();
    return () => {
      isMounted = false;
    };
  }, [isToPickup, isInProgress, originLat, originLng, destLat, destLng, realDriverCoords?.lat, realDriverCoords?.lng]);

  // 7. Renderização do Traçado no Mapa sem Destruir a Instância Leaflet
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    if (routeCoordinates.length > 0) {
      const lineColor = isToPickup ? '#058560' : '#1E3A5F';

      if (!routeLineRef.current) {
        routeLineRef.current = L.polyline(routeCoordinates, {
          color: lineColor,
          weight: 6,
          opacity: 0.9,
          lineCap: 'round',
          lineJoin: 'round'
        }).addTo(map);

        try {
          map.fitBounds(routeLineRef.current.getBounds(), { padding: [50, 50] });
        } catch {}
      } else {
        routeLineRef.current.setLatLngs(routeCoordinates);
        routeLineRef.current.setStyle({ color: lineColor });
      }
    } else if (routeLineRef.current) {
      routeLineRef.current.remove();
      routeLineRef.current = null;
    }
  }, [routeCoordinates, isToPickup]);

  // Ações do Usuário: Centralizar no Carro ou Ver Traçado Todo
  const handleFocusOnCar = () => {
    setIsAutoFollow(true);
    const map = mapInstanceRef.current;
    const target = realDriverCoords || (originLat && originLng ? { lat: originLat, lng: originLng } : null);
    if (map && target) {
      map.setView([target.lat, target.lng], 16, { animate: true });
    }
  };

  const handleFitRouteBounds = () => {
    setIsAutoFollow(false);
    const map = mapInstanceRef.current;
    if (!map) return;

    const points: [number, number][] = [];
    if (realDriverCoords) points.push([realDriverCoords.lat, realDriverCoords.lng]);
    if (originLat && originLng) points.push([originLat, originLng]);
    if (destLat && destLng && isInProgress) points.push([destLat, destLng]);

    if (points.length > 1) {
      map.fitBounds(L.latLngBounds(points), { padding: [60, 60], maxZoom: 16 });
    } else if (points.length === 1) {
      map.setView(points[0], 15, { animate: true });
    }
  };

  const formatTimer = (totalSeconds: number) => {
    const hrs = Math.floor(totalSeconds / 3600);
    const mins = Math.floor((totalSeconds % 3600) / 60);
    const secs = totalSeconds % 60;
    return `${hrs > 0 ? `${hrs}h ` : ''}${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* Banner de Viagem em Tempo Real */}
      <div style={{
        background: isToPickup 
          ? 'rgba(185,134,0, 0.18)' 
          : isArrived
          ? 'rgba(11, 22, 40, 0.18)'
          : 'rgba(34,80,107, 0.15)',
        border: `1px solid ${isToPickup ? 'rgba(185,134,0, 0.4)' : isArrived ? 'rgba(11, 22, 40, 0.4)' : 'rgba(34,80,107, 0.3)'}`,
        borderRadius: '6px',
        padding: '16px',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '12px'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div style={{
            background: isToPickup ? '#058560' : isArrived ? '#0B1628' : '#1E3A5F',
            color: '#fff',
            padding: '10px',
            borderRadius: '6px'
          }}>
            <Car size={22} className="animate-car" />
          </div>
          <div>
            <span style={{
              fontSize: '0.75rem',
              color: isToPickup ? '#fbbf24' : isArrived ? '#8A94A8' : '#60a5fa',
              fontWeight: 800,
              textTransform: 'uppercase',
              letterSpacing: '0.05em'
            }}>
              {isArrived
                ? 'MOTORISTA NO LOCAL DE EMBARQUE'
                : isToPickup 
                ? 'MOTORISTA A CAMINHO DO EMBARQUE' 
                : 'CORRIDA EM ANDAMENTO'}
            </span>
            <h4 style={{ fontSize: '1.05rem', fontWeight: 800, margin: '2px 0 0', color: '#fff' }}>
              {isArrived
                ? `${ride.driverName || 'Motorista'} chegou! Embarque no veículo.`
                : isToPickup 
                ? `${ride.driverName || 'Motorista Parceiro'} está se deslocando até você` 
                : 'Motorista em Trânsito com Você até o Destino'}
            </h4>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '16px', alignItems: 'center' }}>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
              {isInProgress ? 'Tempo de Corrida Contabilizado' : 'Status do Trajeto'}
            </div>
            <div style={{
              fontSize: '1.1rem',
              fontWeight: 800,
              color: isToPickup ? '#058560' : isArrived ? '#55607A' : '#058560',
              display: 'flex',
              alignItems: 'center',
              gap: '4px'
            }}>
              <Clock size={16} />
              <span>
                {isArrived
                  ? 'Aguardando Embarque'
                  : isToPickup 
                  ? 'Em Deslocamento' 
                  : formatTimer(elapsedSeconds)}
              </span>
            </div>
          </div>

          <div style={{ textAlign: 'right', borderLeft: '1px solid rgba(255,255,255,0.1)', paddingLeft: '16px' }}>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>Período Contratado</div>
            <div style={{ fontSize: '1rem', fontWeight: 700, color: '#fff' }}>
              {ride.hours} Horas ({formatCurrency(ride.hourlyRate)}/h)
            </div>
          </div>
        </div>
      </div>

      {/* Mapa do Leaflet com Controles Interativos e Indicador de GPS Ao Vivo */}
      <div style={{
        borderRadius: '6px',
        overflow: 'hidden',
        border: '1px solid rgba(255, 255, 255, 0.1)',
        height: '360px',
        position: 'relative'
      }}>
        <div ref={mapContainerRef} style={{ width: '100%', height: '100%', background: '#090d16' }} />

        {/* Badge Flutuante Superior: Indicador de Transmissão GPS Ao Vivo */}
        <div style={{
          position: 'absolute',
          top: '12px',
          right: '12px',
          zIndex: 500,
          display: 'flex',
          gap: '8px',
          flexWrap: 'wrap',
          alignItems: 'center'
        }}>
          <div style={{
            background: 'rgba(11, 22, 40, 0.92)',
            backdropFilter: 'blur(8px)',
            border: secondsSincePing !== null && secondsSincePing < 20 ? '1px solid rgba(62,142,90, 0.4)' : '1px solid rgba(185,134,0, 0.4)',
            borderRadius: '6px',
            padding: '6px 14px',
            fontSize: '0.75rem',
            fontWeight: 700,
            color: '#fff',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            boxShadow: '0 4px 12px rgba(0,0,0,0.35)'
          }}>
            <span style={{
              width: '8px',
              height: '8px',
              borderRadius: '50%',
              background: secondsSincePing !== null && secondsSincePing < 20 ? '#058560' : '#058560',
              boxShadow: secondsSincePing !== null && secondsSincePing < 20 ? '0 0 10px #058560' : '0 0 10px #058560',
              display: 'inline-block'
            }} />
            <span>
              {secondsSincePing !== null
                ? `GPS Ao Vivo • Há ${secondsSincePing}s`
                : 'Conectando ao GPS do Parceiro...'}
            </span>
          </div>

          <button
            type="button"
            onClick={handleFocusOnCar}
            title="Seguir e centralizar no veículo do motorista"
            style={{
              background: isAutoFollow ? 'rgba(34,80,107, 0.9)' : 'rgba(11, 22, 40, 0.85)',
              color: '#fff',
              border: '1px solid rgba(255,255,255,0.2)',
              borderRadius: '6px',
              padding: '6px 12px',
              fontSize: '0.75rem',
              fontWeight: 700,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              backdropFilter: 'blur(8px)',
              boxShadow: '0 4px 12px rgba(0,0,0,0.35)',
              transition: 'all 0.2s ease'
            }}
          >
            <Crosshair size={14} />
            <span>Focar no Carro</span>
          </button>

          <button
            type="button"
            onClick={handleFitRouteBounds}
            title="Ver o trajeto completo no mapa"
            style={{
              background: 'rgba(11, 22, 40, 0.85)',
              color: '#fff',
              border: '1px solid rgba(255,255,255,0.2)',
              borderRadius: '6px',
              padding: '6px 12px',
              fontSize: '0.75rem',
              fontWeight: 700,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              backdropFilter: 'blur(8px)',
              boxShadow: '0 4px 12px rgba(0,0,0,0.35)',
              transition: 'all 0.2s ease'
            }}
          >
            <Navigation size={14} />
            <span>Rota Completa</span>
          </button>
        </div>

        {/* Rodapé Flutuante do Mapa */}
        <div style={{
          position: 'absolute',
          bottom: '12px',
          left: '12px',
          background: 'rgba(11, 22, 40, 0.92)',
          backdropFilter: 'blur(8px)',
          border: '1px solid rgba(255, 255, 255, 0.1)',
          borderRadius: '4px',
          padding: '8px 14px',
          fontSize: '0.75rem',
          color: '#fff',
          zIndex: 500,
          display: 'flex',
          alignItems: 'center',
          gap: '8px'
        }}>
          <span style={{
            width: '8px',
            height: '8px',
            borderRadius: '50%',
            background: isToPickup ? '#058560' : isArrived ? '#0B1628' : '#058560'
          }}></span>
          <span>Motorista: <strong>{ride.driverName || 'Motorista Parceiro'}</strong></span>
          <span style={{ color: 'var(--text-muted)' }}>•</span>
          <span style={{ color: isToPickup ? '#fbbf24' : isArrived ? '#8A94A8' : '#058560', fontWeight: 700 }}>
            {isArrived 
              ? 'No ponto de embarque'
              : isToPickup 
              ? 'A caminho do embarque' 
              : 'Em rota até o destino'}
          </span>
        </div>
      </div>
    </div>
  );
}
