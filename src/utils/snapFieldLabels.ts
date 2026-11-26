const known = (value?: string | null): boolean => {
  const v = (value ?? '').trim().toUpperCase();
  return v !== '' && v !== 'UNKNOWN';
};

/**
 * True when the snap has no formation, front or coverage recorded: the 2D field can then only draw
 * its built-in template, which must be shown as an example and never as something read from the video.
 */
export function snapFieldIsIllustrative(snap: {
  formation?: string | null;
  front?: string | null;
  coverage?: string | null;
}): boolean {
  return !known(snap.formation) && !known(snap.front) && !known(snap.coverage);
}
