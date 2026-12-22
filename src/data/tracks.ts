import type { Track } from "../types";

export const TRACKS: Track[] = [
  {
    id: "sea-sky",
    audioUrl: "/audio/track-1.mp3",
    title: "Rolling In The Deep",
    artist: "Adele",
    album: "Pay Close Attention : XL Recordings",
    duration: "3:48",
    current: "0:00",
    source: "本地缓存 · MP3",
    rawHsl: { h: 4, s: 88, l: 48 },
    cover: "linear-gradient(135deg, #7f1d1d 0%, #b91c1c 48%, #2a0a0a 100%)",
    lyrics: [
      "We could have had it all",
      "Rolling in the deep",
      "You had my heart inside of your hand",
      "And you played it to the beat",
    ],
  },
  {
    id: "blue-ideal",
    audioUrl: "/audio/track-2.mp3",
    title: "Easy On Me",
    artist: "Adele",
    album: "30",
    duration: "3:44",
    current: "0:00",
    source: "本地缓存 · MP3",
    rawHsl: { h: 216, s: 72, l: 22 },
    cover: "linear-gradient(135deg, #0f172a 0%, #1e3a8a 52%, #081229 100%)",
    lyrics: [
      "Go easy on me, baby",
      "I was still a child",
      "Didn't get the chance to",
      "Feel the world around me",
    ],
  },
  {
    id: "mountain-sea",
    audioUrl: "/audio/track-3.mp3",
    title: "Whataya Want From Me",
    artist: "Adam Lambert",
    album: "Het Beste Uit 2500x Top 40",
    duration: "3:48",
    current: "0:00",
    source: "本地缓存 · MP3",
    rawHsl: { h: 152, s: 65, l: 38 },
    cover: "linear-gradient(135deg, #064e3b 0%, #047857 45%, #0b1f19 100%)",
    lyrics: [
      "I'm forgiven by you",
      "I'm not more than ordinary",
      "Just what you want from me",
      "I'm giving you all of me",
    ],
  },
  {
    id: "lonely-patience",
    audioUrl: "/audio/track-4.mp3",
    title: "Mad World",
    artist: "Adam Lambert",
    album: "American Idol: Season 8",
    duration: "3:03",
    current: "0:00",
    source: "本地缓存 · MP3",
    rawHsl: { h: 0, s: 3, l: 50 },
    cover: "linear-gradient(135deg, #27272a 0%, #52525b 50%, #18181b 100%)",
    lyrics: [
      "All around me are familiar faces",
      "Worn out places, worn out faces",
      "Bright and early for their daily races",
      "Going nowhere, going nowhere",
    ],
  },
];

export function addTrack(track: Track): number {
  const existing = TRACKS.findIndex((item) => item.id === track.id);
  if (existing >= 0) return existing;
  TRACKS.push(track);
  return TRACKS.length - 1;
}
