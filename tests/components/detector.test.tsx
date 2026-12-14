import { describe, expect, test } from 'bun:test';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { formatBytes } from '@/components/detector/AnalysisView';
import { EvidenceList, sortSignals } from '@/components/detector/EvidenceList';
import { filterFields, formatGenerationText, MetadataTable } from '@/components/detector/MetadataTable';
import { ModelsCard } from '@/components/detector/ModelsCard';
import { scoreTone, verdictTone } from '@/components/detector/theme';
import { VerdictCard } from '@/components/detector/VerdictCard';
import { MODELS } from '@/lib/detect/model-info';
import type { MetaField, Signal, Verdict } from '@/lib/detect/types';
import { AI_METADATA } from './helpers';

const signal = (id: string, strength: Signal['strength'], direction: Signal['direction'] = 'ai'): Signal => ({
  id,
  title: `Signal ${id}`,
  direction,
  strength,
  source: 'xmp',
});

describe('formatting helpers', () => {
  test.each([
    [0, '0 B'],
    [1023, '1023 B'],
    [1536, '1.5 KB'],
    [5 * 1024 ** 2, '5.0 MB'],
  ])('formatBytes(%d) → %s', (bytes, text) => {
    expect(formatBytes(bytes)).toBe(text);
  });

  test('generation text: JSON is pretty-printed, other text unchanged', () => {
    expect(formatGenerationText('{"a":1}')).toBe('{\n  "a": 1\n}');
    expect(formatGenerationText('Steps: 20')).toBe('Steps: 20');
  });

  test('filterFields matches group, key or value, case-insensitively', () => {
    const fields: MetaField[] = [
      { group: 'EXIF', key: 'Make', value: 'Canon' },
      { group: 'XMP', key: 'xmp:CreatorTool', value: 'Firefly' },
    ];
    expect(filterFields(fields, '  ')).toEqual(fields);
    expect(filterFields(fields, 'xmp').map((f) => f.key)).toEqual(['xmp:CreatorTool']);
    expect(filterFields(fields, 'CANON').map((f) => f.key)).toEqual(['Make']);
    expect(filterFields(fields, 'nikon')).toEqual([]);
  });

  test('signals sort strongest first, keeping the order of equals', () => {
    const sorted = sortSignals([
      signal('a', 'info'),
      signal('b', 'conclusive'),
      signal('c', 'weak'),
      signal('d', 'info'),
    ]);
    expect(sorted.map((s) => s.id)).toEqual(['b', 'c', 'a', 'd']);
  });

  test('tones follow the verdict bands', () => {
    expect(scoreTone(0.9)).toBe(verdictTone('likely-ai'));
    expect(scoreTone(0.6)).toBe(verdictTone('possibly-ai'));
    expect(scoreTone(0.4)).toBe(verdictTone('uncertain'));
    expect(scoreTone(0.1)).toBe(verdictTone('likely-real'));
  });
});

describe('<VerdictCard>', () => {
  const verdict: Verdict = {
    kind: 'likely-ai',
    title: 'Likely AI-generated',
    summary: 'Strong traces.',
    score: 0.876,
    reasons: ['Neural detectors: 88% AI likelihood.'],
  };

  test('shows the verdict, its reasons and an accessible meter', () => {
    render(<VerdictCard verdict={verdict} pending={false} />);
    expect(screen.getByRole('heading', { name: 'Likely AI-generated' })).toBeInTheDocument();
    expect(screen.getByText('Neural detectors: 88% AI likelihood.')).toBeInTheDocument();
    const meter = screen.getByRole('meter', { name: 'AI likelihood' });
    expect(meter).toHaveAttribute('aria-valuenow', '88');
  });

  test('says when the verdict may still change', () => {
    render(<VerdictCard verdict={verdict} pending stage="Running neural detectors…" />);
    expect(screen.getByText(/Running neural detectors… The verdict may still change\./)).toBeInTheDocument();
  });
});

describe('<EvidenceList>', () => {
  test('shows a loading state, then an empty message', () => {
    const { rerender } = render(<EvidenceList signals={[]} loading />);
    expect(screen.getByRole('status', { name: 'Reading metadata' })).toBeInTheDocument();
    rerender(<EvidenceList signals={[]} loading={false} />);
    expect(screen.getByText('No provenance signals found.')).toBeInTheDocument();
  });

  test('lists signals strongest first with their direction', () => {
    render(<EvidenceList signals={[signal('weak', 'weak', 'real'), signal('top', 'conclusive')]} loading={false} />);
    const items = screen.getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Signal top');
    expect(items[0]).toHaveTextContent('Points to AI');
    expect(items[1]).toHaveTextContent('Points to authentic');
  });
});

describe('<MetadataTable>', () => {
  test('summarises the file and filters rows', () => {
    const report = {
      ...AI_METADATA,
      fields: [...AI_METADATA.fields, { group: 'EXIF', key: 'Software', value: 'GIMP' }],
    };
    render(<MetadataTable report={report} />);
    const trigger = screen.getByRole('button', { name: /All metadata/ });
    expect(trigger).toHaveTextContent('2 fields · PNG · 1024×1024');
    fireEvent.click(trigger);
    const table = screen.getByRole('table');
    expect(within(table).getAllByRole('row')).toHaveLength(3); // header + 2
    fireEvent.change(screen.getByLabelText('Filter metadata fields'), { target: { value: 'gimp' } });
    expect(within(table).getAllByRole('row')).toHaveLength(2);
  });

  test('says it is still reading', () => {
    render(<MetadataTable />);
    expect(screen.getByRole('button', { name: /All metadata/ })).toHaveTextContent('Reading…');
  });
});

describe('<ModelsCard>', () => {
  const [first, second] = MODELS as [(typeof MODELS)[number], (typeof MODELS)[number]];

  test('shows scores, failures, download progress and queued models', () => {
    render(
      <ModelsCard
        states={{ [first.id]: { error: 'out of memory' } }}
        downloads={{ [second.id]: { loaded: 25, total: 100 } }}
        activeModel={second.id}
      />
    );
    expect(screen.getByText('failed')).toBeInTheDocument();
    expect(screen.getByText('out of memory')).toBeInTheDocument();
    expect(screen.getByText('downloading 25%')).toBeInTheDocument();
    expect(screen.getByText(/First run downloads the models/)).toBeInTheDocument();
  });

  test('shows each probability once finished', () => {
    render(
      <ModelsCard states={{ [first.id]: { pAI: 0.93, ms: 120 }, [second.id]: { pAI: 0.04, ms: 80 } }} downloads={{}} />
    );
    expect(screen.getByText('93.0% AI')).toBeInTheDocument();
    expect(screen.getByText('4.0% AI')).toBeInTheDocument();
    expect(screen.queryByText(/First run downloads/)).not.toBeInTheDocument();
  });
});
