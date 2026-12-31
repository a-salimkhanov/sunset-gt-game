export type PaintName =
  | 'mint' | 'cream' | 'cherry' | 'sky' | 'mustard' | 'sunny' | 'red' | 'white' | 'metallicBlue' | 'lime' | 'graphite'
  | 'lakeGreen' | 'darkBlue' | 'silver' | 'sand' | 'racingRed' | 'midnightBlue' | 'black' | 'pearl' | 'copper' | 'fjord'
  | 'forest' | 'yellow' | 'azure' | 'orange' | 'anthracite' | 'burgundy' | 'champagne' | 'darkGreen' | 'blue';

/**
 * Factory colours. Plain data without imports, so the garage can list them, Node can test
 * them, and a save file only has to keep the hex string. The first one is the colour in the
 * car's JSON. Any other hex is allowed as well: `CarView` and `Entry.paint` take it as a solid.
 */
export interface Paint {
  /** Its name in the garage is `T.paints[name]`. Empty for a colour that is not on the list. */
  name: PaintName | '';
  /** #rrggbb, what `Entry.paint` expects. */
  color: string;
  /** Solid lacquer, or metallic flakes that pick up the sunset. */
  metallic: boolean;
}

const p = (name: PaintName, color: string, metallic = false): Paint => ({ name, color, metallic });

export const PAINTS: Readonly<Record<string, readonly Paint[]>> = {
  nori: [p('mint', '#8fd0c4'), p('cream', '#efe3c2'), p('cherry', '#a5202f'), p('sky', '#6fa3d6'), p('mustard', '#d9a520')],
  piko: [p('sunny', '#f2b705'), p('red', '#c9211b'), p('white', '#eceae3'), p('metallicBlue', '#20509c', true), p('lime', '#7fae1b'), p('graphite', '#3a3d44', true)],
  tarn: [p('lakeGreen', '#2f6b4f'), p('red', '#b81d1d'), p('darkBlue', '#1d2c5e', true), p('silver', '#b7babd', true), p('sand', '#d8c08a')],
  vela: [p('racingRed', '#c8102e'), p('silver', '#b4b8be', true), p('midnightBlue', '#18244d', true), p('black', '#141416'), p('pearl', '#e8e6df'), p('copper', '#a8582a', true)],
  fjell: [p('fjord', '#1f4fa3', true), p('white', '#eceae4'), p('red', '#b5161d'), p('silver', '#aeb3b9', true), p('forest', '#1e3d2f', true)],
  corvo: [p('yellow', '#f2d024'), p('red', '#c3141b'), p('black', '#121214'), p('azure', '#1787b8', true), p('orange', '#e2631a'), p('white', '#efede6')],
  ostra: [p('anthracite', '#23262b', true), p('burgundy', '#5c1220', true), p('champagne', '#b49c78', true), p('darkGreen', '#173a2c', true), p('silver', '#a9adb3', true)],
  rook: [p('white', '#f4f4f0'), p('blue', '#16469e'), p('yellow', '#f0c419'), p('black', '#161618'), p('silver', '#b9bcc0', true)],
};

/** Finish of a colour on a car; colours that are not on the list are solid. */
export const isMetallic = (car: string, color: string): boolean =>
  !!PAINTS[car]?.some((c) => c.metallic && c.color.toLowerCase() === color.toLowerCase());
