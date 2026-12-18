import React from 'react';
import { useLocation } from 'react-router';
import { ScreenSize, useScreenSizeContext } from '../hooks/useScreenSize';
import { getBottomNavTab } from '../pages/mobileNav';
import { UpdateCard, UpdateSlot } from './UpdateCard';
import { useUpdateCheck } from './useUpdateCheck';

/**
 * Offers a reload when a newer Iris is deployed (#137). ClientLayout places it: on a wide screen
 * over the bottom of the room list, beside the rail, on every page; on a phone over the bottom of
 * the pages that have the bottom bar, and on no other (a room, whose composer is at the bottom,
 * takes the whole screen).
 */
export function UpdatePrompt() {
  const screenSize = useScreenSizeContext();
  const { pathname } = useLocation();
  const { available, reload, dismiss } = useUpdateCheck();

  const phone = screenSize === ScreenSize.Mobile;
  const shown = available && (!phone || getBottomNavTab(pathname) !== undefined);

  return (
    <UpdateSlot layout={phone ? 'screen' : 'column'}>
      {shown && <UpdateCard onReload={reload} onDismiss={dismiss} />}
    </UpdateSlot>
  );
}
