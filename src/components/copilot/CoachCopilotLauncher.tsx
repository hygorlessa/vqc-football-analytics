import React, { useState } from 'react';
import { PixelFootballMascot } from './PixelFootballMascot';
import { CoachCopilotDrawer } from './CoachCopilotDrawer';
import { Button } from '../ui';
import { useLocale } from '../../i18n/LocaleContext';

/**
 * A button that opens Coach Pigskin for one opponent, on any screen.
 * The Copilot answers on the server from that opponent's validated film, so the page only needs to say which
 * opponent it is showing. Without an opponent the button stays disabled: there would be nothing to answer from.
 */
export const CoachCopilotLauncher: React.FC<{ opponent: string }> = ({ opponent }) => {
  const { t: tr } = useLocale();
  const [open, setOpen] = useState(false);
  const ready = opponent.trim().length > 0;
  return (
    <>
      <Button
        variant="secondary"
        onClick={() => setOpen(true)}
        disabled={!ready}
        icon={<PixelFootballMascot size="sm" mood={open ? 'celebrating' : 'idle'} />}
        title={ready ? tr('Ask Coach Pigskin') : tr('Choose an opponent first')}
      >
        {tr('Ask Coach Pigskin')}
      </Button>
      {ready && <CoachCopilotDrawer isOpen={open} onClose={() => setOpen(false)} opponent={opponent} />}
    </>
  );
};
