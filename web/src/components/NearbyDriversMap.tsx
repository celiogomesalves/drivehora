import { useEffect, useRef, useState, useCallback } from 'react';
import L from 'leaflet';
import { Radio, Car, Star, Navigation, ShieldCheck, Zap, Maximize2, Heart, User } from 'lucide-react';
import { dbGetAllDrivers, dbSubscribeToDrivers, dbGetDriverPublicProfile } from '../services/dbService';
import { getCurrentPosition, calculateDistanceKm, type Coordinates } from '../services/gpsService';
import type { DriverProfile, DriverPublicProfile } from '../types/auth';

interface NearbyDriversMapProps {
  clientId?: string;
  allRides?: any[];
  onSelectDriverToRequest?: () => void;
  onOpenDriverProfile?: (driver: DriverPublicProfile) => void;
  onToggleFavorite?: (driverId: string) => Promise<void>;
  favoriteDriverIds?: string[];
}

export function NearbyDriversMap({ 
  clientId,
  allRides,
  onSelectDriverToRequest,
  onOpenDriverProfile,
  onToggleFavorite,
  favoriteDriverIds = []
}: NearbyDriversMapProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const userMarkerRef = useRef<L.Marker | null>(null);
  const driverMarkersRef = useRef<Map<string, L.Marker>>(new Map());
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const hasInitialFittedRef = useRef(false);
  const userInteractedRef = useRef(false);
  const [gpsFixed, setGpsFixed] = useState(false);

  // Celular: alterna entre a visão do mapa e a lista de motoristas
  const [isMobile, setIsMobile] = useState(() => typeof window !== 'undefined' && window.matchMedia('(max-width: 768px)').matches);
  const [mobileView, setMobileView] = useState<'map' | 'list'>('map');
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 768px)');
    const onChange = () => setIsMobile(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  const showMap = !isMobile || mobileView === 'map';
  const showList = !isMobile || mobileView === 'list';
  useEffect(() => {
    if (!showMap) return;
    const t = setTimeout(() => {
      if (!mapInstanceRef.current) return;
      mapInstanceRef.current.invalidateSize();
      if (!userInteractedRef.current) fitMapToAllDriversRef.current(false, onlineDriversRef.current, userLocationRef.current);
    }, 120);
    return () => clearTimeout(t);
  }, [showMap]);

  const [userLocation, setUserLocation] = useState<Coordinates>({ latitude: -19.8157, longitude: -43.9542 }); // Default BH
  const userLocationRef = useRef<Coordinates>(userLocation);
  userLocationRef.current = userLocation;

  const [onlineDrivers, setOnlineDrivers] = useState<DriverProfile[]>([]);
  const onlineDriversRef = useRef<DriverProfile[]>(onlineDrivers);
  onlineDriversRef.current = onlineDrivers;

  const [, setIsSyncing] = useState(false);
  const [, setLastSyncTime] = useState<Date>(new Date());

  // Função de Auto-Zoom Inteligente: calcula enquadramento ótimo para todos os motoristas + cliente
  const fitMapToAllDrivers = useCallback((isSmooth = true, customDrivers?: DriverProfile[], customLocation?: Coordinates) => {
    if (!mapInstanceRef.current) return;

    try {
      mapInstanceRef.current.invalidateSize();

      const loc = customLocation || userLocationRef.current;
      const drivers = customDrivers || onlineDriversRef.current;

      const points: [number, number][] = [
        [loc.latitude, loc.longitude]
      ];

      drivers.forEach((driver) => {
        const driverLat = (driver.currentLat && !isNaN(driver.currentLat)) ? Number(driver.currentLat) : loc.latitude;
        const driverLng = (driver.currentLng && !isNaN(driver.currentLng)) ? Number(driver.currentLng) : loc.longitude;
        points.push([driverLat, driverLng]);
      });

      if (points.length === 1) {
        mapInstanceRef.current.setView(points[0], 15, { animate: isSmooth });
      } else {
        const bounds = L.latLngBounds(points);
        mapInstanceRef.current.fitBounds(bounds, {
          padding: [50, 50],
          maxZoom: 15,
          animate: isSmooth,
          duration: 0.8
        });
      }
    } catch (err) {
      console.warn('Erro ao ajustar enquadramento do mapa:', err);
    }
  }, []);

  // Focar em um motorista específico e abrir o popup
  const focusOnDriver = (driverId: string, lat: number, lng: number) => {
    if (!mapInstanceRef.current) return;
    if (!showMap) {
      setMobileView('map');
      setTimeout(() => focusOnDriver(driverId, lat, lng), 250);
      return;
    }
    mapInstanceRef.current.flyTo([lat, lng], 16, { duration: 1.0 });
    const marker = driverMarkersRef.current.get(driverId);
    if (marker) {
      setTimeout(() => marker.openPopup(), 600);
    }
    mapContainerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const allRidesRef = useRef(allRides);
  allRidesRef.current = allRides;

  const fitMapToAllDriversRef = useRef(fitMapToAllDrivers);
  fitMapToAllDriversRef.current = fitMapToAllDrivers;

  // 1. Obter e monitorar GPS real do Cliente
  useEffect(() => {
    let watchId: number | null = null;
    getCurrentPosition()
      .then(coords => {
        setUserLocation(coords);
        userLocationRef.current = coords;
        setGpsFixed(true);
        if (mapInstanceRef.current && !hasInitialFittedRef.current) {
          hasInitialFittedRef.current = true;
          fitMapToAllDriversRef.current(true, undefined, coords);
        }
      })
      .catch(() => {});

    if ('geolocation' in navigator) {
      watchId = navigator.geolocation.watchPosition(
        (pos) => {
          const newCoords = {
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude
          };
          setUserLocation(newCoords);
          userLocationRef.current = newCoords;
        },
        () => {},
        { enableHighAccuracy: true, maximumAge: 5000, timeout: 10000 }
      );
    }

    return () => {
      if (watchId !== null) navigator.geolocation.clearWatch(watchId);
    };
  }, []);

  // 2. Buscar Motoristas com Posições GPS
  const loadDrivers = useCallback(async (isManual = false) => {
    if (isManual) setIsSyncing(true);
    try {
      const all = await dbGetAllDrivers();
      // Exibir APENAS motoristas que estão ONLINE e com cadastro APROVADO
      let online = all.filter(d => d.isOnline === true && d.verificationStatus === 'approved');

      const currentRides = allRidesRef.current;
      // Se allRides estiver disponível, recalcular/validar a contagem real de corridas finalizadas
      if (currentRides && currentRides.length > 0) {
        online = online.map(d => {
          const completedCount = currentRides.filter((r: any) => 
            (r.driverId === d.id || r.driverId === d.userId) && 
            (r.status === 'finished' || r.status === 'completed')
          ).length;
          return {
            ...d,
            totalRides: Math.max(d.totalRides || 0, completedCount)
          };
        });
      }

      setOnlineDrivers(online);
      onlineDriversRef.current = online;
      setLastSyncTime(new Date());

      // Auto-enquadramento automático estritamente na primeira chegada dos dados
      if (!hasInitialFittedRef.current && mapInstanceRef.current) {
        hasInitialFittedRef.current = true;
        setTimeout(() => {
          fitMapToAllDriversRef.current(true, online);
        }, 150);
      }
    } catch (e) {
      console.warn('Erro ao sincronizar motoristas:', e);
    } finally {
      if (isManual) setIsSyncing(false);
    }
  }, []);

  // 3. Inscrição em Tempo Real (Realtime) + Polling Suave
  useEffect(() => {
    loadDrivers();

    const unsubscribe = dbSubscribeToDrivers(() => {
      loadDrivers();
    });

    const interval = setInterval(() => {
      loadDrivers();
    }, 3000);

    return () => {
      unsubscribe();
      clearInterval(interval);
    };
  }, [loadDrivers]);

  // 4. Inicializar Mapa Leaflet UMA ÚNICA VEZ (Flicker-Free / Sem piscar)
  useEffect(() => {
    if (!mapContainerRef.current) return;
    if (mapInstanceRef.current) return; // Já inicializado

    const map = L.map(mapContainerRef.current, {
      center: [userLocation.latitude, userLocation.longitude],
      zoom: 14,
      zoomControl: true,
      fadeAnimation: true,
      markerZoomAnimation: true
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 19
    }).addTo(map);

    const layerGroup = L.layerGroup().addTo(map);
    markersLayerRef.current = layerGroup;
    mapInstanceRef.current = map;

    // Criar Marcador Inicial do Passageiro
    const userIcon = L.divIcon({
      className: 'custom-user-pin',
      html: `
        <div style="position: relative; display: flex; align-items: center; justify-content: center;">
          <div style="position: absolute; width: 32px; height: 32px; border-radius: 50%; background: rgba(11, 22, 40, 0.35); animation: ping 2s cubic-bezier(0, 0, 0.2, 1) infinite;"></div>
          <div style="width: 18px; height: 18px; border-radius: 50%; background: #0B1628; border: 3px solid #fff; box-shadow: 0 0 12px rgba(11, 22, 40, 0.9);"></div>
        </div>
      `,
      iconSize: [32, 32],
      iconAnchor: [16, 16]
    });

    const userMarker = L.marker([userLocation.latitude, userLocation.longitude], { icon: userIcon })
      .bindPopup(`<strong><svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-3px"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg> Sua Localização Atual</strong>`)
      .addTo(layerGroup);

    userMarkerRef.current = userMarker;

    // Ajustar tamanho inicial pós-renderização e enquadrar
    const t1 = setTimeout(() => {
      if (mapInstanceRef.current) {
        mapInstanceRef.current.invalidateSize();
        fitMapToAllDrivers(false);
      }
    }, 150);

    const t2 = setTimeout(() => {
      if (mapInstanceRef.current) {
        mapInstanceRef.current.invalidateSize();
        fitMapToAllDrivers(true);
      }
    }, 600);

    const handleResize = () => {
      if (mapInstanceRef.current) {
        mapInstanceRef.current.invalidateSize();
      }
    };
    window.addEventListener('resize', handleResize);

    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      window.removeEventListener('resize', handleResize);
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
        driverMarkersRef.current.clear();
      }
    };
  }, []); // Inicializa o mapa UMA ÚNICA VEZ no mount (sem destruir/recriar o mapa no GPS)

  // 4.0 Se o passageiro mexer no mapa, para de reenquadrar sozinho
  useEffect(() => {
    const el = mapContainerRef.current;
    if (!el) return;
    const mark = () => { userInteractedRef.current = true; };
    el.addEventListener('pointerdown', mark);
    el.addEventListener('wheel', mark, { passive: true });
    return () => {
      el.removeEventListener('pointerdown', mark);
      el.removeEventListener('wheel', mark);
    };
  }, []);

  // 4.2 Enquadramento automático ao abrir o radar: reaplica quando chega o GPS ou muda o grupo de motoristas, até o passageiro mexer no mapa
  const driversKey = onlineDrivers.map(d => d.id).sort().join(',');
  useEffect(() => {
    if (userInteractedRef.current || !mapInstanceRef.current) return;
    const timer = setTimeout(() => {
      if (userInteractedRef.current || !mapInstanceRef.current) return;
      fitMapToAllDriversRef.current(true, onlineDriversRef.current, userLocationRef.current);
    }, 400);
    return () => clearTimeout(timer);
  }, [driversKey, gpsFixed]);

  // 4.1 Enquadramento automático garantido na primeira carga com motoristas
  useEffect(() => {
    if (!hasInitialFittedRef.current && mapInstanceRef.current) {
      hasInitialFittedRef.current = true;
      const timer = setTimeout(() => {
        fitMapToAllDrivers(true, onlineDrivers);
      }, 250);
      return () => clearTimeout(timer);
    }
  }, [onlineDrivers, fitMapToAllDrivers]);

  // 5. Atualizar posição do passageiro de forma suave (Sem recriar o mapa)
  useEffect(() => {
    if (userMarkerRef.current) {
      userMarkerRef.current.setLatLng([userLocation.latitude, userLocation.longitude]);
    }
  }, [userLocation.latitude, userLocation.longitude]);

  // 6. Atualizar Marcadores dos Motoristas Suavemente (Move existentes / Adiciona novos)
  useEffect(() => {
    if (!mapInstanceRef.current || !markersLayerRef.current) return;

    const currentDriverIds = new Set<string>();

    onlineDrivers.forEach((driver, idx) => {
      const driverId = driver.id || `driver_${driver.userId || idx}`;
      currentDriverIds.add(driverId);

      const hasExactGps = Boolean(driver.currentLat && driver.currentLng);
      // Coordenadas métricas reais sem dispersão artificial ou offsets aproximados
      const driverLat = (driver.currentLat && !isNaN(driver.currentLat)) ? Number(driver.currentLat) : userLocation.latitude;
      const driverLng = (driver.currentLng && !isNaN(driver.currentLng)) ? Number(driver.currentLng) : userLocation.longitude;

      const dist = calculateDistanceKm(userLocation, { latitude: driverLat, longitude: driverLng });
      const etaMin = Math.max(1, Math.round(Number(dist) * 2.2));
      let driverFullName = driver.fullName || driver.driverName || 'Motorista Parceiro';
      if (driverFullName.includes('@')) {
        const userPart = driverFullName.split('@')[0];
        driverFullName = userPart.replace(/[._-]/g, ' ').replace(/\b\w/g, (l: string) => l.toUpperCase());
      }

      const popupHtml = `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; padding: 6px; min-width: 210px;">
          <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 6px;">
            <span style="font-size: 11px; background: #058560; color: #fff; padding: 2px 7px; border-radius: 6px; font-weight: bold;">
              <span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:#058560;margin-right:4px"></span> ONLINE ${hasExactGps ? '• GPS REAL' : ''}
            </span>
            <span style="font-size: 11px; font-weight: bold; color: #058560;">~${dist} km</span>
          </div>
          <div style="font-size: 14px; font-weight: 800; color: #0B1628; margin-bottom: 5px; display: flex; align-items: center; gap: 8px;">
            ${(driver.profilePhotoUrl || driver.selfieUrl) 
              ? `<img src="${driver.profilePhotoUrl || driver.selfieUrl}" style="width: 26px; height: 26px; border-radius: 50%; object-fit: cover; border: 1.5px solid #058560; flex-shrink: 0;" />` 
              : '<span><svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-3px"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg></span>'}
            <span>${driverFullName}</span>
          </div>
          <div style="font-size: 12px; font-weight: 600; color: #33415C; margin-bottom: 2px;">
            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-3px"><path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2"/><circle cx="7" cy="17" r="2"/><path d="M9 17h6"/><circle cx="17" cy="17" r="2"/></svg> ${driver.vehicleBrand || 'Veículo'} ${driver.vehicleModel || 'Particular'}
          </div>
          <div style="font-size: 11px; color: #6B7690; margin-bottom: 6px;">
            Placa: <strong>${driver.vehiclePlate || 'Mercosul'}</strong> (${driver.vehicleColor || 'Prata'})
          </div>
          <div style="font-size: 11px; color: #333; display: flex; justify-content: space-between; align-items: center; border-top: 1px solid #E2E8F0; padding-top: 6px;">
            <span style="font-weight: 700; color: #0B1628;">${Number(driver.rating || 5.0).toFixed(1)} <span style="font-weight: 400; color: #6B7690;">(${driver.totalRides || 0} ${driver.totalRides === 1 ? 'corrida' : 'corridas'})</span></span>
            <span style="color: #0B1628; font-weight: bold;">Chegada: ~${etaMin} min</span>
          </div>
        </div>
      `;

      // Se o marcador já existe, apenas move a posição (setLatLng) suavemente!
      if (driverMarkersRef.current.has(driverId)) {
        const existingMarker = driverMarkersRef.current.get(driverId)!;
        existingMarker.setLatLng([driverLat, driverLng]);
        existingMarker.setPopupContent(popupHtml);
      } else {
        // Criar novo marcador
        const carIcon = L.divIcon({
          className: 'custom-driver-car-icon',
          html: `
            <div style="
              background: #058560;
              color: #fff;
              width: 38px;
              height: 38px;
              border-radius: 50%;
              display: flex;
              align-items: center;
              justify-content: center;
              box-shadow: 0 4px 14px rgba(62,142,90, 0.6);
              border: 2px solid #fff;
              font-size: 18px;
              cursor: pointer;
            ">
              <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-3px"><path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2"/><circle cx="7" cy="17" r="2"/><path d="M9 17h6"/><circle cx="17" cy="17" r="2"/></svg>
            </div>
          `,
          iconSize: [38, 38],
          iconAnchor: [19, 19]
        });

        const newMarker = L.marker([driverLat, driverLng], { icon: carIcon })
          .bindPopup(popupHtml)
          .addTo(markersLayerRef.current!);

        driverMarkersRef.current.set(driverId, newMarker);
      }
    });

    // Remover marcadores de motoristas que ficaram offline
    driverMarkersRef.current.forEach((marker, id) => {
      if (!currentDriverIds.has(id)) {
        markersLayerRef.current?.removeLayer(marker);
        driverMarkersRef.current.delete(id);
      }
    });
  }, [onlineDrivers, userLocation]);

  const driversListRef = useRef<HTMLDivElement | null>(null);
  const scrollToDriversList = () => {
    if (isMobile) {
      setMobileView('list');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    driversListRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="radar-container-spacing">
      {/* Cabeçalho do Radar em Tempo Real */}
      <div className="glass-panel radar-header-panel">
        <div className="radar-header-info">
          <div className="radar-header-icon">
            <Radio size={22} className="animate-pulse" />
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <h2 className="radar-header-title">
                Radar de Motoristas
              </h2>
              <span style={{ fontSize: '0.65rem', background: '#058560', color: '#fff', padding: '2px 7px', borderRadius: '4px', fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: '3px', whiteSpace: 'nowrap' }}>
                <Zap size={10} /> GPS AO VIVO
              </span>
            </div>
            <p className="radar-header-subtitle">
              Posicionamento geográfico contínuo dos motoristas conectados com auto-enquadramento inteligente.
            </p>
          </div>
        </div>
      </div>

      {/* Celular: escolher entre Mapa e Lista de motoristas */}
      {isMobile && (
        <div role="tablist" aria-label="Visualização do radar" style={{ display: 'flex', gap: '6px', padding: '4px', borderRadius: '8px', background: 'rgba(100, 116, 139, 0.18)' }}>
          {([
            { id: 'map', label: 'Mapa' },
            { id: 'list', label: `Lista (${onlineDrivers.length})` }
          ] as const).map(t => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={mobileView === t.id}
              onClick={() => setMobileView(t.id)}
              style={{
                flex: 1,
                padding: '9px 10px',
                borderRadius: '6px',
                border: 'none',
                cursor: 'pointer',
                fontSize: '0.82rem',
                fontWeight: 800,
                background: mobileView === t.id ? '#058560' : 'transparent',
                color: mobileView === t.id ? '#ffffff' : 'var(--text-secondary)'
              }}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}

      {/* Mapa Interativo Estável com Controles de Auto-Zoom */}
      <div className="glass-panel radar-map-container-card" style={{ display: showMap ? undefined : 'none', padding: '0', overflow: 'hidden', position: 'relative', border: '1px solid rgba(255, 255, 255, 0.1)' }}>
        <div 
          ref={mapContainerRef} 
          className="radar-map-wrapper"
        />

        {/* Overlay informativo e Botão Flutuante de Auto-Enquadramento */}
        <div style={{
          position: 'absolute',
          top: '12px',
          right: '12px',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'stretch',
          gap: '6px',
          zIndex: 500
        }}>
          <div
            className="radar-floating-badge"
            role={onlineDrivers.length > 0 ? 'button' : undefined}
            tabIndex={onlineDrivers.length > 0 ? 0 : undefined}
            title={onlineDrivers.length > 0 ? 'Ver a lista de motoristas' : undefined}
            onClick={onlineDrivers.length > 0 ? scrollToDriversList : undefined}
            onKeyDown={onlineDrivers.length > 0 ? (e) => { if (e.key === 'Enter' || e.key === ' ') scrollToDriversList(); } : undefined}
            style={onlineDrivers.length > 0 ? { cursor: 'pointer' } : undefined}
          >
            <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#058560', display: 'inline-block' }}></span>
            <span className="radar-floating-badge-text">
              <strong style={{ fontWeight: 800 }}>{onlineDrivers.length}</strong> motorista(s) visíveis
            </span>
          </div>

          <button
            onClick={() => {
              loadDrivers(true);
              fitMapToAllDrivers(true);
            }}
            className="radar-floating-btn"
          >
            <Maximize2 size={12} />
            <span>Enquadrar Visão Geral</span>
          </button>
        </div>
      </div>

      {/* Lista de Motoristas Disponíveis */}
      <div ref={driversListRef} style={{ scrollMarginTop: '80px', display: showList ? undefined : 'none' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px', flexWrap: 'wrap', gap: '8px' }}>
          <h3 style={{ fontSize: '1.1rem', fontWeight: 700, margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
            <ShieldCheck size={20} color="#058560" />
            Motoristas Online no Seu Raio de Atendimento
          </h3>
          <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
            Clique no card para focar a câmera no mapa
          </span>
        </div>

        {onlineDrivers.length === 0 ? (
          <div className="glass-panel" style={{ padding: '36px', textAlign: 'center' }}>
            <Radio size={40} color="var(--text-muted)" style={{ margin: '0 auto 12px' }} />
            <h4 style={{ fontSize: '1rem', fontWeight: 600 }}>Nenhum motorista online no momento</h4>
            <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', maxWidth: '440px', margin: '6px auto 16px' }}>
              Ao solicitar uma corrida por hora, todos os motoristas cadastrados receberão uma notificação instantânea.
            </p>
            {onSelectDriverToRequest && (
              <button onClick={onSelectDriverToRequest} className="btn-primary" style={{ padding: '10px 20px', fontSize: '0.9rem' }}>
                <Car size={16} /> Fazer Solicitação de Corrida
              </button>
            )}
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(310px, 1fr))', gap: '16px' }}>
            {onlineDrivers.map((d, index) => {
              const driverId = d.id || `driver_${d.userId || index}`;
              const driverLat = (d.currentLat && !isNaN(d.currentLat)) ? d.currentLat : userLocation.latitude;
              const driverLng = (d.currentLng && !isNaN(d.currentLng)) ? d.currentLng : userLocation.longitude;
              const calculatedKm = calculateDistanceKm(userLocation, { latitude: driverLat, longitude: driverLng });
              const estimatedMins = Math.max(1, Math.round(Number(calculatedKm) * 2.2));
              const hasExactGps = Boolean(d.currentLat && d.currentLng);

              let rawName = d.fullName || d.driverName || 'Motorista Parceiro';
              if (rawName.includes('@')) {
                const userPart = rawName.split('@')[0];
                rawName = userPart.replace(/[._-]/g, ' ').replace(/\b\w/g, (l: string) => l.toUpperCase());
              }
              const driverDisplayName = rawName;
              const isDriverFav = favoriteDriverIds.includes(driverId) || (d.userId ? favoriteDriverIds.includes(d.userId) : false);

              const handleCardOpenProfile = async (e: React.MouseEvent) => {
                e.stopPropagation();
                if (onOpenDriverProfile) {
                  const fullProfile = await dbGetDriverPublicProfile(driverId, clientId);
                  if (fullProfile) {
                    onOpenDriverProfile(fullProfile);
                  }
                }
              };

              const handleCardFavorite = async (e: React.MouseEvent) => {
                e.stopPropagation();
                if (onToggleFavorite) {
                  await onToggleFavorite(d.userId || driverId);
                }
              };

              const vehicleName = d.vehicleBrand 
                ? `${d.vehicleBrand} ${d.vehicleModel || ''}`.trim() 
                : 'Veículo Particular';

              return (
                <div 
                  key={driverId} 
                  className="glass-panel" 
                  style={{ 
                    padding: '16px 18px', 
                    display: 'flex', 
                    flexDirection: 'column', 
                    gap: '12px',
                    cursor: 'pointer',
                    transition: 'all 0.2s cubic-bezier(0.4, 0, 0.2, 1)',
                    borderColor: 'rgba(255, 255, 255, 0.08)',
                    borderRadius: '6px',
                    overflow: 'hidden',
                    boxSizing: 'border-box',
                    position: 'relative'
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.borderColor = 'rgba(62,142,90, 0.45)';
                    e.currentTarget.style.transform = 'translateY(-2px)';
                    e.currentTarget.style.boxShadow = '0 8px 24px -6px rgba(62,142,90, 0.15)';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.08)';
                    e.currentTarget.style.transform = 'translateY(0)';
                    e.currentTarget.style.boxShadow = 'none';
                  }}
                  onClick={() => focusOnDriver(driverId, driverLat, driverLng)}
                  title="Clique para localizar no mapa"
                >
                  {/* Cabeçalho do Card */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px' }}>
                    {/* Informações Principais (Avatar + Dados) */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0, flex: 1 }}>
                      <div style={{
                        width: '46px',
                        height: '46px',
                        minWidth: '46px',
                        flexShrink: 0,
                        borderRadius: '6px',
                        background: '#058560',
                        color: '#fff',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontWeight: 800,
                        fontSize: '1.2rem',
                        overflow: 'hidden',
                        boxShadow: '0 4px 12px rgba(62,142,90, 0.25)'
                      }}>
                        {d.selfieUrl ? (
                          <img 
                            src={d.selfieUrl} 
                            alt={driverDisplayName} 
                            style={{ width: '100%', height: '100%', objectFit: 'cover' }} 
                          />
                        ) : (
                          ''
                        )}
                      </div>

                      <div style={{ minWidth: 0, flex: 1, overflow: 'hidden' }}>
                        <h4 
                          style={{ 
                            fontSize: '0.95rem', 
                            fontWeight: 700, 
                            margin: 0, 
                            color: '#fff', 
                            whiteSpace: 'nowrap', 
                            overflow: 'hidden', 
                            textOverflow: 'ellipsis',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '5px'
                          }} 
                          title={driverDisplayName}
                        >
                          <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {driverDisplayName}
                          </span>
                        </h4>

                        <div 
                          style={{ 
                            fontSize: '0.8rem', 
                            color: '#8A94A8', 
                            marginTop: '2px', 
                            whiteSpace: 'nowrap', 
                            overflow: 'hidden', 
                            textOverflow: 'ellipsis' 
                          }}
                          title={vehicleName}
                        >
                          {vehicleName}
                        </div>

                        <div 
                          style={{ 
                            fontSize: '0.75rem', 
                            color: 'var(--text-muted)', 
                            marginTop: '1px', 
                            whiteSpace: 'nowrap', 
                            overflow: 'hidden', 
                            textOverflow: 'ellipsis' 
                          }}
                        >
                          Placa: <strong style={{ color: '#CBD5E1' }}>{d.vehiclePlate || 'Mercosul'}</strong> • {d.vehicleColor || 'Executivo'}
                        </div>
                      </div>
                    </div>

                    {/* Botão Favoritar e Badge de Status */}
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '6px', flexShrink: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        {onToggleFavorite && (
                          <button
                            onClick={handleCardFavorite}
                            title={isDriverFav ? 'Remover dos favoritos' : 'Favoritar este motorista'}
                            style={{
                              background: isDriverFav ? 'rgba(179,38,30, 0.2)' : 'rgba(255, 255, 255, 0.06)',
                              border: isDriverFav ? '1px solid rgba(179,38,30, 0.4)' : '1px solid rgba(255, 255, 255, 0.1)',
                              color: isDriverFav ? '#B3261E' : '#8A94A8',
                              width: '28px',
                              height: '28px',
                              borderRadius: '50%',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              cursor: 'pointer',
                              transition: 'all 0.15s'
                            }}
                          >
                            <Heart size={14} fill={isDriverFav ? '#B3261E' : 'none'} />
                          </button>
                        )}

                        <span style={{
                          fontSize: '0.7rem',
                          background: hasExactGps ? 'rgba(62,142,90, 0.15)' : 'rgba(11, 22, 40, 0.15)',
                          color: hasExactGps ? '#058560' : '#55607A',
                          border: `1px solid ${hasExactGps ? 'rgba(62,142,90, 0.3)' : 'rgba(11, 22, 40, 0.3)'}`,
                          padding: '3px 8px',
                          borderRadius: '4px',
                          fontWeight: 700,
                          whiteSpace: 'nowrap',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px'
                        }}>
                          <span style={{ 
                            width: '6px', 
                            height: '6px', 
                            borderRadius: '50%', 
                            background: hasExactGps ? '#058560' : '#55607A',
                            boxShadow: hasExactGps ? '0 0 6px #058560' : 'none'
                          }}></span>
                          {hasExactGps ? 'GPS Real' : 'Online'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Informações de Avaliação e Proximidade */}
                  <div style={{ 
                    display: 'flex', 
                    justifyContent: 'space-between', 
                    alignItems: 'center', 
                    fontSize: '0.8rem', 
                    color: 'var(--text-secondary)', 
                    borderTop: '1px solid rgba(255,255,255,0.06)', 
                    paddingTop: '10px' 
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '4px', color: '#058560', fontWeight: 700 }}>
                      <Star size={14} fill="#058560" />
                      <span>{Number(d.rating || 5.0).toFixed(1)}</span>
                      <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>({d.totalRides || 0} {d.totalRides === 1 ? 'corrida' : 'corridas'})</span>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '4px', color: '#058560', fontWeight: 600 }}>
                      <Navigation size={13} />
                      <span>~{calculatedKm} km ({estimatedMins} min)</span>
                    </div>
                  </div>

                  {/* Ações do Card */}
                  {onOpenDriverProfile && (
                    <div style={{ display: 'flex', gap: '8px', paddingTop: '2px' }}>
                      <button
                        onClick={handleCardOpenProfile}
                        className="btn-outline"
                        style={{ 
                          width: '100%', 
                          padding: '8px 12px', 
                          fontSize: '0.78rem', 
                          justifyContent: 'center',
                          borderRadius: '4px',
                          background: 'rgba(255, 255, 255, 0.04)'
                        }}
                      >
                        <User size={13} />
                        <span>Ver Ficha Executiva</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
