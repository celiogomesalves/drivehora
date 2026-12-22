import { Car, ShieldCheck, Accessibility, Snowflake, Plug, Wifi, Droplets, Candy, Luggage, PawPrint, Baby, Music, Star, type LucideProps } from 'lucide-react';

const ICONS = { Car, ShieldCheck, Accessibility, Snowflake, Plug, Wifi, Droplets, Candy, Luggage, PawPrint, Baby, Music, Star } as const;

export type AppIconName = keyof typeof ICONS;

/** Ícone profissional (lucide) a partir do nome guardado nos dados. */
export function AppIcon({ name, ...props }: { name?: string } & LucideProps) {
  const Cmp = ICONS[name as AppIconName];
  if (!Cmp) return null;
  return <Cmp aria-hidden="true" {...props} />;
}
