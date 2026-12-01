import React, {
  ClipboardEventHandler,
  DragEventHandler,
  FormEventHandler,
  KeyboardEventHandler,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Box, Button, Icon, Icons, Input, Spinner, Text, color } from 'folds';
import { isKeyHotkey } from 'is-hotkey';
import { MatrixClient, UploadResponse } from 'matrix-js-sdk';
import {
  emojiNameFromFile,
  getPackLabel,
  ImagePack,
  ImageUsage,
  normalizeShortcode,
  packKey,
  prepareEmojiImage,
  shortcodeError,
  updatePack,
  withImage,
} from '../../../plugins/custom-emoji';
import { IImageInfo } from '../../../../types/matrix/common';
import { useMatrixClient } from '../../../hooks/useMatrixClient';
import { useFilePicker } from '../../../hooks/useFilePicker';
import { useObjectURL } from '../../../hooks/useObjectURL';
import { AsyncStatus, useAsyncCallback } from '../../../hooks/useAsyncCallback';
import { uploadContent } from '../../../utils/matrix';
import { mobileOrTablet } from '../../../utils/user-agent';
import { Reaction } from '../../message/Reaction';
import * as customHtml from '../../../styles/CustomHtml.css';
import { BoardPanel, errorMessage } from './StickerManage';
import * as css from './styles.css';

type EmojiUpload =
  | { status: 'idle' }
  | { status: 'uploading'; progress: number }
  | { status: 'done'; mxc: string; info: IImageInfo }
  | { status: 'error' };

/**
 * Uploads one image at a time: starting another, or unmounting, cancels the one running.
 */
function useEmojiUpload(mx: MatrixClient) {
  const [upload, setUpload] = useState<EmojiUpload>({ status: 'idle' });
  const runRef = useRef(0);
  const pendingRef = useRef<Promise<UploadResponse> | undefined>(undefined);

  const cancel = useCallback(() => {
    runRef.current += 1;
    const pending = pendingRef.current;
    pendingRef.current = undefined;
    if (pending) mx.cancelUpload(pending);
  }, [mx]);

  const start = useCallback(
    async (file: File) => {
      cancel();
      const run = runRef.current;
      const current = () => runRef.current === run;
      setUpload({ status: 'uploading', progress: 0 });

      let prepared: Awaited<ReturnType<typeof prepareEmojiImage>>;
      try {
        prepared = await prepareEmojiImage(file);
      } catch {
        if (current()) setUpload({ status: 'error' });
        return;
      }
      if (!current()) return;

      await uploadContent(mx, prepared.file, {
        onPromise: (promise) => {
          if (current()) pendingRef.current = promise;
        },
        onProgress: ({ loaded, total }) => {
          if (current()) setUpload({ status: 'uploading', progress: total ? loaded / total : 0 });
        },
        onSuccess: (mxc) => {
          if (!current()) return;
          pendingRef.current = undefined;
          setUpload({ status: 'done', mxc, info: prepared.info });
        },
        onError: () => {
          if (!current()) return;
          pendingRef.current = undefined;
          setUpload({ status: 'error' });
        },
      });
    },
    [mx, cancel]
  );

  useEffect(() => cancel, [cancel]);

  return { upload, start };
}

const imageFrom = (items: DataTransferItemList | undefined): File | undefined =>
  Array.from(items ?? [])
    .find((item) => item.kind === 'file' && item.type.startsWith('image/'))
    ?.getAsFile() ?? undefined;

// The preview's reaction draws the chosen file before it is uploaded.
const PREVIEW_MXC = 'mxc://preview/emoji';

type AddEmojiProps = {
  /** The packs it may go into, in the order offered; the first is the default. */
  packs: ImagePack[];
  onDone: (shortcode: string, pack: ImagePack) => void;
  onCancel: () => void;
};
/**
 * Add one custom emoji: pick or drop an image, name it, choose who can use it.
 */
