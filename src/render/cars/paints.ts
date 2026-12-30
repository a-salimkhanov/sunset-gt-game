/**
 * Factory colours. Plain data without imports, so the garage can list them, Node can test
 * them, and a save file only has to keep the hex string. The first one is the colour in the
 * car's JSON. Any other hex is allowed as well: `CarView` and `Entry.paint` take it as a solid.
 */
export interface Paint {
  /** Russian name for the garage. */
  name: string;
  /** #rrggbb, what `Entry.paint` expects. */
  color: string;
  /** Solid lacquer, or metallic flakes that pick up the sunset. */
  metallic: boolean;
}

const p = (name: string, color: string, metallic = false): Paint => ({ name, color, metallic });

export const PAINTS: Readonly<Record<string, readonly Paint[]>> = {
  nori: [p('Мятный', '#8fd0c4'), p('Сливочный', '#efe3c2'), p('Вишнёвый', '#a5202f'), p('Небесный', '#6fa3d6'), p('Горчичный', '#d9a520')],
  piko: [p('Солнечный', '#f2b705'), p('Красный', '#c9211b'), p('Белый', '#eceae3'), p('Синий металлик', '#20509c', true), p('Зелёный лайм', '#7fae1b'), p('Графит', '#3a3d44', true)],
  tarn: [p('Озёрная зелень', '#2f6b4f'), p('Красный', '#b81d1d'), p('Тёмно-синий', '#1d2c5e', true), p('Серебро', '#b7babd', true), p('Песочный', '#d8c08a')],
  vela: [p('Гоночный красный', '#c8102e'), p('Серебро', '#b4b8be', true), p('Полночный синий', '#18244d', true), p('Чёрный', '#141416'), p('Жемчужно-белый', '#e8e6df'), p('Медный', '#a8582a', true)],
  fjell: [p('Синий фьорд', '#1f4fa3', true), p('Белый', '#eceae4'), p('Красный', '#b5161d'), p('Серебро', '#aeb3b9', true), p('Тёмный лес', '#1e3d2f', true)],
  corvo: [p('Жёлтый', '#f2d024'), p('Красный', '#c3141b'), p('Чёрный', '#121214'), p('Лазурный', '#1787b8', true), p('Оранжевый', '#e2631a'), p('Белый', '#efede6')],
  ostra: [p('Антрацит', '#23262b', true), p('Бордо', '#5c1220', true), p('Шампань', '#b49c78', true), p('Тёмно-зелёный', '#173a2c', true), p('Серебро', '#a9adb3', true)],
  rook: [p('Белый', '#f4f4f0'), p('Синий', '#16469e'), p('Жёлтый', '#f0c419'), p('Чёрный', '#161618'), p('Серебро', '#b9bcc0', true)],
};

/** Finish of a colour on a car; colours that are not on the list are solid. */
export const isMetallic = (car: string, color: string): boolean =>
  !!PAINTS[car]?.some((c) => c.metallic && c.color.toLowerCase() === color.toLowerCase());
