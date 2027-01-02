import type { Bind } from '../input/keys';
import type { SteerBy } from '../input/touch';
import type { SliderKey, Slot } from '../career/tune';
import type { TestFail } from '../career/licences';
import type { PaintName } from '../render/cars/paints';
import type { CloudState } from '../net/cloud';
import type { Look } from '../render/post';
import type { Sharpness } from '../render/quality';
import type { Mode } from '../replay/cameraman';
import type { DriveLayout } from '../sim/spec';
import type { Numbers } from './numbers';

/** Exactly `N` texts: one more or one less does not compile. */
export type List<N extends number, V = string, R extends readonly V[] = []> = R['length'] extends N ? R : List<N, V, readonly [...R, V]>;
/** A name and what is said about it, or a number and its unit. */
export type Pair = readonly [string, string];
/** These keys have to be there. Reading takes any string, because ids come from JSON; `strings.test.ts` compares the two lists. */
type Named<K extends string, V = string> = Readonly<Record<K, V> & Record<string, V>>;

export type CarId = 'nori' | 'piko' | 'tarn' | 'vela' | 'fjell' | 'corvo' | 'ostra' | 'rook';
export type TrackId = 'amber-pass' | 'neon-bay' | 'birch-hollow';
export type SeriesId =
  | 'sunday' | 'small' | 'front' | 'club' | 'rear' | 'lights' | 'leaves' | 'turbo' | 'awd' | 'class300' | 'big' | 'midnight' | 'timber' | 'open' | 'grand';
export type TestId = `${'b' | 'a' | 's'}${1 | 2 | 3 | 4 | 5}`;
type Maker = 'Nomi' | 'Tessaro' | 'Isvald';

/**
 * Every text of the game. Each language is one object of this type, so a text that is missing in one of them does not
 * compile. Whatever depends on a number or a name is a function: word order, plurals and endings are the business of the language.
 */
export interface Texts extends Numbers {
  /** A sum in credits. */
  money(v: number): string;
  loading: string;
  /** Instead of the game, when it could not be played. */
  gate: { broken: string };
  /** On a phone. */
  touch: {
    /** To whoever holds it upright: instead of the game. */
    turn: string;
    turnNote: string;
    /** The buttons on the road and in a replay show signs. These are read out by the phone. */
    pause: string;
    camera: string;
    reset: string;
    leave: string;
    other: string;
    /** In the settings: what steers. */
    steer: string;
    by: Readonly<Record<SteerBy, string>>;
    noTilt: string;
    /** The two pedals on the screen. */
    gas: string;
    brake: string;
    /** On the road, for who has not driven yet. */
    drive: Readonly<Record<SteerBy, string>>;
    stuck: string;
  };
  layout: Readonly<Record<DriveLayout, string>>;
  units: { power: string; mass: string; torque: string; speed: string; second: string };
  /** Engine speed under a figure: 5600 rpm. */
  rpm(v: number): string;
  km(v: number): string;
  /** What is left to a line or how long a lap is, m. */
  distance(m: number): string;
  /** Before the share of the weight on the front wheels: 62:38. */
  balance: string;
  zeroTo100: string;

  best: string;
  last: string;
  lap: string;
  time: string;
  newBest: string;
  outLap: string;
  /** Beside the gear on the dial, so as short as it gets. */
  auto: string;
  manual: string;
  tc: string;
  gearboxAuto: string;
  gearboxManual(up: string, down: string): string;
  tcOn: string;
  tcOff: string;
  /** The space bar. The other keys are called by what stands on them, the same in every language. */
  space: string;
  /** The most important keys, for the way to the grid. `drive` is WASD, or the four keys the player drives with. */
  helpShort(drive: string, camera: string, reset: string): string;

  hint: { move: string; ok: string; back: string; slide: string };
  cancel: string;
  back: string;
  day: string;
  noMoney(lack: number): string;

  /** Switched by key, said on top of everything. */
  sound: { on: string; off: string; musicOn: string; musicOff: string };

  menu: {
    quick: string;
    quickNote: string;
    career: string;
    careerNew: string;
    careerGoOn(day: number, credits: number, car: string): string;
    times: string;
    timesNote: string;
    settings: string;
    settingsNote: string;
    foot: string;
  };

  /** Name of a track, and what it is like in a few words. */
  tracks: Named<TrackId, Pair>;

  quick: {
    pick: string;
    mode: string;
    race: string;
    free: string;
    level: string;
    levels: List<3>;
    rivals: string;
    laps: string;
    go: string;
    goFree: string;
    change: string;
    best(name: string): string;
    kit: string;
  };

  /** The lap that drives along in a free drive. */
  ghost: {
    /** Beside the gap on the road, and before the choice of whom to meet. */
    name: string;
    /** Whom to meet: nobody, the player's own best lap, the quickest lap of the table. */
    who: Readonly<Record<'none' | 'mine' | 'best', string>>;
    /** On the road: the one from the table could not be had. */
    lost: string;
    /** On the road, after a lap that went to the table. */
    placed(place: number): string;
  };