export function AddEmoji({ packs, onDone, onCancel }: AddEmojiProps) {
  const mx = useMatrixClient();
  const id = useId();

  const [selectedKey, setSelectedKey] = useState<string>();
  const pack = packs.find((p) => packKey(p) === selectedKey) ?? packs[0];

  const [file, setFile] = useState<File>();
  const [name, setName] = useState('');
  const url = useObjectURL(file);
  const { upload, start } = useEmojiUpload(mx);

  const choose = useCallback(
    (picked: File) => {
      setFile(picked);
      setName(emojiNameFromFile(picked.name));
      start(picked);
    },
    [start]
  );
  const pickFile = useFilePicker(choose, false);
  const pick = () => pickFile('image/*');

  const shortcode = normalizeShortcode(name);
  const nameError = file
    ? shortcodeError(shortcode, (sc) => !!pack?.images.collection.has(sc))
    : undefined;

  const [saveState, save] = useAsyncCallback(
    useCallback(async () => {
      if (upload.status !== 'done' || !pack) return;
      await updatePack(mx, pack.address, (content) =>
        withImage(content, shortcode, {
          url: upload.mxc,
          info: upload.info,
          usage: [ImageUsage.Emoticon],
        })
      );
      onDone(shortcode, pack);
    }, [mx, upload, pack, shortcode, onDone])
  );
  const saving = saveState.status === AsyncStatus.Loading;
  const saveFailed = saveState.status === AsyncStatus.Error;
  const canSave = !!file && !!pack && upload.status === 'done' && !nameError && !saving;
  const trySave = () => {
    if (canSave) save().catch(() => undefined);
  };

  const handleSubmit: FormEventHandler = (evt) => {
    evt.preventDefault();
    trySave();
  };

  const [dropOver, setDropOver] = useState(false);
  const handleDragOver: DragEventHandler = (evt) => {
    if (saving || !evt.dataTransfer.types.includes('Files')) return;
    evt.preventDefault();
    setDropOver(true);
  };
  const handleDragLeave: DragEventHandler = (evt) => {
    if (!evt.currentTarget.contains(evt.relatedTarget as Node | null)) setDropOver(false);
  };
  const handleDrop: DragEventHandler = (evt) => {
    setDropOver(false);
    if (saving) return;
    const dropped = imageFrom(evt.dataTransfer.items);
    if (!dropped) return;
    evt.preventDefault();
    choose(dropped);
  };
  const handlePaste: ClipboardEventHandler = (evt) => {
    if (saving) return;
    const pasted = imageFrom(evt.clipboardData.items);
    if (!pasted) return;
    evt.preventDefault();
    choose(pasted);
  };

  const previewClient = useMemo(
    () =>
      Object.create(mx, {
        mxcUrlToHttp: {
          value: (...args: Parameters<MatrixClient['mxcUrlToHttp']>) =>
            args[0] === PREVIEW_MXC ? url ?? null : mx.mxcUrlToHttp(...args),
        },
      }) as MatrixClient,
    [mx, url]
  );

  const radioRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const handleTargetKeyDown: KeyboardEventHandler = (evt) => {
    let step = 0;
    if (isKeyHotkey(['arrowdown', 'arrowright'], evt)) step = 1;
    if (isKeyHotkey(['arrowup', 'arrowleft'], evt)) step = -1;
    if (step === 0 || packs.length === 0) return;
    evt.preventDefault();
    const index = (Math.max(0, packs.indexOf(pack)) + step + packs.length) % packs.length;
    setSelectedKey(packKey(packs[index]));
    radioRefs.current[index]?.focus();
  };

  const whoCanUse = (p: ImagePack): string => {
    if (!p.address) return 'Only you';
    const room = mx.getRoom(p.address.roomId);
    return `Everyone in ${room?.name ?? p.address.roomId}`;
  };

  const nameErrorId = `${id}-name-error`;
  const addToId = `${id}-add-to`;

  const renderUploadStatus = () => {
    if (upload.status === 'uploading') {
      return (
        <Box alignItems="Center" gap="100" role="status">
          <Spinner size="50" variant="Secondary" />
          <Text size="T200" priority="300">
            Uploading… {Math.round(upload.progress * 100)}%
          </Text>
        </Box>
      );
    }
    if (upload.status === 'error' && file) {
      return (
        <Box alignItems="Center" gap="200" wrap="Wrap" role="alert">
          <Text size="T200" style={{ color: color.Critical.Main }}>
            Couldn’t upload the image
          </Text>
          <Button size="300" variant="Critical" fill="Soft" radii="300" onClick={() => start(file)}>
            <Text size="B300">Retry</Text>
          </Button>
        </Box>
      );
    }
    return null;
  };

  return (
    <Box
      grow="Yes"
      direction="Column"
      style={{ minHeight: 0 }}
      data-drop-over={dropOver || undefined}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      onPaste={handlePaste}
    >
      <BoardPanel
        title="Add emoji"
        heading
        backLabel="Cancel"
        onBack={onCancel}
        backDisabled={saving}
        footer={
          <Box direction="Column" gap="200">
            {saveFailed && (
              <Text size="T200" role="alert" style={{ color: color.Critical.Main }}>
                {errorMessage(saveState.error)}
              </Text>
            )}
            <Button
              variant="Primary"
              size="400"
              radii="300"
              disabled={!canSave}
              before={saving && <Spinner variant="Primary" fill="Solid" size="100" />}
              onClick={trySave}
            >
              <Text size="B400">{saveFailed ? 'Retry' : 'Add emoji'}</Text>
            </Button>
          </Box>
        }
      >
        <Box direction="Column" gap="400">
          {file ? (
            <Box gap="300" alignItems="Start">
              <div className={css.AddEmojiTile}>
                {url && <img className={css.AddEmojiTileImg} src={url} alt="" />}
              </div>
              <Box direction="Column" gap="200" grow="Yes" style={{ minWidth: 0 }}>
                <Box as="form" direction="Column" gap="100" onSubmit={handleSubmit}>
                  <Input
                    value={name}
                    onChange={(evt) => setName(evt.currentTarget.value)}
                    aria-label="Emoji name"
                    aria-invalid={!!nameError}
                    aria-describedby={nameError ? nameErrorId : undefined}
                    variant={nameError ? 'Critical' : 'Background'}
                    size="400"
                    radii="300"
                    readOnly={saving}
                    autoFocus={!mobileOrTablet()}
                    before={
                      <Text size="T300" priority="300">
                        :
                      </Text>
                    }
                    after={
                      <Text size="T300" priority="300">
                        :
                      </Text>
                    }
                  />
                  {nameError && (
                    <Text id={nameErrorId} size="T200" style={{ color: color.Critical.Main }}>
                      {nameError}
                    </Text>
                  )}
                </Box>
                <Box alignItems="Center" gap="200" wrap="Wrap">
                  <Box grow="Yes">{renderUploadStatus()}</Box>
                  <Button
                    size="300"
                    variant="Secondary"
                    fill="None"
                    radii="300"
                    disabled={saving}
                    onClick={pick}
                  >
                    <Text size="B300">Change image</Text>
                  </Button>
                </Box>
              </Box>
            </Box>
          ) : (
            <button
              type="button"
              className={css.AddEmojiDropZone}
              onClick={pick}
              // eslint-disable-next-line jsx-a11y/no-autofocus
              autoFocus={!mobileOrTablet()}
            >
              <Icon size="400" src={Icons.Photo} />
              <Text as="span" size="B400">
                Select image
              </Text>
              <Text as="span" size="T200" priority="300">
                Or drop or paste one here
              </Text>
            </button>
          )}
          {file && (
            <Box direction="Column" gap="100">
              <Text size="L400">Preview</Text>
              <Box className={css.AddEmojiPreview} direction="Column" gap="200">
                <Text size="T400">
                  Dinner’s ready{' '}
                  <span className={customHtml.Emoticon()}>
                    <img
                      className={customHtml.EmoticonImg}
                      src={url}
                      alt={`:${shortcode}:`}
                      title={`:${shortcode}:`}
                    />
                  </span>
                </Text>
                <Box aria-hidden>
                  <Reaction as="span" mx={previewClient} count={3} reaction={PREVIEW_MXC} />
                </Box>
              </Box>
            </Box>
          )}
          <Box direction="Column" gap="100">
            <Text id={addToId} size="L400">
              Add to
            </Text>
            <Box
              role="radiogroup"
              aria-labelledby={addToId}
              direction="Column"
              gap="100"
              onKeyDown={handleTargetKeyDown}
            >
              {packs.map((p, index) => {
                const key = packKey(p);
                const selected = p === pack;
                return (
                  <button
                    key={key}
                    ref={(el) => {
                      radioRefs.current[index] = el;
                    }}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    tabIndex={selected ? 0 : -1}
                    className={css.AddEmojiTarget}
                    disabled={saving}
                    onClick={() => setSelectedKey(key)}
                  >
                    <Icon
                      size="100"
                      src={p.address ? Icons.SpaceGlobe : Icons.User}
                      filled={selected}
                    />
                    <Box grow="Yes" direction="Column" className={css.AddEmojiTargetText}>
                      <Text as="span" size="T300">
                        {getPackLabel(mx, p)}
                      </Text>
                      <Text as="span" size="T200" priority={selected ? '400' : '300'}>
                        {whoCanUse(p)}
                      </Text>
                    </Box>
                    {selected && <Icon size="100" src={Icons.Check} />}
                  </button>
                );
              })}
            </Box>
          </Box>
        </Box>
      </BoardPanel>
    </Box>
  );
}
