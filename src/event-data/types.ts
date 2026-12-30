export interface EmberEvent {
  id: string;
  /** Which page opens: a list of awards, or games picked for the player. */
  page: "awards" | "sale";
  title: string;
  kicker: string;
  about: string;
  /** Wide picture in public/events. */
  image: string;
  /** Where the logo sits in the picture, so narrow frames keep it in view. */
  focus?: string;
  starts: string;
  ends: string;
}
export interface AwardGame {
  title: string;
  by: string;
  steam?: string;
  /** The rest is only needed for games Steam doesn't sell. */
  released?: string;
  on?: string;
  about?: string;
  site?: string;
  art?: string[];
}
export interface AwardNominee {
  game?: string;
  /** A person, team or creation; otherwise the game itself is the nominee. */
  name?: string;
  note?: string;
  won?: boolean;
}
export interface AwardCategory {
  id: string;
  group: string;
  name: string;
  about: string;
  nominees: AwardNominee[];
}
export interface SalePick {
  appId: string;
  title: string;
  image: string;
  percent: number;
  price: string;
  was: string;
  /** Price in the currency's smallest unit, for sorting. */
  cents: number;
  positive: number;
  reviews: number;
  /** The played game that made Ember pick it. */
  because?: string;
}
export interface SalePicks {
  picks: SalePick[];
  /** Games the list is based on, strongest first. Empty without any play history. */
  basedOn: string[];
  updated: number;
  region: string;
  /** Steam didn't answer, so this is the last saved list. */
  old?: boolean;
}