  /** The table of lap times. */
  times: {
    title: string;
    note: string;
    track: string;
    car: string;
    /** Instead of the name of a car: the best lap of everybody, whatever he drove. */
    any: string;
    /** Starts a drive against the chosen lap, and against one's own. */
    go: string;
    own: string;
    wait: string;
    lost: string;
    empty: string;
    players(n: number): string;
    /** To whoever has not signed in, or has no name yet: why his laps are not here. */
    guest: string;
    nameless: string;
  };

  settings: {
    title: string;
    language: string;
    languageFailed: string;
    gearbox: string;
    automatic: string;
    manual: string;
    traction: string;
    on: string;
    off: string;
    look: string;
    looks: Readonly<Record<Look, string>>;
    sharpness: string;
    sharp: Readonly<Record<Sharpness, string>>;
    export: string;
    exportDone: string;
    import: string;
    importAsk: string;
    importText: string;
    importYes: string;
    importBad: string;
    importFailed: string;
    reset: string;
    resetAsk: string;
    resetText: string;
    resetYes: string;
    resetNo: string;
    resetDone: string;
    controls: string;
    /** What a key does. Three columns of these stand in the settings, so they are short. */
    binds: Readonly<Record<Bind, string>>;
    keysNote: string;
    /** In the row that waits for its new key. */
    press: string;
    keyTaken(key: string): string;
    keySet(what: string, key: string): string;
    /** The key had an action already: that one has got the old key. */
    keySwapped(what: string, key: string, other: string, old: string): string;
    keysReset: string;
    keysResetDone: string;
    keysAlready: string;
  };

  /** Sign-in and the save in the cloud. Nothing of it is shown on a host without a server. */
  account: {
    title: string;
    /** In the settings, for whoever has not signed in, and in place of a name that has not been chosen. */
    guest: string;
    nameless: string;
    /** What a sign-in is good for. */
    why: string;
    signIn: string;
    /** What the server keeps. It has to be true: see worker/migrations. */
    what: string;
    welcome: string;
    failed: string;
    off: string;
    noNet: string;
    nickname: string;
    /** The save in the cloud: the word before its time, and what stands there instead of a time. */
    cloud: string;
    nothing: string;
    states: Readonly<Record<Exclude<CloudState, 'off' | 'saved'>, string>>;
    /** Day and time. */
    when(d: Date): string;
    /** A newer career has come from the cloud without a question. */
    taken: string;
    /** After a question that ends with a loss: in the cloud, too. */
    alsoThere: string;
    spare: string;
    spareAsk: string;
    spareText: string;
    spareYes: string;
    spareDone: string;
    signOut: string;
    signOutDone: string;
    erase: string;
    eraseAsk: string;
    eraseText: string;
    eraseDone: string;
    name: {
      note: string;
      save: string;
      bad: string;
      taken: string;
      often: string;
      done(name: string): string;
    };
    /** This browser and the cloud have different careers: which one goes on. */
    two: {
      title: string;
      text: string;
      /** Only one career can be put aside. `career` is `menu.careerGoOn` of the one that is there already. */
      drops(career: string): string;
      here: string;
      there: string;
      money: string;
      cars: string;
      wins: string;
      saved: string;
      unknown: string;
      pick: string;
      later: string;
      kept: string;
    };
  };

  town: {
    title: string;
    places: Named<'races' | 'garage' | 'workshop' | 'market' | 'school' | Maker, Pair>;
    noCar: string;
    noCarNote: string;
    needCar: string;
    save: string;
    noSave: string;
  };
  intro: { title: string; text: string; go: string };
  damaged: { title: string; text: string; go: string };

  garage: {
    title: string;
    current: string;
    tune: string;
    test: string;
    sell: string;
    first: string;
    gift: string;
    bought(day: number, price: number): string;
    record(races: number, wins: number): string;
    sellAsk(name: string): string;
    sellText(price: number): string;
    sellFirst: string;
    sellLast: string;
    sellStuck: string;
    sold(price: number): string;
    parts(n: number): string;
  };

  market: {
    title: string;
    head: string;
    days(n: number): string;
    wear(now: number, was: number): string;
    fresh: string;
    /** What a used car already carries: group and stage of every part. */
    extra(parts: readonly Pair[]): string;
    buy: string;
    buyFor(price: number): string;
    /** With the year for a used car, without it for a new one. */
    ask(name: string, year?: number): string;
    deal(price: number, left: number): string;
    bought: string;
    note: string;
  };

  dealer: { lines: Named<Maker>; buy: string; have: string };
  cars: Named<CarId>;
  paints: Readonly<Record<PaintName, string>>;

