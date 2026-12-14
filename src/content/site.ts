/**
 * Single source of truth for the public copy. The landing page, JSON-LD,
 * llms.txt, the web app manifest and the <head> tags are all generated from it,
 * so search engines, AI assistants and visitors see the same facts.
 */
export const SITE = {
  name: 'Slop Detector',
  shortName: 'Slop Detector',
  title: 'Slop Detector – Free AI Image Detector, private and in your browser',
  tagline: 'Is this picture AI-generated?',
  description:
    'Check if a photo is AI-generated. Verifies C2PA Content Credentials, reads AI metadata and runs two neural detectors: free, private, entirely in your browser.',
  themeColor: '#0a0a0a',
  backgroundColor: '#0a0a0a',
  locale: 'en',
  keywords: [
    'AI image detector',
    'AI generated image checker',
    'deepfake detector',
    'C2PA',
    'Content Credentials',
    'Midjourney detector',
    'Stable Diffusion detector',
    'DALL-E detector',
  ],
} as const;

export interface Feature {
  id: string;
  title: string;
  description: string;
}

export const FEATURES: readonly Feature[] = [
  {
    id: 'c2pa',
    title: 'Content Credentials',
    description:
      'Verifies signed C2PA manifests written by ChatGPT, Adobe Firefly, Google, Microsoft, Meta and cameras from Leica, Sony and Nikon.',
  },
  {
    id: 'metadata',
    title: 'Metadata forensics',
    description:
      'Reads IPTC Digital Source Type, EXIF/XMP, AIGC labels and prompts embedded by Stable Diffusion, ComfyUI, NovelAI or Midjourney.',
  },
  {
    id: 'models',
    title: 'Neural detectors',
    description:
      'Runs Community Forensics (CVPR 2025, trained on 4,800+ generators) and a Swin Transformer detector on your device.',
  },
  {
    id: 'forensics',
    title: 'Visual forensics',
    description: 'Error-level analysis, noise residual and Fourier spectrum views to inspect the evidence yourself.',
  },
];

export interface Step {
  title: string;
  description: string;
}

export const STEPS: readonly Step[] = [
  {
    title: 'Choose a picture',
    description: 'Drop, paste or pick any JPEG, PNG, WebP or AVIF image. It is read locally and never uploaded.',
  },
  {
    title: 'Provenance is checked',
    description:
      'Signed Content Credentials and metadata often state outright that an image was AI-generated; that evidence wins.',
  },
  {
    title: 'Detectors look at the pixels',
    description:
      'Two neural networks estimate how likely the pixels came from an image generator, alongside forensic views you can inspect.',
  },
];

export interface FaqItem {
  question: string;
  answer: string;
}

export const FAQ: readonly FaqItem[] = [
  {
    question: 'Is my image uploaded anywhere?',
    answer:
      'No. Every check runs in your browser. The only downloads are the detector models and runtime, fetched once and then cached, so the app also works offline.',
  },
  {
    question: 'How accurate is it?',
    answer:
      'When an image carries Content Credentials or generator metadata, the answer is near certain. Otherwise two neural detectors estimate the likelihood; they are strong on unedited images but weaker on screenshots, heavy compression and brand-new generators. Treat the result as evidence, not proof.',
  },
  {
    question: 'Which AI generators can it recognise?',
    answer:
      'Metadata from Midjourney, DALL·E / ChatGPT, Adobe Firefly, Google Imagen and Gemini, Stable Diffusion, FLUX, ComfyUI, NovelAI and about 30 other tools, plus any image whose pixels resemble the thousands of generators the detectors were trained on.',
  },
  {
    question: 'What are C2PA Content Credentials?',
    answer:
      'An open standard for cryptographically signed provenance. Generators such as ChatGPT and Adobe Firefly, and some cameras, sign a manifest describing how the image was made. Most social networks strip it, so its absence proves nothing.',
  },
  {
    question: 'Can it detect invisible watermarks like Google SynthID?',
    answer: 'No. SynthID and similar watermarks can only be verified with the vendor’s own tools.',
  },
  {
    question: 'Does it cost anything or need an account?',
    answer: 'No. It is free, needs no account, and can be installed as an app from the browser menu.',
  },
];
