export interface FolderListing {
  path: string;
  /** "" goes to the drive list; undefined means already there. */
  parent?: string;
  folders: { name: string; path: string }[];
  files: { name: string; path: string }[];
}
export interface GameNews {
  id: string;
  appId: string;
  game: string;
  title: string;
  date: number;
  text: string;
  image?: string;
}
/** Questions the main process asks inside Hearth mode instead of through Windows. */
export type HearthPrompt =
  | { id: string; kind: "confirm"; title: string; detail: string; action: string }
  | { id: string; kind: "browse"; title: string; folder: boolean; start?: string };
export interface HearthState {
  hearth: boolean;
  hearthOnStart: boolean;
  hearthSounds: boolean;
}
