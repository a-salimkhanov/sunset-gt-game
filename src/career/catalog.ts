import type { CarSpec } from '../sim/spec';

/** What the dealers and the workshop know about a car beyond its physics. */
export interface CarOffer {
  /** Price of a new one, credits. */
  price: number;
  /** Multiplies the price of every part. */
  partsFactor: number;
  /** How much of a part's gain is still left in the engine and body: a racing car leaves the factory nearly at its limit. */
  headroom: number;
  /** A turbo engine from the factory. */
  turbo?: boolean;
}

export const OFFERS: Record<string, CarOffer> = {
  nori: { price: 11900, partsFactor: 0.7, headroom: 1.1 },
  piko: { price: 16900, partsFactor: 1, headroom: 1 },
  tarn: { price: 22500, partsFactor: 1.1, headroom: 1 },
  vela: { price: 36000, partsFactor: 1.5, headroom: 0.95 },
  fjell: { price: 42000, partsFactor: 1.6, headroom: 0.9, turbo: true },
  ostra: { price: 68000, partsFactor: 2.2, headroom: 0.8 },
  corvo: { price: 78000, partsFactor: 2.4, headroom: 0.75 },
  rook: { price: 500000, partsFactor: 6, headroom: 0.45, turbo: true },
};

export const offer = (id: string): CarOffer => OFFERS[id] ?? { price: 20000, partsFactor: 1, headroom: 1 };

export const MAKERS = ['Nomi', 'Tessaro', 'Halden'] as const;
export type Maker = (typeof MAKERS)[number];

export interface Paint {
  name: string;
  color: string;
}

/**
 * Factory colours. The factory paint of the car itself always comes first.
 * TODO(merge): thread 3 keeps its own list next to the models; return that one here.
 */
const PAINTS: Record<string, Paint[]> = {
  nori: [
    { name: 'Мята', color: '#8fd0c4' }, { name: 'Сливки', color: '#efe6cf' }, { name: 'Клюква', color: '#a8283a' }, { name: 'Лимон', color: '#e8d04a' }, { name: 'Полночь', color: '#22304f' },
  ],
  piko: [
    { name: 'Горчица', color: '#f2b705' }, { name: 'Красный мак', color: '#c4281c' }, { name: 'Белая соль', color: '#eceae2' }, { name: 'Синий залив', color: '#1d5c9e' }, { name: 'Графит', color: '#3b3e44' },
  ],
  tarn: [
    { name: 'Хвоя', color: '#2f6b4f' }, { name: 'Слоновая кость', color: '#e9dfc6' }, { name: 'Вишня', color: '#8e1b2c' }, { name: 'Небо', color: '#7fa9c9' }, { name: 'Чернила', color: '#1b1c22' },
  ],
  vela: [
    { name: 'Алый', color: '#c8102e' }, { name: 'Серебро', color: '#b9bec6' }, { name: 'Ночной фиолет', color: '#3a2a5c' }, { name: 'Белый парус', color: '#f1f0ea' }, { name: 'Закат', color: '#e0621f' },
  ],
  fjell: [
    { name: 'Синий фьорд', color: '#1f4fa3' }, { name: 'Снег', color: '#eef0f0' }, { name: 'Гранит', color: '#5d6269' }, { name: 'Рябина', color: '#b3261e' }, { name: 'Мох', color: '#4e5b3a' },
  ],
  corvo: [
    { name: 'Жёлтый клин', color: '#f2d024' }, { name: 'Красная глина', color: '#c02418' }, { name: 'Чёрный ворон', color: '#15161a' }, { name: 'Лазурь', color: '#1f86b8' }, { name: 'Жемчуг', color: '#ece7dc' },
  ],
  ostra: [
    { name: 'Уголь', color: '#23262b' }, { name: 'Бордо', color: '#5a1622' }, { name: 'Пески', color: '#c2ab84' }, { name: 'Тёмный лес', color: '#1d3a2e' }, { name: 'Сталь', color: '#8f969f' },
  ],
  rook: [
    { name: 'Белый борт', color: '#f4f4f0' }, { name: 'Оранжевый старт', color: '#ef6a1a' }, { name: 'Синий дивизион', color: '#1b3f8f' }, { name: 'Сажа', color: '#1a1a1d' },
  ],
};

/** Colours a car is sold in, the factory paint first. */
export function paintsOf(spec: CarSpec): Paint[] {
  const list = PAINTS[spec.id] ?? [];
  return list.some((p) => p.color === spec.paint) ? list : [{ name: '', color: spec.paint }, ...list];
}
