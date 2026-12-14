import { Cpu, Fingerprint, type LucideIcon, ScanSearch, ShieldCheck } from 'lucide-react';
import { Dropzone } from '@/components/detector/Dropzone';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { FAQ, FEATURES, STEPS } from '@/content/site';

const FEATURE_ICONS: Record<string, LucideIcon> = {
  c2pa: ShieldCheck,
  metadata: Fingerprint,
  models: Cpu,
  forensics: ScanSearch,
};

function SectionHeading({ id, children }: { id: string; children: string }) {
  return (
    <h2 id={id} className="mb-6 text-2xl font-semibold tracking-tight text-balance">
      {children}
    </h2>
  );
}

export function Landing({ onFile }: { onFile: (file: File) => void }) {
  return (
    <main className="flex flex-1 flex-col gap-16">
      <section aria-labelledby="hero-title" className="flex flex-col gap-10">
        <div className="mx-auto max-w-2xl text-center">
          <h1 id="hero-title" className="text-3xl font-semibold tracking-tight text-balance sm:text-5xl">
            Is this image{' '}
            <span className="bg-gradient-to-r from-violet-300 to-fuchsia-300 bg-clip-text text-transparent">
              AI-generated?
            </span>
          </h1>
          <p className="mt-4 text-lg text-pretty text-muted-foreground">
            Free AI image detector that checks signed Content Credentials, embedded metadata and two neural detectors.
            Your picture is analysed on your device and never uploaded.
          </p>
        </div>
        <Dropzone onFile={onFile} />
      </section>

      <section aria-labelledby="features">
        <SectionHeading id="features">Four independent kinds of evidence</SectionHeading>
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map((f) => {
            const Icon = FEATURE_ICONS[f.id] ?? ScanSearch;
            return (
              <li key={f.id}>
                <Card className="h-full gap-2">
                  <CardHeader>
                    <Icon className="mb-1 size-5 text-violet-300" aria-hidden="true" />
                    <CardTitle>
                      <h3>{f.title}</h3>
                    </CardTitle>
                    <CardDescription>{f.description}</CardDescription>
                  </CardHeader>
                </Card>
              </li>
            );
          })}
        </ul>
      </section>

      <section aria-labelledby="how-it-works">
        <SectionHeading id="how-it-works">How it works</SectionHeading>
        <ol className="grid gap-4 sm:grid-cols-3">
          {STEPS.map((step, i) => (
            <li key={step.title} className="flex gap-4">
              <span
                className="flex size-8 shrink-0 items-center justify-center rounded-full bg-violet-500/15 text-sm font-semibold text-violet-200 ring-1 ring-violet-400/30"
                aria-hidden="true"
              >
                {i + 1}
              </span>
              <div>
                <h3 className="font-medium">{step.title}</h3>
                <p className="mt-1 text-sm text-muted-foreground">{step.description}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="faq">
        <SectionHeading id="faq">Frequently asked questions</SectionHeading>
        <Accordion type="multiple" className="rounded-2xl border border-white/10 bg-card/60 px-5">
          {FAQ.map((item) => (
            <AccordionItem key={item.question} value={item.question}>
              <AccordionTrigger className="text-base">
                <h3>{item.question}</h3>
              </AccordionTrigger>
              {/* forceMount keeps answers in the HTML for crawlers; Radix hides them while collapsed. */}
              <AccordionContent forceMount className="text-muted-foreground">
                {item.answer}
              </AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </section>
    </main>
  );
}
