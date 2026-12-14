import { describe, expect, test } from 'bun:test';
import { render, screen } from '@testing-library/react';
import { C2paCard } from '@/components/detector/C2paCard';
import { SiteHeader } from '@/components/layout/SiteHeader';
import { TooltipProvider } from '@/components/ui/tooltip';
import { EMPTY_C2PA } from '@/lib/detect/c2pa-summary';
import type { C2paReport } from '@/lib/detect/types';

const signed: C2paReport = {
  present: true,
  manifestCount: 2,
  validationState: 'Invalid',
  validationErrors: ['assertion.dataHash.mismatch'],
  claimGenerator: 'Adobe Photoshop 26.0',
  issuer: 'Adobe Inc.',
  signedAt: '2025-01-02T03:04:05Z',
  actions: [
    {
      action: 'c2pa.edited',
      softwareAgent: 'Adobe Firefly',
      digitalSourceType: 'http://cv.iptc.org/newscodes/digitalsourcetype/compositeWithTrainedAlgorithmicMedia',
    },
  ],
  ingredients: ['beach.jpg'],
  signals: [],
};

describe('<C2paCard>', () => {
  test('explains that missing credentials prove nothing', () => {
    render(<C2paCard report={{ ...EMPTY_C2PA }} loading={false} />);
    expect(screen.getByText(/No Content Credentials in this file/)).toBeInTheDocument();
    expect(screen.getByText(/absence is not evidence either way/)).toBeInTheDocument();
  });

  test('shows read errors', () => {
    render(<C2paCard report={{ ...EMPTY_C2PA, error: 'ClaimDecoding' }} loading={false} />);
    expect(screen.getByText(/Could not read Content Credentials: ClaimDecoding/)).toBeInTheDocument();
  });

  test('shows a loading placeholder', () => {
    render(<C2paCard loading />);
    expect(screen.getByLabelText('Verifying manifest')).toBeInTheDocument();
  });

  test('lists signer, actions and validation state of a manifest', () => {
    render(<C2paCard report={signed} loading={false} />);
    expect(screen.getByText('Adobe Inc.')).toBeInTheDocument();
    expect(screen.getByText('c2pa.edited')).toBeInTheDocument();
    expect(screen.getByText('via Adobe Firefly')).toBeInTheDocument();
    expect(screen.getByText('compositeWithTrainedAlgorithmicMedia')).toBeInTheDocument();
    expect(document.body.textContent).toMatch(/invalid/i);
  });
});

describe('<SiteHeader>', () => {
  const header = (online: boolean, offlineReady: boolean) =>
    render(
      <TooltipProvider>
        <SiteHeader online={online} offlineReady={offlineReady} />
      </TooltipProvider>
    );

  test('warns when the device is offline', () => {
    header(false, true);
    expect(screen.getByText('Offline')).toBeInTheDocument();
  });

  test('says when the app works offline', () => {
    header(true, true);
    expect(screen.queryByText('Offline')).not.toBeInTheDocument();
    expect(screen.getByText(/Works offline/)).toBeInTheDocument();
  });
});
