// Mock of the sticker popover, rendered with the real EmojiBoard on fake packs held by an
// in-memory client: edits commit to it and come back through the same subscriptions the app
// uses. Open /mock-stickers.html on the vite dev server; append ?dark for the dark theme.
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

const COLORS = ['#7BC86C', '#F5B445', '#E86A92', '#6CA6E8', '#A98BE8', '#4CC3B5', '#E8865A'];
const stickerSvg = (name: string) => {
  const hue = COLORS[[...name].reduce((n, c) => n + c.charCodeAt(0), 0) % COLORS.length];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96">
    <circle cx="48" cy="44" r="36" fill="${hue}"/>
    <circle cx="36" cy="38" r="5" fill="#222"/><circle cx="60" cy="38" r="5" fill="#222"/>
    <path d="M32 54 Q48 68 64 54" stroke="#222" stroke-width="5" fill="none" stroke-linecap="round"/>
    <text x="48" y="92" font-family="sans-serif" font-size="12" text-anchor="middle" fill="#555">${name}</text>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
};

const images = (names: string[]) =>
  Object.fromEntries(
    names.map((name) => [
      name,
      { url: `mxc://mock/${name}`, info: { w: 96, h: 96, mimetype: 'image/svg+xml' } },
    ])
  );

const params = new URLSearchParams(window.location.search);

const { mx, roomsById } = createPackClient({
  userId: MY_ID,
  uploadMs: Number(params.get('uploadMs') ?? 1200),
  failWrites: params.has('failWrites'),
  imageUrl: stickerSvg,
  rooms: [
    {
      roomId: '!house:mock',
      name: 'Household',
      myPower: 100,
      packs: {
        house: {
          pack: { display_name: 'House stickers', usage: ['sticker'] },
          images: images(['cat-wave', 'frog', 'thumbs-up', 'dinner', 'sleepy']),
        },
      },
    },
    {
      roomId: '!space:mock',
      name: 'Mouseion',
      space: true,
      myPower: 0,
      packs: {
        official: {
          pack: { display_name: 'Mouseion Official', usage: ['sticker'] },
          images: images(['mouse-hi', 'mouse-cheese', 'mouse-sleep']),
        },
      },
    },
    { roomId: '!books:mock', name: 'Book club', myPower: 100 },
    { roomId: '!garden:mock', name: 'Garden plans', myPower: 0 },
  ],
  userPack: {
    pack: { usage: ['sticker'] },
    images: images(['frog', 'coffee', 'heart', 'party']),
  },
});

const imagePackRooms = roomsById('!house:mock', '!space:mock');

function MockStickers() {
  const [tab, setTab] = useState(EmojiBoardTab.Sticker);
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
          onStickerSelect={(mxc, shortcode) => setLog(`sent sticker ${shortcode}`)}
          onEmojiSelect={(unicode) => setLog(`sent emoji ${unicode}`)}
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
        <MockStickers />
      </MatrixClientProvider>
    </MediaConfigProvider>
  </SpecVersionsProvider>
);
