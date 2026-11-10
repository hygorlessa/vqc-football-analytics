import React, { useState } from 'react';
import { PixelFootballMascot } from './PixelFootballMascot';
import { CoachCopilotDrawer } from './CoachCopilotDrawer';
import { Button } from '../ui';
import { useLocale } from '../../i18n/LocaleContext';

/**
 * A button that opens Coach Pigskin for one opponent, on any screen.
 * The Copilot answers on the server from that opponent's validated film, so the page only needs to say which
 * opponent it is showing. Without an opponent the button stays disabled: there would be nothing to answer from.
 * With a `question` the button is a small "ask about this" and the question is sent as soon as the drawer opens.
 */
export const CoachCopilotLauncher: React.FC<{ opponent: string; question?: string }> = ({ opponent, question }) => {
  const { t: tr } = useLocale();
  const [open, setOpen] = useState(false);
  const [ask, setAsk] = useState<{ id: number; question: string } | null>(null);
  const ready = opponent.trim().length > 0;
  const compact = Boolean(question);
  return (
    <>
      <Button
        variant={compact ? 'ghost' : 'secondary'}
        onClick={() => { setAsk(question ? { id: Date.now(), question } : null); setOpen(true); }}
        disabled={!ready}
        icon={<PixelFootballMascot size="sm" mood={open ? 'celebrating' : 'idle'} />}
        title={ready ? tr('Ask Coach Pigskin') : tr('Choose an opponent first')}
      >
        {compact ? tr('Ask Pigskin about this') : tr('Ask Coach Pigskin')}
      </Button>
      {ready && <CoachCopilotDrawer isOpen={open} onClose={() => setOpen(false)} opponent={opponent} autoAsk={ask} />}
    </>
  );
};
