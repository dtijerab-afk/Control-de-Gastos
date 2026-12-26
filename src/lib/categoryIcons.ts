import {
  ArrowDownCircle,
  Car,
  CreditCard,
  GraduationCap,
  Heart,
  Home,
  Landmark,
  PiggyBank,
  ShoppingCart,
  Tag,
  Tv,
  Utensils,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import type { TransactionType } from '../types/finance';

export interface CategoryVisual {
  icon: LucideIcon;
  bgLight: string;
  bgDark: string;
  iconColor: string;
  barColor: string;
}

export function getCategoryVisual(
  categoryName: string,
  type: TransactionType = 'gasto'
): CategoryVisual {
  const name = (categoryName || '').toLowerCase();

  if (type === 'ingreso' || /salario|n[oó]mina|ingreso|honorario|quincena|sueldo|freelance|bono|prima/.test(name)) {
    return {
      icon: ArrowDownCircle,
      bgLight: 'bg-emerald-100',
      bgDark: 'dark:bg-emerald-500/20',
      iconColor: 'text-emerald-600 dark:text-emerald-300',
      barColor: 'bg-[#16B357]',
    };
  }
  if (/arriendo|vivienda|hipoteca|casa|apartamento|administraci/.test(name)) {
    return {
      icon: Home,
      bgLight: 'bg-rose-100',
      bgDark: 'dark:bg-rose-500/20',
      iconColor: 'text-rose-600 dark:text-rose-300',
      barColor: 'bg-rose-500',
    };
  }
  if (/mercado|supermercado|despensa|d1|ara|exito|éxito|carulla|tienda|aliment/.test(name)) {
    return {
      icon: ShoppingCart,
      bgLight: 'bg-blue-100',
      bgDark: 'dark:bg-blue-500/20',
      iconColor: 'text-blue-600 dark:text-blue-300',
      barColor: 'bg-blue-500',
    };
  }
  if (/restaurante|domicilio|comida|rappi|caf[eé]|ocio|entreten|bar|cine/.test(name)) {
    return {
      icon: Utensils,
      bgLight: 'bg-amber-100',
      bgDark: 'dark:bg-amber-500/20',
      iconColor: 'text-amber-600 dark:text-amber-300',
      barColor: 'bg-amber-500',
    };
  }
  if (/transporte|movilidad|gasolina|combustible|uber|didi|taxi|bus|peaje|veh[ií]culo|carro|moto/.test(name)) {
    return {
      icon: Car,
      bgLight: 'bg-sky-100',
      bgDark: 'dark:bg-sky-500/20',
      iconColor: 'text-sky-600 dark:text-sky-300',
      barColor: 'bg-sky-500',
    };
  }
  if (/salud|bienestar|farmacia|droguer|m[eé]dic|eps|gimnasio|smart\s*fit|seguro/.test(name)) {
    return {
      icon: Heart,
      bgLight: 'bg-pink-100',
      bgDark: 'dark:bg-pink-500/20',
      iconColor: 'text-pink-600 dark:text-pink-300',
      barColor: 'bg-pink-500',
    };
  }
  if (/servicio|energ[ií]a|luz|agua|gas|internet|celular|claro|movistar|tigo|wom|epm|enel/.test(name)) {
    return {
      icon: Zap,
      bgLight: 'bg-cyan-100',
      bgDark: 'dark:bg-cyan-500/20',
      iconColor: 'text-cyan-700 dark:text-cyan-300',
      barColor: 'bg-cyan-500',
    };
  }
  if (/deuda|tarjeta|cr[eé]dito|pr[eé]stamo|cuota|banco|inter[eé]s/.test(name)) {
    return {
      icon: CreditCard,
      bgLight: 'bg-red-100',
      bgDark: 'dark:bg-red-500/20',
      iconColor: 'text-red-600 dark:text-red-300',
      barColor: 'bg-red-500',
    };
  }
  if (/suscrip|app|netflix|spotify|streaming|prime|disney|icloud/.test(name)) {
    return {
      icon: Tv,
      bgLight: 'bg-violet-100',
      bgDark: 'dark:bg-violet-500/20',
      iconColor: 'text-violet-600 dark:text-violet-300',
      barColor: 'bg-violet-500',
    };
  }
  if (/ahorro|inversi|fondo|emergencia|cdt|meta/.test(name)) {
    return {
      icon: PiggyBank,
      bgLight: 'bg-emerald-100',
      bgDark: 'dark:bg-emerald-500/20',
      iconColor: 'text-emerald-600 dark:text-emerald-300',
      barColor: 'bg-[#16B357]',
    };
  }
  if (/educa|formaci|curso|universidad|colegio|libro/.test(name)) {
    return {
      icon: GraduationCap,
      bgLight: 'bg-indigo-100',
      bgDark: 'dark:bg-indigo-500/20',
      iconColor: 'text-indigo-600 dark:text-indigo-300',
      barColor: 'bg-indigo-500',
    };
  }
  if (/impuesto|predial|renta|ica|dian|soat|tributo/.test(name)) {
    return {
      icon: Landmark,
      bgLight: 'bg-orange-100',
      bgDark: 'dark:bg-orange-500/20',
      iconColor: 'text-orange-600 dark:text-orange-300',
      barColor: 'bg-orange-500',
    };
  }

  return {
    icon: Tag,
    bgLight: 'bg-slate-100',
    bgDark: 'dark:bg-slate-500/20',
    iconColor: 'text-slate-600 dark:text-slate-300',
    barColor: 'bg-slate-500',
  };
}
