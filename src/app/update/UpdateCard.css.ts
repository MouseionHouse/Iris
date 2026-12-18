import { style } from '@vanilla-extract/css';
import { recipe } from '@vanilla-extract/recipes';
import { color, config, toRem } from 'folds';

// The room list's width (PageNav, size 400): on a wide screen the card fits inside it.
const ROOM_LIST_WIDTH = toRem(256);
// The + button over a phone's list (features/room-nav/touch.css.ts, Fab).
const FAB_SIZE = toRem(56);

/*
 * Where the card floats, over the bottom of what is beside it. Its parent is `position:
 * relative`: on a wide screen the page right of the rail, whose first column is the room list;
 * on a phone the page above the bottom bar. The slot is there with or without a card, so a
 * screen reader hears the card arrive (it is the live region).
 */
export const UpdateSlot = recipe({
  base: {
    position: 'absolute',
    bottom: config.space.S400,
    left: config.space.S300,
    zIndex: 3,
    // the slot is as wide as the card even while empty; clicks pass through it then
    pointerEvents: 'none',
  },
  variants: {
    layout: {
      // over the room list column, inset from its edges
      column: {
        width: `calc(${ROOM_LIST_WIDTH} - 2 * ${config.space.S300})`,
      },
      // the screen's width, inset, with the list's + button (TouchList's Fab: 56 px, S400 from
      // the right and bottom) left clear beside it, so creating a chat stays one tap away
      screen: {
        left: config.space.S400,
        right: `calc(${config.space.S400} + ${FAB_SIZE} + ${config.space.S300})`,
      },
    },
  },
  defaultVariants: {
    layout: 'column',
  },
});

export const UpdateCard = style({
  pointerEvents: 'auto',
  display: 'flex',
  flexDirection: 'column',
  gap: config.space.S300,
  padding: config.space.S400,
  borderRadius: config.radii.R400,
  backgroundColor: color.Surface.Container,
  color: color.Surface.OnContainer,
  border: `${config.borderWidth.B300} solid ${color.Surface.ContainerLine}`,
  boxShadow: config.shadow.E300,
});

// The title wraps rather than being cut off.
export const UpdateTitle = style({
  minWidth: 0,
  overflowWrap: 'anywhere',
});
