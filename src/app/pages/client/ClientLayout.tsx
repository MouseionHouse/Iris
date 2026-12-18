import React, { ReactNode } from 'react';
import { Box } from 'folds';
import { ScreenSize, useScreenSizeContext } from '../../hooks/useScreenSize';

type ClientLayoutProps = {
  nav: ReactNode;
  /** The bar of a phone, which has no room for the rail beside the page. */
  bottomNav?: ReactNode;
  /** The strip of a call that is going on in another room. */
  callStatus?: ReactNode;
  /**
   * The card that offers a reload when a newer Iris is deployed (UpdatePrompt). It floats over
   * the bottom of the page: beside the rail, over the room list, on a wide screen; above the
   * bottom bar on a phone.
   */
  update?: ReactNode;
  children: ReactNode;
};
export function ClientLayout({ nav, bottomNav, callStatus, update, children }: ClientLayoutProps) {
  const screenSize = useScreenSizeContext();

  if (screenSize === ScreenSize.Mobile) {
    return (
      <Box grow="Yes" direction="Column">
        <Box grow="Yes" style={{ minHeight: 0, position: 'relative' }}>
          {children}
          {update}
        </Box>
        {/* above the bar: the bar is the bottom of the screen and paints the gesture area under it */}
        {callStatus}
        {bottomNav}
      </Box>
    );
  }

  return (
    <>
      <Box grow="Yes">
        <Box shrink="No">{nav}</Box>
        <Box grow="Yes" style={{ position: 'relative' }}>
          {children}
          {update}
        </Box>
      </Box>
      {callStatus}
    </>
  );
}
