import type { MixStats, Pcm } from './audio.ts';
import type { Effect } from './effects.ts';
import type { ErrorCode, LocalFile } from './files.ts';
import type { Song, TrackKind } from './library.ts';

export type SongSummary = Pick<Song, 'key' | 'code' | 'title' | 'category'>;
export type TrackSummary = { key: number; title: string; kind: TrackKind; location: string; guitar: boolean };
export type TrackOption = { key: number; label: string; notes?: number; playable: boolean; guitar: boolean };
export type TrackQuery = { song: string; track: number };
export type OpenCommand = { name: 'open' } & (
  { files: LocalFile[]; directory: boolean } | { handle: FileSystemDirectoryHandle } | { url: string }
);
export type Command = OpenCommand
  | { name: 'tracks'; song: string }
  | ({ name: 'options' } & TrackQuery)
  | ({ name: 'render'; option?: number; effect: Effect; wrong: number } & TrackQuery);
export type Results = {
  open: SongSummary[];
  tracks: TrackSummary[];
  options: TrackOption[];
  render: { pcm: Pcm; stats?: MixStats; peaks: Float32Array<ArrayBuffer> };
};
export type Query = { id: number; command: Command };
export type Reply = { id: number } & ({ result: Results[keyof Results] } | { error: ErrorCode });
