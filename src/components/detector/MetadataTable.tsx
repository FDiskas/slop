import { FileSearch, Search, TerminalSquare } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { GenerationInfo, MetadataReport, MetaField } from '@/lib/detect/types';

const MAX_PROMPT_LENGTH = 20_000;

/** Pretty-prints JSON payloads (ComfyUI, NovelAI); other text is returned unchanged. */
export function formatGenerationText(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

export function filterFields(fields: readonly MetaField[], query: string): MetaField[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [...fields];
  return fields.filter((f) => `${f.group} ${f.key} ${f.value}`.toLowerCase().includes(needle));
}

export function GenerationParams({ generation }: { generation: GenerationInfo }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <TerminalSquare className="size-4 text-violet-300" aria-hidden="true" /> Embedded prompt & settings ·{' '}
          {generation.tool}
        </CardTitle>
        <CardDescription>Written into the file by the generator itself</CardDescription>
      </CardHeader>
      <CardContent>
        <pre className="max-h-72 overflow-auto rounded-lg bg-black/40 p-3 font-mono text-xs leading-relaxed break-words whitespace-pre-wrap text-foreground/90">
          {formatGenerationText(generation.text).slice(0, MAX_PROMPT_LENGTH)}
        </pre>
      </CardContent>
    </Card>
  );
}

function FieldsTable({ rows }: { rows: MetaField[] }) {
  if (rows.length === 0) return <p className="text-sm text-muted-foreground">No metadata fields.</p>;
  return (
    <div className="max-h-96 overflow-auto rounded-lg ring-1 ring-white/10">
      <Table className="text-xs">
        <TableHeader className="sticky top-0 bg-card">
          <TableRow>
            <TableHead>Group</TableHead>
            <TableHead>Field</TableHead>
            <TableHead>Value</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((f, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a file can repeat a group/key pair; rows never reorder
            <TableRow key={`${f.group}-${f.key}-${i}`} className="align-top">
              <TableCell className="text-muted-foreground">{f.group}</TableCell>
              <TableCell className="font-mono">{f.key}</TableCell>
              <TableCell className="break-all whitespace-normal">{f.value}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

export function MetadataTable({ report }: { report?: MetadataReport }) {
  const [query, setQuery] = useState('');
  const rows = useMemo(() => filterFields(report?.fields ?? [], query), [report, query]);
  const summary = report
    ? `${report.fields.length} fields · ${report.format.toUpperCase()}${report.width ? ` · ${report.width}×${report.height}` : ''}`
    : 'Reading…';

  return (
    <Card className="py-2">
      <CardContent>
        <Accordion type="single" collapsible>
          <AccordionItem value="metadata" className="border-b-0">
            <AccordionTrigger>
              <span className="flex items-center gap-2">
                <FileSearch className="size-4 text-violet-300" aria-hidden="true" />
                <span className="font-semibold">All metadata</span>
                <span className="text-xs font-normal text-muted-foreground">{summary}</span>
              </span>
            </AccordionTrigger>
            <AccordionContent className="space-y-3">
              <div className="relative">
                <Search
                  className="absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
                <Input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Filter fields…"
                  aria-label="Filter metadata fields"
                  className="pl-8"
                />
              </div>
              <FieldsTable rows={rows} />
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      </CardContent>
    </Card>
  );
}
