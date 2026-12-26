import React from 'react';
import logoOption1 from '../assets/branding/logo_option_1.jpg';
import logoOption2 from '../assets/branding/logo_option_2.jpg';
import logoOption3 from '../assets/branding/logo_option_3.jpg';

export const LOGO_PRESET_IMAGES: Record<1 | 2 | 3, string> = {
  1: logoOption1,
  2: logoOption2,
  3: logoOption3
};

/**
 * Atualiza dinamicamente o favicon e os ícones da aplicação (PWA/Desktop/Mobile)
 * de acordo com a logo oficial selecionada.
 */
export const updateDocumentFaviconAndIcons = (logoUrl: string) => {
  if (typeof document === 'undefined' || !logoUrl) return;

  try {
    const iconRels = ['icon', 'shortcut icon', 'apple-touch-icon'];
    
    iconRels.forEach(rel => {
      let linkElement = document.querySelector(`link[rel="${rel}"]`) as HTMLLinkElement | null;
      if (!linkElement) {
        linkElement = document.createElement('link');
        linkElement.rel = rel;
        document.head.appendChild(linkElement);
      }
      linkElement.href = logoUrl;
    });
  } catch (err) {
    console.warn('Erro ao atualizar favicon dinâmico:', err);
  }
};

export interface DriveHoraLogoProps {
  size?: number;
  className?: string;
  option?: 1 | 2 | 3 | 'custom';
  customUrl?: string;
  style?: React.CSSProperties;
}

/**
 * DriveHoraLogo: ícone oficial do DriveHora (rotatória com faixas, carros nos dois sentidos e relógio ao centro, minimalista).
 * Vetor simples, igual ao favicon e ao ícone de instalação. As props de opção
 * e logo personalizada ficam só por compatibilidade e não mudam o desenho.
 */
export const DriveHoraLogo: React.FC<DriveHoraLogoProps> = ({ size = 38, style, className }) => (
  <svg
    className={className}
    width={size}
    height={size}
    viewBox="0 0 512 512"
    role="img"
    aria-label="DriveHora"
    style={{ display: 'block', flexShrink: 0, ...style }}
  >
    <rect width="512" height="512" rx="112" fill="#0B1628" />
    <circle cx="256" cy="256" r="142" fill="none" stroke="#F2F5FA" strokeWidth="96" />
    <circle cx="256" cy="256" r="142" fill="none" stroke="#9AA6BD" strokeWidth="6" strokeDasharray="24 18" />
    <g transform="translate(339.0 112.2) rotate(30) scale(.8)">
    <rect x="-27" y="-23" width="17" height="9" rx="3" fill="#0B1628" />
    <rect x="-27" y="14" width="17" height="9" rx="3" fill="#0B1628" />
    <rect x="12" y="-23" width="17" height="9" rx="3" fill="#0B1628" />
    <rect x="12" y="14" width="17" height="9" rx="3" fill="#0B1628" />
    <path d="M-40 -11Q-40 -18 -31 -18L20 -18Q36 -16 41 -8L41 8Q36 16 20 18L-31 18Q-40 18 -40 11Z" fill="#06A273" />
    <path d="M6 -13L21 -10L21 10L6 13Z" fill="#0B1628" />
    <path d="M-27 -11L-17 -12L-17 12L-27 11Z" fill="#0B1628" />
    <rect x="-6" y="-9" width="9" height="18" rx="3" fill="#06A273" opacity="0" />
    <rect x="36" y="-14" width="5" height="7" rx="2" fill="#FFE08A" />
    <rect x="36" y="7" width="5" height="7" rx="2" fill="#FFE08A" />
    </g>
    <g transform="translate(173.0 399.8) rotate(210) scale(.8)">
    <rect x="-27" y="-23" width="17" height="9" rx="3" fill="#0B1628" />
    <rect x="-27" y="14" width="17" height="9" rx="3" fill="#0B1628" />
    <rect x="12" y="-23" width="17" height="9" rx="3" fill="#0B1628" />
    <rect x="12" y="14" width="17" height="9" rx="3" fill="#0B1628" />
    <path d="M-40 -11Q-40 -18 -31 -18L20 -18Q36 -16 41 -8L41 8Q36 16 20 18L-31 18Q-40 18 -40 11Z" fill="#06A273" />
    <path d="M6 -13L21 -10L21 10L6 13Z" fill="#0B1628" />
    <path d="M-27 -11L-17 -12L-17 12L-27 11Z" fill="#0B1628" />
    <rect x="-6" y="-9" width="9" height="18" rx="3" fill="#06A273" opacity="0" />
    <rect x="36" y="-14" width="5" height="7" rx="2" fill="#FFE08A" />
    <rect x="36" y="7" width="5" height="7" rx="2" fill="#FFE08A" />
    </g>
    <g transform="translate(358.2 315.0) rotate(120) scale(-.8 .8)">
    <rect x="-27" y="-23" width="17" height="9" rx="3" fill="#3A465F" />
    <rect x="-27" y="14" width="17" height="9" rx="3" fill="#3A465F" />
    <rect x="12" y="-23" width="17" height="9" rx="3" fill="#3A465F" />
    <rect x="12" y="14" width="17" height="9" rx="3" fill="#3A465F" />
    <path d="M-40 -11Q-40 -18 -31 -18L20 -18Q36 -16 41 -8L41 8Q36 16 20 18L-31 18Q-40 18 -40 11Z" fill="#0B1628" />
    <path d="M6 -13L21 -10L21 10L6 13Z" fill="#CFD8E8" />
    <path d="M-27 -11L-17 -12L-17 12L-27 11Z" fill="#CFD8E8" />
    <rect x="-6" y="-9" width="9" height="18" rx="3" fill="#0B1628" opacity="0" />
    <rect x="36" y="-14" width="5" height="7" rx="2" fill="#FFE08A" />
    <rect x="36" y="7" width="5" height="7" rx="2" fill="#FFE08A" />
    </g>
    <g transform="translate(153.8 197.0) rotate(300) scale(-.8 .8)">
    <rect x="-27" y="-23" width="17" height="9" rx="3" fill="#3A465F" />
    <rect x="-27" y="14" width="17" height="9" rx="3" fill="#3A465F" />
    <rect x="12" y="-23" width="17" height="9" rx="3" fill="#3A465F" />
    <rect x="12" y="14" width="17" height="9" rx="3" fill="#3A465F" />
    <path d="M-40 -11Q-40 -18 -31 -18L20 -18Q36 -16 41 -8L41 8Q36 16 20 18L-31 18Q-40 18 -40 11Z" fill="#0B1628" />
    <path d="M6 -13L21 -10L21 10L6 13Z" fill="#CFD8E8" />
    <path d="M-27 -11L-17 -12L-17 12L-27 11Z" fill="#CFD8E8" />
    <rect x="-6" y="-9" width="9" height="18" rx="3" fill="#0B1628" opacity="0" />
    <rect x="36" y="-14" width="5" height="7" rx="2" fill="#FFE08A" />
    <rect x="36" y="7" width="5" height="7" rx="2" fill="#FFE08A" />
    </g>
    <path d="M256 216v40l28 20" fill="none" stroke="#06A273" strokeWidth="24" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
