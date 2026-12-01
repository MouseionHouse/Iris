// Mock of the emoji board's "Add emoji" panel (#132), rendered with the real EmojiBoard on fake
// packs held by an in-memory client: saving writes the pack, and the new emoji comes back through
// the same subscriptions the app uses. Open /mock-emoji.html on the vite dev server.
//   ?dark         the dark theme
//   ?viewer       someone who may not edit the Mouseion space's pack
//   ?uploadMs=n   how long an upload takes
//   ?failUploads  every upload fails
//   ?failWrites   every save fails
// Not part of the app build.
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/inter/variable.css';
import 'folds/dist/style.css';
import '../index.css';
import { Box, Text, color, config, configClass, varsClass } from 'folds';
import { onDarkFontWeight, onLightFontWeight } from '../config.css';
import { irisDarkTheme, irisLightTheme } from '../colors.css';
import { MatrixClientProvider } from '../app/hooks/useMatrixClient';
import { SpecVersionsProvider } from '../app/hooks/useSpecVersions';
import { MediaConfigProvider } from '../app/hooks/useMediaConfig';
import { EmojiBoard, EmojiBoardTab } from '../app/components/emoji-board';
import { createPackClient } from './packClient';

const MY_ID = '@hector:example.org';
const params = new URLSearchParams(window.location.search);

const COLORS = ['#7BC86C', '#F5B445', '#E86A92', '#6CA6E8', '#A98BE8', '#4CC3B5', '#E8865A'];
const emojiSvg = (name: string) => {
  const hue = COLORS[[...name].reduce((n, c) => n + c.charCodeAt(0), 0) % COLORS.length];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">
    <circle cx="32" cy="32" r="28" fill="${hue}"/>
    <circle cx="23" cy="27" r="4" fill="#222"/><circle cx="41" cy="27" r="4" fill="#222"/>
    <path d="M20 40 Q32 51 44 40" stroke="#222" stroke-width="4" fill="none" stroke-linecap="round"/>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
};
const images = (names: string[]) =>
  Object.fromEntries(
    names.map((name) => [
      name,
      { url: `mxc://mock/${name}`, info: { w: 64, h: 64, mimetype: 'image/svg+xml' } },
    ])
  );

const { mx, roomsById } = createPackClient({
  userId: MY_ID,
  uploadMs: Number(params.get('uploadMs') ?? 1200),
  failUploads: params.has('failUploads'),
  failWrites: params.has('failWrites'),
  imageUrl: emojiSvg,
  rooms: [
    {
      roomId: '!space:mock',
      name: 'Mouseion',
      space: true,
      myPower: params.has('viewer') ? 0 : 100,
      packs: {
        mouseion: {
          pack: { display_name: 'Mouseion', usage: ['emoticon'] },
          images: images(['blobwave', 'cheese', 'mouse-hi', 'nod', 'shipit', 'yes-chef']),
        },
      },
    },
    {
      // you may edit this room's packs, but its only pack is for stickers, so it is not offered
      roomId: '!house:mock',
      name: 'Household',
      myPower: 100,
      packs: {
        house: {
          pack: { display_name: 'House stickers', usage: ['sticker'] },
          images: images(['cat-wave', 'frog']),
        },
      },
    },
    {
      roomId: '!garden:mock',
      name: 'Garden plans',
      myPower: 0,
      packs: {
        garden: {
          pack: { display_name: 'Garden', usage: ['emoticon'] },
          images: images(['seedling', 'tomato', 'worm']),
        },
      },
    },
  ],
  userPack: {
    pack: { usage: ['emoticon'] },
    images: images(['coffee', 'heart-eyes']),
  },
});

const imagePackRooms = roomsById('!house:mock', '!garden:mock', '!space:mock');

function MockEmoji() {
  const [tab, setTab] = useState(EmojiBoardTab.Emoji);
  const [log, setLog] = useState('Nothing sent yet');
  const [open, setOpen] = useState(true);

  return (
    <Box
      direction="Column"
      gap="300"
      alignItems="Center"
      style={{
        minHeight: '100%',
        padding: `${config.space.S400} 0`,
        backgroundColor: color.Background.Container,
        color: color.Background.OnContainer,
      }}
    >
      <Text id="mock-log" size="T300" priority="300">
        {log}
      </Text>
      {open ? (
        <EmojiBoard
          tab={tab}
          onTabChange={setTab}
          imagePackRooms={imagePackRooms}
          returnFocusOnDeactivate={false}
          allowAddEmoji
          onEmojiSelect={(unicode) => setLog(`sent emoji ${unicode}`)}
          onCustomEmojiSelect={(mxc, shortcode) => setLog(`sent emoji :${shortcode}:`)}
          onStickerSelect={(mxc, shortcode) => setLog(`sent sticker ${shortcode}`)}
          requestClose={() => setOpen(false)}
        />
      ) : (
        <button type="button" id="mock-reopen" onClick={() => setOpen(true)}>
          Reopen board
        </button>
      )}
    </Box>
  );
}

const dark = params.has('dark');
document.body.classList.add(
  configClass,
  varsClass,
  ...(dark
    ? ['iris-dark-theme', irisDarkTheme, onDarkFontWeight]
    : ['iris-light-theme', irisLightTheme, onLightFontWeight])
);

const style = document.createElement('style');
style.textContent = `#mock-root { width: 100%; min-height: 100%; }`;
document.head.appendChild(style);

createRoot(document.getElementById('mock-root') as HTMLElement).render(
  <SpecVersionsProvider value={{ versions: ['v1.11'] }}>
    <MediaConfigProvider value={{ 'm.upload.size': 50 * 1024 * 1024 }}>
      <MatrixClientProvider value={mx}>
        <MockEmoji />
      </MatrixClientProvider>
    </MediaConfigProvider>
  </SpecVersionsProvider>
);