  workshop: {
    title: string;
    parts: string;
    setup: string;
    stock: string;
    stockNote: string;
    on: string;
    have: string;
    fit: string;
    remove: string;
    slots: Readonly<Record<Slot, string>>;
    /** What the part does, in plain words. */
    about: Readonly<Record<Slot, string>>;
    stages: {
      engine: List<3>; turbo: List<2>; exhaust: List<3>; weight: List<3>; gearbox: List<2>; suspension: List<2>;
      bars: List<1>; diff: List<2>; brakes: List<2>; tires: List<3>; aero: List<2>; gravel: List<1>;
    };
    /** By group, or by group and stage. */
    opens: Readonly<Record<'turbo' | 'gearbox1' | 'gearbox2' | 'suspension2' | 'bars' | 'diff2' | 'brakes2' | 'aero2', string>>;
    kitWaits: string;
    kitOpens: string;
    brakesFirst: string;
    overhaul: string;
    overhaulAbout: string;
    overhaulNow(hp: number): string;
    overhaulDone: string;
    noSetup: string;
    reset: string;
    try: string;
    /** Name, what the left end means, what the right end means. */
    sliders: Readonly<Record<SliderKey, List<3>>>;
    sliderNotes: Readonly<Record<'boost' | 'final' | 'gear' | 'spring' | 'damping' | 'height' | 'bar' | 'lockPower' | 'lockCoast' | 'centre' | 'bias' | 'wing', string>>;
    /** What a slider stands at, beside its name. */
    values: {
      spring(nmm: string): string;
      height(mm: string): string;
      percent(v: string): string;
      /** Downforce of a wing at 140 km/h. */
      wing(kg: number): string;
    };
  };

  /** Name and unit of every measured figure. */
  figures: Readonly<Record<'hp' | 'nm' | 'mass' | 't100' | 'topKmh' | 'brake100' | 'grip80' | 'grip140' | 'roll', Pair>> & { note: string; dyno: List<3> };

  races: {
    title: string;
    series: Named<SeriesId, Pair>;
    licence(l: string): string;
    free: string;
    limits: {
      model(v: string): string;
      maker(v: string): string;
      maxHp(v: number): string;
      minHp(v: number): string;
      minMass(v: number): string;
      turbo: string;
      open: string;
    };
    field(names: string): string;
    round(i: number): string;
    /** Under the results: which race that was. */
    roundOf(series: string, i: number): string;
    roundNote(track: string, laps: number, rivals: number): string;
    roundNoteGravel(track: string, laps: number, rivals: number): string;
    kitReady(name: string): string;
    kitMissing(name: string): string;
    kitBuy(price: number): string;
    won: string;
    place(n: number): string;
    bonus(v: number): string;
    /** Follows the bonus in the same sentence. */
    bonusCar(name: string): string;
    bonusDone: string;
    fits(name: string): string;
    fails(name: string): string;
    tooStrong(name: string, hp: number): string;
    swap: string;
    swapKit: string;
    swapNone: string;
    needLicence(l: string): string;
  };

  school: {
    title: string;
    locked(l: string): string;
    have: string;
    /** Tests with a medal, of all in the licence. */
    count(done: number, all: number): string;
    /** The series each licence opens. */
    opens: List<3>;
    gold(v: number): string;
    tests: Named<TestId, Pair>;
    medals: List<4>;
    yourTime: string;
    none: string;
    go: string;
    /** `restart` is the key that starts again. */
    rules(restart: string): string;
  };

  hud: {
    /** After the big digit of the place: 4 of 6. */
    of(n: number): string;
    go: string;
    finalLap: string;
    finish: string;
    toZone: string;
    toFinish: string;
    inZone: string;
    ready: string;
    keys(gas: string, left: string, right: string): string;
    stuck(reset: string): string;
  };

  results: {
    place(n: number): string;
    you: string;
    cols: List<5>;
    racing: string;
    prize: string;
    repeat: string;
    nothing: string;
    bonus: string;
    car(name: string): string;
    carLabel: string;
    total: string;
    replay: string;
    again: string;
    next: string;
    noReplay: string;
  };

  test: {
    fail: Readonly<Record<TestFail, string>>;
    slow: string;
    again: string;
    next: string;
    list: string;
    best: string;
    licence(l: string): string;
    bonus(v: number): string;
    /** `medal` is the one that was missed: 1 bronze, 2 silver, 3 gold. */
    gap(medal: 1 | 2 | 3, t: string): string;
  };

  pause: { title: string; go: string; again: string; leave: string; leaveTest: string; note: string };

  replay: {
    title: string;
    modes: Readonly<Record<Mode, string>>;
    paused: string;
    slow(pace: number): string;
    resume: string;
    timeline: string;
    /** What the keys do: pause, wind, speed, camera, other car, end. */
    keys: List<6>;
  };

  /** Surnames for the rivals. Invented; the same people turn up in every series. */
  drivers: List<16>;
}
