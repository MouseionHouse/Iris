import React from 'react';
import { Box, Button, Icon, Icons, Text } from 'folds';
import * as css from './UpdateCard.css';

export type UpdateLayout = 'column' | 'screen';

type UpdateCardProps = {
  onReload: () => void;
  onDismiss: () => void;
};

/** The card itself: "Update available", with Not now and Reload. Nothing here checks anything. */
export function UpdateCard({ onReload, onDismiss }: UpdateCardProps) {
  return (
    <div className={css.UpdateCard} data-update-card="">
      <Box alignItems="Center" gap="200">
        <Icon size="200" src={Icons.Reload} />
        <Text as="span" size="H6" className={css.UpdateTitle}>
          Update available
        </Text>
      </Box>
      <Box gap="200" justifyContent="End" wrap="Wrap">
        <Button
          size="300"
          radii="300"
          variant="Secondary"
          fill="Soft"
          onClick={onDismiss}
          data-update-action="dismiss"
        >
          <Text size="B300">Not now</Text>
        </Button>
        <Button
          size="300"
          radii="300"
          variant="Primary"
          fill="Solid"
          onClick={onReload}
          data-update-action="reload"
        >
          <Text size="B300">Reload</Text>
        </Button>
      </Box>
    </div>
  );
}

type UpdateSlotProps = {
  layout: UpdateLayout;
  children?: React.ReactNode;
};

/**
 * Where the card floats (UpdateCard.css.ts), and the live region that announces it. It is
 * rendered with or without a card so that the card's arrival is announced; it never takes focus.
 */
export function UpdateSlot({ layout, children }: UpdateSlotProps) {
  return (
    <div className={css.UpdateSlot({ layout })} role="status" data-update-slot={layout}>
      {children}
    </div>
  );
}
